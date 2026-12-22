import type { PlayerInputState } from '../core/types';

export class InputController {
  private keysDown = new Set<string>();
  private jumpQueued = false;
  private crouchQueued = false;
  private proneQueued = false;
  private firePressedQueued = false;
  private fireHeld = false;
  private altFireHeld = false;
  private reloadQueued = false;
  private interactQueued = false;
  private bandageQueued = false;
  private fragHeld = false;
  private smokeHeld = false;
  private grenadeChargeTime = 0;
  private fragReleasePower: number | null = null;
  private smokeReleasePower: number | null = null;
  private meleeQueued = false;
  private callHelpQueued = false;
  private slotQueued: number | null = null;
  private plantMineQueued = false;
  private virtualMoveX = 0;
  private virtualSprint = false;
  private touchFireHeld = false;

  public mouseScreenX = 640;
  public mouseScreenY = 320;
  public targetZoom = 1;
  public zoomHintTimer = 0;
  private ctrlUsedForZoom = false;
  public onFirstGesture?: () => void;

  public resetZoom(): void {
    this.targetZoom = 1;
    this.zoomHintTimer = 0;
  }

  public setVirtualMove(dirX: number, sprint: boolean): void {
    this.virtualMoveX = dirX;
    this.virtualSprint = sprint;
  }

  public setTouchAimScreen(screenX: number, screenY: number): void {
    this.mouseScreenX = screenX;
    this.mouseScreenY = screenY;
  }

  public setTouchFire(held: boolean): void {
    if (held && !this.touchFireHeld) {
      if (this.onFirstGesture) this.onFirstGesture();
      this.firePressedQueued = true;
    }
    this.touchFireHeld = held;
  }

  public setPinchZoom(nextZoom: number): void {
    this.targetZoom = Math.min(2.2, Math.max(0.72, Math.round(nextZoom * 100) / 100));
    this.zoomHintTimer = 1.4;
  }

  public triggerVirtualAction(
    kind: 'jump' | 'crouch' | 'prone' | 'reload' | 'interact' | 'bandage' | 'frag' | 'smoke' | 'melee' | 'call' | 'mine'
  ): void {
    if (this.onFirstGesture) this.onFirstGesture();
    if (kind === 'jump') this.jumpQueued = true;
    else if (kind === 'crouch') this.crouchQueued = true;
    else if (kind === 'prone') this.proneQueued = true;
    else if (kind === 'reload') this.reloadQueued = true;
    else if (kind === 'interact') this.interactQueued = true;
    else if (kind === 'bandage') this.bandageQueued = true;
    else if (kind === 'frag') this.fragReleasePower = 0.68;
    else if (kind === 'smoke') this.smokeReleasePower = 0.6;
    else if (kind === 'melee') this.meleeQueued = true;
    else if (kind === 'call') this.callHelpQueued = true;
    else if (kind === 'mine') this.plantMineQueued = true;
  }

  private bindCanvasListeners(target: HTMLCanvasElement): void {
    target.addEventListener('mousemove', this.handleMouseMove);
    target.addEventListener('mousedown', this.handleMouseDown);
    target.addEventListener('contextmenu', this.handleContextMenu);
  }

  public rebindCanvas(nextCanvas: HTMLCanvasElement): void {
    this.canvas.removeEventListener('mousemove', this.handleMouseMove);
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    this.canvas = nextCanvas;
    this.bindCanvasListeners(nextCanvas);
  }

