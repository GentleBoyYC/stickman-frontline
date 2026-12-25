import { clamp } from '../../core/math';
import type { PlayerNation, RagdollBody, Soldier, WeaponId } from '../../core/types';
import { resolveVisualFaction } from '../flags';
import type { MapThemeConfig } from '../mapThemes';
import type { GLBatcher2D } from './batcher';
import type { GLTextureManager } from './texturesGL';

const INK = '#0b0d0e';
const WOUND_RED = '#8b0f18';
const GAUZE = '#e2dfd5';

/**
 * High-detail WebGL2 stickman soldier matching the authentic Canvas2D ink-silhouette art style:
 * dark #0b0d0e limbs with thin faction rim-light, olive/crimson chest webbing, Brodie/angular/officer
 * helmets with wet specular glint, role backpacks & gear, 8 distinct weapon silhouettes, smoking glow,
 * healing ring, dragged comrade, idle props, and status badges.
 */
export function drawSoldierGL(
  batch: GLBatcher2D,
  textures: GLTextureManager,
  s: Soldier,
  healingPatient: Soldier | undefined,
  lightRim: { dir: number; strength: number } | undefined,
  playerNation: PlayerNation,
  theme: MapThemeConfig,
  time: number
): void {
  const p = s.pose;
  if (
    !Number.isFinite(s.x) || !Number.isFinite(s.y) ||
    !p || !Number.isFinite(p.head.x) || !Number.isFinite(p.chest.x) || !Number.isFinite(p.pelvis.x)
  ) {
    return;
  }

  const isAllies = resolveVisualFaction(s.faction, playerNation) === 'allies';
  const isBleedCollapsing = (s.bleedCollapseTimer ?? 0) > 0;
  const isPale = isBleedCollapsing || s.blood < 30;
  const rimStrength = lightRim && Number.isFinite(lightRim.strength) ? clamp(lightRim.strength, 0, 1) : 0;
  const rimColor = isPale
    ? theme.entities.paleRimColor
    : isAllies
    ? theme.entities.alliesRimColor
    : theme.entities.enemiesRimColor;
  const accentColor = isAllies ? '#73885f' : '#944343';

  const drawSeg = (x0: number, y0: number, x1: number, y1: number, w: number, col: string) => {
    batch.fillCapsule(x0, y0, x1, y1, w + 1.35, rimColor);
    batch.fillCapsule(x0, y0, x1, y1, w, col);
  };

  // Ground contact shadow
  if ((s.onGround || s.coyoteTimer > 0.04) && !s.boarding) {
    const shW = s.stance === 'prone' ? 20 : s.stance === 'crouch' ? 11.5 : 9.5;
    batch.fillEllipse(s.x, (s.visualY ?? s.y) + 1, shW, 2.7, 0, 'rgba(0,0,0,0.36)', 1, 10);
  }

  // Growing blood pool during fatal bleed collapse
  if (isBleedCollapsing) {
    const ct = 1 - clamp((s.bleedCollapseTimer ?? 0) / 1.25, 0, 1);
    batch.fillEllipse(s.x, s.y + 1, 8 + ct * 18, 2.4 + ct * 1.4, 0, 'rgba(88,10,16,1)', 0.28 + ct * 0.34, 10);
  }

  // Back leg & arm
  if (s.limbs.leftLegIntact) {
    drawSeg(p.pelvis.x, p.pelvis.y, p.leftKnee.x, p.leftKnee.y, 3.6, INK);
    drawSeg(p.leftKnee.x, p.leftKnee.y, p.leftFoot.x, p.leftFoot.y, 3.2, INK);
    if ((s.woundZones.leftLeg ?? 0) > 0) batch.strokeLine(p.pelvis.x, p.pelvis.y, p.leftKnee.x, p.leftKnee.y, 2.2, WOUND_RED);
    if (s.dressedZones.leftLeg) batch.strokeLine(p.pelvis.x, p.pelvis.y, p.leftKnee.x, p.leftKnee.y, 2.6, GAUZE);
  } else {
    drawSeg(p.pelvis.x, p.pelvis.y, p.pelvis.x - s.facing * 4, p.pelvis.y + 6, 3.4, '#8a141c');
  }

  if (s.limbs.leftArmIntact) {
    drawSeg(p.leftShoulder.x, p.leftShoulder.y, p.leftElbow.x, p.leftElbow.y, 3.0, INK);
    drawSeg(p.leftElbow.x, p.leftElbow.y, p.leftHand.x, p.leftHand.y, 2.8, INK);
    if ((s.woundZones.leftArm ?? 0) > 0) batch.strokeLine(p.leftShoulder.x, p.leftShoulder.y, p.leftElbow.x, p.leftElbow.y, 1.9, WOUND_RED);
    if (s.dressedZones.leftArm) batch.strokeLine(p.leftElbow.x, p.leftElbow.y, p.leftHand.x, p.leftHand.y, 2.1, GAUZE);
  }

  // Torso, webbing accent & enemy trenchcoat tail
  drawSeg(p.pelvis.x, p.pelvis.y, p.chest.x, p.chest.y, 4.6, INK);
  batch.strokeLine(p.pelvis.x, p.pelvis.y, p.chest.x, p.chest.y, 2.2, accentColor);
  if (!isAllies && !s.downed && !(s.isPlayer && !s.gearChecked)) {
    batch.fillTriRGBA(
      p.pelvis.x - s.facing * 2, p.pelvis.y - 1,
      p.pelvis.x - s.facing * 8, p.pelvis.y + 9,
      p.pelvis.x - s.facing * 1, p.pelvis.y + 8,
      0.29, 0.17, 0.17, 1
    );
    batch.fillRect(p.chest.x - 2.5, p.chest.y + 1, 5, 3, '#8e3232');
  }
  if ((s.woundZones.torso ?? 0) > 0) {
    batch.fillCircle((p.pelvis.x + p.chest.x) * 0.5, (p.pelvis.y + p.chest.y) * 0.5, 3.5, 'rgba(138,12,22,0.88)', 1, 8);
  }
  if (s.dressedZones.torso) {
    batch.fillCapsule(
      p.pelvis.x * 0.6 + p.chest.x * 0.4,
      p.pelvis.y * 0.6 + p.chest.y * 0.4,
      p.pelvis.x * 0.35 + p.chest.x * 0.65,
      p.pelvis.y * 0.35 + p.chest.y * 0.65,
      4.6,
      '#e3dfd3'
    );
  }
  drawSeg(p.chest.x, p.chest.y, p.neck.x, p.neck.y, 3.2, INK);

  // Head & authentic steel helmet
  batch.fillCircle(p.head.x, p.head.y, 5.2, INK, 1, 10);
  if (s.limbs.helmetOn) {
    const hCol = isAllies ? '#49583c' : '#4a3d40';
    if (s.role === 'officer') {
      batch.fillArcSector(p.head.x, p.head.y - 1.5, 6.2, 6.2, Math.PI, Math.PI * 2, hCol, 1, 10);
      batch.fillTriRGBA(
        p.head.x, p.head.y - 1.5,
        p.head.x + s.facing * 9.5, p.head.y - 1,
        p.head.x - s.facing * 6, p.head.y - 1,
        0.29, 0.35, 0.24, 1
      );
    } else if (isAllies) {
      batch.fillArcSector(p.head.x, p.head.y - 1.0, 6.5, 5.8, Math.PI * 1.03, Math.PI * 1.97, hCol, 1, 10);
      batch.strokeLine(p.head.x - 6.8, p.head.y - 0.8, p.head.x + 6.8, p.head.y - 0.8, 1.5, '#3b4830');
    } else {
      batch.fillQuadRGBA(
        p.head.x - 7, p.head.y + 1,
        p.head.x - 5, p.head.y - 6,
        p.head.x + 5, p.head.y - 6,
        p.head.x + 7, p.head.y + 1,
        0.29, 0.24, 0.25, 1
      );
    }
    const glintCol =
      rimStrength > 0.1
        ? `rgba(255,212,142,${clamp(0.4 + rimStrength * 0.55, 0, 0.95)})`
        : isAllies
        ? theme.entities.alliesHelmetGlint
        : theme.entities.enemiesHelmetGlint;
    batch.strokeArc(p.head.x, p.head.y - 1.3, 5.8, Math.PI * 1.18, Math.PI * 1.66, rimStrength > 0.1 ? 1.5 : 1.1, glintCol, 1, 6);
  }

  // Winter exhaled breath mist
  if (theme.entities.breathMistEnabled && s.alive && !s.boarding && s.inVehicleId === null) {
    const cycle = (time * 0.42 + s.id * 0.37) % 1;
    if (cycle < 0.62) {
      const u = cycle / 0.62;
      batch.fillEllipse(
        p.head.x + s.facing * (5.5 + u * 11),
        p.head.y + 1 - u * 6.5,
        2.2 + u * 4.4,
        1.5 + u * 2.8,
        0,
        theme.entities.breathMistColor,
        (1 - u) * Math.sin(u * Math.PI),
        8
      );
    }
  }

  // Dynamic fire / flare rim-light accent
  if (rimStrength > 0.08 && lightRim) {
    const side = lightRim.dir >= 0 ? 1 : -1;
    const ra = clamp(rimStrength * 0.72, 0, 0.72);
    batch.strokeLine(p.pelvis.x + side * 2.2, p.pelvis.y, p.chest.x + side * 2.4, p.chest.y, 1.6, 'rgba(255,192,108,1)', ra);
    batch.strokeLine(p.chest.x + side * 2.4, p.chest.y, p.neck.x + side * 1.8, p.neck.y, 1.6, 'rgba(255,192,108,1)', ra);
  }

  // Role backpack & tactical gear
  const hasGear = !(s.isPlayer && !s.gearChecked);
  if (hasGear) {
    if (s.role === 'officer') {
      batch.strokeLine(p.chest.x - s.facing * 3, p.chest.y + 2, p.chest.x - s.facing * 5, p.head.y - 14, 1.2, 'rgba(210,215,200,0.55)');
    } else if (s.role === 'medic') {
      const px = p.chest.x - s.facing * 6;
      const py = p.chest.y + 4;
      batch.fillRect(px - 3.5, py - 4, 7, 8, '#cfcdc4');
      batch.fillRect(px - 1, py - 2.5, 2, 5, '#b92626');
      batch.fillRect(px - 2.5, py - 1, 5, 2, '#b92626');
    } else if (s.role === 'mg_gunner') {
      batch.fillRect(p.chest.x - s.facing * 7 - 3, p.chest.y + 1, 6, 9, '#3c4532');
      batch.strokeLine(p.chest.x - s.facing * 3, p.chest.y + 2, p.pelvis.x + s.facing * 2, p.pelvis.y - 2, 1.6, '#d4ae4f');
    } else if (s.role === 'sniper') {
      const col = isAllies ? [0.24, 0.29, 0.21] : [0.26, 0.22, 0.22];
      batch.fillTriRGBA(
        p.neck.x - s.facing * 6, p.neck.y + 1,
        p.chest.x + s.facing * 4, p.chest.y + 3,
        p.chest.x - s.facing * 8, p.chest.y + 9,
        col[0], col[1], col[2], 1
      );
    } else if (s.role === 'at_specialist') {
      if (s.slots[s.activeSlot]?.weaponId !== 'at_launcher') {
        batch.strokeLine(p.chest.x - s.facing * 7, p.head.y - 2, p.pelvis.x + s.facing * 4, p.pelvis.y + 2, 3.2, '#3b4433');
      }
    } else if (s.role === 'sapper') {
      batch.fillRect(p.chest.x - s.facing * 2 - 3, p.chest.y + 4, 6, 5, '#9c8656');
      batch.strokeLine(p.chest.x - s.facing * 4, p.chest.y + 1, p.pelvis.x + s.facing * 3, p.pelvis.y - 2, 1.4, '#c8c4b8');
    } else if (s.role === 'assault') {
      batch.fillRect(p.chest.x + s.facing * 1.5 - 2.5, p.chest.y + 3, 5, 5, isAllies ? '#49523d' : '#523b3b');
    }
  }

  // Weapon: slung across back or held in hand
  const activeSlotObj = s.slots[s.activeSlot];
  const activeWeapon: WeaponId = activeSlotObj?.weaponId ?? 'rifle';
  const isAiCarrying =
    !s.isPlayer &&
    (s.aiVisualCarry === 'fuel' || s.aiVisualCarry === 'shell' || s.aiVisualCarry === 'medical');
  const shouldSling =
    Boolean(activeSlotObj) &&
    activeWeapon !== 'shovel' &&
    !s.downed &&
    !isBleedCollapsing &&
    s.operatingNodeId === null &&
    s.desertionState !== 'surrendered' &&
    s.desertionState !== 'captured' &&
    (s.boarding || s.climb.active || s.carryingCrateId !== null || isAiCarrying || s.bandageTimer > 0 || s.desertionState === 'fleeing');

  if (shouldSling) {
    batch.strokeLine(p.chest.x + s.facing * 1.5, p.chest.y + 1, p.pelvis.x - s.facing * 2, p.pelvis.y + 1, 1.4, '#2d2a24');
    batch.strokeLine(
      p.chest.x - s.facing * 5.5,
      p.chest.y - 7,
      p.pelvis.x - s.facing * 1.5,
      p.pelvis.y + 4,
      activeWeapon === 'lmg' || activeWeapon === 'sniper' ? 3.4 : 2.8,
      '#232624'
    );
    batch.strokeLine(
      p.pelvis.x - s.facing * 0.7,
      p.pelvis.y + 1,
      p.pelvis.x + s.facing * 0.7,
      p.pelvis.y + 6,
      3.0,
      '#5f432b'
    );
  } else if (
    activeSlotObj &&
    s.operatingNodeId === null &&
    !isBleedCollapsing &&
    !s.climb.active &&
    !s.boarding &&
    s.carryingCrateId === null &&
    !isAiCarrying &&
    s.bandageTimer <= 0 &&
    !s.downed &&
    s.desertionState === 'normal'
  ) {
    drawWeaponGL(batch, s, activeWeapon);
  }

  // AI carried supply crate
  if (isAiCarrying && !s.downed) {
    const cx = p.chest.x + s.facing * 9;
    const cy = p.chest.y + 7;
    if (s.aiVisualCarry === 'fuel') {
      batch.fillRect(cx - 5, cy - 6, 10, 12, '#8d2d24');
      batch.strokeRect(cx - 5, cy - 6, 10, 12, 1.1, '#1b1c19');
    } else if (s.aiVisualCarry === 'shell') {
      batch.fillRect(cx - 10, cy - 4, 20, 9, '#485234');
      batch.fillRect(cx - 5, cy - 1, 10, 2.5, '#d9b54e');
    } else {
      batch.fillRect(cx - 6, cy - 5, 12, 10, '#d2d4ce');
      batch.fillRect(cx - 1.2, cy - 3.5, 2.4, 7, '#b92525');
      batch.fillRect(cx - 3.5, cy - 1.2, 7, 2.4, '#b92525');
    }
  }

  // Front leg & arm
  if (s.limbs.rightLegIntact) {
    drawSeg(p.pelvis.x, p.pelvis.y, p.rightKnee.x, p.rightKnee.y, 3.6, INK);
    drawSeg(p.rightKnee.x, p.rightKnee.y, p.rightFoot.x, p.rightFoot.y, 3.2, INK);
    if ((s.woundZones.rightLeg ?? 0) > 0) batch.strokeLine(p.pelvis.x, p.pelvis.y, p.rightKnee.x, p.rightKnee.y, 2.2, WOUND_RED);
    if (s.dressedZones.rightLeg) batch.strokeLine(p.pelvis.x, p.pelvis.y, p.rightKnee.x, p.rightKnee.y, 2.6, GAUZE);
  } else {
    drawSeg(p.pelvis.x, p.pelvis.y, p.pelvis.x + s.facing * 4, p.pelvis.y + 6, 3.4, '#8a141c');
  }

  if (s.limbs.rightArmIntact) {
    drawSeg(p.rightShoulder.x, p.rightShoulder.y, p.rightElbow.x, p.rightElbow.y, 3.0, INK);
    drawSeg(p.rightElbow.x, p.rightElbow.y, p.rightHand.x, p.rightHand.y, 2.8, INK);
    if ((s.woundZones.rightArm ?? 0) > 0) batch.strokeLine(p.rightShoulder.x, p.rightShoulder.y, p.rightElbow.x, p.rightElbow.y, 1.9, WOUND_RED);
    if (s.dressedZones.rightArm) batch.strokeLine(p.rightElbow.x, p.rightElbow.y, p.rightHand.x, p.rightHand.y, 2.1, GAUZE);
  }

  // Cigarette ember during calm smoking
  if (p.smokeEmberPos) {
    const gt = clamp(s.idleGestureTimer / Math.max(0.1, s.idleGestureDuration), 0, 1);
    const inhaling = gt > 0.25 && gt < 0.56;
    const tx = p.smokeEmberPos.x;
    const ty = p.smokeEmberPos.y;
    batch.strokeLine(tx - s.facing * 6.5, ty + 0.6, tx, ty, 2.0, '#ebe6d8');
    const atlas = textures.atlasTex;
    const glowUV = textures.atlasUVs.get('glow_amber');
    if (atlas && glowUV) {
      const r = inhaling ? 11 : 6.5;
      batch.setBlend('additive');
      batch.drawSprite(atlas, glowUV, tx - r, ty - r, r * 2, r * 2, inhaling ? 0.65 : 0.35);
      batch.setBlend('alpha');
    }
    batch.fillCircle(tx, ty, inhaling ? 2.2 : 1.5, inhaling ? '#ffbc48' : '#e85d2a', 1, 6);
  }

  // Healing gauze & progress ring
  if (s.healMode !== 'none') {
    const ttx = healingPatient ? (healingPatient.pose.chest.x + healingPatient.pose.pelvis.x) * 0.5 : (p.chest.x + p.pelvis.x) * 0.5;
    const tty = healingPatient ? (healingPatient.pose.chest.y + healingPatient.pose.pelvis.y) * 0.5 : (p.chest.y + p.pelvis.y) * 0.5;
    batch.strokeLine(p.rightHand.x, p.rightHand.y, ttx, tty, 2.1, '#ece8dc');
    batch.strokeLine(ttx, tty, p.leftHand.x, p.leftHand.y, 2.1, '#ece8dc');
    const arcY = p.head.y - 17;
    batch.strokeArc(p.head.x, arcY, 7, 0, Math.PI * 2, 2.2, 'rgba(236,232,220,0.28)', 1, 12);
    batch.strokeArc(p.head.x, arcY, 7, -Math.PI * 0.5, -Math.PI * 0.5 + clamp(s.healProgress, 0, 1) * Math.PI * 2, 2.2, '#7cd18b', 1, 12);
  }

  // Carried / dragged comrade
  if (s.carryingSoldierId !== null) {
    if (s.draggingWounded) {
      const dd = -s.facing;
      const hx = p.leftHand.x + dd * 8;
      const hy = Math.max(s.y - 6, p.leftHand.y + 4);
      batch.fillCapsule(hx, hy, hx + dd * 16, s.y - 2.5, 3.8, isAllies ? '#3d4732' : '#4a3535');
      batch.fillCapsule(p.leftHand.x, p.leftHand.y, hx + dd * 2, hy - 1, 2.6, '#151817');
      batch.fillCircle(hx, hy - 2.5, 4.2, '#161916', 1, 8);
    } else {
      batch.fillCapsule(p.chest.x - 10, p.chest.y - 6, p.chest.x + 12, p.chest.y - 2, 4, '#3b4a32');
      batch.fillCircle(p.chest.x - s.facing * 11, p.chest.y - 4, 4.5, '#171a16', 1, 8);
    }
  }

  // Idle props
  if (!s.downed && !isBleedCollapsing) {
    if (s.idleGesture === 'binoculars') {
      const bx = p.head.x + s.facing * 6;
      const by = p.head.y - 1;
      batch.fillRect(bx - 3, by - 2.5, 6, 4.5, '#1b1d1e');
      batch.fillRect(bx + s.facing * 2.5, by - 1.5, 1.5, 2.5, 'rgba(155,196,214,0.6)');
    } else if (s.idleGesture === 'write_letter') {
      const lx = p.leftHand.x + s.facing * 2;
      const ly = p.leftHand.y - 2;
      batch.fillRect(lx - 4, ly - 3, 8, 6, '#ece6d4');
      batch.strokeRect(lx - 4, ly - 3, 8, 6, 0.7, '#6c6455');
    } else if (s.idleGesture === 'load_ammo') {
      batch.fillCircle(p.rightHand.x + s.facing * 1.5, p.rightHand.y - 1, 1.6, '#e5bc55', 1, 6);
    }
  }

  // Status markers: player gold chevron, surrender flag, downed red cross, fleeing !, spotter glint
  if (s.isPlayer) {
    batch.fillTriRGBA(p.head.x, p.head.y - 13, p.head.x - 4, p.head.y - 19, p.head.x + 4, p.head.y - 19, 0.91, 0.78, 0.42, 1);
  } else if (s.desertionState === 'surrendered') {
    batch.strokeLine(p.head.x - 3, p.head.y - 13, p.head.x - 3, p.head.y - 25, 1.2, '#d4d4cc');
    batch.fillRect(p.head.x - 2, p.head.y - 25, 8, 5, 'rgba(235,235,226,0.88)');
  } else if (s.desertionState === 'fleeing') {
    const warned = s.executionWarningTimer !== undefined;
    const pulse = 0.6 + 0.4 * Math.sin(time * (warned ? 22 : 10));
    const col = warned ? 'rgba(240,88,64,1)' : 'rgba(235,192,92,1)';
    batch.strokeLine(p.head.x, p.head.y - 24, p.head.x, p.head.y - 17, 2.2, col, pulse);
    batch.fillCircle(p.head.x, p.head.y - 14.5, 1.3, col, pulse, 6);
  } else if (s.downed && s.faction === 'allies') {
    const pulse = 0.5 + 0.5 * Math.sin(time * 8);
    const a = 0.55 + pulse * 0.45;
    batch.fillRect(p.head.x - 2, p.head.y - 21, 4, 10, '#dc3a3a', a);
    batch.fillRect(p.head.x - 5, p.head.y - 18, 10, 4, '#dc3a3a', a);
  }

  if (s.isSpotter && (s.spotterGlint ?? 0) > 0.05 && !s.downed) {
    const gl = clamp(s.spotterGlint ?? 0, 0, 1);
    const gx = p.head.x + s.facing * 7;
    const gy = p.head.y - 1;
    batch.strokeLine(gx - 12 * gl, gy, gx + 12 * gl, gy, 1.6, 'rgba(255,248,224,1)', 0.88 * gl);
    batch.strokeLine(gx, gy - 12 * gl, gx, gy + 12 * gl, 1.6, 'rgba(255,248,224,1)', 0.88 * gl);
    batch.fillCircle(gx, gy, 2.5 * gl, '#fffdf4', 1, 6);
  }
}

