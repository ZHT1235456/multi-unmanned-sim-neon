import {
  computeAlgebraicConnectivity,
  computeBaselineUSVControl,
  computeProposedUSVControl,
  DEKFSystem,
  MCIMMKLASystem,
  type PeerKinematics,
  type SensorMeasurement,
  USVESO,
} from './algorithms';
import { wrapAngle } from './math4';
import { SeededPRNG } from './prng';
import { getNearestIslandClearance, hasLineOfSight3D, sampleOceanSurface } from './terrain';
import type {
  ChallengeConfig,
  ChallengeEventType,
  CommEdge,
  EventInterval,
  ManeuverMode,
  SimSnapshot,
  TargetState,
  TelemetrySample,
  UAVState,
  USVState,
} from './types';

export const FIXED_DT = 0.02; // 50 Hz deterministic RK4 simulation
const NUM_USV = 10;
const NUM_UAV = 5;
const NUM_AGENTS = NUM_USV + NUM_UAV;

// Fossen 3-DOF planing USV hydrodynamic parameters (directionally stable deep-V hull)
const M11 = 62.0;
const M22 = 70.0;
const M33 = 48.0;
const D11 = 12.0;
const D11Q = 1.65;
const D22 = 58.0;
const D22Q = 14.0;
const D33 = 46.0;
const D33Q = 10.0;

// 3 USV tactical clusters (3 + 3 + 4 = 10) angular standoff slots around target
const USV_GROUPS: readonly (0 | 1 | 2)[] = [0, 0, 0, 1, 1, 1, 2, 2, 2, 2];
const USV_SLOT_ANGLES: readonly number[] = [
  -2.55, -2.10, -1.62, // Group A (Port-Aft sector, 3 USVs)
  -0.68, -0.18, 0.32,  // Group B (Starboard-Bow sector, 3 USVs)
  1.12, 1.58, 2.04, 2.52, // Group C (Port-Flank / Containment sector, 4 USVs)
];
const USV_SLOT_RADII: readonly number[] = [
  60, 70, 58,
  68, 56, 70,
  62, 72, 58, 68,
];

// 5 UAV over-the-horizon pentagon relay geometry
const UAV_ALTITUDES: readonly number[] = [66, 74, 80, 70, 76];
const UAV_SLOT_RADII: readonly number[] = [118, 132, 108, 128, 122];

/**
 * Computes hull-averaged sea-keeping heave, pitch, and roll over a vessel's physical
 * length/beam so short choppy wavelets are naturally filtered out like a real multi-ton craft.
 */
function sampleHullSeakeeping(
  x: number,
  z: number,
  psi: number,
  t: number,
  halfLen = 4.6,
  halfBeam = 1.6,
): { y: number; pitch: number; roll: number } {
  const fwdX = Math.cos(psi);
  const fwdZ = Math.sin(psi);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const sMid = sampleOceanSurface(x, z, t);
  const sBow = sampleOceanSurface(x + fwdX * halfLen, z + fwdZ * halfLen, t);
  const sStern = sampleOceanSurface(x - fwdX * halfLen, z - fwdZ * halfLen, t);
  const sStbd = sampleOceanSurface(x + rightX * halfBeam, z + rightZ * halfBeam, t);
  const sPort = sampleOceanSurface(x - rightX * halfBeam, z - rightZ * halfBeam, t);

  // Spatial average across keel + waterline eliminates jittery bobbing
  const avgY = (sMid.y * 0.4 + (sBow.y + sStern.y) * 0.2 + (sStbd.y + sPort.y) * 0.1) * 0.62 - 0.12;
  // Geometric pitch & roll across full hull span (much calmer & more physical than point normal!)
  const slopeFwd = (sBow.y - sStern.y) / (2 * halfLen);
  const slopeRight = (sPort.y - sStbd.y) / (2 * halfBeam);

  return {
    y: avgY,
    pitch: Math.atan(slopeFwd) * 0.46,
    roll: Math.atan(slopeRight) * 0.36,
  };
}

/**
 * Projects a desired encirclement slot along the anchor->slot chord so it never lands
 * inside an island and never teleports across an island centerline.
 */
function resolveSafeSlot(anchorX: number, anchorZ: number, ang: number, rad: number): [number, number] {
  let r = rad;
  for (let iter = 0; iter < 5; iter++) {
    const gx = anchorX + Math.cos(ang) * r;
    const gz = anchorZ + Math.sin(ang) * r;
    const clr = getNearestIslandClearance(gx, gz);
    if (clr.clearance >= 18) return [gx, gz];
    r = Math.max(28, r * 0.72);
  }
  const gx = anchorX + Math.cos(ang) * Math.max(28, r);
  const gz = anchorZ + Math.sin(ang) * Math.max(28, r);
  const clr = getNearestIslandClearance(gx, gz);
  if (clr.clearance < 17) {
    return [gx + clr.nx * (19 - clr.clearance), gz + clr.nz * (19 - clr.clearance)];
  }
  return [gx, gz];
}

/**
 * Prevents multiple island-compressed encirclement slots from collapsing onto the same point.
 */
function deconflictSlots(
  slots: Array<[number, number]>,
  anchorX: number,
  anchorZ: number,
  minPeerSlotDist = 26.0,
  minTargetSlotDist = 27.0,
): void {
  const n = slots.length;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const dx = slots[j][0] - slots[i][0];
        const dz = slots[j][1] - slots[i][1];
        const d = Math.hypot(dx, dz);
        if (d < minPeerSlotDist) {
          const nx = d > 1e-3 ? dx / d : Math.cos(i * 1.1);
          const nz = d > 1e-3 ? dz / d : Math.sin(i * 1.1);
          const push = (minPeerSlotDist - d) * 0.52;
          slots[i][0] -= nx * push;
          slots[i][1] -= nz * push;
          slots[j][0] += nx * push;
          slots[j][1] += nz * push;
        }
      }
    }
    for (let i = 0; i < n; i++) {
      // Keep outside target safety disk
      const tdx = slots[i][0] - anchorX;
      const tdz = slots[i][1] - anchorZ;
      const td = Math.hypot(tdx, tdz);
      if (td < minTargetSlotDist && td > 1e-3) {
        const s = minTargetSlotDist / td;
        slots[i][0] = anchorX + tdx * s;
        slots[i][1] = anchorZ + tdz * s;
      }
      // Keep outside island shoreline
      const clr = getNearestIslandClearance(slots[i][0], slots[i][1]);
      if (clr.clearance < 17) {
        slots[i][0] += clr.nx * (18 - clr.clearance);
        slots[i][1] += clr.nz * (18 - clr.clearance);
      }
    }
  }
}

