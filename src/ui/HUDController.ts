import type { CameraPreset } from '../scene/SceneManager';
import type { TacticalLayersVisibility } from '../scene/tactical';
import type { ChallengeConfig, EventInterval, ManeuverMode, SimSnapshot, TelemetrySample } from '../sim/types';
import { ICONS } from './icons';
import { AerospaceTelemetryChart } from './TelemetryChart';

export interface HUDCallbacks {
  onTogglePlay: () => void;
  onReset: () => void;
  onCycleSpeed: () => void;
  onSetManeuver: (mode: ManeuverMode) => void;
  onToggleChallenge: (key: 'commDenial' | 'topoSwitching' | 'impulseNoise') => void;
  onSetCamera: (preset: CameraPreset) => void;
  onToggleLayer: (key: keyof TacticalLayersVisibility) => void;
  onExportCSV: () => void;
  onToggleFullscreen: () => void;
  onExitApp: () => void;
}

export class HUDController {
  private readonly locChart: AerospaceTelemetryChart;
  private readonly trkChart: AerospaceTelemetryChart;
  private lightboxChart: AerospaceTelemetryChart | null = null;
  private activeLightboxMetric: 'loc' | 'trk' | null = null;

  // Cached DOM references (zero querySelector per frame)
  private readonly elStatusDot: HTMLElement;
  private readonly elSimClock: HTMLElement;
  private readonly elFps: HTMLElement;
  private readonly elAlertStrip: HTMLElement;
  private readonly elLeftDock: HTMLElement;
  private readonly elRightDock: HTMLElement;
  private readonly elMechCard: HTMLElement;

  // KPI elements
  private readonly elLocGain: HTMLElement;
  private readonly elLocPass: HTMLElement;
  private readonly elLocProp: HTMLElement;
  private readonly elLocBase: HTMLElement;
  private readonly elTrkGain: HTMLElement;
  private readonly elTrkPass: HTMLElement;
  private readonly elTrkProp: HTMLElement;
  private readonly elTrkBase: HTMLElement;

  // Algorithm Mechanism elements
  private readonly elImmVal0: HTMLElement;
  private readonly elImmVal1: HTMLElement;
  private readonly elImmVal2: HTMLElement;
  private readonly elImmBar0: HTMLElement;
  private readonly elImmBar1: HTMLElement;
  private readonly elImmBar2: HTMLElement;
  private readonly elMccRej: HTMLElement;
  private readonly elLambda2: HTMLElement;
  private readonly elLosVis: HTMLElement;
  private readonly elEsoNorm: HTMLElement;
  private readonly elCbfCount: HTMLElement;
  private readonly elActiveLinks: HTMLElement;

  // Interactive button references
  private readonly btnPlay: HTMLButtonElement;
  private readonly btnSpeed: HTMLButtonElement;
  private readonly btnFullscreen: HTMLButtonElement;
  private readonly btnPanelToggle: HTMLButtonElement;
  private readonly maneuverBtns = new Map<ManeuverMode, HTMLButtonElement>();
  private readonly challengeBtns = new Map<'commDenial' | 'topoSwitching' | 'impulseNoise', HTMLButtonElement>();
  private readonly cameraBtns = new Map<CameraPreset, HTMLButtonElement>();
  private readonly layerBtns = new Map<keyof TacticalLayersVisibility, HTMLButtonElement>();

  // Lightbox elements
  private readonly elLightbox: HTMLElement;
  private readonly elLightboxTitle: HTMLElement;
  private readonly elLightboxSub: HTMLElement;
  private readonly elLightboxCanvas: HTMLCanvasElement;
  private readonly btnLightboxExport: HTMLButtonElement;

  // Tooltip element
  private readonly elTooltip: HTMLElement;

  private panelsCollapsed = false;

