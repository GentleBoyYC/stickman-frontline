import { clamp } from '../../core/math';
import { isTouchUI, mapPromptKeyToIcons } from '../../input/touchGlyphs';
import type { Soldier } from '../../core/types';
import type { WorldSimulation } from '../../simulation/worldSim';

/**
 * Lightweight pooled DOM overlay for crisp world-space text under WebGL2:
 * max 2 speech bubbles, 1 contextual [E] prompt, 4 demolition countdowns, 6 range hit popups.
 * Eliminates the need for a second full-screen 2D <canvas>, saving mobile VRAM & compositing bandwidth!
 */
export class WorldTextOverlay {
  private container: HTMLDivElement | null = null;
  private speechPool: HTMLDivElement[] = [];
  private promptEl: HTMLDivElement | null = null;
  private dcPool: HTMLDivElement[] = [];
  private popupPool: HTMLDivElement[] = [];
  private lastPromptKey = '';

  constructor(host: HTMLElement | null) {
    if (!host || typeof document === 'undefined') return;
    const layer = document.createElement('div');
    layer.id = 'world-text-overlay';
    layer.className = 'world-text-overlay hidden';
    host.prepend(layer);
    this.container = layer;

    for (let i = 0; i < 2; i++) {
      const el = document.createElement('div');
      el.className = 'wt-speech hidden';
      layer.appendChild(el);
      this.speechPool.push(el);
    }

    const pr = document.createElement('div');
    pr.className = 'wt-prompt hidden';
    layer.appendChild(pr);
    this.promptEl = pr;

    for (let i = 0; i < 4; i++) {
      const el = document.createElement('div');
      el.className = 'wt-dc hidden';
      layer.appendChild(el);
      this.dcPool.push(el);
    }

    for (let i = 0; i < 6; i++) {
      const el = document.createElement('div');
      el.className = 'wt-popup hidden';
      layer.appendChild(el);
      this.popupPool.push(el);
    }
  }

  public setVisible(visible: boolean): void {
    this.container?.classList.toggle('hidden', !visible);
  }

  public hideAll(): void {
    for (const el of this.speechPool) el.classList.add('hidden');
    this.promptEl?.classList.add('hidden');
    for (const el of this.dcPool) el.classList.add('hidden');
    for (const el of this.popupPool) el.classList.add('hidden');
  }

  public update(
    sim: WorldSimulation,
    speechCandidates: Soldier[],
    camX: number,
    camY: number,
    zoom: number,
    viewW: number,
    viewH: number,
    isTitleMode: boolean
  ): void {
    if (!this.container) return;
    this.container.classList.remove('hidden');

    const toScreenX = (wx: number) => viewW * 0.5 + (wx - camX) * zoom;
    const toScreenY = (wy: number) => viewH * 0.5 + (wy - camY) * zoom;

    // 1. Speech lines (max 2)
    const maxSpeech = Math.min(this.speechPool.length, speechCandidates.length);
    for (let i = 0; i < this.speechPool.length; i++) {
      const el = this.speechPool[i];
      if (i >= maxSpeech) {
        el.classList.add('hidden');
        continue;
      }
      const s = speechCandidates[i];
      const sx = toScreenX(s.pose.head.x);
      const sy = toScreenY(s.pose.head.y - 26 - i * 16);
      const a = clamp(s.speechTimer * 0.9, 0, 1);
      if (el.textContent !== s.speechText) el.textContent = s.speechText;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = a.toFixed(2);
      el.classList.remove('hidden');
    }

    // 2. Contextual interaction prompt
    if (this.promptEl) {
      if (!isTitleMode && sim.activePrompt) {
        const pr = sim.activePrompt;
        const sx = toScreenX(pr.worldX);
        const sy = toScreenY(pr.worldY - 12);
        const cacheKey = `${isTouchUI() ? 'T' : 'D'}:${pr.key}:${pr.label}`;
        if (this.lastPromptKey !== cacheKey) {
          this.lastPromptKey = cacheKey;
          if (isTouchUI()) {
            const badges = mapPromptKeyToIcons(pr.key);
            const iconsHtml = badges
              .map(
                (b) =>
                  `<span class="wt-badge" style="background:${b.bg};border-color:${b.border}"><img src="./icons/${b.icon}.png" alt="${pr.key}"${b.dark ? ' class="is-dark"' : ''} /></span>`
              )
              .join('');
            this.promptEl.innerHTML = `${iconsHtml}<span>${escapeHtml(pr.label)}</span>`;
          } else {
            this.promptEl.textContent = `[${pr.key}] ${pr.label}`;
          }
        }
        this.promptEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
        this.promptEl.classList.remove('hidden');
      } else {
        this.promptEl.classList.add('hidden');
      }
    }

    // 3. Demolition charge timers
    let dcUsed = 0;
    for (let i = 0; i < sim.demolitionCharges.length && dcUsed < this.dcPool.length; i++) {
      const dc = sim.demolitionCharges[i];
      if (!Number.isFinite(dc.x) || !Number.isFinite(dc.y)) continue;
      const sx = toScreenX(dc.x);
      if (sx < -40 || sx > viewW + 40) continue;
      const sy = toScreenY(dc.y - 16);
      const el = this.dcPool[dcUsed++];
      const txt = `${Math.ceil(dc.timer)}s`;
      if (el.textContent !== txt) el.textContent = txt;
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.classList.remove('hidden');
    }
    for (let i = dcUsed; i < this.dcPool.length; i++) {
      this.dcPool[i].classList.add('hidden');
    }

    // 4. Training range damage popups
    let popUsed = 0;
    if (sim.mode === 'training_range') {
      for (let i = 0; i < sim.hitPopups.length && popUsed < this.popupPool.length; i++) {
        const pop = sim.hitPopups[i];
        const sx = toScreenX(pop.x);
        const sy = toScreenY(pop.y);
        const el = this.popupPool[popUsed++];
        if (el.textContent !== pop.text) el.textContent = pop.text;
        el.style.color = pop.color;
        el.style.opacity = clamp(pop.life / Math.max(0.01, pop.maxLife), 0, 1).toFixed(2);
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
        el.classList.remove('hidden');
      }
    }
    for (let i = popUsed; i < this.popupPool.length; i++) {
      this.popupPool[i].classList.add('hidden');
    }
  }

  public dispose(): void {
    this.container?.remove();
    this.container = null;
    this.speechPool = [];
    this.dcPool = [];
    this.popupPool = [];
    this.promptEl = null;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
