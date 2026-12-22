import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import type { PlayerInputState } from '../src/core/types';
import { computeSoldierAI } from '../src/simulation/ai';
import { WorldSimulation } from '../src/simulation/worldSim';

function makeInput(x: number, y: number): PlayerInputState {
  return {
    left: false, right: false, up: false, down: false, sprint: false,
    jumpPressed: false, crouchToggle: false, proneToggle: false,
    fireHeld: false, firePressed: false, altFireHeld: false,
    reloadPressed: false, interactPressed: false, bandagePressed: false,
    fragPressed: false, smokePressed: false, fragCharging: false, smokeCharging: false,
    grenadeChargePower: 0, fragReleasePower: null, smokeReleasePower: null,
    meleePressed: false, callHelpPressed: false, slotPressed: null,
    plantMinePressed: false,
    mouseScreenX: 640, mouseScreenY: 360,
    mouseWorldX: x + 120, mouseWorldY: y - 24,
  };
}

describe('AI smoking hysteresis & staggered AI tick', () => {
  it('enforces idleCooldown when smoking is interrupted so AI never flickers lighting/extinguishing cigarettes', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const ally = sim.soldiers.find((s) => s.alive && !s.isPlayer && s.faction === 'allies')!;
    const enemy = sim.soldiers.find((s) => s.alive && s.faction === 'enemies')!;

    // Place ally in calm smoking state with enemy just inside cancel distance (< 900px)
    ally.x = 2000;
    ally.y = sim.terrain.getTerrainY(ally.x);
    ally.idleGesture = 'smoke_ember';
    ally.idleGestureTimer = 0.5;
    ally.idleGestureDuration = 5.4;
    ally.idleCooldown = 0;
    ally.lastCombatTimer = 0;
    ally.suppression = 0;

    enemy.x = 2600; // 600px away < 900px -> breaks calm
    enemy.y = sim.terrain.getTerrainY(enemy.x);

    computeSoldierAI(
      ally,
      [ally, enemy],
      [],
      [],
      [],
      [],
      [],
      sim.terrain,
      30000,
      null,
      1 / 60,
      'lull'
    );

    expect(ally.idleGesture).toBe('none');
    expect(ally.idleCooldown).toBeGreaterThanOrEqual(6);

    // Even if enemy steps back out to 1500px next tick, cooldown prevents instant re-lighting
    enemy.x = 3500;
    for (let i = 0; i < 60; i++) {
      computeSoldierAI(
        ally,
        [ally, enemy],
        [],
        [],
        [],
        [],
        [],
        sim.terrain,
        30000,
        null,
        1 / 60,
        'lull'
      );
    }
    expect(ally.idleGesture).toBe('none');
  });

  it('defaults renderScale to native and runs multi-frame staggered AI cleanly', () => {
    expect(DEFAULT_SETTINGS.renderScale).toBe('native');
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const player = sim.getPlayer()!;
    for (let i = 0; i < 30; i++) {
      sim.step(makeInput(player.x, player.y), 1 / 60, 1280, 720);
    }
    expect(sim.soldiers.some((s) => s.alive && !s.isPlayer)).toBe(true);
  });
});