interface BaselineUSV {
  x: number;
  z: number;
  psi: number;
  u: number;
  v: number;
  r: number;
  intU: number;
  intPsi: number;
}

export class SimulationEngine {
  private prng = new SeededPRNG(20260601);
  private t = 0;
  private stepCount = 0;
  private seed = 20260601;

  // Dynamic target state
  private target!: TargetState;

  // Proposed track agents (primary rendered fleet)
  private usvs: USVState[] = [];
  private uavs: UAVState[] = [];
  private esos: USVESO[] = [];

  // Baseline shadow track USVs (run in parallel under identical disturbances)
  private baseUSVs: BaselineUSV[] = [];

  // Dual-track cooperative estimators
  private dekf!: DEKFSystem;
  private mcImmKla!: MCIMMKLASystem;

  // Communication topology state
  private edges: CommEdge[] = [];
  private switchMask = new Uint8Array(NUM_AGENTS * NUM_AGENTS);
  private lastSwitchTime = -10;
  private lambda2 = 1.5;

  // Challenge configuration
  config: ChallengeConfig = {
    commDenial: false,
    topoSwitching: false,
    impulseNoise: false,
    maneuverMode: 'auto',
  };

  // Cumulative RMSE accumulators (mean squared error sums)
  private locSqSumBase = 0;
  private locSqSumProp = 0;
  private trkSqSumBase = 0;
  private trkSqSumProp = 0;
  private metricSamples = 0;

  // History buffers for HiDPI real-time charts
  readonly history: TelemetrySample[] = [];
  readonly events: EventInterval[] = [];
  private readonly maxHistoryPoints = 650; // ~130s at 5 Hz chart sampling
  private openEvents = new Map<ChallengeEventType, EventInterval>();

  // Cached instantaneous metrics
  private locInstBase = 0;
  private locInstProp = 0;
  private trkInstBase = 0;
  private trkInstProp = 0;
  private lastTelemetrySampleTime = -1;

  // Measurements scratch
  private readonly measurements: SensorMeasurement[] = [];

  constructor(seed = 20260601) {
    this.seed = seed;
    for (let i = 0; i < NUM_AGENTS; i++) {
      this.measurements.push({
        agentId: i,
        isUAV: i >= NUM_USV,
        ax: 0,
        az: 0,
        valid: false,
        range: 0,
        bearing: 0,
        sigmaR: 2.5,
        sigmaB: 0.02,
        isTrueOutlier: false,
      });
    }
    this.reset(seed);
  }

  reset(seed = this.seed): void {
    this.seed = seed;
    this.prng = new SeededPRNG(seed);
    this.t = 0;
    this.stepCount = 0;
    this.lastSwitchTime = -10;
    this.locSqSumBase = 0;
    this.locSqSumProp = 0;
    this.trkSqSumBase = 0;
    this.trkSqSumProp = 0;
    this.metricSamples = 0;
    this.history.length = 0;
    this.events.length = 0;
    this.openEvents.clear();
    this.lastTelemetrySampleTime = -1;

    // Target starts in open central-west channel heading east-southeast
    const tx0 = -110;
    const tz0 = 68;
    const tpsi0 = -0.22;
    const tspd0 = 10.2;
    const surf0 = sampleOceanSurface(tx0, tz0, 0);
    this.target = {
      x: tx0,
      z: tz0,
      psi: tpsi0,
      speed: tspd0,
      vx: Math.cos(tpsi0) * tspd0,
      vz: Math.sin(tpsi0) * tspd0,
      omega: 0,
      y: surf0.y,
      pitch: 0,
      roll: 0,
      activeRegime: 'weaving',
    };

    this.usvs = [];
    this.baseUSVs = [];
    this.esos = [];

    for (let i = 0; i < NUM_USV; i++) {
      const ang = USV_SLOT_ANGLES[i];
      const rad = USV_SLOT_RADII[i];
      let ux = tx0 + Math.cos(ang) * rad;
      let uz = tz0 + Math.sin(ang) * rad;
      const clr = getNearestIslandClearance(ux, uz);
      if (clr.clearance < 30) {
        ux += clr.nx * (32 - clr.clearance);
        uz += clr.nz * (32 - clr.clearance);
      }
      const surf = sampleOceanSurface(ux, uz, 0);
      this.usvs.push({
        id: i,
        label: `USV-${String(i + 1).padStart(2, '0')}`,
        group: USV_GROUPS[i],
        x: ux,
        z: uz,
        psi: tpsi0,
        u: 9.5,
        v: 0,
        r: 0,
        y: surf.y,
        pitch: 0,
        roll: 0,
        tauU: 0,
        tauR: 0,
        esoDu: 0,
        esoDr: 0,
        cbfActive: false,
        hasLOS: true,
        inlierWeight: 1.0,
        goalX: ux,
        goalZ: uz,
      });

      this.baseUSVs.push({
        x: ux,
        z: uz,
        psi: tpsi0,
        u: 9.5,
        v: 0,
        r: 0,
        intU: 0,
        intPsi: 0,
      });

      const eso = new USVESO();
      eso.reset(9.5, 0);
      this.esos.push(eso);
    }

    this.uavs = [];
    for (let j = 0; j < NUM_UAV; j++) {
      const ang = (j / NUM_UAV) * Math.PI * 2 + 0.35;
      const rad = UAV_SLOT_RADII[j];
      const ax = tx0 + Math.cos(ang) * rad;
      const az = tz0 + Math.sin(ang) * rad;
      const ay = UAV_ALTITUDES[j];
      this.uavs.push({
        id: NUM_USV + j,
        label: `UAV-0${j + 1}`,
        x: ax,
        y: ay,
        z: az,
        vx: this.target.vx * 0.7,
        vy: 0,
        vz: this.target.vz * 0.7,
        yaw: tpsi0,
        pitch: 0,
        roll: 0,
        hasLOS: true,
        inlierWeight: 1.0,
        goalX: ax,
        goalY: ay,
        goalZ: az,
      });
    }

    // Both estimators start with identical small initial offset (~3.5m)
    const initEstX = tx0 + 2.6;
    const initEstZ = tz0 - 2.4;
    this.dekf = new DEKFSystem(NUM_AGENTS, initEstX, initEstZ, this.target.vx, this.target.vz);
    this.mcImmKla = new MCIMMKLASystem(NUM_AGENTS, initEstX, initEstZ, this.target.vx, this.target.vz);

    this.switchMask.fill(1);
    this.updateTopology(false, false);
    this.recordMetricsAndHistory(true);
  }

