import { WEAPON_SPECS, WORLD_WIDTH } from '../core/constants';
import { clamp, lerpAngle } from '../core/math';
import type {
  ActiveCommandOrder,
  ArtilleryStrike,
  BattlefieldMine,
  CommandOrderType,
  Drone,
  FrontlineNode,
  Grenade,
  MapTheme,
  Soldier,
  Vehicle,
} from '../core/types';
import type { MovementIntent } from '../entities/soldier';
import type { BattlefieldTerrain } from '../world/terrain';
import {
  DESERTER_FLEE_LINES,
  DYING_PLEAS_ALLIES,
  DYING_PLEAS_ENEMIES,
  MED_RESCUE_LINES,
  MG_NEST_LINES,
  MORTAR_WARNINGS,
  OFFICER_EXECUTE_LINES,
  OFFICER_WARNING_LINES,
  SURRENDER_LINES,
} from './dialogueBank';
import { sharedDialogueRouter } from './dialogueRouter';

export interface AIDecision {
  intent: MovementIntent;
  firePressed: boolean;
  fireHeld: boolean;
  throwFrag: boolean;
  throwSmoke: boolean;
  digTrench: boolean;
  healSelf: boolean;
  healTargetId: number | null;
  boardVehicleId: number | null;
  exitVehicle: boolean;
  issuedOrder?: ActiveCommandOrder;
  executionTargetId?: number | null;
  acceptedSurrenderId?: number | null;
}

export function saySoldierLine(
  soldier: Soldier,
  text: string,
  duration = 2.6,
  priority = 1
): void {
  if (soldier.speechTimer > 0 && soldier.speechPriority > priority) return;
  soldier.speechText = text;
  soldier.speechTimer = duration;
  soldier.speechPriority = priority;
}

function pickLine(lines: string[], seed: number): string {
  return lines[Math.abs(seed) % lines.length];
}

function pickIdleGesture(soldier: Soldier): Soldier['idleGesture'] {
  if (soldier.role === 'officer' && Math.random() < 0.42) {
    return 'binoculars';
  }
  const r = Math.random();
  switch (soldier.personality) {
    case 'veteran':
      if (r < 0.3) return 'smoke_ember';
      if (r < 0.48) return 'sharpen_shovel';
      if (r < 0.66) return 'load_ammo';
      if (r < 0.84) return 'check_rifle';
      return 'shake_helmet';
    case 'rookie':
      if (r < 0.24) return 'adjust_helmet';
      if (r < 0.44) return 'write_letter';
      if (r < 0.64) return 'look_around';
      if (r < 0.82) return 'load_ammo';
      return 'warm_hands';
    case 'nervous':
      if (r < 0.3) return 'look_around';
      if (r < 0.5) return 'smoke_ember';
      if (r < 0.68) return 'write_letter';
      if (r < 0.84) return 'shake_helmet';
      return 'check_rifle';
    case 'steady':
    default:
      if (r < 0.24) return 'smoke_ember';
      if (r < 0.42) return 'write_letter';
      if (r < 0.6) return 'sharpen_shovel';
      if (r < 0.78) return 'load_ammo';
      if (r < 0.9) return 'warm_hands';
      return 'check_rifle';
  }
}

function cancelIdleGesture(soldier: Soldier, cooldownSec = 6.5): void {
  if (soldier.idleGesture === 'none') return;
  soldier.idleGesture = 'none';
  soldier.idleGestureTimer = 0;
  soldier.idleCooldown = Math.max(soldier.idleCooldown, cooldownSec);
}

function tryTriggerIdleLife(
  soldier: Soldier,
  allSoldiers: Soldier[],
  inVehicle: boolean,
  isCalm: boolean,
  mapTheme: MapTheme = 'rain',
  isDefense = false
): void {
  // Never chat casually or light a cigarette during active firefights / shelling!
  if (!isCalm) {
    if (soldier.idleGesture === 'smoke_ember') {
      cancelIdleGesture(soldier, 6.5);
    }
    return;
  }

  // Deliver pending conversational reply to a buddy
  if (soldier.pendingReplyTimer > 0 && soldier.pendingReplyText) {
    return; // Handled smoothly in timer tick below
  }

  // Initiate natural 2-person conversation occasionally when genuinely calm
  if (soldier.aiBarkTimer <= 0 && Math.random() < 0.036) {
    let buddy: Soldier | undefined;
    for (let i = 0; i < allSoldiers.length; i++) {
      const b = allSoldiers[i];
      if (
        b.alive &&
        !b.isPlayer &&
        !b.downed &&
        b.id !== soldier.id &&
        b.faction === soldier.faction &&
        b.desertionState === 'normal' &&
        (inVehicle ? b.inVehicleId === soldier.inVehicleId : b.inVehicleId === null && Math.abs(b.x - soldier.x) < 145) &&
        b.speechTimer <= 0 &&
        !b.pendingReplyText
      ) {
        buddy = b;
        break;
      }
    }
    if (buddy) {
      const pair = sharedDialogueRouter.drawChatPair({
        theme: mapTheme,
        inVehicle,
        faction: soldier.faction,
        x: soldier.x,
        isDefense,
      });
      saySoldierLine(soldier, pair[0], 3.3, 1);
      buddy.pendingReplyText = pair[1];
      buddy.pendingReplyTimer = 2.6;
      buddy.pendingReplyPriority = 1;
      soldier.aiBarkTimer = 11 + Math.random() * 8;
      buddy.aiBarkTimer = 11 + Math.random() * 8;
      soldier.chatPartnerId = buddy.id;
      buddy.chatPartnerId = soldier.id;
      // If they're talking about cigarettes, only light up if stationary, genuinely idle & off cooldown!
      if (!inVehicle && pair[0].includes('烟')) {
        const canLightSelf =
          soldier.idleGesture === 'none' &&
          soldier.idleCooldown <= 0 &&
          Math.abs(soldier.vx) < 12 &&
          !soldier.reloading &&
          soldier.fireCooldown <= 0;
        const canLightBuddy =
          buddy.idleGesture === 'none' &&
          buddy.idleCooldown <= 0 &&
          Math.abs(buddy.vx) < 12 &&
          !buddy.reloading &&
          buddy.fireCooldown <= 0 &&
          buddy.suppression < 0.04 &&
          (buddy.lastCombatTimer ?? 0) <= 0;
        if (canLightSelf) {
          soldier.idleGesture = 'smoke_ember';
          soldier.idleGestureTimer = 0;
          soldier.idleGestureDuration = 5.4;
        }
        if (canLightBuddy) {
          buddy.idleGesture = 'smoke_ember';
          buddy.idleGestureTimer = 0;
          buddy.idleGestureDuration = 5.2;
        }
      }
    }
  }

  // Physical micro-habit when standing/crouching calmly outside vehicle
  if (!inVehicle && soldier.idleGesture === 'none' && soldier.idleCooldown <= 0 && Math.abs(soldier.vx) < 12) {
    soldier.idleGesture = pickIdleGesture(soldier);
    soldier.idleGestureTimer = 0;
    soldier.idleGestureDuration =
      soldier.idleGesture === 'smoke_ember'
        ? 4.8
        : soldier.idleGesture === 'write_letter'
        ? 4.6
        : soldier.idleGesture === 'sharpen_shovel'
        ? 3.8
        : soldier.idleGesture === 'binoculars' || soldier.idleGesture === 'load_ammo'
        ? 3.2
        : 2.1 + Math.random() * 0.8;
  }
}
function computeSquadAnchorX(soldier: Soldier, allSoldiers: Soldier[]): number | null {
  let count = 0;
  let sum = 0;
  for (let i = 0; i < allSoldiers.length; i++) {
    const m = allSoldiers[i];
    if (
      !m.alive ||
      m.downed ||
      m.desertionState !== 'normal' ||
      m.faction !== soldier.faction ||
      m.squadId !== soldier.squadId ||
      m.inVehicleId !== null
    ) {
      continue;
    }
    if (m.role === 'officer' || m.isPlayer) return m.x;
    sum += m.x;
    count++;
  }
  return count > 1 ? sum / count : null;
}

