import { covariance2DEllipse, mat4Copy, mat4Identity, mat4Inv, mat4Mul, mat4MulAT, mat4Vec, wrapAngle } from './math4';
import { getNearestIslandClearance, ISLANDS } from './terrain';
import type { CommEdge, USVState } from './types';

export interface SensorMeasurement {
  agentId: number;
  isUAV: boolean;
  ax: number;
  az: number;
  valid: boolean;
  range: number;
  bearing: number;
  sigmaR: number;
  sigmaB: number;
  isTrueOutlier: boolean;
}

// ============================================================================
//  TRACK 1 — TRADITIONAL BASELINE: D-EKF (Distributed Consensus EKF)
// ============================================================================

export class DEKFSystem {
  readonly numAgents: number;
  readonly x: Float64Array[]; // [x, z, vx, vz] per agent
  readonly P: Float64Array[]; // 4x4 covariance per agent
  private readonly xTmp: Float64Array[];
  private readonly F = new Float64Array(16);
  private readonly Q = new Float64Array(16);
  private readonly FP = new Float64Array(16);
  private readonly Ppred = new Float64Array(16);

  constructor(numAgents: number, initX: number, initZ: number, initVx: number, initVz: number) {
    this.numAgents = numAgents;
    this.x = [];
    this.P = [];
    this.xTmp = [];
    for (let i = 0; i < numAgents; i++) {
      const xi = new Float64Array([initX, initZ, initVx, initVz]);
      const Pi = mat4Identity(new Float64Array(16), 16.0);
      Pi[10] = 6.0;
      Pi[15] = 6.0;
      this.x.push(xi);
      this.P.push(Pi);
      this.xTmp.push(new Float64Array(4));
    }
  }

  reset(initX: number, initZ: number, initVx: number, initVz: number): void {
    for (let i = 0; i < this.numAgents; i++) {
      this.x[i][0] = initX;
      this.x[i][1] = initZ;
      this.x[i][2] = initVx;
      this.x[i][3] = initVz;
      mat4Identity(this.P[i], 16.0);
      this.P[i][10] = 6.0;
      this.P[i][15] = 6.0;
    }
  }

  predict(dt: number): void {
    const F = this.F;
    mat4Identity(F, 1);
    F[2] = dt;
    F[7] = dt;

    // Properly tuned CV process noise (qAcc = 3.2 m^2/s^4)
    const qa = 3.2;
    const dt2 = dt * dt;
    const dt3 = dt2 * dt;
    const dt4 = dt3 * dt;
    const Q = this.Q;
    Q.fill(0);
    Q[0] = 0.25 * dt4 * qa + 0.015 * dt;
    Q[2] = 0.5 * dt3 * qa;
    Q[5] = 0.25 * dt4 * qa + 0.015 * dt;
    Q[7] = 0.5 * dt3 * qa;
    Q[8] = 0.5 * dt3 * qa;
    Q[10] = dt2 * qa + 0.06 * dt;
    Q[13] = 0.5 * dt3 * qa;
    Q[15] = dt2 * qa + 0.06 * dt;

    for (let i = 0; i < this.numAgents; i++) {
      const xi = this.x[i];
      xi[0] += xi[2] * dt;
      xi[1] += xi[3] * dt;
      // Mild velocity damping prevents divergence during extended occlusion
      xi[2] *= 1 - 0.015 * dt;
      xi[3] *= 1 - 0.015 * dt;

      mat4Mul(F, this.P[i], this.FP);
      mat4MulAT(this.FP, F, this.Ppred);
      const Pi = this.P[i];
      for (let k = 0; k < 16; k++) {
        Pi[k] = this.Ppred[k] + Q[k];
      }
      // Keep covariance bounded during prolonged denial
      Pi[0] = Math.min(Pi[0], 950);
      Pi[5] = Math.min(Pi[5], 950);
      Pi[10] = Math.min(Pi[10], 85);
      Pi[15] = Math.min(Pi[15], 85);
    }
  }