function drawWeaponGL(batch: GLBatcher2D, s: Soldier, id: WeaponId): void {
  const p = s.pose;
  const f = s.facing;
  const cos = Math.cos(p.weaponAngle);
  const sin = Math.sin(p.weaponAngle);
  const ox = p.rightHand.x;
  const oy = p.rightHand.y;
  const lx = (x: number, y: number) => ox + x * cos - y * f * sin;
  const ly = (x: number, y: number) => oy + x * sin + y * f * cos;

  const wRect = (x: number, y: number, w: number, h: number, col: string) => {
    batch.fillRotatedRect(lx(x + w * 0.5, y + h * 0.5), ly(x + w * 0.5, y + h * 0.5), w, h, p.weaponAngle, col);
  };

  if (id === 'shovel') {
    wRect(-6, -1.5, 24, 3, '#5c4632');
    wRect(16, -4, 9, 8, '#6f777c');
  } else if (id === 'at_launcher') {
    wRect(-14, -3.5, 38, 7, '#3f4936');
    wRect(-15, -4.5, 5, 9, '#2b3324');
  } else if (id === 'sniper') {
    wRect(-7, -2, 36, 3.6, '#1f2326');
    wRect(4, -5.5, 11, 2.5, '#2b3136');
  } else if (id === 'lmg') {
    wRect(-8, -2.5, 32, 4.5, '#1f2326');
    wRect(6, 2, 7, 7, '#282d30');
    if (s.stance === 'prone' || s.stance === 'crouch') {
      batch.strokeLine(lx(19, 2), ly(19, 2), lx(23, 10), ly(23, 10), 1.6, '#33383a');
      batch.strokeLine(lx(19, 2), ly(19, 2), lx(15, 10), ly(15, 10), 1.6, '#33383a');
    }
  } else if (id === 'assault') {
    wRect(-7, -2, 25, 3.8, '#1f2326');
    wRect(5, 1.8, 4, 7, '#2b3033');
  } else if (id === 'smg') {
    wRect(-4, -2, 18, 3.6, '#1f2326');
    wRect(4, 1.5, 3, 7, '#2b3033');
  } else if (id === 'pistol') {
    wRect(0, -1.8, 10, 3, '#1f2326');
  } else {
    wRect(-7, -1.5, 18, 3.2, '#4e3928');
    wRect(8, -1.5, 19, 2.3, '#25292c');
  }
}

