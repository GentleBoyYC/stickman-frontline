import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { DEFAULT_SETTINGS } from '../src/core/settings';
import type { PlayerInputState } from '../src/core/types';
import { TUTORIAL_STEPS, WorldSimulation } from '../src/simulation/worldSim';

function makeInput(overrides: Partial<PlayerInputState> = {}): PlayerInputState {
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
    mouseWorldX: 1200,
    mouseWorldY: 500,
    mouseScreenX: 640,
    mouseScreenY: 360,
    ...overrides,
  };
}

describe('Main Menu Modes: Training Range, Tutorial & Settings', () => {
  it('sets up training range with all 8 weapons, drivable vehicles, and respawning live targets', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    sim.startMode('training_range');

    const player = sim.getPlayer()!;
    expect(player.slots.length).toBe(8);
    expect(sim.vehicles.some((v) => v.faction === 'allies' && v.kind === 'ifv' && v.fuel === 100)).toBe(true);
    expect(sim.vehicles.some((v) => v.faction === 'allies' && v.kind === 'tank' && v.fuel === 100)).toBe(true);

    const targets = sim.soldiers.filter((s) => s.faction === 'enemies' && s.alive);
    expect(targets.length).toBe(6);

    // Kill one live target and verify it respawns automatically after ~3.2s
    const victim = targets[0];
    victim.alive = false;
    for (let i = 0; i < 110; i++) {
      sim.step(makeInput(), 0.035, 1280, 720);
    }
    const afterTargets = sim.soldiers.filter((s) => s.faction === 'enemies' && s.alive);
    expect(afterTargets.length).toBe(6);

    // Toggle enemy armored target vehicle kind tank <-> ifv
    expect(sim.rangeTargetVehKind).toBe('tank');
    sim.toggleRangeTargetVehicle();
    expect(sim.rangeTargetVehKind).toBe('ifv');
    expect(sim.vehicles.some((v) => v.faction === 'enemies' && v.kind === 'ifv' && !v.destroyed)).toBe(true);

    // Manual driving moves player-occupied IFV forward inside range
    const ifv = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'ifv')!;
    const startIfvX = ifv.x;
    player.inVehicleId = ifv.id;
    player.vehicleSeat = 'gunner';
    ifv.passengerIds.push(player.id);
    ifv.gunnerId = player.id;
    for (let i = 0; i < 30; i++) {
      sim.step(makeInput({ right: true }), 0.03, 1280, 720);
    }
    expect(ifv.x).toBeGreaterThan(startIfvX + 20);
  });

  it('guides new players through all tutorial steps and supports skipping cleanly', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    sim.startMode('tutorial');
    expect(sim.tutorialStep).toBe(0);
    expect(sim.tutorialCompleted).toBe(false);

    const player = sim.getPlayer()!;
    // Complete step 0: move + crouch + prone
    player.vx = 60;
    player.stance = 'crouch';
    sim.step(makeInput(), 0.02, 1280, 720);
    player.stance = 'prone';
    sim.step(makeInput(), 0.02, 1280, 720);
    expect(sim.tutorialStep).toBeGreaterThanOrEqual(1);

    // Skip cleanly completes tutorial
    sim.skipTutorial();
    expect(sim.tutorialCompleted).toBe(true);
    expect(sim.tutorialStep).toBe(TUTORIAL_STEPS.length);
  });

  it('applies audio and gore settings cleanly', () => {
    const audio = new BattlefieldAudio();
    const sim = new WorldSimulation(audio, 1944);
    sim.applySettings({
      ...DEFAULT_SETTINGS,
      volume: 0.3,
      muted: true,
      marchingMusic: false,
      shakeScale: 0.5,
      goreEnabled: false,
    });
    expect(audio.getVolume()).toBeCloseTo(0.3);
    expect(audio.isMuted()).toBe(true);
    expect(sim.settings.shakeScale).toBe(0.5);
    expect(sim.settings.goreEnabled).toBe(false);
  });
});