  updateAndConsensus(measurements: SensorMeasurement[], edges: CommEdge[]): void {
    // 1. Standard EKF polar range-bearing measurement update
    for (let i = 0; i < this.numAgents; i++) {
      const m = measurements[i];
      if (!m.valid) continue;

      const xi = this.x[i];
      const Pi = this.P[i];
      const dx = xi[0] - m.ax;
      const dz = xi[1] - m.az;
      const r2 = Math.max(4.0, dx * dx + dz * dz);
      const r = Math.sqrt(r2);

      const h0 = r;
      const h1 = Math.atan2(dz, dx);
      const e0 = m.range - h0;
      const e1 = wrapAngle(m.bearing - h1);

      // Jacobian H (2x4): row0 = [dx/r, dz/r, 0, 0], row1 = [-dz/r2, dx/r2, 0, 0]
      const H00 = dx / r;
      const H01 = dz / r;
      const H10 = -dz / r2;
      const H11 = dx / r2;

      // PH^T (4x2)
      const PH00 = Pi[0] * H00 + Pi[1] * H01;
      const PH01 = Pi[0] * H10 + Pi[1] * H11;
      const PH10 = Pi[4] * H00 + Pi[5] * H01;
      const PH11 = Pi[4] * H10 + Pi[5] * H11;
      const PH20 = Pi[8] * H00 + Pi[9] * H01;
      const PH21 = Pi[8] * H10 + Pi[9] * H11;
      const PH30 = Pi[12] * H00 + Pi[13] * H01;
      const PH31 = Pi[12] * H10 + Pi[13] * H11;

      const rVar = m.sigmaR * m.sigmaR;
      const bVar = m.sigmaB * m.sigmaB;

      // S = H P H^T + R (2x2)
      const S00 = H00 * PH00 + H01 * PH10 + rVar;
      const S01 = H00 * PH01 + H01 * PH11;
      const S10 = H10 * PH00 + H11 * PH10;
      const S11 = H10 * PH01 + H11 * PH11 + bVar;
      const det = S00 * S11 - S01 * S10;
      if (Math.abs(det) < 1e-10) continue;
      const invDet = 1 / det;
      const iS00 = S11 * invDet;
      const iS01 = -S01 * invDet;
      const iS10 = -S10 * invDet;
      const iS11 = S00 * invDet;

      // Kalman Gain K = P H^T S^-1 (4x2)
      const K00 = PH00 * iS00 + PH01 * iS10;
      const K01 = PH00 * iS01 + PH01 * iS11;
      const K10 = PH10 * iS00 + PH11 * iS10;
      const K11 = PH10 * iS01 + PH11 * iS11;
      const K20 = PH20 * iS00 + PH21 * iS10;
      const K21 = PH20 * iS01 + PH21 * iS11;
      const K30 = PH30 * iS00 + PH31 * iS10;
      const K31 = PH30 * iS01 + PH31 * iS11;

      // Soft physical clamp on innovation update only at extreme numerical overflow (>90m)
      const dX = Math.max(-65, Math.min(65, K00 * e0 + K01 * e1));
      const dZ = Math.max(-65, Math.min(65, K10 * e0 + K11 * e1));
      const dVx = Math.max(-22, Math.min(22, K20 * e0 + K21 * e1));
      const dVz = Math.max(-22, Math.min(22, K30 * e0 + K31 * e1));

      xi[0] += dX;
      xi[1] += dZ;
      xi[2] = Math.max(-26, Math.min(26, xi[2] + dVx));
      xi[3] = Math.max(-26, Math.min(26, xi[3] + dVz));

      // P = (I - K H) P
      const KH00 = K00 * H00 + K01 * H10;
      const KH01 = K00 * H01 + K01 * H11;
      const KH10 = K10 * H00 + K11 * H10;
      const KH11 = K10 * H01 + K11 * H11;
      const KH20 = K20 * H00 + K21 * H10;
      const KH21 = K20 * H01 + K21 * H11;
      const KH30 = K30 * H00 + K31 * H10;
      const KH31 = K30 * H01 + K31 * H11;

      const p0 = Pi[0], p1 = Pi[1], p2 = Pi[2], p3 = Pi[3];
      const p4 = Pi[4], p5 = Pi[5], p6 = Pi[6], p7 = Pi[7];

      Pi[0] = Math.max(0.35, p0 - (KH00 * p0 + KH01 * p4));
      Pi[1] = p1 - (KH00 * p1 + KH01 * p5);
      Pi[2] = p2 - (KH00 * p2 + KH01 * p6);
      Pi[3] = p3 - (KH00 * p3 + KH01 * p7);

      Pi[4] = p4 - (KH10 * p0 + KH11 * p4);
      Pi[5] = Math.max(0.35, p5 - (KH10 * p1 + KH11 * p5));
      Pi[6] = p6 - (KH10 * p2 + KH11 * p6);
      Pi[7] = p7 - (KH10 * p3 + KH11 * p7);

      Pi[8] -= KH20 * p0 + KH21 * p4;
      Pi[9] -= KH20 * p1 + KH21 * p5;
      Pi[10] = Math.max(0.2, Pi[10] - (KH20 * p2 + KH21 * p6));
      Pi[11] -= KH20 * p3 + KH21 * p7;

      Pi[12] -= KH30 * p0 + KH31 * p4;
      Pi[13] -= KH30 * p1 + KH31 * p5;
      Pi[14] -= KH30 * p2 + KH31 * p6;
      Pi[15] = Math.max(0.2, Pi[15] - (KH30 * p3 + KH31 * p7));
    }

    // 2. Classic 1-step Euclidean state consensus over active links
    const alpha = 0.22;
    for (let i = 0; i < this.numAgents; i++) {
      const dst = this.xTmp[i];
      const src = this.x[i];
      dst[0] = src[0];
      dst[1] = src[1];
      dst[2] = src[2];
      dst[3] = src[3];
    }

    const deg = new Int32Array(this.numAgents);
    for (let e = 0; e < edges.length; e++) {
      const edge = edges[e];
      if (edge.status !== 'active') continue;
      deg[edge.from]++;
      deg[edge.to]++;
    }

    for (let e = 0; e < edges.length; e++) {
      const edge = edges[e];
      if (edge.status !== 'active') continue;
      const a = edge.from;
      const b = edge.to;
      const wa = alpha / Math.max(1, deg[a]);
      const wb = alpha / Math.max(1, deg[b]);
      const xa = this.x[a];
      const xb = this.x[b];
      const ta = this.xTmp[a];
      const tb = this.xTmp[b];
      for (let k = 0; k < 4; k++) {
        ta[k] += wa * (xb[k] - xa[k]);
        tb[k] += wb * (xa[k] - xb[k]);
      }
    }

    for (let i = 0; i < this.numAgents; i++) {
      const dst = this.x[i];
      const src = this.xTmp[i];
      dst[0] = src[0];
      dst[1] = src[1];
      dst[2] = src[2];
      dst[3] = src[3];
    }
  }

  getTeamEstimate(): { x: number; z: number; vx: number; vz: number } {
    let sx = 0, sz = 0, svx = 0, svz = 0;
    for (let i = 0; i < this.numAgents; i++) {
      sx += this.x[i][0];
      sz += this.x[i][1];
      svx += this.x[i][2];
      svz += this.x[i][3];
    }
    const inv = 1 / this.numAgents;
    return { x: sx * inv, z: sz * inv, vx: svx * inv, vz: svz * inv };
  }
}

// ============================================================================
//  TRACK 2 — ORIGINAL PROPOSED: MC-IMM-KLA
//  Maximum-Correntropy Interacting-Multiple-Model Kullback-Leibler Consensus
// ============================================================================

const NUM_MODES = 3;
// Mode 0: CV (omega = 0), Mode 1: CT-Left (+0.21 rad/s), Mode 2: CT-Right (-0.21 rad/s)
const MODE_OMEGAS = [0.0, 0.21, -0.21];
// Markov transition matrix Pi[from * 3 + to]
const MARKOV_PI = [
  0.88, 0.06, 0.06,
  0.07, 0.89, 0.04,
  0.07, 0.04, 0.89,
];

interface IMMNode {
  // Per-mode state & covariance
  x: [Float64Array, Float64Array, Float64Array];
  P: [Float64Array, Float64Array, Float64Array];
  // Per-mode information matrix Omega = P^-1 and information vector q = Omega * x
  Omega: [Float64Array, Float64Array, Float64Array];
  q: [Float64Array, Float64Array, Float64Array];
  OmegaTmp: [Float64Array, Float64Array, Float64Array];
  qTmp: [Float64Array, Float64Array, Float64Array];
  // IMM mode probabilities
  mu: [number, number, number];
  // Fused node output
  xFused: Float64Array;
  PFused: Float64Array;
  // Last MCC weight & local Fisher trace
  lastMccWeight: number;
  fisherGain: number;
  staleCount: number;
}

