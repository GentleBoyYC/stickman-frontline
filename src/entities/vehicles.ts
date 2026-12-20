import { BASE_GROUND_Y, MAP_ZONES, WORLD_WIDTH } from '../core/constants';
import { clamp, damp, lerpAngle } from '../core/math';
import type { Faction, FrontlineNode, Projectile, Soldier, Vehicle } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

let nextVehicleId = 1;
let nextVehicleProjId = 900000;
const turretScanCache = new WeakMap<
  Vehicle,
  { ttl: number; hasTarget: boolean; tx: number; ty: number; bestScore: number }
>();

export function createIFV(
  faction: Faction,
  x: number,
  terrain: BattlefieldTerrain,
  callsign: string,
  targetX: number
): Vehicle {
  const wheelOffsets = [-82, -48, -14, 20, 54, 86];
  const gy = terrain.findVehicleSupportY(x, BASE_GROUND_Y - 10);
  return {
    id: nextVehicleId++,
    faction,
    kind: 'ifv',
    callsign,
    x,
    y: gy - 14,
    vx: 0,
    angle: 0,
    width: 224,
    height: 78,
    hp: 650,
    maxHp: 650,
    destroyed: false,
    immobilized: false,
    repairProgress: 0,
    turretAngle: faction === 'allies' ? -0.05 : Math.PI + 0.05,
    turretCooldown: 0,
    coaxCooldown: 0,
    cannonRecoil: 0,
    turretAmmo: 200,
    maxTurretAmmo: 200,
    turretHeat: 0,
    fuel: faction === 'allies' ? 72 : 100,
    maxFuel: 100,
    rampOpen: 0,
    hatchOpen: 0,
    targetX,
    wheelOffsets,
    wheelYs: wheelOffsets.map((off) => terrain.findVehicleSupportY(x + off, gy - 10)),
    passengerIds: [],
    gunnerId: null,
    engineSmokeTimer: 0,
  };
}

export function createTank(
  faction: Faction,
  x: number,
  terrain: BattlefieldTerrain,
  callsign: string,
  targetX: number
): Vehicle {
  const wheelOffsets = [-102, -68, -34, 0, 34, 68, 102];
  const gy = terrain.findVehicleSupportY(x, BASE_GROUND_Y - 10);
  return {
    id: nextVehicleId++,
    faction,
    kind: 'tank',
    callsign,
    x,
    y: gy - 16,
    vx: 0,
    angle: 0,
    width: 274,
    height: 88,
    hp: 1450,
    maxHp: 1450,
    destroyed: false,
    immobilized: false,
    repairProgress: 0,
    turretAngle: faction === 'allies' ? -0.03 : Math.PI + 0.03,
    turretCooldown: 0,
    coaxCooldown: 0,
    cannonRecoil: 0,
    turretAmmo: 48,
    maxTurretAmmo: 48,
    turretHeat: 0,
    fuel: faction === 'allies' ? 66 : 100,
    maxFuel: 100,
    rampOpen: 0,
    hatchOpen: 0,
    targetX,
    wheelOffsets,
    wheelYs: wheelOffsets.map((off) => terrain.findVehicleSupportY(x + off, gy - 10)),
    passengerIds: [],
    gunnerId: null,
    engineSmokeTimer: 0,
  };
}

export interface VehicleStepOutcome {
  firedProjectile?: Projectile;
  coaxProjectile?: Projectile;
  turretMuzzlePos?: { x: number; y: number };
  firedKind?: 'autocannon' | 'tank_cannon';
}

/**
 * Updates IFV & Tank multi-wheel suspension strictly on ground & bridges (never climbing building floors),
 * driving toward front, passenger positioning, and main gun + coaxial gunnery.
 */
