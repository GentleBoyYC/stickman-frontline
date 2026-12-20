import { SOLDIER_DIMENSIONS } from '../core/constants';
import { clamp, lerp, solveTwoBoneIK, vec2, type Vec2 } from '../core/math';
import type { Soldier, Vehicle } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

export const IFV_DOOR_LOCAL = {
  hingeX: -100,
  hingeY: -4,
  rampLength: 42,
  maxAngle: 2.02, // tip lands flush at (-137.8, +14.2) matching rideHeight=14
  latchX: -102,
  latchY: -26,
  footX: -148,
  footY: 14,
  bayX: -74,
  bayY: -8,
};

export const TANK_HATCH_LOCAL = {
  turretPivotX: 8,
  turretPivotY: -64,
  hatchHingeTurretX: -22,
  hatchHingeTurretY: -22,
  hatchWidth: 28,
  hatchCenterHullX: 0, // (-8 + 8)
  hatchCenterHullY: -82, // (-18 - 64)
  cupolaRimY: -86,
  deckY: -52,
  fenderX: -124,
  fenderY: -14,
  groundFootX: -138,
  groundFootY: 16,
  grabRailX: -115,
  grabRailY: -36,
};

export function vehicleLocalToWorld(v: Vehicle, lx: number, ly: number): Vec2 {
  const dirX = v.faction === 'enemies' ? -lx : lx;
  const cos = Math.cos(v.angle);
  const sin = Math.sin(v.angle);
  return {
    x: v.x + dirX * cos - ly * sin,
    y: v.y + dirX * sin + ly * cos,
  };
}

export function startBoardingVehicle(s: Soldier, v: Vehicle): boolean {
  if (s.inVehicleId !== null || s.boarding !== null || v.destroyed) return false;
  if (v.passengerIds.length >= 5) return false;
  if (s.carryingCrateId !== null || s.carryingSoldierId !== null) return false;
  if (s.downed || s.healMode !== 'none') return false;

  const targetLocalX = v.kind === 'tank' ? TANK_HATCH_LOCAL.groundFootX : IFV_DOOR_LOCAL.footX;
  const targetLocalY = v.kind === 'tank' ? TANK_HATCH_LOCAL.groundFootY : IFV_DOOR_LOCAL.footY;
  const targetWorld = vehicleLocalToWorld(v, targetLocalX, targetLocalY);
  const distToDoor = Math.hypot(s.x - targetWorld.x, s.y - targetWorld.y);

  s.climb.active = false;
  s.vx = 0;
  s.vy = 0;
  s.reloading = false;
  s.peeking = false;
  s.stance = 'stand';
  s.boarding = {
    vehicleId: v.id,
    kind: v.kind,
    mode: 'enter',
    phase: 'approach',
    progress: 0,
    duration: clamp(distToDoor / 235, 0.24, 0.72),
    startX: s.x,
    startY: s.y,
    localX: targetLocalX,
    localY: targetLocalY,
    doorSoundPlayed: false,
    closeSoundPlayed: false,
    clipMode: 'none',
    clipAlpha: 1,
  };
  return true;
}

export function startExitingVehicle(s: Soldier, v: Vehicle): boolean {
  if (s.inVehicleId !== v.id || s.boarding !== null) return false;

  // Release vehicle passenger/gunner slot now so another seat doesn't block during exit,
  // while keeping s.boarding active so vehicle waits halted until soldier steps clear!
  v.passengerIds = v.passengerIds.filter((pid) => pid !== s.id);
  if (v.gunnerId === s.id) v.gunnerId = null;
  s.inVehicleId = null;
  s.vehicleSeat = null;
  s.climb.active = false;
  s.vx = 0;
  s.vy = 0;
  s.stance = 'crouch';

  const startLocalX = v.kind === 'tank' ? TANK_HATCH_LOCAL.hatchCenterHullX : IFV_DOOR_LOCAL.bayX;
  const startLocalY = v.kind === 'tank' ? TANK_HATCH_LOCAL.hatchCenterHullY + 30 : IFV_DOOR_LOCAL.bayY;
  const wp = vehicleLocalToWorld(v, startLocalX, startLocalY);
  s.x = wp.x;
  s.y = wp.y;
  s.boarding = {
    vehicleId: v.id,
    kind: v.kind,
    mode: 'exit',
    phase: 'open_door',
    progress: 0,
    duration: v.kind === 'tank' ? 0.44 : 0.42,
    startX: wp.x,
    startY: wp.y,
    localX: startLocalX,
    localY: startLocalY,
    doorSoundPlayed: false,
    closeSoundPlayed: false,
    clipMode: v.kind === 'tank' ? 'tank_hatch' : 'ifv_door',
    clipAlpha: 0,
  };
  return true;
}

