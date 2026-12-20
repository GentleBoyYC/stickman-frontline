import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { startBoardingVehicle, startExitingVehicle } from '../src/entities/boarding';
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

describe('Physical IFV & Tank Boarding / Exiting Choreography', () => {
  it('opens the IFV ramp, walks the soldier inside, closes the ramp, and smoothly exits back to ground', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    const ifv = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'ifv')!;

    // Ensure AI staging soldiers don't interfere
    for (const s of sim.soldiers) {
      if (!s.isPlayer) s.alive = false;
    }

    player.x = ifv.x - 175;
    player.y = sim.terrain.getTerrainY(player.x);
    expect(ifv.rampOpen).toBe(0);

    // Boarding must start an animation sequence (NOT instant teleport)
    expect(startBoardingVehicle(player, ifv)).toBe(true);
    expect(player.inVehicleId).toBeNull();
    expect(player.boarding?.phase).toBe('approach');

    const phasesSeen = new Set<string>();
    let peakRamp = 0;
    for (let i = 0; i < 120; i++) {
      if (player.boarding) phasesSeen.add(player.boarding.phase);
      sim.step(makeEmptyInput(ifv.x, ifv.y), 0.03, 1280, 720);
      peakRamp = Math.max(peakRamp, ifv.rampOpen);
    }

    expect(phasesSeen.has('approach')).toBe(true);
    expect(phasesSeen.has('open_door')).toBe(true);
    expect(phasesSeen.has('traverse')).toBe(true);
    expect(phasesSeen.has('close_door')).toBe(true);
    expect(peakRamp).toBeGreaterThan(0.75);
    expect(player.inVehicleId).toBe(ifv.id);
    expect(player.boarding).toBeNull();
    expect(ifv.rampOpen).toBeLessThan(0.25);

    // Exiting opens ramp again and walks soldier out to rear ramp foot
    expect(startExitingVehicle(player, ifv)).toBe(true);
    expect(player.boarding?.mode).toBe('exit');
    expect(player.boarding?.phase).toBe('open_door');

    const exitPhases = new Set<string>();
    for (let i = 0; i < 65; i++) {
      if (player.boarding) exitPhases.add(player.boarding.phase);
      sim.step(makeEmptyInput(ifv.x, ifv.y), 0.03, 1280, 720);
    }
    expect(exitPhases.has('open_door')).toBe(true);
    expect(exitPhases.has('traverse')).toBe(true);
    expect(player.boarding).toBeNull();
    expect(player.inVehicleId).toBeNull();
    expect(player.onGround).toBe(true);
    expect(player.x).toBeLessThan(ifv.x - 130);
  });

  it('climbs the tank hull, opens turret cupola hatch, lowers inside, closes hatch, and exits in reverse', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    const player = sim.getPlayer()!;
    const tank = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'tank')!;

    for (const s of sim.soldiers) {
      if (!s.isPlayer) s.alive = false;
    }

    player.x = tank.x - 180;
    player.y = sim.terrain.getTerrainY(player.x);
    expect(tank.hatchOpen).toBe(0);

    expect(startBoardingVehicle(player, tank)).toBe(true);
    expect(player.inVehicleId).toBeNull();

    const phasesSeen = new Set<string>();
    let peakHatch = 0;
    for (let i = 0; i < 140; i++) {
      if (player.boarding) phasesSeen.add(player.boarding.phase);
      sim.step(makeEmptyInput(tank.x, tank.y), 0.03, 1280, 720);
      peakHatch = Math.max(peakHatch, tank.hatchOpen);
    }

    expect(phasesSeen.has('approach')).toBe(true);
    expect(phasesSeen.has('climb_hull')).toBe(true);
    expect(phasesSeen.has('open_door')).toBe(true);
    expect(phasesSeen.has('enter_hatch')).toBe(true);
    expect(phasesSeen.has('close_door')).toBe(true);
    expect(peakHatch).toBeGreaterThan(0.75);
    expect(player.inVehicleId).toBe(tank.id);
    expect(player.boarding).toBeNull();
    expect(tank.hatchOpen).toBeLessThan(0.25);

    // Reverse exit sequence
    expect(startExitingVehicle(player, tank)).toBe(true);
    const exitPhases = new Set<string>();
    for (let i = 0; i < 90; i++) {
      if (player.boarding) exitPhases.add(player.boarding.phase);
      sim.step(makeEmptyInput(tank.x, tank.y), 0.03, 1280, 720);
    }
    expect(exitPhases.has('open_door')).toBe(true);
    expect(exitPhases.has('enter_hatch')).toBe(true);
    expect(exitPhases.has('climb_hull')).toBe(true);
    expect(player.boarding).toBeNull();
    expect(player.inVehicleId).toBeNull();
    expect(player.onGround).toBe(true);
    expect(player.x).toBeLessThan(tank.x - 130);
  });
});
