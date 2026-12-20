import { WEAPON_SPECS } from '../core/constants';
import { clamp, pointToSegmentDist, vec2, type Vec2 } from '../core/math';
import type { BodyZone, Projectile, RagdollBody, Soldier, WeaponSpec } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';
import { createSeveredLimbRagdoll, createSoldierRagdoll } from './ragdoll';

let nextProjectileId = 1;

export interface WeaponFireResult {
  fired: boolean;
  emptyClick: boolean;
  projectile?: Projectile;
  spec?: WeaponSpec;
  muzzlePos?: Vec2;
  aimAngle?: number;
}

/**
 * Computes effective recoil stability factor (<1 = steadier, >1 = wilder).
 */
export function getRecoilMultiplier(soldier: Soldier, terrain: BattlefieldTerrain): number {
  let mult = 1.0;
  if (soldier.stance === 'prone' || soldier.downed) {
    mult *= 0.44;
  } else if (soldier.stance === 'crouch') {
    const coverDepth = terrain.getCoverDepth(soldier.x);
    mult *= coverDepth > 18 ? 0.46 : 0.65;
  } else if (Math.abs(soldier.vx) > 55) {
    mult *= 1.42;
  }

  if (soldier.role === 'mg_gunner' && (soldier.stance === 'prone' || soldier.stance === 'crouch')) {
    mult *= 0.82;
  }

  if (soldier.limbs.leftArmInjured || soldier.limbs.rightArmInjured) mult *= 1.65;
  if (!soldier.limbs.leftArmIntact || !soldier.limbs.rightArmIntact) mult *= 2.1;
  if (soldier.shock > 0.2) mult *= 1 + soldier.shock * 0.65;
  return mult;
}

/**
 * Attempts to fire the soldier's equipped firearm/launcher with realistic cadence,
 * recoil climb, accuracy bloom, and stance stability.
 */
export function tryFireSoldierWeapon(
  soldier: Soldier,
  firePressed: boolean,
  fireHeld: boolean,
  terrain: BattlefieldTerrain
): WeaponFireResult {
  const slot = soldier.slots[soldier.activeSlot];
  if (!slot || !soldier.alive || soldier.climb.active || soldier.carryingCrateId !== null) {
    return { fired: false, emptyClick: false };
  }
  if (soldier.bandageTimer > 0) return { fired: false, emptyClick: false };

  // Carrying a wounded soldier only permits one-handed pistol fire
  if (soldier.carryingSoldierId !== null && slot.weaponId !== 'pistol') {
    return { fired: false, emptyClick: false };
  }

  const spec = WEAPON_SPECS[slot.weaponId];
  if (spec.category === 'tool') return { fired: false, emptyClick: false };

  const wantsFire = spec.automatic ? fireHeld : firePressed;
  if (!wantsFire) return { fired: false, emptyClick: false };
  if (soldier.reloading || soldier.fireCooldown > 0) return { fired: false, emptyClick: false };

  if (slot.magAmmo <= 0) {
    // Auto-trigger reload if reserves exist
    if (slot.reserveAmmo > 0 && !soldier.reloading) {
      soldier.reloading = true;
      soldier.reloadTimer = spec.reloadTime;
    }
    return { fired: false, emptyClick: firePressed };
  }

  slot.magAmmo -= 1;
  soldier.fireCooldown = spec.fireInterval;
  soldier.shotCounter += 1;
  const isTracer =
    spec.id === 'sniper' ||
    (spec.id === 'rifle' && soldier.shotCounter % 2 === 1) ||
    (spec.automatic && soldier.shotCounter % 3 === 1);

  const mult = getRecoilMultiplier(soldier, terrain);
  const spread = (spec.baseSpread + soldier.recoilBloom) * mult;
  const randomDeviation = (Math.random() - 0.5) * 2 * spread;
  const shotAngle = soldier.aimAngle + soldier.recoilAngle + randomDeviation;

  // Apply realistic recoil climb (barrels kick upward against gravity relative to facing)
  const climbSign = soldier.facing === 1 ? -1 : 1;
  const kickScale = spec.heavyWeapon && soldier.stance === 'stand' ? 1.55 : 1.0;
  soldier.recoilAngle = clamp(
    soldier.recoilAngle + climbSign * spec.recoilKick * mult * kickScale * (0.85 + Math.random() * 0.3),
    -0.68,
    0.68
  );
  soldier.recoilBloom = clamp(soldier.recoilBloom + spec.recoilBloom * mult, 0, 0.38);
  soldier.recoilKickVisual = 1.0;

  const muzzle = soldier.pose.muzzlePos;
  const proj: Projectile = {
    id: nextProjectileId++,
    ownerId: soldier.id,
    faction: soldier.faction,
    weaponId: spec.id,
    x: muzzle.x,
    y: muzzle.y,
    prevX: muzzle.x - Math.cos(shotAngle) * 4,
    prevY: muzzle.y - Math.sin(shotAngle) * 4,
    vx: Math.cos(shotAngle) * spec.speed,
    vy: Math.sin(shotAngle) * spec.speed,
    damage: spec.damage,
    knockback: spec.knockback,
    dismemberFactor: spec.dismemberFactor,
    penetrationLeft: spec.penetration,
    blastRadius: spec.blastRadius,
    isTracer,
    life: spec.id === 'at_launcher' ? 3.5 : 1.45,
    hitIds: [],
  };

  // Auto reload empty mag after last round if reserve available
  if (slot.magAmmo === 0 && slot.reserveAmmo > 0) {
    soldier.reloading = true;
    soldier.reloadTimer = spec.reloadTime * 1.15;
  }

  return {
    fired: true,
    emptyClick: false,
    projectile: proj,
    spec,
    muzzlePos: { ...muzzle },
    aimAngle: shotAngle,
  };
}

