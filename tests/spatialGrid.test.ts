import { describe, expect, it } from 'vitest';
import { SpatialGrid1D } from '../src/core/spatialGrid';
import type { Soldier } from '../src/core/types';

function makeSoldier(id: number, x: number, alive = true, faction: 'allies' | 'enemies' = 'allies'): Soldier {
  return { id, x, alive, faction, downed: false } as unknown as Soldier;
}

describe('SpatialGrid1D', () => {
  it('finds soldiers strictly within horizontal range and skips dead units', () => {
    const grid = new SpatialGrid1D(5000, 256);
    const soldiers = [
      makeSoldier(1, 100, true, 'allies'),
      makeSoldier(2, 240, true, 'enemies'),
      makeSoldier(3, 520, true, 'enemies'),
      makeSoldier(4, 260, false, 'enemies'),
      makeSoldier(5, 1900, true, 'enemies'),
    ];
    grid.rebuildSoldiers(soldiers);

    const hits: number[] = [];
    grid.forEachInRange(soldiers, 200, 100, (s) => {
      hits.push(s.id);
    });
    expect(hits.sort((a, b) => a - b)).toEqual([1, 2]);
    expect(grid.hasMatchInRange(soldiers, 200, 100, (s) => s.faction === 'enemies')).toBe(true);
    expect(grid.hasMatchInRange(soldiers, 1000, 100, () => true)).toBe(false);
    expect(grid.countInSpan(soldiers, 200, 600, (s) => s.faction === 'enemies')).toBe(2);

    // Clear and rebuild after moving
    soldiers[4].x = 220;
    grid.rebuildSoldiers(soldiers);
    expect(grid.countInSpan(soldiers, 200, 300, (s) => s.faction === 'enemies')).toBe(2);
  });
});
