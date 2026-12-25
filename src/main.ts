import './style.css';
import { BattlefieldAudio } from './audio/soundEngine';
import { onFullscreenChange } from './core/fullscreen';
import { loadSettings, saveSettings, type RendererBackend } from './core/settings';
import { perfProbe } from './core/perfProbe';
import { InputController } from './input/playerInput';
import { TouchControls } from './input/touchControls';
import { BattlefieldHUD } from './render/hud';
import { BattlefieldRenderer } from './render/renderer';
import { resetTextureCaches } from './render/textures';
import { DynamicResolutionController } from './render/gl/drs';
import { createWebGL2Context } from './render/gl/glContext';
import { WebGLBattlefieldRenderer } from './render/gl/webglRenderer';
import { PROLOGUE_DURATION, PrologueRenderer, getPrologueActLabel } from './prologue/prologueRenderer';
import { PrologueAudio } from './prologue/prologueAudio';
import { WorldSimulation } from './simulation/worldSim';

let canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;
let activeBackend: 'webgl2' | 'canvas2d' = 'canvas2d';
let ctx2d: CanvasRenderingContext2D | null = null;
let glCtx: WebGL2RenderingContext | null = null;
let glRenderer: WebGLBattlefieldRenderer | null = null;
let contextLostSince: number | null = null;
let softwareFallbackActive = false;
let webglForcedFallback = false;

const initialSettings = loadSettings();
const drs = new DynamicResolutionController();

function resolveQueryRendererOverride(): RendererBackend | null {
  try {
    const val = new URLSearchParams(window.location.search).get('renderer');
    if (val === 'webgl2' || val === 'canvas2d' || val === 'auto') return val;
  } catch {
    // ignore URL parse issues
  }
  return null;
}

const queryRendererOverride = resolveQueryRendererOverride();

function desiredBackend(setting: RendererBackend): 'webgl2' | 'canvas2d' {
  const effective = queryRendererOverride ?? setting;
  if (effective === 'canvas2d' || webglForcedFallback) return 'canvas2d';
  return 'webgl2';
}

const audio = new BattlefieldAudio();
const sim = new WorldSimulation(audio, 1944);
sim.applySettings(initialSettings);
const renderer2d = new BattlefieldRenderer();
const prologueRenderer = new PrologueRenderer();
const prologueAudio = new PrologueAudio();
prologueAudio.setSettings(initialSettings.volume, initialSettings.muted);
let prologueT = 0;
let prologuePaused = false;
const hud = new BattlefieldHUD(hudRoot, initialSettings);
const inputCtrl = new InputController(canvas);
const touchCtrl = new TouchControls(hudRoot, canvas, inputCtrl);

inputCtrl.onFirstGesture = () => audio.unlock();

function replaceCanvasElement(): HTMLCanvasElement {
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  if (canvas.parentElement) {
    canvas.parentElement.replaceChild(fresh, canvas);
  }
  canvas = fresh;
  inputCtrl.rebindCanvas(canvas);
  touchCtrl.rebindCanvas(canvas);
  return canvas;
}

function initBackend(target: 'webgl2' | 'canvas2d', replaceEl = false): void {
  if (glRenderer) {
    glRenderer.dispose();
    glRenderer = null;
  }
  glCtx = null;
  ctx2d = null;
  contextLostSince = null;

  if (replaceEl) {
    replaceCanvasElement();
  }

  if (target === 'webgl2') {
    const gl = createWebGL2Context(canvas, {
      antialias: true,
      powerPreference: 'default',
    });
    if (gl) {
      try {
        glCtx = gl;
        glRenderer = new WebGLBattlefieldRenderer(gl, hudRoot);
        activeBackend = 'webgl2';
        attachCanvasListeners(canvas);
        resize();
        return;
      } catch (err) {
        console.warn('[Renderer] WebGL2 init failed, falling back to Canvas2D:', err);
        if (glRenderer) {
          glRenderer.dispose();
          glRenderer = null;
        }
        glCtx = null;
        webglForcedFallback = true;
        replaceCanvasElement();
      }
    } else {
      webglForcedFallback = true;
    }
  }

  ctx2d = canvas.getContext('2d', { alpha: false });
  if (!ctx2d) {
    ctx2d = canvas.getContext('2d');
  }
  activeBackend = 'canvas2d';
  resetTextureCaches();
  attachCanvasListeners(canvas);
  resize();
}

