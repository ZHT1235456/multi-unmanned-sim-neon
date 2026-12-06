import type { IslandDef } from './types';

/**
 * Shared 5-component Gerstner Wave spectrum used IDENTICALLY by:
 * 1) The GLSL real-time ocean vertex/fragment shader
 * 2) The RK4 physical buoyancy / heave-pitch-roll solver for USVs & Target
 */
export interface WaveComponent {
  dx: number;
  dz: number;
  amp: number;
  wavelength: number;
  steepness: number;
  speed: number;
}

export const OCEAN_WAVES: readonly WaveComponent[] = [
  { dx: 0.86, dz: 0.51, amp: 0.52, wavelength: 78.0, steepness: 0.24, speed: 1.05 },
  { dx: 0.34, dz: -0.94, amp: 0.36, wavelength: 46.0, steepness: 0.22, speed: 1.25 },
  { dx: -0.78, dz: 0.62, amp: 0.22, wavelength: 29.0, steepness: 0.20, speed: 1.45 },
  { dx: 0.95, dz: -0.31, amp: 0.14, wavelength: 17.5, steepness: 0.18, speed: 1.75 },
  { dx: -0.25, dz: -0.97, amp: 0.08, wavelength: 10.5, steepness: 0.15, speed: 2.05 },
];

export interface OceanSample {
  y: number;
  nx: number;
  ny: number;
  nz: number;
}

export function sampleOceanSurface(x: number, z: number, t: number): OceanSample {
  let y = 0;
  let dYdX = 0;
  let dYdZ = 0;
  const TWO_PI = Math.PI * 2;
  for (let i = 0; i < OCEAN_WAVES.length; i++) {
    const w = OCEAN_WAVES[i];
    const k = TWO_PI / w.wavelength;
    const phase = k * (w.dx * x + w.dz * z) - w.speed * t;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    y += w.amp * s;
    const slope = w.amp * k * c;
    dYdX += slope * w.dx;
    dYdZ += slope * w.dz;
  }
  const invLen = 1 / Math.sqrt(dYdX * dYdX + 1 + dYdZ * dYdZ);
  return {
    y,
    nx: -dYdX * invLen,
    ny: invLen,
    nz: -dYdZ * invLen,
  };
}

/**
 * 6 sculpted coastal archipelago islands + 2 rocky sea stacks.
 * Strategically distributed across [-480, 480]m so the target weaves through
 * scenic channels while naturally triggering real 3D LOS occlusion shadows.
 */
export const ISLANDS: readonly IslandDef[] = [
  {
    id: 'isl-nw',
    name: '苍岩主岛',
    cx: -235,
    cz: -175,
    baseRadius: 96,
    maxHeight: 36,
    seed: 11.3,
    lobes: [
      { ox: 0, oz: 0, rx: 86, rz: 66, height: 34, rot: 0.35 },
      { ox: 52, oz: 22, rx: 58, rz: 44, height: 22, rot: -0.25 },
      { ox: -48, oz: -24, rx: 52, rz: 44, height: 18, rot: 0.6 },
    ],
  },
  {
    id: 'isl-ne',
    name: '青岚双峰岛',
    cx: 245,
    cz: -185,
    baseRadius: 94,
    maxHeight: 38,
    seed: 23.7,
    lobes: [
      { ox: -16, oz: 8, rx: 78, rz: 60, height: 36, rot: -0.4 },
      { ox: 48, oz: -20, rx: 58, rz: 46, height: 25, rot: 0.5 },
      { ox: -40, oz: 36, rx: 42, rz: 34, height: 15, rot: 0.1 },
    ],
  },
  {
    id: 'isl-center',
    name: '玄礁中岛',
    cx: 14,
    cz: -16,
    baseRadius: 46,
    maxHeight: 28,
    seed: 37.1,
    lobes: [
      { ox: 0, oz: 0, rx: 44, rz: 35, height: 27, rot: 0.45 },
      { ox: 24, oz: -14, rx: 30, rz: 24, height: 17, rot: -0.2 },
    ],
  },
  {
    id: 'isl-sw',
    name: '翠屏南岛',
    cx: -248,
    cz: 192,
    baseRadius: 92,
    maxHeight: 34,
    seed: 51.9,
    lobes: [
      { ox: 0, oz: 0, rx: 78, rz: 62, height: 32, rot: -0.3 },
      { ox: 52, oz: -20, rx: 50, rz: 40, height: 21, rot: 0.4 },
      { ox: -36, oz: 34, rx: 44, rz: 36, height: 16, rot: -0.6 },
    ],
  },
  {
    id: 'isl-se',
    name: '碧湾东岛',
    cx: 255,
    cz: 185,
    baseRadius: 96,
    maxHeight: 36,
    seed: 67.4,
    lobes: [
      { ox: -12, oz: 0, rx: 82, rz: 64, height: 34, rot: 0.22 },
      { ox: 50, oz: 26, rx: 54, rz: 44, height: 23, rot: -0.45 },
      { ox: -46, oz: -28, rx: 42, rz: 34, height: 17, rot: 0.7 },
    ],
  },
  {
    id: 'isl-north',
    name: '远望北屿',
    cx: -8,
    cz: -335,
    baseRadius: 74,
    maxHeight: 32,
    seed: 83.2,
    lobes: [
      { ox: 0, oz: 0, rx: 68, rz: 48, height: 30, rot: 0.12 },
      { ox: -42, oz: 12, rx: 38, rz: 30, height: 18, rot: -0.3 },
    ],
  },
  {
    id: 'islet-west',
    name: '西礁石',
    cx: -395,
    cz: 18,
    baseRadius: 38,
    maxHeight: 19,
    seed: 97.6,
    lobes: [{ ox: 0, oz: 0, rx: 36, rz: 28, height: 18, rot: 0.8 }],
  },
  {
    id: 'islet-east',
    name: '东礁石',
    cx: 405,
    cz: -10,
    baseRadius: 40,
    maxHeight: 20,
    seed: 113.5,
    lobes: [{ ox: 0, oz: 0, rx: 38, rz: 30, height: 19, rot: -0.5 }],
  },
];

