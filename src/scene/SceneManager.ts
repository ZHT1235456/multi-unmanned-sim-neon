import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SimSnapshot } from '../sim/types';
import { createArchipelagoGroup } from './islands';
import { createTargetModel, createUAVModel, createUSVModel, type UAVVisualRig, type USVVisualRig } from './models';
import { createOceanSystem, type OceanSystem } from './ocean';
import { createSkySystem, SUN_DIRECTION, type SkySystem } from './sky';
import { type TacticalLayersVisibility, TacticalOverlaySystem } from './tactical';
import { UAVFlightTrail, VesselWakeRibbon } from './trails';

export type CameraPreset = 'overview' | 'chase' | 'aerial' | 'channel';

interface CameraFlight {
  active: boolean;
  startTime: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
}

export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private readonly sky: SkySystem;
  private readonly ocean: OceanSystem;
  private readonly tactical: TacticalOverlaySystem;

  private readonly usvRigs: USVVisualRig[] = [];
  private readonly usvWakes: VesselWakeRibbon[] = [];
  private readonly uavRigs: UAVVisualRig[] = [];
  private readonly uavTrails: UAVFlightTrail[] = [];
  private readonly targetMesh: THREE.Group;
  private readonly targetWake: VesselWakeRibbon;

  private preset: CameraPreset = 'overview';
  private flight: CameraFlight = {
    active: false,
    startTime: 0,
    duration: 1.25,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
  };

  layers: TacticalLayersVisibility = {
    commLinks: true,
    baselineGhost: true,
    uncertaintyRing: true,
  };

  private readonly _desiredCamPos = new THREE.Vector3();
  private readonly _desiredTarget = new THREE.Vector3();
  private userDragging = false;
  private manualOverride = false;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Atmospheric haze harmonizing with sky horizon
    this.scene.fog = new THREE.FogExp2(0xc2e6fa, 0.00046);

    this.camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      1.0,
      7000,
    );
    this.camera.position.set(-290, 178, 300);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.85;
    this.controls.maxPolarAngle = Math.PI * 0.478; // Never clip beneath ocean surface
    this.controls.minDistance = 42;
    this.controls.maxDistance = 1280;
    this.controls.target.set(-40, 8, 20);
    this.controls.addEventListener('start', () => {
      this.userDragging = true;
      this.manualOverride = true;
      this.flight.active = false;
    });
    this.controls.addEventListener('end', () => {
      this.userDragging = false;
    });

    // 1. Sunny Daylight Sky & PMREM Environment Reflections
    this.sky = createSkySystem();
    this.scene.add(this.sky.group);
    this.scene.environment = this.sky.generateEnvMap(this.renderer);

    // 2. Natural Warm Directional Sunlight + Azure Sky/Ocean Hemisphere Bounce
    const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.75);
    sunLight.position.copy(SUN_DIRECTION).multiplyScalar(720);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 150;
    sunLight.shadow.camera.far = 1650;
    sunLight.shadow.camera.left = -460;
    sunLight.shadow.camera.right = 460;
    sunLight.shadow.camera.top = 460;
    sunLight.shadow.camera.bottom = -460;
    sunLight.shadow.bias = -0.0006;
    this.scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(0x88c8ff, 0x0b3a63, 1.05);
    this.scene.add(hemiLight);

    // 3. Realistic Gerstner Ocean & Coastal Archipelago Islands
    this.ocean = createOceanSystem();
    this.scene.add(this.ocean.mesh);

    const archipelago = createArchipelagoGroup();
    this.scene.add(archipelago);

    // 4. Fleet Entities: 10 USVs (3 groups: 3+3+4) + 5 UAVs + 1 High-Maneuver Target
    const groups: readonly (0 | 1 | 2)[] = [0, 0, 0, 1, 1, 1, 2, 2, 2, 2];
    for (let i = 0; i < 10; i++) {
      const rig = createUSVModel(groups[i]);
      this.scene.add(rig.root);
      this.usvRigs.push(rig);

      const wake = new VesselWakeRibbon(0.92, false);
      this.scene.add(wake.mesh);
      this.usvWakes.push(wake);
    }

    for (let j = 0; j < 5; j++) {
      const rig = createUAVModel();
      this.scene.add(rig.root);
      this.uavRigs.push(rig);

      const trail = new UAVFlightTrail();
      this.scene.add(trail.mesh);
      this.uavTrails.push(trail);
    }

    this.targetMesh = createTargetModel();
    this.scene.add(this.targetMesh);
    this.targetWake = new VesselWakeRibbon(1.12, true);
    this.scene.add(this.targetWake.mesh);

    // 5. Restrained Tactical Overlays (Comm Links, Uncertainty Ring, Baseline Ghost)
    this.tactical = new TacticalOverlaySystem();
    this.scene.add(this.tactical.group);
  }

  resetTrails(): void {
    for (const w of this.usvWakes) w.reset();
    for (const t of this.uavTrails) t.reset();
    this.targetWake.reset();
  }

  setCameraPreset(preset: CameraPreset, snap: SimSnapshot): void {
    this.preset = preset;
    this.manualOverride = false;
    const { pos, target } = this.computePresetPose(preset, snap);
    this.flight = {
      active: true,
      startTime: performance.now() * 0.001,
      duration: 1.15,
      fromPos: this.camera.position.clone(),
      toPos: pos.clone(),
      fromTarget: this.controls.target.clone(),
      toTarget: target.clone(),
    };
  }

  setManualView(px: number, py: number, pz: number, tx: number, ty: number, tz: number): void {
    this.manualOverride = true;
    this.flight.active = false;
    this.camera.position.set(px, py, pz);
    this.controls.target.set(tx, ty, tz);
    this.controls.update();
  }

  getCameraPreset(): CameraPreset {
    return this.preset;
  }

  private computePresetPose(preset: CameraPreset, snap: SimSnapshot): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const tx = snap.target.x;
    const tz = snap.target.z;
    const hdg = snap.target.psi;

    if (preset === 'chase') {
      const bx = tx - Math.cos(hdg) * 142 + Math.sin(hdg) * 42;
      const bz = tz - Math.sin(hdg) * 142 - Math.cos(hdg) * 42;
      return {
        pos: this._desiredCamPos.set(bx, 58, bz),
        target: this._desiredTarget.set(tx, 6, tz),
      };
    }
    if (preset === 'aerial') {
      return {
        pos: this._desiredCamPos.set(tx - 65, 315, tz + 155),
        target: this._desiredTarget.set(tx, 14, tz),
      };
    }
    if (preset === 'channel') {
      return {
        pos: this._desiredCamPos.set(tx - 115, 28, tz + 110),
        target: this._desiredTarget.set(tx + 18, 12, tz - 10),
      };
    }
    // 'overview': documentary elevated coastal archipelago panorama with gentle cinematic auto-orbit & fleet tracking!
    const orbitAz = 2.28 + snap.t * 0.036; // slow graceful aerial drone sweep (~2 deg/s)
    const orbitRad = 335 + 22 * Math.sin(snap.t * 0.09);
    const orbitY = 102 + 12 * Math.sin(snap.t * 0.07);
    const ox = tx + Math.cos(orbitAz) * orbitRad;
    const oz = tz + Math.sin(orbitAz) * orbitRad;
    return {
      pos: this._desiredCamPos.set(ox, orbitY, oz),
      target: this._desiredTarget.set(tx + 12, 20, tz - 18),
    };
  }

  update(snap: SimSnapshot, renderTime: number): void {
    const t = snap.t;

    // 1. Update Ocean & Sky
    this.ocean.update(t, this.camera.position);
    this.sky.update(renderTime, this.camera.position);

    // 2. Update 10 USVs + Radar Scanners + Wakes
    for (let i = 0; i < snap.usvs.length; i++) {
      const u = snap.usvs[i];
      const rig = this.usvRigs[i];
      rig.root.position.set(u.x, u.y, u.z);
      // Note: heading psi=0 is +X, psi=+PI/2 is +Z -> Three.js Y rotation is -psi
      rig.root.rotation.order = 'YXZ';
      rig.root.rotation.y = -u.psi;
      rig.root.rotation.z = u.pitch;
      rig.root.rotation.x = u.roll;
      rig.radarBar.rotation.y = renderTime * 3.8 + i * 0.7;

      // Subtle beacon dim if occluded
      rig.beaconMat.color.setHex(u.hasLOS ? (u.group === 0 ? 0x00e5ff : u.group === 1 ? 0x38bdf8 : 0x2dd4bf) : 0xff7b47);

      this.usvWakes[i].update(u.x, u.z, u.psi, Math.abs(u.u), t);
    }

    // 3. Update 5 Aerial Quadrotor UAVs + Spinning Rotors + EO Gimbal Tracking + Silk Trails
    const strobeOn = Math.sin(renderTime * 8.5) > 0.55;
    for (let j = 0; j < snap.uavs.length; j++) {
      const a = snap.uavs[j];
      const rig = this.uavRigs[j];
      rig.root.position.set(a.x, a.y, a.z);
      rig.root.rotation.order = 'YXZ';
      rig.root.rotation.y = -a.yaw;
      rig.root.rotation.z = a.pitch;
      rig.root.rotation.x = a.roll;

      for (let r = 0; r < rig.rotors.length; r++) {
        rig.rotors[r].rotation.y += (r % 2 === 0 ? 1 : -1) * 0.65;
      }
      rig.strobeMat.color.setHex(strobeOn ? 0x00f7ff : 0x0a4459);

      this.uavTrails[j].update(a.x, a.y, a.z, a.vx, a.vz);
    }

    // 4. Update High-Maneuver Target Vessel + Wake
    const tgt = snap.target;
    this.targetMesh.position.set(tgt.x, tgt.y, tgt.z);
    this.targetMesh.rotation.order = 'YXZ';
    this.targetMesh.rotation.y = -tgt.psi;
    this.targetMesh.rotation.z = tgt.pitch;
    this.targetMesh.rotation.x = tgt.roll;
    this.targetWake.update(tgt.x, tgt.z, tgt.psi, tgt.speed, t);

    // 5. Update Tactical Overlays
    this.tactical.update(snap, t, this.layers);

    // 6. Smooth Cinematic Camera Flight / Auto-Tracking across presets (yields immediately on manual drag/zoom)
    const nowSec = performance.now() * 0.001;
    if (this.flight.active) {
      const p = Math.min(1, (nowSec - this.flight.startTime) / this.flight.duration);
      // Cubic ease-in-out
      const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      const livePose = this.computePresetPose(this.preset, snap);
      this.flight.toPos.copy(livePose.pos);
      this.flight.toTarget.copy(livePose.target);

      this.camera.position.lerpVectors(this.flight.fromPos, this.flight.toPos, ease);
      this.controls.target.lerpVectors(this.flight.fromTarget, this.flight.toTarget, ease);
      if (p >= 1) this.flight.active = false;
    } else if (!this.userDragging && !this.manualOverride) {
      const livePose = this.computePresetPose(this.preset, snap);
      const posAlpha = this.preset === 'overview' || this.preset === 'aerial' ? 0.018 : 0.034;
      const tgtAlpha = this.preset === 'overview' || this.preset === 'aerial' ? 0.038 : 0.068;
      this.camera.position.lerp(livePose.pos, posAlpha);
      this.controls.target.lerp(livePose.target, tgtAlpha);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  dispose(): void {
    this.controls.dispose();
    this.renderer.dispose();
  }
}