export function drawRagdollGL(
  batch: GLBatcher2D,
  rag: RagdollBody,
  playerNation: PlayerNation
): void {
  const isAllies = resolveVisualFaction(rag.faction, playerNation) === 'allies';
  const isOld = (rag.age ?? 0) >= 48;
  const alpha = isOld ? 0.78 : 1;
  const bodyColor = isOld ? '#221c18' : '#0d0f10';
  const rimCol = isAllies ? 'rgba(172,194,152,0.26)' : 'rgba(198,132,122,0.26)';
  const helmetCol = isAllies ? '#49583c' : '#4a3d40';

  for (let i = 0; i < rag.links.length; i++) {
    const lk = rag.links[i];
    if (!lk.visible) continue;
    const a = rag.nodes[lk.a];
    const b = rag.nodes[lk.b];
    if (!a || !b || !Number.isFinite(a.x) || !Number.isFinite(b.x)) continue;
    if (!isOld) batch.fillCapsule(a.x, a.y, b.x, b.y, 4.6, rimCol, alpha);
    batch.fillCapsule(a.x, a.y, b.x, b.y, 3.3, bodyColor, alpha);
  }
  const head = rag.nodes[2];
  if (head && Number.isFinite(head.x)) {
    batch.fillCircle(head.x, head.y, 4.8, bodyColor, alpha, 8);
    if (rag.helmetOn) {
      batch.fillArcSector(head.x, head.y - 1.2, 5.8, 5.0, Math.PI, Math.PI * 2, helmetCol, alpha, 8);
    }
  }
}