  setConfig(partial: Partial<ChallengeConfig>): void {
    this.config = { ...this.config, ...partial };
  }

  /**
   * Determines active automatic scheduled challenge windows so that even without
   * manual clicks, a full evaluation run naturally showcases switching topologies,
   * communication denial bursts, and island-skirting occlusion events.
   */
  private getEffectiveChallenges(): {
    commDenial: boolean;
    topoSwitching: boolean;
    impulseNoise: boolean;
    regime: Exclude<ManeuverMode, 'auto'>;
  } {
    const cycleT = this.t % 48.0;
    let regime: Exclude<ManeuverMode, 'auto'>;
    if (this.config.maneuverMode === 'auto') {
      if (cycleT < 16) regime = 'weaving';
      else if (cycleT < 32) regime = 'island_skirt';
      else regime = 'burst_turn';
    } else {
      regime = this.config.maneuverMode;
    }

    // Auto-scheduled realistic maritime challenge bursts
    const autoTopoSwitch =
      (cycleT >= 10 && cycleT <= 19) || (cycleT >= 30 && cycleT <= 38);
    const autoCommDenial =
      (cycleT >= 22 && cycleT <= 28.5) || (cycleT >= 41 && cycleT <= 45.5);

    return {
      commDenial: this.config.commDenial || autoCommDenial,
      topoSwitching: this.config.topoSwitching || autoTopoSwitch,
      impulseNoise: this.config.impulseNoise,
      regime,
    };
  }

  /**
   * Advances the entire physical + dual-track estimation/control loop by one FIXED_DT (0.02s) step.
   */
  step(): void {
    const dt = FIXED_DT;
    this.t += dt;
    this.stepCount++;

    const ch = this.getEffectiveChallenges();

    // 1. Advance Target Maneuver Trajectory (RK4)
    this.stepTargetRK4(dt, ch.regime);

    // 2. Update Dynamic Switching Air-Sea Communication Topology
    this.updateTopology(ch.commDenial, ch.topoSwitching);

    // 3. Prediction step for both estimators
    this.dekf.predict(dt);
    this.mcImmKla.predict(dt);

    // 4. Sensor Measurement Update every 3 RK4 steps (~16.7 Hz)
    if (this.stepCount % 3 === 0) {
      this.generateSharedMeasurements(ch.commDenial, ch.impulseNoise);
      this.dekf.updateAndConsensus(this.measurements, this.edges);
      this.mcImmKla.updateAndConsensus(this.measurements, this.edges);

      // Copy per-agent diagnostics onto rendered fleet
      for (let i = 0; i < NUM_USV; i++) {
        this.usvs[i].hasLOS = this.measurements[i].valid;
        this.usvs[i].inlierWeight = this.mcImmKla.nodes[i].lastMccWeight;
      }
      for (let j = 0; j < NUM_UAV; j++) {
        const idx = NUM_USV + j;
        this.uavs[j].hasLOS = this.measurements[idx].valid;
        this.uavs[j].inlierWeight = this.mcImmKla.nodes[idx].lastMccWeight;
      }
    }

    // 5. Compute Cooperative Tracking Controls & Integrate USV/UAV RK4 Dynamics (BOTH TRACKS)
    this.stepFleetRK4(dt);

    // 6. Compute Real-Time Dual-Track RMSE, Gain %, Events & Chart Telemetry
    this.recordMetricsAndHistory(false);
  }

  private stepTargetRK4(dt: number, regime: Exclude<ManeuverMode, 'auto'>): void {
    const tgt = this.target;
    tgt.activeRegime = regime;

    // Waypoint loop threading through the 6-island archipelago channels
    const waypoints: ReadonlyArray<[number, number]> = [
      [-110, 68],
      [92, 95],
      [118, -68],
      [96, -215],
      [-92, -210],
      [-108, -32],
      [-105, 195],
      [98, 225],
      [135, 42],
      [-45, -110],
    ];
    const wpPeriod = 14.5;
    const wpIdx = Math.floor(this.t / wpPeriod) % waypoints.length;
    const [wx, wz] = waypoints[wpIdx];

    const evalDeriv = (x: number, z: number, psi: number, spd: number, tCur: number) => {
      const toWp = Math.atan2(wz - z, wx - x);
      const errPsi = wrapAngle(toWp - psi);

      let omegaCmd = 0.72 * errPsi;
      let spdCmd = 10.4;

      if (regime === 'weaving') {
        omegaCmd += 0.32 * Math.sin(tCur * 0.82);
        spdCmd = 10.6 + 1.2 * Math.sin(tCur * 0.55);
      } else if (regime === 'island_skirt') {
        // Hug central island cliffs to force dramatic LOS occlusions
        const toCenter = Math.atan2(-18 - z, 12 - x);
        const tangent = toCenter + Math.PI * 0.46;
        const skirtErr = wrapAngle(tangent - psi);
        omegaCmd = 0.88 * skirtErr + 0.22 * Math.cos(tCur * 0.75);
        spdCmd = 11.2 + 1.0 * Math.cos(tCur * 0.9);
      } else {
        // burst_turn: abrupt speed surge + high-rate coordinated S-turns
        const turnSign = Math.sin(tCur * 0.52) >= 0 ? 1 : -1;
        omegaCmd = 0.45 * errPsi + turnSign * 0.34;
        spdCmd = 12.4 + 1.5 * Math.sin(tCur * 1.4);
      }

      // Island safety barrier for Target itself so it never grounds on cliffs
      const clr = getNearestIslandClearance(x, z);
      if (clr.clearance < 34) {
        const awayPsi = Math.atan2(clr.nz, clr.nx);
        const awayErr = wrapAngle(awayPsi - psi);
        const blend = Math.min(1, (34 - clr.clearance) / 22);
        omegaCmd = omegaCmd * (1 - blend) + 1.9 * awayErr * blend;
      }

      // Keep inside primary 440m tactical archipelago box
      const rOrigin = Math.hypot(x, z);
      if (rOrigin > 345) {
        const backPsi = Math.atan2(-z, -x);
        omegaCmd += 1.2 * wrapAngle(backPsi - psi);
      }

      omegaCmd = Math.max(-0.52, Math.min(0.52, omegaCmd));
      const aSpd = 1.6 * (spdCmd - spd);
      return {
        dx: Math.cos(psi) * spd,
        dz: Math.sin(psi) * spd,
        dpsi: omegaCmd,
        dspd: aSpd,
      };
    };

    const k1 = evalDeriv(tgt.x, tgt.z, tgt.psi, tgt.speed, this.t);
    const k2 = evalDeriv(
      tgt.x + 0.5 * dt * k1.dx,
      tgt.z + 0.5 * dt * k1.dz,
      tgt.psi + 0.5 * dt * k1.dpsi,
      tgt.speed + 0.5 * dt * k1.dspd,
      this.t + 0.5 * dt,
    );
    const k3 = evalDeriv(
      tgt.x + 0.5 * dt * k2.dx,
      tgt.z + 0.5 * dt * k2.dz,
      tgt.psi + 0.5 * dt * k2.dpsi,
      tgt.speed + 0.5 * dt * k2.dspd,
      this.t + 0.5 * dt,
    );
    const k4 = evalDeriv(
      tgt.x + dt * k3.dx,
      tgt.z + dt * k3.dz,
      tgt.psi + dt * k3.dpsi,
      tgt.speed + dt * k3.dspd,
      this.t + dt,
    );

    tgt.x += (dt / 6) * (k1.dx + 2 * k2.dx + 2 * k3.dx + k4.dx);
    tgt.z += (dt / 6) * (k1.dz + 2 * k2.dz + 2 * k3.dz + k4.dz);
    tgt.psi = wrapAngle(tgt.psi + (dt / 6) * (k1.dpsi + 2 * k2.dpsi + 2 * k3.dpsi + k4.dpsi));
    tgt.speed += (dt / 6) * (k1.dspd + 2 * k2.dspd + 2 * k3.dspd + k4.dspd);
    tgt.omega = k1.dpsi;
    tgt.vx = Math.cos(tgt.psi) * tgt.speed;
    tgt.vz = Math.sin(tgt.psi) * tgt.speed;

    // Calm, hull-averaged inertial wave seakeeping synced to ocean shader
    const sea = sampleHullSeakeeping(tgt.x, tgt.z, tgt.psi, this.t, 5.4, 1.8);
    const desPitch = Math.max(-0.085, Math.min(0.105, sea.pitch + 0.026));
    const desRoll = Math.max(-0.11, Math.min(0.11, sea.roll - Math.max(-0.5, Math.min(0.5, tgt.omega)) * 0.11));
    const aY = 1 - Math.exp(-dt / 0.22);
    const aP = 1 - Math.exp(-dt / 0.28);
    const aR = 1 - Math.exp(-dt / 0.34);
    tgt.y += (sea.y - tgt.y) * aY;
    tgt.pitch += (desPitch - tgt.pitch) * aP;
    tgt.roll += (desRoll - tgt.roll) * aR;
  }

