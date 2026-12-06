import './ui/styles.css';
import { type CameraPreset, SceneManager } from './scene/SceneManager';
import type { TacticalLayersVisibility } from './scene/tactical';
import { FIXED_DT, SimulationEngine } from './sim/engine';
import type { ManeuverMode } from './sim/types';
import { HUDController } from './ui/HUDController';

// Safe Tauri 2 invoke wrapper (works seamlessly in both Tauri WebView2 and standalone browser)
async function invokeTauri<T>(cmd: string): Promise<T | null> {
  try {
    if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<T>(cmd);
    }
  } catch {
    // Fallback outside Tauri runtime
  }
  return null;
}

function bootstrap(): void {
  // Disable native context menu & accidental wheel-zoom gestures in desktop WebView
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) e.preventDefault();
    },
    { passive: false },
  );

  const appRoot = document.getElementById('app')!;
  const viewportHost = document.createElement('div');
  viewportHost.className = 'viewport-canvas';
  appRoot.appendChild(viewportHost);

  const engine = new SimulationEngine(20260601);
  const sceneManager = new SceneManager(viewportHost);

  let paused = false;
  let speedMult = 1;
  const speedCycle = [1, 2, 4];
  let isFullscreen = true;

  // Query initial fullscreen state when running inside Tauri 2
  invokeTauri<boolean>('is_fullscreen').then((res) => {
    if (typeof res === 'boolean') {
      isFullscreen = res;
      syncUI();
    }
  });

  const handleToggleFullscreen = async () => {
    const res = await invokeTauri<boolean>('toggle_fullscreen');
    if (typeof res === 'boolean') {
      isFullscreen = res;
    } else {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen().catch(() => {});
        isFullscreen = true;
      } else {
        await document.exitFullscreen().catch(() => {});
        isFullscreen = false;
      }
    }
    syncUI();
  };

  const handleExitApp = async () => {
    const invoked = await invokeTauri<void>('exit_app');
    if (invoked === null) {
      window.close();
    }
  };

  const handleExportCSV = () => {
    const csv = engine.exportCSV();
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cooperative_tracking_telemetry_${Math.round(engine.getSnapshot().t)}s.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const hud = new HUDController(appRoot, {
    onTogglePlay: () => {
      paused = !paused;
      syncUI();
    },
    onReset: () => {
      engine.reset(20260601);
      sceneManager.resetTrails();
      prewarmScene();
      syncUI();
    },
    onCycleSpeed: () => {
      const idx = speedCycle.indexOf(speedMult);
      speedMult = speedCycle[(idx + 1) % speedCycle.length];
      syncUI();
    },
    onSetManeuver: (mode: ManeuverMode) => {
      engine.setConfig({ maneuverMode: mode });
      syncUI();
    },
    onToggleChallenge: (key) => {
      engine.setConfig({ [key]: !engine.config[key] });
      syncUI();
    },
    onSetCamera: (preset: CameraPreset) => {
      sceneManager.setCameraPreset(preset, engine.getSnapshot());
      syncUI();
    },
    onToggleLayer: (key: keyof TacticalLayersVisibility) => {
      sceneManager.layers[key] = !sceneManager.layers[key];
      syncUI();
    },
    onExportCSV: handleExportCSV,
    onToggleFullscreen: handleToggleFullscreen,
    onExitApp: handleExitApp,
  });

  function syncUI(): void {
    hud.syncControlState(
      paused,
      speedMult,
      engine.config,
      sceneManager.getCameraPreset(),
      sceneManager.layers,
      isFullscreen,
    );
  }

  // Deterministic pre-warm (16s of real RK4 integration ~80ms) so wakes, aerial silk trails,
  // and dual-track telemetry curves are immediately alive and physically mature on frame 1!
  function prewarmScene(): void {
    const warmSteps = 800; // 16.0s of real RK4 simulation
    for (let k = 0; k < warmSteps; k++) {
      engine.step();
      if (k % 6 === 0) {
        sceneManager.update(engine.getSnapshot(), k * FIXED_DT);
      }
    }
    const snap = engine.getSnapshot();
    sceneManager.setCameraPreset('overview', snap);
    // Snap immediately into documentary overview framing on initial boot (shows sea, islands, fleet & clouded sky)
    sceneManager.camera.position.set(snap.target.x - 235, 96, snap.target.z + 265);
    sceneManager.controls.target.set(snap.target.x + 18, 22, snap.target.z - 35);
    sceneManager.controls.update();
  }

  prewarmScene();
  syncUI();

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      paused = !paused;
      syncUI();
    } else if (e.code === 'KeyR') {
      engine.reset(20260601);
      sceneManager.resetTrails();
      prewarmScene();
      syncUI();
    } else if (e.code === 'KeyH') {
      hud.toggleRightPanel();
    } else if (e.code === 'Digit1') {
      sceneManager.setCameraPreset('overview', engine.getSnapshot());
      syncUI();
    } else if (e.code === 'Digit2') {
      sceneManager.setCameraPreset('chase', engine.getSnapshot());
      syncUI();
    } else if (e.code === 'Digit3') {
      sceneManager.setCameraPreset('aerial', engine.getSnapshot());
      syncUI();
    } else if (e.code === 'Digit4') {
      sceneManager.setCameraPreset('channel', engine.getSnapshot());
      syncUI();
    } else if (e.code === 'Escape') {
      if (hud.isLightboxOpen()) {
        hud.closeLightbox();
      } else {
        handleToggleFullscreen();
      }
    }
  });

  window.addEventListener('resize', () => {
    sceneManager.resize(window.innerWidth, window.innerHeight);
  });

  // Expose read-only test handle for automated multi-resolution verification
  (window as unknown as Record<string, unknown>).__SIM_DEBUG__ = {
    getSnapshot: () => engine.getSnapshot(),
    openLightbox: (m: 'loc' | 'trk') => hud.openLightbox(m),
    closeLightbox: () => hud.closeLightbox(),
    setCamera: (p: CameraPreset) => {
      sceneManager.setCameraPreset(p, engine.getSnapshot());
      syncUI();
    },
    setCustomView: (px: number, py: number, pz: number, tx: number, ty: number, tz: number) => {
      sceneManager.setManualView(px, py, pz, tx, ty, tz);
    },
    setPaused: (v: boolean) => {
      paused = v;
      syncUI();
    },
    advanceSeconds: (sec: number) => {
      const steps = Math.round(sec / FIXED_DT);
      for (let i = 0; i < steps; i++) {
        engine.step();
        if (i % 5 === 0) sceneManager.update(engine.getSnapshot(), performance.now() * 0.001);
      }
    },
  };

  // Fixed Timestep Accumulator main loop decoupled from display refresh rate
  let lastFrameMs = performance.now();
  let accumulator = 0;
  let fpsSmooth = 60;
  let firstFrameDone = false;

  const tick = (nowMs: number) => {
    requestAnimationFrame(tick);

    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastFrameMs) * 0.001));
    lastFrameMs = nowMs;
    fpsSmooth = fpsSmooth * 0.9 + (1 / dtSec) * 0.1;

    if (!paused) {
      accumulator += dtSec * speedMult;
      const maxStepsPerFrame = 8;
      let steps = 0;
      while (accumulator >= FIXED_DT && steps < maxStepsPerFrame) {
        engine.step();
        accumulator -= FIXED_DT;
        steps++;
      }
      if (steps >= maxStepsPerFrame) accumulator = 0;
    }

    const snap = engine.getSnapshot();
    const animTime = nowMs * 0.001;
    sceneManager.update(snap, animTime);
    hud.updateTelemetry(snap, engine.history, engine.events, fpsSmooth, animTime);

    if (!firstFrameDone) {
      firstFrameDone = true;
      const curtain = document.getElementById('boot-curtain');
      if (curtain) {
        requestAnimationFrame(() => curtain.classList.add('hidden'));
      }
    }
  };

  requestAnimationFrame(tick);
}

bootstrap();