  constructor(root: HTMLElement, callbacks: HUDCallbacks) {
    root.insertAdjacentHTML('beforeend', this.buildTemplate());

    this.elStatusDot = root.querySelector('#hud-status-dot')!;
    this.elSimClock = root.querySelector('#hud-sim-clock')!;
    this.elFps = root.querySelector('#hud-fps')!;
    this.elAlertStrip = root.querySelector('#hud-alert-strip')!;
    this.elLeftDock = root.querySelector('#hud-left-dock')!;
    this.elRightDock = root.querySelector('#hud-right-dock')!;
    this.elMechCard = root.querySelector('#hud-mech-card')!;

    this.elLocGain = root.querySelector('#kpi-loc-gain')!;
    this.elLocPass = root.querySelector('#kpi-loc-pass')!;
    this.elLocProp = root.querySelector('#kpi-loc-prop')!;
    this.elLocBase = root.querySelector('#kpi-loc-base')!;
    this.elTrkGain = root.querySelector('#kpi-trk-gain')!;
    this.elTrkPass = root.querySelector('#kpi-trk-pass')!;
    this.elTrkProp = root.querySelector('#kpi-trk-prop')!;
    this.elTrkBase = root.querySelector('#kpi-trk-base')!;

    this.elImmVal0 = root.querySelector('#imm-v0')!;
    this.elImmVal1 = root.querySelector('#imm-v1')!;
    this.elImmVal2 = root.querySelector('#imm-v2')!;
    this.elImmBar0 = root.querySelector('#imm-b0')!;
    this.elImmBar1 = root.querySelector('#imm-b1')!;
    this.elImmBar2 = root.querySelector('#imm-b2')!;
    this.elMccRej = root.querySelector('#mech-mcc')!;
    this.elLambda2 = root.querySelector('#mech-lam2')!;
    this.elLosVis = root.querySelector('#mech-los')!;
    this.elEsoNorm = root.querySelector('#mech-eso')!;
    this.elCbfCount = root.querySelector('#mech-cbf')!;
    this.elActiveLinks = root.querySelector('#mech-links')!;

    this.btnPlay = root.querySelector('#btn-play')!;
    this.btnSpeed = root.querySelector('#btn-speed')!;
    this.btnFullscreen = root.querySelector('#btn-fullscreen')!;
    this.btnPanelToggle = root.querySelector('#btn-panel-toggle')!;

    this.elLightbox = root.querySelector('#hud-lightbox')!;
    this.elLightboxTitle = root.querySelector('#lb-title')!;
    this.elLightboxSub = root.querySelector('#lb-sub')!;
    this.elLightboxCanvas = root.querySelector('#lb-canvas')!;
    this.btnLightboxExport = root.querySelector('#lb-export')!;
    this.elTooltip = root.querySelector('#hud-tooltip')!;

    this.locChart = new AerospaceTelemetryChart(root.querySelector('#chart-loc')!, {
      metric: 'loc',
      title: '协同定位误差 RMSE 实时对比',
      proposedLabel: 'MC-IMM-KLA',
      baselineLabel: 'D-EKF',
      unit: 'm',
      targetGainThreshold: 30,
    });

    this.trkChart = new AerospaceTelemetryChart(root.querySelector('#chart-trk')!, {
      metric: 'trk',
      title: '协同跟踪误差 RMSE 实时对比',
      proposedLabel: 'ESO-CBF-CT',
      baselineLabel: 'APF-PID',
      unit: 'm',
      targetGainThreshold: 20,
    });

    this.bindEvents(root, callbacks);
    this.bindTooltips(root);
  }