export function stepVehicle(
  vehicle: Vehicle,
  terrain: BattlefieldTerrain,
  soldiers: Soldier[],
  playerMainFire: boolean,
  playerCoaxFire: boolean,
  playerAimX: number,
  playerAimY: number,
  dt: number,
  manualDriveDir = 0,
  autoFire = true,
  allVehicles: Vehicle[] = [],
  nodes: FrontlineNode[] = [],
  convoyDeparted = false,
  soldierMap?: Map<number, Soldier>
): VehicleStepOutcome {
  const findSoldier = (id: number): Soldier | undefined =>
    soldierMap ? soldierMap.get(id) : soldiers.find((s) => s.id === id);
  const outcome: VehicleStepOutcome = {};
  vehicle.turretCooldown = Math.max(0, vehicle.turretCooldown - dt);
  vehicle.coaxCooldown = Math.max(0, vehicle.coaxCooldown - dt);
  vehicle.cannonRecoil = damp(vehicle.cannonRecoil, 0, 9, dt);
  vehicle.turretHeat = Math.max(0, vehicle.turretHeat - dt * 0.25);

  // Update individual suspension wheels strictly against terrain & bridges (even when destroyed so wrecks settle into craters!)
  let sumY = 0;
  let leftAvg = 0;
  let rightAvg = 0;
  const halfCount = Math.floor(vehicle.wheelOffsets.length / 2);
  for (let i = 0; i < vehicle.wheelOffsets.length; i++) {
    const wx = vehicle.x + vehicle.wheelOffsets[i];
    const surfY = terrain.findVehicleSupportY(wx, vehicle.y + 12);
    vehicle.wheelYs[i] = damp(vehicle.wheelYs[i], surfY, vehicle.destroyed ? 10 : 20, dt);
    sumY += vehicle.wheelYs[i];
    if (i < halfCount) leftAvg += vehicle.wheelYs[i];
    else rightAvg += vehicle.wheelYs[i];
  }
  const avgWheelY = sumY / vehicle.wheelOffsets.length;
  leftAvg /= halfCount;
  rightAvg /= vehicle.wheelOffsets.length - halfCount;

  const rideHeight = vehicle.kind === 'tank' ? 16 : 14;
  // Destroyed hulls sink slightly deeper into the mud/crater floor
  const targetHullY = avgWheelY - rideHeight + (vehicle.destroyed ? 5 : 0);
  vehicle.y = damp(vehicle.y, targetHullY, vehicle.destroyed ? 9 : 16, dt);
  const wheelSpan = vehicle.kind === 'tank' ? 128 : 102;
  const targetAngle = clamp(Math.atan2(rightAvg - leftAvg, wheelSpan), -0.36, 0.36);
  vehicle.angle = lerpAngle(vehicle.angle, targetAngle, 1 - Math.exp(-(vehicle.destroyed ? 6 : 10) * dt));

  // Realistic torsion-bar suspension travel limit so caterpillar tracks stay taut over craters
  const sinT = Math.sin(vehicle.angle);
  for (let i = 0; i < vehicle.wheelOffsets.length; i++) {
    const idealY = vehicle.y + rideHeight + sinT * vehicle.wheelOffsets[i];
    vehicle.wheelYs[i] = clamp(vehicle.wheelYs[i], idealY - 4, idealY + 6);
  }

  if (vehicle.destroyed) {
    vehicle.vx = damp(vehicle.vx, 0, 8, dt);
    if (vehicle.kind === 'ifv') vehicle.rampOpen = damp(vehicle.rampOpen, 1, 5, dt);
    else vehicle.hatchOpen = damp(vehicle.hatchOpen, 1, 5, dt);
    return outcome;
  }

  const gunner = vehicle.gunnerId ? findSoldier(vehicle.gunnerId) ?? null : null;
  const activeGunner = gunner && gunner.alive ? gunner : null;
  const hasPlayerInside = soldiers.some(
    (s) => s.isPlayer && s.alive && s.inVehicleId === vehicle.id
  );
  const boardingSoldiers = soldiers.filter(
    (s) => s.alive && s.boarding && s.boarding.vehicleId === vehicle.id
  );
  const isAnyoneBoarding = boardingSoldiers.length > 0;
  const wantsDoorOpen = boardingSoldiers.some(
    (s) =>
      s.boarding &&
      (s.boarding.phase === 'open_door' ||
        s.boarding.phase === 'traverse' ||
        s.boarding.phase === 'enter_hatch')
  );

  if (vehicle.waitForPlayerTimer && vehicle.waitForPlayerTimer > 0) {
    vehicle.waitForPlayerTimer = Math.max(0, vehicle.waitForPlayerTimer - dt);
  }
  let desiredSpeed = 0;
  if (!vehicle.immobilized && !isAnyoneBoarding) {
    const dir = Math.sign(vehicle.targetX - vehicle.x);
    const blockedByTrap =
      vehicle.kind === 'ifv' &&
      terrain.obstacles.some(
        (o) =>
          o.kind === 'tank_trap' &&
          o.hp > 0 &&
          Math.abs(o.x - (vehicle.x + dir * 130)) < 48
      );

    // Tanks crush through tank_traps slowly!
    if (vehicle.kind === 'tank') {
      for (const o of terrain.obstacles) {
        if ((o.kind === 'tank_trap' || o.kind === 'wire' || o.kind === 'sandbag') && Math.abs(o.x - vehicle.x) < 120) {
          o.hp = 0;
        }
      }
      terrain.obstacles = terrain.obstacles.filter((o) => o.hp > 0);
    }

    const dx = vehicle.targetX - vehicle.x;
    if (manualDriveDir !== 0 && !blockedByTrap) {
      const fuelMult = vehicle.fuel > 0 ? 1.0 : 0.35;
      const baseSpd = (vehicle.kind === 'tank' ? 78 : 108) * fuelMult;
      const slopePenalty = clamp(1 - Math.abs(vehicle.angle) * 1.4, 0.48, 1);
      desiredSpeed = Math.sign(manualDriveDir) * baseSpd * slopePenalty;
      vehicle.targetX = vehicle.x; // hold wherever player stops driving
    } else if (!blockedByTrap && Math.abs(dx) > 45) {
      const player = soldiers.find((s) => s.isPlayer && s.alive);
      // Pause briefly when the player waves down a passing IFV along the supply road
      const waitingForHitchhiker = Boolean(
        (vehicle.waitForPlayerTimer ?? 0) > 0 && !hasPlayerInside
      );
      // Hold armored vehicles calmly inside the rear main base until convoy departure whistle!
      const stagingHold =
        vehicle.faction === 'allies' &&
        vehicle.x < MAP_ZONES.baseEnd &&
        !hasPlayerInside &&
        !convoyDeparted &&
        (!player || player.x < MAP_ZONES.gateX - 80);

      if (!stagingHold && !waitingForHitchhiker) {
        const fuelMult = vehicle.fuel > 0 ? 1.0 : 0.32;
        const baseSpd = (vehicle.kind === 'tank' ? 66 : 92) * fuelMult;
        const slopePenalty = clamp(1 - Math.abs(vehicle.angle) * 1.5, 0.45, 1);
        desiredSpeed = Math.sign(dx) * baseSpd * slopePenalty;
      }
    }
  }

  vehicle.vx = damp(vehicle.vx, desiredSpeed, vehicle.kind === 'tank' ? 2.4 : 3.2, dt);
  vehicle.x = clamp(vehicle.x + vehicle.vx * dt, 180, WORLD_WIDTH - 220);
  if (Math.abs(vehicle.vx) > 8 && vehicle.faction === 'allies' && vehicle.x > MAP_ZONES.baseEnd) {
    vehicle.fuel = Math.max(0, vehicle.fuel - dt * (vehicle.kind === 'tank' ? 0.28 : 0.2));
  }

  if (vehicle.kind === 'ifv') {
    const targetRamp = wantsDoorOpen || vehicle.immobilized ? 1 : 0;
    const rate = wantsDoorOpen ? 7.5 : 5.2;
    vehicle.rampOpen = damp(vehicle.rampOpen, targetRamp, rate, dt);
    vehicle.hatchOpen = 0;
  } else {
    const targetHatch = wantsDoorOpen || (vehicle.destroyed ? 1 : 0);
    const rate = wantsDoorOpen ? 8.2 : 6.0;
    vehicle.hatchOpen = damp(vehicle.hatchOpen, targetHatch ? 1 : 0, rate, dt);
    vehicle.rampOpen = 0;
  }

  // Sync seated passengers & gunner inside hull
  vehicle.passengerIds = vehicle.passengerIds.filter((pid) => {
    const s = findSoldier(pid);
    return Boolean(s && s.alive && s.inVehicleId === vehicle.id);
  });

  const cosA = Math.cos(vehicle.angle);
  const sinA = Math.sin(vehicle.angle);
  for (let i = 0; i < vehicle.passengerIds.length; i++) {
    const ps = findSoldier(vehicle.passengerIds[i]);
    if (!ps) continue;
    const seatLocalX = -56 + i * 24;
    ps.x = vehicle.x + seatLocalX * cosA;
    ps.y = vehicle.y - 12 + seatLocalX * sinA;
    ps.vx = vehicle.vx;
    ps.vy = 0;
  }

  const dirSign = vehicle.faction === 'enemies' ? -1 : 1;
  const turretLocalX = (vehicle.kind === 'tank' ? 8 : 14) * dirSign;
  const turretLocalY = vehicle.kind === 'tank' ? -64 : -56;
  const turretX = vehicle.x + turretLocalX * cosA - turretLocalY * sinA;
  const turretY = vehicle.y + turretLocalX * sinA + turretLocalY * cosA;
  const barrelLen = vehicle.kind === 'tank' ? 86 : 44;

  if (isAnyoneBoarding && vehicle.kind === 'tank') {
    // Keep turret level & steady while someone climbs through the cupola hatch
    const restAngle =
      vehicle.faction === 'allies' ? vehicle.angle - 0.03 : Math.PI + vehicle.angle + 0.03;
    vehicle.turretAngle = lerpAngle(vehicle.turretAngle, restAngle, 1 - Math.exp(-9 * dt));
  } else if (activeGunner && activeGunner.isPlayer) {
    const desiredAng = Math.atan2(playerAimY - turretY, playerAimX - turretX);
    const turnRate = vehicle.kind === 'tank' ? 4.8 : 9;
    vehicle.turretAngle = lerpAngle(vehicle.turretAngle, desiredAng, 1 - Math.exp(-turnRate * dt));

    if (playerMainFire && vehicle.turretCooldown <= 0 && vehicle.turretAmmo > 0 && vehicle.turretHeat < 0.95) {
      if (vehicle.kind === 'tank') {
        outcome.firedProjectile = fireTankCannon(vehicle, activeGunner.id, turretX, turretY, barrelLen);
        outcome.firedKind = 'tank_cannon';
      } else {
        outcome.firedProjectile = fireVehicleAutocannon(vehicle, activeGunner.id, turretX, turretY, barrelLen);
        outcome.firedKind = 'autocannon';
      }
      outcome.turretMuzzlePos = {
        x: turretX + Math.cos(vehicle.turretAngle) * barrelLen,
        y: turretY + Math.sin(vehicle.turretAngle) * barrelLen,
      };
    }

    if (vehicle.kind === 'tank' && playerCoaxFire && vehicle.coaxCooldown <= 0) {
      outcome.coaxProjectile = fireTankCoaxMG(vehicle, activeGunner.id, turretX, turretY);
    }
  } else if (autoFire) {
    // AI turret prioritizes enemy armor, then enemy infantry, then enemy HQ bunker!
    // Stagger heavy LOS terrain raycasts slightly (~0.05s / 3 frames) while tracking smoothly every frame.
    const cachedScan = turretScanCache.get(vehicle);
    let bestTargetX = 0;
    let bestTargetY = 0;
    let hasTarget = false;
    let bestScore = Infinity;

    if (cachedScan && cachedScan.ttl > 0 && vehicle.turretCooldown > 0.06) {
      cachedScan.ttl -= dt;
      hasTarget = cachedScan.hasTarget;
      bestTargetX = cachedScan.tx;
      bestTargetY = cachedScan.ty;
      bestScore = cachedScan.bestScore;
    } else {
      const detectRange = vehicle.kind === 'tank' ? 1050 : 820;

      // 1. Enemy armored vehicles (highest priority for tanks & autocannons!)
      for (const ev of allVehicles) {
        if (ev.destroyed || ev.faction === vehicle.faction || ev.id === vehicle.id) continue;
        const ty = ev.y - ev.height * 0.48;
        const d = Math.hypot(ev.x - turretX, ty - turretY);
        const priorityWeight = vehicle.kind === 'tank' ? 0.36 : 0.62;
        if (d < detectRange * 1.1 && d * priorityWeight < bestScore) {
          if (!terrain.raycastTerrain(turretX, turretY, ev.x, ty)) {
            bestScore = d * priorityWeight;
            bestTargetX = ev.x;
            bestTargetY = ty;
            hasTarget = true;
          }
        }
      }

      // 2. Enemy soldiers in clear line of sight
      for (const s of soldiers) {
        if (!s.alive || s.faction === vehicle.faction || s.inVehicleId !== null) continue;
        const d = Math.hypot(s.x - turretX, s.y - turretY);
        if (d < detectRange && d < bestScore) {
          if (!terrain.raycastTerrain(turretX, turretY, s.pose.chest.x, s.pose.chest.y)) {
            bestScore = d;
            bestTargetX = s.pose.chest.x;
            bestTargetY = s.pose.chest.y;
            hasTarget = true;
          }
        }
      }

      // 3. Allied armor actively shells enemy HQ concrete bunker when in range!
      if (vehicle.faction === 'allies') {
        const hq = nodes.find((n) => n.kind === 'enemy_hq' && n.hp > 0);
        if (hq) {
          const ty = hq.y - 54;
          const d = Math.hypot(hq.x - turretX, ty - turretY);
          if (d < detectRange * 1.05 && d * 0.7 < bestScore) {
            bestScore = d * 0.7;
            bestTargetX = hq.x - 16;
            bestTargetY = ty;
            hasTarget = true;
          }
        }
      }

      turretScanCache.set(vehicle, {
        ttl: 0.05 + (vehicle.id % 3) * 0.016,
        hasTarget,
        tx: bestTargetX,
        ty: bestTargetY,
        bestScore,
      });
    }

    if (hasTarget) {
      const targetAim = Math.atan2(bestTargetY - turretY, bestTargetX - turretX);
      const turnRate = vehicle.kind === 'tank' ? 3.2 : 5.0;
      vehicle.turretAngle = lerpAngle(vehicle.turretAngle, targetAim, 1 - Math.exp(-turnRate * dt));
      const angDiff = Math.abs(
        Math.atan2(Math.sin(targetAim - vehicle.turretAngle), Math.cos(targetAim - vehicle.turretAngle))
      );

      if (angDiff < 0.14) {
        if (vehicle.turretCooldown <= 0 && vehicle.turretAmmo > 0 && vehicle.turretHeat < 0.85) {
          if (vehicle.kind === 'tank') {
            outcome.firedProjectile = fireTankCannon(vehicle, activeGunner ? activeGunner.id : -vehicle.id, turretX, turretY, barrelLen);
            outcome.firedKind = 'tank_cannon';
          } else {
            outcome.firedProjectile = fireVehicleAutocannon(vehicle, activeGunner ? activeGunner.id : -vehicle.id, turretX, turretY, barrelLen);
            outcome.firedKind = 'autocannon';
          }
          outcome.turretMuzzlePos = {
            x: turretX + Math.cos(vehicle.turretAngle) * barrelLen,
            y: turretY + Math.sin(vehicle.turretAngle) * barrelLen,
          };
        } else if (vehicle.kind === 'tank' && vehicle.coaxCooldown <= 0 && bestScore < 580) {
          outcome.coaxProjectile = fireTankCoaxMG(vehicle, activeGunner ? activeGunner.id : -vehicle.id, turretX, turretY);
        }
      }
    } else {
      const restAngle =
        vehicle.faction === 'allies' ? vehicle.angle - 0.04 : Math.PI + vehicle.angle + 0.04;
      vehicle.turretAngle = lerpAngle(vehicle.turretAngle, restAngle, 1 - Math.exp(-3 * dt));
    }
  }

  return outcome;
}

