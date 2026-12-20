import { PROLOGUE_DURATION, PrologueRenderer, getPrologueActLabel } from './prologueRenderer';
import { PrologueAudio } from './prologueAudio';

const params = new URLSearchParams(window.location.search);
const isExport = params.get('export') === '1';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
const renderer = new PrologueRenderer();
const audio = new PrologueAudio();

const controlsEl = document.getElementById('controls') as HTMLElement | null;
const topEl = document.getElementById('top-bar') as HTMLElement | null;
const actEl = document.getElementById('act-label') as HTMLElement | null;
const fillEl = document.getElementById('progress-fill') as HTMLElement | null;
const timeEl = document.getElementById('time-label') as HTMLElement | null;
const playBtn = document.getElementById('btn-play') as HTMLButtonElement | null;
const replayBtn = document.getElementById('btn-replay') as HTMLButtonElement | null;
const muteBtn = document.getElementById('btn-mute') as HTMLButtonElement | null;
const progressBar = document.getElementById('progress-bar') as HTMLElement | null;

let currentT = 0;
let paused = false;
let muted = false;
let lastTs = performance.now();

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function resize(): void {
  const dpr = isExport ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  canvas.width = Math.max(1, Math.floor(w * dpr));
  canvas.height = Math.max(1, Math.floor(h * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function drawFrame(t: number): void {
  currentT = Math.max(0, Math.min(PROLOGUE_DURATION, t));
  renderer.render(ctx, currentT, canvas.width, canvas.height, !isExport);
  if (!isExport) {
    if (actEl) actEl.textContent = getPrologueActLabel(currentT);
    if (fillEl) fillEl.style.width = `${(currentT / PROLOGUE_DURATION) * 100}%`;
    if (timeEl) timeEl.textContent = `${fmt(currentT)} / ${fmt(PROLOGUE_DURATION)}`;
    if (playBtn) playBtn.textContent = paused ? '播放' : currentT >= PROLOGUE_DURATION ? '重播' : '暂停';
    if (muteBtn) muteBtn.textContent = muted ? '声音: 关' : '声音: 开';
  }
}

window.addEventListener('resize', () => {
  resize();
  drawFrame(currentT);
});
resize();

// Deterministic export API compatible with code-animation-prompts render_video.py
const win = window as unknown as {
  renderAt?: (t: number) => Promise<void>;
  PROLOGUE_DURATION?: number;
};
win.PROLOGUE_DURATION = PROLOGUE_DURATION;
win.renderAt = async (t: number) => {
  drawFrame(t);
};

if (isExport) {
  controlsEl?.remove();
  topEl?.remove();
  drawFrame(0);
} else {
  const ensureAudio = () => {
    audio.setSettings(0.65, muted);
    audio.start();
  };

  window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

  playBtn?.addEventListener('click', () => {
    audio.unlock();
    if (currentT >= PROLOGUE_DURATION) {
      currentT = 0;
      paused = false;
      audio.resetCuesForSeek(0);
      audio.start();
    } else {
      paused = !paused;
      if (!paused) audio.start();
    }
  });

  replayBtn?.addEventListener('click', () => {
    currentT = 0;
    paused = false;
    audio.resetCuesForSeek(0);
    ensureAudio();
  });

  muteBtn?.addEventListener('click', () => {
    muted = !muted;
    audio.setSettings(0.65, muted);
  });

  progressBar?.addEventListener('click', (e) => {
    const rect = progressBar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    currentT = ratio * PROLOGUE_DURATION;
    audio.resetCuesForSeek(currentT);
    drawFrame(currentT);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') {
      e.preventDefault();
      playBtn?.click();
    } else if (e.code === 'ArrowRight') {
      currentT = Math.min(PROLOGUE_DURATION, currentT + 3);
      audio.resetCuesForSeek(currentT);
    } else if (e.code === 'ArrowLeft') {
      currentT = Math.max(0, currentT - 3);
      audio.resetCuesForSeek(currentT);
    }
  });

  function loop(now: number): void {
    requestAnimationFrame(loop);
    const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    if (!paused && currentT < PROLOGUE_DURATION) {
      currentT = Math.min(PROLOGUE_DURATION, currentT + dt);
    }
    audio.update(currentT, paused || currentT >= PROLOGUE_DURATION);
    drawFrame(currentT);
  }
  drawFrame(0);
  requestAnimationFrame(loop);
}