export interface HitTestResult {
  zone: BodyZone;
  t: number;
  point: Vec2;
}

/**
 * Tests a fast projectile segment against a soldier's actual skeletal limb & torso segments.
 */
export function testProjectileHitSoldier(
  prevPos: Vec2,
  currPos: Vec2,
  soldier: Soldier
): HitTestResult | null {
  if (!soldier.alive || soldier.inVehicleId !== null || soldier.carriedBySoldierId !== null) {
    return null;
  }

  // Coarse AABB reject for performance
  const minX = Math.min(prevPos.x, currPos.x) - 34;
  const maxX = Math.max(prevPos.x, currPos.x) + 34;
  if (soldier.x < minX || soldier.x > maxX) return null;

  const p = soldier.pose;
  const candidates: Array<{ zone: BodyZone; a: Vec2; b: Vec2; radius: number }> = [
    { zone: 'head', a: p.head, b: p.head, radius: 5.6 },
    { zone: 'torso', a: p.pelvis, b: p.chest, radius: 6.6 },
  ];

  if (soldier.limbs.leftArmIntact) {
    candidates.push(
      { zone: 'leftArm', a: p.leftShoulder, b: p.leftElbow, radius: 4.2 },
      { zone: 'leftArm', a: p.leftElbow, b: p.leftHand, radius: 4.0 }
    );
  }
  if (soldier.limbs.rightArmIntact) {
    candidates.push(
      { zone: 'rightArm', a: p.rightShoulder, b: p.rightElbow, radius: 4.2 },
      { zone: 'rightArm', a: p.rightElbow, b: p.rightHand, radius: 4.0 }
    );
  }
  if (soldier.limbs.leftLegIntact) {
    candidates.push(
      { zone: 'leftLeg', a: p.pelvis, b: p.leftKnee, radius: 5.0 },
      { zone: 'leftLeg', a: p.leftKnee, b: p.leftFoot, radius: 4.5 }
    );
  }
  if (soldier.limbs.rightLegIntact) {
    candidates.push(
      { zone: 'rightLeg', a: p.pelvis, b: p.rightKnee, radius: 5.0 },
      { zone: 'rightLeg', a: p.rightKnee, b: p.rightFoot, radius: 4.5 }
    );
  }

  let best: HitTestResult | null = null;
  // Sample segment along projectile path (fast bullets move 15-40px/frame)
  const segLen = Math.hypot(currPos.x - prevPos.x, currPos.y - prevPos.y);
  const steps = Math.max(2, Math.ceil(segLen / 7));

  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const pt = vec2(
      prevPos.x + (currPos.x - prevPos.x) * t,
      prevPos.y + (currPos.y - prevPos.y) * t
    );

    for (const cand of candidates) {
      const res = pointToSegmentDist(pt, cand.a, cand.b);
      if (res.dist <= cand.radius) {
        best = { zone: cand.zone, t, point: pt };
        return best;
      }
    }
  }

  return best;
}

