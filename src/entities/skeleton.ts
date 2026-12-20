import { SOLDIER_DIMENSIONS, WEAPON_SPECS } from '../core/constants';
import { clamp, damp, lerp, solveTwoBoneIK, vec2, type Vec2 } from '../core/math';
import type { SkeletonPose, Soldier } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

/**
 * Creates a neutral resting SkeletonPose around (x, y).
 */
export function createInitialPose(x: number, y: number): SkeletonPose {
  return {
    pelvis: vec2(x, y - 24),
    chest: vec2(x, y - 41),
    neck: vec2(x, y - 44),
    head: vec2(x, y - 51),
    leftShoulder: vec2(x, y - 40),
    rightShoulder: vec2(x, y - 40),
    leftElbow: vec2(x + 6, y - 33),
    rightElbow: vec2(x - 4, y - 33),
    leftHand: vec2(x + 12, y - 32),
    rightHand: vec2(x + 4, y - 34),
    leftKnee: vec2(x + 3, y - 12),
    rightKnee: vec2(x - 3, y - 12),
    leftFoot: vec2(x + 5, y),
    rightFoot: vec2(x - 5, y),
    muzzlePos: vec2(x + 28, y - 36),
    weaponAngle: 0,
  };
}

/**
 * Detects terrain steps, crater rims, and trench walls ahead of the soldier
 * and initiates either smooth step-up or full hands-and-feet scramble/climb.
 */
export function tryDetectAndStartClimb(
  soldier: Soldier,
  terrain: BattlefieldTerrain,
  moveDir: 1 | -1
): boolean {
  if (soldier.climb.active || soldier.downed || soldier.inVehicleId !== null) return false;
  if ((soldier.climbCooldown ?? 0) > 0) return false;
  if (soldier.stance === 'prone') return false;

  const probeDistances = [10, 18, 28, 36];
  let bestRise = 0;
  let bestDist = 10;
  let bestTargetX = soldier.x + moveDir * 24;
  let bestTargetY = soldier.y;

  for (const distAhead of probeDistances) {
    const px = soldier.x + moveDir * distAhead;
    const surf = terrain.findSupportSurface(px, soldier.y - 12, false, 20);
    const rise = soldier.y - surf.y;
    const grade = rise / distAhead;
    // Ignore gentle/moderate walkable slopes (grade < 0.70); trigger crisp climb on real trench/crater walls!
    if (grade >= 0.7 && rise > bestRise) {
      bestRise = rise;
      bestDist = distAhead;
      bestTargetX = px;
      bestTargetY = surf.y;
    }
  }

  // Walkable slopes are handled seamlessly by ground snapping & IK stride without climb warping
  if (bestRise < 16 || bestRise / bestDist < 0.7) return false;
  if (bestRise > 86) return false; // Sheer wall too tall without jumping

  // Verify the crest levels off or is reachable
  const beyondY = terrain.findSupportSurface(bestTargetX + moveDir * 14, bestTargetY - 4, false, 18).y;
  const landedY = Math.min(bestTargetY, beyondY);
  const actualRise = soldier.y - landedY;
  if (actualRise < 15 || actualRise > 86) return false;

  const stepKind = actualRise < 32 ? 'step_up' : actualRise < 62 ? 'scramble' : 'vault';
  const duration = stepKind === 'step_up' ? 0.22 : stepKind === 'scramble' ? 0.32 : 0.39;

  soldier.climb = {
    active: true,
    progress: 0,
    duration,
    startX: soldier.x,
    startY: soldier.y,
    targetX: bestTargetX + moveDir * 10,
    targetY: landedY,
    dir: moveDir,
    rimPoint: vec2(bestTargetX - moveDir * 4, bestTargetY),
    stepKind,
  };
  soldier.stance = 'climbing';
  soldier.onGround = false;
  return true;
}

/**
 * Advances active climb interpolation and transitions cleanly once crested.
 */
export function updateClimbMovement(soldier: Soldier, dt: number): boolean {
  if (!soldier.climb.active) return false;

  const c = soldier.climb;
  const speedBoost = soldier.limbs.leftLegInjured || soldier.limbs.rightLegInjured ? 0.72 : 1.0;
  c.progress = clamp(c.progress + (dt * speedBoost) / c.duration, 0, 1);

  // Smooth ease-in-out curve with slight push-off burst
  const t = c.progress;
  const smoothT = t * t * (3 - 2 * t);
  // Rise slightly faster in early phase so feet clear the lip cleanly
  const riseT = Math.pow(t, 0.78);

  soldier.x = lerp(c.startX, c.targetX, smoothT);
  soldier.y = lerp(c.startY, c.targetY, riseT);
  soldier.vx = c.dir * 85;
  soldier.vy = 0;
  soldier.facing = c.dir;

  if (c.progress >= 1) {
    c.active = false;
    soldier.climbCooldown = 0.28;
    soldier.x = c.targetX;
    soldier.y = c.targetY;
    soldier.visualY = c.targetY;
    soldier.onGround = true;
    soldier.stance = 'stand';
    soldier.leftFootWorld = vec2(c.targetX - c.dir * 5, c.targetY);
    soldier.rightFootWorld = vec2(c.targetX + c.dir * 5, c.targetY);
    return false;
  }
  return true;
}

/**
 * Computes full articulated 14-joint SkeletonPose with 2-Bone IK,
 * terrain-probing footsteps, crater/trench climbing kinematics,
 * recoil kick, bandage/digging/carry poses, and injury limping.
 */
