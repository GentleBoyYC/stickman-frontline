import type { Soldier } from './types';

/**
 * Zero-allocation 1D spatial hash grid along the side-scrolling X axis.
 * Rebuilds in O(N) once per simulation step so proximity queries (AI threat checks,
 * medic/buddy search, officer flare clustering, explosion splash) run in O(local cells)
 * instead of scanning all soldiers across the 42km battlefield.
 */
export class SpatialGrid1D {
  public readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly bucketCount: number;
  private buckets: number[][];
  private activeBuckets: number[] = [];

  constructor(worldWidth = 44000, cellSize = 256) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.bucketCount = Math.max(1, Math.ceil(worldWidth / cellSize) + 2);
    this.buckets = new Array(this.bucketCount);
    for (let i = 0; i < this.bucketCount; i++) {
      this.buckets[i] = [];
    }
  }

  private toBucket(x: number): number {
    const idx = Math.floor(x * this.invCellSize);
    if (idx < 0) return 0;
    if (idx >= this.bucketCount) return this.bucketCount - 1;
    return idx;
  }

  public clear(): void {
    for (let i = 0; i < this.activeBuckets.length; i++) {
      this.buckets[this.activeBuckets[i]].length = 0;
    }
    this.activeBuckets.length = 0;
  }

  /**
   * Rebuilds the spatial grid with all living soldiers (stores array indices for zero GC).
   */
  public rebuildSoldiers(soldiers: Soldier[]): void {
    this.clear();
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      if (!s.alive || !Number.isFinite(s.x)) continue;
      const bIdx = this.toBucket(s.x);
      const bucket = this.buckets[bIdx];
      if (bucket.length === 0) this.activeBuckets.push(bIdx);
      bucket.push(i);
    }
  }

  /**
   * Invokes callback for every living soldier index whose X lies within [x - radius, x + radius].
   * Returning `false` stops iteration early.
   */
  public forEachInRange(
    soldiers: Soldier[],
    x: number,
    radius: number,
    cb: (s: Soldier, index: number) => boolean | void
  ): void {
    if (!Number.isFinite(x) || !Number.isFinite(radius) || radius < 0) return;
    const minB = this.toBucket(x - radius);
    const maxB = this.toBucket(x + radius);
    for (let b = minB; b <= maxB; b++) {
      const bucket = this.buckets[b];
      for (let j = 0; j < bucket.length; j++) {
        const idx = bucket[j];
        const s = soldiers[idx];
        if (!s || !s.alive) continue;
        if (Math.abs(s.x - x) <= radius) {
          if (cb(s, idx) === false) return;
        }
      }
    }
  }

  /**
   * Fast existence check matching `predicate` within horizontal `radius` of `x`.
   */
  public hasMatchInRange(
    soldiers: Soldier[],
    x: number,
    radius: number,
    predicate: (s: Soldier) => boolean
  ): boolean {
    let found = false;
    this.forEachInRange(soldiers, x, radius, (s) => {
      if (predicate(s)) {
        found = true;
        return false;
      }
      return true;
    });
    return found;
  }

  /**
   * Fast count check matching `predicate` within `[minX, maxX]`.
   */
  public countInSpan(
    soldiers: Soldier[],
    minX: number,
    maxX: number,
    predicate: (s: Soldier) => boolean
  ): number {
    const minB = this.toBucket(minX);
    const maxB = this.toBucket(maxX);
    let count = 0;
    for (let b = minB; b <= maxB; b++) {
      const bucket = this.buckets[b];
      for (let j = 0; j < bucket.length; j++) {
        const s = soldiers[bucket[j]];
        if (!s || !s.alive || s.x < minX || s.x > maxX) continue;
        if (predicate(s)) count++;
      }
    }
    return count;
  }
}