export class MCIMMKLASystem {
  readonly numAgents: number;
  readonly nodes: IMMNode[] = [];

  // Reusable scratch buffers (zero GC)
  private readonly F = new Float64Array(16);
  private readonly FP = new Float64Array(16);
  private readonly Ptmp = new Float64Array(16);
  private readonly mixX: [Float64Array, Float64Array, Float64Array] = [
    new Float64Array(4),
    new Float64Array(4),
    new Float64Array(4),
  ];
  private readonly mixP: [Float64Array, Float64Array, Float64Array] = [
    new Float64Array(16),
    new Float64Array(16),
    new Float64Array(16),
  ];
  private readonly modeLogLik = new Float64Array(3);
  private readonly cBar = new Float64Array(3);

  // Live diagnostics exposed to HUD
  meanMccWeight = 1.0;
  totalTrueOutliers = 0;
  rejectedOutliers = 0;
  teamImmProbs: [number, number, number] = [0.6, 0.2, 0.2];
  teamEstimatedOmega = 0;
  ellipse = { major: 3.0, minor: 2.5, angle: 0 };

  constructor(numAgents: number, initX: number, initZ: number, initVx: number, initVz: number) {
    this.numAgents = numAgents;
    for (let i = 0; i < numAgents; i++) {
      const mkVec = () => new Float64Array([initX, initZ, initVx, initVz]);
      const mkP = () => {
        const p = mat4Identity(new Float64Array(16), 12.0);
        p[10] = 4.5;
        p[15] = 4.5;
        return p;
      };
      this.nodes.push({
        x: [mkVec(), mkVec(), mkVec()],
        P: [mkP(), mkP(), mkP()],
        Omega: [new Float64Array(16), new Float64Array(16), new Float64Array(16)],
        q: [new Float64Array(4), new Float64Array(4), new Float64Array(4)],
        OmegaTmp: [new Float64Array(16), new Float64Array(16), new Float64Array(16)],
        qTmp: [new Float64Array(4), new Float64Array(4), new Float64Array(4)],
        mu: [0.54, 0.23, 0.23],
        xFused: mkVec(),
        PFused: mkP(),
        lastMccWeight: 1.0,
        fisherGain: 0,
        staleCount: 0,
      });
    }
  }

  reset(initX: number, initZ: number, initVx: number, initVz: number): void {
    this.meanMccWeight = 1.0;
    this.totalTrueOutliers = 0;
    this.rejectedOutliers = 0;
    this.teamImmProbs = [0.54, 0.23, 0.23];
    this.teamEstimatedOmega = 0;
    for (let i = 0; i < this.numAgents; i++) {
      const node = this.nodes[i];
      node.mu = [0.54, 0.23, 0.23];
      node.lastMccWeight = 1.0;
      node.fisherGain = 0;
      node.staleCount = 0;
      for (let m = 0; m < NUM_MODES; m++) {
        node.x[m][0] = initX;
        node.x[m][1] = initZ;
        node.x[m][2] = initVx;
        node.x[m][3] = initVz;
        mat4Identity(node.P[m], 12.0);
        node.P[m][10] = 4.5;
        node.P[m][15] = 4.5;
      }
      node.xFused.set(node.x[0]);
      mat4Copy(node.PFused, node.P[0]);
    }
  }

  private buildModeTransition(omega: number, dt: number, outF: Float64Array): void {
    mat4Identity(outF, 1);
    if (Math.abs(omega) < 1e-5) {
      outF[2] = dt;
      outF[7] = dt;
    } else {
      const wdt = omega * dt;
      const s = Math.sin(wdt);
      const c = Math.cos(wdt);
      const invW = 1 / omega;
      outF[2] = s * invW;
      outF[3] = -(1 - c) * invW;
      outF[6] = (1 - c) * invW;
      outF[7] = s * invW;
      outF[10] = c;
      outF[11] = -s;
      outF[14] = s;
      outF[15] = c;
    }
  }

  predict(dt: number): void {
    const dt2 = dt * dt;
    const dt3 = dt2 * dt;
    const dt4 = dt3 * dt;

    for (let i = 0; i < this.numAgents; i++) {
      const node = this.nodes[i];

      // Step 1: IMM Interaction / Mixing across 3 modes
      for (let m = 0; m < NUM_MODES; m++) {
        let cb = 0;
        for (let r = 0; r < NUM_MODES; r++) {
          cb += MARKOV_PI[r * 3 + m] * node.mu[r];
        }
        this.cBar[m] = Math.max(1e-6, cb);
      }

      for (let m = 0; m < NUM_MODES; m++) {
        const mx = this.mixX[m];
        mx.fill(0);
        for (let r = 0; r < NUM_MODES; r++) {
          const muRM = (MARKOV_PI[r * 3 + m] * node.mu[r]) / this.cBar[m];
          const xr = node.x[r];
          mx[0] += muRM * xr[0];
          mx[1] += muRM * xr[1];
          mx[2] += muRM * xr[2];
          mx[3] += muRM * xr[3];
        }
        const mp = this.mixP[m];
        mp.fill(0);
        for (let r = 0; r < NUM_MODES; r++) {
          const muRM = (MARKOV_PI[r * 3 + m] * node.mu[r]) / this.cBar[m];
          const Pr = node.P[r];
          const xr = node.x[r];
          const d0 = xr[0] - mx[0];
          const d1 = xr[1] - mx[1];
          const d2 = xr[2] - mx[2];
          const d3 = xr[3] - mx[3];
          const d = [d0, d1, d2, d3];
          for (let a = 0; a < 4; a++) {
            for (let b = 0; b < 4; b++) {
              mp[a * 4 + b] += muRM * (Pr[a * 4 + b] + d[a] * d[b]);
            }
          }
        }
      }

      // Step 2: Mode-conditioned kinematic propagation
      for (let m = 0; m < NUM_MODES; m++) {
        const omega = MODE_OMEGAS[m];
        this.buildModeTransition(omega, dt, this.F);
        mat4Vec(this.F, this.mixX[m], node.x[m]);
        // Keep physical speed bounded
        node.x[m][2] = Math.max(-24, Math.min(24, node.x[m][2]));
        node.x[m][3] = Math.max(-24, Math.min(24, node.x[m][3]));

        mat4Mul(this.F, this.mixP[m], this.FP);
        mat4MulAT(this.FP, this.F, this.Ptmp);

        const qa = m === 0 ? 2.6 : 5.2;
        const Pm = node.P[m];
        mat4Copy(Pm, this.Ptmp);
        Pm[0] += 0.25 * dt4 * qa + 0.015 * dt;
        Pm[2] += 0.5 * dt3 * qa;
        Pm[5] += 0.25 * dt4 * qa + 0.015 * dt;
        Pm[7] += 0.5 * dt3 * qa;
        Pm[8] += 0.5 * dt3 * qa;
        Pm[10] += dt2 * qa + 0.08 * dt;
        Pm[13] += 0.5 * dt3 * qa;
        Pm[15] += dt2 * qa + 0.08 * dt;

        // Guard covariance bounds (prevent overconfidence collapse or blackout blowup)
        Pm[0] = Math.max(0.45, Math.min(380, Pm[0]));
        Pm[5] = Math.max(0.45, Math.min(380, Pm[5]));
        Pm[10] = Math.max(0.25, Math.min(48, Pm[10]));
        Pm[15] = Math.max(0.25, Math.min(48, Pm[15]));
      }

      this.fuseNodeModes(node);
    }
  }