  private updateTopology(commDenial: boolean, topoSwitching: boolean): void {
    // Markov topology switching flips link availability every 1.15s
    if (this.t - this.lastSwitchTime >= 1.15) {
      this.lastSwitchTime = this.t;
      for (let i = 0; i < NUM_AGENTS; i++) {
        for (let j = i + 1; j < NUM_AGENTS; j++) {
          const isSurfacePair = i < NUM_USV && j < NUM_USV;
          const keepProb = topoSwitching ? (isSurfacePair ? 0.56 : 0.78) : 0.94;
          const ok = this.prng.next() < keepProb ? 1 : 0;
          this.switchMask[i * NUM_AGENTS + j] = ok;
          this.switchMask[j * NUM_AGENTS + i] = ok;
        }
      }
    }

    const edges: CommEdge[] = [];
    const getPos = (idx: number): [number, number, number] => {
      if (idx < NUM_USV) {
        const u = this.usvs[idx];
        return [u.x, u.y + 5.5, u.z];
      }
      const a = this.uavs[idx - NUM_USV];
      return [a.x, a.y - 1.0, a.z];
    };

    // 1. UAV-UAV aerial backbone (ring + cross links up to 460m)
    for (let i = NUM_USV; i < NUM_AGENTS; i++) {
      const [ax, ay, az] = getPos(i);
      for (let j = i + 1; j < NUM_AGENTS; j++) {
        const [bx, by, bz] = getPos(j);
        const dist = Math.hypot(bx - ax, bz - az);
        if (dist > 470) continue;
        const denied = commDenial && ((i + j + Math.floor(this.t * 0.6)) % 4 === 0);
        const switchedOff = topoSwitching && this.switchMask[i * NUM_AGENTS + j] === 0;
        const los = hasLineOfSight3D(ax, ay, az, bx, by, bz);
        let status: CommEdge['status'] = 'active';
        if (!los) status = 'occluded';
        else if (denied || switchedOff) status = 'denied';
        edges.push({
          from: i,
          to: j,
          kind: 'uav-uav',
          status,
          strength: Math.max(0.25, 1 - dist / 520),
        });
      }
    }

    // 2. UAV-USV cross-domain relay links (each USV connects to nearest 2 UAVs within 360m)
    for (let i = 0; i < NUM_USV; i++) {
      const [ux, uy, uz] = getPos(i);
      const candidates: Array<{ j: number; dist: number }> = [];
      for (let j = NUM_USV; j < NUM_AGENTS; j++) {
        const [ax, , az] = getPos(j);
        const dist = Math.hypot(ax - ux, az - uz);
        if (dist <= 390) candidates.push({ j, dist });
      }
      candidates.sort((a, b) => a.dist - b.dist);
      const limit = Math.min(2, candidates.length);
      for (let k = 0; k < limit; k++) {
        const j = candidates[k].j;
        const [ax, ay, az] = getPos(j);
        const los = hasLineOfSight3D(ux, uy, uz, ax, ay, az);
        const denied = commDenial && ((i + j + Math.floor(this.t * 0.8)) % 3 === 0);
        const switchedOff = topoSwitching && this.switchMask[i * NUM_AGENTS + j] === 0;
        let status: CommEdge['status'] = 'active';
        if (!los) status = 'occluded';
        else if (denied || switchedOff) status = 'denied';
        edges.push({
          from: i,
          to: j,
          kind: 'uav-usv',
          status,
          strength: Math.max(0.2, 1 - candidates[k].dist / 420),
        });
      }
    }

    // 3. USV-USV intra-cluster & adjacent surface links (up to 235m)
    for (let i = 0; i < NUM_USV; i++) {
      const [ax, ay, az] = getPos(i);
      for (let j = i + 1; j < NUM_USV; j++) {
        const [bx, by, bz] = getPos(j);
        const dist = Math.hypot(bx - ax, bz - az);
        const sameGroup = this.usvs[i].group === this.usvs[j].group;
        if (dist > (sameGroup ? 265 : 195)) continue;
        const los = hasLineOfSight3D(ax, ay, az, bx, by, bz);
        const denied = commDenial && (this.switchMask[i * NUM_AGENTS + j] === 0 || (i + j) % 2 === 0);
        const switchedOff = topoSwitching && this.switchMask[i * NUM_AGENTS + j] === 0;
        let status: CommEdge['status'] = 'active';
        if (!los) status = 'occluded';
        else if (denied || switchedOff) status = 'denied';
        edges.push({
          from: i,
          to: j,
          kind: 'usv-usv',
          status,
          strength: Math.max(0.18, 1 - dist / 290),
        });
      }
    }

    this.edges = edges;
    if (this.stepCount % 5 === 0) {
      this.lambda2 = computeAlgebraicConnectivity(NUM_AGENTS, edges);
    }
  }

