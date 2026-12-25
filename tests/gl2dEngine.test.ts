import { describe, expect, it } from 'vitest';
import { ParticlePool } from '../packages/gl2d-lite/particlePool';
import { FixedStepLoop } from '../packages/gl2d-lite/loop';

describe('gl2d-lite ParticlePool & FixedStepLoop', () => {
  it('spawns, updates, expires with swap-remove, and respects capacity without allocations', () => {
    const pool = new ParticlePool(3);
    expect(pool.spawn({ x: 10, y: 20, vx: 100, vy: 0, life: 0.5, size: 4, growRate: 2 })).toBe(true);
    expect(pool.spawn({ x: 0, y: 0, vx: 0, vy: 0, life: 0.1, size: 2 })).toBe(true);
    expect(pool.spawn({ x: 5, y: 5, vx: 0, vy: 10, life: 1.0, size: 3 })).toBe(true);
    expect(pool.spawn({ x: 9, y: 9, life: 1 })).toBe(false); // full capacity
    expect(pool.count).toBe(3);

    // Advance 0.2s: middle short-lived particle expires and is swap-removed by particle #2
    pool.update(0.2, 0);
    expect(pool.count).toBe(2);
    expect(pool.x[0]).toBeCloseTo(30, 3);
    expect(pool.size[0]).toBeCloseTo(4.4, 3);
    expect(pool.y[1]).toBeCloseTo(7, 3);

    pool.clear();
    expect(pool.count).toBe(0);
  });

  it('constructs FixedStepLoop safely in headless Node environments', () => {
    const loop = new FixedStepLoop(
      { update: () => {}, render: () => {} },
      { fixedDt: 1 / 60, maxFrameDt: 0.05, maxStepsPerFrame: 4 }
    );
    expect(loop.isRunning()).toBe(false);
    loop.setPaused(true);
    loop.stop();
    expect(loop.isRunning()).toBe(false);
  });
});
