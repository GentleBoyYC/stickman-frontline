import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { MAP_ZONES } from '../src/core/constants';
import { PREGENERATED_MEMORIAL_ROSTER, computeAgeAtDate } from '../src/core/memorialRoster';
import type { PlayerInputState } from '../src/core/types';
import { WorldSimulation } from '../src/simulation/worldSim';

function makeEmptyInput(x = 0, y = 0): PlayerInputState {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    sprint: false,
    jumpPressed: false,
    crouchToggle: false,
    proneToggle: false,
    fireHeld: false,
    firePressed: false,
    altFireHeld: false,
    reloadPressed: false,
    interactPressed: false,
    bandagePressed: false,
    fragPressed: false,
    smokePressed: false,
    fragCharging: false,
    smokeCharging: false,
    grenadeChargePower: 0,
    fragReleasePower: null,
    smokeReleasePower: null,
    meleePressed: false,
    callHelpPressed: false,
    slotPressed: null,
    mouseWorldX: x,
    mouseWorldY: y,
    mouseScreenX: 640,
    mouseScreenY: 360,
  };
}

function isValidDateString(dateStr: string): boolean {
  const m = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(dateStr);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

describe('Pre-generated Memorial Roster & BF1 Death Screen', () => {
  it('contains 40 valid unique entries all dying in 2026 aged 18 to 45', () => {
    expect(PREGENERATED_MEMORIAL_ROSTER.length).toBe(40);
    const names = new Set<string>();
    for (const entry of PREGENERATED_MEMORIAL_ROSTER) {
      expect(names.has(entry.name)).toBe(false);
      names.add(entry.name);
      expect(isValidDateString(entry.birthDate)).toBe(true);
      expect(isValidDateString(entry.deathDate)).toBe(true);
      expect(entry.deathDate.startsWith('2026.')).toBe(true);
      const age = computeAgeAtDate(entry.birthDate, entry.deathDate);
      expect(age).toBeGreaterThanOrEqual(18);
      expect(age).toBeLessThanOrEqual(45);
    }
  });

  it('shows memorial ONLY on player death, never on AI death, and assigns next pre-generated identity on takeover', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    const firstIdentity = player.memorial;
    expect(firstIdentity).toBeDefined();
    expect(PREGENERATED_MEMORIAL_ROSTER).toContainEqual(firstIdentity);

    // Kill an AI ally — memorial must stay empty
    const aiAlly = sim.soldiers.find((s) => !s.isPlayer && s.faction === 'allies' && s.alive)!;
    aiAlly.alive = false;
    sim.step(makeEmptyInput(player.x, player.y), 0.02, 1280, 720);
    expect(sim.activeMemorial).toBeNull();
    expect(sim.memorialShown).toBe(false);

    // Now kill the player with an explicit artillery cause — memorial must show name + cause
    player.deathReason = '死于炮击';
    player.alive = false;
    sim.step(makeEmptyInput(player.x, player.y), 0.02, 1280, 720);
    expect(sim.memorialShown).toBe(true);
    expect(sim.activeMemorial).toEqual(firstIdentity);
    expect(sim.activeDeathReason).toBe('死于炮击');

    // Immediate continue should be blocked during the solemn beat (< 1.8s)
    expect(sim.continueFromMemorial()).toBe(false);

    // Advance past 1.8s and continue to the next soldier
    for (let i = 0; i < 60; i++) {
      sim.step(makeEmptyInput(player.x, player.y), 0.035, 1280, 720);
    }
    expect(sim.continueFromMemorial()).toBe(true);
    const nextPlayer = sim.getPlayer()!;
    expect(nextPlayer.alive).toBe(true);
    expect(nextPlayer.id).not.toBe(player.id);
    expect(sim.activeMemorial).toBeNull();
    expect(sim.memorialShown).toBe(false);
    expect(PREGENERATED_MEMORIAL_ROSTER).toContainEqual(nextPlayer.memorial);
    expect(nextPlayer.memorial?.name).not.toBe(firstIdentity?.name);

    // Verify bleed fallback death reason
    nextPlayer.deathReason = undefined;
    nextPlayer.deathCause = 'bleed';
    nextPlayer.alive = false;
    sim.step(makeEmptyInput(nextPlayer.x, nextPlayer.y), 0.02, 1280, 720);
    expect(sim.activeDeathReason).toBe('失血过多');
  });
});

describe('Enemy HQ Base Destruction & Victory Flow', () => {
  it('spawns intact enemy_hq, resists small arms, and triggers victory after demolition charge explodes', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const hq = sim.getEnemyHq()!;
    expect(hq).toBeDefined();
    expect(hq.x).toBe(MAP_ZONES.enemyHqX);
    expect(hq.hp).toBe(hq.maxHp);

    // Small arms round aimed into the concrete HQ must bounce without damaging it
    const startHp = hq.hp;
    sim.projectiles.push({
      id: 99999,
      ownerId: sim.playerId,
      faction: 'allies',
      weaponId: 'assault',
      x: hq.x - 10,
      y: hq.y - 40,
      prevX: hq.x - 80,
      prevY: hq.y - 40,
      vx: 1400,
      vy: 0,
      damage: 34,
      knockback: 100,
      dismemberFactor: 0.1,
      penetrationLeft: 0,
      blastRadius: 0,
      life: 1,
      hitIds: [],
    });
    sim.step(makeEmptyInput(hq.x, hq.y - 40), 0.02, 1280, 720);
    expect(hq.hp).toBe(startHp);

    // Move player next to blast door and plant charge
    const player = sim.getPlayer()!;
    player.x = hq.x - 110;
    player.y = sim.terrain.getTerrainY(player.x);
    expect(sim.plantHqCharge()).toBe(true);
    expect(sim.hqChargeActive).toBe(true);

    // Advance 8.4s so charge detonates and destroys the HQ
    for (let i = 0; i < 240; i++) {
      sim.step(makeEmptyInput(hq.x, hq.y - 60), 0.04, 1280, 720);
    }
    expect(sim.victory).toBe(true);
    expect(sim.enemyHqDestroyed).toBe(true);
    expect(sim.director.ceasefire).toBe(true);
    expect(hq.hp).toBe(0);
    expect(sim.activeMemorial).toBeNull();

    // Resetting restores fresh campaign state
    sim.resetBattlefield();
    expect(sim.victory).toBe(false);
    expect(sim.enemyHqDestroyed).toBe(false);
    expect(sim.getEnemyHq()!.hp).toBe(1600);
    expect(sim.getPlayer()!.alive).toBe(true);
  });
});
