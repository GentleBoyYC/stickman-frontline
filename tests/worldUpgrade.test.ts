import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { MAP_ZONES, WORLD_WIDTH } from '../src/core/constants';
import type { PlayerInputState } from '../src/core/types';
import { createSoldier, stepSoldierSimulation } from '../src/entities/soldier';
import { createIFV, createTank, stepVehicle } from '../src/entities/vehicles';
import { computeSoldierAI } from '../src/simulation/ai';
import { WorldSimulation } from '../src/simulation/worldSim';
import { BattlefieldTerrain } from '../src/world/terrain';

function emptyInput(x = 0, y = 0, interactPressed = false): PlayerInputState {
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
    interactPressed,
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

describe('Expanded World, Floating Physics Fix, Base Prep & Calm Pacing', () => {
  it('expands the frontline to 42000px with a peaceful rear base, two villages, and enemy HQ', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    expect(WORLD_WIDTH).toBe(42000);
    expect(sim.getEnemyHq()?.x).toBe(MAP_ZONES.enemyHqX);

    // No enemies spawn in base or peaceful rural villages
    const badEnemies = sim.soldiers.filter((s) => s.faction === 'enemies' && s.x < 12000);
    expect(badEnemies.length).toBe(0);

    // Base & village landmarks exist cohesively
    expect(sim.terrain.landmarks.some((l) => l.kind === 'barracks')).toBe(true);
    expect(sim.terrain.landmarks.some((l) => l.kind === 'watchtower')).toBe(true);
    expect(sim.terrain.landmarks.some((l) => l.kind === 'fuel_tanks')).toBe(true);
    expect(sim.terrain.landmarks.some((l) => l.kind === 'cottage')).toBe(true);
    expect(sim.terrain.landmarks.some((l) => l.kind === 'chapel')).toBe(true);

    // Marching song audio gracefully handles headless execution
    expect(() => audio.updateMarchingSong(true, 0.05)).not.toThrow();
    expect(() => audio.updateMarchingSong(false, 0.05)).not.toThrow();
  });

  it('settles obstacles, landmarks, and destroyed vehicle wrecks into blasted craters (no floating)', () => {
    const terrain = new BattlefieldTerrain(1944);
    const bag = terrain.obstacles.find((o) => o.kind === 'sandbag')!;
    const beforeBagY = bag.y;
    terrain.carveCrater(bag.x, 60, 40, true);
    expect(bag.y).toBeGreaterThan(beforeBagY + 20);
    expect(Math.abs(bag.y - terrain.getTerrainY(bag.x))).toBeLessThan(2);

    // Destroyed tank and IFV must sink down into a freshly blasted crater
    const tank = createTank('enemies', 16500, terrain, '黑铁-99', 16500);
    tank.destroyed = true;
    tank.hp = 0;
    const ifv = createIFV('enemies', 16900, terrain, '铁狼-99', 16900);
    ifv.destroyed = true;
    ifv.hp = 0;
    const startTankY = tank.y;
    const startIfvY = ifv.y;

    terrain.carveCrater(tank.x, 120, 48, true);
    terrain.carveCrater(ifv.x, 110, 46, true);
    for (let i = 0; i < 60; i++) {
      stepVehicle(tank, terrain, [], false, false, tank.x, tank.y, 0.03);
      stepVehicle(ifv, terrain, [], false, false, ifv.x, ifv.y, 0.03);
    }
    expect(tank.y).toBeGreaterThan(startTankY + 22);
    expect(ifv.y).toBeGreaterThan(startIfvY + 22);
  });

  it('supports base pre-battle prep: gear check, refueling vehicles, and loading cannon shells', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    const tank = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'tank')!;

    // 1. Check & collect gear at armory rack
    player.x = MAP_ZONES.gearRackX;
    player.y = sim.terrain.getTerrainY(player.x);
    sim.step(emptyInput(player.x + 100, player.y, true), 0.02, 1280, 720);
    expect(player.gearChecked).toBe(true);

    // 2. Refuel tank using a fuel jerrycan
    expect(tank.fuel).toBeLessThan(100);
    const fuelCan = sim.crates.find((c) => c.kind === 'fuel')!;
    fuelCan.carriedById = player.id;
    player.carryingCrateId = fuelCan.id;
    player.x = tank.x - 90;
    player.y = sim.terrain.getTerrainY(player.x);
    sim.step(emptyInput(tank.x, tank.y, true), 0.02, 1280, 720);
    expect(tank.fuel).toBe(tank.maxFuel);

    // 3. Load 120mm shells into tank using a shell crate
    const initialShells = tank.turretAmmo;
    expect(initialShells).toBeLessThan(tank.maxTurretAmmo);
    const shellBox = sim.crates.find((c) => c.kind === 'shell')!;
    shellBox.carriedById = player.id;
    player.carryingCrateId = shellBox.id;
    sim.step(emptyInput(tank.x, tank.y, true), 0.02, 1280, 720);
    expect(tank.turretAmmo).toBeGreaterThan(initialShells);
  });

  it('uses slower realistic infantry speeds and blocks smoking during active combat', () => {
    const terrain = new BattlefieldTerrain(1944);
    const s = createSoldier({ faction: 'allies', role: 'rifleman', x: 5000, y: terrain.getTerrainY(5000) });
    for (let i = 0; i < 45; i++) {
      stepSoldierSimulation(s, { moveX: 1, sprint: false, jumpPressed: false, dropDown: false }, terrain, 0.03);
    }
    expect(Math.abs(s.vx)).toBeLessThan(105);

    // Active combat must immediately cancel smoking gesture
    const enemy = createSoldier({ faction: 'enemies', role: 'rifleman', x: 5300, y: terrain.getTerrainY(5300) });
    s.idleGesture = 'smoke_ember';
    s.idleGestureTimer = 1.0;
    s.idleGestureDuration = 4.8;
    computeSoldierAI(s, [s, enemy], [], [], [], [], [], terrain, 22400, null, 0.05, 'clash');
    expect(s.idleGesture).toBe('none');
  });
});
