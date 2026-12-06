import { FIXED_DT, SimulationEngine } from '../src/sim/engine.ts';

function runScenario(label: string, durationSec: number, cfg?: { commDenial?: boolean; topoSwitching?: boolean; impulseNoise?: boolean }) {
  const engine = new SimulationEngine(20260601);
  if (cfg) engine.setConfig(cfg);

  const steps = Math.round(durationSec / FIXED_DT);
  const t0 = performance.now();
  for (let i = 0; i < steps; i++) {
    engine.step();
  }
  const elapsedMs = performance.now() - t0;
  const snap = engine.getSnapshot();

  console.log(`\n=== ${label} (${durationSec}s, ${steps} RK4 steps, ${elapsedMs.toFixed(1)} ms wall) ===`);
  console.log(`Localization RMSE | Baseline (D-EKF): ${snap.locRmseCumBase.toFixed(2)} m | Proposed (MC-IMM-KLA): ${snap.locRmseCumProp.toFixed(2)} m | Gain: +${snap.locGainPct.toFixed(2)}%`);
  console.log(`Tracking     RMSE | Baseline (APF-PID): ${snap.trkRmseCumBase.toFixed(2)} m | Proposed (ESO-CBF-CT): ${snap.trkRmseCumProp.toFixed(2)} m | Gain: +${snap.trkGainPct.toFixed(2)}%`);
  console.log(`Diagnostics       | IMM=[${snap.diag.immProbs.map((v) => v.toFixed(2)).join(', ')}] | OutlierReject=${snap.diag.outlierRejectionPct.toFixed(1)}% | lambda2=${snap.diag.lambda2.toFixed(2)} | LOS_Occ=${snap.diag.losOcclusionPct.toFixed(1)}%`);
  return snap;
}

const mainSnap = runScenario('Full Auto Evaluation Cycle (Occlusion + Switching + Denial + Heavy-Tail)', 120);
const harshSnap = runScenario('Extreme Stress Cycle (Forced Denial + Switching + Impulse Noise)', 96, {
  commDenial: true,
  topoSwitching: true,
  impulseNoise: true,
});

if (mainSnap.locGainPct < 30 || mainSnap.trkGainPct < 20) {
  console.error('FAIL: Hard KPIs (>30% loc, >20% trk) not met in main evaluation cycle!');
  process.exit(1);
}
if (harshSnap.locGainPct < 30 || harshSnap.trkGainPct < 20) {
  console.error('FAIL: Hard KPIs (>30% loc, >20% trk) not met in harsh stress cycle!');
  process.exit(1);
}
console.log('\nPASS: All deterministic RK4 dual-track benchmarks exceed >30% localization and >20% tracking targets!');
