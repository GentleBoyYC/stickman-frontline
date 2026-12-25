export interface FixedStepCallbacks {
  update: (fixedDt: number) => void;
  render: (alpha: number, frameGapMs: number) => void;
}

export interface FixedStepOptions {
  /** Target simulation step in seconds (default 1/60s). */
  fixedDt?: number;
  /** Maximum frame delta accepted before clamping (prevents spiral-of-death after tab switch). */
  maxFrameDt?: number;
  /** Maximum simulation catch-up steps per animation frame (default 4). */
  maxStepsPerFrame?: number;
}

/**
 * Decoupled fixed-timestep game loop for smooth, deterministic physics & simulation
 * across 60Hz, 120Hz, 144Hz, and throttled mobile displays.
 */
export class FixedStepLoop {
  private readonly fixedDt: number;
  private readonly maxFrameDt: number;
  private readonly maxStepsPerFrame: number;
  private readonly callbacks: FixedStepCallbacks;

  private rafId: number | null = null;
  private running = false;
  private paused = false;
  private lastNow = 0;
  private accumulator = 0;

  constructor(callbacks: FixedStepCallbacks, opts: FixedStepOptions = {}) {
    this.callbacks = callbacks;
    this.fixedDt = Math.max(1 / 240, opts.fixedDt ?? 1 / 60);
    this.maxFrameDt = Math.max(this.fixedDt, opts.maxFrameDt ?? 0.05);
    this.maxStepsPerFrame = Math.max(1, Math.floor(opts.maxStepsPerFrame ?? 4));
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.lastNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.accumulator = 0;
    this.schedule();
  }

  public stop(): void {
    this.running = false;
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  public setPaused(next: boolean): void {
    this.paused = next;
    if (!next) {
      this.lastNow = typeof performance !== 'undefined' ? performance.now() : Date.now();
      this.accumulator = 0;
    }
  }

  public isRunning(): boolean {
    return this.running;
  }

  private schedule(): void {
    if (!this.running || typeof requestAnimationFrame === 'undefined') return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    const rawGapMs = Number.isFinite(now) ? now - this.lastNow : this.fixedDt * 1000;
    this.lastNow = Number.isFinite(now) ? now : this.lastNow + this.fixedDt * 1000;
    const clampedDt = Math.max(0, Math.min(this.maxFrameDt, rawGapMs * 0.001));

    if (!this.paused) {
      this.accumulator += clampedDt;
      let steps = 0;
      while (this.accumulator >= this.fixedDt && steps < this.maxStepsPerFrame) {
        this.callbacks.update(this.fixedDt);
        this.accumulator -= this.fixedDt;
        steps++;
      }
      if (steps >= this.maxStepsPerFrame) {
        this.accumulator = 0;
      }
    }

    const alpha = this.accumulator / this.fixedDt;
    this.callbacks.render(alpha, Math.max(0, rawGapMs));
    this.schedule();
  };
}
