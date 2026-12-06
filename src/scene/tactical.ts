import * as THREE from 'three';
import { sampleOceanSurface } from '../sim/terrain';
import type { SimSnapshot } from '../sim/types';

export interface TacticalLayersVisibility {
  commLinks: boolean;
  baselineGhost: boolean;
  uncertaintyRing: boolean;
}

/**
 * Restrained sci-tech tactical overlay system:
 * 1. Dynamic Air-Sea Communication Topology Beams (cyan active + signal-pulse beads, amber-red dashed occluded/denied)
 * 2. Target 3D Lock Reticle + Proposed MC-IMM-KLA Precision Marker + Breathing 2-Sigma Uncertainty Ellipse
 * 3. Optional Baseline D-EKF Ghost Shadow (drifting translucent coral-amber target silhouette + error tether)
 */
export class TacticalOverlaySystem {
  readonly group = new THREE.Group();

  // Communication link geometries
  private readonly commGroup = new THREE.Group();
  private readonly activeLineGeo: THREE.BufferGeometry;
  private readonly activeLinePos: Float32Array;
  private readonly activeLineCol: Float32Array;
  private readonly brokenLineGeo: THREE.BufferGeometry;
  private readonly brokenLinePos: Float32Array;
  private readonly brokenLineMat: THREE.LineDashedMaterial;
  private readonly brokenLines: THREE.LineSegments;
  private readonly pulseBeads: THREE.InstancedMesh;
  private readonly maxEdges = 120;

  // Target lock + Proposed estimate + 2-sigma uncertainty ellipse
  private readonly targetReticle = new THREE.Group();
  private readonly estGroup = new THREE.Group();
  private readonly ellipseLine: THREE.LineLoop;
  private readonly ellipseFill: THREE.Mesh;
  private readonly propMarker: THREE.Group;

  // Baseline Ghost Shadow (D-EKF + APF-PID drift visualization)
  private readonly ghostGroup = new THREE.Group();
  private readonly ghostTargetDiamond: THREE.Group;
  private readonly ghostErrorLine: THREE.Line;
  private readonly ghostErrorPos = new Float32Array(6);
  private readonly ghostUSVMarkers: THREE.InstancedMesh;

  private readonly dummy = new THREE.Object3D();

