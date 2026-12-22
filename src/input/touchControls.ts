import type { InputController } from './playerInput';
import type { WorldSimulation } from '../simulation/worldSim';
import { getIconUrl, mapPromptKeyToIcons, preloadTouchIcons, type TouchIconName } from './touchGlyphs';

/**
 * Lightweight, BF1 / PlayStation-styled mobile touch control overlay:
 * - Unified transparent monochrome tactical icons generated from a single cohesive sheet
 * - Full-playfield aim surface below HUD controls + two-finger pinch-to-zoom
 * - Left thumbstick with subtle move glyph, sprint rim glow, and flick-up jump
 * - Dedicated hold-to-fire button with pointer capture (no stuck firing)
 * - Contextual interact & defense mine buttons matching in-world / HUD glyph pills
 * Automatically stays hidden on non-touch desktop browsers.
 */
export class TouchControls {
  private readonly root: HTMLElement;
  private readonly isTouchCapable: boolean;
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private jumpFlickArmed = true;
  private aimPointerId: number | null = null;
  private firePointerId: number | null = null;
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private activePointers = new Map<number, { x: number; y: number }>();

  private stickBase: HTMLElement | null = null;
  private stickKnob: HTMLElement | null = null;
  private fireBtn: HTMLElement | null = null;
  private crouchBtn: HTMLElement | null = null;
  private proneBtn: HTMLElement | null = null;
  private interactBtn: HTMLButtonElement | null = null;
  private mineBtn: HTMLButtonElement | null = null;
  private lastInteractKey = '';
  private lastMineText = '';

  constructor(
    container: HTMLElement,
    private canvas: HTMLCanvasElement,
    private readonly input: InputController
  ) {
    this.isTouchCapable =
      typeof window !== 'undefined' &&
      (('ontouchstart' in window && navigator.maxTouchPoints > 0) ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));

    const icon = (name: TouchIconName, cls = 'touch-btn-icon') =>
      `<img class="${cls}" src="${getIconUrl(name)}" alt="" draggable="false" />`;

    const el = document.createElement('div');
    el.id = 'touch-controls';
    el.className = 'touch-controls hidden';
    el.innerHTML = `
      <div class="touch-aim-surface" id="touch-aim-surface"></div>
      <div class="touch-stick-zone" id="touch-stick-zone" aria-label="移动摇杆">
        <div class="touch-stick-base" id="touch-stick-base">
          <div class="touch-stick-knob" id="touch-stick-knob">${icon('move', 'touch-stick-glyph')}</div>
        </div>
      </div>
      <div class="touch-actions">
        <button type="button" class="touch-btn touch-btn-interact hidden" id="touch-btn-e" aria-label="交互"></button>
        <button type="button" class="touch-btn touch-btn-mine hidden" id="touch-btn-b" aria-label="布雷"></button>
        <div class="touch-row-secondary">
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-r" aria-label="换弹" title="换弹">${icon('reload')}</button>
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-f" aria-label="包扎" title="包扎">${icon('bandage')}</button>
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-g" aria-label="手雷" title="手雷">${icon('frag')}</button>
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-q" aria-label="烟雾" title="烟雾">${icon('smoke')}</button>
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-x" aria-label="推击" title="推击">${icon('melee')}</button>
        </div>
        <div class="touch-row-primary">
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-z" aria-label="伏卧" title="伏卧">${icon('prone', 'touch-btn-icon is-wide')}</button>
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-c" aria-label="蹲伏" title="蹲伏">${icon('crouch')}</button>
          <button type="button" class="touch-btn touch-btn-icon-only" id="touch-btn-jump" aria-label="跳跃" title="跳跃">${icon('jump')}</button>
          <button type="button" class="touch-btn touch-btn-fire" id="touch-btn-fire" aria-label="开火" title="开火">${icon('fire', 'touch-fire-icon')}</button>
        </div>
      </div>
    `;
    container.appendChild(el);
    this.root = el;
    this.stickBase = el.querySelector('#touch-stick-base');
    this.stickKnob = el.querySelector('#touch-stick-knob');
    this.fireBtn = el.querySelector('#touch-btn-fire');
    this.crouchBtn = el.querySelector('#touch-btn-c');
    this.proneBtn = el.querySelector('#touch-btn-z');
    this.interactBtn = el.querySelector('#touch-btn-e');
    this.mineBtn = el.querySelector('#touch-btn-b');