export interface BoardingStepEvent {
  audioEvent?: 'ramp_open' | 'ramp_close' | 'hatch_open' | 'hatch_close';
  completed?: 'entered' | 'exited' | 'aborted';
  vehicle?: Vehicle;
}

function easeInOut(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function stepSoldierBoarding(
  s: Soldier,
  vehicles: Vehicle[],
  terrain: BattlefieldTerrain,
  dt: number
): BoardingStepEvent {
  const b = s.boarding;
  if (!b) return {};

  const v = vehicles.find((veh) => veh.id === b.vehicleId);
  if (!v || v.destroyed || !s.alive || s.downed) {
    // Emergency abort: drop safely onto ground
    if (v) {
      s.x = v.x - (v.kind === 'tank' ? 140 : 148);
      s.y = terrain.getTerrainY(s.x);
    }
    s.boarding = null;
    s.inVehicleId = null;
    s.vehicleSeat = null;
    s.onGround = true;
    s.stance = 'stand';
    return { completed: 'aborted' };
  }

  const out: BoardingStepEvent = { vehicle: v };
  b.progress = clamp(b.progress + dt / Math.max(0.08, b.duration), 0, 1);
  const t = b.progress;
  const st = easeInOut(t);

  if (b.kind === 'ifv') {
    if (b.mode === 'enter') {
      if (b.phase === 'approach') {
        const dest = vehicleLocalToWorld(v, IFV_DOOR_LOCAL.footX, IFV_DOOR_LOCAL.footY);
        s.x = lerp(b.startX, dest.x, st);
        s.y = terrain.getTerrainY(s.x);
        s.vx = (dest.x - b.startX) / Math.max(0.1, b.duration);
        s.facing = dest.x >= b.startX ? 1 : -1;
        b.clipMode = 'none';
        b.clipAlpha = 1;
        if (t >= 1) {
          b.phase = 'open_door';
          b.progress = 0;
          b.duration = 0.48;
          s.facing = 1;
          s.vx = 0;
        }
      } else if (b.phase === 'open_door') {
        b.localX = IFV_DOOR_LOCAL.footX;
        b.localY = IFV_DOOR_LOCAL.footY;
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = terrain.getTerrainY(wp.x);
        s.facing = 1;
        b.clipMode = 'none';
        b.clipAlpha = 1;
        if (!b.doorSoundPlayed && t >= 0.16) {
          b.doorSoundPlayed = true;
          out.audioEvent = 'ramp_open';
        }
        if (t >= 1) {
          b.phase = 'traverse';
          b.progress = 0;
          b.duration = 0.78;
        }
      } else if (b.phase === 'traverse') {
        if (t < 0.62) {
          const u = t / 0.62;
          b.localX = lerp(IFV_DOOR_LOCAL.footX, IFV_DOOR_LOCAL.hingeX, u);
          b.localY = lerp(IFV_DOOR_LOCAL.footY, IFV_DOOR_LOCAL.hingeY, u);
          b.clipMode = 'none';
          b.clipAlpha = 1;
        } else {
          const u = (t - 0.62) / 0.38;
          b.localX = lerp(IFV_DOOR_LOCAL.hingeX, IFV_DOOR_LOCAL.bayX, u);
          b.localY = lerp(IFV_DOOR_LOCAL.hingeY, IFV_DOOR_LOCAL.bayY, u);
          b.clipMode = 'ifv_door';
          b.clipAlpha = clamp(1 - u * 1.15, 0, 1);
        }
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = 1;
        s.vx = 52;
        if (t >= 1) {
          b.phase = 'close_door';
          b.progress = 0;
          b.duration = 0.42;
          s.inVehicleId = v.id;
          s.vehicleSeat = 'passenger';
          if (!v.passengerIds.includes(s.id) && v.passengerIds.length < 5) {
            v.passengerIds.push(s.id);
          }
          b.clipAlpha = 0;
        }
      } else if (b.phase === 'close_door') {
        if (!b.closeSoundPlayed && t >= 0.72) {
          b.closeSoundPlayed = true;
          out.audioEvent = 'ramp_close';
        }
        if (t >= 1) {
          s.boarding = null;
          out.completed = 'entered';
        }
      }
    } else {
      // IFV EXIT
      if (b.phase === 'open_door') {
        b.localX = IFV_DOOR_LOCAL.bayX;
        b.localY = IFV_DOOR_LOCAL.bayY;
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = -1;
        b.clipMode = 'ifv_door';
        b.clipAlpha = 0;
        if (!b.doorSoundPlayed && t >= 0.08) {
          b.doorSoundPlayed = true;
          out.audioEvent = 'ramp_open';
        }
        if (t >= 1) {
          b.phase = 'traverse';
          b.progress = 0;
          b.duration = 0.68;
        }
      } else if (b.phase === 'traverse') {
        if (t < 0.34) {
          const u = t / 0.34;
          b.localX = lerp(IFV_DOOR_LOCAL.bayX, IFV_DOOR_LOCAL.hingeX, u);
          b.localY = lerp(IFV_DOOR_LOCAL.bayY, IFV_DOOR_LOCAL.hingeY, u);
          b.clipMode = 'ifv_door';
          b.clipAlpha = clamp(u * 1.15, 0, 1);
        } else {
          const u = (t - 0.34) / 0.66;
          b.localX = lerp(IFV_DOOR_LOCAL.hingeX, IFV_DOOR_LOCAL.footX - 6, u);
          b.localY = lerp(IFV_DOOR_LOCAL.hingeY, IFV_DOOR_LOCAL.footY, u);
          b.clipMode = 'none';
          b.clipAlpha = 1;
        }
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = t > 0.85 ? terrain.getTerrainY(wp.x) : wp.y;
        s.facing = -1;
        s.vx = -65;
        if (t >= 1) {
          // Immediately give player crisp ground control while ramp folds shut automatically!
          s.boarding = null;
          s.x = wp.x;
          s.y = terrain.getTerrainY(wp.x);
          s.onGround = true;
          s.stance = 'stand';
          s.vx = 0;
          out.audioEvent = 'ramp_close';
          out.completed = 'exited';
        }
      }
    }
  } else {
    // TANK BOARDING & EXITING
    if (b.mode === 'enter') {
      if (b.phase === 'approach') {
        const dest = vehicleLocalToWorld(v, TANK_HATCH_LOCAL.groundFootX, TANK_HATCH_LOCAL.groundFootY);
        s.x = lerp(b.startX, dest.x, st);
        s.y = terrain.getTerrainY(s.x);
        s.vx = (dest.x - b.startX) / Math.max(0.1, b.duration);
        s.facing = dest.x >= b.startX ? 1 : -1;
        b.clipMode = 'none';
        b.clipAlpha = 1;
        if (t >= 1) {
          b.phase = 'climb_hull';
          b.progress = 0;
          b.duration = 0.78;
          s.facing = 1;
          s.vx = 0;
        }
      } else if (b.phase === 'climb_hull') {
        if (t < 0.44) {
          // Heave up rear fender onto rear engine deck lip
          const u = easeInOut(t / 0.44);
          b.localX = lerp(TANK_HATCH_LOCAL.groundFootX, -108, u);
          b.localY = lerp(TANK_HATCH_LOCAL.groundFootY, TANK_HATCH_LOCAL.deckY, Math.pow(u, 0.8));
        } else if (t < 0.76) {
          // Crouched brisk walk along flat engine deck toward turret bustle
          const u = easeInOut((t - 0.44) / 0.32);
          b.localX = lerp(-108, -44, u);
          b.localY = TANK_HATCH_LOCAL.deckY;
        } else {
          // Step up onto turret roof right next to closed cupola hatch
          const u = easeInOut((t - 0.76) / 0.24);
          b.localX = lerp(-44, -26, u);
          b.localY = lerp(TANK_HATCH_LOCAL.deckY, TANK_HATCH_LOCAL.hatchCenterHullY, Math.pow(u, 0.82));
        }
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = 1;
        b.clipMode = 'none';
        b.clipAlpha = 1;
        if (t >= 1) {
          b.phase = 'open_door';
          b.progress = 0;
          b.duration = 0.5;
        }
      } else if (b.phase === 'open_door') {
        b.localX = -26;
        b.localY = TANK_HATCH_LOCAL.hatchCenterHullY;
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = 1;
        b.clipMode = 'none';
        b.clipAlpha = 1;
        if (!b.doorSoundPlayed && t >= 0.14) {
          b.doorSoundPlayed = true;
          out.audioEvent = 'hatch_open';
        }
        if (t >= 1) {
          b.phase = 'enter_hatch';
          b.progress = 0;
          b.duration = 0.74;
        }
      } else if (b.phase === 'enter_hatch') {
        if (t < 0.36) {
          // Swing legs across cupola opening and drop feet inside ring
          const u = easeInOut(t / 0.36);
          b.localX = lerp(-26, TANK_HATCH_LOCAL.hatchCenterHullX, u);
          b.localY = lerp(TANK_HATCH_LOCAL.hatchCenterHullY, TANK_HATCH_LOCAL.hatchCenterHullY + 12, u);
        } else {
          // Lower body vertically down through cupola hatch into dark fighting compartment!
          const u = easeInOut((t - 0.36) / 0.64);
          b.localX = TANK_HATCH_LOCAL.hatchCenterHullX;
          b.localY = lerp(TANK_HATCH_LOCAL.hatchCenterHullY + 12, TANK_HATCH_LOCAL.hatchCenterHullY + 56, u);
        }
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = 1;
        b.clipMode = 'tank_hatch';
        b.clipAlpha = t > 0.88 ? clamp(1 - (t - 0.88) / 0.12, 0, 1) : 1;
        if (t >= 1) {
          b.phase = 'close_door';
          b.progress = 0;
          b.duration = 0.42;
          s.inVehicleId = v.id;
          s.vehicleSeat = 'passenger';
          if (!v.passengerIds.includes(s.id) && v.passengerIds.length < 5) {
            v.passengerIds.push(s.id);
          }
          b.clipAlpha = 0;
        }
      } else if (b.phase === 'close_door') {
        if (!b.closeSoundPlayed && t >= 0.74) {
          b.closeSoundPlayed = true;
          out.audioEvent = 'hatch_close';
        }
        if (t >= 1) {
          s.boarding = null;
          out.completed = 'entered';
        }
      }
    } else {
      // TANK EXIT
      if (b.phase === 'open_door') {
        b.localX = TANK_HATCH_LOCAL.hatchCenterHullX;
        b.localY = TANK_HATCH_LOCAL.hatchCenterHullY + 56;
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = -1;
        b.clipMode = 'tank_hatch';
        b.clipAlpha = 0;
        if (!b.doorSoundPlayed && t >= 0.1) {
          b.doorSoundPlayed = true;
          out.audioEvent = 'hatch_open';
        }
        if (t >= 1) {
          b.phase = 'enter_hatch';
          b.progress = 0;
          b.duration = 0.62;
        }
      } else if (b.phase === 'enter_hatch') {
        if (t < 0.64) {
          const u = easeInOut(t / 0.64);
          b.localX = TANK_HATCH_LOCAL.hatchCenterHullX;
          b.localY = lerp(TANK_HATCH_LOCAL.hatchCenterHullY + 52, TANK_HATCH_LOCAL.hatchCenterHullY + 6, u);
          b.clipAlpha = clamp(u * 2.4, 0, 1);
          b.clipMode = 'tank_hatch';
        } else {
          const u = easeInOut((t - 0.64) / 0.36);
          b.localX = lerp(TANK_HATCH_LOCAL.hatchCenterHullX, -28, u);
          b.localY = lerp(TANK_HATCH_LOCAL.hatchCenterHullY + 6, TANK_HATCH_LOCAL.hatchCenterHullY, u);
          b.clipAlpha = 1;
          b.clipMode = 'none';
        }
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = wp.y;
        s.facing = -1;
        if (t >= 1) {
          b.phase = 'climb_hull';
          b.progress = 0;
          b.duration = 0.6;
        }
      } else if (b.phase === 'climb_hull') {
        if (t < 0.28) {
          const u = easeInOut(t / 0.28);
          b.localX = lerp(-28, -48, u);
          b.localY = lerp(TANK_HATCH_LOCAL.hatchCenterHullY, TANK_HATCH_LOCAL.deckY, u);
        } else if (t < 0.62) {
          const u = easeInOut((t - 0.28) / 0.34);
          b.localX = lerp(-48, -110, u);
          b.localY = TANK_HATCH_LOCAL.deckY;
        } else {
          // Vault off rear hull onto dirt ground with subtle arc
          const u = (t - 0.62) / 0.38;
          b.localX = lerp(-110, -148, u);
          const groundDrop = lerp(TANK_HATCH_LOCAL.deckY, TANK_HATCH_LOCAL.groundFootY, u * u);
          b.localY = groundDrop - Math.sin(u * Math.PI) * 14;
        }
        const wp = vehicleLocalToWorld(v, b.localX, b.localY);
        s.x = wp.x;
        s.y = t > 0.9 ? terrain.getTerrainY(wp.x) : wp.y;
        s.facing = -1;
        b.clipMode = 'none';
        b.clipAlpha = 1;
        if (t >= 1) {
          s.boarding = null;
          s.x = wp.x;
          s.y = terrain.getTerrainY(wp.x);
          s.onGround = true;
          s.stance = 'stand';
          s.vx = 0;
          out.audioEvent = 'hatch_close';
          out.completed = 'exited';
        }
      }
    }
  }

  return out;
}

/**
 * Computes exquisite 2-Bone IK poses for every phase of IFV & Tank boarding/exiting
 * (reaching door latch, walking ducked up the inclined ramp, gripping rear grab-rail,
 * opening cupola hatch lid, lowering legs-first gripping the turret hatch rim!).
 */
export function updateBoardingSkeleton(s: Soldier, v: Vehicle, dt: number): void {
  const b = s.boarding;
  if (!b) return;
  const dim = SOLDIER_DIMENSIONS;
  const f = s.facing;
  const t = b.progress;

  // Keep gait phase moving smoothly during walk/climb phases
  if (b.phase === 'approach' || b.phase === 'traverse' || b.phase === 'climb_hull') {
    s.gaitPhase = (s.gaitPhase + dt * 14.5) % (Math.PI * 2);
  }
  const stride = Math.sin(s.gaitPhase) * f;
  const liftL = Math.max(0, Math.cos(s.gaitPhase)) * 5;
  const liftR = Math.max(0, -Math.cos(s.gaitPhase)) * 5;

  let pelvisH = dim.pelvisHeightStanding - 1;
  let spineAngle = f * 0.14;
  let leftFootTarget: Vec2 = vec2(s.x - 5, s.y);
  let rightFootTarget: Vec2 = vec2(s.x + 5, s.y);
  let leftHandTarget: Vec2 | null = null;
  let rightHandTarget: Vec2 | null = null;
  let leftElbowOverride: 1 | -1 | null = null;
  let rightElbowOverride: 1 | -1 | null = null;

  // Natural relaxed arm swing opposite to leg stride (weapon is slung on back!)
  const swing = stride * 7.5;
  const relaxedLeftArm = (cx: number, cy: number): Vec2 => vec2(cx - swing * 0.85, cy + 16 - Math.abs(stride) * 1.5);
  const relaxedRightArm = (cx: number, cy: number): Vec2 => vec2(cx + swing * 0.85, cy + 16 - Math.abs(stride) * 1.5);

  if (b.kind === 'ifv') {
    if (b.phase === 'approach') {
      pelvisH = dim.pelvisHeightStanding - 1 + Math.abs(stride) * 2.0;
      spineAngle = f * 0.18;
      leftFootTarget = vec2(s.x + stride * 6.5, s.y - liftL);
      rightFootTarget = vec2(s.x - stride * 6.5, s.y - liftR);
    } else if (b.phase === 'open_door') {
      pelvisH = dim.pelvisHeightStanding - 2;
      const reach = Math.sin(clamp(t / 0.62, 0, 1) * Math.PI);
      spineAngle = f * (0.08 + reach * 0.24);
      const latchWorld = vehicleLocalToWorld(v, IFV_DOOR_LOCAL.latchX, IFV_DOOR_LOCAL.latchY);
      const baseX = s.x + Math.sin(spineAngle) * dim.torsoLen;
      const baseY = s.y - pelvisH - Math.cos(spineAngle) * dim.torsoLen;
      rightHandTarget = {
        x: lerp(baseX + f * 3, clamp(latchWorld.x, baseX - 20, baseX + 20), reach),
        y: lerp(baseY + 15, clamp(latchWorld.y, baseY - 12, baseY + 16), reach),
      };
      leftHandTarget = vec2(baseX - f * 2, baseY + 15);
      leftFootTarget = vec2(s.x - 6, s.y);
      rightFootTarget = vec2(s.x + 7, s.y);
    } else if (b.phase === 'traverse') {
      // Duck smoothly as soldier passes beneath the top lip of the rear doorway!
      const duckPeak = b.mode === 'enter'
        ? easeInOut(clamp((t - 0.35) / 0.45, 0, 1))
        : easeInOut(clamp(1 - t / 0.55, 0, 1));
      pelvisH = lerp(dim.pelvisHeightStanding - 2, dim.pelvisHeightCrouch + 3, duckPeak);
      spineAngle = b.mode === 'enter' ? f * (0.24 + duckPeak * 0.24) : f * (0.16 + duckPeak * 0.14);
      // Plant feet flush onto the angled ramp slope
      const rampSlopeY = b.mode === 'enter' ? -4.2 : 3.8;
      leftFootTarget = vec2(s.x + stride * 6.0, s.y - liftL + (stride > 0 ? rampSlopeY : -rampSlopeY * 0.3));
      rightFootTarget = vec2(s.x - stride * 6.0, s.y - liftR + (stride < 0 ? rampSlopeY : -rampSlopeY * 0.3));
      // Only brace hand lightly against doorway frame while physically close to it (never yank behind back!)
      if (duckPeak > 0.28) {
        const frameWorld = vehicleLocalToWorld(v, -100, -34);
        const estChestX = s.x + Math.sin(spineAngle) * dim.torsoLen;
        const estChestY = s.y - pelvisH - Math.cos(spineAngle) * dim.torsoLen;
        if (Math.hypot(frameWorld.x - estChestX, frameWorld.y - estChestY) < 26) {
          leftHandTarget = frameWorld;
        }
      }
    }
  } else {
    // TANK IK
    if (b.phase === 'approach') {
      pelvisH = dim.pelvisHeightStanding - 1 + Math.abs(stride) * 2.0;
      spineAngle = f * 0.18;
      leftFootTarget = vec2(s.x + stride * 6.5, s.y - liftL);
      rightFootTarget = vec2(s.x - stride * 6.5, s.y - liftR);
    } else if (b.phase === 'climb_hull') {
      if (b.mode === 'enter' && t < 0.44) {
        // Hoist onto rear tank fender gripping welded grab-rail!
        const u = t / 0.44;
        pelvisH = lerp(22, 18, Math.sin(u * Math.PI));
        spineAngle = f * (0.3 + 0.2 * Math.sin(u * Math.PI));
        const fenderW = vehicleLocalToWorld(v, TANK_HATCH_LOCAL.fenderX, TANK_HATCH_LOCAL.fenderY);
        const railW = vehicleLocalToWorld(v, TANK_HATCH_LOCAL.grabRailX, TANK_HATCH_LOCAL.grabRailY);
        rightFootTarget = { x: lerp(s.x + 7, fenderW.x, clamp(u * 1.35, 0, 1)), y: lerp(s.y - 4, fenderW.y, clamp(u * 1.35, 0, 1)) };
        leftFootTarget = { x: s.x - 7, y: s.y - liftL * 0.6 };
        const estChestX = s.x + Math.sin(spineAngle) * dim.torsoLen;
        const estChestY = s.y - pelvisH - Math.cos(spineAngle) * dim.torsoLen;
        if (Math.hypot(railW.x - estChestX, railW.y - estChestY) < 28) {
          leftHandTarget = railW;
          rightHandTarget = { x: railW.x + 8, y: railW.y - 5 };
        }
      } else if (b.mode === 'enter' && t > 0.76) {
        // Step up onto turret bustle beside cupola collar
        const u = (t - 0.76) / 0.24;
        pelvisH = lerp(17, 19, u);
        spineAngle = f * 0.32;
        const rimW = vehicleLocalToWorld(v, -18, TANK_HATCH_LOCAL.cupolaRimY);
        const estChestX = s.x + Math.sin(spineAngle) * dim.torsoLen;
        const estChestY = s.y - pelvisH - Math.cos(spineAngle) * dim.torsoLen;
        if (Math.hypot(rimW.x - estChestX, rimW.y - estChestY) < 28) {
          rightHandTarget = rimW;
        }
        leftHandTarget = vec2(estChestX - f * 4, estChestY + 14);
        leftFootTarget = vec2(s.x + stride * 5.5, s.y - liftL * 0.8);
        rightFootTarget = vec2(s.x - stride * 5.5, s.y - liftR * 0.8);
      } else {
        // Low crouched scramble across flat tank engine deck (or vault down on exit)
        pelvisH = dim.pelvisHeightCrouch + 2;
        spineAngle = f * 0.3;
        leftFootTarget = vec2(s.x + stride * 6.0, s.y - liftL * 0.85);
        rightFootTarget = vec2(s.x - stride * 6.0, s.y - liftR * 0.85);
      }
    } else if (b.phase === 'open_door') {
      pelvisH = dim.pelvisHeightCrouch + 2;
      const hatchAngle = -v.hatchOpen * 2.08;
      // Hand follows the moving edge of the hinged turret hatch lid!
      const lidOffsetX = Math.cos(hatchAngle) * 20;
      const lidOffsetY = Math.sin(hatchAngle) * 20;
      const lidHandleLocalX = TANK_HATCH_LOCAL.turretPivotX + TANK_HATCH_LOCAL.hatchHingeTurretX + lidOffsetX;
      const lidHandleLocalY = TANK_HATCH_LOCAL.turretPivotY + TANK_HATCH_LOCAL.hatchHingeTurretY + lidOffsetY;
      const lidW = vehicleLocalToWorld(v, lidHandleLocalX, lidHandleLocalY);
      const reach = b.mode === 'enter' ? clamp(t * 1.4, 0, 1) : 1;
      spineAngle = f * (0.24 + 0.14 * Math.sin(t * Math.PI));
      const estChestX = s.x + Math.sin(spineAngle) * dim.torsoLen;
      const estChestY = s.y - pelvisH - Math.cos(spineAngle) * dim.torsoLen;
      rightHandTarget = {
        x: lerp(estChestX + f * 4, lidW.x, reach),
        y: lerp(estChestY + 12, lidW.y, reach),
      };
      leftHandTarget = vehicleLocalToWorld(v, -18, TANK_HATCH_LOCAL.cupolaRimY);
      leftFootTarget = vec2(s.x - 6, s.y);
      rightFootTarget = vec2(s.x + 6, s.y);
    } else if (b.phase === 'enter_hatch') {
      // Gripping both sides of the cupola hatch rim while sinking vertically INSIDE the turret!
      pelvisH = 22;
      spineAngle = 0.06 * Math.sin(t * Math.PI);
      const leftRimW = vehicleLocalToWorld(v, -14, TANK_HATCH_LOCAL.cupolaRimY);
      const rightRimW = vehicleLocalToWorld(v, 12, TANK_HATCH_LOCAL.cupolaRimY);
      leftHandTarget = leftRimW;
      rightHandTarget = rightRimW;
      // Flare elbows naturally outward to sides while gripping cupola collar
      leftElbowOverride = -1;
      rightElbowOverride = 1;
      // Legs straight down inside hatch shaft (clipped neatly at turret roof!)
      leftFootTarget = vec2(s.x - 4, s.y + 4);
      rightFootTarget = vec2(s.x + 4, s.y + 4);
    }
  }

  const pelvis = vec2(s.x, s.y - pelvisH);
  const spineDirX = Math.sin(spineAngle);
  const spineDirY = -Math.cos(spineAngle);
  const chest = vec2(pelvis.x + spineDirX * dim.torsoLen, pelvis.y + spineDirY * dim.torsoLen);
  const neck = vec2(chest.x + spineDirX * 3.5, chest.y + spineDirY * 3.5);
  const head = vec2(neck.x + spineDirX * 5.2, neck.y + spineDirY * 5.2);
  const leftShoulder = vec2(chest.x - f * 2.2, chest.y + 1.5);
  const rightShoulder = vec2(chest.x + f * 2.2, chest.y + 1.5);

  // Match skeleton.ts exact bend directions:
  // In screen space (Y down), facing right (f=1):
  //   - kneeBendDir = -1 bends knees FORWARD
  //   - elbowBendDir = +1 bends elbows DOWNWARD/BACKWARD naturally!
  const kneeBendDir: 1 | -1 = f === 1 ? -1 : 1;
  const elbowBendDir: 1 | -1 = f === 1 ? 1 : -1;

  const lLeg = solveTwoBoneIK(pelvis, leftFootTarget, dim.thighLen, dim.shinLen, kneeBendDir);
  const rLeg = solveTwoBoneIK(pelvis, rightFootTarget, dim.thighLen, dim.shinLen, kneeBendDir);

  // Rifle is slung neatly across the back while boarding, so free arms swing naturally!
  const defLeftHand = leftHandTarget ?? relaxedLeftArm(chest.x, chest.y);
  const defRightHand = rightHandTarget ?? relaxedRightArm(chest.x, chest.y);
  const lArm = solveTwoBoneIK(leftShoulder, defLeftHand, dim.upperArmLen, dim.forearmLen, leftElbowOverride ?? elbowBendDir);
  const rArm = solveTwoBoneIK(rightShoulder, defRightHand, dim.upperArmLen, dim.forearmLen, rightElbowOverride ?? elbowBendDir);

  const weaponAng = f === 1 ? 0.42 : Math.PI - 0.42;
  s.pose = {
    pelvis,
    chest,
    neck,
    head,
    leftShoulder,
    rightShoulder,
    leftElbow: lArm.joint,
    rightElbow: rArm.joint,
    leftHand: lArm.end,
    rightHand: rArm.end,
    leftKnee: lLeg.joint,
    rightKnee: rLeg.joint,
    leftFoot: lLeg.end,
    rightFoot: rLeg.end,
    muzzlePos: vec2(chest.x + Math.cos(weaponAng) * 24, chest.y + Math.sin(weaponAng) * 24 + 5),
    weaponAngle: weaponAng,
  };
}