  private handleMouseMove = (e: MouseEvent): void => {
    const rect = this.canvas.getBoundingClientRect();
    this.mouseScreenX = e.clientX - rect.left;
    this.mouseScreenY = e.clientY - rect.top;
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.onFirstGesture) this.onFirstGesture();
    if (e.button === 0) {
      this.firePressedQueued = true;
      this.fireHeld = true;
    } else if (e.button === 2) {
      this.altFireHeld = true;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  constructor(private canvas: HTMLCanvasElement) {
    this.bind();
    this.bindCanvasListeners(canvas);
  }

  private bind(): void {
    window.addEventListener('keydown', (e) => {
      if (this.onFirstGesture) this.onFirstGesture();
      const code = e.code;
      if (!this.keysDown.has(code)) {
        if (code === 'Space' || code === 'KeyW' || code === 'ArrowUp') this.jumpQueued = true;
        if (code === 'KeyC') this.crouchQueued = true;
        if (code === 'ControlLeft') this.ctrlUsedForZoom = false;
        if (code === 'KeyZ') this.proneQueued = true;
        if (code === 'Digit0' || code === 'Numpad0') {
          this.targetZoom = 1;
          this.zoomHintTimer = 1.4;
        }
        if (code === 'KeyR') this.reloadQueued = true;
        if (code === 'KeyE') this.interactQueued = true;
        if (code === 'KeyF') this.bandageQueued = true;
        if (code === 'KeyG' && !this.smokeHeld) {
          this.fragHeld = true;
          this.grenadeChargeTime = 0;
        }
        if (code === 'KeyQ' && !this.fragHeld) {
          this.smokeHeld = true;
          this.grenadeChargeTime = 0;
        }
        if (code === 'KeyX') this.meleeQueued = true;
        if (code === 'KeyV') this.callHelpQueued = true;
        if (code === 'KeyB') this.plantMineQueued = true;
        if (code === 'Digit1') this.slotQueued = 1;
        if (code === 'Digit2') this.slotQueued = 2;
        if (code === 'Digit3') this.slotQueued = 3;
        if (code === 'Digit4') this.slotQueued = 4;
        if (code === 'Digit5') this.slotQueued = 5;
        if (code === 'Digit6') this.slotQueued = 6;
        if (code === 'Digit7') this.slotQueued = 7;
        if (code === 'Digit8') this.slotQueued = 8;
      }
      this.keysDown.add(code);
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyG' && this.fragHeld) {
        this.fragHeld = false;
        this.fragReleasePower = Math.min(1, Math.max(0.18, this.grenadeChargeTime / 0.65));
        this.grenadeChargeTime = 0;
      }
      if (e.code === 'KeyQ' && this.smokeHeld) {
        this.smokeHeld = false;
        this.smokeReleasePower = Math.min(1, Math.max(0.18, this.grenadeChargeTime / 0.65));
        this.grenadeChargeTime = 0;
      }
      if (e.code === 'ControlLeft' && !this.ctrlUsedForZoom) {
        this.crouchQueued = true;
      }
      if (e.code === 'ControlLeft') {
        this.ctrlUsedForZoom = false;
      }
      this.keysDown.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
      this.fireHeld = false;
      this.altFireHeld = false;
      this.fragHeld = false;
      this.smokeHeld = false;
      this.grenadeChargeTime = 0;
      this.ctrlUsedForZoom = false;
    });

    window.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        this.ctrlUsedForZoom = true;
        const step = e.deltaY < 0 ? 0.14 : -0.14;
        this.targetZoom = Math.min(2.2, Math.max(0.72, Math.round((this.targetZoom + step) * 100) / 100));
        this.zoomHintTimer = 1.8;
      },
      { passive: false }
    );

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.fireHeld = false;
      } else if (e.button === 2) {
        this.altFireHeld = false;
      }
    });
  }

  public sample(cameraX: number, cameraY: number, viewW: number, viewH: number, dt = 0.016, zoom = 1): PlayerInputState {
    const safeZoom = Math.max(0.5, zoom);
    const worldX = cameraX + (this.mouseScreenX - viewW * 0.5) / safeZoom;
    const worldY = cameraY + (this.mouseScreenY - viewH * 0.5) / safeZoom;
    if (this.zoomHintTimer > 0) {
      this.zoomHintTimer = Math.max(0, this.zoomHintTimer - dt);
    }

    if (this.fragHeld || this.smokeHeld) {
      this.grenadeChargeTime += dt;
    }
    const chargePower = this.fragHeld || this.smokeHeld ? Math.min(1, Math.max(0.18, this.grenadeChargeTime / 0.65)) : 0;

    const state: PlayerInputState = {
      left: this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft') || this.virtualMoveX < -0.22,
      right: this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight') || this.virtualMoveX > 0.22,
      up: this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp'),
      down: this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown'),
      sprint: this.keysDown.has('ShiftLeft') || this.keysDown.has('ShiftRight') || this.virtualSprint,
      jumpPressed: this.jumpQueued,
      crouchToggle: this.crouchQueued,
      proneToggle: this.proneQueued,
      fireHeld: this.fireHeld || this.touchFireHeld,
      firePressed: this.firePressedQueued,
      altFireHeld: this.altFireHeld,
      reloadPressed: this.reloadQueued,
      interactPressed: this.interactQueued,
      bandagePressed: this.bandageQueued,
      fragPressed: this.fragReleasePower !== null,
      smokePressed: this.smokeReleasePower !== null,
      fragCharging: this.fragHeld,
      smokeCharging: this.smokeHeld,
      grenadeChargePower: chargePower,
      fragReleasePower: this.fragReleasePower,
      smokeReleasePower: this.smokeReleasePower,
      meleePressed: this.meleeQueued,
      callHelpPressed: this.callHelpQueued,
      slotPressed: this.slotQueued,
      plantMinePressed: this.plantMineQueued,
      mouseWorldX: worldX,
      mouseWorldY: worldY,
      mouseScreenX: this.mouseScreenX,
      mouseScreenY: this.mouseScreenY,
    };

    // Clear one-shot triggers
    this.jumpQueued = false;
    this.crouchQueued = false;
    this.proneQueued = false;
    this.firePressedQueued = false;
    this.reloadQueued = false;
    this.interactQueued = false;
    this.bandageQueued = false;
    this.fragReleasePower = null;
    this.smokeReleasePower = null;
    this.meleeQueued = false;
    this.callHelpQueued = false;
    this.slotQueued = null;
    this.plantMineQueued = false;

    return state;
  }
}