  updateAndConsensus(measurements: SensorMeasurement[], edges: CommEdge[]): void {
    const sigmaC = 2.85; // Adaptive MCC Gaussian kernel bandwidth

    let mccSum = 0;
    let mccCount = 0;

    // 1. Convert each node's predicted (x, P) to prior information form (Omega^-, q^-)
    //    and compute Maximum-Correntropy weighted local measurement information (dOmega, dq)
    const dOmegaList: Float64Array[][] = [];
    const dQList: Float64Array[][] = [];

    for (let i = 0; i < this.numAgents; i++) {
      const node = this.nodes[i];
      const meas = measurements[i];
      node.fisherGain = 0;
      let nodeMccWeight = 1.0;

      const nodeDO: Float64Array[] = [];
      const nodeDQ: Float64Array[] = [];

      for (let m = 0; m < NUM_MODES; m++) {
        const xm = node.x[m];
        const Pm = node.P[m];
        const Om = node.Omega[m];
        const qm = node.q[m];

        mat4Inv(Pm, Om);
        mat4Vec(Om, xm, qm);

        const dO = new Float64Array(16);
        const dQ = new Float64Array(4);
        nodeDO.push(dO);
        nodeDQ.push(dQ);

        this.modeLogLik[m] = 0;

        if (meas.valid) {
          const dx = xm[0] - meas.ax;
          const dz = xm[1] - meas.az;
          const r2 = Math.max(4.0, dx * dx + dz * dz);
          const r = Math.sqrt(r2);

          const e0 = meas.range - r;
          const e1 = wrapAngle(meas.bearing - Math.atan2(dz, dx));

          const H00 = dx / r;
          const H01 = dz / r;
          const H10 = -dz / r2;
          const H11 = dx / r2;

          // Innovation covariance S = H P^- H^T + R0
          const PH00 = Pm[0] * H00 + Pm[1] * H01;
          const PH01 = Pm[0] * H10 + Pm[1] * H11;
          const PH10 = Pm[4] * H00 + Pm[5] * H01;
          const PH11 = Pm[4] * H10 + Pm[5] * H11;

          const rVar = meas.sigmaR * meas.sigmaR;
          const bVar = meas.sigmaB * meas.sigmaB;

          const S00 = H00 * PH00 + H01 * PH10 + rVar;
          const S01 = H00 * PH01 + H01 * PH11;
          const S11 = H10 * PH01 + H11 * PH11 + bVar;
          const detS = Math.max(1e-8, S00 * S11 - S01 * S01);

          // Normalized innovation squared (Mahalanobis squared)
          const invDetS = 1 / detS;
          const d2 = (S11 * e0 * e0 - 2 * S01 * e0 * e1 + S00 * e1 * e1) * invDetS;

          // Maximum Correntropy Criterion (MCC) Gaussian kernel weight
          // Adaptive bandwidth widens cleanly only if node has been starved/occluded for >1.5s
          const adaptiveSigma = node.staleCount > 12 ? 6.0 : sigmaC;
          const inv2s2 = 1 / (2 * adaptiveSigma * adaptiveSigma);
          const L = Math.exp(-d2 * inv2s2);

          if (m === 0) nodeMccWeight = L;
          else nodeMccWeight = Math.max(nodeMccWeight, L);

          const d2Clip = Math.min(d2, 9.0);
          this.modeLogLik[m] = -0.5 * (Math.log(detS) + d2Clip);

          // Local robust information increment: deltaOmega = L * H^T R0^-1 H
          const wR = L / rVar;
          const wB = L / bVar;

          const dO00 = wR * H00 * H00 + wB * H10 * H10;
          const dO01 = wR * H00 * H01 + wB * H10 * H11;
          const dO11 = wR * H01 * H01 + wB * H11 * H11;

          dO[0] = dO00;
          dO[1] = dO01;
          dO[4] = dO01;
          dO[5] = dO11;

          const y0 = e0 + H00 * xm[0] + H01 * xm[1];
          const y1 = e1 + H10 * xm[0] + H11 * xm[1];

          dQ[0] = wR * H00 * y0 + wB * H10 * y1;
          dQ[1] = wR * H01 * y0 + wB * H11 * y1;

          if (m === 0) {
            node.fisherGain = (dO00 + dO11) * (meas.isUAV ? 1.65 : 1.0);
          }
        }
      }

      dOmegaList.push(nodeDO);
      dQList.push(nodeDQ);

      if (meas.valid) {
        node.lastMccWeight = nodeMccWeight;
        if (nodeMccWeight >= 0.25) node.staleCount = 0;
        else node.staleCount++;
        mccSum += nodeMccWeight;
        mccCount++;
        if (meas.isTrueOutlier) {
          this.totalTrueOutliers++;
          if (nodeMccWeight < 0.35) this.rejectedOutliers++;
        }

        let maxLL = Math.max(this.modeLogLik[0], this.modeLogLik[1], this.modeLogLik[2]);
        let sumMu = 0;
        for (let m = 0; m < NUM_MODES; m++) {
          const lik = Math.exp(this.modeLogLik[m] - maxLL);
          const nextMu = Math.max(0.03, node.mu[m] * lik);
          node.mu[m] = nextMu;
          sumMu += nextMu;
        }
        const invSum = 1 / sumMu;
        node.mu[0] *= invSum;
        node.mu[1] *= invSum;
        node.mu[2] *= invSum;
      } else {
        node.lastMccWeight = 0;
        node.staleCount++;
      }
    }

    if (mccCount > 0) {
      this.meanMccWeight = 0.82 * this.meanMccWeight + 0.18 * (mccSum / mccCount);
    }

    // 2. Battistelli-Chisci Hybrid Consensus on Measurements & Information (HCMCI)
    //    Inject local MCC measurement + clean inlier 1-hop innovations without overconfidence collapse,
    //    followed by 2-round KLA consensus over the active air-sea graph.
    const adj: number[][] = Array.from({ length: this.numAgents }, () => []);
    for (let e = 0; e < edges.length; e++) {
      const edge = edges[e];
      if (edge.status !== 'active') continue;
      adj[edge.from].push(edge.to);
      adj[edge.to].push(edge.from);
    }

    for (let i = 0; i < this.numAgents; i++) {
      const nodeI = this.nodes[i];
      const nbrs = adj[i];
      for (let m = 0; m < NUM_MODES; m++) {
        const Om = nodeI.Omega[m];
        const qm = nodeI.q[m];
        const selfDO = dOmegaList[i][m];
        const selfDQ = dQList[i][m];
        Om[0] += selfDO[0];
        Om[1] += selfDO[1];
        Om[4] += selfDO[4];
        Om[5] += selfDO[5];
        qm[0] += selfDQ[0];
        qm[1] += selfDQ[1];

        // Fuse 1-hop inlier neighbor innovations (conservative scaling prevents covariance collapse)
        const degScale = nbrs.length > 0 ? Math.min(0.65, 1.8 / nbrs.length) : 0;
        for (let k = 0; k < nbrs.length; k++) {
          const j = nbrs[k];
          if (this.nodes[j].lastMccWeight < 0.25) continue; // Do not propagate outlier shocks
          const wj = j >= 10 ? Math.min(0.95, degScale * 1.45) : degScale;
          const nDO = dOmegaList[j][m];
          const nDQ = dQList[j][m];
          Om[0] += wj * nDO[0];
          Om[1] += wj * nDO[1];
          Om[4] += wj * nDO[4];
          Om[5] += wj * nDO[5];
          qm[0] += wj * nDQ[0];
          qm[1] += wj * nDQ[1];
        }
      }
    }

    // 2 rounds of KLA Information Consensus to propagate posterior across multi-hop air-sea graph
    const CONSENSUS_ROUNDS = 2;
    for (let round = 0; round < CONSENSUS_ROUNDS; round++) {
      for (let i = 0; i < this.numAgents; i++) {
        const nodeI = this.nodes[i];
        const nbrs = adj[i];

        const selfScore = 1.0 + Math.min(4.0, nodeI.fisherGain * 10.0);
        let totalScore = selfScore;
        for (let k = 0; k < nbrs.length; k++) {
          const j = nbrs[k];
          const nodeJ = this.nodes[j];
          const uavBoost = j >= 10 ? 1.85 : 1.0;
          totalScore += uavBoost * (0.9 + Math.min(4.5, nodeJ.fisherGain * 12.0));
        }

        const wSelf = selfScore / totalScore;
        for (let m = 0; m < NUM_MODES; m++) {
          const dstO = nodeI.OmegaTmp[m];
          const dstQ = nodeI.qTmp[m];
          const srcO = nodeI.Omega[m];
          const srcQ = nodeI.q[m];
          for (let c = 0; c < 16; c++) dstO[c] = wSelf * srcO[c];
          for (let c = 0; c < 4; c++) dstQ[c] = wSelf * srcQ[c];

          for (let k = 0; k < nbrs.length; k++) {
            const j = nbrs[k];
            const nodeJ = this.nodes[j];
            const uavBoost = j >= 10 ? 1.85 : 1.0;
            const wj = (uavBoost * (0.9 + Math.min(4.5, nodeJ.fisherGain * 12.0))) / totalScore;
            const nO = nodeJ.Omega[m];
            const nQ = nodeJ.q[m];
            for (let c = 0; c < 16; c++) dstO[c] += wj * nO[c];
            for (let c = 0; c < 4; c++) dstQ[c] += wj * nQ[c];
          }
        }
      }

      for (let i = 0; i < this.numAgents; i++) {
        const nodeI = this.nodes[i];
        for (let m = 0; m < NUM_MODES; m++) {
          mat4Copy(nodeI.Omega[m], nodeI.OmegaTmp[m]);
          nodeI.q[m].set(nodeI.qTmp[m]);
        }
        const nbrs = adj[i];
        if (nbrs.length > 0 && round === 0) {
          let m0 = nodeI.mu[0] * 1.4;
          let m1 = nodeI.mu[1] * 1.4;
          let m2 = nodeI.mu[2] * 1.4;
          for (let k = 0; k < nbrs.length; k++) {
            const nj = this.nodes[nbrs[k]];
            const w = nbrs[k] >= 10 ? 1.3 : 0.7;
            m0 += w * nj.mu[0];
            m1 += w * nj.mu[1];
            m2 += w * nj.mu[2];
          }
          const inv = 1 / (m0 + m1 + m2);
          nodeI.mu[0] = m0 * inv;
          nodeI.mu[1] = m1 * inv;
          nodeI.mu[2] = m2 * inv;
        }
      }
    }

    // 3. Recover (x, P) = (Omega^-1 q, Omega^-1) per mode and fuse IMM output
    let p0 = 0, p1 = 0, p2 = 0;
    for (let i = 0; i < this.numAgents; i++) {
      const node = this.nodes[i];
      for (let m = 0; m < NUM_MODES; m++) {
        // Ensure positive-definiteness diagonal floor on Omega
        const Om = node.Omega[m];
        Om[0] = Math.max(Om[0], 1e-4);
        Om[5] = Math.max(Om[5], 1e-4);
        Om[10] = Math.max(Om[10], 1e-3);
        Om[15] = Math.max(Om[15], 1e-3);

        mat4Inv(Om, node.P[m]);
        mat4Vec(node.P[m], node.q[m], node.x[m]);
        node.x[m][2] = Math.max(-24, Math.min(24, node.x[m][2]));
        node.x[m][3] = Math.max(-24, Math.min(24, node.x[m][3]));
      }
      this.fuseNodeModes(node);
      p0 += node.mu[0];
      p1 += node.mu[1];
      p2 += node.mu[2];
    }

    const invN = 1 / this.numAgents;
    this.teamImmProbs = [p0 * invN, p1 * invN, p2 * invN];
    this.teamEstimatedOmega =
      this.teamImmProbs[1] * MODE_OMEGAS[1] + this.teamImmProbs[2] * MODE_OMEGAS[2];

    // Compute average team uncertainty ellipse from UAV + USV fused covariances
    const Pavg = this.Ptmp;
    Pavg.fill(0);
    for (let i = 0; i < this.numAgents; i++) {
      const Pf = this.nodes[i].PFused;
      for (let k = 0; k < 16; k++) Pavg[k] += Pf[k] * invN;
    }
    this.ellipse = covariance2DEllipse(Pavg);
  }

