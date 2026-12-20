import { describe, expect, it } from 'vitest';
import { solveTwoBoneIK } from '../src/core/math';
import { createSoldier, stepSoldierSimulation } from '../src/entities/soldier';
import { BattlefieldTerrain } from '../src/world/terrain';

describe('Stickman 2-Bone IK & Crater/Trench Climbing', () => {
  it('maintains bone lengths within tolerance in 2-bone IK solver', () => {
    const root = { x: 100, y: 100 };
    const target = { x: 118, y: 112 };
    const l1 = 13.5;
    const l2 = 13.5;
    const res = solveTwoBoneIK(root, target, l1, l2, -1);

    const d1 = Math.hypot(res.joint.x - root.x, res.joint.y - root.y);
    const d2 = Math.hypot(res.end.x - res.joint.x, res.end.y - res.joint.y);
    expect(d1).toBeCloseTo(l1, 1);
    expect(d2).toBeCloseTo(l2, 1);
  });

  it('walks smoothly out of a deep trench without triggering the climb state', () => {
    const terrain = new BattlefieldTerrain(42);
    // Carve a steep 50px-deep trench at x=2000
    terrain.carveTrenchStructure(2000, 1, 90, 50, false);
    const floorY = terrain.getTerrainY(2000);
    const rimY = terrain.getTerrainY(2065);
    expect(floorY - rimY).toBeGreaterThan(35);

    const soldier = createSoldier({
      faction: 'allies',
      role: 'assault',
      x: 2028,
      y: floorY,
      isPlayer: true,
    });

    let sawClimbState = false;
    for (let i = 0; i < 65; i++) {
      stepSoldierSimulation(
        soldier,
        { moveX: 1, sprint: false, jumpPressed: false, dropDown: false },
        terrain,
        0.016
      );
      if (soldier.climb.active) {
        sawClimbState = true;
      }
    }

    expect(sawClimbState).toBe(false);
    expect(soldier.x).toBeGreaterThan(2055);
    expect(soldier.y).toBeLessThan(floorY - 25);
    expect(soldier.climb.active).toBe(false);
  });
});
