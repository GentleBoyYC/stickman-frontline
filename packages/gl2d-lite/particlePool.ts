export interface ParticleSpawnOptions {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  size?: number;
  life: number;
  r?: number;
  g?: number;
  b?: number;
  a?: number;
  gravityScale?: number;
  drag?: number;
  growRate?: number;
  kind?: number;
}

/**
 * Zero-GC flat Struct-of-Arrays (SoA) particle pool backed by TypedArrays.
 * Uses swap-remove on expiration so spawning/updating thousands of particles
 * per frame triggers ZERO JavaScript object allocations.
 */
export class ParticlePool {
  public readonly capacity: number;
  public count = 0;

  public readonly x: Float32Array;
  public readonly y: Float32Array;
  public readonly vx: Float32Array;
  public readonly vy: Float32Array;
  public readonly size: Float32Array;
  public readonly life: Float32Array;
  public readonly maxLife: Float32Array;
  public readonly r: Float32Array;
  public readonly g: Float32Array;
  public readonly b: Float32Array;
  public readonly a: Float32Array;
  public readonly gravityScale: Float32Array;
  public readonly drag: Float32Array;
  public readonly growRate: Float32Array;
  public readonly kind: Uint8Array;

  constructor(capacity = 2048) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.x = new Float32Array(this.capacity);
    this.y = new Float32Array(this.capacity);
    this.vx = new Float32Array(this.capacity);
    this.vy = new Float32Array(this.capacity);
    this.size = new Float32Array(this.capacity);
    this.life = new Float32Array(this.capacity);
    this.maxLife = new Float32Array(this.capacity);
    this.r = new Float32Array(this.capacity);
    this.g = new Float32Array(this.capacity);
    this.b = new Float32Array(this.capacity);
    this.a = new Float32Array(this.capacity);
    this.gravityScale = new Float32Array(this.capacity);
    this.drag = new Float32Array(this.capacity);
    this.growRate = new Float32Array(this.capacity);
    this.kind = new Uint8Array(this.capacity);
  }

  public clear(): void {
    this.count = 0;
  }

  public spawn(opts: ParticleSpawnOptions): boolean {
    if (this.count >= this.capacity) return false;
    const i = this.count++;
    const life = Math.max(0.01, opts.life);
    this.x[i] = opts.x;
    this.y[i] = opts.y;
    this.vx[i] = opts.vx ?? 0;
    this.vy[i] = opts.vy ?? 0;
    this.size[i] = opts.size ?? 3;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.r[i] = opts.r ?? 1;
    this.g[i] = opts.g ?? 1;
    this.b[i] = opts.b ?? 1;
    this.a[i] = opts.a ?? 1;
    this.gravityScale[i] = opts.gravityScale ?? 0;
    this.drag[i] = opts.drag ?? 0;
    this.growRate[i] = opts.growRate ?? 0;
    this.kind[i] = opts.kind ?? 0;
    return true;
  }

  public update(dt: number, gravity = 980): void {
    let i = 0;
    while (i < this.count) {
      const nextLife = this.life[i] - dt;
      if (nextLife <= 0) {
        const last = --this.count;
        if (i !== last) {
          this.x[i] = this.x[last];
          this.y[i] = this.y[last];
          this.vx[i] = this.vx[last];
          this.vy[i] = this.vy[last];
          this.size[i] = this.size[last];
          this.life[i] = this.life[last];
          this.maxLife[i] = this.maxLife[last];
          this.r[i] = this.r[last];
          this.g[i] = this.g[last];
          this.b[i] = this.b[last];
          this.a[i] = this.a[last];
          this.gravityScale[i] = this.gravityScale[last];
          this.drag[i] = this.drag[last];
          this.growRate[i] = this.growRate[last];
          this.kind[i] = this.kind[last];
        }
        continue;
      }
      this.life[i] = nextLife;
      const damp = this.drag[i] > 0 ? Math.max(0, 1 - this.drag[i] * dt) : 1;
      const vx = this.vx[i] * damp;
      const vy = (this.vy[i] + gravity * this.gravityScale[i] * dt) * damp;
      this.vx[i] = vx;
      this.vy[i] = vy;
      this.x[i] += vx * dt;
      this.y[i] += vy * dt;
      if (this.growRate[i] !== 0) {
        this.size[i] = Math.max(0.2, this.size[i] + this.growRate[i] * dt);
      }
      i++;
    }
  }
}
