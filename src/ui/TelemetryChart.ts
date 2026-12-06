import type { EventInterval, TelemetrySample } from '../sim/types';

export interface ChartConfig {
  metric: 'loc' | 'trk';
  title: string;
  proposedLabel: string;
  baselineLabel: string;
  unit: string;
  targetGainThreshold: number; // 30 for loc, 20 for trk
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Computes Fritsch-Carlson Monotone Cubic Hermite Spline tangents (ZERO overshoot, never draws negative RMSE!).
 */
function computeMonotoneTangents(pts: Pt[]): Float64Array {
  const n = pts.length;
  const m = new Float64Array(n);
  if (n < 2) return m;

  const dx = new Float64Array(n - 1);
  const dy = new Float64Array(n - 1);
  const d = new Float64Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    dy[i] = pts[i + 1].y - pts[i].y;
    d[i] = dy[i] / dx[i];
  }

  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) {
      m[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }

  // Fritsch-Carlson monotonicity clamp
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  }
  return m;
}

function traceMonotoneSpline(ctx: CanvasRenderingContext2D, pts: Pt[], m: Float64Array, moveToStart = true): void {
  const n = pts.length;
  if (n === 0) return;
  if (moveToStart) ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const cp1x = pts[i].x + dx / 3;
    const cp1y = pts[i].y + (m[i] * dx) / 3;
    const cp2x = pts[i + 1].x - dx / 3;
    const cp2y = pts[i + 1].y - (m[i + 1] * dx) / 3;
    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, pts[i + 1].x, pts[i + 1].y);
  }
}

function traceMonotoneSplineReverse(ctx: CanvasRenderingContext2D, pts: Pt[], m: Float64Array): void {
  const n = pts.length;
  if (n < 2) return;
  for (let i = n - 2; i >= 0; i--) {
    const dx = pts[i + 1].x - pts[i].x;
    const cp2x = pts[i + 1].x - dx / 3;
    const cp2y = pts[i + 1].y - (m[i + 1] * dx) / 3;
    const cp1x = pts[i].x + dx / 3;
    const cp1y = pts[i].y + (m[i] * dx) / 3;
    ctx.bezierCurveTo(cp2x, cp2y, cp1x, cp1y, pts[i].x, pts[i].y);
  }
}

/**
 * Aerospace-Grade Native HiDPI Canvas 2D Real-Time Dual-Curve Telemetry Chart Engine.
 * Features:
 * 1. Dual-channel optical bloom glow (Proposed electric-cyan vs Baseline coral-amber dashed)
 * 2. Advantage Delta Band with translucent emerald-cyan gradient + 45° diagonal hatch
 * 3. Fritsch-Carlson Monotone Cubic Spline (zero overshoot)
 * 4. Leading-edge 60fps breathing beacons + collision-avoiding magnetic value capsules
 * 5. Burst Challenge Event Curtains (通信拒止 / 拓扑切换 / 岛礁遮挡 / 脉冲干扰)
 * 6. Damped smooth Lerp adaptive Y-axis
 * 7. Interactive magnetic crosshair probe + frosted deep-sea floating tooltip
 * 8. 4x DPI paper-grade PNG export
 */
export class AerospaceTelemetryChart {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  readonly config: ChartConfig;

  private hoverX: number | null = null;
  private yMaxDisplay = 10;
  private lastSamples: TelemetrySample[] = [];
  private lastEvents: EventInterval[] = [];
  private hatchPattern: CanvasPattern | null = null;
  private eventHatchPattern: CanvasPattern | null = null;

  constructor(canvas: HTMLCanvasElement, config: ChartConfig) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.config = config;
    this.yMaxDisplay = config.metric === 'loc' ? 8 : 140;