hud.bindCallbacks({
  onStartMode: (mode, nation = 'qingyuan', roleMode = 'offense', mapTheme = 'rain') => {
    audio.unlock();
    sim.startMode(mode, nation, roleMode, mapTheme);
  },
  onPreviewMapTheme: (mapTheme) => {
    sim.mapTheme = mapTheme;
    audio.setMapTheme(mapTheme);
  },
  onSelectRole: (role) => {
    audio.unlock();
    sim.applyPlayerRoleLoadout(role, true);
  },
  onContinueCheckpoint: (cp) => {
    audio.unlock();
    sim.startFromCheckpoint(cp);
  },
  onSettingsChanged: (next) => {
    const prevScale = sim.settings.renderScale;
    saveSettings(next);
    sim.applySettings(next);
    prologueAudio.setSettings(next.volume, next.muted);
    if (next.renderScale !== prevScale) drs.reset();
    if (next.renderer !== 'canvas2d' && webglForcedFallback && next.renderer === 'webgl2') {
      webglForcedFallback = false;
    }
    const want = desiredBackend(next.renderer);
    if (want !== activeBackend) {
      initBackend(want, true);
    } else {
      resize();
    }
  },
  onContinueAfterDeath: () => {
    sim.continueFromMemorial();
  },
  onRestartMode: () => {
    audio.unlock();
    sim.resetBattlefield();
    sim.onGameStarted();
  },
  onReturnToMenu: () => {
    inputCtrl.resetZoom();
    sim.cameraZoom = 1;
    sim.targetZoom = 1;
    sim.zoomHintTimer = 0;
    sim.mode = 'campaign';
    sim.resetBattlefield();
  },
  onRangeRefill: () => {
    audio.unlock();
    sim.refillRangePlayer();
  },
  onRangeToggleVehicle: () => {
    audio.unlock();
    sim.toggleRangeTargetVehicle();
  },
  onSkipTutorial: () => {
    sim.skipTutorial();
  },
  onSelectWeaponSlot: (idx) => {
    const p = sim.getPlayer();
    if (p && p.alive && idx >= 0 && idx < p.slots.length) {
      p.activeSlot = idx;
      p.reloading = false;
    }
  },
  onOpenPrologue: () => {
    audio.unlock();
    prologueT = 0;
    prologuePaused = false;
    prologueAudio.setSettings(sim.settings.volume, sim.settings.muted);
    prologueAudio.start();
  },
  onClosePrologue: () => {
    prologuePaused = true;
    prologueAudio.stop();
  },
  onPrologueTogglePause: () => {
    if (prologueT >= PROLOGUE_DURATION) {
      prologueT = 0;
      prologuePaused = false;
      prologueAudio.resetCuesForSeek(0);
      prologueAudio.start();
    } else {
      prologuePaused = !prologuePaused;
    }
  },
  onPrologueReplay: () => {
    prologueT = 0;
    prologuePaused = false;
    prologueAudio.resetCuesForSeek(0);
    prologueAudio.start();
  },
  onPrologueSeek: (t) => {
    prologueT = Math.max(0, Math.min(PROLOGUE_DURATION, t));
    prologueAudio.resetCuesForSeek(prologueT);
  },
});

let viewW = window.innerWidth;
let viewH = window.innerHeight;
function resolveTargetDpr(): number {
  const raw = window.devicePixelRatio || 1;
  if (sim.settings.renderScale === 'performance') return 1;
  const maxDpr = sim.settings.renderScale === 'balanced' ? Math.min(raw, 1.5) : Math.min(raw, 2);
  return Math.max(0.75, Math.min(maxDpr, maxDpr * drs.getScale()));
}

let currentDpr = resolveTargetDpr();

function resize(): void {
  currentDpr = resolveTargetDpr();
  viewW = Math.max(1, window.innerWidth);
  viewH = Math.max(1, window.innerHeight);
  canvas.width = Math.max(1, Math.floor(viewW * currentDpr));
  canvas.height = Math.max(1, Math.floor(viewH * currentDpr));
  if (ctx2d) {
    ctx2d.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
  }
}

function attachCanvasListeners(target: HTMLCanvasElement): void {
  target.addEventListener('contextlost', (e) => {
    e.preventDefault();
    if (contextLostSince === null) contextLostSince = performance.now();
  });
  target.addEventListener('contextrestored', () => {
    contextLostSince = null;
    resetTextureCaches();
    resize();
  });
  target.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (contextLostSince === null) contextLostSince = performance.now();
  });
  target.addEventListener('webglcontextrestored', () => {
    contextLostSince = null;
    if (activeBackend === 'webgl2' && glCtx && !glCtx.isContextLost()) {
      initBackend('webgl2', false);
    }
  });
}