export interface HitImpactOutcome {
  killed: boolean;
  downedNow: boolean;
  helmetPopped: boolean;
  dismemberedZone: BodyZone | null;
  spawnedRagdolls: RagdollBody[];
  damageApplied: number;
}

/**
 * Applies ballistic or explosive trauma to a specific bone zone on a soldier
 * (used identically for Player, Allies, and Enemies!).
 */
export function applyDamageToSoldier(
  soldier: Soldier,
  zone: BodyZone,
  rawDamage: number,
  impulseX: number,
  impulseY: number,
  dismemberFactor: number,
  hitPoint: Vec2,
  terrain: BattlefieldTerrain
): HitImpactOutcome {
  const outcome: HitImpactOutcome = {
    killed: false,
    downedNow: false,
    helmetPopped: false,
    dismemberedZone: null,
    spawnedRagdolls: [],
    damageApplied: 0,
  };

  if (!soldier.alive) return outcome;

  let dmg = rawDamage;
  let forceMult = 1.0;

  // Rare glancing helmet crown deflection only for lighter rounds grazing top of helmet
  if (zone === 'head') {
    const grazedCrown = hitPoint.y <= soldier.pose.head.y - 1.5;
    if (soldier.limbs.helmetOn && grazedCrown && rawDamage < 55 && dismemberFactor < 0.2) {
      soldier.limbs.helmetOn = false;
      outcome.helmetPopped = true;
      dmg *= 0.52;
      forceMult = 0.72;
    } else {
      dmg *= 2.0;
    }
  } else if (zone === 'torso') {
    dmg *= 1.1;
  } else {
    // Limb hits deal slightly less immediate shock HP unless severed
    dmg *= 0.78;
  }

  outcome.damageApplied = dmg;
  soldier.hp -= dmg;
  soldier.painFlash = 1.0;
  soldier.hitStunTimer = clamp(0.14 + dmg * 0.0025, 0.14, 0.42);
  soldier.shock = clamp(soldier.shock + dmg * 0.007, 0, 1);

  // Physical knockback impulse
  const dirLen = Math.hypot(impulseX, impulseY) || 1;
  const normX = impulseX / dirLen;
  const normY = impulseY / dirLen;
  soldier.vx += impulseX * forceMult * (soldier.onGround ? 0.55 : 0.85);
  soldier.vy += Math.min(-25, impulseY * 0.35);

  // Active bleeding, wound marks & limb trauma
  soldier.bleedRate += dmg * 0.055;
  soldier.woundZones[zone] = clamp((soldier.woundZones[zone] ?? 0) + dmg / 65, 0.25, 1);
  soldier.dressedZones[zone] = false;
  if (zone === 'leftLeg') soldier.limbs.leftLegInjured = true;
  if (zone === 'rightLeg') soldier.limbs.rightLegInjured = true;
  if (zone === 'leftArm') soldier.limbs.leftArmInjured = true;
  if (zone === 'rightArm') soldier.limbs.rightArmInjured = true;

  // Subtle blood stain on terrain behind soldier
  terrain.addBloodDecal(hitPoint.x + normX * 12, 3.5 + dmg * 0.045);

  // Dismemberment roll for high-caliber rounds, autocannons, and explosives
  const severThreshold = zone === 'head' ? 0.62 : 0.48;
  const severScore = dismemberFactor * (0.65 + rawDamage / 110);
  if (severScore >= severThreshold) {
    const p = soldier.pose;
    const launchVx = normX * (220 + rawDamage * 1.4) + (Math.random() - 0.5) * 90;
    const launchVy = normY * 140 - 150 - Math.random() * 110;

    if (zone === 'leftArm' && soldier.limbs.leftArmIntact) {
      soldier.limbs.leftArmIntact = false;
      soldier.bleedRate += 6.5;
      outcome.dismemberedZone = 'leftArm';
      outcome.spawnedRagdolls.push(
        createSeveredLimbRagdoll(soldier.faction, p.leftElbow, p.leftHand, launchVx, launchVy, 'arm')
      );
    } else if (zone === 'rightArm' && soldier.limbs.rightArmIntact) {
      soldier.limbs.rightArmIntact = false;
      soldier.bleedRate += 6.5;
      outcome.dismemberedZone = 'rightArm';
      outcome.spawnedRagdolls.push(
        createSeveredLimbRagdoll(soldier.faction, p.rightElbow, p.rightHand, launchVx, launchVy, 'arm')
      );
    } else if (zone === 'leftLeg' && soldier.limbs.leftLegIntact) {
      soldier.limbs.leftLegIntact = false;
      soldier.bleedRate += 8.0;
      outcome.dismemberedZone = 'leftLeg';
      outcome.spawnedRagdolls.push(
        createSeveredLimbRagdoll(soldier.faction, p.leftKnee, p.leftFoot, launchVx, launchVy, 'leg')
      );
    } else if (zone === 'rightLeg' && soldier.limbs.rightLegIntact) {
      soldier.limbs.rightLegIntact = false;
      soldier.bleedRate += 8.0;
      outcome.dismemberedZone = 'rightLeg';
      outcome.spawnedRagdolls.push(
        createSeveredLimbRagdoll(soldier.faction, p.rightKnee, p.rightFoot, launchVx, launchVy, 'leg')
      );
    } else if (zone === 'head' && soldier.hp <= 0) {
      outcome.dismemberedZone = 'head';
      outcome.spawnedRagdolls.push(
        createSeveredLimbRagdoll(
          soldier.faction,
          p.neck,
          p.head,
          launchVx,
          launchVy - 40,
          'head',
          soldier.limbs.helmetOn
        )
      );
      soldier.limbs.helmetOn = false;
    }
  }

  // Check downed vs lethal death
  const lostLeg = !soldier.limbs.leftLegIntact || !soldier.limbs.rightLegIntact;
  if (soldier.hp <= 0) {
    soldier.hp = 0;
    soldier.alive = false;
    soldier.downed = false;
    outcome.killed = true;
    // Drop carried objects/comrades on death
    soldier.carryingCrateId = null;
    soldier.carryingSoldierId = null;
    outcome.spawnedRagdolls.push(
      createSoldierRagdoll(soldier, impulseX * 0.75, impulseY * 0.6 - 45, zone)
    );
  } else if ((soldier.hp < 28 || lostLeg) && !soldier.downed) {
    soldier.downed = true;
    soldier.stance = 'downed';
    soldier.climb.active = false;
    soldier.carryingCrateId = null;
    soldier.carryingSoldierId = null;
    outcome.downedNow = true;
    if (!soldier.isPlayer) {
      soldier.speechText = lostLeg ? '我的腿……救命！' : '中弹了……医护兵！';
      soldier.speechTimer = 3.2;
    }
  }

  return outcome;
}
