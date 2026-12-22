import './style.css';
import { BattlefieldAudio } from './audio/soundEngine';
import { onFullscreenChange } from './core/fullscreen';
import { loadSettings, saveSettings } from './core/settings';
import { perfProbe } from './core/perfProbe';
import { InputController } from './input/playerInput';
import { TouchControls } from './input/touchControls';
import { BattlefieldHUD } from './render/hud';
import { BattlefieldRenderer } from './render/renderer';
import { resetTextureCaches } from './render/textures';
import { PROLOGUE_DURATION, PrologueRenderer, getPrologueActLabel } from './prologue/prologueRenderer';
import { PrologueAudio } from './prologue/prologueAudio';
import { WorldSimulation } from './simulation/worldSim';

let canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;
let ctx = canvas.getContext('2d')!;
let contextLostSince: number | null = null;
let softwareFallbackActive = false;

const initialSettings = loadSettings();
const audio = new BattlefieldAudio();
const sim = new WorldSimulation(audio, 1944);
sim.applySettings(initialSettings);
const renderer = new BattlefieldRenderer();
const prologueRenderer = new PrologueRenderer();
const prologueAudio = new PrologueAudio();
prologueAudio.setSettings(initialSettings.volume, initialSettings.muted);
let prologueT = 0;
let prologuePaused = false;
const hud = new BattlefieldHUD(hudRoot, initialSettings);
const inputCtrl = new InputController(canvas);
const touchCtrl = new TouchControls(hudRoot, canvas, inputCtrl);

inputCtrl.onFirstGesture = () => audio.unlock();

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
    saveSettings(next);
    sim.applySettings(next);
    prologueAudio.setSettings(next.volume, next.muted);
    resize();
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
  if (sim.settings.renderScale === 'balanced') return Math.min(raw, 1.5);
  return Math.min(raw, 2);
}

let currentDpr = resolveTargetDpr();

function resize(): void {
  currentDpr = resolveTargetDpr();
  viewW = Math.max(1, window.innerWidth);
  viewH = Math.max(1, window.innerHeight);
  canvas.width = Math.max(1, Math.floor(viewW * currentDpr));
  canvas.height = Math.max(1, Math.floor(viewH * currentDpr));
  ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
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
}

function recoverCanvasWithSoftwareFallback(): void {
  if (softwareFallbackActive) return;
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  const nextCtx = fresh.getContext('2d', { willReadFrequently: true });
  if (!nextCtx || !canvas.parentElement) return;
  canvas.parentElement.replaceChild(fresh, canvas);
  canvas = fresh;
  ctx = nextCtx;
  softwareFallbackActive = true;
  contextLostSince = null;
  resetTextureCaches();
  attachCanvasListeners(canvas);
  inputCtrl.rebindCanvas(canvas);
  touchCtrl.rebindCanvas(canvas);
  resize();
  console.warn('[CanvasRecovery] GPU canvas context lost in browser; switched seamlessly to CPU software Canvas2D.');
}

window.addEventListener('resize', resize);
onFullscreenChange(() => {
  resize();
  window.setTimeout(resize, 120);
});
attachCanvasListeners(canvas);
resize();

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

  // Self-heal if Edge/Chromium D3D11 Canvas 2D surface crashes (sad-canvas white screen) and fails to auto-restore
  const maybeLost = ctx as unknown as { isContextLost?: () => boolean };
  const isLostNow = typeof maybeLost.isContextLost === 'function' && maybeLost.isContextLost();
  if (isLostNow) {
    if (contextLostSince === null) contextLostSince = now;
    if (now - contextLostSince > 350) recoverCanvasWithSoftwareFallback();
  } else {
    contextLostSince = null;
  }

  ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0);
  const tRen0 = prof ? perfProbe.now() : 0;
  renderer.render(ctx, sim, sampled, viewW, viewH, isTitle || blocked, currentDpr);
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