export function evaluateMoraleBreak(
  soldier: Soldier,
  allSoldiers: Soldier[]
): void {
  if (
    soldier.isPlayer ||
    soldier.role === 'officer' ||
    soldier.downed ||
    soldier.desertionState !== 'normal'
  ) {
    return;
  }
  // Roughly 1 in 10 soldiers (plus 'nervous' personalities) are mentally fragile and break easily under fire!
  const isWeakWilled = soldier.id % 10 === 0 || soldier.personality === 'nervous';
  const panicThreshold = isWeakWilled ? 56 : 24;
  const panicTriggered = isWeakWilled
    ? soldier.suppression > 0.52 || soldier.morale <= panicThreshold || soldier.recentLosses >= 2
    : soldier.morale <= panicThreshold && soldier.recentLosses >= 2;

  if (panicTriggered) {
    // Weak-willed soldiers break almost always under heavy stress; others ~30%
    if (isWeakWilled || (soldier.id * 17) % 10 < 3) {
      const closeHostile = allSoldiers.some(
        (e) =>
          e.alive &&
          e.faction !== soldier.faction &&
          !e.downed &&
          Math.abs(e.x - soldier.x) < 240
      );
      if (closeHostile) {
        soldier.desertionState = 'surrendered';
        soldier.stance = 'crouch';
        saySoldierLine(
          soldier,
          pickLine(SURRENDER_LINES, soldier.id),
          3.6,
          4
        );
      } else {
        soldier.desertionState = 'fleeing';
        soldier.stance = 'stand';
        saySoldierLine(
          soldier,
          pickLine(DESERTER_FLEE_LINES, soldier.id),
          3.6,
          4
        );
      }
    } else {
      // Grits teeth and resists panic
      soldier.morale = 34;
    }
  }
}
const muzzleLosCache = new WeakMap<
  Soldier,
  { framesLeft: number; ok: boolean; mx: number; my: number; tx: number; ty: number }
>();

function hasClearMuzzleLine(
  soldier: Soldier,
  targetX: number,
  targetY: number,
  terrain: BattlefieldTerrain,
  vehicles: Vehicle[]
): boolean {
  const mx = soldier.pose.muzzlePos.x;
  const my = soldier.pose.muzzlePos.y;
  const dx = targetX - mx;
  const dy = targetY - my;
  const totalDist = Math.hypot(dx, dy);
  if (totalDist < 12) return true;

  // Reuse recent LOS result for 2 frames while moving/reloading/cooling down (always fresh right before firing!)
  const cached = muzzleLosCache.get(soldier);
  if (
    cached &&
    cached.framesLeft > 0 &&
    soldier.fireCooldown > 0.05 &&
    Math.abs(cached.mx - mx) < 16 &&
    Math.abs(cached.my - my) < 12 &&
    Math.abs(cached.tx - targetX) < 18 &&
    Math.abs(cached.ty - targetY) < 16
  ) {
    cached.framesLeft--;
    return cached.ok;
  }

  // Single full-segment terrain raycast (covers immediate parapet/rim exit & full LOS in one pass!)
  if (terrain.raycastTerrain(mx, my, targetX, targetY)) {
    muzzleLosCache.set(soldier, { framesLeft: 2, ok: false, mx, my, tx: targetX, ty: targetY });
    return false;
  }

  // 3. Check nearby obstacles (sandbags / wrecks) & friendly armored vehicles in front of barrel
  const dir = Math.sign(dx) || soldier.facing;
  for (const obs of terrain.obstacles) {
    if (obs.hp <= 0 || obs.kind === 'wire' || obs.kind === 'tree_stump') continue;
    const relX = (obs.x - mx) * dir;
    if (relX > -6 && relX < Math.min(totalDist, 120)) {
      const topY = obs.y - obs.height;
      const lineYAtObs = my + (dy / totalDist) * Math.max(0, obs.x - mx) * dir;
      if (lineYAtObs >= topY + 2 && lineYAtObs <= obs.y + 4) {
        muzzleLosCache.set(soldier, { framesLeft: 2, ok: false, mx, my, tx: targetX, ty: targetY });
        return false;
      }
    }
  }

  for (const v of vehicles) {
    if (v.destroyed || v.faction !== soldier.faction) continue;
    const relX = (v.x - mx) * dir;
    if (relX > 0 && relX < totalDist && Math.abs(v.x - mx) < v.width * 0.55) {
      if (my > v.y - v.height && my < v.y + 8) {
        muzzleLosCache.set(soldier, { framesLeft: 2, ok: false, mx, my, tx: targetX, ty: targetY });
        return false;
      }
    }
  }

  muzzleLosCache.set(soldier, { framesLeft: 2, ok: true, mx, my, tx: targetX, ty: targetY });
  return true;
}
function findNearbyCoverX(terrain: BattlefieldTerrain, x: number, searchRadius: number): number | null {
  let bestX: number | null = null;
  let bestDepth = 14;
  for (let probe = x - searchRadius; probe <= x + searchRadius; probe += 24) {
    if (probe < 80 || probe > WORLD_WIDTH - 80) continue;
    const d = terrain.getCoverDepth(probe);
    if (d > bestDepth) {
      bestDepth = d;
      bestX = probe;
    }
  }
  return bestX;
}

function findNearbyHighVantageX(terrain: BattlefieldTerrain, x: number, searchRadius: number): number | null {
  let bestX: number | null = null;
  let bestY = terrain.getTerrainY(x) - 18;
  for (const p of terrain.platforms) {
    if (p.kind === 'ruin_floor' || p.kind === 'bunker_roof') {
      const cx = (p.x1 + p.x2) * 0.5;
      if (Math.abs(cx - x) <= searchRadius && p.y < bestY) {
        bestY = p.y;
        bestX = cx;
      }
    }
  }
  return bestX;
}

/**
 * Evaluates tactical situation around an Officer and issues dynamic battlefield orders.
 */
// Faction-wide AI smoke cooldown so trenches never turn into endless white fog banks!
const lastAiSmokeMs: Record<'allies' | 'enemies', number> = { allies: 0, enemies: 0 };
// Prevent soldiers who just exited a vehicle from immediately climbing back in
const lastDismountMs = new Map<number, number>();
function canAiBoardAgain(soldierId: number): boolean {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return now - (lastDismountMs.get(soldierId) ?? -999999) > 9000;
}
function markAiDismounted(soldierId: number): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  lastDismountMs.set(soldierId, now);
}
function canAiThrowSmoke(faction: 'allies' | 'enemies'): boolean {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  return now - lastAiSmokeMs[faction] > 22000;
}
function markAiSmokeThrown(faction: 'allies' | 'enemies'): void {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  lastAiSmokeMs[faction] = now;
}

function evaluateOfficerOrder(
  officer: Soldier,
  allSoldiers: Soldier[],
  vehicles: Vehicle[],
  artillery: ArtilleryStrike[],
  frontlineX: number,
  currentOrder: ActiveCommandOrder | null,
  battlePhase: 'clash' | 'lull' = 'clash'
): ActiveCommandOrder | null {
  if (currentOrder && currentOrder.issuerId === officer.id && currentOrder.timer > 2.5) {
    return null; // Let existing order play out unless expired
  }

  let nearAllies = 0;
  let nearDowned = 0;
  let nearEnemies = 0;
  let hasFriendlyAT = false;
  let hasFriendlyArmor = false;
  let enemyArmorThreat = false;

  for (const s of allSoldiers) {
    if (!s.alive || Math.abs(s.x - officer.x) > 760) continue;
    if (s.faction === officer.faction) {
      if (s.downed) nearDowned++;
      else {
        nearAllies++;
        if (s.role === 'at_specialist') hasFriendlyAT = true;
      }
    } else if (!s.downed) {
      nearEnemies++;
    }
  }

  for (const v of vehicles) {
    if (v.destroyed || v.immobilized || Math.abs(v.x - officer.x) > 850) continue;
    if (v.faction === officer.faction) hasFriendlyArmor = true;
    else if (v.kind === 'tank') enemyArmorThreat = true;
  }

  const barrageClose = artillery.some((a) => Math.abs(a.x - officer.x) < 320);
  const advanceDir: 1 | -1 = officer.faction === 'allies' ? 1 : -1;

  let order: CommandOrderType = 'hold';
  let targetX = officer.x;

  if (barrageClose) {
    order = 'hold';
    targetX = officer.x;
  } else if (
    (enemyArmorThreat && !hasFriendlyArmor && !hasFriendlyAT) ||
    (nearEnemies >= 3 && nearAllies <= Math.max(1, Math.floor(nearEnemies * 0.52)))
  ) {
    order = 'retreat';
    targetX = clamp(officer.x - advanceDir * 520, 700, WORLD_WIDTH - 400);
  } else if (nearDowned >= 2 && nearAllies >= 2) {
    order = 'regroup';
    targetX = officer.x - advanceDir * 90;
  } else if (
    battlePhase === 'lull' ||
    nearEnemies === 0 ||
    ((officer.id + Math.floor(Date.now() / 30000)) % 3 !== 0 && !hasFriendlyArmor)
  ) {
    // During trench lulls or with no active enemies in sight, hold cover quietly — NEVER scream charge!
    order = 'hold';
    targetX = officer.x;
  } else if ((hasFriendlyArmor || nearAllies >= nearEnemies + 1) && nearAllies >= 2 && nearEnemies > 0) {
    order = 'charge';
    targetX = clamp(frontlineX + advanceDir * 360, 1200, WORLD_WIDTH - 320);
  } else {
    order = 'hold';
    targetX = officer.x;
  }

  return {
    faction: officer.faction,
    issuerId: officer.id,
    order,
    originX: officer.x,
    targetX,
    timer: order === 'hold' ? 24.5 : 13.5,
  };
}