function fireVehicleAutocannon(
  vehicle: Vehicle,
  ownerId: number,
  turretX: number,
  turretY: number,
  barrelLen: number
): Projectile {
  vehicle.turretCooldown = 0.28;
  vehicle.turretAmmo = Math.max(0, vehicle.turretAmmo - 1);
  vehicle.turretHeat = clamp(vehicle.turretHeat + 0.14, 0, 1);
  vehicle.cannonRecoil = 1.0;

  const spread = (Math.random() - 0.5) * 0.032;
  const ang = vehicle.turretAngle + spread;
  const mx = turretX + Math.cos(ang) * barrelLen;
  const my = turretY + Math.sin(ang) * barrelLen;
  const speed = 1380;

  return {
    id: nextVehicleProjId++,
    ownerId,
    faction: vehicle.faction,
    weaponId: 'lmg',
    x: mx,
    y: my,
    prevX: mx,
    prevY: my,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    damage: 168,
    knockback: 540,
    dismemberFactor: 1.35,
    penetrationLeft: 0,
    blastRadius: 58,
    isAutocannon: true,
    life: 1.5,
    hitIds: [],
  };
}

function fireTankCannon(
  vehicle: Vehicle,
  ownerId: number,
  turretX: number,
  turretY: number,
  barrelLen: number
): Projectile {
  vehicle.turretCooldown = 3.2;
  vehicle.turretAmmo = Math.max(0, vehicle.turretAmmo - 1);
  vehicle.cannonRecoil = 1.0;

  const spread = (Math.random() - 0.5) * 0.015;
  const ang = vehicle.turretAngle + spread;
  const mx = turretX + Math.cos(ang) * barrelLen;
  const my = turretY + Math.sin(ang) * barrelLen;
  const speed = 1280;

  return {
    id: nextVehicleProjId++,
    ownerId,
    faction: vehicle.faction,
    weaponId: 'at_launcher',
    x: mx,
    y: my,
    prevX: mx,
    prevY: my,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    damage: 270,
    knockback: 620,
    dismemberFactor: 1.25,
    penetrationLeft: 1,
    blastRadius: 118,
    isTankShell: true,
    life: 2.2,
    hitIds: [],
  };
}

function fireTankCoaxMG(
  vehicle: Vehicle,
  ownerId: number,
  turretX: number,
  turretY: number
): Projectile {
  vehicle.coaxCooldown = 0.11;
  const spread = (Math.random() - 0.5) * 0.04;
  const ang = vehicle.turretAngle + spread;
  const mx = turretX + Math.cos(ang) * 32;
  const my = turretY + Math.sin(ang) * 32;
  const speed = 1480;

  return {
    id: nextVehicleProjId++,
    ownerId,
    faction: vehicle.faction,
    weaponId: 'lmg',
    x: mx,
    y: my,
    prevX: mx,
    prevY: my,
    vx: Math.cos(ang) * speed,
    vy: Math.sin(ang) * speed,
    damage: 36,
    knockback: 120,
    dismemberFactor: 0.16,
    penetrationLeft: 0,
    blastRadius: 0,
    life: 1.4,
    hitIds: [],
  };
}