function recoverCanvasFallback(): void {
  if (activeBackend === 'webgl2') {
    console.warn('[CanvasRecovery] WebGL2 context lost; falling back seamlessly to Canvas2D.');
    webglForcedFallback = true;
    initBackend('canvas2d', true);
    return;
  }
  if (softwareFallbackActive) return;
  const fresh = replaceCanvasElement();
  const nextCtx = fresh.getContext('2d', { alpha: false });
  if (!nextCtx) return;
  ctx2d = nextCtx;
  softwareFallbackActive = true;
  contextLostSince = null;
  resetTextureCaches();
  attachCanvasListeners(canvas);
  resize();
  console.warn('[CanvasRecovery] Canvas2D context lost; recreated surface cleanly.');
}

window.addEventListener('resize', resize);
onFullscreenChange(() => {
  resize();
  window.setTimeout(resize, 120);
});
initBackend(desiredBackend(initialSettings.renderer), false);

// Expose debug & perf handles only in dev mode so production builds stay clean
if (import.meta.env.DEV) {
  (window as unknown as { __STICKMAN_WAR__?: unknown; __STICKMAN_PERF__?: unknown }).__STICKMAN_WAR__ = {
    sim,
  };
  (window as unknown as { __STICKMAN_PERF__?: unknown }).__STICKMAN_PERF__ = perfProbe;
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'F9') {
    e.preventDefault();
    perfProbe.toggle();
  }
});