    if (this.isTouchCapable) {
      document.body.classList.add('is-touch');
      preloadTouchIcons();
      this.bind();
    }
  }

  public isTouch(): boolean {
    return this.isTouchCapable;
  }

  public rebindCanvas(nextCanvas: HTMLCanvasElement): void {
    this.canvas = nextCanvas;
  }

  private resetAllInputs(): void {
    this.stickPointerId = null;
    this.aimPointerId = null;
    this.firePointerId = null;
    this.pinchStartDist = 0;
    this.activePointers.clear();
    this.jumpFlickArmed = true;
    this.input.setVirtualMove(0, false);
    this.input.setTouchFire(false);
    if (this.stickKnob) this.stickKnob.style.transform = 'translate(0px, 0px)';
    this.stickBase?.classList.remove('sprinting');
    this.fireBtn?.classList.remove('active');
  }

  private bind(): void {
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());

    const stickZone = this.root.querySelector('#touch-stick-zone') as HTMLElement | null;
    const aimSurface = this.root.querySelector('#touch-aim-surface') as HTMLElement | null;
    const fireBtn = this.fireBtn;

    if (stickZone) {
      stickZone.addEventListener('pointerdown', (e) => {
        if (this.stickPointerId !== null) return;
        e.preventDefault();
        this.stickPointerId = e.pointerId;
        const rect = stickZone.getBoundingClientRect();
        this.stickOriginX = rect.left + rect.width * 0.5;
        this.stickOriginY = rect.top + rect.height * 0.5;
        this.jumpFlickArmed = true;
        try {
          stickZone.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic pointer events
        }
        this.updateStick(e.clientX, e.clientY);
      });
      stickZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== this.stickPointerId) return;
        e.preventDefault();
        this.updateStick(e.clientX, e.clientY);
      });
      const endStick = (e: PointerEvent) => {
        if (e.pointerId !== this.stickPointerId) return;
        this.stickPointerId = null;
        this.input.setVirtualMove(0, false);
        if (this.stickKnob) this.stickKnob.style.transform = 'translate(0px, 0px)';
        this.stickBase?.classList.remove('sprinting');
      };
      stickZone.addEventListener('pointerup', endStick);
      stickZone.addEventListener('pointercancel', endStick);
    }

    if (aimSurface) {
      aimSurface.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activePointers.size === 2) {
          const pts = Array.from(this.activePointers.values());
          this.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          this.pinchStartZoom = this.input.targetZoom;
          this.aimPointerId = null;
          return;
        }
        this.aimPointerId = e.pointerId;
        try {
          aimSurface.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic pointer events
        }
        this.updateAim(e.clientX, e.clientY);
      });
      aimSurface.addEventListener('pointermove', (e) => {
        if (!this.activePointers.has(e.pointerId)) return;
        e.preventDefault();
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.activePointers.size >= 2 && this.pinchStartDist > 16) {
          const pts = Array.from(this.activePointers.values());
          const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
          this.input.setPinchZoom(this.pinchStartZoom * (d / this.pinchStartDist));
          return;
        }
        if (e.pointerId === this.aimPointerId) {
          this.updateAim(e.clientX, e.clientY);
        }
      });
      const endAim = (e: PointerEvent) => {
        this.activePointers.delete(e.pointerId);
        if (e.pointerId === this.aimPointerId) this.aimPointerId = null;
        if (this.activePointers.size < 2) this.pinchStartDist = 0;
      };
      aimSurface.addEventListener('pointerup', endAim);
      aimSurface.addEventListener('pointercancel', endAim);
    }

    if (fireBtn) {
      fireBtn.addEventListener('pointerdown', (e) => {
        if (this.firePointerId !== null) return;
        e.preventDefault();
        this.firePointerId = e.pointerId;
        try {
          fireBtn.setPointerCapture(e.pointerId);
        } catch {
          // ignore synthetic pointer events
        }
        this.input.setTouchFire(true);
        fireBtn.classList.add('active');
      });
      const stopFire = (e: PointerEvent) => {
        if (this.firePointerId !== null && e.pointerId !== this.firePointerId) return;
        this.firePointerId = null;
        this.input.setTouchFire(false);
        fireBtn.classList.remove('active');
      };
      fireBtn.addEventListener('pointerup', stopFire);
      fireBtn.addEventListener('pointercancel', stopFire);
    }

    window.addEventListener('blur', () => this.resetAllInputs());

    const bindTap = (
      sel: string,
      kind: 'jump' | 'crouch' | 'prone' | 'reload' | 'interact' | 'bandage' | 'frag' | 'smoke' | 'melee' | 'mine'
    ) => {
      const btn = this.root.querySelector(sel);
      btn?.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.input.triggerVirtualAction(kind);
      });
    };
    bindTap('#touch-btn-jump', 'jump');
    bindTap('#touch-btn-c', 'crouch');
    bindTap('#touch-btn-z', 'prone');
    bindTap('#touch-btn-r', 'reload');
    bindTap('#touch-btn-f', 'bandage');
    bindTap('#touch-btn-g', 'frag');
    bindTap('#touch-btn-q', 'smoke');
    bindTap('#touch-btn-x', 'melee');
    bindTap('#touch-btn-e', 'interact');
    bindTap('#touch-btn-b', 'mine');
  }

  private updateStick(clientX: number, clientY: number): void {
    const maxR = 42;
    const dx = clientX - this.stickOriginX;
    const dy = clientY - this.stickOriginY;
    const dist = Math.hypot(dx, dy);
    const scale = dist > maxR ? maxR / dist : 1;
    const cx = dx * scale;
    const cy = dy * scale;
    if (this.stickKnob) {
      this.stickKnob.style.transform = `translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
    }
    const nx = cx / maxR;
    const sprinting = Math.abs(nx) > 0.78;
    this.stickBase?.classList.toggle('sprinting', sprinting);
    this.input.setVirtualMove(nx, sprinting);
    if (cy / maxR < -0.72 && this.jumpFlickArmed) {
      this.jumpFlickArmed = false;
      this.input.triggerVirtualAction('jump');
    } else if (cy / maxR > -0.35) {
      this.jumpFlickArmed = true;
    }
  }

  private updateAim(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.input.setTouchAimScreen(clientX - rect.left, clientY - rect.top);
  }

  public update(sim: WorldSimulation, visible: boolean): void {
    if (!this.isTouchCapable) return;
    const wasHidden = this.root.classList.contains('hidden');
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      if (!wasHidden) this.resetAllInputs();
      return;
    }
    const player = sim.getPlayer();
    if (this.crouchBtn) this.crouchBtn.classList.toggle('active', Boolean(player && player.stance === 'crouch'));
    if (this.proneBtn) this.proneBtn.classList.toggle('active', Boolean(player && player.stance === 'prone'));
    if (this.interactBtn) {
      const hasPrompt = Boolean(sim.activePrompt);
      this.interactBtn.classList.toggle('hidden', !hasPrompt);
      if (hasPrompt && sim.activePrompt) {
        const clean = sim.activePrompt.label.split(/[·/（(]/)[0].trim();
        const shortLabel = clean.length > 6 ? `${clean.slice(0, 6)}…` : clean;
        const primaryIcon = mapPromptKeyToIcons(sim.activePrompt.key)[0]?.icon ?? 'interact';
        const nextKey = `${primaryIcon}:${shortLabel}`;
        if (nextKey !== this.lastInteractKey) {
          this.lastInteractKey = nextKey;
          this.interactBtn.innerHTML = `<img class="touch-btn-icon is-dark" src="${getIconUrl(primaryIcon)}" alt="" draggable="false" /><span>${shortLabel}</span>`;
        }
      }
    }
    if (this.mineBtn) {
      const showMine = Boolean(sim.defenseState && sim.defenseState.minesLeft > 0);
      this.mineBtn.classList.toggle('hidden', !showMine);
      if (showMine && sim.defenseState) {
        const nextTxt = String(sim.defenseState.minesLeft);
        if (nextTxt !== this.lastMineText) {
          this.lastMineText = nextTxt;
          this.mineBtn.innerHTML = `<img class="touch-btn-icon" src="${getIconUrl('mine')}" alt="" draggable="false" /><span>${nextTxt}</span>`;
        }
      }
    }
  }
}
