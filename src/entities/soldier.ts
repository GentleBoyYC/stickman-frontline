import { GRAVITY, WEAPON_SPECS, WORLD_WIDTH } from '../core/constants';
import { clamp, damp } from '../core/math';
import type {
  Faction,
  Soldier,
  SoldierRole,
  WeaponId,
  WeaponSlotState,
} from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';
import {
  createInitialPose,
  updateClimbMovement,
  updateSoldierSkeleton,
} from './skeleton';

let nextSoldierId = 1;

const ALLY_NAMES = [
  '林远', '周沉', '陈岩', '赵锋', '吴越', '顾城', '陆铭', '沈川',
  '唐赫', '韩冽', '宋寒', '许诺', '郑原', '苏澈', '方舟', '秦朗',
];
const ALLY_OFFICER_NAMES = ['陈连长', '赵排长', '周指导员', '陆连长'];
const ENEMY_NAMES = [
  '红隼-1', '铁棘-2', '灰狼-3', '断齿-4', '焦土-5', '黑鸦-6', '寒锋-7', '砂砾-8',
];
const ENEMY_OFFICER_NAMES = ['铁棘-上尉', '灰狼-指挥官', '红隼-排长'];

export interface SpawnSoldierOptions {
  faction: Faction;
  role: SoldierRole;
  x: number;
  y: number;
  isPlayer?: boolean;
  name?: string;
  squadId?: number;
}

export function getRoleSquadOffset(role: SoldierRole, faction: Faction): number {
  const dir = faction === 'allies' ? 1 : -1;
  switch (role) {
    case 'assault':
      return dir * 58;
    case 'rifleman':
      return dir * 24;
    case 'officer':
      return -dir * 26;
    case 'medic':
      return -dir * 45;
    case 'at_specialist':
      return -dir * 12;
    case 'sapper':
      return dir * 10;
    case 'mg_gunner':
      return -dir * 72;
    case 'sniper':
      return -dir * 115;
    default:
      return 0;
  }
}
export function buildLoadoutForRole(role: SoldierRole, isPlayer: boolean): WeaponSlotState[] {
  const makeSlot = (id: WeaponId, mags: number): WeaponSlotState => {
    const spec = WEAPON_SPECS[id];
    return {
      weaponId: id,
      magAmmo: spec.magSize,
      reserveAmmo: spec.magSize * mags,
    };
  };

  if (isPlayer) {
    switch (role) {
      case 'mg_gunner':
        return [makeSlot('lmg', 5), makeSlot('pistol', 3), makeSlot('shovel', 0)];
      case 'medic':
        return [makeSlot('smg', 5), makeSlot('pistol', 4), makeSlot('shovel', 0)];
      case 'at_specialist':
        return [makeSlot('smg', 4), makeSlot('at_launcher', 5), makeSlot('pistol', 2), makeSlot('shovel', 0)];
      case 'sapper':
        return [makeSlot('rifle', 5), makeSlot('pistol', 3), makeSlot('shovel', 0)];
      case 'assault':
      default:
        return [
          makeSlot('assault', 5),
          makeSlot('rifle', 6),
          makeSlot('pistol', 4),
          makeSlot('shovel', 0),
        ];
    }
  }

  switch (role) {
    case 'mg_gunner':
      return [makeSlot('lmg', 4), makeSlot('pistol', 3), makeSlot('shovel', 0)];
    case 'sniper':
      return [makeSlot('sniper', 5), makeSlot('pistol', 3)];
    case 'at_specialist':
      return [makeSlot('smg', 4), makeSlot('at_launcher', 3), makeSlot('pistol', 2)];
    case 'sapper':
      return [makeSlot('rifle', 5), makeSlot('pistol', 2), makeSlot('shovel', 0)];
    case 'medic':
      return [makeSlot('smg', 4), makeSlot('pistol', 3)];
    case 'assault':
      return [makeSlot('assault', 5), makeSlot('pistol', 2), makeSlot('shovel', 0)];
    case 'officer':
      return [makeSlot('assault', 5), makeSlot('pistol', 3)];
    case 'crew':
      return [makeSlot('smg', 3), makeSlot('pistol', 2)];
    case 'rifleman':
    default:
      return [makeSlot('rifle', 6), makeSlot('pistol', 2), makeSlot('shovel', 0)];
  }
}

