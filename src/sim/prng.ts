/**
 * Deterministic Seeded PRNG (Mulberry32) for 100% reproducible RK4 dual-track simulation.
 */
export class SeededPRNG {
  private state: number;
  private hasSpare = false;
  private spare = 0;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  gaussian(mean = 0, std = 1): number {
    if (this.hasSpare) {
      this.hasSpare = false;
      return mean + this.spare * std;
    }
    let u = 0;
    let v = 0;
    while (u <= 1e-12) u = this.next();
    while (v <= 1e-12) v = this.next();
    const mag = Math.sqrt(-2.0 * Math.log(u));
    const angle = 2.0 * Math.PI * v;
    this.spare = mag * Math.sin(angle);
    this.hasSpare = true;
    return mean + mag * Math.cos(angle) * std;
  }

  /**
   * Two-component Gaussian mixture heavy-tailed impulsive noise.
   * Returns { value, isOutlier } for truthful telemetry verification.
   */
  heavyTail(stdNominal: number, outlierProb: number, outlierScale: number): { value: number; isOutlier: boolean } {
    if (this.next() < outlierProb) {
      // Heavy-tailed impulse glitch (e.g., sea-clutter multipath or radar glint)
      const sign = this.next() < 0.5 ? -1 : 1;
      const mag = stdNominal * outlierScale * (0.75 + 0.65 * Math.abs(this.gaussian(0, 1)));
      return { value: sign * mag, isOutlier: true };
    }
    return { value: this.gaussian(0, stdNominal), isOutlier: false };
  }
}
