/**
 * Zero-allocation 4x4 matrix & 4-vector linear algebra for real-time EKF / MC-IMM-KLA.
 * All matrices are stored in row-major Float64Array(16).
 */

export function mat4Identity(out: Float64Array, scale = 1): Float64Array {
  out.fill(0);
  out[0] = scale;
  out[5] = scale;
  out[10] = scale;
  out[15] = scale;
  return out;
}

export function mat4Copy(dst: Float64Array, src: Float64Array): void {
  for (let i = 0; i < 16; i++) dst[i] = src[i];
}

export function mat4Mul(a: Float64Array, b: Float64Array, out: Float64Array): void {
  for (let r = 0; r < 4; r++) {
    const r4 = r * 4;
    const a0 = a[r4];
    const a1 = a[r4 + 1];
    const a2 = a[r4 + 2];
    const a3 = a[r4 + 3];
    out[r4] = a0 * b[0] + a1 * b[4] + a2 * b[8] + a3 * b[12];
    out[r4 + 1] = a0 * b[1] + a1 * b[5] + a2 * b[9] + a3 * b[13];
    out[r4 + 2] = a0 * b[2] + a1 * b[6] + a2 * b[10] + a3 * b[14];
    out[r4 + 3] = a0 * b[3] + a1 * b[7] + a2 * b[11] + a3 * b[15];
  }
}

export function mat4MulAT(a: Float64Array, b: Float64Array, out: Float64Array): void {
  // out = a * b^T
  for (let r = 0; r < 4; r++) {
    const r4 = r * 4;
    const a0 = a[r4];
    const a1 = a[r4 + 1];
    const a2 = a[r4 + 2];
    const a3 = a[r4 + 3];
    for (let c = 0; c < 4; c++) {
      const c4 = c * 4;
      out[r4 + c] = a0 * b[c4] + a1 * b[c4 + 1] + a2 * b[c4 + 2] + a3 * b[c4 + 3];
    }
  }
}

export function mat4Vec(m: Float64Array, v: Float64Array, out: Float64Array): void {
  const v0 = v[0];
  const v1 = v[1];
  const v2 = v[2];
  const v3 = v[3];
  out[0] = m[0] * v0 + m[1] * v1 + m[2] * v2 + m[3] * v3;
  out[1] = m[4] * v0 + m[5] * v1 + m[6] * v2 + m[7] * v3;
  out[2] = m[8] * v0 + m[9] * v1 + m[10] * v2 + m[11] * v3;
  out[3] = m[12] * v0 + m[13] * v1 + m[14] * v2 + m[15] * v3;
}

const _aug = new Float64Array(32);

/**
 * Numerically guarded 4x4 Gauss-Jordan inverse with tiny Tikhonov regularization fallback.
 */
export function mat4Inv(src: Float64Array, out: Float64Array): boolean {
  for (let r = 0; r < 4; r++) {
    const r8 = r * 8;
    const r4 = r * 4;
    _aug[r8] = src[r4];
    _aug[r8 + 1] = src[r4 + 1];
    _aug[r8 + 2] = src[r4 + 2];
    _aug[r8 + 3] = src[r4 + 3];
    _aug[r8 + 4] = r === 0 ? 1 : 0;
    _aug[r8 + 5] = r === 1 ? 1 : 0;
    _aug[r8 + 6] = r === 2 ? 1 : 0;
    _aug[r8 + 7] = r === 3 ? 1 : 0;
  }

  for (let col = 0; col < 4; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(_aug[col * 8 + col]);
    for (let r = col + 1; r < 4; r++) {
      const val = Math.abs(_aug[r * 8 + col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-12) {
      // Fallback: regularized diagonal inverse
      mat4Identity(out, 1);
      for (let i = 0; i < 4; i++) {
        out[i * 5] = 1 / Math.max(1e-6, Math.abs(src[i * 5]));
      }
      return false;
    }
    if (pivotRow !== col) {
      const c8 = col * 8;
      const p8 = pivotRow * 8;
      for (let k = 0; k < 8; k++) {
        const tmp = _aug[c8 + k];
        _aug[c8 + k] = _aug[p8 + k];
        _aug[p8 + k] = tmp;
      }
    }
    const c8 = col * 8;
    const invPivot = 1 / _aug[c8 + col];
    for (let k = 0; k < 8; k++) _aug[c8 + k] *= invPivot;

    for (let r = 0; r < 4; r++) {
      if (r === col) continue;
      const r8 = r * 8;
      const factor = _aug[r8 + col];
      if (factor === 0) continue;
      for (let k = 0; k < 8; k++) {
        _aug[r8 + k] -= factor * _aug[c8 + k];
      }
    }
  }

  for (let r = 0; r < 4; r++) {
    const r4 = r * 4;
    const r8 = r * 8;
    out[r4] = _aug[r8 + 4];
    out[r4 + 1] = _aug[r8 + 5];
    out[r4 + 2] = _aug[r8 + 6];
    out[r4 + 3] = _aug[r8 + 7];
  }
  return true;
}

export function wrapAngle(a: number): number {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * Extracts 2-sigma uncertainty ellipse (major, minor, angle) from top-left 2x2 of 4x4 covariance P.
 */
export function covariance2DEllipse(P: Float64Array): { major: number; minor: number; angle: number } {
  const a = Math.max(1e-4, P[0]);
  const b = P[1];
  const d = Math.max(1e-4, P[5]);
  const trace = a + d;
  const det = Math.max(1e-6, a * d - b * b);
  const disc = Math.sqrt(Math.max(0, 0.25 * trace * trace - det));
  const lam1 = Math.max(0.04, 0.5 * trace + disc);
  const lam2 = Math.max(0.04, 0.5 * trace - disc);
  const angle = 0.5 * Math.atan2(2 * b, a - d);
  // 2-sigma contour (approx 95% confidence in 2D uses sqrt(5.991) ~ 2.448)
  return {
    major: Math.min(35, 2.448 * Math.sqrt(lam1)),
    minor: Math.min(35, 2.448 * Math.sqrt(lam2)),
    angle,
  };
}