export function createSoldier(opts: SpawnSoldierOptions): Soldier {
  const id = nextSoldierId++;
  const isPlayer = Boolean(opts.isPlayer);
  const namePool =
    opts.role === 'officer'
      ? opts.faction === 'allies'
        ? ALLY_OFFICER_NAMES
        : ENEMY_OFFICER_NAMES
      : opts.faction === 'allies'
      ? ALLY_NAMES
      : ENEMY_NAMES;
  const name = opts.name ?? (isPlayer ? '二等兵 · 你' : namePool[id % namePool.length]);
  const facing: 1 | -1 = opts.faction === 'allies' ? 1 : -1;

  const soldier: Soldier = {
    id,
    name,
    faction: opts.faction,
    role: opts.role,
    isPlayer,
    x: clamp(opts.x, 40, WORLD_WIDTH - 40),
    y: opts.y,
    vx: 0,
    vy: 0,
    facing,
    aimAngle: facing === 1 ? 0 : Math.PI,
    stance: 'stand',
    onGround: true,
    coyoteTimer: 0.1,
    platformId: null,
    dropThroughTimer: 0,

    hp: isPlayer ? 115 : 100,
    maxHp: isPlayer ? 115 : 100,
    blood: 100,
    bleedRate: 0,
    shock: 0,
    painFlash: 0,
    hitStunTimer: 0,
    alive: true,
    downed: false,
    downedTimer: 0,
    limbs: {
      headHp: 50,
      torsoHp: 90,
      leftArmIntact: true,
      rightArmIntact: true,
      leftLegIntact: true,
      rightLegIntact: true,
      leftLegInjured: false,
      rightLegInjured: false,
      leftArmInjured: false,
      rightArmInjured: false,
      helmetOn: true,
    },

    slots: buildLoadoutForRole(opts.role, isPlayer),
    activeSlot: 0,
    fireCooldown: 0,
    reloadTimer: 0,
    reloading: false,
    recoilAngle: 0,
    recoilBloom: 0,
    recoilKickVisual: 0,
    shotCounter: 0,
    peeking: false,
    peekBlend: 0,
    meleeCooldown: 0,
    meleeAnimTimer: 0,
    triggerHeldLastFrame: false,
    fragGrenades: isPlayer ? 2 : opts.role === 'assault' || opts.role === 'officer' ? 2 : 1,
    smokeGrenades: isPlayer ? 2 : opts.role === 'medic' || opts.role === 'officer' ? 3 : 1,
    bandages: isPlayer ? 3 : opts.role === 'medic' ? 9 : 2,

    bandageTimer: 0,
    healProgress: 0,
    healDuration: 2.2,
    healMode: 'none',
    healingTargetId: null,
    woundZones: {},
    dressedZones: {},
    digCooldown: 0,
    carryingCrateId: null,
    carryingSoldierId: null,
    carriedBySoldierId: null,
    inVehicleId: null,
    vehicleSeat: null,
    boarding: null,
    operatingNodeId: null,
    aiVisualCarry: 'none',

    gaitPhase: (id * 1.13) % (Math.PI * 2),
    gaitWeight: 0,
    leftFootWorld: { x: opts.x - 6, y: opts.y },
    rightFootWorld: { x: opts.x + 6, y: opts.y },
    leftFootPlant: { x: opts.x - 6, y: opts.y },
    rightFootPlant: { x: opts.x + 6, y: opts.y },
    leftFootLift: 0,
    rightFootLift: 0,
    activeSwingFoot: 'left',
    torsoLean: 0,
    climb: {
      active: false,
      progress: 0,
      duration: 0.28,
      startX: opts.x,
      startY: opts.y,
      targetX: opts.x,
      targetY: opts.y,
      dir: facing,
      rimPoint: { x: opts.x, y: opts.y },
      stepKind: 'step_up',
    },
    pose: createInitialPose(opts.x, opts.y),

    aiState: 'advance',
    squadId: opts.squadId ?? (opts.faction === 'allies' ? 1 : 101),
    squadRoleOffset: getRoleSquadOffset(opts.role, opts.faction),
    personality: (['rookie', 'steady', 'veteran', 'nervous'] as const)[
      id % 10 === 0 ? 3 : (id * 3) % 4
    ],
    idleGesture: 'none',
    idleGestureTimer: 0,
    idleGestureDuration: 2.0,
    idleCooldown: 2.5 + (id % 5) * 1.4,
    startleTimer: 0,
    pendingReplyText: '',
    pendingReplyTimer: 0,
    pendingReplyPriority: 1,
    morale: opts.role === 'officer' ? 100 : 82 + ((id * 11) % 18),
    recentLosses: 0,
    desertionState: 'normal',
    executionTargetId: null,
    aiTimer: 0.2 + (id % 5) * 0.15,
    aiTargetId: null,
    aiAnchorX: opts.x,
    aiBarkTimer: 2 + (id % 7),
    commandCompliance: 0.68 + ((id * 37) % 28) / 100,
    suppressSpotX: null,
    speechText: '',
    speechTimer: 0,
    speechPriority: 0,
    suppression: 0,
    mudLevel: 0.18,
    kills: 0,
    gearChecked: true,
  };

  updateSoldierSkeleton(soldier, {
    getTerrainY: () => opts.y,
    getTerrainSlope: () => 0,
    findSupportSurface: () => ({ y: opts.y, platformId: null }),
  } as unknown as BattlefieldTerrain, 0.016);

  return soldier;
}