  private generateSharedMeasurements(commDenial: boolean, extraImpulse: boolean): void {
    const tx = this.target.x;
    const ty = this.target.y + 5.5;
    const tz = this.target.z;

    // Realistic heavy-tailed maritime multipath clutter + glint outlier parameters
    const outlierProb = extraImpulse ? 0.28 : 0.16;
    const outlierScale = extraImpulse ? 10.5 : 8.2;
    const dropProb = commDenial ? 0.24 : 0.09;

    for (let i = 0; i < NUM_AGENTS; i++) {
      const isUAV = i >= NUM_USV;
      const ax = isUAV ? this.uavs[i - NUM_USV].x : this.usvs[i].x;
      const ay = isUAV ? this.uavs[i - NUM_USV].y - 1.2 : this.usvs[i].y + 5.2;
      const az = isUAV ? this.uavs[i - NUM_USV].z : this.usvs[i].z;

      const dx = tx - ax;
      const dz = tz - az;
      const trueRange = Math.hypot(dx, dz);
      const trueBearing = Math.atan2(dz, dx);
      const maxRange = isUAV ? 520 : 340;

      const los = trueRange <= maxRange && hasLineOfSight3D(ax, ay, az, tx, ty, tz);
      const dropped = this.prng.next() < dropProb;
      const valid = los && !dropped;

      const sigmaR = isUAV ? 2.1 : 2.9;
      const sigmaB = isUAV ? 0.016 : 0.024;

      const m = this.measurements[i];
      m.agentId = i;
      m.isUAV = isUAV;
      m.ax = ax;
      m.az = az;
      m.valid = valid;
      m.sigmaR = sigmaR;
      m.sigmaB = sigmaB;

      if (valid) {
        const nr = this.prng.heavyTail(sigmaR, outlierProb, outlierScale);
        const nb = this.prng.heavyTail(sigmaB, outlierProb * 0.85, outlierScale * 0.9);
        m.range = Math.max(4, trueRange + nr.value);
        m.bearing = wrapAngle(trueBearing + nb.value);
        m.isTrueOutlier = nr.isOutlier || nb.isOutlier;
      } else {
        m.range = 0;
        m.bearing = 0;
        m.isTrueOutlier = false;
      }
    }
  }

  private waveDisturbance(x: number, z: number, psi: number, t: number): { du: number; dv: number; dr: number } {
    // Coherent ocean swell + cross-current + turbulent gust force on 3-DOF USV hull
    const phase1 = 0.025 * x + 0.018 * z - 0.95 * t;
    const phase2 = -0.032 * x + 0.029 * z - 1.35 * t;
    const fxWorld = 125 * Math.sin(phase1) + 65 * Math.cos(phase2) + 52;
    const fzWorld = 95 * Math.cos(phase1 * 0.8) - 58 * Math.sin(phase2) - 36;
    const c = Math.cos(psi);
    const s = Math.sin(psi);
    const du = fxWorld * c + fzWorld * s;
    const dv = -fxWorld * s + fzWorld * c;
    const dr = 85 * Math.sin(phase1 * 1.15 + 0.5) + 48 * Math.cos(phase2 * 0.9);
    return { du, dv, dr };
  }

  private rk4StepUSV(
    s: { x: number; z: number; psi: number; u: number; v: number; r: number },
    tauU: number,
    tauR: number,
    dt: number,
  ): void {
    const deriv = (x: number, z: number, psi: number, u: number, v: number, r: number, tCur: number) => {
      const dist = this.waveDisturbance(x, z, psi, tCur);
      const c = Math.cos(psi);
      const sn = Math.sin(psi);
      const dx = u * c - v * sn;
      const dz = u * sn + v * c;
      const dpsi = r;
      const du = (tauU + dist.du + M22 * v * r - (D11 + D11Q * Math.abs(u)) * u) / M11;
      const dv = (dist.dv - M11 * u * r - (D22 + D22Q * Math.abs(v)) * v) / M22;
      const dr = (tauR + dist.dr + (M11 - M22) * u * v - (D33 + D33Q * Math.abs(r)) * r) / M33;
      return { dx, dz, dpsi, du, dv, dr };
    };

    const k1 = deriv(s.x, s.z, s.psi, s.u, s.v, s.r, this.t);
    const k2 = deriv(
      s.x + 0.5 * dt * k1.dx,
      s.z + 0.5 * dt * k1.dz,
      s.psi + 0.5 * dt * k1.dpsi,
      s.u + 0.5 * dt * k1.du,
      s.v + 0.5 * dt * k1.dv,
      s.r + 0.5 * dt * k1.dr,
      this.t + 0.5 * dt,
    );
    const k3 = deriv(
      s.x + 0.5 * dt * k2.dx,
      s.z + 0.5 * dt * k2.dz,
      s.psi + 0.5 * dt * k2.dpsi,
      s.u + 0.5 * dt * k2.du,
      s.v + 0.5 * dt * k2.dv,
      s.r + 0.5 * dt * k2.dr,
      this.t + 0.5 * dt,
    );
    const k4 = deriv(
      s.x + dt * k3.dx,
      s.z + dt * k3.dz,
      s.psi + dt * k3.dpsi,
      s.u + dt * k3.du,
      s.v + dt * k3.dv,
      s.r + dt * k3.dr,
      this.t + dt,
    );

    s.x += (dt / 6) * (k1.dx + 2 * k2.dx + 2 * k3.dx + k4.dx);
    s.z += (dt / 6) * (k1.dz + 2 * k2.dz + 2 * k3.dz + k4.dz);
    s.psi = wrapAngle(s.psi + (dt / 6) * (k1.dpsi + 2 * k2.dpsi + 2 * k3.dpsi + k4.dpsi));
    s.u = Math.max(-4, Math.min(22.5, s.u + (dt / 6) * (k1.du + 2 * k2.du + 2 * k3.du + k4.du)));
    s.v = Math.max(-6, Math.min(6, s.v + (dt / 6) * (k1.dv + 2 * k2.dv + 2 * k3.dv + k4.dv)));
    s.r = Math.max(-1.6, Math.min(1.6, s.r + (dt / 6) * (k1.dr + 2 * k2.dr + 2 * k3.dr + k4.dr)));

    // Physical shoreline hard contact safety guard (prevents clipping inside island geometry)
    const clr = getNearestIslandClearance(s.x, s.z);
    if (clr.clearance < 8) {
      s.x += clr.nx * (8 - clr.clearance);
      s.z += clr.nz * (8 - clr.clearance);
      s.u *= 0.72;
    }
  }