  private fuseNodeModes(node: IMMNode): void {
    const xf = node.xFused;
    xf.fill(0);
    for (let m = 0; m < NUM_MODES; m++) {
      const w = node.mu[m];
      const xm = node.x[m];
      xf[0] += w * xm[0];
      xf[1] += w * xm[1];
      xf[2] += w * xm[2];
      xf[3] += w * xm[3];
    }
    const Pf = node.PFused;
    Pf.fill(0);
    for (let m = 0; m < NUM_MODES; m++) {
      const w = node.mu[m];
      const Pm = node.P[m];
      const xm = node.x[m];
      const d0 = xm[0] - xf[0];
      const d1 = xm[1] - xf[1];
      const d2 = xm[2] - xf[2];
      const d3 = xm[3] - xf[3];
      const d = [d0, d1, d2, d3];
      for (let a = 0; a < 4; a++) {
        for (let b = 0; b < 4; b++) {
          Pf[a * 4 + b] += w * (Pm[a * 4 + b] + d[a] * d[b]);
        }
      }
    }
  }

  getTeamEstimate(): { x: number; z: number; vx: number; vz: number } {
    // Information-weighted team fusion across all 15 agents
    let wSum = 0;
    let sx = 0, sz = 0, svx = 0, svz = 0;
    for (let i = 0; i < this.numAgents; i++) {
      const n = this.nodes[i];
      const trP = Math.max(0.5, n.PFused[0] + n.PFused[5]);
      const w = (i >= 10 ? 1.35 : 1.0) / trP;
      wSum += w;
      sx += w * n.xFused[0];
      sz += w * n.xFused[1];
      svx += w * n.xFused[2];
      svz += w * n.xFused[3];
    }
    const inv = 1 / Math.max(1e-6, wSum);
    return { x: sx * inv, z: sz * inv, vx: svx * inv, vz: svz * inv };
  }
}