export interface MovementIntent {
  moveX: number; // -1..1
  sprint: boolean;
  jumpPressed: boolean;
  dropDown: boolean;
}

/**
 * Steps physics, smooth terrain step-up, crater/trench climbing, bleeding,
 * recoil recovery, and articulated skeletal pose for any soldier.
 */
export function stepSoldierSimulation(
  soldier: Soldier,
  intent: MovementIntent,
  terrain: BattlefieldTerrain,
  dt: number,
  onBloodDrop?: (x: number, y: number, vx: number, vy: number) => void
): void {
  if (!soldier.alive) return;

  // Dramatic bleed-out collapse animation before final death & ragdoll transition
  if ((soldier.bleedCollapseTimer ?? 0) > 0) {
    soldier.speechTimer = Math.max(0, soldier.speechTimer - dt);
    soldier.vx *= 0.84;
    soldier.bleedCollapseTimer = Math.max(0, (soldier.bleedCollapseTimer ?? 0) - dt);
    if (Math.random() < dt * 4.5) {
      terrain.addBloodDecal(soldier.x + (Math.random() - 0.5) * 10, 4.5 + Math.random() * 3.5);
      if (onBloodDrop) {
        onBloodDrop(soldier.pose.chest.x, soldier.pose.chest.y, (Math.random() - 0.5) * 18, -6);
      }
    }
    updateSoldierSkeleton(soldier, terrain, dt);
    if (soldier.bleedCollapseTimer <= 0) {
      soldier.alive = false;
    }
    return;
  }

  // Timers & status decay
  soldier.fireCooldown = Math.max(0, soldier.fireCooldown - dt);
  soldier.digCooldown = Math.max(0, soldier.digCooldown - dt);
  soldier.meleeCooldown = Math.max(0, soldier.meleeCooldown - dt);
  soldier.meleeAnimTimer = Math.max(0, soldier.meleeAnimTimer - dt);
  soldier.painFlash = Math.max(0, soldier.painFlash - dt * 2.5);
  soldier.hitStunTimer = Math.max(0, soldier.hitStunTimer - dt);
  soldier.dropThroughTimer = Math.max(0, soldier.dropThroughTimer - dt);
  soldier.climbCooldown = Math.max(0, (soldier.climbCooldown ?? 0) - dt);
  soldier.suppression = Math.max(0, soldier.suppression - dt * 0.35);
  soldier.shock = Math.max(0, soldier.shock - dt * 0.18);
  soldier.startleTimer = Math.max(0, soldier.startleTimer - dt);
  soldier.lastCombatTimer = Math.max(0, (soldier.lastCombatTimer ?? 0) - dt);
  soldier.mourningTimer = Math.max(0, (soldier.mourningTimer ?? 0) - dt);
  soldier.idleCooldown = Math.max(0, soldier.idleCooldown - dt);
  if (soldier.idleGesture !== 'none') {
    soldier.idleGestureTimer += dt;
    if (soldier.idleGestureTimer >= soldier.idleGestureDuration) {
      soldier.idleGesture = 'none';
      soldier.idleGestureTimer = 0;
      soldier.idleCooldown = 4.5 + Math.random() * 6.5;
    }
  }
  soldier.recentLosses = Math.max(0, soldier.recentLosses - dt * 0.065);
  if (soldier.desertionState === 'normal' && soldier.recentLosses < 0.5) {
    soldier.morale = Math.min(100, soldier.morale + dt * 1.1);
  }
  soldier.speechTimer = Math.max(0, soldier.speechTimer - dt);
  soldier.recoilKickVisual = damp(soldier.recoilKickVisual, 0, 18, dt);

  // Recoil recovery scaled by posture stability
  const activeSlot = soldier.slots[soldier.activeSlot];
  const spec = activeSlot ? WEAPON_SPECS[activeSlot.weaponId] : WEAPON_SPECS.rifle;
  const stabilityMult =
    soldier.stance === 'prone'
      ? 1.55
      : soldier.stance === 'crouch'
      ? 1.32
      : 1.0;
  const armPenalty =
    soldier.limbs.leftArmInjured || soldier.limbs.rightArmInjured ? 0.65 : 1.0;
  const recovery = spec.recoilRecovery * stabilityMult * armPenalty;
  soldier.recoilAngle = damp(soldier.recoilAngle, 0, recovery * 1.15, dt);
  soldier.recoilBloom = Math.max(0, soldier.recoilBloom - spec.recoilRecovery * 0.028 * dt * stabilityMult);

  // Reload progression
  if (soldier.reloading && activeSlot) {
    const reloadSpeed = !soldier.limbs.leftArmIntact ? 0.55 : 1.0;
    soldier.reloadTimer -= dt * reloadSpeed;
    if (soldier.reloadTimer <= 0) {
      soldier.reloading = false;
      const needed = spec.magSize - activeSlot.magAmmo;
      const take = Math.min(needed, activeSlot.reserveAmmo);
      activeSlot.magAmmo += take;
      activeSlot.reserveAmmo -= take;
    }
  }

  // Bleeding & blood loss
  if (soldier.bleedRate > 0) {
    soldier.blood -= soldier.bleedRate * dt;
    if (Math.random() < dt * (0.4 + soldier.bleedRate * 0.2)) {
      terrain.addBloodDecal(soldier.x + (Math.random() - 0.5) * 6, 3 + Math.random() * 2.5);
      if (onBloodDrop) {
        onBloodDrop(soldier.pose.pelvis.x, soldier.pose.pelvis.y, (Math.random() - 0.5) * 20, -10);
      }
    }
    if (soldier.blood <= 0) {
      soldier.blood = 0;
      soldier.hp = 0;
      soldier.downed = true;
      soldier.stance = 'downed';
      soldier.climb.active = false;
      soldier.carryingCrateId = null;
      soldier.carryingSoldierId = null;
      soldier.healMode = 'none';
      soldier.healProgress = 0;
      soldier.bandageTimer = 0;
      soldier.healingTargetId = null;
      soldier.deathCause = 'bleed';
      soldier.deathReason = '失血过多';
      soldier.bleedCollapseTimer = 1.25;
      if (!soldier.isPlayer) {
        const lastLines = ['血……好冷……', '看不清了……', '妈妈……我想回家……', '撑不住了……'];
        soldier.speechText = lastLines[soldier.id % lastLines.length];
        soldier.speechTimer = 2.6;
        soldier.speechPriority = 4;
      }
      return;
    }
  }

  // First-aid multi-stage process (handled in worldSim when ally target exists, or self-aid here)
  if (soldier.healMode === 'self') {
    if (soldier.bandages <= 0 || soldier.hitStunTimer > 0.25) {
      soldier.healMode = 'none';
      soldier.healProgress = 0;
      soldier.bandageTimer = 0;
    } else {
      if (!soldier.downed && soldier.stance !== 'prone') {
        soldier.stance = 'crouch';
      }
      soldier.healProgress += dt / soldier.healDuration;
      soldier.bandageTimer = Math.max(0.01, soldier.healDuration * (1 - soldier.healProgress));
      if (soldier.healProgress >= 1) {
        completeFirstAid(soldier, soldier);
      }
    }
  }

  // If riding inside vehicle or carried by comrade, skip independent terrain physics
  if (soldier.inVehicleId !== null || soldier.carriedBySoldierId !== null) {
    return;
  }

  if (soldier.downed) {
    soldier.downedTimer += dt;
    soldier.stance = 'downed';
  }

  // Climb movement overrides horizontal walking cleanly
  if (soldier.climb.active) {
    const stillClimbing = updateClimbMovement(soldier, dt);
    updateSoldierSkeleton(soldier, terrain, dt);
    if (stillClimbing) return;
  }

  // Determine effective speed (weighted realistic gear pace instead of zippy arcade running!)
  let maxSpeed = 90;
  if (soldier.downed || !soldier.limbs.leftLegIntact || !soldier.limbs.rightLegIntact) {
    maxSpeed = 24;
  } else if (soldier.stance === 'prone') {
    maxSpeed = 36;
  } else if (soldier.stance === 'crouch') {
    maxSpeed = 62;
  } else if (intent.sprint && soldier.carryingCrateId === null && soldier.carryingSoldierId === null) {
    maxSpeed = 128;
  }

  if (spec.heavyWeapon) maxSpeed *= 0.88;
  if (soldier.carryingCrateId !== null) maxSpeed *= 0.72;
  if (soldier.carryingSoldierId !== null) maxSpeed *= 0.65;
  if (soldier.limbs.leftLegInjured || soldier.limbs.rightLegInjured) maxSpeed *= 0.62;
  if (soldier.blood < 22) maxSpeed *= clamp(soldier.blood / 22, 0.35, 1);
  if (soldier.hitStunTimer > 0) maxSpeed *= 0.35;
  // Subtle uphill weight drag (moving up a slope slows heavily equipped infantry)
  const travelSign = Math.sign(intent.moveX || soldier.vx || 1);
  const dirSlope = terrain.getTerrainSlope(soldier.x, 12) * travelSign;
  if (dirSlope < -0.08) {
    maxSpeed *= clamp(1 + dirSlope * 0.42, 0.72, 1);
  }

  // Barbed wire slowdown
  for (const obs of terrain.obstacles) {
    if (obs.kind === 'wire' && Math.abs(soldier.x - obs.x) < obs.width * 0.55 && Math.abs(soldier.y - obs.y) < 28) {
      maxSpeed *= 0.44;
      break;
    }
  }

  // Direct terrain walking: no auto-climb/scramble state on trench or crater walls
  // (steep trench lips & craters are walked up smoothly via continuous ground snapping!)

  // Horizontal acceleration & friction
  const targetVx = intent.moveX * maxSpeed;
  const accel = soldier.onGround ? 18 : 7.5;
  soldier.vx = damp(soldier.vx, targetVx, accel, dt);

  if (intent.dropDown && soldier.platformId !== null) {
    soldier.dropThroughTimer = 0.28;
    soldier.onGround = false;
  }

  // Coyote time & jump
  if (soldier.onGround) {
    soldier.coyoteTimer = 0.11;
  } else {
    soldier.coyoteTimer = Math.max(0, soldier.coyoteTimer - dt);
  }

  if (
    intent.jumpPressed &&
    soldier.coyoteTimer > 0 &&
    !soldier.downed &&
    soldier.carryingSoldierId === null
  ) {
    if (soldier.stance === 'prone' || soldier.stance === 'crouch') {
      soldier.stance = 'stand';
    }
    const jumpPower = soldier.carryingCrateId !== null ? 360 : 440;
    soldier.vy = -jumpPower;
    soldier.onGround = false;
    soldier.coyoteTimer = 0;
  }

  // Gravity & integration
  soldier.vy += GRAVITY * dt;
  soldier.x = clamp(soldier.x + soldier.vx * dt, 24, WORLD_WIDTH - 24);
  soldier.y += soldier.vy * dt;

  // Ground & platform resolution (continuous slope magnet prevents 1-frame airborne flicker & vertical jitter)
  const dropThrough = soldier.dropThroughTimer > 0;
  const surf = terrain.findSupportSurface(soldier.x, soldier.y, dropThrough, 14);
  const wasOnGround = soldier.onGround;
  if (soldier.vy >= 0 && soldier.y >= surf.y - 4) {
    if (soldier.y <= surf.y + 24 || surf.platformId === null) {
      soldier.y = surf.y;
      soldier.vy = 0;
      soldier.onGround = true;
      soldier.platformId = surf.platformId;
    }
  } else if (wasOnGround && !intent.jumpPressed && !dropThrough && soldier.vy >= 0) {
    // Magnet smoothly onto steep descending crater lips & hills up to 26px below current foot height
    const downSurf = terrain.findSupportSurface(soldier.x, soldier.y + 24, dropThrough, 14);
    const dropGap = downSurf.y - soldier.y;
    if (dropGap >= -6 && dropGap <= 26) {
      soldier.y = downSurf.y;
      soldier.vy = 0;
      soldier.onGround = true;
      soldier.platformId = downSurf.platformId;
    } else {
      soldier.onGround = false;
      soldier.platformId = null;
    }
  } else {
    soldier.onGround = false;
  }

  // Smooth visual foot baseline on ground slopes, but lock tightly during jumps and active trench climbs
  if (soldier.visualY === undefined || !soldier.onGround || soldier.climb.active || Math.abs(soldier.y - soldier.visualY) > 38) {
    soldier.visualY = soldier.y;
  } else {
    soldier.visualY = damp(soldier.visualY, soldier.y, 32, dt);
  }

  // Accumulate mud visually on boots/uniform in muddy craters
  const mudSample = terrain.mudDepth[Math.floor(clamp(soldier.x / 6, 0, terrain.sampleCount - 1))] ?? 0.2;
  if (soldier.stance === 'prone' || soldier.downed) {
    soldier.mudLevel = Math.min(1, soldier.mudLevel + dt * 0.08 * mudSample);
  } else if (Math.abs(soldier.vx) > 20 && soldier.onGround) {
    soldier.mudLevel = Math.min(0.8, soldier.mudLevel + dt * 0.015 * mudSample);
  }

  // Keep facing synced with aim unless treating an ally or casually chatting face-to-face
  const chattingStill = soldier.speechTimer > 0 && soldier.speechPriority <= 2 && Math.abs(soldier.vx) < 12;
  if (soldier.healMode !== 'ally' && !chattingStill) {
    const aimCos = Math.cos(soldier.aimAngle);
    if (Math.abs(aimCos) > 0.08) {
      soldier.facing = aimCos >= 0 ? 1 : -1;
    }
  }

  updateSoldierSkeleton(soldier, terrain, dt);
}