  private enforceHullSeparation(): void {
    // Physical non-penetration invariant for 11.0m USV hulls & 12.4m Target hull
    // Guarantees visible open water between hulls even under worst-case island pinch maneuvers
    const minPeerDist = 16.0;
    const minTargetDist = 17.5;
    const tx = this.target.x;
    const tz = this.target.z;

    for (let pass = 0; pass < 3; pass++) {
      // 1. Inter-USV hull boundary separation
      for (let i = 0; i < NUM_USV; i++) {
        const a = this.usvs[i];
        for (let j = i + 1; j < NUM_USV; j++) {
          const b = this.usvs[j];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d < minPeerDist) {
            const nx = d > 1e-4 ? dx / d : Math.cos(i + j);
            const nz = d > 1e-4 ? dz / d : Math.sin(i + j);
            const corr = (minPeerDist - d) * 0.505;
            a.x -= nx * corr;
            a.z -= nz * corr;
            b.x += nx * corr;
            b.z += nz * corr;

            // Damp closing surge velocity component cleanly without jerky velocity spikes
            const vaAlong = (a.u * Math.cos(a.psi) - a.v * Math.sin(a.psi)) * nx +
                            (a.u * Math.sin(a.psi) + a.v * Math.cos(a.psi)) * nz;
            const vbAlong = (b.u * Math.cos(b.psi) - b.v * Math.sin(b.psi)) * nx +
                            (b.u * Math.sin(b.psi) + b.v * Math.cos(b.psi)) * nz;
            if (vaAlong > vbAlong) {
              a.u *= 0.90;
              b.u *= 0.90;
            }
            a.cbfActive = true;
            b.cbfActive = true;
          }
        }
      }

      // 2. USV-to-Target hull boundary separation
      for (let i = 0; i < NUM_USV; i++) {
        const u = this.usvs[i];
        const dx = u.x - tx;
        const dz = u.z - tz;
        const d = Math.hypot(dx, dz);
        if (d < minTargetDist) {
          const nx = d > 1e-4 ? dx / d : Math.cos(u.psi + Math.PI);
          const nz = d > 1e-4 ? dz / d : Math.sin(u.psi + Math.PI);
          const corr = minTargetDist - d + 0.05;
          u.x += nx * corr;
          u.z += nz * corr;
          u.u *= 0.92;
          u.cbfActive = true;
        }
        // Re-verify island shoreline hard guard after peer separation
        const clr = getNearestIslandClearance(u.x, u.z);
        if (clr.clearance < 8.5) {
          u.x += clr.nx * (8.5 - clr.clearance);
          u.z += clr.nz * (8.5 - clr.clearance);
        }
      }
    }
  }

  private stepFleetRK4(dt: number): void {
    // World-stabilized slowly-precessing encirclement frame (avoids unphysical 240m whips on sudden target turns)
    const ringPhase = 0.035 * this.t;

    // Precompute synchronized step-start kinematics for reciprocal multi-agent CBF-QP
    const usvKin: PeerKinematics[] = new Array(NUM_USV);
    const propSlots: Array<[number, number]> = new Array(NUM_USV);
    for (let i = 0; i < NUM_USV; i++) {
      const u = this.usvs[i];
      const c = Math.cos(u.psi);
      const s = Math.sin(u.psi);
      usvKin[i] = {
        x: u.x,
        z: u.z,
        vx: u.u * c - u.v * s,
        vz: u.u * s + u.v * c,
      };
      const nodeEst = this.mcImmKla.nodes[i].xFused;
      propSlots[i] = resolveSafeSlot(nodeEst[0], nodeEst[1], ringPhase + USV_SLOT_ANGLES[i], USV_SLOT_RADII[i]);
    }
    const teamEst = this.mcImmKla.getTeamEstimate();
    deconflictSlots(propSlots, teamEst.x, teamEst.z);

    const targetKin: PeerKinematics = {
      x: this.target.x,
      z: this.target.z,
      vx: this.target.vx,
      vz: this.target.vz,
    };

    // 1. Update Proposed USVs (ESO-CBF-CT) & Baseline USVs (APF-PID) in exact parallel
    for (let i = 0; i < NUM_USV; i++) {
      // --- Proposed USV i ---
      const usv = this.usvs[i];
      const nodeEst = this.mcImmKla.nodes[i].xFused;
      const slotAng = ringPhase + USV_SLOT_ANGLES[i];
      const slotRad = USV_SLOT_RADII[i];
      const [gxP, gzP] = propSlots[i];
      usv.goalX = gxP;
      usv.goalZ = gzP;

      const ctrlP = computeProposedUSVControl(
        i,
        usv,
        gxP,
        gzP,
        nodeEst[2],
        nodeEst[3],
        this.mcImmKla.teamEstimatedOmega,
        this.esos[i],
        usvKin,
        targetKin,
        M11,
        M33,
      );
      usv.tauU = ctrlP.tauU;
      usv.tauR = ctrlP.tauR;
      usv.cbfActive = ctrlP.cbfActive;

      this.rk4StepUSV(usv, ctrlP.tauU, ctrlP.tauR, dt);
      this.esos[i].step(usv.u, usv.r, ctrlP.tauU, ctrlP.tauR, M11, M33, dt);
      usv.esoDu = this.esos[i].dUHat;
      usv.esoDr = this.esos[i].dRHat;

      // --- Baseline USV i (Shadow Comparison Track A) ---
      const bUsv = this.baseUSVs[i];
      const baseEst = this.dekf.x[i];
      const [gxB, gzB] = resolveSafeSlot(baseEst[0], baseEst[1], slotAng, slotRad);

      const ctrlB = computeBaselineUSVControl(
        i,
        bUsv,
        gxB,
        gzB,
        this.baseUSVs,
        bUsv.intU,
        bUsv.intPsi,
        M11,
        M33,
      );
      bUsv.intU = ctrlB.nextIntU;
      bUsv.intPsi = ctrlB.nextIntPsi;
      this.rk4StepUSV(bUsv, ctrlB.tauU, ctrlB.tauR, dt);
    }

    // Physical non-penetration guard across all Proposed USV hulls + Target hull
    this.enforceHullSeparation();

    // Update smooth, composed inertial hull seakeeping after final resolved positions
    for (let i = 0; i < NUM_USV; i++) {
      const usv = this.usvs[i];
      const sea = sampleHullSeakeeping(usv.x, usv.z, usv.psi, this.t, 4.8, 1.65);
      const desPitch = Math.max(-0.08, Math.min(0.095, sea.pitch + Math.min(0.028, Math.max(0, usv.u) * 0.0014)));
      const desRoll = Math.max(-0.095, Math.min(0.095, sea.roll - Math.max(-0.6, Math.min(0.6, usv.r)) * 0.08));
      const aY = 1 - Math.exp(-dt / 0.24);
      const aP = 1 - Math.exp(-dt / 0.32);
      const aR = 1 - Math.exp(-dt / 0.38);
      usv.y += (sea.y - usv.y) * aY;
      usv.pitch += (desPitch - usv.pitch) * aP;
      usv.roll += (desRoll - usv.roll) * aR;
    }

    // 2. Update 5 Aerial Quadrotor UAVs (High-visibility over-the-horizon relay pentagon)
    for (let j = 0; j < NUM_UAV; j++) {
      const uav = this.uavs[j];
      const idx = NUM_USV + j;
      const est = this.mcImmKla.nodes[idx].xFused;
      const orbitAng = (j / NUM_UAV) * Math.PI * 2 + this.t * 0.085;
      const rad = UAV_SLOT_RADII[j];
      const gx = est[0] + Math.cos(orbitAng) * rad;
      const gz = est[1] + Math.sin(orbitAng) * rad;
      const gy = UAV_ALTITUDES[j] + 2.5 * Math.sin(this.t * 0.6 + j * 1.3);

      uav.goalX = gx;
      uav.goalY = gy;
      uav.goalZ = gz;

      const gustX = 1.4 * Math.sin(this.t * 0.9 + j * 2.1);
      const gustZ = 1.2 * Math.cos(this.t * 0.75 + j * 1.7);

      const axCmd = Math.max(-14, Math.min(14, 1.35 * (gx - uav.x) + 1.85 * (est[2] - uav.vx)));
      const azCmd = Math.max(-14, Math.min(14, 1.35 * (gz - uav.z) + 1.85 * (est[3] - uav.vz)));
      const ayCmd = Math.max(-6, Math.min(6, 2.2 * (gy - uav.y) - 2.4 * uav.vy));

      uav.vx += (axCmd - 0.14 * uav.vx + gustX * 0.15) * dt;
      uav.vz += (azCmd - 0.14 * uav.vz + gustZ * 0.15) * dt;
      uav.vy += (ayCmd - 0.25 * uav.vy) * dt;

      const hSpd = Math.hypot(uav.vx, uav.vz);
      if (hSpd > 24) {
        const s = 24 / hSpd;
        uav.vx *= s;
        uav.vz *= s;
      }

      uav.x += uav.vx * dt;
      uav.y += uav.vy * dt;
      uav.z += uav.vz * dt;

      // Orient UAV nose toward target estimate & compute aerodynamic pitch/roll tilt
      const targetYaw = Math.atan2(est[1] - uav.z, est[0] - uav.x);
      uav.yaw = wrapAngle(uav.yaw + 2.6 * wrapAngle(targetYaw - uav.yaw) * dt);

      const c = Math.cos(uav.yaw);
      const s = Math.sin(uav.yaw);
      const aFwd = axCmd * c + azCmd * s;
      const aRight = -axCmd * s + azCmd * c;
      uav.pitch = Math.max(-0.32, Math.min(0.32, -aFwd * 0.024));
      uav.roll = Math.max(-0.32, Math.min(0.32, aRight * 0.024));
    }
  }

  private updateEventIntervals(activeEvents: ChallengeEventType[]): void {
    const labels: Record<ChallengeEventType, string> = {
      comm_denial: '通信拒止',
      topo_switch: '拓扑切换',
      los_occlusion: '岛礁强遮挡',
      impulse_noise: '脉冲干扰',
    };
    const activeSet = new Set(activeEvents);

    // Close finished events
    for (const [type, interval] of this.openEvents.entries()) {
      if (!activeSet.has(type)) {
        interval.tEnd = this.t;
        this.openEvents.delete(type);
      }
    }

    // Open new events
    for (const type of activeEvents) {
      if (!this.openEvents.has(type)) {
        const interval: EventInterval = {
          type,
          label: labels[type],
          tStart: this.t,
          tEnd: null,
        };
        this.events.push(interval);
        this.openEvents.set(type, interval);
        if (this.events.length > 60) this.events.shift();
      }
    }
  }

  private recordMetricsAndHistory(forceSample: boolean): void {
    const tx = this.target.x;
    const tz = this.target.z;

    // 1. Localization RMSE across all 15 agents (true distributed swarm localization error)
    let sumLocSqBase = 0;
    let sumLocSqProp = 0;
    for (let i = 0; i < NUM_AGENTS; i++) {
      const bx = this.dekf.x[i][0] - tx;
      const bz = this.dekf.x[i][1] - tz;
      sumLocSqBase += bx * bx + bz * bz;

      const px = this.mcImmKla.nodes[i].xFused[0] - tx;
      const pz = this.mcImmKla.nodes[i].xFused[1] - tz;
      sumLocSqProp += px * px + pz * pz;
    }
    this.locInstBase = Math.sqrt(sumLocSqBase / NUM_AGENTS);
    this.locInstProp = Math.sqrt(sumLocSqProp / NUM_AGENTS);

    // 2. Cooperative Formation Tracking RMSE (distance from each USV to true ideal encirclement slot around true target)
    const ringPhase = 0.035 * this.t;
    let sumTrkSqBase = 0;
    let sumTrkSqProp = 0;
    for (let i = 0; i < NUM_USV; i++) {
      const idealAng = ringPhase + USV_SLOT_ANGLES[i];
      const idealRad = USV_SLOT_RADII[i];
      const [idealX, idealZ] = resolveSafeSlot(tx, tz, idealAng, idealRad);

      const dxb = this.baseUSVs[i].x - idealX;
      const dzb = this.baseUSVs[i].z - idealZ;
      sumTrkSqBase += dxb * dxb + dzb * dzb;

      const dxp = this.usvs[i].x - idealX;
      const dzp = this.usvs[i].z - idealZ;
      sumTrkSqProp += dxp * dxp + dzp * dzp;
    }
    this.trkInstBase = Math.sqrt(sumTrkSqBase / NUM_USV);
    this.trkInstProp = Math.sqrt(sumTrkSqProp / NUM_USV);

    // Accumulate after tiny 0.5s initialization transient
    if (this.t >= 0.5 || forceSample) {
      this.locSqSumBase += this.locInstBase * this.locInstBase;
      this.locSqSumProp += this.locInstProp * this.locInstProp;
      this.trkSqSumBase += this.trkInstBase * this.trkInstBase;
      this.trkSqSumProp += this.trkInstProp * this.trkInstProp;
      this.metricSamples++;
    }

    // Track challenge event curtains
    const ch = this.getEffectiveChallenges();
    const activeEvents: ChallengeEventType[] = [];
    if (ch.commDenial) activeEvents.push('comm_denial');
    if (ch.topoSwitching) activeEvents.push('topo_switch');
    if (ch.impulseNoise) activeEvents.push('impulse_noise');

    let usvOccluded = 0;
    for (let i = 0; i < NUM_USV; i++) {
      if (!this.usvs[i].hasLOS) usvOccluded++;
    }
    if (usvOccluded >= 4) activeEvents.push('los_occlusion');

    this.updateEventIntervals(activeEvents);

    // Record chart sample at 5 Hz (every 0.2s)
    if (forceSample || this.t - this.lastTelemetrySampleTime >= 0.2) {
      this.lastTelemetrySampleTime = this.t;
      const locGain = this.locInstBase > 1e-4 ? ((this.locInstBase - this.locInstProp) / this.locInstBase) * 100 : 0;
      const trkGain = this.trkInstBase > 1e-4 ? ((this.trkInstBase - this.trkInstProp) / this.trkInstBase) * 100 : 0;
      this.history.push({
        t: this.t,
        locBase: this.locInstBase,
        locProp: this.locInstProp,
        trkBase: this.trkInstBase,
        trkProp: this.trkInstProp,
        locGainPct: locGain,
        trkGainPct: trkGain,
      });
      if (this.history.length > this.maxHistoryPoints) {
        this.history.shift();
      }
    }
  }

  getSnapshot(): SimSnapshot {
    const n = Math.max(1, this.metricSamples);
    const locCumBase = Math.sqrt(this.locSqSumBase / n);
    const locCumProp = Math.sqrt(this.locSqSumProp / n);
    const trkCumBase = Math.sqrt(this.trkSqSumBase / n);
    const trkCumProp = Math.sqrt(this.trkSqSumProp / n);

    const locGainPct = locCumBase > 1e-4 ? ((locCumBase - locCumProp) / locCumBase) * 100 : 0;
    const trkGainPct = trkCumBase > 1e-4 ? ((trkCumBase - trkCumProp) / trkCumBase) * 100 : 0;

    let activeLinks = 0;
    for (let e = 0; e < this.edges.length; e++) {
      if (this.edges[e].status === 'active') activeLinks++;
    }

    let usvVis = 0;
    let uavVis = 0;
    let esoNormSum = 0;
    let cbfCount = 0;
    for (let i = 0; i < NUM_USV; i++) {
      if (this.usvs[i].hasLOS) usvVis++;
      esoNormSum += Math.hypot(this.usvs[i].esoDu, this.usvs[i].esoDr);
      if (this.usvs[i].cbfActive) cbfCount++;
    }
    for (let j = 0; j < NUM_UAV; j++) {
      if (this.uavs[j].hasLOS) uavVis++;
    }

    const activeEvents = Array.from(this.openEvents.keys());

    return {
      t: this.t,
      step: this.stepCount,
      target: this.target,
      usvs: this.usvs,
      uavs: this.uavs,
      estProposed: this.mcImmKla.getTeamEstimate(),
      estBaseline: this.dekf.getTeamEstimate(),
      baseUsvPos: this.baseUSVs.map((b) => ({ x: b.x, z: b.z, psi: b.psi })),
      edges: this.edges,
      locRmseInstBase: this.locInstBase,
      locRmseInstProp: this.locInstProp,
      trkRmseInstBase: this.trkInstBase,
      trkRmseInstProp: this.trkInstProp,
      locRmseCumBase: locCumBase,
      locRmseCumProp: locCumProp,
      trkRmseCumBase: trkCumBase,
      trkRmseCumProp: trkCumProp,
      locGainPct,
      trkGainPct,
      diag: {
        immProbs: this.mcImmKla.teamImmProbs,
        mccMeanWeight: this.mcImmKla.meanMccWeight,
        outlierRejectionPct:
          this.mcImmKla.totalTrueOutliers > 0
            ? (this.mcImmKla.rejectedOutliers / this.mcImmKla.totalTrueOutliers) * 100
            : 100,
        lambda2: this.lambda2,
        activeLinks,
        totalCandidateLinks: this.edges.length,
        usvVisibleCount: usvVis,
        uavVisibleCount: uavVis,
        losOcclusionPct: ((NUM_AGENTS - usvVis - uavVis) / NUM_AGENTS) * 100,
        esoDisturbanceNorm: esoNormSum / NUM_USV,
        cbfActiveCount: cbfCount,
        ellipseMajor: this.mcImmKla.ellipse.major,
        ellipseMinor: this.mcImmKla.ellipse.minor,
        ellipseAngle: this.mcImmKla.ellipse.angle,
      },
      activeEvents,
    };
  }

  exportCSV(): string {
    const header =
      'time_s,loc_rmse_baseline_m,loc_rmse_proposed_m,loc_gain_pct,trk_rmse_baseline_m,trk_rmse_proposed_m,trk_gain_pct\n';
    const rows = this.history.map(
      (s) =>
        `${s.t.toFixed(2)},${s.locBase.toFixed(3)},${s.locProp.toFixed(3)},${s.locGainPct.toFixed(2)},${s.trkBase.toFixed(3)},${s.trkProp.toFixed(3)},${s.trkGainPct.toFixed(2)}`,
    );
    return header + rows.join('\n');
  }
}
