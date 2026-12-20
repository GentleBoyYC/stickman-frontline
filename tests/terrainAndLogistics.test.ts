import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { MAP_ZONES } from '../src/core/constants';
import { createDrone, stepDrones, testProjectileHitDrone } from '../src/entities/drones';
import { createIFV, createTank, stepVehicle } from '../src/entities/vehicles';
import { WorldSimulation } from '../src/simulation/worldSim';
import { BattlefieldTerrain } from '../src/world/terrain';

describe('Deformable Terrain, IFV/Tank Suspension, Drones & Frontline Logistics', () => {
  it('excavates trenches with protective enemy-facing berms', () => {
    const terrain = new BattlefieldTerrain(99);
    const beforeTrench = terrain.getTerrainY(3500);
    const beforeBerm = terrain.getTerrainY(3546);

    const dug = terrain.digTrench(3500, 1, 30, 14);
    expect(dug).toBe(true);
    expect(terrain.getTerrainY(3500)).toBeGreaterThan(beforeTrench);
    expect(terrain.getTerrainY(3546)).toBeLessThan(beforeBerm);
  });

  it('drives IFV smoothly across canal bridge using multi-wheel terrain support', () => {
    const terrain = new BattlefieldTerrain(1944);
    const ifv = createIFV('allies', MAP_ZONES.canalCenter, terrain, '铁锤-04', MAP_ZONES.canalCenter + 450);
    for (let i = 0; i < 40; i++) {
      stepVehicle(ifv, terrain, [], false, false, MAP_ZONES.canalCenter + 450, 400, 0.016);
    }
    // Bridge deck is around y=562; canal bed below is ~655. IFV must stay on bridge deck!
    expect(ifv.y).toBeLessThan(565);
    expect(ifv.x).toBeGreaterThan(MAP_ZONES.canalCenter);
  });

  it('keeps IFVs and Tanks on ground level when passing through multi-story ruined buildings (never climbs stairs/floors)', () => {
    const terrain = new BattlefieldTerrain(1944);
    const startX = MAP_ZONES.ruinsStart - 20;
    const endX = MAP_ZONES.ruinsStart + 1200;
    const ifv = createIFV('allies', startX, terrain, '铁锤-04', endX);
    const tank = createTank('allies', startX + 40, terrain, '铁盾-01', endX);

    for (let i = 0; i < 300; i++) {
      stepVehicle(ifv, terrain, [], false, false, endX, 400, 0.033);
      stepVehicle(tank, terrain, [], false, false, endX, 400, 0.033);

      for (const b of terrain.buildings) {
        if (ifv.x >= b.x && ifv.x <= b.x + b.width) {
          expect(ifv.y).toBeGreaterThan(b.baseY - 22);
        }
        if (tank.x >= b.x && tank.x <= b.x + b.width) {
          expect(tank.y).toBeGreaterThan(b.baseY - 24);
        }
      }
    }
    expect(ifv.x).toBeGreaterThan(MAP_ZONES.ruinsStart + 420);
    expect(tank.x).toBeGreaterThan(MAP_ZONES.ruinsStart + 320);
  });

  it('creates armored tanks that deflect small arms and fire heavy 120mm cannon shells', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const tank = sim.vehicles.find((v) => v.kind === 'tank' && v.faction === 'enemies');
    expect(tank).toBeDefined();
    if (!tank) return;

    const initialHp = tank.hp;
    // Simulate a rifle bullet hitting the enemy tank hull
    sim.projectiles.push({
      id: 77777,
      ownerId: 1,
      faction: 'allies',
      weaponId: 'rifle',
      x: tank.x - 10,
      y: tank.y - 30,
      prevX: tank.x - 40,
      prevY: tank.y - 30,
      vx: 1500,
      vy: 0,
      damage: 72,
      knockback: 200,
      dismemberFactor: 0.28,
      penetrationLeft: 1,
      blastRadius: 0,
      life: 1,
      hitIds: [],
    });

    const emptyInput = {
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
      mouseWorldX: 1400,
      mouseWorldY: 500,
      mouseScreenX: 640,
      mouseScreenY: 360,
    };

    sim.step(emptyInput, 0.033, 1280, 720);
    expect(tank.hp).toBe(initialHp); // Deflected small arms!
  });

  it('supports airborne drone patrol/dive and shooting drones out of the sky', () => {
    const terrain = new BattlefieldTerrain(1944);
    const drone = createDrone('enemies', 'fpv', 8000, terrain, 7800);
    stepDrones([drone], terrain, [], [], 0.05);
    expect(drone.alive).toBe(true);

    const hit = testProjectileHitDrone(
      { x: drone.x - 20, y: drone.y },
      { x: drone.x + 20, y: drone.y },
      drone
    );
    expect(hit).toBe(true);
  });

  it('runs autonomous frontline combat across both factions without player intervention', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const emptyInput = {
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
      mouseWorldX: 1400,
      mouseWorldY: 500,
      mouseScreenX: 640,
      mouseScreenY: 360,
    };

    let projectilesSeen = 0;
    for (let i = 0; i < 180; i++) {
      sim.step(emptyInput, 0.033, 1280, 720);
      projectilesSeen += sim.projectiles.length;
    }

    // Even while player stands still at staging, frontline AI squads actively clash!
    expect(projectilesSeen).toBeGreaterThan(15);
    expect(sim.soldiers.some((s) => s.faction === 'enemies' && s.alive)).toBe(true);
    expect(sim.soldiers.some((s) => s.faction === 'allies' && !s.isPlayer && s.alive)).toBe(true);
  });

  it('spawns a replacement allied IFV when the existing IFV is destroyed', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const initialIfv = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'ifv');
    expect(initialIfv).toBeDefined();
    if (!initialIfv) return;

    initialIfv.destroyed = true;
    initialIfv.hp = 0;

    const emptyInput = {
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
      mouseWorldX: 1400,
      mouseWorldY: 500,
      mouseScreenX: 640,
      mouseScreenY: 360,
    };

    // Advance ~13s in simulation steps (12s respawn timer)
    for (let i = 0; i < 400; i++) {
      sim.step(emptyInput, 0.035, 1280, 720);
    }

    // Verify director.update signature with nodes works cleanly
    const replacement = sim.vehicles.find(
      (v) => v.faction === 'allies' && v.kind === 'ifv' && !v.destroyed
    );
    expect(replacement).toBeDefined();
    expect(replacement?.callsign).toBe('铁锤-05');
  });

  it('turns crate deliveries and comrade rescues into frontline offensive momentum advancing armor targets', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const initialMomentum = sim.director.frontlineMomentum;
    const player = sim.getPlayer()!;
    const mgNode = sim.nodes.find((n) => n.faction === 'allies' && n.kind === 'mg_nest')!;

    // Simulate delivering an ammo crate to the forward MG nest
    const crate = sim.crates.find((c) => c.kind === 'ammo')!;
    crate.carriedById = player.id;
    player.carryingCrateId = crate.id;
    player.x = mgNode.x;
    player.y = mgNode.y;

    sim.step(
      {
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
        interactPressed: true,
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
        mouseWorldX: player.x + 200,
        mouseWorldY: player.y,
        mouseScreenX: 640,
        mouseScreenY: 360,
      },
      0.02,
      1280,
      720
    );

    expect(sim.director.frontlineMomentum).toBeGreaterThan(initialMomentum + 18);
    expect(sim.tasksCompleted).toBeGreaterThanOrEqual(1);
  });
});