  private buildTemplate(): string {
    return /* html */ `
      <!-- Top-Left Identity & Live Telemetry Clock -->
      <header class="hud-top-left glass-panel">
        <img class="brand-mark" src="/app-mark.png" alt="" />
        <div class="brand-meta">
          <div class="brand-title">多无人系统智能协同自适应定位与跟踪仿真平台</div>
          <div class="brand-sub">
            <span class="status-dot" id="hud-status-dot"></span>
            <span class="algo-tag">MC-IMM-KLA + ESO-CBF-CT</span>
            <span>vs</span>
            <span>D-EKF + APF-PID</span>
          </div>
        </div>
        <div class="header-divider"></div>
        <div class="clock-fps">
          <span class="tabular" id="hud-sim-clock">T+00:00.0</span>
          <span class="fps-pill tabular" id="hud-fps">60 FPS</span>
        </div>
      </header>

      <!-- Top-Center Live Burst Event Alerts (rendered only when active) -->
      <div class="alert-strip" id="hud-alert-strip"></div>

      <!-- Top-Right Fixed Utility & Safe Exit Cluster (Clear Icon + Label) -->
      <div class="hud-top-right glass-panel">
        <button class="ui-btn top-btn active" id="btn-panel-toggle" data-tip="收起或展开左右面板" data-key="H">${ICONS.panelToggle}<span>面板</span></button>
        <button class="ui-btn top-btn" id="btn-fullscreen" data-tip="切换全屏 / 窗口模式" data-key="Esc">${ICONS.fullscreenExit}<span>窗口</span></button>
        <button class="ui-btn top-btn exit-btn" id="btn-exit" data-tip="安全关闭仿真平台">${ICONS.powerExit}<span>退出</span></button>
      </div>

      <!-- LEFT BALANCED FLOATING MISSION CONTROL & MECHANISM PANEL -->
      <aside class="hud-left-dock" id="hud-left-dock" aria-label="仿真任务操控栏">
        <section class="control-panel glass-panel">
          <!-- 1. Simulation Transport -->
          <div class="ctrl-section">
            <div class="ctrl-label"><span>仿真控制</span></div>
            <div class="ctrl-row-3">
              <button class="ui-btn active" id="btn-play" data-tip="暂停或继续运行" data-key="Space">${ICONS.pause}<span>暂停</span></button>
              <button class="ui-btn" id="btn-reset" data-tip="恢复初始态势" data-key="R">${ICONS.reset}<span>重置</span></button>
              <button class="ui-btn tabular" id="btn-speed" data-tip="循环切换仿真倍速">1×</button>
            </div>
          </div>

          <!-- 2. Target Maneuver Regime -->
          <div class="ctrl-section">
            <div class="ctrl-label"><span>目标机动模式</span></div>
            <div class="ctrl-grid-2">
              <button class="ui-btn active" data-maneuver="auto">${ICONS.autoCycle}<span>自动循环</span></button>
              <button class="ui-btn" data-maneuver="weaving">${ICONS.weaving}<span>蛇形突防</span></button>
              <button class="ui-btn" data-maneuver="island_skirt">${ICONS.islandSkirt}<span>绕岛隐蔽</span></button>
              <button class="ui-btn" data-maneuver="burst_turn">${ICONS.burstTurn}<span>变速急转</span></button>
            </div>
          </div>

          <!-- 3. Challenge Stress Injection -->
          <div class="ctrl-section">
            <div class="ctrl-label"><span>对抗工况注入</span></div>
            <div class="ctrl-stack">
              <button class="ui-btn challenge-btn" data-challenge="commDenial">
                <span class="challenge-left">${ICONS.commDenial}<span>通信拒止</span></span>
                <span class="challenge-state">自动</span>
              </button>
              <button class="ui-btn challenge-btn" data-challenge="topoSwitching">
                <span class="challenge-left">${ICONS.topoSwitch}<span>拓扑切换</span></span>
                <span class="challenge-state">自动</span>
              </button>
              <button class="ui-btn challenge-btn" data-challenge="impulseNoise">
                <span class="challenge-left">${ICONS.impulseNoise}<span>脉冲干扰</span></span>
                <span class="challenge-state">常态</span>
              </button>
            </div>
          </div>
        </section>

        <!-- 4. Algorithm Internal Mechanism Telemetry (Balanced on Left Side) -->
        <section class="mech-card glass-panel" id="hud-mech-card">
          <div class="mech-header" id="hud-mech-toggle">
            <span>自研算法机理遥测</span>
            <span class="mech-chevron">${ICONS.chevronDown}</span>
          </div>
          <div class="mech-body">
            <div class="imm-bars">
              <div class="imm-pill">
                <div class="imm-pill-top"><span>CV</span><span class="tabular" id="imm-v0">54%</span></div>
                <div class="imm-track"><div class="imm-fill" id="imm-b0" style="width:54%"></div></div>
              </div>
              <div class="imm-pill">
                <div class="imm-pill-top"><span>左转</span><span class="tabular" id="imm-v1">23%</span></div>
                <div class="imm-track"><div class="imm-fill" id="imm-b1" style="width:23%"></div></div>
              </div>
              <div class="imm-pill">
                <div class="imm-pill-top"><span>右转</span><span class="tabular" id="imm-v2">23%</span></div>
                <div class="imm-track"><div class="imm-fill" id="imm-b2" style="width:23%"></div></div>
              </div>
            </div>
            <div class="mech-metrics-grid">
              <div class="mech-stat">
                <span class="mech-stat-label">脉冲抑制</span>
                <span class="mech-stat-val tabular" id="mech-mcc">99.0%</span>
              </div>
              <div class="mech-stat">
                <span class="mech-stat-label">连通 λ₂</span>
                <span class="mech-stat-val tabular" id="mech-lam2">2.10</span>
              </div>
              <div class="mech-stat">
                <span class="mech-stat-label">视距可见</span>
                <span class="mech-stat-val tabular" id="mech-los">12/15</span>
              </div>
              <div class="mech-stat">
                <span class="mech-stat-label">浪扰观测</span>
                <span class="mech-stat-val tabular" id="mech-eso">1.8</span>
              </div>
              <div class="mech-stat">
                <span class="mech-stat-label">CBF避障</span>
                <span class="mech-stat-val tabular" id="mech-cbf">0 艇</span>
              </div>
              <div class="mech-stat">
                <span class="mech-stat-label">活跃链路</span>
                <span class="mech-stat-val tabular" id="mech-links">24/32</span>
              </div>
            </div>
          </div>
        </section>
      </aside>

      <!-- RIGHT FLOATING PERFORMANCE & DUAL-CHART COLUMN -->
      <aside class="hud-right-dock" id="hud-right-dock" aria-label="性能对比曲线栏">
        <section class="kpi-card glass-panel">
          <div class="kpi-cell">
            <div class="kpi-head">
              <span>定位精度提升</span>
              <span class="kpi-pass" id="kpi-loc-pass">&gt;30% 达标</span>
            </div>
            <div class="kpi-gain tabular" id="kpi-loc-gain">+0.0%</div>
            <div class="kpi-compare tabular">
              <span class="prop-v" id="kpi-loc-prop">0.00m</span>
              <span class="base-v" id="kpi-loc-base">vs 0.00m</span>
            </div>
          </div>
          <div class="kpi-cell">
            <div class="kpi-head">
              <span>跟踪精度提升</span>
              <span class="kpi-pass" id="kpi-trk-pass">&gt;20% 达标</span>
            </div>
            <div class="kpi-gain tabular" id="kpi-trk-gain">+0.0%</div>
            <div class="kpi-compare tabular">
              <span class="prop-v" id="kpi-trk-prop">0.0m</span>
              <span class="base-v" id="kpi-trk-base">vs 0.0m</span>
            </div>
          </div>
        </section>

        <!-- Flagship Chart #1: Localization RMSE -->
        <section class="chart-card glass-panel">
          <div class="chart-header">
            <div class="chart-title-group">
              <div class="chart-title">协同定位误差 RMSE 实时对比</div>
              <div class="chart-legend">
                <span class="leg-item"><i class="leg-line-prop"></i>MC-IMM-KLA</span>
                <span class="leg-item"><i class="leg-line-base"></i>D-EKF</span>
              </div>
            </div>
            <div class="chart-actions">
              <button class="ui-btn chart-mini-btn" id="btn-loc-expand" data-tip="大屏放大检视">${ICONS.expand}<span>放大</span></button>
              <button class="ui-btn chart-mini-btn" id="btn-loc-export" data-tip="导出 4× 论文级高清图">${ICONS.downloadImg}<span>导图</span></button>
            </div>
          </div>
          <div class="chart-canvas-wrap">
            <canvas id="chart-loc"></canvas>
          </div>
        </section>

        <!-- Flagship Chart #2: Tracking RMSE -->
        <section class="chart-card glass-panel">
          <div class="chart-header">
            <div class="chart-title-group">
              <div class="chart-title">协同跟踪误差 RMSE 实时对比</div>
              <div class="chart-legend">
                <span class="leg-item"><i class="leg-line-prop"></i>ESO-CBF-CT</span>
                <span class="leg-item"><i class="leg-line-base"></i>APF-PID</span>
              </div>
            </div>
            <div class="chart-actions">
              <button class="ui-btn chart-mini-btn" id="btn-trk-expand" data-tip="大屏放大检视">${ICONS.expand}<span>放大</span></button>
              <button class="ui-btn chart-mini-btn" id="btn-trk-export" data-tip="导出 4× 论文级高清图">${ICONS.downloadImg}<span>导图</span></button>
            </div>
          </div>
          <div class="chart-canvas-wrap">
            <canvas id="chart-trk"></canvas>
          </div>
        </section>
      </aside>

      <!-- CENTERED BOTTOM FLOATING VIEWPORT & LAYER DOCK (Icon + Clear Text!) -->
      <nav class="hud-bottom-dock glass-panel" aria-label="视角与图层栏">
        <span class="dock-group-tag">视角</span>
        <button class="ui-btn active" data-cam="overview" data-key="1">${ICONS.camOverview}<span>全景</span></button>
        <button class="ui-btn" data-cam="chase" data-key="2">${ICONS.camChase}<span>追随</span></button>
        <button class="ui-btn" data-cam="aerial" data-key="3">${ICONS.camAerial}<span>高空</span></button>
        <button class="ui-btn" data-cam="channel" data-key="4">${ICONS.camChannel}<span>水道</span></button>

        <div class="dock-sep"></div>

        <span class="dock-group-tag">图层</span>
        <button class="ui-btn active" data-layer="commLinks">${ICONS.layerLinks}<span>链路</span></button>
        <button class="ui-btn active" data-layer="baselineGhost">${ICONS.layerGhost}<span>残影</span></button>
        <button class="ui-btn active" data-layer="uncertaintyRing">${ICONS.layerEllipse}<span>误差环</span></button>

        <div class="dock-sep"></div>

        <button class="ui-btn" id="btn-export-csv">${ICONS.exportCsv}<span>导出CSV</span></button>
      </nav>

      <!-- Subtle Keyboard Shortcut Tooltip -->
      <div class="hud-tooltip" id="hud-tooltip"></div>

      <!-- HD Lightbox Inspection Modal -->
      <div class="lightbox-backdrop" id="hud-lightbox">
        <div class="lightbox-dialog glass-panel">
          <div class="lightbox-top">
            <div class="lightbox-title-wrap">
              <div class="lightbox-title" id="lb-title"></div>
              <div class="lightbox-sub" id="lb-sub"></div>
            </div>
            <div class="lightbox-tools">
              <button class="ui-btn" id="lb-export">${ICONS.downloadImg}<span>导出 4× 高清图</span></button>
              <button class="ui-btn" id="lb-close">${ICONS.closeX}<span>关闭</span></button>
            </div>
          </div>
          <div class="lightbox-canvas-area">
            <canvas id="lb-canvas"></canvas>
          </div>
        </div>
      </div>
    `;
  }

