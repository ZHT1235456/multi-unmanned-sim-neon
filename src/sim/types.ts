export type ManeuverMode = 'auto' | 'weaving' | 'island_skirt' | 'burst_turn';

export type ChallengeEventType =
  | 'comm_denial'
  | 'topo_switch'
  | 'los_occlusion'
  | 'impulse_noise';

export interface IslandLobe {
  ox: number;
  oz: number;
  rx: number;
  rz: number;
  height: number;
  rot: number;
}

export interface IslandDef {
  id: string;
  name: string;
  cx: number;
  cz: number;
  baseRadius: number;
  maxHeight: number;
  seed: number;
  lobes: IslandLobe[];
}

export interface USVState {
  id: number;
  label: string;
  group: 0 | 1 | 2; // 3 USV clusters: 3 + 3 + 4 = 10
  x: number;
  z: number;
  psi: number; // heading rad (0 = +X, PI/2 = +Z)
  u: number;   // surge speed m/s
  v: number;   // sway speed m/s
  r: number;   // yaw rate rad/s
  // Visual surface pose derived from exact Gerstner wave heightfield
  y: number;
  pitch: number;
  roll: number;
  // Control & ESO diagnostics
  tauU: number;
  tauR: number;
  esoDu: number;
  esoDr: number;
  cbfActive: boolean;
  hasLOS: boolean;
  inlierWeight: number;
  // Desired tracking point
  goalX: number;
  goalZ: number;
}

export interface UAVState {
  id: number;
  label: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  roll: number;
  hasLOS: boolean;
  inlierWeight: number;
  goalX: number;
  goalY: number;
  goalZ: number;
}

export interface TargetState {
  x: number;
  z: number;
  psi: number;
  speed: number;
  vx: number;
  vz: number;
  omega: number;
  y: number;
  pitch: number;
  roll: number;
  activeRegime: Exclude<ManeuverMode, 'auto'>;
}

export interface CommEdge {
  from: number; // 0..9 USV, 10..14 UAV
  to: number;
  kind: 'uav-uav' | 'uav-usv' | 'usv-usv';
  status: 'active' | 'occluded' | 'denied';
  strength: number; // 0..1
}

export interface ChallengeConfig {
  commDenial: boolean;
  topoSwitching: boolean;
  impulseNoise: boolean;
  maneuverMode: ManeuverMode;
}

export interface EventInterval {
  type: ChallengeEventType;
  label: string;
  tStart: number;
  tEnd: number | null; // null while ongoing
}

export interface TelemetrySample {
  t: number;
  locBase: number;
  locProp: number;
  trkBase: number;
  trkProp: number;
  locGainPct: number;
  trkGainPct: number;
}

export interface AlgorithmDiagnostics {
  // IMM 3-mode posterior probabilities [CV, CT-L, CT-R]
  immProbs: [number, number, number];
  // MCC average correntropy weight & cumulative outlier rejection ratio
  mccMeanWeight: number;
  outlierRejectionPct: number;
  // Topology algebraic connectivity lambda_2(L) & active links
  lambda2: number;
  activeLinks: number;
  totalCandidateLinks: number;
  // LOS visibility & occlusion percentage across USVs / UAVs
  usvVisibleCount: number;
  uavVisibleCount: number;
  losOcclusionPct: number;
  // ESO wave disturbance norm & CBF active interventions
  esoDisturbanceNorm: number;
  cbfActiveCount: number;
  // Uncertainty 2-sigma ellipse of proposed estimate
  ellipseMajor: number;
  ellipseMinor: number;
  ellipseAngle: number;
}

export interface TrackEstimate {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface SimSnapshot {
  t: number;
  step: number;
  target: TargetState;
  // Proposed track (rendered as primary fleet)
  usvs: USVState[];
  uavs: UAVState[];
  estProposed: TrackEstimate;
  // Baseline track (shadow-simulated in exact lockstep)
  estBaseline: TrackEstimate;
  baseUsvPos: Array<{ x: number; z: number; psi: number }>;
  // Communication edges & sensing rays
  edges: CommEdge[];
  // Live & cumulative KPIs
  locRmseInstBase: number;
  locRmseInstProp: number;
  trkRmseInstBase: number;
  trkRmseInstProp: number;
  locRmseCumBase: number;
  locRmseCumProp: number;
  trkRmseCumBase: number;
  trkRmseCumProp: number;
  locGainPct: number;
  trkGainPct: number;
  // Diagnostics driven by backend algorithm
  diag: AlgorithmDiagnostics;
  // Active challenge flags (including auto-scheduled bursts)
  activeEvents: ChallengeEventType[];
}