export function updateSoldierSkeleton(
  soldier: Soldier,
  terrain: BattlefieldTerrain,
  dt: number,
  healingTarget?: Soldier
): void {
  const dim = SOLDIER_DIMENSIONS;
  const speed = Math.abs(soldier.vx);
  const f = soldier.facing;
  const slope = terrain.getTerrainSlope(soldier.x, 12);
  const moveDirSign: 1 | -1 = speed > 10 ? (soldier.vx >= 0 ? 1 : -1) : f;
  // Positive when moving UPHILL (in screen Y-down coords: moving right while terrain rises means slope < 0)
  const uphillGrade = clamp(-slope * moveDirSign, 0, 1.1);
  const absSlope = clamp(Math.abs(slope), 0, 1.0);

  // 1. Determine Pelvis Position & Spine Angle
  let pelvisHeight = dim.pelvisHeightStanding;
  let spineAngle = 0; // 0 = upright (pointing straight up: vector (0,-1))

  soldier.peekBlend = damp(
    soldier.peekBlend,
    soldier.peeking && soldier.stance === 'crouch' ? 1 : 0,
    18,
    dt
  );

  const isBleedCollapsing = (soldier.bleedCollapseTimer ?? 0) > 0;
  const collapseT = isBleedCollapsing ? 1 - clamp((soldier.bleedCollapseTimer ?? 0) / 1.25, 0, 1) : 0;

  if (isBleedCollapsing) {
    // Smooth fatal bleed-out slump flat onto the mud
    const ease = collapseT * collapseT * (3 - 2 * collapseT);
    pelvisHeight = lerp(dim.pelvisHeightProne + 1.5, 2.2, ease);
    spineAngle = lerp(f * 0.34, f * (Math.PI * 0.5), ease) + clamp(slope, -0.35, 0.35);
  } else if (soldier.downed || !soldier.limbs.leftLegIntact || !soldier.limbs.rightLegIntact) {
    pelvisHeight = dim.pelvisHeightProne;
    // Prone body lies parallel to terrain slope
    spineAngle = f * (Math.PI * 0.44) + clamp(slope, -0.35, 0.35);
  } else if (soldier.stance === 'prone') {
    pelvisHeight = dim.pelvisHeightProne;
    spineAngle = f * (Math.PI * 0.45) + clamp(slope, -0.35, 0.35);
  } else if (soldier.stance === 'crouch') {
    pelvisHeight = lerp(dim.pelvisHeightCrouch, dim.pelvisHeightStanding - 1, soldier.peekBlend);
    // Lean slightly forward over comrade or own wound during active first aid, or rise slightly when peeking
    const healLean =
      soldier.healMode === 'ally'
        ? f * 0.42
        : soldier.healMode === 'self'
        ? f * 0.3
        : lerp(f * 0.22, f * 0.12, soldier.peekBlend);
    spineAngle = healLean;
  } else if (soldier.climb.active) {
    const ct = soldier.climb.progress;
    // Upright athletic mantle: slight purposeful forward lean (no ball-like tumbling/rolling forward!)
    const leanCurve = Math.sin(ct * Math.PI);
    pelvisHeight = lerp(dim.pelvisHeightCrouch + 5, dim.pelvisHeightStanding, ct);
    spineAngle = soldier.climb.dir * (0.16 + 0.14 * leanCurve);
  } else {
    // Standing / running lean capped naturally so uphill runs never look like pitching headfirst
    const isBackpedaling = Math.abs(soldier.vx) > 14 && Math.sign(soldier.vx) !== f;
    const rawRunLean = isBackpedaling
      ? clamp(soldier.vx / 480, -0.09, 0.09)
      : clamp(soldier.vx / 260, -0.18, 0.18);
    const uphillLean =
      uphillGrade > 0.15 && !isBackpedaling && speed > 14
        ? f * clamp((uphillGrade - 0.15) * 0.14, 0, 0.09)
        : 0;
    const carryLean = soldier.carryingSoldierId
      ? (soldier.draggingWounded ? -f * 0.28 : -f * 0.12)
      : soldier.carryingCrateId
      ? -f * 0.12
      : 0;
    const hitFlinch = soldier.hitStunTimer > 0 ? -f * 0.24 * clamp(soldier.hitStunTimer / 0.22, 0, 1) : 0;
    const startleFlinch = soldier.startleTimer > 0 ? f * 0.15 * clamp(soldier.startleTimer / 0.35, 0, 1) : 0;
    const suppHunch = soldier.suppression > 0.52 ? f * clamp((soldier.suppression - 0.52) / 0.48, 0, 1) * 0.18 : 0;
    const recoilBodyKick = -f * soldier.recoilKickVisual * 0.45;
    const combinedLean = clamp(
      rawRunLean + uphillLean + carryLean + hitFlinch + startleFlinch + suppHunch + recoilBodyKick,
      -0.32,
      0.34
    );
    spineAngle = damp(soldier.torsoLean, combinedLean, 16, dt);
    soldier.torsoLean = spineAngle;
    if (soldier.draggingWounded) {
      pelvisHeight = Math.min(pelvisHeight, dim.pelvisHeightCrouch + 2);
    }
  }

  // Subtle living breathing motion & startle knee-dip
  const nowSec = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
  const breathSpeed = soldier.hp < 50 || soldier.suppression > 0.4 ? 4.6 : 2.1;
  const breathAmp = soldier.hp < 50 ? 1.15 : 0.65;
  const breathOffset = Math.sin(nowSec * breathSpeed + soldier.id) * breathAmp;
  const startleDip = soldier.startleTimer > 0 ? clamp(soldier.startleTimer / 0.35, 0, 1) * 2.8 : 0;
  const suppDip =
    !soldier.downed && soldier.stance !== 'prone' && soldier.suppression > 0.52 && soldier.peekBlend < 0.2
      ? clamp((soldier.suppression - 0.52) / 0.48, 0, 1) * 3.8
      : 0;

  // Slight bob during locomotion (use grounded-or-coyote so tiny 1-frame slope bumps never strobe airborne pose!)
  const isGroundedForIK = soldier.onGround || (soldier.coyoteTimer > 0.035 && soldier.vy >= -40);
  const isWalking = isGroundedForIK && speed > 14 && !soldier.climb.active;
  const limpRatio =
    soldier.limbs.leftLegInjured || soldier.limbs.rightLegInjured ? 1.0 : 0.0;

  if (isWalking) {
    const strideFreq = soldier.stance === 'prone' ? 0.045 : 0.056;
    soldier.gaitPhase = (soldier.gaitPhase + speed * dt * strideFreq) % (Math.PI * 2);
    soldier.gaitWeight = damp(soldier.gaitWeight, 1, 14, dt);
  } else {
    soldier.gaitWeight = damp(soldier.gaitWeight, 0, 12, dt);
  }

  const baseY = soldier.visualY ?? soldier.y;
  // Slightly crouch pelvis on slopes so trailing foot always stays firmly planted on the hill instead of dangling
  const slopePelvisSink =
    !soldier.downed && soldier.stance !== 'prone' && !soldier.climb.active && isGroundedForIK
      ? clamp(absSlope * (soldier.stance === 'stand' ? 3.0 : 1.6), 0, soldier.stance === 'stand' ? 2.8 : 1.4)
      : 0;
  const walkBob =
    isWalking && soldier.stance !== 'prone'
      ? Math.abs(Math.sin(soldier.gaitPhase)) * 1.15 * soldier.gaitWeight +
        (limpRatio > 0 ? Math.max(0, Math.sin(soldier.gaitPhase)) * 2.6 : 0)
      : 0;

  const pelvis: Vec2 = vec2(soldier.x, baseY - pelvisHeight + slopePelvisSink + walkBob + startleDip + suppDip);

  // Spine direction (upward from pelvis)
  const spineDirX = Math.sin(spineAngle);
  const spineDirY = -Math.cos(spineAngle);

  const chest = vec2(
    pelvis.x + spineDirX * (dim.torsoLen - breathOffset * 0.4),
    pelvis.y + spineDirY * (dim.torsoLen - breathOffset * 0.4)
  );
  const neck = vec2(
    chest.x + spineDirX * 3.5,
    chest.y + spineDirY * 3.5
  );

  // Head tilts subtly toward aim angle, flinches down on explosions, or looks around during idle
  const aimLocalX = Math.cos(soldier.aimAngle);
  const headPitch = clamp(Math.sin(soldier.aimAngle) * 0.25, -0.35, 0.35);
  const lookScan =
    soldier.idleGesture === 'look_around'
      ? Math.sin((soldier.idleGestureTimer / Math.max(0.1, soldier.idleGestureDuration)) * Math.PI * 2) * 2.4
      : 0;
  const head = vec2(
    neck.x + (spineDirX * 0.7 + aimLocalX * 0.15) * 6.5 + lookScan,
    neck.y + (spineDirY * 0.85 + headPitch * 0.25) * 6.5 + startleDip * 0.65 + collapseT * 3.8
  );

  const leftShoulder = vec2(chest.x - f * 2.2, chest.y + 1.5);
  const rightShoulder = vec2(chest.x + f * 2.2, chest.y + 1.5);

  // 2. Foot IK Targets (Terrain Probing, Step-Up Knee Lift, Climb Rim Footing!)
  let leftFootTarget: Vec2;
  let rightFootTarget: Vec2;

  if (soldier.climb.active) {
    const c = soldier.climb;
    const t = c.progress;
    const rim = c.rimPoint;
    const dir = c.dir;

    // Lead leg (right when facing right, left when facing left) lifts high onto the protrusion!
    const leadLift = Math.sin(clamp(t * 2.1, 0, 1) * Math.PI) * 14;
    const leadOnRimX = lerp(c.startX + dir * 4, rim.x + dir * 6, clamp(t * 1.9, 0, 1));
    const leadOnRimY =
      lerp(c.startY, rim.y, clamp(t * 2.0, 0, 1)) - leadLift * (t < 0.48 ? 1 : 0);

    // Trailing leg pushes off the lower crater/trench wall, then swings up after t > 0.45
    const trailT = clamp((t - 0.35) / 0.65, 0, 1);
    const trailLift = Math.sin(trailT * Math.PI) * 16;
    const trailX = lerp(c.startX - dir * 8, c.targetX - dir * 4, trailT);
    const trailY = lerp(c.startY, c.targetY, trailT) - trailLift;

    if (dir === 1) {
      rightFootTarget = vec2(leadOnRimX, leadOnRimY);
      leftFootTarget = vec2(trailX, trailY);
    } else {
      leftFootTarget = vec2(leadOnRimX, leadOnRimY);
      rightFootTarget = vec2(trailX, trailY);
    }
  } else if (soldier.downed || soldier.stance === 'prone' || !soldier.limbs.leftLegIntact || !soldier.limbs.rightLegIntact) {
    // Prone / Crawling legs behind pelvis conforming to terrain
    const crawlCycle = Math.sin(soldier.gaitPhase);
    const backOffsetL = -f * (22 + crawlCycle * 5 * soldier.gaitWeight);
    const backOffsetR = -f * (22 - crawlCycle * 5 * soldier.gaitWeight);
    leftFootTarget = vec2(
      pelvis.x + backOffsetL,
      terrain.getTerrainY(pelvis.x + backOffsetL) - Math.max(0, crawlCycle) * 3 * soldier.gaitWeight
    );
    rightFootTarget = vec2(
      pelvis.x + backOffsetR,
      terrain.getTerrainY(pelvis.x + backOffsetR) - Math.max(0, -crawlCycle) * 3 * soldier.gaitWeight
    );
  } else if (!isGroundedForIK) {
    // Airborne tuck
    const tuck = clamp(soldier.vy * 0.015, -6, 7);
    leftFootTarget = vec2(pelvis.x - f * 7, pelvis.y + 20 + tuck);
    rightFootTarget = vec2(pelvis.x + f * 9, pelvis.y + 17 + tuck);
  } else if (speed > 14) {
    // Dynamic locomotion conforming cleanly to slopes — shorten stride slightly uphill so knees never over-fold
    // and trailing foot never over-extends past max leg reach!
    const moveDir: 1 | -1 = soldier.vx >= 0 ? 1 : -1;
    const isBackpedaling = moveDir !== f;
    const baseStride = soldier.stance === 'crouch' ? 7.2 : 9.2;
    const slopeStrideScale = clamp(1 - absSlope * 0.34, 0.62, 1);
    const strideLen = (isBackpedaling ? baseStride * 0.76 : baseStride) * slopeStrideScale;
    const phaseL = soldier.gaitPhase;
    const phaseR = soldier.gaitPhase + Math.PI;
    const maxFootHeight = pelvis.y + 11.5; // Prevents knee from folding awkwardly up to chest without pinning feet down

    const computeStrideFoot = (phase: number, isInjured: boolean): Vec2 => {
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const offsetX = c * strideLen * moveDir * (isInjured ? 0.65 : 1);
      const fx = soldier.x + offsetX;
      // Follow continuous terrain height when grounded on earth (prevents platform-edge snaps)
      const surfY =
        soldier.platformId !== null
          ? terrain.findSupportSurface(fx, baseY - 2, false, 18).y
          : terrain.getTerrainY(fx);
      const clampedSurfY = clamp(surfY, baseY - 10, baseY + 10);
      const liftAmp = soldier.stance === 'crouch' ? 4.2 : isBackpedaling ? 4.8 : uphillGrade > 0.2 ? 4.8 : 6.0;
      const baseLift = Math.max(0, -s) * liftAmp;
      return vec2(fx, Math.max(maxFootHeight, clampedSurfY - baseLift));
    };

    leftFootTarget = computeStrideFoot(phaseL, soldier.limbs.leftLegInjured);
    rightFootTarget = computeStrideFoot(phaseR, soldier.limbs.rightLegInjured);
  } else {
    // Standing / crouching planted stance conforming cleanly to local terrain slope
    const spread = (soldier.stance === 'crouch' ? 8.5 : 7.0) * clamp(1 - absSlope * 0.25, 0.7, 1);
    const lx = soldier.x - f * spread;
    const rx = soldier.x + f * spread;
    const sampleY = (px: number) =>
      soldier.platformId !== null ? terrain.findSupportSurface(px, baseY - 2, false, 18).y : terrain.getTerrainY(px);
    const ly = clamp(sampleY(lx), baseY - 10, baseY + 10);
    const ry = clamp(sampleY(rx), baseY - 10, baseY + 10);
    leftFootTarget = vec2(lx, Math.max(pelvis.y + 11.5, ly));
    rightFootTarget = vec2(rx, Math.max(pelvis.y + 11.5, ry));
  }

  // Keep X and Y foot damping matched & crisp so feet never sink ahead into rising slopes
  if (Math.abs(soldier.leftFootWorld.x - leftFootTarget.x) > 30) {
    soldier.leftFootWorld = { ...leftFootTarget };
    soldier.rightFootWorld = { ...rightFootTarget };
  } else {
    soldier.leftFootWorld.x = damp(soldier.leftFootWorld.x, leftFootTarget.x, 28, dt);
    soldier.leftFootWorld.y = damp(soldier.leftFootWorld.y, leftFootTarget.y, 28, dt);
    soldier.rightFootWorld.x = damp(soldier.rightFootWorld.x, rightFootTarget.x, 28, dt);
    soldier.rightFootWorld.y = damp(soldier.rightFootWorld.y, rightFootTarget.y, 28, dt);
  }

  // Knees bend forward relative to facing (+1 when facing right bends knee forward? Wait: check angle math!)
  // In screen space (Y down): pelvis -> foot points mostly +Y (angle ~ +PI/2).
  // Adding +angle rotates clockwise toward -X (left); subtracting -angle rotates counter-clockwise toward +X (right)!
  const kneeBendDir: 1 | -1 = f === 1 ? -1 : 1;

  const leftLegIK = solveTwoBoneIK(
    pelvis,
    soldier.leftFootWorld,
    dim.thighLen,
    dim.shinLen,
    kneeBendDir
  );
  const rightLegIK = solveTwoBoneIK(
    pelvis,
    soldier.rightFootWorld,
    dim.thighLen,
    dim.shinLen,
    kneeBendDir
  );

  // 3. Arm IK & Weapon / Climb / Carry / Bandage Kinematics
  const activeSlot = soldier.slots[soldier.activeSlot];
  const isUnarmed = !activeSlot;
  const isVisualCarry =
    !soldier.isPlayer &&
    (soldier.aiVisualCarry === 'fuel' ||
      soldier.aiVisualCarry === 'shell' ||
      soldier.aiVisualCarry === 'medical');
  const weaponSpec = activeSlot ? WEAPON_SPECS[activeSlot.weaponId] : WEAPON_SPECS.rifle;
  const effectiveAimAngle = soldier.aimAngle + soldier.recoilAngle;
  const cosA = Math.cos(effectiveAimAngle);
  const sinA = Math.sin(effectiveAimAngle);
  const perpX = -sinA * f;
  const perpY = cosA * f;
  const restHandY =
    soldier.stance === 'crouch'
      ? pelvis.y + 2.5
      : pelvis.y - 1.5 + breathOffset * 0.55;
  const relaxedRightHand = vec2(rightShoulder.x + f * 1.8, restHandY);
  const relaxedLeftHand = vec2(leftShoulder.x - f * 1.2, restHandY + 0.8);

  let leftHandTarget: Vec2;
  let rightHandTarget: Vec2;
  let muzzlePos = vec2(chest.x + cosA * weaponSpec.muzzleLength, chest.y + sinA * weaponSpec.muzzleLength);
  let smokeEmberPos: Vec2 | undefined;

  if (isBleedCollapsing) {
    // Limp final collapse: hands lose strength & fall open onto the mud
    const ease = collapseT * collapseT * (3 - 2 * collapseT);
    const mudY = terrain.getTerrainY(chest.x + f * 6) - 1;
    rightHandTarget = vec2(
      lerp(chest.x + f * 8, chest.x + f * 15, ease),
      lerp(chest.y + 4, mudY, ease)
    );
    leftHandTarget = vec2(
      lerp(chest.x + f * 2, chest.x - f * 10, ease),
      lerp(chest.y + 5, mudY, ease)
    );
  } else if (soldier.downed) {
    // Downed soldier drags forward with arms or clutches chest
    const reach = Math.sin(soldier.gaitPhase) * 6;
    rightHandTarget = vec2(chest.x + f * (11 + reach), terrain.getTerrainY(chest.x + f * 12) - 2);
    leftHandTarget = vec2(chest.x + f * 4, chest.y + 4);
  } else if (soldier.desertionState === 'surrendered' || soldier.desertionState === 'captured') {
    // Both hands raised high in surrender / while being marched off as a POW!
    const tremble = Math.sin(performance.now() * 0.015 + soldier.id) * (soldier.desertionState === 'captured' ? 0.6 : 1.2);
    rightHandTarget = vec2(head.x + f * 5, head.y - 12 + tremble);
    leftHandTarget = vec2(head.x - f * 4, head.y - 13 - tremble);
  } else if (soldier.desertionState === 'fleeing') {
    // Panic sprint with weapon discarded & arms pumping wildly
    const pump = Math.sin(soldier.gaitPhase) * 9;
    rightHandTarget = vec2(rightShoulder.x + f * 8 + pump, chest.y + 6);
    leftHandTarget = vec2(leftShoulder.x + f * 8 - pump, chest.y + 5);
  } else if (soldier.climb.active && soldier.climb.stepKind !== 'step_up') {
    // Hands actively press & haul on the crater/trench rim protrusion!
    const c = soldier.climb;
    const t = c.progress;
    const rim = c.rimPoint;
    if (t < 0.72) {
      // Both/free hands plant onto the protrusion and push torso up!
      rightHandTarget = vec2(rim.x + c.dir * 3, rim.y - 2);
      leftHandTarget = vec2(rim.x - c.dir * 3, rim.y);
    } else {
      // Releasing from rim back toward weapon
      const backT = (t - 0.72) / 0.28;
      rightHandTarget = vec2(
        lerp(rim.x + c.dir * 3, rightShoulder.x + cosA * 10, backT),
        lerp(rim.y - 2, rightShoulder.y + sinA * 10, backT)
      );
      leftHandTarget = vec2(
        lerp(rim.x - c.dir * 3, leftShoulder.x + cosA * 16, backT),
        lerp(rim.y, leftShoulder.y + sinA * 16, backT)
      );
    }
  } else if (soldier.carryingCrateId !== null || isVisualCarry) {
    // Both arms heft ammo/fuel/shell/medical crate naturally in front of chest
    const bob = Math.sin(soldier.gaitPhase * 2) * 1.4 * soldier.gaitWeight;
    const drop = isVisualCarry ? 6 : 2;
    rightHandTarget = vec2(chest.x + f * 9.5, chest.y + drop + bob);
    leftHandTarget = vec2(chest.x + f * 12.5, chest.y + drop - 2 + bob);
  } else if (soldier.operatingNodeId !== null) {
    // Both hands grip tripod-mounted heavy machine gun handles firmly behind sandbags
    const vib = soldier.fireCooldown > 0 ? Math.sin(nowSec * 90) * 1.1 : 0;
    rightHandTarget = vec2(chest.x + f * 9 + vib, chest.y + 2.5);
    leftHandTarget = vec2(chest.x + f * 15 - vib * 0.5, chest.y + 0.5);
  } else if (soldier.carryingSoldierId !== null) {
    if (soldier.draggingWounded) {
      // Low combat drag: lean back and reach both hands behind onto comrade's collar/shoulders
      leftHandTarget = vec2(pelvis.x - f * 12, pelvis.y + 4);
      rightHandTarget = vec2(pelvis.x - f * 8, pelvis.y + 7);
    } else {
      // Fireman's carry: one arm holds comrade across shoulder, other aims pistol/balances
      leftHandTarget = vec2(chest.x - f * 4, chest.y - 6);
      rightHandTarget = vec2(rightShoulder.x + cosA * 13, rightShoulder.y + sinA * 13);
    }
  } else if (soldier.healMode !== 'none') {
    // Multi-stage realistic first-aid animation!
    const p = clamp(soldier.healProgress, 0, 1);

    if (soldier.healMode === 'ally' && healingTarget) {
      // Treating a wounded comrade: reach pouch -> wrap gauze around comrade's chest/torso -> tie off!
      const patientPt = vec2(
        (healingTarget.pose.chest.x + healingTarget.pose.pelvis.x) * 0.5,
        (healingTarget.pose.chest.y + healingTarget.pose.pelvis.y) * 0.5
      );
      if (p < 0.24) {
        // Stage 1: Pull field dressing from belt/pouch
        const pullT = p / 0.24;
        rightHandTarget = vec2(lerp(pelvis.x + f * 2, chest.x + f * 8, pullT), lerp(pelvis.y, chest.y + 4, pullT));
        leftHandTarget = vec2(lerp(chest.x + f * 4, patientPt.x, pullT * 0.6), lerp(chest.y + 4, patientPt.y, pullT * 0.6));
      } else if (p < 0.86) {
        // Stage 2: Hands circle around patient's wound wrapping white gauze!
        const wrapAngle = ((p - 0.24) / 0.62) * Math.PI * 6;
        const radX = Math.cos(wrapAngle) * 7.5;
        const radY = Math.sin(wrapAngle) * 5.5;
        rightHandTarget = vec2(patientPt.x + radX, patientPt.y + radY);
        leftHandTarget = vec2(patientPt.x - radX * 0.7, patientPt.y - radY * 0.7);
      } else {
        // Stage 3: Pull both hands outward slightly to tie the bandage knot tight
        const tieT = (p - 0.86) / 0.14;
        const spread = Math.sin(tieT * Math.PI) * 8;
        rightHandTarget = vec2(patientPt.x + f * 5 + spread, patientPt.y - 2);
        leftHandTarget = vec2(patientPt.x - f * 5 - spread, patientPt.y - 2);
      }
    } else {
      // Self first-aid: determine actual wound location (leg/arm/torso)
      let woundAnchor = vec2(chest.x + f * 3, (chest.y + pelvis.y) * 0.5);
      if (soldier.limbs.rightLegInjured || (soldier.woundZones.rightLeg ?? 0) > 0) {
        woundAnchor = vec2(pelvis.x + f * 6, pelvis.y + 8);
      } else if (soldier.limbs.leftLegInjured || (soldier.woundZones.leftLeg ?? 0) > 0) {
        woundAnchor = vec2(pelvis.x - f * 2, pelvis.y + 8);
      } else if (soldier.limbs.leftArmInjured || (soldier.woundZones.leftArm ?? 0) > 0) {
        woundAnchor = vec2(leftShoulder.x + f * 4, leftShoulder.y + 7);
      }

      if (p < 0.22) {
        // Stage 1: Reach down to hip med-pouch to retrieve gauze roll
        const pullT = p / 0.22;
        rightHandTarget = vec2(pelvis.x - f * 3, pelvis.y - 1);
        leftHandTarget = vec2(lerp(chest.x + f * 5, woundAnchor.x, pullT), lerp(chest.y + 3, woundAnchor.y, pullT));
      } else if (p < 0.85) {
        // Stage 2: Wrap bandage around injured limb/torso rhythmically
        const wrapAngle = ((p - 0.22) / 0.63) * Math.PI * 6;
        rightHandTarget = vec2(
          woundAnchor.x + Math.cos(wrapAngle) * 6.5,
          woundAnchor.y + Math.sin(wrapAngle) * 4.5
        );
        leftHandTarget = vec2(
          woundAnchor.x - Math.cos(wrapAngle) * 5.0,
          woundAnchor.y - Math.sin(wrapAngle) * 3.5
        );
      } else {
        // Stage 3: Pull tight & cinch knot
        const tieT = (p - 0.85) / 0.15;
        const pull = Math.sin(tieT * Math.PI) * 7.5;
        rightHandTarget = vec2(woundAnchor.x + f * (4 + pull), woundAnchor.y - 2);
        leftHandTarget = vec2(woundAnchor.x - f * (3 + pull), woundAnchor.y - 1);
      }
    }
  } else if (soldier.meleeAnimTimer > 0) {
    // Crisp rifle-butt / shovel forward bash arc
    const mPhase = Math.sin(clamp(soldier.meleeAnimTimer / 0.24, 0, 1) * Math.PI);
    const bash = mPhase * 15;
    rightHandTarget = vec2(chest.x + f * (10 + bash), chest.y + 2 - mPhase * 4);
    leftHandTarget = vec2(chest.x + f * (15 + bash), chest.y + 4 - mPhase * 2);
    muzzlePos = vec2(rightHandTarget.x + f * 10, rightHandTarget.y);
  } else if (activeSlot?.weaponId === 'shovel') {
    // Shovel swing / dig posture
    const digPhase = soldier.digCooldown > 0 ? Math.sin((soldier.digCooldown / 0.28) * Math.PI) : 0;
    const thrust = digPhase * 12;
    rightHandTarget = vec2(chest.x + f * (6 + thrust * 0.6), chest.y + 5 + thrust * 0.7);
    leftHandTarget = vec2(chest.x + f * (13 + thrust * 0.8), chest.y + 9 + thrust * 0.9);
    muzzlePos = vec2(leftHandTarget.x + f * 8, leftHandTarget.y + 6);
  } else if (soldier.stance === 'prone' && speed > 14) {
    // Crawling arms pull forward in mud while cradling weapon
    const crawlArm = Math.sin(soldier.gaitPhase) * 7;
    rightHandTarget = vec2(rightShoulder.x + f * (12 + crawlArm), chest.y + 5);
    leftHandTarget = vec2(leftShoulder.x + f * (14 - crawlArm), chest.y + 4);
  } else if (soldier.idleGesture !== 'none' && speed < 14 && !soldier.reloading && soldier.fireCooldown <= 0) {
    // Living human micro-habits when holding quiet cover / lull / depot!
    const gt = clamp(soldier.idleGestureTimer / Math.max(0.1, soldier.idleGestureDuration), 0, 1);
    const arc = Math.sin(gt * Math.PI);
    const shoulderCenter = vec2(
      (leftShoulder.x + rightShoulder.x) * 0.5,
      (leftShoulder.y + rightShoulder.y) * 0.5
    );

    if (soldier.idleGesture === 'adjust_helmet') {
      rightHandTarget = vec2(
        lerp(isUnarmed ? relaxedRightHand.x : shoulderCenter.x + f * 7, head.x + f * 2, arc),
        lerp(isUnarmed ? relaxedRightHand.y : shoulderCenter.y + 2, head.y - 4, arc)
      );
      leftHandTarget = isUnarmed ? relaxedLeftHand : vec2(shoulderCenter.x + f * 12, shoulderCenter.y + 5);
    } else if (soldier.idleGesture === 'wipe_rain') {
      const swipe = Math.sin(gt * Math.PI * 2) * 3.5;
      rightHandTarget = isUnarmed ? relaxedRightHand : vec2(shoulderCenter.x + f * 7, shoulderCenter.y + 3);
      leftHandTarget = vec2(
        lerp(isUnarmed ? relaxedLeftHand.x : shoulderCenter.x + f * 12, head.x + f * 4 + swipe, arc),
        lerp(isUnarmed ? relaxedLeftHand.y : shoulderCenter.y + 4, head.y + 0.5, arc)
      );
    } else if (soldier.idleGesture === 'warm_hands') {
      const rub = Math.sin(gt * Math.PI * 6) * 2.2;
      rightHandTarget = vec2(neck.x + f * 6, neck.y + 2 + rub);
      leftHandTarget = vec2(neck.x + f * 7, neck.y + 3 - rub);
    } else if (soldier.idleGesture === 'check_rifle') {
      if (isUnarmed) {
        rightHandTarget = relaxedRightHand;
        leftHandTarget = relaxedLeftHand;
      } else {
        const tap = Math.abs(Math.sin(gt * Math.PI * 3)) * 3;
        rightHandTarget = vec2(shoulderCenter.x + f * 7, shoulderCenter.y + 1);
        leftHandTarget = vec2(shoulderCenter.x + f * 13, shoulderCenter.y + 5 - tap);
      }
    } else if (soldier.idleGesture === 'binoculars') {
      // Officer raises field binoculars cleanly to eyes scanning the horizon ahead
      const raise = gt < 0.2 ? gt / 0.2 : gt > 0.82 ? (1 - gt) / 0.18 : 1;
      const scanY = Math.sin(gt * Math.PI * 2) * 1.4;
      rightHandTarget = vec2(
        lerp(shoulderCenter.x + f * 6, head.x + f * 5.2, raise),
        lerp(shoulderCenter.y + 3, head.y - 0.5 + scanY, raise)
      );
      leftHandTarget = vec2(
        lerp(shoulderCenter.x + f * 8, head.x + f * 3.8, raise),
        lerp(shoulderCenter.y + 4, head.y + 0.5 + scanY, raise)
      );
    } else if (soldier.idleGesture === 'load_ammo') {
      // Pressing individual brass rounds calmly into a magazine during quiet trench waits
      const press = Math.sin(gt * Math.PI * 8) * 2.4;
      rightHandTarget = vec2(chest.x + f * 8, chest.y + 7.5 + press * 0.6);
      leftHandTarget = vec2(chest.x + f * 10.5, chest.y + 8.5 - press * 0.4);
    } else if (soldier.idleGesture === 'shake_helmet') {
      // Tilts helmet slightly off brow and shakes rainwater off brim
      const flick = Math.sin(gt * Math.PI * 6) * 3.2;
      rightHandTarget = vec2(
        lerp(isUnarmed ? relaxedRightHand.x : shoulderCenter.x + f * 6, head.x + f * 5 + flick, arc),
        lerp(isUnarmed ? relaxedRightHand.y : shoulderCenter.y + 3, head.y - 3, arc)
      );
      leftHandTarget = isUnarmed ? relaxedLeftHand : vec2(shoulderCenter.x + f * 12, shoulderCenter.y + 5);
    } else if (soldier.idleGesture === 'smoke_ember') {
      const puff = gt < 0.55 ? Math.sin((gt / 0.55) * Math.PI * 0.5) : Math.cos(((gt - 0.55) / 0.45) * Math.PI * 0.5);
      rightHandTarget = isUnarmed ? relaxedRightHand : vec2(shoulderCenter.x + f * 7, shoulderCenter.y + 4);
      leftHandTarget = vec2(
        lerp(chest.x + f * 8, head.x + f * 4.5, puff),
        lerp(chest.y + 5, head.y + 2.5, puff)
      );
      smokeEmberPos = vec2(leftHandTarget.x + f * 1.5, leftHandTarget.y - 0.5);
    } else if (soldier.idleGesture === 'write_letter') {
      // Holds a small folded letter in left hand while penning quietly with right
      const scribble = Math.sin(gt * Math.PI * 10) * 1.4;
      leftHandTarget = vec2(chest.x + f * 9, chest.y + 6.5);
      rightHandTarget = vec2(chest.x + f * (11.5 + scribble * 0.5), chest.y + 5.8 + scribble * 0.6);
    } else if (soldier.idleGesture === 'sharpen_shovel') {
      // Rhythmic short strokes whetting a field shovel edge during calm trench lull
      const stroke = Math.sin(gt * Math.PI * 8) * 3.2;
      leftHandTarget = vec2(chest.x + f * 9, chest.y + 8);
      rightHandTarget = vec2(chest.x + f * (11 + stroke), chest.y + 5.5 + stroke * 0.4);
    } else {
      // look_around: relaxes gun barrel lower, or hands hang naturally if unarmed
      rightHandTarget = isUnarmed ? relaxedRightHand : vec2(shoulderCenter.x + f * 7, shoulderCenter.y + 3);
      leftHandTarget = isUnarmed ? relaxedLeftHand : vec2(shoulderCenter.x + f * 15, shoulderCenter.y + 5);
    }
  } else if (isUnarmed) {
    // Natural empty-handed arm pose: relaxed hanging at sides when idle, opposite pendulum swing when moving
    if (soldier.stance === 'prone') {
      rightHandTarget = vec2(chest.x + f * 10, pelvis.y + 3);
      leftHandTarget = vec2(chest.x + f * 12, pelvis.y + 2);
    } else if (speed > 14 && soldier.onGround) {
      const moveDir: 1 | -1 = soldier.vx >= 0 ? 1 : -1;
      const swing = Math.cos(soldier.gaitPhase) * moveDir;
      const swingAmp = (soldier.stance === 'crouch' ? 5.2 : 8.6) * clamp(speed / 110, 0.6, 1.2);
      const liftR = Math.abs(swing) * 2.4 + (swing * f > 0 ? 1.2 : 0.4);
      const liftL = Math.abs(swing) * 2.4 + (-swing * f > 0 ? 1.2 : 0.4);
      rightHandTarget = vec2(rightShoulder.x + f * 1.2 + swing * swingAmp, restHandY - liftR);
      leftHandTarget = vec2(leftShoulder.x - f * 1.0 - swing * swingAmp, restHandY - liftL);
    } else if (!soldier.onGround) {
      // Airborne unarmed balance
      rightHandTarget = vec2(rightShoulder.x + f * 6, chest.y + 9);
      leftHandTarget = vec2(leftShoulder.x - f * 5, chest.y + 8);
    } else {
      // Standing or crouching relaxed empty hands
      rightHandTarget = relaxedRightHand;
      leftHandTarget = relaxedLeftHand;
    }
  } else {
    // Standard tactical firearm grip with recoil kickback & reload animation
    const kick = soldier.recoilKickVisual * 6.5;
    const stockDist = (activeSlot?.weaponId === 'pistol' ? 9 : 7) - kick;
    const foreDist = (activeSlot?.weaponId === 'pistol' ? 11 : 17) - kick;

    const shoulderCenter = vec2(
      (leftShoulder.x + rightShoulder.x) * 0.5,
      (leftShoulder.y + rightShoulder.y) * 0.5
    );
    rightHandTarget = vec2(
      shoulderCenter.x + cosA * stockDist + perpX * 1.5,
      shoulderCenter.y + sinA * stockDist + perpY * 1.5
    );

    if (soldier.reloading) {
      // Support hand dips to chest magazine pouch and inserts mag
      const rCycle = Math.sin(soldier.reloadTimer * 7);
      leftHandTarget = vec2(
        pelvis.x + f * 5 + rCycle * 3,
        lerp(pelvis.y - 8, shoulderCenter.y + sinA * 10, 0.5 + 0.5 * rCycle)
      );
    } else {
      leftHandTarget = vec2(
        shoulderCenter.x + cosA * foreDist + perpX * 0.8,
        shoulderCenter.y + sinA * foreDist + perpY * 0.8
      );
    }

    muzzlePos = vec2(
      shoulderCenter.x + cosA * (weaponSpec.muzzleLength - kick),
      shoulderCenter.y + sinA * (weaponSpec.muzzleLength - kick)
    );
  }

  // Elbows bend downward/backward naturally
  const elbowBendDir: 1 | -1 = f === 1 ? 1 : -1;
  const leftArmIK = solveTwoBoneIK(
    leftShoulder,
    leftHandTarget,
    dim.upperArmLen,
    dim.forearmLen,
    elbowBendDir
  );
  const rightArmIK = solveTwoBoneIK(
    rightShoulder,
    rightHandTarget,
    dim.upperArmLen,
    dim.forearmLen,
    elbowBendDir
  );

  soldier.pose = {
    pelvis,
    chest,
    neck,
    head,
    leftShoulder,
    rightShoulder,
    leftElbow: leftArmIK.joint,
    rightElbow: rightArmIK.joint,
    leftHand: leftArmIK.end,
    rightHand: rightArmIK.end,
    leftKnee: leftLegIK.joint,
    rightKnee: rightLegIK.joint,
    leftFoot: leftLegIK.end,
    rightFoot: rightLegIK.end,
    muzzlePos,
    weaponAngle: effectiveAimAngle,
    smokeEmberPos,
  };
}