  private bindEvents(root: HTMLElement, cb: HUDCallbacks): void {
    this.btnPlay.addEventListener('click', cb.onTogglePlay);
    root.querySelector('#btn-reset')!.addEventListener('click', cb.onReset);
    this.btnSpeed.addEventListener('click', cb.onCycleSpeed);
    this.btnFullscreen.addEventListener('click', cb.onToggleFullscreen);
    root.querySelector('#btn-exit')!.addEventListener('click', cb.onExitApp);
    root.querySelector('#btn-export-csv')!.addEventListener('click', cb.onExportCSV);

    this.btnPanelToggle.addEventListener('click', () => {
      this.panelsCollapsed = !this.panelsCollapsed;
      this.elLeftDock.classList.toggle('collapsed', this.panelsCollapsed);
      this.elRightDock.classList.toggle('collapsed', this.panelsCollapsed);
      this.btnPanelToggle.classList.toggle('active', !this.panelsCollapsed);
      const label = this.btnPanelToggle.querySelector('span');
      if (label) label.textContent = this.panelsCollapsed ? '显示' : '面板';
    });

    root.querySelector('#hud-mech-toggle')!.addEventListener('click', () => {
      this.elMechCard.classList.toggle('collapsed');
    });

    root.querySelectorAll<HTMLButtonElement>('[data-maneuver]').forEach((btn) => {
      const mode = btn.dataset.maneuver as ManeuverMode;
      this.maneuverBtns.set(mode, btn);
      btn.addEventListener('click', () => cb.onSetManeuver(mode));
    });

    root.querySelectorAll<HTMLButtonElement>('[data-challenge]').forEach((btn) => {
      const key = btn.dataset.challenge as 'commDenial' | 'topoSwitching' | 'impulseNoise';
      this.challengeBtns.set(key, btn);
      btn.addEventListener('click', () => cb.onToggleChallenge(key));
    });

    root.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      const preset = btn.dataset.cam as CameraPreset;
      this.cameraBtns.set(preset, btn);
      btn.addEventListener('click', () => cb.onSetCamera(preset));
    });

    root.querySelectorAll<HTMLButtonElement>('[data-layer]').forEach((btn) => {
      const key = btn.dataset.layer as keyof TacticalLayersVisibility;
      this.layerBtns.set(key, btn);
      btn.addEventListener('click', () => cb.onToggleLayer(key));
    });

    root.querySelector('#btn-loc-expand')!.addEventListener('click', () => this.openLightbox('loc'));
    root.querySelector('#btn-trk-expand')!.addEventListener('click', () => this.openLightbox('trk'));
    root.querySelector('#btn-loc-export')!.addEventListener('click', () =>
      this.locChart.exportHighResPNG('localization_rmse_4x.png'),
    );
    root.querySelector('#btn-trk-export')!.addEventListener('click', () =>
      this.trkChart.exportHighResPNG('tracking_rmse_4x.png'),
    );

    root.querySelector('#lb-close')!.addEventListener('click', () => this.closeLightbox());
    this.elLightbox.addEventListener('click', (e) => {
      if (e.target === this.elLightbox) this.closeLightbox();
    });
    this.btnLightboxExport.addEventListener('click', () => {
      if (!this.lightboxChart) return;
      const fn =
        this.activeLightboxMetric === 'loc' ? 'localization_rmse_hd_4x.png' : 'tracking_rmse_hd_4x.png';
      this.lightboxChart.exportHighResPNG(fn);
    });
  }

  private bindTooltips(root: HTMLElement): void {
    const show = (el: HTMLElement) => {
      const tip = el.dataset.tip;
      const key = el.dataset.key;
      if (!tip && !key) return;
      if (tip && key) {
        this.elTooltip.innerHTML = `<span>${tip}</span><kbd>${key}</kbd>`;
      } else if (tip) {
        this.elTooltip.innerHTML = `<span>${tip}</span>`;
      } else {
        this.elTooltip.innerHTML = `<span>快捷键</span><kbd>${key}</kbd>`;
      }
      const rect = el.getBoundingClientRect();
      this.elTooltip.classList.add('visible');

      const tipRect = this.elTooltip.getBoundingClientRect();
      let left = rect.left + rect.width * 0.5 - tipRect.width * 0.5;
      left = Math.max(10, Math.min(window.innerWidth - tipRect.width - 10, left));
      const top = rect.top > 90 ? rect.top - tipRect.height - 8 : rect.bottom + 8;
      this.elTooltip.style.left = `${left}px`;
      this.elTooltip.style.top = `${top}px`;
    };
    const hide = () => this.elTooltip.classList.remove('visible');

    root.querySelectorAll<HTMLElement>('[data-tip], [data-key]').forEach((el) => {
      el.addEventListener('mouseenter', () => show(el));
      el.addEventListener('mouseleave', hide);
      el.addEventListener('mousedown', hide);
    });
  }

  openLightbox(metric: 'loc' | 'trk'): void {
    this.activeLightboxMetric = metric;
    const cfg = metric === 'loc' ? this.locChart.config : this.trkChart.config;
    this.elLightboxTitle.textContent = cfg.title;
    this.elLightboxSub.textContent = `${cfg.proposedLabel} vs. ${cfg.baselineLabel}`;
    this.lightboxChart = new AerospaceTelemetryChart(this.elLightboxCanvas, cfg);
    this.elLightbox.classList.add('open');
  }

  closeLightbox(): void {
    this.activeLightboxMetric = null;
    this.lightboxChart = null;
    this.elLightbox.classList.remove('open');
  }

  isLightboxOpen(): boolean {
    return this.activeLightboxMetric !== null;
  }

  toggleRightPanel(): void {
    this.btnPanelToggle.click();
  }

  syncControlState(
    paused: boolean,
    speed: number,
    config: ChallengeConfig,
    camPreset: CameraPreset,
    layers: TacticalLayersVisibility,
    isFullscreen: boolean,
  ): void {
    this.btnPlay.innerHTML = paused ? `${ICONS.play}<span>继续</span>` : `${ICONS.pause}<span>暂停</span>`;
    this.btnPlay.classList.toggle('active', !paused);
    this.elStatusDot.classList.toggle('paused', paused);

    this.btnSpeed.textContent = `${speed}×`;
    this.btnSpeed.classList.toggle('active', speed > 1);

    this.btnFullscreen.innerHTML = isFullscreen
      ? `${ICONS.fullscreenExit}<span>窗口</span>`
      : `${ICONS.fullscreenEnter}<span>全屏</span>`;

    this.maneuverBtns.forEach((btn, mode) => btn.classList.toggle('active', config.maneuverMode === mode));

    const defaultStateText: Record<'commDenial' | 'topoSwitching' | 'impulseNoise', string> = {
      commDenial: '自动',
      topoSwitching: '自动',
      impulseNoise: '常态',
    };
    this.challengeBtns.forEach((btn, key) => {
      const active = config[key];
      btn.classList.toggle('challenge-active', active);
      const st = btn.querySelector('.challenge-state');
      if (st) st.textContent = active ? '已注入' : defaultStateText[key];
    });

    this.cameraBtns.forEach((btn, preset) => btn.classList.toggle('active', camPreset === preset));
    this.layerBtns.forEach((btn, key) => btn.classList.toggle('active', layers[key]));
  }

  updateTelemetry(
    snap: SimSnapshot,
    history: TelemetrySample[],
    events: EventInterval[],
    fps: number,
    animTime: number,
  ): void {
    const mins = Math.floor(snap.t / 60);
    const secs = snap.t % 60;
    this.elSimClock.textContent = `T+${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
    this.elFps.textContent = `${Math.round(fps)} FPS`;

    const lg = snap.locGainPct;
    const tg = snap.trkGainPct;
    this.elLocGain.textContent = `${lg >= 0 ? '+' : ''}${lg.toFixed(1)}%`;
    this.elLocPass.textContent = lg >= 30 ? '>30% 达标' : '收敛中';
    this.elLocPass.classList.toggle('pending', lg < 30);
    this.elLocProp.textContent = `${snap.locRmseCumProp.toFixed(2)}m`;
    this.elLocBase.textContent = `vs ${snap.locRmseCumBase.toFixed(2)}m`;

    this.elTrkGain.textContent = `${tg >= 0 ? '+' : ''}${tg.toFixed(1)}%`;
    this.elTrkPass.textContent = tg >= 20 ? '>20% 达标' : '收敛中';
    this.elTrkPass.classList.toggle('pending', tg < 20);
    this.elTrkProp.textContent = `${snap.trkRmseCumProp.toFixed(1)}m`;
    this.elTrkBase.textContent = `vs ${snap.trkRmseCumBase.toFixed(1)}m`;

    const [p0, p1, p2] = snap.diag.immProbs;
    this.elImmVal0.textContent = `${Math.round(p0 * 100)}%`;
    this.elImmVal1.textContent = `${Math.round(p1 * 100)}%`;
    this.elImmVal2.textContent = `${Math.round(p2 * 100)}%`;
    this.elImmBar0.style.width = `${(p0 * 100).toFixed(1)}%`;
    this.elImmBar1.style.width = `${(p1 * 100).toFixed(1)}%`;
    this.elImmBar2.style.width = `${(p2 * 100).toFixed(1)}%`;

    this.elMccRej.textContent = `${snap.diag.outlierRejectionPct.toFixed(1)}%`;
    this.elLambda2.textContent = snap.diag.lambda2.toFixed(2);
    this.elLosVis.textContent = `${snap.diag.usvVisibleCount + snap.diag.uavVisibleCount}/15`;
    this.elEsoNorm.textContent = `${snap.diag.esoDisturbanceNorm.toFixed(1)}`;
    this.elCbfCount.textContent = `${snap.diag.cbfActiveCount} 艇`;
    this.elActiveLinks.textContent = `${snap.diag.activeLinks}/${snap.diag.totalCandidateLinks}`;

    const labels: Record<string, { text: string; warn: boolean }> = {
      comm_denial: { text: '通信拒止中', warn: false },
      topo_switch: { text: '拓扑随机切换', warn: true },
      los_occlusion: { text: '岛礁视线强遮挡', warn: true },
      impulse_noise: { text: '强脉冲野值干扰', warn: false },
    };
    const alertHtml = snap.activeEvents
      .map((ev) => {
        const info = labels[ev];
        if (!info) return '';
        return `<span class="alert-badge${info.warn ? ' warn' : ''}"><i class="alert-pulse"></i>${info.text}</span>`;
      })
      .join('');
    if (this.elAlertStrip.innerHTML !== alertHtml) {
      this.elAlertStrip.innerHTML = alertHtml;
    }

    if (!this.panelsCollapsed) {
      this.locChart.render(history, events, animTime, false);
      this.trkChart.render(history, events, animTime, false);
    }
    if (this.lightboxChart) {
      this.lightboxChart.render(history, events, animTime, true);
    }
  }
}