let lastTime = performance.now();
const EMPTY_INPUT = {
  left: false,
  right: false,
  up: false,
  down: false,
  sprint: false,
  jumpPressed: false,
  crouchToggle: false,
  proneToggle: false,
  fireHeld: false,
  firePressed: false,
  altFireHeld: false,
  reloadPressed: false,
  interactPressed: false,
  bandagePressed: false,
  fragPressed: false,
  smokePressed: false,
  fragCharging: false,
  smokeCharging: false,
  grenadeChargePower: 0,
  fragReleasePower: null,
  smokeReleasePower: null,
  meleePressed: false,
  callHelpPressed: false,
  slotPressed: null,
  mouseWorldX: 0,
  mouseWorldY: 0,
  mouseScreenX: 0,
  mouseScreenY: 0,
};

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = Number.isFinite(now) ? (now - lastTime) / 1000 : 0.016;
  const frameGapMs = Number.isFinite(now) ? now - lastTime : 16.67;
  const dt = Number.isFinite(rawDt) ? Math.max(0, Math.min(rawDt, 0.05)) : 0.016;
  if (Number.isFinite(now)) lastTime = now;
  const prof = perfProbe.enabled;
  const tFrame0 = prof ? perfProbe.now() : 0;
  if (prof) perfProbe.beginFrame();

  const isTitle = hud.isTitleOpen();
  const isPrologue = hud.isPrologueOpen();
  const blocked = hud.isMenuBlockingInput();

  if (isPrologue) {
    glRenderer?.hideOverlays();
    if (!prologuePaused && prologueT < PROLOGUE_DURATION) {
      prologueT = Math.min(PROLOGUE_DURATION, prologueT + dt);
    }
    prologueAudio.update(prologueT, prologuePaused || prologueT >= PROLOGUE_DURATION);
    const pCanvas = hud.getPrologueCanvas();
    if (pCanvas) {
      const targetW = Math.max(1, Math.floor(viewW * currentDpr));
      const targetH = Math.max(1, Math.floor(viewH * currentDpr));
      if (pCanvas.width !== targetW || pCanvas.height !== targetH) {
        pCanvas.width = targetW;
        pCanvas.height = targetH;
      }
      const pctx = pCanvas.getContext('2d');
      if (pctx) {
        prologueRenderer.render(pctx, prologueT, pCanvas.width, pCanvas.height);
      }
    }
    hud.updatePrologueUI(prologueT, PROLOGUE_DURATION, getPrologueActLabel(prologueT), prologuePaused);
    return;
  }
  EMPTY_INPUT.mouseWorldX = sim.cameraX + 200;
  EMPTY_INPUT.mouseWorldY = sim.cameraY;
  EMPTY_INPUT.mouseScreenX = viewW * 0.5;
  EMPTY_INPUT.mouseScreenY = viewH * 0.5;

  sim.targetZoom = isTitle || blocked ? 1 : inputCtrl.targetZoom;
  sim.cameraZoom += (sim.targetZoom - sim.cameraZoom) * (1 - Math.exp(-10 * dt));
  sim.zoomHintTimer = inputCtrl.zoomHintTimer;

  const sampled = blocked ? EMPTY_INPUT : inputCtrl.sample(sim.cameraX, sim.cameraY, viewW, viewH, dt, sim.cameraZoom);

  // While on title screen, slowly pan camera across the living war around the frontline!
  const tSim0 = prof ? perfProbe.now() : 0;
  if (isTitle) {
    sim.step(sampled, dt, viewW, viewH, true);
    const frontX = Number.isFinite(sim.director.frontlineX) ? sim.director.frontlineX : 30800;
    const targetCamX = frontX - 240 + Math.sin(sim.time * 0.12) * 320;
    const targetCamY = sim.terrain.getTerrainY(targetCamX) - 108;
    if (!Number.isFinite(sim.cameraX) || Math.abs(sim.cameraX - targetCamX) > 2200) {
      sim.cameraX = targetCamX;
      sim.cameraY = targetCamY;
    } else {
      const k = 1 - Math.exp(-1.5 * dt);
      sim.cameraX += (targetCamX - sim.cameraX) * k;
      sim.cameraY += (targetCamY - sim.cameraY) * k;
    }
  } else if (!blocked) {
    sim.step(sampled, dt, viewW, viewH);
  }
  if (prof) perfProbe.record('sim_total', perfProbe.now() - tSim0);
  if (!Number.isFinite(sim.cameraX)) sim.cameraX = 600;
  if (!Number.isFinite(sim.cameraY)) sim.cameraY = 380;

  // Lightweight Dynamic Resolution Scaling (auto-adjusts pixel ratio on slow GPUs / mobile)
  if (!isTitle && !blocked && sim.settings.renderScale !== 'performance') {
    if (drs.sample(frameGapMs, 1.0, 0.72)) {
      resize();
    }
  }

  // Self-heal if WebGL2 or Canvas2D surface crashes/loses context and fails to auto-restore
  const isLostNow =
    activeBackend === 'webgl2'
      ? Boolean(glCtx?.isContextLost())
      : Boolean(
          ctx2d &&
            typeof (ctx2d as unknown as { isContextLost?: () => boolean }).isContextLost === 'function' &&
            (ctx2d as unknown as { isContextLost: () => boolean }).isContextLost()
        );
  if (isLostNow) {
    if (contextLostSince === null) contextLostSince = now;
    if (now - contextLostSince > (activeBackend === 'webgl2' ? 600 : 350)) recoverCanvasFallback();
  } else {
    contextLostSince = null;
  }

  const tRen0 = prof ? perfProbe.now() : 0;
  let drawCalls: number | undefined;
  if (activeBackend === 'webgl2' && glRenderer && glCtx && !glCtx.isContextLost()) {
    glRenderer.render(sim, sampled, viewW, viewH, canvas.width, canvas.height, isTitle || blocked);
    drawCalls = glRenderer.getLastDrawCalls();
  } else if (ctx2d) {
    glRenderer?.hideOverlays();
    ctx2d.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
    renderer2d.render(ctx2d, sim, sampled, viewW, viewH, isTitle || blocked, currentDpr);
  }
  if (prof) perfProbe.record('render_total', perfProbe.now() - tRen0);
  const tHud0 = prof ? perfProbe.now() : 0;
  hud.update(sim);
  touchCtrl.update(sim, !isTitle && !blocked && !isPrologue && !sim.victory && !sim.defeat);
  if (prof) {
    perfProbe.record('hud', perfProbe.now() - tHud0);
    perfProbe.record('frame_total', perfProbe.now() - tFrame0);
    let alive = 0;
    for (let i = 0; i < sim.soldiers.length; i++) if (sim.soldiers[i].alive) alive++;
    perfProbe.endFrame(frameGapMs, {
      dpr: currentDpr,
      canvasW: canvas.width,
      canvasH: canvas.height,
      backend: activeBackend,
      drawCalls,
      soldiersAlive: alive,
      soldiersTotal: sim.soldiers.length,
      ragdolls: sim.ragdolls.length,
      vehicles: sim.vehicles.length,
      particles: sim.particles.length,
      blastEffects: sim.blastEffects.length,
      projectiles: sim.projectiles.length,
      mapTheme: sim.mapTheme,
      cameraX: sim.cameraX,
    });
  }
}

requestAnimationFrame(frame);