// Deterministic multi-octave coastal ridge & cliff noise (fast & identical in JS/TS)
function ridgeNoise(x: number, z: number, seed: number): number {
  const n1 = Math.sin(x * 0.041 + seed) * Math.cos(z * 0.037 - seed * 0.7);
  const n2 = Math.sin((x * 0.089 - z * 0.073) + seed * 1.9) * 0.55;
  const n3 = Math.cos((x * 0.175 + z * 0.159) - seed * 2.3) * 0.30;
  const n4 = Math.sin((x * 0.31 - z * 0.27) + seed * 3.1) * 0.15;
  return (n1 + n2 + n3 + n4) / 2.0; // ~ [-1, 1]
}

/**
 * Exact continuous archipelago terrain elevation h(x, z) in meters (0 = sea level, <0 = seabed).
 * Sculpted terraced coastal ridges with rocky headlands and verdant gentle hillsides.
 */
export function sampleTerrainHeight(x: number, z: number): number {
  let maxH = -16.0;

  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    const dx0 = x - isl.cx;
    const dz0 = z - isl.cz;
    const bound = isl.baseRadius * 2.05;
    if (dx0 * dx0 + dz0 * dz0 > bound * bound) continue;

    let islH = -16.0;
    for (let j = 0; j < isl.lobes.length; j++) {
      const l = isl.lobes[j];
      const lx = dx0 - l.ox;
      const lz = dz0 - l.oz;
      const c = Math.cos(l.rot);
      const s = Math.sin(l.rot);
      const u = (lx * c + lz * s) / l.rx;
      const v = (-lx * s + lz * c) / l.rz;
      const r2 = u * u + v * v;
      if (r2 > 2.7) continue;

      const r = Math.sqrt(r2);
      // Organic rugged coastline inlets & promontories
      const coastWarp = ridgeNoise(x * 0.85 + l.ox * 0.25, z * 0.85 + l.oz * 0.25, isl.seed + j * 4.1);
      const rMod = Math.max(0, r + coastWarp * 0.24);

      // Broad natural plateau/hill profile (pow(1 - r^2) + Gaussian ridge) instead of pointy cones
      const plateau = Math.exp(-Math.pow(rMod, 2.35) * 1.65);
      const ridgeDetail = 1.0 + 0.26 * ridgeNoise(x * 1.25, z * 1.25, isl.seed + 7.7)
        - 0.14 * Math.abs(ridgeNoise(x * 2.1, z * 2.1, isl.seed + 13.3));
      const h = (l.height * plateau * ridgeDetail) - 10.2 * Math.min(1, rMod * rMod * 0.62);
      if (h > islH) islH = h;
    }

    if (islH > maxH) maxH = islH;
  }

  return maxH;
}

/**
 * Computes minimum signed distance to any island shoreline (>0 = open water, <=0 = inside island).
 * Also returns unit outward normal (nx, nz) away from nearest island for CBF-QP / APF.
 */
export function getNearestIslandClearance(x: number, z: number): {
  clearance: number;
  nx: number;
  nz: number;
  centerX: number;
  centerZ: number;
  safeRadius: number;
} {
  let minClearance = 1e9;
  let bestNx = 1;
  let bestNz = 0;
  let bestCx = 0;
  let bestCz = 0;
  let bestR = 50;

  for (let i = 0; i < ISLANDS.length; i++) {
    const isl = ISLANDS[i];
    for (let j = 0; j < isl.lobes.length; j++) {
      const l = isl.lobes[j];
      const cx = isl.cx + l.ox;
      const cz = isl.cz + l.oz;
      const dx = x - cx;
      const dz = z - cz;
      const dist = Math.hypot(dx, dz) || 1e-4;
      const effR = Math.max(l.rx, l.rz) * 0.96;
      const clr = dist - effR;
      if (clr < minClearance) {
        minClearance = clr;
        bestNx = dx / dist;
        bestNz = dz / dist;
        bestCx = cx;
        bestCz = cz;
        bestR = effR;
      }
    }
  }

  return {
    clearance: minClearance,
    nx: bestNx,
    nz: bestNz,
    centerX: bestCx,
    centerZ: bestCz,
    safeRadius: bestR,
  };
}

/**
 * Exact 3D Line-of-Sight (LOS) Raymarch against island terrain heightfield.
 * Returns true if segment A -> B is completely unobstructed by any island cliff/ridge.
 */
export function hasLineOfSight3D(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const horizDist = Math.hypot(dx, dz);
  if (horizDist < 4) return true;

  // Step every ~14m along the ray
  const steps = Math.max(6, Math.min(48, Math.ceil(horizDist / 14)));
  const invSteps = 1 / steps;
  for (let s = 1; s < steps; s++) {
    const frac = s * invSteps;
    const rx = ax + dx * frac;
    const ry = ay + dy * frac;
    const rz = az + dz * frac;
    // Quick vertical prune: tallest island peak is ~60m
    if (ry > 66) continue;
    const terrainH = sampleTerrainHeight(rx, rz);
    if (terrainH + 1.2 > ry) {
      return false;
    }
  }
  return true;
}

/**
 * Water depth below sea level (>0 = deep water, 0 = shoreline, <0 = land).
 * Used by ocean shader & shallow turquoise color grading.
 */
export function sampleWaterDepth(x: number, z: number): number {
  return -sampleTerrainHeight(x, z);
}