// ============================================================================
//  COOPERATIVE TRACKING CONTROLLERS
//  Baseline: APF-PID    |    Proposed: ESO-CBF-CT
// ============================================================================

export interface USVControlOutput {
  tauU: number;
  tauR: number;
  cbfActive: boolean;
}

/**
 * Per-USV Nonlinear Extended State Observer (ESO) for surge & yaw wave/current rejection.
 */
export class USVESO {
  uHat = 0;
  dUHat = 0;
  rHat = 0;
  dRHat = 0;

  reset(u: number, r: number): void {
    this.uHat = u;
    this.dUHat = 0;
    this.rHat = r;
    this.dRHat = 0;
  }

  step(uMeas: number, rMeas: number, tauU: number, tauR: number, m11: number, m33: number, dt: number): void {
    // Observer bandwidth wo = 5.5 rad/s -> beta1 = 2*wo, beta2 = wo^2
    const beta1U = 11.0;
    const beta2U = 30.25;
    const beta1R = 12.0;
    const beta2R = 36.0;

    const eu = this.uHat - uMeas;
    this.uHat += (this.dUHat + tauU / m11 - beta1U * eu) * dt;
    this.dUHat += -beta2U * eu * dt;
    this.dUHat = Math.max(-18, Math.min(18, this.dUHat));

    const er = this.rHat - rMeas;
    this.rHat += (this.dRHat + tauR / m33 - beta1R * er) * dt;
    this.dRHat += -beta2R * er * dt;
    this.dRHat = Math.max(-8, Math.min(8, this.dRHat));
  }
}