    this.createPatterns();
    this.bindPointerEvents();
  }

  private createPatterns(): void {
    // 45° diagonal emerald-cyan hatch for Advantage Delta Band
    const p1 = document.createElement('canvas');
    p1.width = 10;
    p1.height = 10;
    const c1 = p1.getContext('2d')!;
    c1.strokeStyle = 'rgba(16, 245, 196, 0.22)';
    c1.lineWidth = 1.0;
    c1.beginPath();
    c1.moveTo(0, 10);
    c1.lineTo(10, 0);
    c1.moveTo(-2, 2);
    c1.lineTo(2, -2);
    c1.moveTo(8, 12);
    c1.lineTo(12, 8);
    c1.stroke();
    this.hatchPattern = this.ctx.createPattern(p1, 'repeat');

    // Subtle 45° amber-red hatch for Burst Challenge Event Curtains
    const p2 = document.createElement('canvas');
    p2.width = 12;
    p2.height = 12;
    const c2 = p2.getContext('2d')!;
    c2.strokeStyle = 'rgba(255, 96, 64, 0.16)';
    c2.lineWidth = 1.0;
    c2.beginPath();
    c2.moveTo(0, 12);
    c2.lineTo(12, 0);
    c2.stroke();
    this.eventHatchPattern = this.ctx.createPattern(p2, 'repeat');
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.hoverX = e.clientX - rect.left;
    });
    this.canvas.addEventListener('mouseleave', () => {
      this.hoverX = null;
    });
  }

  render(samples: TelemetrySample[], events: EventInterval[], animTime: number, isLargeModal = false): void {
    this.lastSamples = samples;
    this.lastEvents = events;

    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.drawToContext(this.ctx, rect.width, rect.height, dpr, samples, events, animTime, isLargeModal, false);
  }

  /**
   * Renders a publication-grade 4× DPI PNG export of the current chart with header, legend & summary.
   */
  exportHighResPNG(filename: string): void {
    const logicalW = 1040;
    const logicalH = 540;
    const scale = 4; // 4160 × 2160 ultra-sharp publication figure
    const off = document.createElement('canvas');
    off.width = logicalW * scale;
    off.height = logicalH * scale;
    const octx = off.getContext('2d')!;

    // Deep-sea dark navy backdrop for standalone paper/slide readability
    octx.save();
    octx.scale(scale, scale);
    const bg = octx.createLinearGradient(0, 0, 0, logicalH);
    bg.addColorStop(0, '#071730');
    bg.addColorStop(1, '#040e1f');
    octx.fillStyle = bg;
    octx.fillRect(0, 0, logicalW, logicalH);
    octx.restore();

    this.drawToContext(octx, logicalW, logicalH, scale, this.lastSamples, this.lastEvents, performance.now() * 0.001, true, true);

    const url = off.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  private drawToContext(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    dpr: number,
    samples: TelemetrySample[],
    events: EventInterval[],
    animTime: number,
    isLarge: boolean,
    isExport: boolean,
  ): void {
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!isExport) {
      ctx.clearRect(0, 0, W, H);
    }

    const padLeft = isLarge ? 54 : 40;
    const padRight = isLarge ? 74 : 56;
    const padTop = isExport ? 54 : isLarge ? 26 : 18;
    const padBottom = isLarge ? 30 : 22;

    const plotW = Math.max(40, W - padLeft - padRight);
    const plotH = Math.max(40, H - padTop - padBottom);

    // Export header banner
    if (isExport) {
      ctx.font = '600 18px "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif';
      ctx.fillStyle = '#eef8ff';
      ctx.textAlign = 'left';
      ctx.fillText(`${this.config.title}  (${this.config.proposedLabel} vs. ${this.config.baselineLabel})`, padLeft, 30);

      // Legend on right
      ctx.font = '500 13px "Segoe UI Variable", "Segoe UI", sans-serif';
      ctx.fillStyle = '#00e5ff';
      ctx.fillText(`━━ ${this.config.proposedLabel}`, W - padRight - 270, 30);
      ctx.fillStyle = '#ff8552';
      ctx.fillText(`╌╌ ${this.config.baselineLabel}`, W - padRight - 110, 30);
    }

    // Visible sliding window (last 60s in compact view, up to 120s in large modal/export)
    const windowSec = isLarge ? 110 : 56;
    const latestT = samples.length > 0 ? samples[samples.length - 1].t : 0;
    const tMax = Math.max(12, latestT);
    const tMin = Math.max(0, tMax - windowSec);
    const tSpan = Math.max(1, tMax - tMin);

    // Filter visible samples
    const vis: TelemetrySample[] = [];
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].t >= tMin - 0.5) vis.push(samples[i]);
    }

    // Compute smooth damped adaptive Y-axis max
    const isLoc = this.config.metric === 'loc';
    let peakVal = isLoc ? 4.5 : 35.0;
    for (let i = 0; i < vis.length; i++) {
      const vb = isLoc ? vis[i].locBase : vis[i].trkBase;
      const vp = isLoc ? vis[i].locProp : vis[i].trkProp;
      if (vb > peakVal) peakVal = vb;
      if (vp > peakVal) peakVal = vp;
    }
    const desiredMax = Math.ceil((peakVal * 1.18) / (isLoc ? 2 : 20)) * (isLoc ? 2 : 20);
    if (isExport) {
      this.yMaxDisplay = desiredMax;
    } else {
      this.yMaxDisplay += (desiredMax - this.yMaxDisplay) * 0.08;
    }
    const yMax = Math.max(isLoc ? 4 : 20, this.yMaxDisplay);

    const mapX = (t: number) => padLeft + ((t - tMin) / tSpan) * plotW;
    const mapY = (val: number) => padTop + plotH - (Math.max(0, Math.min(val, yMax * 1.05)) / yMax) * plotH;

    // 1. Burst Challenge Event Curtains (通信拒止 / 拓扑切换 / 岛礁强遮挡 / 脉冲干扰)
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotW, plotH);
    ctx.clip();

    const labelOccupancy: number[] = [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const eEnd = ev.tEnd ?? latestT;
      if (eEnd < tMin || ev.tStart > tMax) continue;
      const x1 = Math.max(padLeft, mapX(ev.tStart));
      const x2 = Math.min(padLeft + plotW, mapX(eEnd));
      const ew = Math.max(2.5, x2 - x1);

      const evGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      const isDenial = ev.type === 'comm_denial' || ev.type === 'impulse_noise';
      evGrad.addColorStop(0, isDenial ? 'rgba(255, 76, 56, 0.24)' : 'rgba(245, 158, 11, 0.18)');
      evGrad.addColorStop(1, isDenial ? 'rgba(255, 76, 56, 0.03)' : 'rgba(245, 158, 11, 0.02)');
      ctx.fillStyle = evGrad;
      ctx.fillRect(x1, padTop, ew, plotH);

      if (this.eventHatchPattern) {
        ctx.fillStyle = this.eventHatchPattern;
        ctx.fillRect(x1, padTop, ew, plotH);
      }

      // Crisp top accent hairline on event band
      ctx.fillStyle = isDenial ? 'rgba(255, 96, 72, 0.72)' : 'rgba(251, 191, 36, 0.65)';
      ctx.fillRect(x1, padTop, ew, 1.8);

      // Micro floating event tag (avoid overlapping tags)
      if (ew >= 18) {
        const tagX = x1 + 4;
        const collides = labelOccupancy.some((ox) => Math.abs(ox - tagX) < 52);
        if (!collides && tagX + 46 < padLeft + plotW) {
          labelOccupancy.push(tagX);
          ctx.font = `600 ${isLarge ? 10.5 : 9}px "Segoe UI Variable", "Microsoft YaHei UI", sans-serif`;
          const tw = ctx.measureText(ev.label).width + 8;
          ctx.fillStyle = isDenial ? 'rgba(130, 24, 24, 0.78)' : 'rgba(110, 68, 12, 0.78)';
          ctx.beginPath();
          ctx.roundRect(tagX, padTop + 4, tw, isLarge ? 16 : 14, 3);
          ctx.fill();
          ctx.fillStyle = isDenial ? '#ffb4a8' : '#fde68a';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(ev.label, tagX + 4, padTop + (isLarge ? 12 : 11));
        }
      }
    }
    ctx.restore();

    // 2. Restrained Horizontal Dashed Reference Grid & Clean Axis Labels
    const yTicks = 4;
    ctx.font = `500 ${isLarge ? 11 : 9.5}px "Consolas", "JetBrains Mono", monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let k = 0; k <= yTicks; k++) {
      const frac = k / yTicks;
      const val = yMax * frac;
      const y = padTop + plotH - frac * plotH;

      ctx.save();
      ctx.strokeStyle = k === 0 ? 'rgba(140, 200, 255, 0.24)' : 'rgba(140, 200, 255, 0.11)';
      ctx.lineWidth = 1;
      if (k > 0) ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = 'rgba(176, 214, 245, 0.78)';
      const txt = val >= 10 ? val.toFixed(0) : val.toFixed(1);
      ctx.fillText(k === yTicks ? `${txt}${this.config.unit}` : txt, padLeft - 6, y);
    }

    // X-axis time ticks
    const xTicks = isLarge ? 6 : 4;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let k = 0; k <= xTicks; k++) {
      const frac = k / xTicks;
      const tVal = tMin + frac * tSpan;
      const x = padLeft + frac * plotW;
      ctx.fillStyle = 'rgba(156, 198, 232, 0.68)';
      ctx.fillText(`${tVal.toFixed(0)}s`, x, padTop + plotH + 5);
    }

    if (vis.length < 2) {
      ctx.restore();
      return;
    }

    // Subsample gently if >160 points in compact chart to keep Bezier silky smooth
    const stride = vis.length > 180 ? Math.ceil(vis.length / 180) : 1;
    const ptsBase: Pt[] = [];
    const ptsProp: Pt[] = [];
    const subSamples: TelemetrySample[] = [];
    for (let i = 0; i < vis.length; i += stride) {
      const s = vis[i];
      const x = mapX(s.t);
      ptsBase.push({ x, y: mapY(isLoc ? s.locBase : s.trkBase) });
      ptsProp.push({ x, y: mapY(isLoc ? s.locProp : s.trkProp) });
      subSamples.push(s);
    }
    // Always include exact latest sample at leading edge
    const lastS = vis[vis.length - 1];
    if (subSamples[subSamples.length - 1] !== lastS) {
      const x = mapX(lastS.t);
      ptsBase.push({ x, y: mapY(isLoc ? lastS.locBase : lastS.trkBase) });
      ptsProp.push({ x, y: mapY(isLoc ? lastS.locProp : lastS.trkProp) });
      subSamples.push(lastS);
    }

    const mBase = computeMonotoneTangents(ptsBase);
    const mProp = computeMonotoneTangents(ptsProp);

    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop - 4, plotW + 2, plotH + 6);
    ctx.clip();

    // 3. Advantage Delta Band (closed emerald-cyan translucent ribbon + 45° diagonal hatch between Baseline & Proposed!)
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, ptsBase, mBase, true);
    ctx.lineTo(ptsProp[ptsProp.length - 1].x, ptsProp[ptsProp.length - 1].y);
    traceMonotoneSplineReverse(ctx, ptsProp, mProp);
    ctx.closePath();

    const deltaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    deltaGrad.addColorStop(0, 'rgba(16, 245, 196, 0.24)');
    deltaGrad.addColorStop(1, 'rgba(0, 212, 255, 0.06)');
    ctx.fillStyle = deltaGrad;
    ctx.fill();
    if (this.hatchPattern) {
      ctx.fillStyle = this.hatchPattern;
      ctx.fill();
    }
    ctx.restore();

    // 4. Proposed Curve Smooth Vertical Area Fill
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, ptsProp, mProp, true);
    ctx.lineTo(ptsProp[ptsProp.length - 1].x, padTop + plotH);
    ctx.lineTo(ptsProp[0].x, padTop + plotH);
    ctx.closePath();
    const areaGrad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
    areaGrad.addColorStop(0, 'rgba(0, 229, 255, 0.26)');
    areaGrad.addColorStop(1, 'rgba(0, 229, 255, 0.0)');
    ctx.fillStyle = areaGrad;
    ctx.fill();
    ctx.restore();

    // 5. Traditional Baseline Curve (Warm Coral-Amber Dashed + Soft Glow)
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, ptsBase, mBase, true);
    ctx.strokeStyle = 'rgba(255, 126, 74, 0.92)';
    ctx.lineWidth = isLarge ? 2.1 : 1.8;
    ctx.setLineDash([5.5, 4]);
    ctx.shadowColor = 'rgba(255, 118, 64, 0.48)';
    ctx.shadowBlur = 7;
    ctx.stroke();
    ctx.restore();

    // 6. Proposed Advanced Curve (Electric Cyan -> Ice Blue Gradient + Dual-Pass Optical Bloom Glow!)
    const lineGrad = ctx.createLinearGradient(padLeft, 0, padLeft + plotW, 0);
    lineGrad.addColorStop(0, '#00c8ff');
    lineGrad.addColorStop(0.55, '#00e5ff');
    lineGrad.addColorStop(1, '#8ef8ff');

    // Pass 1: Wide soft bloom aura
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, ptsProp, mProp, true);
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.32)';
    ctx.lineWidth = isLarge ? 6.5 : 5.4;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0, 229, 255, 0.72)';
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();

    // Pass 2: Razor-sharp glowing electric-cyan core stroke
    ctx.save();
    ctx.beginPath();
    traceMonotoneSpline(ctx, ptsProp, mProp, true);
    ctx.strokeStyle = lineGrad;
    ctx.lineWidth = isLarge ? 2.6 : 2.35;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(100, 244, 255, 0.85)';
    ctx.shadowBlur = 5;
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // end plot clip

    // 7. Leading-Edge 60fps Breathing Beacons + Auto-Collision-Avoiding Magnetic Value Capsules
    const headBase = ptsBase[ptsBase.length - 1];
    const headProp = ptsProp[ptsProp.length - 1];
    const valBase = isLoc ? lastS.locBase : lastS.trkBase;
    const valProp = isLoc ? lastS.locProp : lastS.trkProp;

    const pulse = 0.5 + 0.5 * Math.sin(animTime * 4.4);
    const drawBeacon = (pt: Pt, coreCol: string, glowRgb: string) => {
      // Outer breathing halo
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.5 + pulse * 4.2, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${glowRgb}, ${0.28 * (1 - pulse * 0.5)})`;
      ctx.fill();
      // Mid ring
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.6, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(${glowRgb}, 0.85)`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Crisp bright center dot
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = coreCol;
      ctx.fill();
    };

    drawBeacon(headBase, '#ffd5c2', '255, 126, 74');
    drawBeacon(headProp, '#ffffff', '0, 229, 255');

    // Auto-avoiding magnetic value capsules on right margin
    let yCapBase = Math.max(padTop + 9, Math.min(padTop + plotH - 9, headBase.y));
    let yCapProp = Math.max(padTop + 9, Math.min(padTop + plotH - 9, headProp.y));
    const minSep = isLarge ? 20 : 17;
    if (Math.abs(yCapBase - yCapProp) < minSep) {
      const mid = 0.5 * (yCapBase + yCapProp);
      if (yCapBase <= yCapProp) {
        yCapBase = Math.max(padTop + 8, mid - minSep * 0.5);
        yCapProp = Math.min(padTop + plotH - 8, yCapBase + minSep);
      } else {
        yCapProp = Math.max(padTop + 8, mid - minSep * 0.5);
        yCapBase = Math.min(padTop + plotH - 8, yCapProp + minSep);
      }
    }

    const drawCapsule = (y: number, text: string, bg: string, border: string, fg: string) => {
      const capX = padLeft + plotW + 6;
      const capW = padRight - 10;
      const capH = isLarge ? 18 : 15;
      ctx.fillStyle = bg;
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(capX, y - capH * 0.5, capW, capH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.font = `600 ${isLarge ? 11 : 9.5}px "Consolas", "JetBrains Mono", monospace`;
      ctx.fillStyle = fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, capX + capW * 0.5, y + 0.5);
    };

    const fmtVal = (v: number) => (v >= 100 ? `${v.toFixed(0)}m` : `${v.toFixed(1)}m`);
    drawCapsule(yCapBase, fmtVal(valBase), 'rgba(72, 26, 14, 0.86)', 'rgba(255, 130, 78, 0.65)', '#ffc0a3');
    drawCapsule(yCapProp, fmtVal(valProp), 'rgba(4, 48, 68, 0.90)', 'rgba(0, 229, 255, 0.78)', '#a8f9ff');

    // 8. Interactive Magnetic Crosshair Probe & Frosted Deep-Sea Floating Tooltip
    if (!isExport && this.hoverX !== null && this.hoverX >= padLeft && this.hoverX <= padLeft + plotW) {
      // Find nearest sample
      let bestIdx = 0;
      let bestDist = 1e9;
      for (let i = 0; i < ptsProp.length; i++) {
        const d = Math.abs(ptsProp[i].x - this.hoverX);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const sp = subSamples[bestIdx];
      const pb = ptsBase[bestIdx];
      const pp = ptsProp[bestIdx];
      const vb = isLoc ? sp.locBase : sp.trkBase;
      const vp = isLoc ? sp.locProp : sp.trkProp;
      const absDrop = vb - vp;
      const pctGain = vb > 1e-4 ? (absDrop / vb) * 100 : 0;

      // Vertical razor-sharp crosshair line
      ctx.save();
      ctx.strokeStyle = 'rgba(180, 232, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(pp.x, padTop);
      ctx.lineTo(pp.x, padTop + plotH);
      ctx.stroke();
      ctx.restore();

      // Highlighted snap rings on both splines
      const drawSnap = (pt: Pt, stroke: string) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#05152b';
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      };
      drawSnap(pb, '#ff8552');
      drawSnap(pp, '#00e5ff');

      // Deep-sea glass floating tooltip card
      const tipW = isLarge ? 186 : 158;
      const tipH = isLarge ? 86 : 74;
      let tipX = pp.x + 12;
      if (tipX + tipW > padLeft + plotW - 4) tipX = pp.x - tipW - 12;
      let tipY = Math.min(pb.y, pp.y) - 10;
      tipY = Math.max(padTop + 4, Math.min(padTop + plotH - tipH - 4, tipY));

      ctx.save();
      ctx.fillStyle = 'rgba(5, 19, 42, 0.92)';
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.42)';
      ctx.lineWidth = 1;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.roundRect(tipX, tipY, tipW, tipH, 7);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const lh = isLarge ? 18 : 15.5;
      const txL = tipX + 9;
      const txR = tipX + tipW - 9;
      let cy = tipY + (isLarge ? 14 : 12);

      ctx.font = `600 ${isLarge ? 11 : 9.5}px "Consolas", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#9ac8eb';
      ctx.fillText(`T = ${sp.t.toFixed(1)} s`, txL, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = pctGain >= this.config.targetGainThreshold ? '#10f5c4' : '#7dd3fc';
      ctx.fillText(`+${pctGain.toFixed(1)}%`, txR, cy);

      cy += lh;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffb596';
      ctx.fillText(this.config.baselineLabel, txL, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fff0ea';
      ctx.fillText(`${vb.toFixed(2)} m`, txR, cy);

      cy += lh;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#6cf2ff';
      ctx.fillText(this.config.proposedLabel, txL, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`${vp.toFixed(2)} m`, txR, cy);

      cy += lh;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#89b7db';
      ctx.fillText('绝对降幅', txL, cy);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#10f5c4';
      ctx.fillText(`${absDrop >= 0 ? '-' : '+'}${Math.abs(absDrop).toFixed(2)} m`, txR, cy);
    }

    ctx.restore();
  }
}
