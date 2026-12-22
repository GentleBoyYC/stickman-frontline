import { clamp, type Vec2 } from '../core/math';
import type { MapTheme, PlayerNation, RagdollBody, Soldier, WeaponId } from '../core/types';
import { resolveVisualFaction } from './flags';
import { getMapTheme } from './mapThemes';
import { getCachedRadialGradient } from './textures';

export { drawDrone, drawEnemyHqBunker, drawFrontlineNodes, drawVehicle } from './vehicleAndNodeRenderer';
export function drawSoldier(
  ctx: CanvasRenderingContext2D,
  s: Soldier,
  healingPatient?: Soldier,
  lightRim?: { dir: number; strength: number },
  playerNation: PlayerNation = 'qingyuan',
  mapTheme: MapTheme = 'rain',
  time = 0
): void {
    const p = s.pose;
    if (
      !Number.isFinite(s.x) || !Number.isFinite(s.y) ||
      !p || !Number.isFinite(p.head.x) || !Number.isFinite(p.head.y) ||
      !Number.isFinite(p.chest.x) || !Number.isFinite(p.chest.y) ||
      !Number.isFinite(p.pelvis.x) || !Number.isFinite(p.pelvis.y)
    ) {
      return;
    }
    const isAllies = resolveVisualFaction(s.faction, playerNation) === 'allies';
    // Never flash the entire stickman body bright red on hit; keep dark ink silhouette + realistic wound bloodstains!
    const isBleedCollapsing = (s.bleedCollapseTimer ?? 0) > 0;
    const isPale = isBleedCollapsing || s.blood < 30;
    const bodyColor = '#0b0d0e';
    const theme = getMapTheme(mapTheme);
    const rimStrength = lightRim && Number.isFinite(lightRim.strength) ? clamp(lightRim.strength, 0, 1) : 0;
    const rimColor = isPale
      ? theme.entities.paleRimColor
      : isAllies
      ? theme.entities.alliesRimColor
      : theme.entities.enemiesRimColor;
    const accentColor = isAllies ? '#73885f' : '#944343';

    // Soft grounded contact shadow under standing/crouching/running soldiers (smooth baseline prevents 1-frame flicker)
    if ((s.onGround || s.coyoteTimer > 0.04) && !s.boarding) {
      const shW = s.stance === 'prone' ? 20 : s.stance === 'crouch' ? 11.5 : 9.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(s.x, (s.visualY ?? s.y) + 1, shW, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Growing dark crimson pool underneath a soldier dying from fatal blood loss
    if (isBleedCollapsing) {
      const ct = 1 - clamp((s.bleedCollapseTimer ?? 0) / 1.25, 0, 1);
      ctx.fillStyle = `rgba(88, 10, 16, ${0.28 + ct * 0.34})`;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y + 1, 8 + ct * 18, 2.4 + ct * 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    try {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    let lastStrokeStyle = '';
    let lastLineWidth = -1;
    const setStroke = (style: string, width: number) => {
      if (style !== lastStrokeStyle) {
        ctx.strokeStyle = style;
        lastStrokeStyle = style;
      }
      if (width !== lastLineWidth) {
        ctx.lineWidth = width;
        lastLineWidth = width;
      }
    };
    const drawSeg = (a: Vec2, b: Vec2, width: number, color: string) => {
      setStroke(rimColor, width + 1.4);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      setStroke(color, width);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };

    // Back limbs first for clean silhouette depth
    if (s.limbs.leftLegIntact) {
      drawSeg(p.pelvis, p.leftKnee, 3.6, bodyColor);
      drawSeg(p.leftKnee, p.leftFoot, 3.2, bodyColor);
      if ((s.woundZones.leftLeg ?? 0) > 0) drawSeg(p.pelvis, p.leftKnee, 2.4, '#8b0f18');
      if (s.dressedZones.leftLeg) drawSeg(p.pelvis, p.leftKnee, 2.8, '#e2dfd5');
    } else {
      // Severed leg stump
      drawSeg(p.pelvis, { x: p.pelvis.x - s.facing * 4, y: p.pelvis.y + 6 }, 3.4, '#8a141c');
    }

    if (s.limbs.leftArmIntact) {
      drawSeg(p.leftShoulder, p.leftElbow, 3.0, bodyColor);
      drawSeg(p.leftElbow, p.leftHand, 2.8, bodyColor);
      if ((s.woundZones.leftArm ?? 0) > 0) drawSeg(p.leftShoulder, p.leftElbow, 2.0, '#8b0f18');
      if (s.dressedZones.leftArm) drawSeg(p.leftElbow, p.leftHand, 2.2, '#e2dfd5');
    }

    // Torso & webbing accent (+ wound stain or dressed torso bandage)
    drawSeg(p.pelvis, p.chest, 4.6, bodyColor);
    drawSeg(p.pelvis, p.chest, 2.2, accentColor);
    // Distinct enemy silhouette (subtle dark-crimson trenchcoat tails & shoulder tab so faction stays readable even without helmet!)
    if (!isAllies && !s.downed && !(s.isPlayer && !s.gearChecked)) {
      ctx.fillStyle = '#4a2b2b';
      ctx.beginPath();
      ctx.moveTo(p.pelvis.x - s.facing * 2, p.pelvis.y - 1);
      ctx.lineTo(p.pelvis.x - s.facing * 8, p.pelvis.y + 9);
      ctx.lineTo(p.pelvis.x - s.facing * 1, p.pelvis.y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8e3232';
      ctx.fillRect(p.chest.x - 2.5, p.chest.y + 1, 5, 3);
    }
    if ((s.woundZones.torso ?? 0) > 0) {
      const midTorso = { x: (p.pelvis.x + p.chest.x) * 0.5, y: (p.pelvis.y + p.chest.y) * 0.5 };
      ctx.fillStyle = 'rgba(138, 12, 22, 0.88)';
      ctx.beginPath();
      ctx.arc(midTorso.x, midTorso.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (s.dressedZones.torso) {
      const midA = { x: p.pelvis.x * 0.6 + p.chest.x * 0.4, y: p.pelvis.y * 0.6 + p.chest.y * 0.4 };
      const midB = { x: p.pelvis.x * 0.35 + p.chest.x * 0.65, y: p.pelvis.y * 0.35 + p.chest.y * 0.65 };
      drawSeg(midA, midB, 4.8, '#e3dfd3');
    }
    drawSeg(p.chest, p.neck, 3.2, bodyColor);

    // Head & Distinct Helmet Silhouette
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(p.head.x, p.head.y, 5.2, 0, Math.PI * 2);
    ctx.fill();

    if (s.limbs.helmetOn) {
      ctx.fillStyle = isAllies ? '#49583c' : '#4a3d40';
      ctx.beginPath();
      if (s.role === 'officer') {
        // Distinct peaked officer cap + radio whip antenna behind back
        ctx.arc(p.head.x, p.head.y - 1.5, 6.2, Math.PI, 0);
        ctx.lineTo(p.head.x + s.facing * 9.5, p.head.y - 1);
        ctx.lineTo(p.head.x - s.facing * 6, p.head.y - 1);
      } else if (isAllies) {
        // Rounded Brodie/M1 steel helmet
        ctx.arc(p.head.x, p.head.y - 1.2, 6.4, Math.PI * 1.05, -Math.PI * 0.05);
      } else {
        // Angular enemy helmet
        ctx.moveTo(p.head.x - 7, p.head.y + 1);
        ctx.lineTo(p.head.x - 5, p.head.y - 6);
        ctx.lineTo(p.head.x + 5, p.head.y - 6);
        ctx.lineTo(p.head.x + 7, p.head.y + 1);
      }
      ctx.closePath();
      ctx.fill();
      // Subtle wet rain specular rim glint along upper curve of steel helmet
      ctx.strokeStyle = rimStrength > 0.1
        ? `rgba(255, 212, 142, ${clamp(0.4 + rimStrength * 0.55, 0, 0.95)})`
        : isAllies ? theme.entities.alliesHelmetGlint : theme.entities.enemiesHelmetGlint;
      ctx.lineWidth = rimStrength > 0.1 ? 1.5 : 1.1;
      ctx.beginPath();
      ctx.arc(p.head.x, p.head.y - 1.3, 5.8, Math.PI * 1.18, Math.PI * 1.66);
      ctx.stroke();
    }

    // Subtle exhaled white breath mist puffs in freezing winter weather
    if (theme.entities.breathMistEnabled && s.alive && !s.boarding && s.inVehicleId === null) {
      const cycle = (time * 0.42 + s.id * 0.37) % 1;
      if (cycle < 0.62) {
        const u = cycle / 0.62;
        const bx = p.head.x + s.facing * (5.5 + u * 11);
        const by = p.head.y + 1 - u * 6.5;
        ctx.save();
        ctx.globalAlpha = (1 - u) * Math.sin(u * Math.PI);
        ctx.fillStyle = theme.entities.breathMistColor;
        ctx.beginPath();
        ctx.ellipse(bx, by, 2.2 + u * 4.4, 1.5 + u * 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // Dynamic fire/flare rim-light silhouette accent along the lit flank of the soldier
    if (rimStrength > 0.08 && lightRim) {
      const side = lightRim.dir >= 0 ? 1 : -1;
      ctx.strokeStyle = `rgba(255, 192, 108, ${clamp(rimStrength * 0.72, 0, 0.72)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.pelvis.x + side * 2.2, p.pelvis.y);
      ctx.lineTo(p.chest.x + side * 2.4, p.chest.y);
      ctx.lineTo(p.neck.x + side * 1.8, p.neck.y);
      ctx.stroke();
    }

    // Role-distinct backpack & tactical gear silhouettes (hide when player hasn't collected gear yet!)
    const hasGear = !(s.isPlayer && !s.gearChecked);
    if (!hasGear) {
      // Bare recruit silhouette before picking up equipment at Armory Gear Rack
    } else if (s.role === 'officer') {
      // Subtle radio antenna on officer pack
      ctx.strokeStyle = 'rgba(210, 215, 200, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.chest.x - s.facing * 3, p.chest.y + 2);
      ctx.lineTo(p.chest.x - s.facing * 5, p.head.y - 14);
      ctx.stroke();
    } else if (s.role === 'medic') {
      // Medical field pack with red cross & white medic armband
      const px = p.chest.x - s.facing * 6;
      const py = p.chest.y + 4;
      ctx.fillStyle = '#cfcdc4';
      ctx.fillRect(px - 3.5, py - 4, 7, 8);
      ctx.fillStyle = '#b92626';
      ctx.fillRect(px - 1, py - 2.5, 2, 5);
      ctx.fillRect(px - 2.5, py - 1, 5, 2);
    } else if (s.role === 'mg_gunner') {
      // Heavy ammo-box pack & brass belt link across chest
      ctx.fillStyle = '#3c4532';
      ctx.fillRect(p.chest.x - s.facing * 7 - 3, p.chest.y + 1, 6, 9);
      ctx.strokeStyle = '#d4ae4f';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.chest.x - s.facing * 3, p.chest.y + 2);
      ctx.lineTo(p.pelvis.x + s.facing * 2, p.pelvis.y - 2);
      ctx.stroke();
    } else if (s.role === 'sniper') {
      // Camo scrim shawl over shoulders
      ctx.fillStyle = isAllies ? '#3d4a35' : '#423937';
      ctx.beginPath();
      ctx.moveTo(p.neck.x - s.facing * 6, p.neck.y + 1);
      ctx.lineTo(p.chest.x + s.facing * 4, p.chest.y + 3);
      ctx.lineTo(p.chest.x - s.facing * 8, p.chest.y + 9);
      ctx.closePath();
      ctx.fill();
    } else if (s.role === 'at_specialist') {
      // Slung rocket launcher tube diagonally across back (when not actively holding it)
      const activeId = s.slots[s.activeSlot]?.weaponId;
      if (activeId !== 'at_launcher') {
        ctx.strokeStyle = '#3b4433';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(p.chest.x - s.facing * 7, p.head.y - 2);
        ctx.lineTo(p.pelvis.x + s.facing * 4, p.pelvis.y + 2);
        ctx.stroke();
      }
    } else if (s.role === 'sapper') {
      // Canvas demolition satchel & brass wrench strap on chest
      ctx.fillStyle = '#9c8656';
      ctx.fillRect(p.chest.x - s.facing * 2 - 3, p.chest.y + 4, 6, 5);
      ctx.strokeStyle = '#c8c4b8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.chest.x - s.facing * 4, p.chest.y + 1);
      ctx.lineTo(p.pelvis.x + s.facing * 3, p.pelvis.y - 2);
      ctx.stroke();
    } else if (s.role === 'assault') {
      // Tactical chest magazine pouches
      ctx.fillStyle = isAllies ? '#49523d' : '#523b3b';
      ctx.fillRect(p.chest.x + s.facing * 1.5 - 2.5, p.chest.y + 3, 5, 5);
    }

    // Weapon silhouette: hold in hand normally; sling neatly across back while boarding/climbing/carrying/bandaging
    const activeSlotObj = s.slots[s.activeSlot];
    const activeWeapon = activeSlotObj?.weaponId ?? 'rifle';
    const isAiCarrying =
      !s.isPlayer &&
      (s.aiVisualCarry === 'fuel' || s.aiVisualCarry === 'shell' || s.aiVisualCarry === 'medical');
    const shouldSlingWeapon =
      Boolean(activeSlotObj) &&
      activeWeapon !== 'shovel' &&
      !s.downed &&
      !isBleedCollapsing &&
      s.operatingNodeId === null &&
      s.desertionState !== 'surrendered' &&
      s.desertionState !== 'captured' &&
      (s.boarding ||
        s.climb.active ||
        s.carryingCrateId !== null ||
        isAiCarrying ||
        s.bandageTimer > 0 ||
        s.desertionState === 'fleeing');
    if (shouldSlingWeapon) {
      // Dark sling strap over chest + weapon slung diagonally across the soldier's back
      const slingTop = { x: p.chest.x - s.facing * 5.5, y: p.chest.y - 7 };
      const slingBot = { x: p.pelvis.x - s.facing * 1.5, y: p.pelvis.y + 4 };
      ctx.save();
      // Strap crossing shoulder
      ctx.strokeStyle = '#2d2a24';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.chest.x + s.facing * 1.5, p.chest.y + 1);
      ctx.lineTo(p.pelvis.x - s.facing * 2, p.pelvis.y + 1);
      ctx.stroke();
      // Slung rifle / launcher silhouette across back
      ctx.strokeStyle = '#232624';
      ctx.lineWidth = activeWeapon === 'lmg' || activeWeapon === 'sniper' ? 3.4 : 2.8;
      ctx.beginPath();
      ctx.moveTo(slingTop.x, slingTop.y);
      ctx.lineTo(slingBot.x, slingBot.y);
      ctx.stroke();
      // Stock accent
      ctx.strokeStyle = '#5f432b';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(slingBot.x + s.facing * 0.8, slingBot.y - 3);
      ctx.lineTo(slingBot.x + s.facing * 2.2, slingBot.y + 2);
      ctx.stroke();
      ctx.restore();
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
      drawWeaponSilhouette(ctx, s, activeWeapon);
    }

    // Visual base-prep crate carried by busy AI teammates (fuel jerrycan / artillery shell box / med kit)
    if (
      !s.isPlayer &&
      !s.downed &&
      (s.aiVisualCarry === 'fuel' || s.aiVisualCarry === 'shell' || s.aiVisualCarry === 'medical')
    ) {
      const cx = p.chest.x + s.facing * 9;
      const cy = p.chest.y + 7;
      ctx.save();
      ctx.translate(cx, cy);
      if (s.aiVisualCarry === 'fuel') {
        ctx.fillStyle = '#8d2d24';
        ctx.strokeStyle = '#1b1c19';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-5, -6, 10, 12);
        ctx.strokeRect(-5, -6, 10, 12);
      } else if (s.aiVisualCarry === 'shell') {
        ctx.fillStyle = '#485234';
        ctx.strokeStyle = '#1b1c19';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-10, -4, 20, 9);
        ctx.strokeRect(-10, -4, 20, 9);
        ctx.fillStyle = '#d9b54e';
        ctx.fillRect(-5, -1, 10, 2.5);
      } else if (s.aiVisualCarry === 'medical') {
        ctx.fillStyle = '#d2d4ce';
        ctx.strokeStyle = '#1b1c19';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-6, -5, 12, 10);
        ctx.strokeRect(-6, -5, 12, 10);
        ctx.fillStyle = '#b92525';
        ctx.fillRect(-1.2, -3.5, 2.4, 7);
        ctx.fillRect(-3.5, -1.2, 7, 2.4);
      }
      ctx.restore();
    }

    // Front leg & arm
    if (s.limbs.rightLegIntact) {
      drawSeg(p.pelvis, p.rightKnee, 3.6, bodyColor);
      drawSeg(p.rightKnee, p.rightFoot, 3.2, bodyColor);
      if ((s.woundZones.rightLeg ?? 0) > 0) drawSeg(p.pelvis, p.rightKnee, 2.4, '#8b0f18');
      if (s.dressedZones.rightLeg) drawSeg(p.pelvis, p.rightKnee, 2.8, '#e2dfd5');
    } else {
      drawSeg(p.pelvis, { x: p.pelvis.x + s.facing * 4, y: p.pelvis.y + 6 }, 3.4, '#8a141c');
    }

    if (s.limbs.rightArmIntact) {
      drawSeg(p.rightShoulder, p.rightElbow, 3.0, bodyColor);
      drawSeg(p.rightElbow, p.rightHand, 2.8, bodyColor);
      if ((s.woundZones.rightArm ?? 0) > 0) drawSeg(p.rightShoulder, p.rightElbow, 2.0, '#8b0f18');
      if (s.dressedZones.rightArm) drawSeg(p.rightElbow, p.rightHand, 2.2, '#e2dfd5');
    }

    // Distinct visible white paper cigarette + glowing orange cherry ember during calm smoking animation!
    if (p.smokeEmberPos) {
      const gt = clamp(s.idleGestureTimer / Math.max(0.1, s.idleGestureDuration), 0, 1);
      const inhaling = gt > 0.25 && gt < 0.56;
      const tipX = p.smokeEmberPos.x;
      const tipY = p.smokeEmberPos.y;
      const filterX = tipX - s.facing * 6.5;
      const filterY = tipY + 0.6;
      ctx.strokeStyle = '#ebe6d8';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(filterX, filterY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      const glowR = inhaling ? 9.5 : 5.5;
      ctx.save();
      ctx.translate(tipX, tipY);
      ctx.fillStyle = getCachedRadialGradient(
        ctx,
        inhaling ? 'cig:in' : 'cig:idle',
        0,
        0,
        0.5,
        0,
        0,
        glowR,
        [
          [0, inhaling ? 'rgba(255, 165, 65, 0.72)' : 'rgba(255, 120, 48, 0.36)'],
          [1, 'rgba(255, 100, 35, 0)'],
        ]
      );
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = inhaling ? '#ffbc48' : '#e85d2a';
      ctx.beginPath();
      ctx.arc(tipX, tipY, inhaling ? 2.2 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Live white gauze strip & subtle progress ring during active multi-stage first-aid animation!
    if (s.healMode !== 'none') {
      const targetPt = healingPatient
        ? {
            x: (healingPatient.pose.chest.x + healingPatient.pose.pelvis.x) * 0.5,
            y: (healingPatient.pose.chest.y + healingPatient.pose.pelvis.y) * 0.5,
          }
        : { x: (p.chest.x + p.pelvis.x) * 0.5, y: (p.chest.y + p.pelvis.y) * 0.5 };

      ctx.strokeStyle = '#ece8dc';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(p.rightHand.x, p.rightHand.y);
      ctx.lineTo(targetPt.x, targetPt.y);
      ctx.lineTo(p.leftHand.x, p.leftHand.y);
      ctx.stroke();

      // Subtle circular treatment progress arc over healer's head
      const arcY = p.head.y - 17;
      ctx.strokeStyle = 'rgba(236, 232, 220, 0.28)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(p.head.x, arcY, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#7cd18b';
      ctx.beginPath();
      ctx.arc(p.head.x, arcY, 7, -Math.PI * 0.5, -Math.PI * 0.5 + clamp(s.healProgress, 0, 1) * Math.PI * 2);
      ctx.stroke();
    }

    // Carried comrade visual: low combat mud-drag under fire OR shoulder fireman's carry!
    if (s.carryingSoldierId !== null) {
      if (s.draggingWounded) {
        const dragDir = -s.facing;
        const buddyHipX = p.leftHand.x + dragDir * 8;
        const buddyHipY = Math.max(s.y - 6, p.leftHand.y + 4);
        const buddyFootX = buddyHipX + dragDir * 16;
        const buddyFootY = s.y - 2.5;
        ctx.strokeStyle = isAllies ? '#3d4732' : '#4a3535';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(buddyHipX, buddyHipY);
        ctx.lineTo(buddyFootX, buddyFootY);
        ctx.stroke();
        ctx.strokeStyle = '#151817';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(p.leftHand.x, p.leftHand.y);
        ctx.lineTo(buddyHipX + dragDir * 2, buddyHipY - 1);
        ctx.stroke();
        ctx.fillStyle = '#161916';
        ctx.beginPath();
        ctx.arc(buddyHipX, buddyHipY - 2.5, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = '#3b4a32';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(p.chest.x - 10, p.chest.y - 6);
        ctx.lineTo(p.chest.x + 12, p.chest.y - 2);
        ctx.stroke();
        ctx.fillStyle = '#171a16';
        ctx.beginPath();
        ctx.arc(p.chest.x - s.facing * 11, p.chest.y - 4, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Distinct idle atmospheric props: officer binoculars, ammo-loading brass glint, helmet rainwater flick, write_letter, sharpen_shovel
    if (s.idleGesture === 'binoculars' && !s.downed && !isBleedCollapsing) {
      const bx = p.head.x + s.facing * 6;
      const by = p.head.y - 1;
      ctx.fillStyle = '#1b1d1e';
      ctx.fillRect(bx - 3, by - 2.5, 6, 4.5);
      ctx.fillStyle = 'rgba(155, 196, 214, 0.55)';
      ctx.fillRect(bx + s.facing * 2.5, by - 1.5, 1.5, 2.5);
    } else if (s.idleGesture === 'load_ammo' && !s.downed && !isBleedCollapsing) {
      ctx.fillStyle = '#e5bc55';
      ctx.beginPath();
      ctx.arc(p.rightHand.x + s.facing * 1.5, p.rightHand.y - 1, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.idleGesture === 'write_letter' && !s.downed && !isBleedCollapsing) {
      const lx = p.leftHand.x + s.facing * 2;
      const ly = p.leftHand.y - 2;
      ctx.fillStyle = '#ece6d4';
      ctx.strokeStyle = '#6c6455';
      ctx.lineWidth = 0.7;
      ctx.fillRect(lx - 4, ly - 3, 8, 6);
      ctx.strokeRect(lx - 4, ly - 3, 8, 6);
      ctx.strokeStyle = '#2e2b25';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(p.rightHand.x, p.rightHand.y);
      ctx.lineTo(lx + 1, ly + 0.5);
      ctx.stroke();
    } else if (s.idleGesture === 'sharpen_shovel' && !s.downed && !isBleedCollapsing) {
      const sx = p.leftHand.x + s.facing * 3;
      const sy = p.leftHand.y + 1;
      ctx.fillStyle = '#534332';
      ctx.fillRect(sx - 6 * s.facing, sy - 1, 8 * s.facing, 2);
      ctx.fillStyle = '#737c80';
      ctx.beginPath();
      ctx.roundRect(sx - 3, sy - 3.5, 7, 7, 1.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 232, 238, 0.72)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(sx - 2, sy + 2.8);
      ctx.lineTo(sx + 3.5, sy + 2.8);
      ctx.stroke();
    } else if (s.idleGesture === 'shake_helmet' && !s.downed && !isBleedCollapsing) {
      const gt = clamp(s.idleGestureTimer / Math.max(0.1, s.idleGestureDuration), 0, 1);
      ctx.fillStyle = 'rgba(182, 206, 224, 0.72)';
      for (let d = 0; d < 4; d++) {
        const dropPhase = (gt * 3 + d * 0.27) % 1;
        ctx.beginPath();
        ctx.arc(
          p.head.x + s.facing * (6 + dropPhase * 14) + (d - 1.5) * 3,
          p.head.y - 2 + dropPhase * dropPhase * 16,
          1.2,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    // Subtle player identifier dot & Medic / Downed / Deserter indicators
    if (s.isPlayer) {
      ctx.fillStyle = '#e9c86b';
      ctx.beginPath();
      ctx.moveTo(p.head.x, p.head.y - 13);
      ctx.lineTo(p.head.x - 4, p.head.y - 19);
      ctx.lineTo(p.head.x + 4, p.head.y - 19);
      ctx.closePath();
      ctx.fill();
    } else if (s.desertionState === 'captured') {
      // Disarmed POW marching hands-up with a subtle muted badge
      ctx.fillStyle = 'rgba(20, 26, 30, 0.72)';
      ctx.fillRect(p.head.x - 7, p.head.y - 25, 14, 13);
      ctx.strokeStyle = s.capturedByFaction === 'allies' ? '#95b87d' : '#cc786e';
      ctx.lineWidth = 1;
      ctx.strokeRect(p.head.x - 7, p.head.y - 25, 14, 13);
      ctx.font = '700 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8e4d8';
      ctx.fillText('俘', p.head.x, p.head.y - 15.5);
    } else if (s.desertionState === 'surrendered') {
      // Small muted white surrender pennant above kneeling soldier
      ctx.strokeStyle = '#d4d4cc';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.head.x - 3, p.head.y - 13);
      ctx.lineTo(p.head.x - 3, p.head.y - 25);
      ctx.stroke();
      ctx.fillStyle = 'rgba(235, 235, 226, 0.85)';
      ctx.fillRect(p.head.x - 2, p.head.y - 25, 8, 5);
    } else if (s.desertionState === 'fleeing') {
      // Clear warning mark for fleeing deserter (+ red-amber urgent tint during officer warning telegraph!)
      const warned = s.executionWarningTimer !== undefined;
      const pulse = 0.6 + 0.4 * Math.sin(performance.now() * (warned ? 0.022 : 0.01));
      ctx.font = '700 12px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = warned ? `rgba(240, 88, 64, ${pulse})` : `rgba(235, 192, 92, ${pulse})`;
      ctx.fillText('!', p.head.x, p.head.y - 16);
    } else if (s.downed && s.faction === 'allies') {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
      ctx.fillStyle = `rgba(220, 58, 58, ${0.55 + pulse * 0.45})`;
      ctx.fillRect(p.head.x - 2, p.head.y - 21, 4, 10);
      ctx.fillRect(p.head.x - 5, p.head.y - 18, 10, 4);
    }

    // Enemy artillery spotter binocular glint telegraph (lets sniper/player shoot him to abort incoming barrage!)
    if (s.isSpotter && (s.spotterGlint ?? 0) > 0.05 && !s.downed) {
      const gl = clamp(s.spotterGlint ?? 0, 0, 1);
      const gx = p.head.x + s.facing * 7;
      const gy = p.head.y - 1;
      ctx.strokeStyle = `rgba(255, 248, 224, ${0.88 * gl})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(gx - 12 * gl, gy);
      ctx.lineTo(gx + 12 * gl, gy);
      ctx.moveTo(gx, gy - 12 * gl);
      ctx.lineTo(gx, gy + 12 * gl);
      ctx.stroke();
      ctx.fillStyle = '#fffdf4';
      ctx.beginPath();
      ctx.arc(gx, gy, 2.5 * gl, 0, Math.PI * 2);
      ctx.fill();
    }

    } finally {
      ctx.restore();
    }
  }

export function drawSpeechLine(ctx: CanvasRenderingContext2D, s: Soldier, slotIndex: number): void {
    const p = s.pose;
    const by = p.head.y - 26 - slotIndex * 16;
    const fade = clamp(s.speechTimer / 0.6, 0, 1);
    ctx.save();
    try {
      ctx.globalAlpha = fade;
      ctx.font = s.speechPriority >= 4 ? '600 12px "Segoe UI", sans-serif' : '500 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Zero-blur crisp dark drop fill (avoids expensive D3D11 Skia shadowBlur passes in Edge!)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
      ctx.fillText(s.speechText, p.head.x + 1, by + 1);
      ctx.fillStyle = s.downed
        ? '#f0bab4'
        : s.desertionState !== 'normal'
        ? '#e8d7b0'
        : s.role === 'officer' && s.speechPriority >= 4
        ? '#f5dc93'
        : '#e8e2d2';
      ctx.fillText(s.speechText, p.head.x, by);
    } finally {
      ctx.restore();
    }
  }

export function drawWeaponSilhouette(ctx: CanvasRenderingContext2D, s: Soldier, id: WeaponId): void {
    const p = s.pose;
    const f = s.facing;
    ctx.save();
    ctx.translate(p.rightHand.x, p.rightHand.y);
    ctx.rotate(p.weaponAngle);
    if (f === -1) ctx.scale(1, -1);

    ctx.fillStyle = '#1f2326';
    if (id === 'shovel') {
      ctx.fillStyle = '#5c4632';
      ctx.fillRect(-6, -1.5, 24, 3);
      ctx.fillStyle = '#6f777c';
      ctx.fillRect(16, -4, 9, 8);
    } else if (id === 'at_launcher') {
      ctx.fillStyle = '#3f4936';
      ctx.fillRect(-14, -3.5, 38, 7);
    } else if (id === 'sniper') {
      ctx.fillRect(-7, -2, 36, 3.6);
      ctx.fillRect(4, -5.5, 11, 2.5); // Scope
    } else if (id === 'lmg') {
      ctx.fillRect(-8, -2.5, 32, 4.5);
      ctx.fillRect(6, 2, 7, 7); // Drum mag
      // Deployed bipod legs when prone or crouched!
      if (s.stance === 'prone' || s.stance === 'crouch') {
        ctx.strokeStyle = '#33383a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(19, 2);
        ctx.lineTo(23, 10);
        ctx.moveTo(19, 2);
        ctx.lineTo(15, 10);
        ctx.stroke();
      }
    } else if (id === 'assault') {
      ctx.fillRect(-7, -2, 25, 3.8);
      ctx.fillRect(5, 1.8, 4, 7); // Curved mag
    } else if (id === 'smg') {
      ctx.fillRect(-4, -2, 18, 3.6);
      ctx.fillRect(4, 1.5, 3, 7);
    } else if (id === 'pistol') {
      ctx.fillRect(0, -1.8, 10, 3);
    } else {
      // Bolt rifle
      ctx.fillStyle = '#4e3928';
      ctx.fillRect(-7, -1.5, 18, 3.2);
      ctx.fillStyle = '#25292c';
      ctx.fillRect(8, -1.5, 19, 2.3);
    }
    ctx.restore();
  }

export function drawBatchedSleepingRagdolls(
    ctx: CanvasRenderingContext2D,
    list: RagdollBody[],
    isAllies: boolean,
    isOld: boolean
  ): void {
    if (list.length === 0) return;
    const alpha = isOld ? 0.78 : 1;
    const bodyColor = isOld ? '#221c18' : '#0d0f10';
    const helmetColor = isAllies ? '#49583c' : '#4a3d40';

    ctx.save();
    try {
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Batch all bone rim highlights into ONE stroke call (fresh corpses only; old corpses have rimAlpha=0)
      if (!isOld) {
        ctx.strokeStyle = isAllies ? 'rgba(172, 194, 152, 0.26)' : 'rgba(198, 132, 122, 0.26)';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        for (let rIdx = 0; rIdx < list.length; rIdx++) {
          const r = list[rIdx];
          for (let i = 0; i < r.links.length; i++) {
            const link = r.links[i];
            if (!link.visible) continue;
            const a = r.nodes[link.a];
            const b = r.nodes[link.b];
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
        ctx.stroke();
      }

      // Batch all corpse bodies into ONE stroke call
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        const r = list[rIdx];
        for (let i = 0; i < r.links.length; i++) {
          const link = r.links[i];
          if (!link.visible) continue;
          const a = r.nodes[link.a];
          const b = r.nodes[link.b];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
      }
      ctx.stroke();

      // Batch all head silhouettes into ONE fill call
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        const head = list[rIdx].nodes[2];
        ctx.moveTo(head.x + 4.9, head.y);
        ctx.arc(head.x, head.y, 4.9, 0, Math.PI * 2);
      }
      ctx.fill();

      // Keep steel helmets identically angled along each corpse's neck axis
      ctx.fillStyle = helmetColor;
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        const r = list[rIdx];
        if (!r.helmetOn) continue;
        const head = r.nodes[2];
        const chest = r.nodes[1];
        const hAng = Math.atan2(head.y - chest.y, head.x - chest.x) + Math.PI * 0.5;
        ctx.save();
        ctx.translate(head.x, head.y);
        ctx.rotate(hAng);
        ctx.beginPath();
        ctx.arc(0, -1.2, 6.0, Math.PI * 1.05, -Math.PI * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }
  }

export function drawRagdoll(ctx: CanvasRenderingContext2D, r: RagdollBody, playerNation: PlayerNation = 'qingyuan'): void {
    if (!r.nodes || r.nodes.length < (r.isSeveredPart ? 2 : 11)) return;
    for (const nd of r.nodes) {
      if (!nd || !Number.isFinite(nd.x) || !Number.isFinite(nd.y)) return;
    }
    const age = Number.isFinite(r.age) ? (r.age as number) : 0;
    // Freshly fallen corpses stay clean & original (dark ink silhouette + faction tint + helmet!).
    // Only after ~12s lying in the rain do they very gradually pick up a light muddy patina.
    const mudAge = clamp((age - 12) / 36, 0, 1);
    const fadeOut = r.isSeveredPart ? clamp(r.life / 3.0, 0, 1) : 1;
    const alpha = (1 - mudAge * 0.22) * fadeOut;
    const rVf = resolveVisualFaction(r.faction, playerNation);
    const bodyColor =
      mudAge < 0.35
        ? '#0d0f10'
        : mudAge < 0.72
        ? (rVf === 'allies' ? '#171915' : '#1a1414')
        : '#221c18';
    const rimAlpha = (1 - mudAge) * 0.26;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawLinks = (strokeColor: string, width: number) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const link of r.links) {
        if (!link.visible) continue;
        const a = r.nodes[link.a];
        const b = r.nodes[link.b];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    };

    if (rimAlpha > 0.02) {
      drawLinks(
        rVf === 'allies'
          ? `rgba(172, 194, 152, ${rimAlpha})`
          : `rgba(198, 132, 122, ${rimAlpha})`,
        r.isSeveredPart ? 4.0 : 4.5
      );
    }
    drawLinks(bodyColor, r.isSeveredPart ? 2.8 : 3.2);

    if (!r.isSeveredPart) {
      const head = r.nodes[2];
      const chest = r.nodes[1];
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4.9, 0, Math.PI * 2);
      ctx.fill();
      if (r.helmetOn) {
        // Keep steel helmet visibly resting on fallen soldier's head, angled along neck axis
        const hAng = Math.atan2(head.y - chest.y, head.x - chest.x) + Math.PI * 0.5;
        ctx.save();
        ctx.translate(head.x, head.y);
        ctx.rotate(hAng);
        ctx.fillStyle = rVf === 'allies' ? '#49583c' : '#4a3d40';
        ctx.beginPath();
        ctx.arc(0, -1.2, 6.0, Math.PI * 1.05, -Math.PI * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (r.partLabel === 'head') {
      const head = r.nodes[1];
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