  constructor() {
    // 1. Active glowing communication lines
    this.activeLinePos = new Float32Array(this.maxEdges * 2 * 3);
    this.activeLineCol = new Float32Array(this.maxEdges * 2 * 3);
    this.activeLineGeo = new THREE.BufferGeometry();
    this.activeLineGeo.setAttribute('position', new THREE.BufferAttribute(this.activeLinePos, 3));
    this.activeLineGeo.setAttribute('color', new THREE.BufferAttribute(this.activeLineCol, 3));
    const activeMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const activeLines = new THREE.LineSegments(this.activeLineGeo, activeMat);
    activeLines.frustumCulled = false;
    this.commGroup.add(activeLines);

    // Occluded / Denied dashed warning links
    this.brokenLinePos = new Float32Array(this.maxEdges * 2 * 3);
    this.brokenLineGeo = new THREE.BufferGeometry();
    this.brokenLineGeo.setAttribute('position', new THREE.BufferAttribute(this.brokenLinePos, 3));
    this.brokenLineMat = new THREE.LineDashedMaterial({
      color: 0xff5a3d,
      dashSize: 6.5,
      gapSize: 5.5,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.brokenLines = new THREE.LineSegments(this.brokenLineGeo, this.brokenLineMat);
    this.brokenLines.frustumCulled = false;
    this.commGroup.add(this.brokenLines);

    // Animated signal pulse beads flowing along active air-sea links (subtle & razor-refined)
    const beadGeo = new THREE.SphereGeometry(0.36, 8, 8);
    const beadMat = new THREE.MeshBasicMaterial({
      color: 0x7df5ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pulseBeads = new THREE.InstancedMesh(beadGeo, beadMat, this.maxEdges);
    this.pulseBeads.frustumCulled = false;
    this.commGroup.add(this.pulseBeads);
    this.group.add(this.commGroup);

    // 2. Refined Target 3D Lock Reticle (floating crisp bracket ring above target)
    const lockRingGeo = new THREE.RingGeometry(7.8, 8.4, 32);
    lockRingGeo.rotateX(-Math.PI / 2);
    const lockRingMat = new THREE.MeshBasicMaterial({
      color: 0xff5c38,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.targetReticle.add(new THREE.Mesh(lockRingGeo, lockRingMat));

    const lockDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xff6b47, wireframe: true }),
    );
    lockDiamond.position.y = 12.5;
    this.targetReticle.add(lockDiamond);
    this.group.add(this.targetReticle);

    // 3. Proposed MC-IMM-KLA Estimate Marker + Breathing 2-Sigma Uncertainty Ellipse
    const ellPts: THREE.Vector3[] = [];
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      ellPts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
    }
    const ellGeo = new THREE.BufferGeometry().setFromPoints(ellPts);
    this.ellipseLine = new THREE.LineLoop(
      ellGeo,
      new THREE.LineBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.estGroup.add(this.ellipseLine);

    const fillGeo = new THREE.CircleGeometry(1, segs);
    fillGeo.rotateX(-Math.PI / 2);
    this.ellipseFill = new THREE.Mesh(
      fillGeo,
      new THREE.MeshBasicMaterial({
        color: 0x00d9ff,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.estGroup.add(this.ellipseFill);

    this.propMarker = new THREE.Group();
    const propBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    );
    propBeam.position.y = 5.5;
    this.propMarker.add(propBeam);
    const propApex = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.15, 0),
      new THREE.MeshBasicMaterial({ color: 0x5df7ff }),
    );
    propApex.position.y = 11.2;
    this.propMarker.add(propApex);
    this.estGroup.add(this.propMarker);
    this.group.add(this.estGroup);

    // 4. Baseline Ghost Shadow (Coral-amber drifting translucent estimate + error tether)
    this.ghostTargetDiamond = new THREE.Group();
    const gRingGeo = new THREE.RingGeometry(5.2, 6.2, 24);
    gRingGeo.rotateX(-Math.PI / 2);
    this.ghostTargetDiamond.add(
      new THREE.Mesh(
        gRingGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff8552,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    const gHullGhost = new THREE.Mesh(
      new THREE.ConeGeometry(2.6, 9.5, 4),
      new THREE.MeshBasicMaterial({
        color: 0xff7b47,
        transparent: true,
        opacity: 0.36,
        wireframe: false,
        depthWrite: false,
      }),
    );
    gHullGhost.rotation.z = -Math.PI / 2;
    gHullGhost.position.y = 2.0;
    this.ghostTargetDiamond.add(gHullGhost);
    const gBeacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.25, 0),
      new THREE.MeshBasicMaterial({ color: 0xff9866, wireframe: true }),
    );
    gBeacon.position.y = 10.0;
    this.ghostTargetDiamond.add(gBeacon);
    this.ghostGroup.add(this.ghostTargetDiamond);

    const errGeo = new THREE.BufferGeometry();
    errGeo.setAttribute('position', new THREE.BufferAttribute(this.ghostErrorPos, 3));
    this.ghostErrorLine = new THREE.Line(
      errGeo,
      new THREE.LineBasicMaterial({
        color: 0xff7b47,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.ghostErrorLine.frustumCulled = false;
    this.ghostGroup.add(this.ghostErrorLine);

    // Subtle coral wireframe ghost chevrons showing baseline USV lagged positions (never bulky opaque brown cones)
    const gUsvGeo = new THREE.ConeGeometry(1.55, 5.4, 4);
    gUsvGeo.rotateZ(-Math.PI / 2);
    const gUsvMat = new THREE.MeshBasicMaterial({
      color: 0xff8254,
      transparent: true,
      opacity: 0.32,
      wireframe: true,
      depthWrite: false,
    });
    this.ghostUSVMarkers = new THREE.InstancedMesh(gUsvGeo, gUsvMat, 10);
    this.ghostUSVMarkers.frustumCulled = false;
    this.ghostGroup.add(this.ghostUSVMarkers);

    this.group.add(this.ghostGroup);
  }

  update(snap: SimSnapshot, t: number, vis: TacticalLayersVisibility): void {
    this.commGroup.visible = vis.commLinks;
    this.estGroup.visible = vis.uncertaintyRing;
    this.ghostGroup.visible = vis.baselineGhost;

    // 1. Target reticle
    this.targetReticle.position.set(snap.target.x, snap.target.y + 1.4, snap.target.z);
    this.targetReticle.rotation.y = t * 0.9;

    // 2. Proposed MC-IMM-KLA estimate & breathing 2-sigma uncertainty ellipse
    if (vis.uncertaintyRing) {
      const ex = snap.estProposed.x;
      const ez = snap.estProposed.z;
      const ey = sampleOceanSurface(ex, ez, t).y + 1.25;
      const breathe = 1.0 + 0.06 * Math.sin(t * 3.1);
      const maj = Math.max(4.5, snap.diag.ellipseMajor * 1.45) * breathe;
      const min = Math.max(3.8, snap.diag.ellipseMinor * 1.45) * breathe;

      this.ellipseLine.position.set(ex, ey, ez);
      this.ellipseLine.rotation.y = -snap.diag.ellipseAngle;
      this.ellipseLine.scale.set(maj, 1, min);

      this.ellipseFill.position.set(ex, ey - 0.06, ez);
      this.ellipseFill.rotation.y = -snap.diag.ellipseAngle;
      this.ellipseFill.scale.set(maj, 1, min);

      this.propMarker.position.set(ex, ey, ez);
      this.propMarker.rotation.y = -t * 1.4;
    }

    // 3. Baseline Ghost Shadow (D-EKF + APF-PID)
    if (vis.baselineGhost) {
      const bx = snap.estBaseline.x;
      const bz = snap.estBaseline.z;
      const by = sampleOceanSurface(bx, bz, t).y + 1.1;
      this.ghostTargetDiamond.position.set(bx, by, bz);
      this.ghostTargetDiamond.rotation.y = -Math.atan2(snap.estBaseline.vz, snap.estBaseline.vx);

      this.ghostErrorPos[0] = snap.target.x;
      this.ghostErrorPos[1] = snap.target.y + 4.5;
      this.ghostErrorPos[2] = snap.target.z;
      this.ghostErrorPos[3] = bx;
      this.ghostErrorPos[4] = by + 4.5;
      this.ghostErrorPos[5] = bz;
      (this.ghostErrorLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      for (let i = 0; i < snap.baseUsvPos.length; i++) {
        const b = snap.baseUsvPos[i];
        const y = sampleOceanSurface(b.x, b.z, t).y + 1.3;
        this.dummy.position.set(b.x, y, b.z);
        this.dummy.rotation.set(0, -b.psi, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();
        this.ghostUSVMarkers.setMatrixAt(i, this.dummy.matrix);
      }
      this.ghostUSVMarkers.instanceMatrix.needsUpdate = true;
    }

    // 4. Dynamic Air-Sea Communication Topology Links + Flowing Pulse Beads
    if (vis.commLinks) {
      const getNodePos = (idx: number): [number, number, number] => {
        if (idx < 10) {
          const u = snap.usvs[idx];
          return [u.x, u.y + 4.8, u.z];
        }
        const a = snap.uavs[idx - 10];
        return [a.x, a.y - 0.6, a.z];
      };

      let actIdx = 0;
      let brkIdx = 0;
      let beadIdx = 0;

      for (let e = 0; e < snap.edges.length; e++) {
        const edge = snap.edges[e];
        const [ax, ay, az] = getNodePos(edge.from);
        const [bx, by, bz] = getNodePos(edge.to);

        if (edge.status === 'active') {
          if (actIdx >= this.maxEdges) continue;
          // Keep surface-to-surface links visually disciplined (show every other intra-cluster link to avoid clutter)
          if (edge.kind === 'usv-usv' && (edge.from + edge.to) % 2 === 1) continue;
          const off = actIdx * 6;
          this.activeLinePos[off] = ax;
          this.activeLinePos[off + 1] = ay;
          this.activeLinePos[off + 2] = az;
          this.activeLinePos[off + 3] = bx;
          this.activeLinePos[off + 4] = by;
          this.activeLinePos[off + 5] = bz;

          // Color hierarchy: UAV-UAV electric ice-cyan, UAV-USV luminous cyan, USV-USV subtle sky-teal
          let r = 0.0, g = 0.85, b = 1.0;
          if (edge.kind === 'uav-uav') {
            r = 0.42; g = 0.92; b = 1.0;
          } else if (edge.kind === 'usv-usv') {
            r = 0.06; g = 0.52; b = 0.72;
          }
          this.activeLineCol[off] = r;
          this.activeLineCol[off + 1] = g;
          this.activeLineCol[off + 2] = b;
          this.activeLineCol[off + 3] = r;
          this.activeLineCol[off + 4] = g;
          this.activeLineCol[off + 5] = b;
          actIdx++;

          // Flowing signal pulse bead (only on aerial backbone & air-sea relays for crisp readability)
          if (edge.kind !== 'usv-usv') {
            const phase = (t * (0.38 + (e % 5) * 0.06) + e * 0.19) % 1;
            this.dummy.position.set(
              ax + (bx - ax) * phase,
              ay + (by - ay) * phase,
              az + (bz - az) * phase,
            );
            const s = edge.kind === 'uav-usv' ? 1.0 : 0.85;
            this.dummy.scale.set(s, s, s);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.updateMatrix();
            this.pulseBeads.setMatrixAt(beadIdx++, this.dummy.matrix);
          }
        } else {
          if (brkIdx >= this.maxEdges) continue;
          const off = brkIdx * 6;
          this.brokenLinePos[off] = ax;
          this.brokenLinePos[off + 1] = ay;
          this.brokenLinePos[off + 2] = az;
          this.brokenLinePos[off + 3] = bx;
          this.brokenLinePos[off + 4] = by;
          this.brokenLinePos[off + 5] = bz;
          brkIdx++;
        }
      }

      this.activeLineGeo.setDrawRange(0, actIdx * 2);
      (this.activeLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.activeLineGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

      this.brokenLineGeo.setDrawRange(0, brkIdx * 2);
      (this.brokenLineGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      this.brokenLines.computeLineDistances();
      this.brokenLineMat.opacity = 0.42 + 0.34 * Math.abs(Math.sin(t * 4.5));

      this.pulseBeads.count = beadIdx;
      this.pulseBeads.instanceMatrix.needsUpdate = true;
    }
  }
}