export interface PeerKinematics {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/**
 * Analytical Multi-Constraint Reciprocal Control Barrier Function (CBF-QP) safety filter.
 * Guarantees forward invariance of island shoreline clearance, inter-USV separation (with
 * relative-velocity reciprocity and COLREGs starboard passing), and target hull standoff.
 */
export function applyAnalyticalCBF(
  usvIdx: number,
  x: number,
  z: number,
  vNomX: number,
  vNomZ: number,
  allUSVs: ReadonlyArray<PeerKinematics>,
  target?: PeerKinematics,
): { vx: number; vz: number; active: boolean; peerActive: boolean } {
  let vx = vNomX;
  let vz = vNomZ;
  let active = false;
  let peerActive = false;

  const alphaIsland = 0.88;
  const alphaPeer = 1.65;
  const alphaTarget = 1.55;
  const rPeer = 27.0;
  const rPeer2 = rPeer * rPeer;
  const rTarget = 25.0;
  const rTarget2 = rTarget * rTarget;

  // Cyclic multi-constraint projection (3 iterations) resolves simultaneous island + multi-USV conflicts
  for (let iter = 0; iter < 3; iter++) {
    // 1. Inter-USV Reciprocal Velocity-Aware CBF + COLREGs Starboard Passing
    for (let k = 0; k < allUSVs.length; k++) {
      if (k === usvIdx) continue;
      const peer = allUSVs[k];
      const dx = x - peer.x;
      const dz = z - peer.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > 2600) continue; // > 51m inactive

      const dist = Math.sqrt(Math.max(1e-4, dist2));
      const nx = dx / dist;
      const nz = dz / dist;
      const relVx = vx - peer.vx;
      const relVz = vz - peer.vz;

      // Proactive COLREGs right-hand (starboard) tangential passing when closing within 42m
      if (iter === 0 && dist < 42.0) {
        const closing = -(nx * relVx + nz * relVz);
        if (closing > 0.8 || dist < rPeer + 5.0) {
          // Consistent CCW tangent (-nz, nx) makes both vessels curve to their own starboard!
          const tx = -nz;
          const tz = nx;
          const prox = Math.max(0, Math.min(1, (42.0 - dist) / 22.0));
          const passGain = (2.8 + Math.min(8.5, Math.max(0, closing) * 0.55)) * prox;
          vx += tx * passGain;
          vz += tz * passGain;
          if (dist < rPeer + 6.0) {
            peerActive = true;
            active = true;
          }
        }
      }

      // Reciprocal barrier: h = ||p_i - p_k||^2 - rPeer^2 >= 0
      // Enforce 2*(dx*(vx - vkx) + dz*(vz - vkz)) + alphaPeer * h >= 0
      const h = dist2 - rPeer2;
      const a0 = 2 * dx;
      const a1 = 2 * dz;
      const psi = a0 * (vx - peer.vx) + a1 * (vz - peer.vz) + alphaPeer * h;
      if (psi < 0) {
        const norm2 = Math.max(1e-4, a0 * a0 + a1 * a1);
        // Each vessel takes 0.82 share (>=0.5 guarantees safety even if peer is turning/constrained)
        const share = dist < rPeer ? 1.05 : 0.82;
        const lam = (-psi / norm2) * share;
        vx += lam * a0;
        vz += lam * a1;
        peerActive = true;
        active = true;
      }
    }

    // 2. USV-to-Target Hull Standoff CBF (prevents pursuers cutting across or clipping the target)
    if (target) {
      const dx = x - target.x;
      const dz = z - target.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 < 2200) {
        const dist = Math.sqrt(Math.max(1e-4, dist2));
        const h = dist2 - rTarget2;
        const a0 = 2 * dx;
        const a1 = 2 * dz;
        const psi = a0 * (vx - target.vx) + a1 * (vz - target.vz) + alphaTarget * h;
        if (psi < 0) {
          const norm2 = Math.max(1e-4, a0 * a0 + a1 * a1);
          const lam = -psi / norm2;
          vx += lam * a0;
          vz += lam * a1;
          // Smooth orbital tangent slide around target hull
          const tx = -dz / dist;
          const tz = dx / dist;
          const sign = tx * vNomX + tz * vNomZ >= 0 ? 1 : -1;
          vx += sign * tx * 3.0;
          vz += sign * tz * 3.0;
          peerActive = true;
          active = true;
        }
      }
    }

    // 3. Island Lobe CBF Constraints: h(p) = ||p - c||^2 - R_safe^2 >= 0
    for (let i = 0; i < ISLANDS.length; i++) {
      const isl = ISLANDS[i];
      const dcx = x - isl.cx;
      const dcz = z - isl.cz;
      if (dcx * dcx + dcz * dcz > (isl.baseRadius + 105) * (isl.baseRadius + 105)) continue;

      for (let j = 0; j < isl.lobes.length; j++) {
        const l = isl.lobes[j];
        const cx = isl.cx + l.ox;
        const cz = isl.cz + l.oz;
        const dx = x - cx;
        const dz = z - cz;
        const dist2 = dx * dx + dz * dz;
        const rSafe = Math.max(l.rx, l.rz) * 0.96 + 15.0;
        const h = dist2 - rSafe * rSafe;
        if (h > 5600) continue;

        const a0 = 2 * dx;
        const a1 = 2 * dz;
        const psi = a0 * vx + a1 * vz + alphaIsland * h;
        if (psi < 0) {
          const norm2 = Math.max(1e-4, a0 * a0 + a1 * a1);
          const lam = -psi / norm2;
          vx += lam * a0;
          vz += lam * a1;
          if (iter === 0) {
            // Smooth full-speed tangential slide around headlands (zero stagnation)
            const invD = 1 / Math.sqrt(Math.max(1, dist2));
            const txU = -dz * invD;
            const tzU = dx * invD;
            const tDot = txU * vNomX + tzU * vNomZ;
            const sign = tDot >= -0.05 ? 1 : -1;
            const curTan = Math.abs(txU * vx + tzU * vz);
            const minGlide = Math.min(18.5, Math.hypot(vNomX, vNomZ) + 3.5);
            if (curTan < minGlide) {
              const boost = minGlide - curTan;
              vx += sign * txU * boost;
              vz += sign * tzU * boost;
            }
          }
          active = true;
        }
      }
    }
  }

  // Speed cap (max USV physical speed 22.0 m/s)
  const spd = Math.hypot(vx, vz);
  if (spd > 22.0) {
    const s = 22.0 / spd;
    vx *= s;
    vz *= s;
  }
  return { vx, vz, active, peerActive };
}

/**
 * Proposed Controller: ESO-CBF-CT (Disturbance-Observer + Curvature Feedforward + Analytical CBF-QP)
 */
export function computeProposedUSVControl(
  usvIdx: number,
  usv: USVState,
  goalX: number,
  goalZ: number,
  targetVx: number,
  targetVz: number,
  targetOmega: number,
  eso: USVESO,
  allUSVs: ReadonlyArray<PeerKinematics>,
  targetKin: PeerKinematics,
  m11: number,
  m33: number,
): USVControlOutput {
  const ex = goalX - usv.x;
  const ez = goalZ - usv.z;
  const dist = Math.hypot(ex, ez);

  // Curvature-aware velocity feedforward + crisp proportional guidance
  const ffVx = targetVx - targetOmega * (goalZ - usv.z) * 0.06;
  const ffVz = targetVz + targetOmega * (goalX - usv.x) * 0.06;

  const kpPos = 0.86;
  let vNomX = ffVx + kpPos * ex;
  let vNomZ = ffVz + kpPos * ez;

  const vMag = Math.hypot(vNomX, vNomZ);
  const maxSpd = 21.5;
  if (vMag > maxSpd) {
    const s = maxSpd / vMag;
    vNomX *= s;
    vNomZ *= s;
  }

  // Analytical Multi-Constraint Reciprocal CBF-QP safety projection
  const safe = applyAnalyticalCBF(usvIdx, usv.x, usv.z, vNomX, vNomZ, allUSVs, targetKin);

  const desiredSpeed = Math.hypot(safe.vx, safe.vz);
  const desiredHeading =
    desiredSpeed > 0.6 ? Math.atan2(safe.vz, safe.vx) : dist > 1 ? Math.atan2(ez, ex) : usv.psi;

  const headingErr = wrapAngle(desiredHeading - usv.psi);
  // Nonholonomic safety coupling: when peer/target CBF triggers and bow points into danger,
  // allow active reverse-waterjet braking instead of driving forward into a neighbor!
  const alignFactor = safe.peerActive
    ? Math.max(-0.25, Math.cos(headingErr))
    : Math.max(0.28, Math.cos(headingErr));
  const uDes = Math.max(-3.2, Math.min(21.5, desiredSpeed * alignFactor));

  // Crisp waterjet vectoring & reverse thrust authority under active collision avoidance
  const kpU = safe.peerActive ? 3.8 : 2.95;
  const kpPsi = safe.peerActive ? 6.8 : 4.8;
  const kdPsi = safe.peerActive ? 2.8 : 2.5;
  const maxTauR = safe.peerActive ? 1650 : 1200;

  // ESO feedforward disturbance rejection + crisp feedback
  const tauU = Math.max(
    -1350,
    Math.min(1950, m11 * (kpU * (uDes - usv.u) - 0.94 * eso.dUHat)),
  );
  const tauR = Math.max(
    -maxTauR,
    Math.min(maxTauR, m33 * (kpPsi * headingErr - kdPsi * usv.r - 0.9 * eso.dRHat)),
  );

  return { tauU, tauR, cbfActive: safe.active };
}

