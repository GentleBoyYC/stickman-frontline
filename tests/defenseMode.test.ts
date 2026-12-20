import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import type { PlayerInputState } from '../src/core/types';
import { QINGYUAN_SQUAD_NAMES, RED_IRON_SOLDIER_NAMES } from '../src/core/memorialWall';
import {
  DEFENSE_HQ_X,
  DEFENSE_LINE_1_X,
  DEFENSE_LINE_2_X,
  DEFENSE_TOTAL_WAVES,
  buildDefenseWaveQueue,
  plantDefenseMine,
  startNextDefenseWave,
} from '../src/simulation/defenseMode';
import { WorldSimulation } from '../src/simulation/worldSim';

function makeInput(mouseWorldX: number, mouseWorldY: number, over: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    left: false, right: false, up: false, down: false, sprint: false,
    jumpPressed: false, crouchToggle: false, proneToggle: false,
    fireHeld: false, firePressed: false, altFireHeld: false,
    reloadPressed: false, interactPressed: false, bandagePressed: false,
    fragPressed: false, smokePressed: false, fragCharging: false, smokeCharging: false,
    grenadeChargePower: 0, fragReleasePower: null, smokeReleasePower: null,
    meleePressed: false, callHelpPressed: false, slotPressed: null,
    plantMinePressed: false,
    mouseWorldX, mouseWorldY, mouseScreenX: 640, mouseScreenY: 360,
    ...over,
  };
}

describe('Red-Iron Federation 4-Wave Defense Mode', () => {
  it('sets up 3 defensive lines, mirrored Red-Iron defenders, HQ bastion, and 4 escalating wave queues', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign', 'rediron', 'defense', 'rain');

    expect(sim.playerNation).toBe('rediron');
    expect(sim.campaignRoleMode).toBe('defense');
    expect(sim.mapTheme).toBe('rain');
    expect(sim.defenseState).not.toBeNull();
    expect(sim.defenseState!.totalWaves).toBe(4);
    expect(sim.defenseState!.phase).toBe('prep');
    expect(sim.defenseState!.activeLine).toBe(1);

    const hq = sim.getEnemyHq()!;
    expect(hq).toBeTruthy();
    expect(hq.faction).toBe('allies');
    expect(hq.x).toBe(DEFENSE_HQ_X);

    const defenders = sim.soldiers.filter((s) => s.faction === 'allies' && !s.isPlayer);
    expect(defenders.length).toBeGreaterThanOrEqual(8);
    expect(defenders.every((s) => RED_IRON_SOLDIER_NAMES.includes(s.name))).toBe(true);

    // Wave escalation check
    const w1 = buildDefenseWaveQueue(1);
    const w2 = buildDefenseWaveQueue(2);
    const w3 = buildDefenseWaveQueue(3);
    const w4 = buildDefenseWaveQueue(4);
    expect(w1.length).toBeLessThan(w2.length);
    expect(w2.some((e) => e.kind === 'ifv')).toBe(true);
    expect(w3.some((e) => e.kind === 'tank' && !w1.some((x) => x.kind === 'tank'))).toBe(true);
    expect(w4.filter((e) => e.kind === 'tank').length).toBe(2);
    expect(w4.filter((e) => e.kind === 'drone').length).toBe(2);
  });

  it('allows planting defensive mines with [B], skipping prep via ammo dump, and retreats across all 3 lines', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign', 'rediron', 'defense', 'rain');
    const player = sim.getPlayer()!;
    const beforeMines = sim.mines.length;
    const beforeStock = sim.defenseState!.minesLeft;

    expect(plantDefenseMine(sim, player)).toBe(true);
    expect(sim.mines.length).toBe(beforeMines + 1);
    expect(sim.defenseState!.minesLeft).toBe(beforeStock - 1);

    // Start Wave 1 early
    expect(startNextDefenseWave(sim)).toBe(true);
    expect(sim.defenseState!.wave).toBe(1);
    expect(sim.defenseState!.phase).toBe('wave');

    // Simulate enemy breaching Line 1 -> Line 2 -> Line 3
    const intruder = sim.spawnSoldier('enemies', 'assault', DEFENSE_LINE_1_X + 900, undefined, false, 101);
    expect(QINGYUAN_SQUAD_NAMES.includes(intruder.name)).toBe(true);
    sim.step(makeInput(player.x - 100, player.y), 1 / 60, 1280, 720);
    expect(sim.defenseState!.activeLine).toBe(2);

    intruder.x = DEFENSE_LINE_2_X + 1850;
    sim.step(makeInput(player.x - 100, player.y), 1 / 60, 1280, 720);
    expect(sim.defenseState!.activeLine).toBe(3);
  });

  it('triggers victory after clearing Wave 4 and triggers defeat ONLY when Red-Iron HQ is destroyed', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign', 'rediron', 'defense', 'rain');
    const ds = sim.defenseState!;
    const player = sim.getPlayer()!;

    // Clear all 4 waves -> defense victory
    ds.wave = DEFENSE_TOTAL_WAVES;
    ds.phase = 'wave';
    ds.spawnQueue = [];
    sim.soldiers = sim.soldiers.filter((s) => s.faction !== 'enemies');
    sim.vehicles = sim.vehicles.filter((v) => v.faction !== 'enemies');
    sim.step(makeInput(player.x, player.y), 1 / 60, 1280, 720);
    expect(sim.victory).toBe(true);
    expect(sim.defeat).toBe(false);
    expect(ds.phase).toBe('won');

    // Fresh defense run: destroying HQ triggers defeat (not victory!)
    sim.startMode('campaign', 'rediron', 'defense', 'rain');
    const hq = sim.getEnemyHq()!;
    sim.damageEnemyHq(hq.hp + 50, hq.x);
    expect(sim.defeat).toBe(true);
    expect(sim.victory).toBe(false);
    expect(sim.defenseState!.phase).toBe('lost');
  });
});
