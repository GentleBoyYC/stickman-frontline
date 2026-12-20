import { describe, expect, it } from 'vitest';
import { createSoldier, stepSoldierSimulation } from '../src/entities/soldier';
import {
  applyDamageToSoldier,
  getRecoilMultiplier,
  testProjectileHitSoldier,
  tryFireSoldierWeapon,
} from '../src/entities/weapons';
import { BattlefieldTerrain } from '../src/world/terrain';

describe('Realistic Recoil, Ballistic Hitboxes & Dismemberment', () => {
  it('accumulates barrel recoil climb and bloom during rapid fire and stabilizes when crouched', () => {
    const terrain = new BattlefieldTerrain(7);
    const soldier = createSoldier({
      faction: 'allies',
      role: 'assault',
      x: 1000,
      y: terrain.getTerrainY(1000),
      isPlayer: true,
    });

    const standMult = getRecoilMultiplier(soldier, terrain);
    soldier.stance = 'crouch';
    const crouchMult = getRecoilMultiplier(soldier, terrain);
    expect(crouchMult).toBeLessThan(standMult);

    soldier.stance = 'stand';
    let shots = 0;
    for (let i = 0; i < 40; i++) {
      const res = tryFireSoldierWeapon(soldier, i === 0, true, terrain);
      if (res.fired) shots++;
      stepSoldierSimulation(
        soldier,
        { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
        terrain,
        0.05
      );
    }

    expect(shots).toBeGreaterThanOrEqual(4);
    expect(Math.abs(soldier.recoilAngle)).toBeGreaterThan(0.08);
    expect(soldier.recoilBloom).toBeGreaterThan(0.04);
  });

  it('detects skeletal hits, pops helmets, and severs limbs with ragdoll spawn for heavy weapons', () => {
    const terrain = new BattlefieldTerrain(11);
    const enemy = createSoldier({
      faction: 'enemies',
      role: 'rifleman',
      x: 5000,
      y: terrain.getTerrainY(5000),
    });

    // Aim bullet at enemy's lower torso / abdomen below outstretched arms
    const hit = testProjectileHitSoldier(
      { x: enemy.pose.pelvis.x - 40, y: enemy.pose.pelvis.y - 3 },
      { x: enemy.pose.pelvis.x + 40, y: enemy.pose.pelvis.y - 3 },
      enemy
    );
    expect(hit).not.toBeNull();
    expect(hit?.zone).toBe('torso');

    // Center/face shot deals direct headshot trauma without helmet ping
    const faceOutcome = applyDamageToSoldier(
      enemy,
      'head',
      25,
      100,
      -10,
      0.1,
      { x: enemy.pose.head.x, y: enemy.pose.head.y + 1 },
      terrain
    );
    expect(faceOutcome.helmetPopped).toBe(false);
    expect(enemy.limbs.helmetOn).toBe(true);

    // Glancing light hit on upper helmet crown pops helmet off
    const crownOutcome = applyDamageToSoldier(
      enemy,
      'head',
      30,
      150,
      -20,
      0.12,
      { x: enemy.pose.head.x, y: enemy.pose.head.y - 3 },
      terrain
    );
    expect(crownOutcome.helmetPopped).toBe(true);
    expect(enemy.limbs.helmetOn).toBe(false);
    expect(enemy.bleedRate).toBeGreaterThan(0);

    // Anti-materiel / explosive caliber hit to right leg severs the leg and spawns severed ragdoll!
    const legOutcome = applyDamageToSoldier(
      enemy,
      'rightLeg',
      140,
      400,
      -100,
      0.9,
      enemy.pose.rightKnee,
      terrain
    );
    expect(legOutcome.dismemberedZone).toBe('rightLeg');
    expect(enemy.limbs.rightLegIntact).toBe(false);
    expect(legOutcome.spawnedRagdolls.some((r) => r.isSeveredPart)).toBe(true);
    expect(legOutcome.spawnedRagdolls.length).toBeGreaterThanOrEqual(2);
  });

  it('requires a full multi-stage first-aid animation process before stopping bleeding and reviving a wounded soldier', () => {
    const terrain = new BattlefieldTerrain(19);
    const soldier = createSoldier({
      faction: 'allies',
      role: 'rifleman',
      x: 1500,
      y: terrain.getTerrainY(1500),
      isPlayer: true,
    });

    // Wound soldier's leg and start bleeding
    applyDamageToSoldier(soldier, 'leftLeg', 45, 80, -10, 0.05, soldier.pose.leftKnee, terrain);
    expect(soldier.bleedRate).toBeGreaterThan(0);
    expect((soldier.woundZones.leftLeg ?? 0)).toBeGreaterThan(0);

    // Start self first-aid
    soldier.healMode = 'self';
    soldier.healProgress = 0;
    soldier.healDuration = 2.2;
    soldier.bandageTimer = 2.2;
    const initialBandages = soldier.bandages;

    // After 0.8s (~36% progress), healing is STILL in progress — bleeding has NOT magically stopped yet!
    for (let i = 0; i < 40; i++) {
      stepSoldierSimulation(
        soldier,
        { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
        terrain,
        0.02
      );
    }
    expect(soldier.healMode).toBe('self');
    expect(soldier.bleedRate).toBeGreaterThan(0);
    expect(soldier.bandages).toBe(initialBandages);

    // Finish remaining ~1.5s of bandaging animation
    for (let i = 0; i < 80; i++) {
      stepSoldierSimulation(
        soldier,
        { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
        terrain,
        0.02
      );
    }
    expect(soldier.healMode).toBe('none');
    expect(soldier.bleedRate).toBe(0);
    expect(soldier.bandages).toBe(initialBandages - 1);
    expect(soldier.dressedZones.leftLeg).toBe(true);
  });
});