/**
 * Fair Traditional Baseline Controller: APF-PID (Artificial Potential Field + Tuned PID)
 */
export function computeBaselineUSVControl(
  usvIdx: number,
  usv: { x: number; z: number; psi: number; u: number; v: number; r: number },
  goalX: number,
  goalZ: number,
  allUSVs: ReadonlyArray<{ x: number; z: number }>,
  intU: number,
  intPsi: number,
  m11: number,
  m33: number,
): { tauU: number; tauR: number; nextIntU: number; nextIntPsi: number } {
  const ex = goalX - usv.x;
  const ez = goalZ - usv.z;

  // Classic attractive gradient (well-tuned for fair baseline comparison)
  let fx = 0.58 * ex;
  let fz = 0.58 * ez;

  // Classic Artificial Potential Field (APF) island repulsion
  const clr = getNearestIslandClearance(usv.x, usv.z);
  const influence = 34.0;
  if (clr.clearance < influence) {
    const dEff = Math.max(3.5, clr.clearance);
    const rep = 44.0 * (1 / dEff - 1 / influence) * (1 / dEff);
    fx += clr.nx * rep * 24.0;
    fz += clr.nz * rep * 24.0;
  }

  // Inter-USV APF repulsion
  for (let k = 0; k < allUSVs.length; k++) {
    if (k === usvIdx) continue;
    const dx = usv.x - allUSVs[k].x;
    const dz = usv.z - allUSVs[k].z;
    const d = Math.hypot(dx, dz);
    if (d < 26 && d > 0.5) {
      const rep = 16.0 * (1 / d - 1 / 26);
      fx += (dx / d) * rep * 12.0;
      fz += (dz / d) * rep * 12.0;
    }
  }

  const desiredSpeed = Math.min(18.5, Math.hypot(fx, fz));
  const desiredHeading = desiredSpeed > 0.5 ? Math.atan2(fz, fx) : usv.psi;
  const headingErr = wrapAngle(desiredHeading - usv.psi);
  const uDes = desiredSpeed * Math.max(0.22, Math.cos(headingErr));
  const uErr = uDes - usv.u;

  const nextIntU = Math.max(-18, Math.min(18, intU + uErr * 0.02));
  const nextIntPsi = Math.max(-1.8, Math.min(1.8, intPsi + headingErr * 0.02));

  // Well-tuned PID gains (clean in calm Gaussian waters, natural phase lag under waves/maneuvers)
  const tauU = Math.max(-900, Math.min(1750, m11 * (2.15 * uErr + 0.35 * nextIntU)));
  const tauR = Math.max(
    -1100,
    Math.min(1100, m33 * (3.25 * headingErr + 0.25 * nextIntPsi - 1.9 * usv.r)),
  );

  return { tauU, tauR, nextIntU, nextIntPsi };
}

/**
 * Computes exact algebraic connectivity lambda_2(L) (Fiedler eigenvalue) of an N-node undirected graph.
 * Uses symmetric Jacobi eigenvalue decomposition on the 15x15 Laplacian (<0.05 ms).
 */
export function computeAlgebraicConnectivity(numNodes: number, edges: CommEdge[]): number {
  const L = new Float64Array(numNodes * numNodes);
  for (let e = 0; e < edges.length; e++) {
    const edge = edges[e];
    if (edge.status !== 'active') continue;
    const i = edge.from;
    const j = edge.to;
    L[i * numNodes + i] += 1;
    L[j * numNodes + j] += 1;
    L[i * numNodes + j] -= 1;
    L[j * numNodes + i] -= 1;
  }

  // Jacobi rotations for symmetric 15x15 matrix
  const maxIter = 90;
  for (let iter = 0; iter < maxIter; iter++) {
    let p = 0, q = 1;
    let maxOff = 0;
    for (let i = 0; i < numNodes; i++) {
      for (let j = i + 1; j < numNodes; j++) {
        const val = Math.abs(L[i * numNodes + j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-5) break;

    const app = L[p * numNodes + p];
    const aqq = L[q * numNodes + q];
    const apq = L[p * numNodes + q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    for (let k = 0; k < numNodes; k++) {
      if (k === p || k === q) continue;
      const akp = L[k * numNodes + p];
      const akq = L[k * numNodes + q];
      L[k * numNodes + p] = c * akp - s * akq;
      L[p * numNodes + k] = L[k * numNodes + p];
      L[k * numNodes + q] = s * akp + c * akq;
      L[q * numNodes + k] = L[k * numNodes + q];
    }
    L[p * numNodes + p] = c * c * app - 2 * s * c * apq + s * s * aqq;
    L[q * numNodes + q] = s * s * app + 2 * s * c * apq + c * c * aqq;
    L[p * numNodes + q] = 0;
    L[q * numNodes + p] = 0;
  }

  const eig = new Float64Array(numNodes);
  for (let i = 0; i < numNodes; i++) eig[i] = Math.max(0, L[i * numNodes + i]);
  eig.sort();
  return eig.length > 1 ? eig[1] : 0;
}
