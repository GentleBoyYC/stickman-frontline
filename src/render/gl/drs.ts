/**
 * Lightweight Dynamic Resolution Scaling (DRS) controller tailored for both
 * high-DPR laptops/desktops and mobile GPUs. Uses hysteresis so resolution
 * steps down smoothly under load without oscillating back and forth.
 */
export class DynamicResolutionController {
  private emaFrameMs = 16.67;
  private scale = 1.0;
  private cooldown = 0;
  private stableGoodTimer = 0;
  private slowTimer = 0;

  public reset(): void {
    this.emaFrameMs = 16.67;
    this.scale = 1.0;
    this.cooldown = 1.2;
    this.stableGoodTimer = 0;
    this.slowTimer = 0;
  }

  public getScale(): number {
    return this.scale;
  }

  /**
   * Samples one rendered frame duration (wall-clock gap in ms) and returns true
   * when the effective resolution scale changed and the canvas should resize.
   */
  public sample(frameGapMs: number, maxScale = 1.0, minScale = 0.72): boolean {
    if (!Number.isFinite(frameGapMs) || frameGapMs <= 1 || frameGapMs > 250) {
      return false;
    }
    this.emaFrameMs += (frameGapMs - this.emaFrameMs) * 0.08;
    const dt = Math.min(0.05, frameGapMs * 0.001);

    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return false;
    }

    // Drop quickly if sustained below ~47 FPS (21.2ms)
    if (this.emaFrameMs > 21.2) {
      this.slowTimer += dt;
      this.stableGoodTimer = 0;
      if (this.slowTimer >= 1.1 && this.scale > minScale + 0.01) {
        this.scale = Math.max(minScale, Math.round((this.scale - 0.12) * 100) / 100);
        this.slowTimer = 0;
        this.cooldown = 1.5;
        return true;
      }
      return false;
    }

    this.slowTimer = 0;
    // Recover conservatively only when comfortably above ~58 FPS (17.2ms)
    if (this.emaFrameMs < 17.2 && this.scale < maxScale - 0.01) {
      this.stableGoodTimer += dt;
      if (this.stableGoodTimer >= 4.0) {
        this.scale = Math.min(maxScale, Math.round((this.scale + 0.1) * 100) / 100);
        this.stableGoodTimer = 0;
        this.cooldown = 2.0;
        return true;
      }
    } else {
      this.stableGoodTimer = Math.max(0, this.stableGoodTimer - dt * 0.5);
    }

    return false;
  }
}