/**
 * Completes a full first-aid procedure: consumes 1 bandage from medic/soldier,
 * dresses wounded limbs, stops bleeding, and stabilizes downed status.
 */
export function completeFirstAid(healer: Soldier, patient: Soldier): void {
  if (healer.bandages > 0) {
    healer.bandages -= 1;
  }
  healer.healMode = 'none';
  healer.healProgress = 0;
  healer.bandageTimer = 0;
  healer.healingTargetId = null;

  patient.bleedRate = 0;
  patient.hp = Math.min(patient.maxHp, patient.hp + (healer.id === patient.id ? 38 : 54));
  patient.blood = Math.min(100, patient.blood + 32);

  // Convert active bleeding wounds into dressed white bandages
  for (const z of ['torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
    if ((patient.woundZones[z] ?? 0) > 0) {
      patient.dressedZones[z] = true;
      patient.woundZones[z] = 0;
    }
  }
  if (patient.limbs.leftLegInjured) patient.dressedZones.leftLeg = true;
  if (patient.limbs.rightLegInjured) patient.dressedZones.rightLeg = true;
  if (patient.limbs.leftArmInjured) patient.dressedZones.leftArm = true;
  if (patient.limbs.rightArmInjured) patient.dressedZones.rightArm = true;

  patient.limbs.leftLegInjured = false;
  patient.limbs.rightLegInjured = false;
  patient.limbs.leftArmInjured = false;
  patient.limbs.rightArmInjured = false;
  patient.downed = false;
  if (patient.stance === 'downed') {
    patient.stance = 'crouch';
  }
}