/**
 * Autonomous, role-differentiated tactical AI with emergency instincts,
 * officer command hierarchy, and human battlefield dialogue.
 */
export function computeSoldierAI(
  soldier: Soldier,
  allSoldiers: Soldier[],
  vehicles: Vehicle[],
  drones: Drone[],
  grenades: Grenade[],
  artillery: ArtilleryStrike[],
  nodes: FrontlineNode[],
  terrain: BattlefieldTerrain,
  frontlineX: number,
  activeOrder: ActiveCommandOrder | null,
  dt: number,
  battlePhase: 'clash' | 'lull' = 'lull',
  ragdolls: Array<{ faction: Soldier['faction']; isSeveredPart: boolean; nodes: Array<{ x: number; y: number }> }> = [],
  mines: BattlefieldMine[] = [],
  mgReloadTimer?: Map<number, number>,
  mapTheme: MapTheme = 'rain',
  isDefense = false
): AIDecision {
  const decision: AIDecision = {
    intent: { moveX: 0, sprint: false, jumpPressed: false, dropDown: false },
    firePressed: false,
    fireHeld: false,
    throwFrag: false,
    throwSmoke: false,
    digTrench: false,
    healSelf: false,
    healTargetId: null,
    boardVehicleId: null,
    exitVehicle: false,
  };

  if (!soldier.alive) return decision;
  soldier.aiTimer -= dt;
  soldier.aiBarkTimer -= dt;

  // Tick pending 2-person conversation reply
  if (soldier.pendingReplyTimer > 0) {
    soldier.pendingReplyTimer -= dt;
    if (soldier.pendingReplyTimer <= 0 && soldier.pendingReplyText) {
      saySoldierLine(soldier, soldier.pendingReplyText, 2.7, soldier.pendingReplyPriority);
      soldier.pendingReplyText = '';
    }
  }

  const tickSeed = Math.floor(soldier.id * 17 + soldier.aiTimer * 100 + soldier.x);

  // Strict, realistic out-of-combat check: NEVER smoke or chat right after gunfire, blasts, or beside bleeding comrades!
  // Hysteresis on calm disengagement: strict threshold to START idling/smoking, wider tolerance to KEEP it!
  const hasActiveIdle = soldier.idleGesture !== 'none';
  const hostileNear = allSoldiers.some(
    (e) => e.alive && e.faction !== soldier.faction && Math.abs(e.x - soldier.x) < (hasActiveIdle ? 900 : 1080)
  );
  const shellNear = artillery.some((a) => Math.abs(a.x - soldier.x) < (hasActiveIdle ? 840 : 960));
  const fragNear = grenades.some((g) => !g.detonated && g.kind === 'frag' && Math.abs(g.x - soldier.x) < 380);
  const woundedNear = allSoldiers.some(
    (a) => a.alive && a.faction === soldier.faction && a.downed && Math.abs(a.x - soldier.x) < 180
  );
  const isCalm =
    !hostileNear &&
    !shellNear &&
    !fragNear &&
    !woundedNear &&
    (soldier.lastCombatTimer ?? 0) <= 0 &&
    soldier.suppression < (hasActiveIdle ? 0.12 : 0.04) &&
    soldier.bleedRate < 0.25 &&
    !soldier.downed &&
    !soldier.reloading &&
    !soldier.climb.active &&
    soldier.desertionState === 'normal' &&
    soldier.fireCooldown <= 0 &&
    (soldier.x < 13200 || battlePhase === 'lull');
  if (!isCalm && hasActiveIdle) {
    cancelIdleGesture(soldier, 6.5);
  }
  soldier.executionTargetId = null;

  // 0. Check severe-casualty morale collapse (deserters / surrendered / captured POWs)
  evaluateMoraleBreak(soldier, allSoldiers);
  if (soldier.desertionState === 'captured') {
    const captorFaction = soldier.capturedByFaction ?? (soldier.faction === 'allies' ? 'enemies' : 'allies');
    const marchDir: 1 | -1 = captorFaction === 'allies' ? -1 : 1;
    soldier.stance = 'stand';
    soldier.facing = marchDir;
    soldier.aimAngle = marchDir === 1 ? 0 : Math.PI;
    decision.intent.moveX = marchDir * 0.52;
    if (soldier.aiBarkTimer <= 0) {
      soldier.aiBarkTimer = 7.5;
      const powLines = ['别开枪，我跟你走……', '谢谢不杀之恩……', '我老实跟着走……'];
      saySoldierLine(soldier, powLines[soldier.id % powLines.length], 2.4, 3);
    }
    if (soldier.x < 280 || soldier.x > WORLD_WIDTH - 280) {
      soldier.alive = false;
    }
    return decision;
  }
  if (soldier.desertionState === 'surrendered') {
    soldier.surrenderTimer = (soldier.surrenderTimer ?? 0) + dt;
    // Kneel trembling initially; during calm lull after ~14s, slowly shuffle backward out of the battlefield
    if (isCalm && soldier.surrenderTimer > 14) {
      const retreatDir: 1 | -1 = soldier.faction === 'allies' ? -1 : 1;
      soldier.stance = 'stand';
      soldier.facing = retreatDir;
      decision.intent.moveX = retreatDir * 0.42;
      if (soldier.x < 260 || soldier.x > WORLD_WIDTH - 260) {
        soldier.alive = false;
      }
    } else {
      soldier.stance = 'crouch';
    }
    if (soldier.aiBarkTimer <= 0) {
      soldier.aiBarkTimer = 5.5;
      saySoldierLine(soldier, pickLine(SURRENDER_LINES, soldier.id + 3), 2.6, 4);
    }
    return decision;
  }
  if (soldier.desertionState === 'fleeing') {
    const fleeDir: 1 | -1 = soldier.faction === 'allies' ? -1 : 1;
    soldier.stance = 'stand';
    soldier.facing = fleeDir;
    soldier.aimAngle = fleeDir === 1 ? 0 : Math.PI;
    decision.intent.moveX = fleeDir;
    decision.intent.sprint = true;
    if (soldier.aiBarkTimer <= 0) {
      soldier.aiBarkTimer = 4.0;
      saySoldierLine(soldier, pickLine(DESERTER_FLEE_LINES, soldier.id + 2), 2.4, 4);
    }
    return decision;
  }

  // 0b. Collapsing from fatal blood loss: stop acting completely
  if ((soldier.bleedCollapseTimer ?? 0) > 0) {
    return decision;
  }

  // 1. Downed soldier: crawls weakly toward friendly rear & cries realistic dying/wounded pleas
  if (soldier.downed) {
    const dirToSafe = soldier.faction === 'allies' ? -1 : 1;
    decision.intent.moveX = dirToSafe * 0.45;
    if (soldier.aiBarkTimer <= 0) {
      soldier.aiBarkTimer = 4.5 + Math.random() * 4.5;
      const pool = soldier.faction === 'allies' ? DYING_PLEAS_ALLIES : DYING_PLEAS_ENEMIES;
      saySoldierLine(soldier, pickLine(pool, soldier.id + Math.floor(soldier.downedTimer)), 2.8, 3);
    }
    return decision;
  }

  // 2. Continue active first-aid treatment without interrupting unless emergency grenade lands right at feet!
  const nearbyFrag = grenades.find(
    (g) => !g.detonated && g.kind === 'frag' && Math.abs(g.x - soldier.x) < 130 && Math.abs(g.y - soldier.y) < 85
  );
  if (nearbyFrag) {
    // Emergency instinct overrides prone/MG/bandaging!
    soldier.healMode = 'none';
    soldier.healProgress = 0;
    soldier.bandageTimer = 0;
    soldier.healingTargetId = null;
    soldier.stance = 'stand';
    const awayDir = soldier.x >= nearbyFrag.x ? 1 : -1;
    decision.intent.moveX = awayDir;
    decision.intent.sprint = true;
    if (Math.abs(soldier.x - nearbyFrag.x) < 60 && soldier.onGround) {
      decision.intent.jumpPressed = true;
    }
    saySoldierLine(soldier, '手雷！快散开！', 1.8, 4);
    return decision;
  }

  if (soldier.healMode !== 'none') {
    soldier.stance = 'crouch';
    return decision;
  }

  // Emergency reaction to incoming artillery whistle directly overhead!
  const incomingShell = artillery.find(
    (a) => a.warningTimer < 1.35 && Math.abs(a.x - soldier.x) < 120
  );
  if (incomingShell) {
    const coverX = findNearbyCoverX(terrain, soldier.x, 120);
    if (coverX !== null && Math.abs(coverX - soldier.x) > 22) {
      decision.intent.moveX = Math.sign(coverX - soldier.x);
      decision.intent.sprint = true;
      soldier.stance = 'stand';
    } else {
      soldier.stance = 'prone';
    }
    if (soldier.aiBarkTimer <= 0) {
      soldier.aiBarkTimer = 4.0;
      saySoldierLine(soldier, pickLine(MORTAR_WARNINGS, tickSeed), 2.1, 4);
    }
    return decision;
  }

  // 3. Self-bandage if heavily bleeding and carrying bandages
  if (soldier.bleedRate > 1.8 && soldier.bandages > 0) {
    soldier.stance = 'crouch';
    decision.healSelf = true;
    saySoldierLine(soldier, '先止住血……', 1.9, 2);
    return decision;
  }

  // 4. Riding inside IFV / Tank (shelter safely from shells & heavy fire; dismount cleanly when needed!)
  if (soldier.inVehicleId !== null) {
    const v = vehicles.find((veh) => veh.id === soldier.inVehicleId);
    if (!v || v.destroyed || v.immobilized) {
      markAiDismounted(soldier.id);
      decision.exitVehicle = true;
      return decision;
    }
    const enemyClose = allSoldiers.some(
      (o) =>
        o.alive &&
        o.faction !== soldier.faction &&
        !o.downed &&
        o.desertionState === 'normal' &&
        Math.abs(o.x - v.x) < 340
    );
    const atFrontStopped =
      Math.abs(v.vx) < 18 &&
      (soldier.faction === 'allies' ? v.x > frontlineX - 750 : v.x < frontlineX + 750);
    const safeToLeave = !shellNear && soldier.hp >= 60 && soldier.suppression < 0.35;
    if ((enemyClose && Math.abs(v.vx) < 28) || (atFrontStopped && battlePhase === 'clash' && safeToLeave)) {
      markAiDismounted(soldier.id);
      decision.exitVehicle = true;
    } else {
      tryTriggerIdleLife(soldier, allSoldiers, true, isCalm, mapTheme, isDefense);
    }
    return decision;
  }

  // Staging base calm prep: EVERY base teammate visibly prepares with fuel cans, shell crates, medkits & checks!
  const inBase = soldier.faction === 'allies' && soldier.x < 3180;
  let playerUnit: Soldier | undefined;
  for (let i = 0; i < allSoldiers.length; i++) {
    if (allSoldiers[i].isPlayer && allSoldiers[i].alive) {
      playerUnit = allSoldiers[i];
      break;
    }
  }
  const convoyDeparted = Boolean(
    vehicles.some((v) => v.faction === 'allies' && v.kind === 'ifv' && !v.destroyed && (v.x > 2900 || v.passengerIds.some((pid) => pid === playerUnit?.id))) ||
      (playerUnit && playerUnit.x > 2900)
  );

  if (inBase && !convoyDeparted && !hostileNear) {
    const tSec = (typeof performance !== 'undefined' ? performance.now() : 0) * 0.001;
    if (soldier.role === 'officer') {
      const ox = 1960 + Math.sin(tSec * 0.45) * 90;
      if (Math.abs(ox - soldier.x) > 16) {
        decision.intent.moveX = Math.sign(ox - soldier.x);
      } else {
        soldier.facing = -1;
        soldier.aimAngle = Math.PI;
        tryTriggerIdleLife(soldier, allSoldiers, false, true, mapTheme, isDefense);
      }
      soldier.aiVisualCarry = 'none';
    } else if (soldier.role === 'mg_gunner') {
      // Shuttles red fuel jerrycans between Fuel Depot and IFV!
      const phase = ((tSec * 0.09) % 1);
      const goalX = phase < 0.5 ? 2020 : 1260;
      const dx = goalX - soldier.x;
      if (Math.abs(dx) > 20) {
        soldier.aiVisualCarry = phase < 0.48 ? 'fuel' : 'none';
        decision.intent.moveX = Math.sign(dx);
        soldier.stance = 'stand';
      } else {
        soldier.aiVisualCarry = 'none';
        soldier.stance = 'crouch';
        tryTriggerIdleLife(soldier, allSoldiers, false, true, mapTheme, isDefense);
      }
    } else if (soldier.role === 'rifleman') {
      // Shuttles olive shell cases between Ammo Bunker and Tank!
      const phase = ((tSec * 0.075 + 0.35) % 1);
      const goalX = phase < 0.5 ? 2540 : 1580;
      const dx = goalX - soldier.x;
      if (Math.abs(dx) > 20) {
        soldier.aiVisualCarry = phase < 0.48 ? 'shell' : 'none';
        decision.intent.moveX = Math.sign(dx);
        soldier.stance = 'stand';
      } else {
        soldier.aiVisualCarry = 'none';
        soldier.stance = 'crouch';
        tryTriggerIdleLife(soldier, allSoldiers, false, true, mapTheme, isDefense);
      }
    } else if (soldier.role === 'medic') {
      // Medic carries white medical kit between aid tent and staging squad!
      const phase = ((tSec * 0.08 + 0.6) % 1);
      const goalX = phase < 0.5 ? 1120 : 1860;
      const dx = goalX - soldier.x;
      if (Math.abs(dx) > 20) {
        soldier.aiVisualCarry = phase < 0.48 ? 'medical' : 'none';
        decision.intent.moveX = Math.sign(dx);
        soldier.stance = 'stand';
      } else {
        soldier.aiVisualCarry = 'none';
        tryTriggerIdleLife(soldier, allSoldiers, false, true, mapTheme, isDefense);
      }
    } else {
      soldier.aiVisualCarry = 'none';
    }
    return decision;
  }
  soldier.aiVisualCarry = 'none';

  // Opportunistic & protective boarding: soldiers sometimes climb into non-full friendly IFVs or Tanks!
  // Always leaves 1 spare seat inside IFVs/Tanks so the player can hop in anytime.
  const canConsiderBoarding =
    !soldier.isPlayer &&
    !soldier.downed &&
    soldier.desertionState === 'normal' &&
    soldier.carryingCrateId === null &&
    soldier.carryingSoldierId === null &&
    soldier.operatingNodeId === null &&
    soldier.healMode === 'none' &&
    canAiBoardAgain(soldier.id) &&
    (soldier.faction === 'enemies' || soldier.x >= 3100 || convoyDeparted);
  if (canConsiderBoarding) {
    const needsArmorShelter =
      shellNear ||
      soldier.suppression > 0.38 ||
      soldier.hp < 58 ||
      (soldier.faction === 'allies' && soldier.x < 16500 && convoyDeparted) ||
      (soldier.id % 3 === 0 && !hostileNear);
    if (needsArmorShelter) {
      const friendlyArmor = vehicles.find((v) => {
        if (v.faction !== soldier.faction || v.destroyed || v.immobilized) return false;
        const maxAiSeats = v.kind === 'tank' ? 3 : 4;
        if (v.passengerIds.length >= maxAiSeats) return false;
        if (Math.abs(v.vx) > 40 || Math.abs(v.x - soldier.x) > 340) return false;
        // Skip boarding right in front of close active infantry unless seeking shelter from fire/shells
        const enemyCloseToVeh = allSoldiers.some(
          (e) =>
            e.alive &&
            e.faction !== soldier.faction &&
            !e.downed &&
            e.desertionState === 'normal' &&
            Math.abs(e.x - v.x) < 320
        );
        return !enemyCloseToVeh || shellNear || soldier.hp < 58 || soldier.suppression > 0.45;
      });
      if (friendlyArmor) {
        const dirSign = friendlyArmor.faction === 'enemies' ? -1 : 1;
        const rearDoorOffset = (friendlyArmor.kind === 'tank' ? -128 : -138) * dirSign;
        const doorX = friendlyArmor.x + rearDoorOffset;
        if (Math.abs(soldier.x - doorX) < 54) {
          decision.boardVehicleId = friendlyArmor.id;
          if (soldier.aiBarkTimer <= 0) {
            soldier.aiBarkTimer = 6.5;
            const boardLines = shellNear || soldier.suppression > 0.38
              ? ['快上车躲炮！', '钻进铁家伙里稳一点！']
              : ['空着位呢，我也上车！', '搭个便车往前压！'];
            saySoldierLine(soldier, boardLines[soldier.id % boardLines.length], 2.2, 2);
          }
          return decision;
        } else {
          decision.intent.moveX = Math.sign(doorX - soldier.x);
          decision.intent.sprint = shellNear || soldier.suppression > 0.38;
          soldier.stance = 'stand';
          return decision;
        }
      }
    }
  }

  // 5. Officer tactical command issuance
  if (soldier.role === 'officer' && soldier.aiTimer <= 0) {
    soldier.aiTimer = 2.6;
    // Only issue tactical charge/hold/retreat orders in active combat (skip repetitive shouts during calm trench lulls!)
    const inCombatSector = soldier.x > 13000 || hostileNear || shellNear;
    const activeThreat = hostileNear || shellNear;
    const newOrder =
      inCombatSector && (battlePhase === 'clash' || activeThreat)
        ? evaluateOfficerOrder(
            soldier,
            allSoldiers,
            vehicles,
            artillery,
            frontlineX,
            activeOrder,
            battlePhase
          )
        : null;
    if (newOrder) {
      decision.issuedOrder = newOrder;
      const orderText: Record<CommandOrderType, string[]> = {
        charge: ['全连听哨！向前冲锋夺下战壕！', '别缩着了！跟着装甲压上去！'],
        hold: ['就地依托弹坑和战壕固守！', '机枪压制正面，其他人别盲目露头！'],
        retreat: ['顶不住了！全体向后方战壕撤退！', '快撤退！重新组织防线！'],
        regroup: ['掩护医疗兵抢救伤员！稳住阵脚！'],
      };
      saySoldierLine(soldier, pickLine(orderText[newOrder.order], soldier.id + Math.floor(newOrder.originX)), 3.2, 4);
      if (
        newOrder.order === 'charge' &&
        battlePhase === 'clash' &&
        soldier.suppression > 0.35 &&
        soldier.smokeGrenades > 0 &&
        canAiThrowSmoke(soldier.faction) &&
        Math.random() < 0.25
      ) {
        decision.throwSmoke = true;
        markAiSmokeThrown(soldier.faction);
      }
    }
  }

  // 5b. Rare Discipline Execution: Officers or rare hardliners execute fleeing/surrendered deserters!
  const isExecutor =
    soldier.role === 'officer' ||
    ((soldier.id % 8 === 0) && soldier.commandCompliance > 0.85);
  if (isExecutor && soldier.inVehicleId === null) {
    const deserter = allSoldiers.find(
      (d) =>
        d.alive &&
        d.id !== soldier.id &&
        d.faction === soldier.faction &&
        (d.desertionState === 'fleeing' || d.desertionState === 'surrendered') &&
        d.inVehicleId === null &&
        Math.abs(d.x - soldier.x) < 290
    );
    const immediateEnemy = allSoldiers.some(
      (e) => e.alive && e.faction !== soldier.faction && !e.downed && Math.abs(e.x - soldier.x) < 130
    );
    if (deserter && !immediateEnemy) {
      const aim = Math.atan2(deserter.pose.chest.y - soldier.pose.chest.y, deserter.pose.chest.x - soldier.pose.chest.x);
      soldier.aimAngle = lerpAngle(soldier.aimAngle, aim, 1 - Math.exp(-12 * dt));
      soldier.facing = deserter.x >= soldier.x ? 1 : -1;
      soldier.stance = 'stand';
      soldier.executionTargetId = deserter.id;
      decision.executionTargetId = deserter.id;

      // Clear verbal warning & 1.65s aim-hold telegraph before executing so it never looks like random friendly fire!
      if (deserter.executionWarningTimer === undefined) {
        deserter.executionWarningTimer = 1.65;
        saySoldierLine(
          soldier,
          pickLine(OFFICER_WARNING_LINES, soldier.id + deserter.id),
          2.6,
          4
        );
        soldier.aiBarkTimer = 3.5;
      } else if (deserter.executionWarningTimer > 0) {
        deserter.executionWarningTimer = Math.max(0, deserter.executionWarningTimer - dt);
        return decision;
      } else {
        if (soldier.aiBarkTimer <= 0) {
          soldier.aiBarkTimer = 3.5;
          saySoldierLine(
            soldier,
            pickLine(OFFICER_EXECUTE_LINES, soldier.id + deserter.id),
            2.4,
            4
          );
        }
        if (soldier.fireCooldown <= 0 && !soldier.reloading) {
          decision.firePressed = true;
          decision.fireHeld = true;
        }
      }
      return decision;
    }
  }

  // 5c. Mutual surrender acceptance: both allied & enemy AI capture nearby surrendered opponents!
  if (
    !soldier.isPlayer &&
    !soldier.downed &&
    soldier.desertionState === 'normal' &&
    soldier.inVehicleId === null &&
    soldier.carryingCrateId === null &&
    soldier.carryingSoldierId === null &&
    soldier.operatingNodeId === null
  ) {
    const captive = allSoldiers.find(
      (e) =>
        e.alive &&
        e.faction !== soldier.faction &&
        e.desertionState === 'surrendered' &&
        e.inVehicleId === null &&
        Math.abs(e.x - soldier.x) < 165
    );
    const activeThreatNearby = allSoldiers.some(
      (e) =>
        e.alive &&
        e.faction !== soldier.faction &&
        !e.downed &&
        e.desertionState === 'normal' &&
        Math.abs(e.x - soldier.x) < 125
    );
    if (captive && !activeThreatNearby) {
      const distC = Math.abs(captive.x - soldier.x);
      soldier.facing = captive.x >= soldier.x ? 1 : -1;
      soldier.aimAngle = soldier.facing === 1 ? 0 : Math.PI;
      if (distC > 54) {
        decision.intent.moveX = Math.sign(captive.x - soldier.x) * 0.85;
        soldier.stance = 'stand';
      } else {
        decision.acceptedSurrenderId = captive.id;
        soldier.stance = 'stand';
      }
      return decision;
    }
  }

  // 6. Medic dedicated duty: rescue downed or bleeding comrades (including the player!)
  if (soldier.role === 'medic' && soldier.bandages > 0) {
    let woundedAlly: Soldier | null = null;
    let bestScore = 620;
    for (const ally of allSoldiers) {
      if (ally.id === soldier.id || !ally.alive || ally.faction !== soldier.faction || ally.inVehicleId !== null) {
        continue;
      }
      if (ally.downed || ally.bleedRate > 1.3 || ally.hp < 46) {
        const d = Math.abs(ally.x - soldier.x);
        // Prioritize player slightly when calling for medic, or critical downed allies
        const score = d - (ally.downed ? 120 : 0);
        if (score < bestScore && d < 620) {
          bestScore = score;
          woundedAlly = ally;
        }
      }
    }
    if (woundedAlly) {
      const distW = Math.abs(woundedAlly.x - soldier.x);
      if (distW > 38) {
        decision.intent.moveX = Math.sign(woundedAlly.x - soldier.x);
        decision.intent.sprint = distW > 110;
        soldier.stance = 'stand';
        const activeEnemyNear = allSoldiers.some(
          (e) =>
            e.alive &&
            e.faction !== soldier.faction &&
            !e.downed &&
            e.desertionState === 'normal' &&
            Math.abs(e.x - woundedAlly.x) < 520
        );
        if (
          battlePhase === 'clash' &&
          activeEnemyNear &&
          (soldier.suppression > 0.28 || woundedAlly.suppression > 0.28) &&
          distW < 260 &&
          soldier.smokeGrenades > 0 &&
          canAiThrowSmoke(soldier.faction) &&
          Math.random() < dt * 0.14
        ) {
          decision.throwSmoke = true;
          markAiSmokeThrown(soldier.faction);
          saySoldierLine(soldier, '打烟雾弹掩护！我来拉伤员！', 2.4, 3);
        } else if (soldier.aiBarkTimer <= 0) {
          soldier.aiBarkTimer = 4.5;
          saySoldierLine(soldier, pickLine(MED_RESCUE_LINES, tickSeed), 2.2, 2);
        }
      } else {
        soldier.stance = 'crouch';
        decision.healTargetId = woundedAlly.id;
        saySoldierLine(soldier, pickLine(MED_RESCUE_LINES, tickSeed + 3), 2.3, 3);
      }
      return decision;
    }
  }

  // 7. Target Acquisition (Soldiers, Enemy Vehicles, Diving Drones)
  let targetSoldier: Soldier | null = null;
  let targetVehicle: Vehicle | null = null;
  let targetDrone: Drone | null = null;

  const maxDetectRange = soldier.role === 'sniper' ? 980 : soldier.role === 'mg_gunner' ? 740 : 650;
  let bestTargetScore = Infinity;

  for (const other of allSoldiers) {
    if (
      !other.alive ||
      other.faction === soldier.faction ||
      other.inVehicleId !== null ||
      other.desertionState === 'surrendered' ||
      other.desertionState === 'captured'
    ) {
      continue;
    }
    const d = Math.abs(other.x - soldier.x);
    if (d > maxDetectRange) continue;
    // Snipers prioritize Officers, MG gunners, AT specialists & other Snipers
    let priorityBonus = 0;
    if (soldier.role === 'sniper') {
      if (other.role === 'officer' || other.role === 'mg_gunner' || other.role === 'at_specialist') {
        priorityBonus = -220;
      }
    }
    if (other.downed) priorityBonus += 180; // Prefer active threats over downed soldiers
    const score = d + priorityBonus;
    if (score < bestTargetScore) {
      bestTargetScore = score;
      targetSoldier = other;
    }
  }

  if (soldier.role === 'at_specialist') {
    for (const v of vehicles) {
      if (v.destroyed || v.faction === soldier.faction) continue;
      if (Math.abs(v.x - soldier.x) < 760) {
        if (!targetVehicle || v.kind === 'tank') targetVehicle = v;
      }
    }
  }

  // Notice hostile diving/patrol drones overhead!
  for (const dr of drones) {
    if (!dr.alive || dr.state === 'crashing' || dr.faction === soldier.faction) continue;
    if (Math.abs(dr.x - soldier.x) < 420) {
      targetDrone = dr;
      if (soldier.aiBarkTimer <= 0 && dr.state === 'dive') {
        soldier.aiBarkTimer = 5;
        saySoldierLine(soldier, '头顶有无人机！打掉它！', 2.2, 3);
      }
      break;
    }
  }

  const enemyDir: 1 | -1 = soldier.faction === 'allies' ? 1 : -1;
  const inCoverDepth = terrain.getCoverDepth(soldier.x);

  // Switch AT launcher cleanly
  if (targetVehicle) {
    const atIndex = soldier.slots.findIndex((s) => s.weaponId === 'at_launcher' && s.magAmmo + s.reserveAmmo > 0);
    if (atIndex >= 0) soldier.activeSlot = atIndex;
  } else if (soldier.slots[soldier.activeSlot]?.weaponId === 'at_launcher') {
    soldier.activeSlot = 0;
  }

  // Check if soldier obeys active Commander order (within 950px, probabilistic compliance)
  const orderNearby =
    activeOrder &&
    activeOrder.timer > 0 &&
    Math.abs(activeOrder.originX - soldier.x) < 950;
  const obeysOrder = Boolean(
    orderNearby &&
      soldier.role !== 'officer' &&
      ((soldier.id % 10) / 10 < soldier.commandCompliance || activeOrder?.order === 'charge')
  );

  // 8. Priority engagement: Enemy Armored Vehicle (AT Specialist)
  if (targetVehicle) {
    const tx = targetVehicle.x;
    const ty = targetVehicle.y - 24;
    const aim = Math.atan2(ty - soldier.pose.chest.y, tx - soldier.pose.chest.x);
    soldier.aimAngle = lerpAngle(soldier.aimAngle, aim, 1 - Math.exp(-9 * dt));
    soldier.facing = tx >= soldier.x ? 1 : -1;
    soldier.stance = 'crouch';

    if (Math.abs(tx - soldier.x) < 620 && soldier.fireCooldown <= 0 && !soldier.reloading) {
      decision.firePressed = true;
      decision.fireHeld = true;
      if (soldier.aiBarkTimer <= 0) {
        soldier.aiBarkTimer = 5;
        saySoldierLine(soldier, '发现敌军装甲！让开尾焰区！', 2.4, 2);
      }
    } else if (Math.abs(tx - soldier.x) >= 620) {
      decision.intent.moveX = Math.sign(tx - soldier.x);
    }
    return decision;
  }

  // 9. Airborne Drone Threat
  if (targetDrone && (!targetSoldier || Math.abs(targetSoldier.x - soldier.x) > 190)) {
    const aim = Math.atan2(targetDrone.y - soldier.pose.chest.y, targetDrone.x - soldier.pose.chest.x);
    soldier.aimAngle = lerpAngle(soldier.aimAngle, aim, 1 - Math.exp(-12 * dt));
    soldier.facing = targetDrone.x >= soldier.x ? 1 : -1;
    soldier.stance = 'stand';
    if (soldier.aiBarkTimer <= 0 && Math.random() < dt * 0.45) {
      soldier.aiBarkTimer = 9;
      saySoldierLine(soldier, sharedDialogueRouter.drawDroneSpottedLine(), 2.4, 3);
    }
    if (
      soldier.fireCooldown <= 0 &&
      !soldier.reloading &&
      hasClearMuzzleLine(soldier, targetDrone.x, targetDrone.y, terrain, vehicles)
    ) {
      decision.firePressed = true;
      decision.fireHeld = true;
    }
    return decision;
  }

  // 10. Infantry Firefight & Role Specialization (interrupts idle gestures cleanly with cooldown)
  if (targetSoldier) {
    cancelIdleGesture(soldier, 8.0);
    soldier.lastCombatTimer = Math.max(soldier.lastCombatTimer ?? 0, 5.5);
    const distToEnemy = Math.abs(targetSoldier.x - soldier.x);
    const hasLOS = hasClearMuzzleLine(
      soldier,
      targetSoldier.pose.chest.x,
      targetSoldier.pose.chest.y,
      terrain,
      vehicles
    );
    if (hasLOS) {
      soldier.suppressSpotX = targetSoldier.x;
    }

    // Check immediate enemy Tank threat for non-AT soldiers
    const closeEnemyTank = vehicles.find(
      (v) => !v.destroyed && v.kind === 'tank' && v.faction !== soldier.faction && Math.abs(v.x - soldier.x) < 280
    );

    if (closeEnemyTank && soldier.role !== 'at_specialist') {
      // Scatter back into trench/cover from looming enemy tank!
      decision.intent.moveX = Math.sign(soldier.x - closeEnemyTank.x) || -enemyDir;
      decision.intent.sprint = true;
      soldier.stance = 'stand';
      if (soldier.aiBarkTimer <= 0) {
        soldier.aiBarkTimer = 6;
        saySoldierLine(soldier, sharedDialogueRouter.drawTankSpottedLine(), 2.4, 3);
      }
      return decision;
    }

    // Retreat order compliance (unless pinned close or providing rear-guard MG cover briefly)
    if (obeysOrder && activeOrder?.order === 'retreat') {
      const retreatDir = Math.sign(activeOrder.targetX - soldier.x) || -enemyDir;
      if (soldier.role === 'mg_gunner' && distToEnemy > 240 && Math.random() < 0.35) {
        // MG gunner occasionally covers the retreat briefly before falling back
        soldier.stance = 'crouch';
      } else {
        decision.intent.moveX = retreatDir;
        decision.intent.sprint = true;
        soldier.stance = 'stand';
        if (soldier.aiBarkTimer <= 0) {
          soldier.aiBarkTimer = 5.5;
          saySoldierLine(soldier, '收到命令，撤回后方阵地！', 2.0, 2);
        }
        return decision;
      }
    }

    // ROLE-SPECIFIC COMBAT POSTURE & TACTICS
    if (soldier.role === 'mg_gunner') {
      // Emergency relocation if enemy flanks within 120px!
      if (distToEnemy < 120) {
        decision.intent.moveX = -Math.sign(targetSoldier.x - soldier.x);
        decision.intent.sprint = true;
        soldier.stance = 'stand';
        if (soldier.aiBarkTimer <= 0) {
          soldier.aiBarkTimer = 4.5;
          saySoldierLine(soldier, '太近了！收枪拉开距离！', 2.0, 3);
        }
      } else if (soldier.suppression > 0.78 && inCoverDepth < 14) {
        const coverX = findNearbyCoverX(terrain, soldier.x, 150);
        if (coverX !== null) {
          decision.intent.moveX = Math.sign(coverX - soldier.x);
          decision.intent.sprint = true;
        } else {
          soldier.stance = 'prone';
        }
      } else if (obeysOrder && activeOrder?.order === 'charge' && distToEnemy > 540) {
        // Follow charge slowly until in effective LMG range, then drop and suppress!
        decision.intent.moveX = Math.sign(targetSoldier.x - soldier.x);
        soldier.stance = 'stand';
      } else if (!hasLOS) {
        // Muzzle blocked by berm/sandbag/crater rim: rise from prone->crouch->stand or reposition onto lip instead of shooting dirt!
        if (soldier.stance === 'prone') {
          soldier.stance = 'crouch';
        } else if (soldier.stance === 'crouch') {
          soldier.stance = 'stand';
        } else {
          decision.intent.moveX = Math.sign(targetSoldier.x - soldier.x);
        }
      } else {
        // Core MG behavior: drop PRONE on flat open ground, or CROUCH braced behind berm when clear
        soldier.stance = inCoverDepth > 10 ? 'crouch' : 'prone';
        if (soldier.aiBarkTimer <= 0 && Math.random() < dt * 0.25) {
          soldier.aiBarkTimer = 7 + Math.random() * 5;
          saySoldierLine(
            soldier,
            pickLine(['卧倒架枪！我来火力压制！', '火力掩护！步兵往前推进！', '枪管发烫了，短点射压住！'], tickSeed),
            2.4,
            1
          );
        }
      }
    } else if (soldier.role === 'sniper') {
      if (distToEnemy < 190) {
        decision.intent.moveX = -Math.sign(targetSoldier.x - soldier.x);
        soldier.stance = 'crouch';
      } else {
        const vantageX = findNearbyHighVantageX(terrain, soldier.x, 220);
        if (vantageX !== null && Math.abs(vantageX - soldier.x) > 36 && !hasLOS) {
          decision.intent.moveX = Math.sign(vantageX - soldier.x);
          soldier.stance = 'stand';
        } else {
          soldier.stance = inCoverDepth > 14 ? 'crouch' : 'prone';
        }
      }
    } else {
      // Rifleman / Assault / Officer / Medic self-defense
      const chargeOrdered = obeysOrder && activeOrder?.order === 'charge';
      const holdOrdered = obeysOrder && activeOrder?.order === 'hold';
      // Exploit opposing heavy MG belt-change reload window (~3.2s) to rush forward out of cover!
      const enemyMgReloading = Boolean(
        mgReloadTimer &&
          (soldier.role === 'assault' || soldier.role === 'rifleman') &&
          soldier.suppression < 0.58 &&
          nodes.some(
            (n) =>
              n.kind === 'mg_nest' &&
              n.faction !== soldier.faction &&
              n.hp > 0 &&
              Math.abs(n.x - soldier.x) < 760 &&
              (mgReloadTimer.get(n.id) ?? 0) > 0.35
          )
      );

      if (enemyMgReloading && distToEnemy > 115) {
        decision.intent.moveX = Math.sign(targetSoldier.x - soldier.x);
        decision.intent.sprint = true;
        soldier.stance = 'stand';
        if (soldier.aiBarkTimer <= 0) {
          soldier.aiBarkTimer = 6.5;
          saySoldierLine(soldier, '对面机枪换弹链了！快冲！', 2.2, 3);
        }
      } else if (soldier.suppression > 0.5 && !chargeOrdered) {
        if (inCoverDepth < 14) {
          const coverX = findNearbyCoverX(terrain, soldier.x, 185);
          if (coverX !== null) {
            decision.intent.moveX = Math.sign(coverX - soldier.x);
            decision.intent.sprint = true;
          } else {
            soldier.stance = 'prone';
          }
        } else {
          soldier.stance = soldier.suppression > 0.78 ? 'prone' : 'crouch';
        }
      } else if (chargeOrdered && distToEnemy > 135) {
        decision.intent.moveX = Math.sign(targetSoldier.x - soldier.x);
        decision.intent.sprint = distToEnemy > 280;
        soldier.stance = 'stand';
        if (
          battlePhase === 'clash' &&
          inCoverDepth < 10 &&
          soldier.suppression > 0.38 &&
          distToEnemy < 320 &&
          soldier.smokeGrenades > 0 &&
          canAiThrowSmoke(soldier.faction) &&
          Math.random() < dt * 0.08
        ) {
          decision.throwSmoke = true;
          markAiSmokeThrown(soldier.faction);
        }
      } else if (holdOrdered && inCoverDepth < 14) {
        const coverX = findNearbyCoverX(terrain, soldier.x, 160);
        if (coverX !== null) {
          decision.intent.moveX = Math.sign(coverX - soldier.x);
          soldier.stance = 'stand';
        } else {
          soldier.stance = 'crouch';
        }
      } else if (!hasLOS) {
        if (inCoverDepth > 18 && distToEnemy < 420) {
          soldier.stance = 'stand';
        } else {
          decision.intent.moveX = Math.sign(targetSoldier.x - soldier.x);
          soldier.stance = 'stand';
        }
      } else {
        const idealMin = soldier.role === 'assault' ? 115 : 185;
        const idealMax = soldier.role === 'assault' ? 320 : 460;
        if (distToEnemy < idealMin) {
          decision.intent.moveX = -Math.sign(targetSoldier.x - soldier.x);
          soldier.stance = 'crouch';
        } else if (distToEnemy > idealMax) {
          decision.intent.moveX = Math.sign(targetSoldier.x - soldier.x);
          soldier.stance = 'stand';
        } else {
          soldier.stance = inCoverDepth > 14 ? 'crouch' : 'stand';
        }
      }
    }

    // Aim & Fire
    const tx = targetSoldier.pose.chest.x;
    const ty = targetSoldier.pose.chest.y;
    const desiredAim = Math.atan2(ty - soldier.pose.chest.y, tx - soldier.pose.chest.x);
    soldier.aimAngle = lerpAngle(soldier.aimAngle, desiredAim, 1 - Math.exp(-8.5 * dt));
    soldier.facing = tx >= soldier.x ? 1 : -1;

    const activeSlot = soldier.slots[soldier.activeSlot];
    const spec = activeSlot ? WEAPON_SPECS[activeSlot.weaponId] : WEAPON_SPECS.rifle;
    const maxRecoilTolerance = soldier.role === 'mg_gunner' ? 0.22 : 0.14;
    // Also verify live muzzle clearance (including prone height) before pulling trigger so nobody dumps rounds into sandbags/berms
    const muzzleClear = hasClearMuzzleLine(
      soldier,
      targetSoldier.pose.chest.x,
      targetSoldier.pose.chest.y,
      terrain,
      vehicles
    );

    if (
      muzzleClear &&
      soldier.fireCooldown <= 0 &&
      !soldier.reloading &&
      Math.abs(soldier.recoilAngle) < maxRecoilTolerance
    ) {
      let allowFire = true;
      if (soldier.faction === 'allies' && soldier.role === 'mg_gunner') {
        const nearNode = nodes.find((n) => n.kind === 'mg_nest' && Math.abs(n.x - soldier.x) < 120);
        if (nearNode && nearNode.ammo <= 0) {
          allowFire = false;
          if (soldier.aiBarkTimer <= 0) {
            soldier.aiBarkTimer = 6.5;
            saySoldierLine(soldier, pickLine(MG_NEST_LINES, tickSeed), 3.0, 3);
          }
        } else if (nearNode) {
          nearNode.ammo = Math.max(0, nearNode.ammo - 1);
        }
      }

      const fireChance = soldier.role === 'mg_gunner' ? 0.78 : spec.automatic ? 0.52 : 0.7;
      // When an MG gunner is actively manning a tripod mg_nest with ammo, let worldSim fire the real heavy MG!
      const onActiveTripod =
        soldier.role === 'mg_gunner' &&
        nodes.some(
          (n) =>
            n.kind === 'mg_nest' &&
            n.faction === soldier.faction &&
            n.hp > 0 &&
            n.ammo > 0 &&
            n.operatorId === soldier.id &&
            Math.abs(n.x - soldier.x) < 62
        );
      if (onActiveTripod) {
        allowFire = false;
      }
      if (allowFire && Math.random() < fireChance) {
        decision.firePressed = true;
        decision.fireHeld = true;
      }
    }

    // Grenade throw against entrenched enemies
    if (
      soldier.fragGrenades > 0 &&
      distToEnemy > 130 &&
      distToEnemy < 340 &&
      terrain.getCoverDepth(targetSoldier.x) > 15 &&
      Math.random() < dt * 0.16
    ) {
      decision.throwFrag = true;
      saySoldierLine(soldier, '吃我一颗手雷！', 1.8, 2);
    }

    if (
      battlePhase === 'clash' &&
      !targetSoldier.downed &&
      distToEnemy < 580 &&
      soldier.aiBarkTimer <= 0 &&
      Math.random() < dt * 0.05
    ) {
      const curSlot = soldier.slots[soldier.activeSlot];
      const lowAmmo =
        curSlot &&
        curSlot.weaponId !== 'shovel' &&
        curSlot.reserveAmmo <= WEAPON_SPECS[curSlot.weaponId].magSize;
      soldier.aiBarkTimer = 11 + Math.random() * 9;
      saySoldierLine(
        soldier,
        lowAmmo
          ? sharedDialogueRouter.drawLowAmmoLine()
          : sharedDialogueRouter.drawCombatBark(mapTheme, soldier.faction),
        2.3,
        lowAmmo ? 2 : 1
      );
    }
  } else {
    // 11. Out of direct contact: stay in Squad formation & sector garrison instead of piling into one spot!
    const squadCenter = computeSquadAnchorX(soldier, allSoldiers);
    const garrisonDefault =
      soldier.squadId === 100
        ? 15600 + ((soldier.id % 5) - 2) * 160
        : soldier.squadId === 101
        ? 23400 + ((soldier.id % 5) - 2) * 200
        : soldier.faction === 'allies'
        ? clamp(frontlineX - 280 + ((soldier.id % 7) - 3) * 115, 28200, 40200)
        : clamp(frontlineX + 320 + ((soldier.id % 7) - 3) * 115, 14600, 40800);

    let desiredAnchor =
      squadCenter !== null
        ? clamp(squadCenter + soldier.squadRoleOffset, 400, WORLD_WIDTH - 240)
        : garrisonDefault;

    // If holding order is active, fan out cleanly around the nearest MG nest or sandbag/trench cover!
    if (obeysOrder && activeOrder && activeOrder.order === 'hold') {
      const nearMg = nodes.find(
        (n) => n.faction === soldier.faction && n.kind === 'mg_nest' && Math.abs(n.x - soldier.x) < 620
      );
      const coverX = nearMg ? nearMg.x : findNearbyCoverX(terrain, activeOrder.targetX, 380);
      const spreadSlot = soldier.role === 'mg_gunner' && nearMg ? 0 : ((soldier.id % 7) - 3) * 42;
      desiredAnchor = clamp((coverX ?? activeOrder.targetX) + spreadSlot, 3200, WORLD_WIDTH - 300);
    } else if (squadCenter !== null && soldier.squadId !== 100 && soldier.squadId !== 101 && (soldier.role === 'officer' || Math.abs(squadCenter - frontlineX) > 780)) {
      const marchTarget =
        soldier.faction === 'allies'
          ? clamp(frontlineX - 260, 28200, 40200)
          : clamp(frontlineX + 280, 14600, 40800);
      desiredAnchor = clamp(marchTarget + soldier.squadRoleOffset, 400, WORLD_WIDTH - 240);
    }

    if (obeysOrder && activeOrder) {
      if (activeOrder.order === 'charge') {
        desiredAnchor = clamp(activeOrder.targetX + ((soldier.id % 5) - 2) * 70, 13400, WORLD_WIDTH - 240);
      } else if (activeOrder.order === 'retreat' || activeOrder.order === 'regroup') {
        desiredAnchor = clamp(activeOrder.targetX + ((soldier.id % 5) - 2) * 60, 2800, WORLD_WIDTH - 300);
      }
    } else if (soldier.role === 'sniper') {
      const highX = findNearbyHighVantageX(terrain, desiredAnchor, 420);
      if (highX !== null) desiredAnchor = highX;
    }

    // Combined-arms infantry escort: walk naturally behind advancing friendly armor with staggered spacing (no weird crouch-walking!)
    if (soldier.faction === 'allies' && soldier.x > 13000 && !(obeysOrder && activeOrder?.order === 'hold')) {
      const leadArmor = vehicles.find(
        (v) =>
          v.faction === 'allies' &&
          !v.destroyed &&
          !v.immobilized &&
          v.x - soldier.x > 40 &&
          v.x - soldier.x < 320
      );
      if (leadArmor) {
        desiredAnchor = leadArmor.x - 165 - (soldier.id % 4) * 46;
      }
    }

    // Hold still & face buddy naturally while chatting casually or mourning a fallen comrade
    const chattingQuietly =
      isCalm &&
      ((soldier.speechTimer > 0 && soldier.speechPriority <= 2) ||
        (soldier.pendingReplyTimer > 0 && Boolean(soldier.pendingReplyText)));
    if (chattingQuietly) {
      decision.intent.moveX = 0;
      decision.intent.sprint = false;
      const partner = soldier.chatPartnerId
        ? allSoldiers.find((p) => p.id === soldier.chatPartnerId && p.alive && Math.abs(p.x - soldier.x) < 180)
        : undefined;
      if (partner) {
        soldier.facing = partner.x >= soldier.x ? 1 : -1;
        soldier.aimAngle = soldier.facing === 1 ? 0 : Math.PI;
      }
      soldier.stance = inCoverDepth > 15 ? 'crouch' : 'stand';
      return decision;
    }

    // Brief solemn pause & bow beside fallen same-faction comrade during quiet lulls
    if (isCalm && (soldier.mourningTimer ?? 0) > 0) {
      decision.intent.moveX = 0;
      soldier.stance = 'crouch';
      soldier.aimAngle = soldier.facing === 1 ? 0.35 : Math.PI - 0.35;
      return decision;
    }
    if (isCalm && ragdolls.length > 0 && soldier.aiBarkTimer <= 0 && Math.random() < dt * 0.25) {
      const body = ragdolls.find(
        (r) => !r.isSeveredPart && r.faction === soldier.faction && Math.abs(r.nodes[0].x - soldier.x) < 38
      );
      if (body) {
        soldier.mourningTimer = 2.6;
        soldier.aiBarkTimer = 16;
        soldier.facing = body.nodes[0].x >= soldier.x ? 1 : -1;
        saySoldierLine(soldier, sharedDialogueRouter.drawMourningLine(mapTheme), 2.8, 2);
        return decision;
      }
    }

    const dxAnchor = desiredAnchor - soldier.x;
    const isMarchRoad = soldier.faction === 'allies' && soldier.x >= 2800 && soldier.x < 13400 && isCalm;
    // Calm hazard awareness: riflemen/officers spot enemy mines ahead in lulls, slow down & crouch-disarm
    let spottedMine: BattlefieldMine | null = null;
    if (mines.length > 0 && soldier.suppression < 0.35 && battlePhase === 'lull') {
      for (const m of mines) {
        if (!m.armed || m.faction === soldier.faction) continue;
        const rel = (m.x - soldier.x) * enemyDir;
        if (rel >= -8 && rel <= 92) {
          spottedMine = m;
          break;
        }
      }
    }
    if (spottedMine) {
      if (soldier.aiBarkTimer <= 0) {
        soldier.aiBarkTimer = 7.5;
        saySoldierLine(
          soldier,
          spottedMine.kind === 'at_mine' ? '前面有反坦克雷，当心脚下！' : '有绊雷！慢慢靠过去剪了！',
          2.5,
          2
        );
      }
      if (soldier.role === 'rifleman' || soldier.role === 'officer') {
        const distM = spottedMine.x - soldier.x;
        decision.intent.moveX = Math.abs(distM) > 10 ? Math.sign(distM) * 0.42 : 0;
        soldier.stance = 'crouch';
      } else {
        decision.intent.moveX = 0;
        soldier.stance = 'crouch';
      }
    } else if (Math.abs(dxAnchor) > 85) {
      decision.intent.moveX = Math.sign(dxAnchor);
      // Natural upright gait while walking/marching — only crouch when stationary in cover or taking fire!
      decision.intent.sprint = !isMarchRoad && (obeysOrder && activeOrder?.order === 'charge');
      soldier.stance = 'stand';
      if (isMarchRoad && soldier.aiBarkTimer <= 0 && Math.random() < dt * 0.25) {
        soldier.aiBarkTimer = 7.0 + Math.random() * 5;
        saySoldierLine(soldier, sharedDialogueRouter.drawMarchLine(mapTheme), 3.1, 1);
      }
    } else {
      if (inCoverDepth < 12 && soldier.slots.some((s) => s.weaponId === 'shovel') && soldier.x > 18400 && Math.random() < dt * 0.14) {
        decision.digTrench = true;
      } else if (soldier.role === 'mg_gunner') {
        soldier.stance = inCoverDepth > 14 ? 'crouch' : 'prone';
      } else {
        soldier.stance = inCoverDepth > 15 ? 'crouch' : 'stand';
      }
      tryTriggerIdleLife(soldier, allSoldiers, false, isCalm, mapTheme, isDefense);
    }

    const restAim = enemyDir === 1 ? 0 : Math.PI;
    soldier.aimAngle = lerpAngle(soldier.aimAngle, restAim, 1 - Math.exp(-5 * dt));
    soldier.facing = enemyDir;
  }

  // Lightweight personal-space separation (disabled when chatting/mourning & uses hysteresis so nobody jitters!)
  const isSociallyStill =
    (isCalm && soldier.speechTimer > 0 && soldier.speechPriority <= 2) ||
    (soldier.mourningTimer ?? 0) > 0 ||
    soldier.idleGesture !== 'none';
  if (!soldier.downed && !isSociallyStill && soldier.stance !== 'prone' && soldier.inVehicleId === null) {
    for (const other of allSoldiers) {
      if (other.id === soldier.id || !other.alive || other.downed || other.faction !== soldier.faction || other.inVehicleId !== null) continue;
      const dx = soldier.x - other.x;
      if (Math.abs(dx) < 22) {
        const pushDir = dx === 0 ? (soldier.id > other.id ? 1 : -1) : Math.sign(dx);
        if (Math.abs(decision.intent.moveX) < 0.25 && soldier.id > other.id) {
          decision.intent.moveX = pushDir * 0.55;
        }
        break;
      }
    }
  }

  return decision;
}
