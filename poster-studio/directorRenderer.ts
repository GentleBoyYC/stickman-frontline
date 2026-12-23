import { buildCarvedTitleCanvas } from '../src/render/carvedTitle';
import { drawQingyuanWarFlag, FACTION_META } from '../src/render/flags';

export type DirectorFormat = 'landscape' | 'portrait';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawDirectorSky(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  horizonY: number,
  flareX: number,
  flareY: number,
  isLand: boolean
): void {
  const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 140);
  sky.addColorStop(0, '#0a0f14');
  sky.addColorStop(0.32, '#142029');
  sky.addColorStop(0.68, '#26363f');
  sky.addColorStop(0.92, '#3d4c52');
  sky.addColorStop(1, '#1d1c19');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const farFire = ctx.createRadialGradient(
    isLand ? W * 0.86 : W * 0.78,
    horizonY + 8,
    10,
    isLand ? W * 0.86 : W * 0.78,
    horizonY + 8,
    isLand ? W * 0.45 : W * 0.62
  );
  farFire.addColorStop(0, 'rgba(218, 96, 44, 0.30)');
  farFire.addColorStop(0.42, 'rgba(138, 48, 30, 0.14)');
  farFire.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = farFire;
  ctx.fillRect(0, 0, W, H);

  const rng = mulberry32(isLand ? 191701 : 191702);
  for (let i = 0; i < 48; i++) {
    const cx = rng() * W * 1.16 - W * 0.08;
    const cy = rng() * horizonY * 0.88;
    const rx = (0.1 + rng() * 0.22) * W;
    const ry = rx * (0.24 + rng() * 0.22);
    const distToFlare = Math.hypot(cx - flareX, cy - flareY);
    const lit = Math.max(0, 1 - distToFlare / (Math.max(W, H) * 0.48));
    const g = ctx.createRadialGradient(cx, cy, ry * 0.1, cx, cy, rx);
    if (lit > 0.25 && i % 2 === 0) {
      g.addColorStop(
        0,
        `rgba(${Math.round(92 + lit * 98)}, ${Math.round(88 + lit * 56)}, ${Math.round(76 + lit * 16)}, ${0.14 + lit * 0.16})`
      );
    } else {
      g.addColorStop(0, `rgba(12, 18, 22, ${0.18 + rng() * 0.22})`);
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Soft feathered searchlight haze cutting faintly across distant misty sky
  const beamX = isLand ? W * 0.54 : W * 0.22;
  ctx.save();
  ctx.filter = 'blur(18px)';
  const beam = ctx.createLinearGradient(beamX, horizonY, beamX + (isLand ? -260 : 220), 0);
  beam.addColorStop(0, 'rgba(196, 222, 232, 0.14)');
  beam.addColorStop(0.6, 'rgba(182, 210, 222, 0.04)');
  beam.addColorStop(1, 'rgba(182, 210, 222, 0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(beamX - 24, horizonY + 12);
  ctx.lineTo(beamX - (isLand ? 380 : -110), 0);
  ctx.lineTo(beamX - (isLand ? 160 : -320), 0);
  ctx.lineTo(beamX + 24, horizonY + 12);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawParachuteFlare(
  ctx: CanvasRenderingContext2D,
  fx: number,
  fy: number,
  scale: number,
  targetX: number,
  targetY: number,
  seed: number
): void {
  const rng = mulberry32(seed);

  // Soft atmospheric volumetric light falling naturally through cold rain fog
  ctx.save();
  ctx.filter = 'blur(44px)';
  const cone = ctx.createLinearGradient(fx, fy, targetX, targetY);
  cone.addColorStop(0, 'rgba(255, 220, 146, 0.34)');
  cone.addColorStop(0.45, 'rgba(255, 192, 108, 0.16)');
  cone.addColorStop(0.85, 'rgba(255, 178, 92, 0.05)');
  cone.addColorStop(1, 'rgba(255, 178, 92, 0)');
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(fx - 34 * scale, fy);
  ctx.lineTo(fx + 34 * scale, fy);
  ctx.lineTo(targetX + 380 * scale, targetY + 130);
  ctx.lineTo(targetX - 380 * scale, targetY + 130);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const wideBloom = ctx.createRadialGradient(fx, fy + 40 * scale, 10, fx, fy + 140 * scale, 560 * scale);
  wideBloom.addColorStop(0, 'rgba(255, 206, 122, 0.22)');
  wideBloom.addColorStop(0.45, 'rgba(220, 148, 72, 0.08)');
  wideBloom.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wideBloom;
  ctx.beginPath();
  ctx.arc(fx, fy + 140 * scale, 560 * scale, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 24; i++) {
    const t = i / 23;
    const sx = fx + Math.sin(t * 4.5 + 0.6) * 24 * scale - t * 62 * scale;
    const sy = fy - 10 * scale - t * 185 * scale;
    const r = (10 + t * 52) * scale;
    const g = ctx.createRadialGradient(sx, sy, r * 0.1, sx, sy, r);
    const a = (1 - t * 0.72) * (t < 0.25 ? 0.34 : 0.16);
    g.addColorStop(0, t < 0.3 ? `rgba(255, 226, 168, ${a})` : `rgba(182, 196, 204, ${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const canopyY = fy - 62 * scale;
  const canopyR = 30 * scale;
  ctx.save();
  ctx.translate(fx - 8 * scale, canopyY);
  ctx.rotate(-0.14);

  ctx.strokeStyle = 'rgba(244, 222, 180, 0.45)';
  ctx.lineWidth = Math.max(0.9, 1.1 * scale);
  for (const ox of [-0.9, -0.45, 0, 0.45, 0.9]) {
    ctx.beginPath();
    ctx.moveTo(ox * canopyR, 0);
    ctx.lineTo(8 * scale, 58 * scale);
    ctx.stroke();
  }
  const domeGrad = ctx.createLinearGradient(0, -canopyR * 0.7, 0, 4 * scale);
  domeGrad.addColorStop(0, 'rgba(34, 42, 48, 0.92)');
  domeGrad.addColorStop(0.62, 'rgba(138, 102, 62, 0.92)');
  domeGrad.addColorStop(1, 'rgba(255, 206, 118, 0.95)');
  ctx.fillStyle = domeGrad;
  ctx.beginPath();
  ctx.arc(0, 0, canopyR, Math.PI, 0);
  ctx.quadraticCurveTo(canopyR * 0.5, -5 * scale, canopyR * 0.35, 0);
  ctx.quadraticCurveTo(0, -6 * scale, -canopyR * 0.35, 0);
  ctx.quadraticCurveTo(-canopyR * 0.5, -5 * scale, -canopyR, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  for (const [hr, col] of [
    [290 * scale, 'rgba(255, 168, 72, 0.14)'],
    [155 * scale, 'rgba(255, 202, 108, 0.28)'],
    [68 * scale, 'rgba(255, 232, 168, 0.56)'],
  ] as Array<[number, string]>) {
    const g = ctx.createRadialGradient(fx, fy, 2, fx, fy, hr);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, hr, 0, Math.PI * 2);
    ctx.fill();
  }

  const streak = ctx.createLinearGradient(fx - 260 * scale, fy, fx + 260 * scale, fy);
  streak.addColorStop(0, 'rgba(255, 210, 128, 0)');
  streak.addColorStop(0.5, 'rgba(255, 236, 186, 0.42)');
  streak.addColorStop(1, 'rgba(255, 210, 128, 0)');
  ctx.fillStyle = streak;
  ctx.fillRect(fx - 260 * scale, fy - 1.6 * scale, 520 * scale, 3.2 * scale);

  ctx.fillStyle = '#fff9e6';
  ctx.beginPath();
  ctx.arc(fx, fy, 6.2 * scale, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 14; i++) {
    const sx = fx + (rng() - 0.5) * 28 * scale;
    const sy = fy + (6 + rng() * 38) * scale;
    ctx.fillStyle = `rgba(255, 208, 118, ${0.35 + rng() * 0.55})`;
    ctx.beginPath();
    ctx.arc(sx, sy, (1 + rng() * 1.8) * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFarFrontline(ctx: CanvasRenderingContext2D, W: number, horizonY: number, isLand: boolean): void {
  const rng = mulberry32(isLand ? 81203 : 91207);

  ctx.fillStyle = 'rgba(30, 40, 46, 0.72)';
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 120);
  for (let x = 0; x <= W; x += 28) {
    ctx.lineTo(x, horizonY - 26 + Math.sin(x * 0.004 + 0.7) * 34 + Math.cos(x * 0.012) * 14);
  }
  ctx.lineTo(W, horizonY + 140);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#182024';
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 260);
  for (let x = 0; x <= W; x += 24) {
    ctx.lineTo(x, horizonY + 12 + Math.sin(x * 0.0065 + 2.1) * 18 + Math.cos(x * 0.019) * 6);
  }
  ctx.lineTo(W, horizonY + 280);
  ctx.closePath();
  ctx.fill();

  const bx = isLand ? W * 0.58 : W * 0.24;
  const by = horizonY + 18;
  ctx.fillStyle = '#161d21';
  ctx.fillRect(bx - 120, by - 26, 175, 42);
  ctx.fillStyle = '#2c3b42';
  for (const ax of [-86, -24, 34]) {
    ctx.beginPath();
    ctx.arc(bx + ax, by + 6, 16, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
  }

  const sx = isLand ? W * 0.87 : W * 0.82;
  const sy = horizonY + 14;
  ctx.fillStyle = '#141719';
  ctx.fillRect(sx - 40, sy - 34, 88, 42);
  ctx.fillRect(sx - 6, sy - 92, 11, 66);
  ctx.fillRect(sx + 20, sy - 118, 13, 92);

  const treeXs = isLand ? [0.06, 0.44, 0.72, 0.94] : [0.08, 0.42, 0.66, 0.93];
  for (const txFrac of treeXs) {
    const tx = W * txFrac;
    const ty = horizonY + 28;
    const sc = 0.65 + rng() * 0.55;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate((rng() - 0.5) * 0.14);
    ctx.strokeStyle = '#121517';
    ctx.lineCap = 'round';
    ctx.lineWidth = 6 * sc;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(0, -98 * sc);
    ctx.stroke();
    ctx.lineWidth = 2.6 * sc;
    for (const [yy, ex, ey] of [
      [-48, -22, -74],
      [-68, 26, -96],
      [-80, -14, -106],
    ]) {
      ctx.beginPath();
      ctx.moveTo(0, yy * sc);
      ctx.lineTo(ex * sc, ey * sc);
      ctx.stroke();
    }
    ctx.restore();
  }

  const mist = ctx.createLinearGradient(0, horizonY - 120, 0, horizonY + 120);
  mist.addColorStop(0, 'rgba(116, 138, 148, 0)');
  mist.addColorStop(0.55, 'rgba(112, 132, 140, 0.20)');
  mist.addColorStop(1, 'rgba(20, 22, 22, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, horizonY - 120, W, 240);
}

function solveTwoBoneKnee(
  hx: number,
  hy: number,
  fx: number,
  fy: number,
  l1: number,
  l2: number,
  facing: 1 | -1,
  bendForward = true
): { x: number; y: number } {
  const dx = fx - hx;
  const dy = fy - hy;
  const d = Math.min(l1 + l2 - 0.5, Math.max(Math.abs(l1 - l2) + 0.5, Math.hypot(dx, dy)));
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const mx = hx + (a * dx) / d;
  const my = hy + (a * dy) / d;
  const nx = -dy / d;
  const ny = dx / d;
  const c1 = { x: mx + nx * h, y: my + ny * h };
  const c2 = { x: mx - nx * h, y: my - ny * h };
  const dir = bendForward ? facing : -facing;
  return (c1.x - mx) * dir >= (c2.x - mx) * dir ? c1 : c2;
}

/**
 * Draws the lone standing soldier with natural MILITARY TWO-HANDED LOW-READY RIFLE HOLD!
 * - Rear (right) hand grips the rifle neck/stock trigger area near the hip/chest.
 * - Front (left) hand extends naturally forward beneath the wooden forend supporting the weight.
 * - Rifle angled gently downward (~26°) pointing toward the mud ahead of the fallen comrade —
 *   100% anatomically grounded, solemn, and consistent with the game's bolt-action silhouette.
 */
function drawLoneHeroLowReady(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  getGroundY: (px: number) => number,
  scale: number,
  facing: 1 | -1,
  headTilt: number
): void {
  const backFX = centerX + facing * -15 * scale;
  const frontFX = centerX + facing * 13 * scale;
  const backFY = getGroundY(backFX);
  const frontFY = getGroundY(frontFX);
  const baseY = (backFY + frontFY) * 0.5;

  const pelvis = { x: centerX, y: baseY - 36 * scale };
  const chest = { x: centerX + facing * 3 * scale, y: baseY - 67 * scale };
  const head = { x: centerX + facing * 4.5 * scale, y: baseY - 81 * scale };

  const backKnee = solveTwoBoneKnee(pelvis.x, pelvis.y, backFX, backFY, 21 * scale, 21 * scale, facing, true);
  const frontKnee = solveTwoBoneKnee(pelvis.x, pelvis.y, frontFX, frontFY, 21 * scale, 21 * scale, facing, true);

  // Rifle geometry in world space: held naturally at low ready (~26° downward)
  const rifleAngle = 0.44; // positive = sloping downward toward +x
  const gripHand = { x: chest.x + facing * 6 * scale, y: chest.y + 18 * scale }; // right/rear hand at trigger neck
  const cos = Math.cos(rifleAngle);
  const sin = Math.sin(rifleAngle);
  const supportDist = 20 * scale;
  const supportHand = {
    x: gripHand.x + facing * cos * supportDist,
    y: gripHand.y + sin * supportDist + 1.5 * scale,
  };

  // Solve natural bent elbows for BOTH hands gripping the rifle!
  const rearShoulder = { x: chest.x - facing * 1 * scale, y: chest.y + 3 * scale };
  const frontShoulder = { x: chest.x + facing * 2 * scale, y: chest.y + 3 * scale };
  const rearElbow = solveTwoBoneKnee(rearShoulder.x, rearShoulder.y, gripHand.x, gripHand.y, 17 * scale, 16 * scale, facing, false);
  const frontElbow = solveTwoBoneKnee(frontShoulder.x, frontShoulder.y, supportHand.x, supportHand.y, 17 * scale, 16 * scale, facing, false);

  const rimGold = 'rgba(255, 214, 128, 0.88)';
  const rimCool = 'rgba(130, 162, 174, 0.34)';
  const dark = '#0b0c0d';

  const seg = (p1: { x: number; y: number }, p2: { x: number; y: number }, w: number, topGold = true) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (topGold) {
      ctx.strokeStyle = rimGold;
      ctx.lineWidth = w * scale + 0.4;
      ctx.beginPath();
      ctx.moveTo(p1.x + facing * 1.1 * scale, p1.y - 0.8 * scale);
      ctx.lineTo(p2.x + facing * 1.1 * scale, p2.y - 0.8 * scale);
      ctx.stroke();
    } else {
      ctx.strokeStyle = rimCool;
      ctx.lineWidth = w * scale + 0.2;
      ctx.beginPath();
      ctx.moveTo(p1.x - facing * 0.8 * scale, p1.y - 0.3 * scale);
      ctx.lineTo(p2.x - facing * 0.8 * scale, p2.y - 0.3 * scale);
      ctx.stroke();
    }
    ctx.strokeStyle = dark;
    ctx.lineWidth = w * scale;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  };

  for (const [fx, fy] of [[backFX, backFY], [frontFX, frontFY]]) {
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.beginPath();
    ctx.ellipse(fx, fy + 1, 7.5 * scale, 2.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft weathered scarf tail drifting downward
  ctx.save();
  ctx.strokeStyle = 'rgba(72, 88, 60, 0.88)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.8 * scale;
  ctx.beginPath();
  ctx.moveTo(chest.x - facing * 1.5 * scale, chest.y + 1.5 * scale);
  ctx.bezierCurveTo(
    chest.x - facing * 10 * scale,
    chest.y + 6 * scale,
    chest.x - facing * 15 * scale,
    chest.y + 20 * scale,
    chest.x - facing * 21 * scale,
    chest.y + 30 * scale
  );
  ctx.stroke();
  ctx.lineWidth = 2.4 * scale;
  ctx.beginPath();
  ctx.moveTo(chest.x - facing * 1.5 * scale, chest.y + 3.5 * scale);
  ctx.bezierCurveTo(
    chest.x - facing * 8 * scale,
    chest.y + 11 * scale,
    chest.x - facing * 12 * scale,
    chest.y + 22 * scale,
    chest.x - facing * 16 * scale,
    chest.y + 33 * scale
  );
  ctx.stroke();
  ctx.restore();

  // Back leg & back (support) arm behind rifle
  seg(pelvis, backKnee, 4.4, false);
  seg(backKnee, { x: backFX, y: backFY }, 4.0, false);
  seg(frontShoulder, frontElbow, 3.4, false);
  seg(frontElbow, supportHand, 3.1, false);

  // Torso & front leg
  seg(pelvis, chest, 5.4, true);
  seg(pelvis, frontKnee, 4.6, true);
  seg(frontKnee, { x: frontFX, y: frontFY }, 4.2, true);

  // Bolt-action rifle matching game silhouette: wooden stock tucked near hip/chest + dark barrel sloping forward-down
  ctx.save();
  ctx.translate(gripHand.x, gripHand.y);
  ctx.scale(facing * scale, scale);
  ctx.rotate(rifleAngle);
  // Warm golden top-edge rim catching overhead flare along rifle barrel & stock
  ctx.strokeStyle = 'rgba(255, 222, 146, 0.68)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-13, -3.2);
  ctx.lineTo(36, -2.5);
  ctx.stroke();
  // Buttstock (wooden butt sloping slightly back-down toward shoulder/rib)
  ctx.fillStyle = '#4e3928';
  ctx.strokeStyle = '#0e0c0a';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-15, -1.8);
  ctx.lineTo(0, -2.0);
  ctx.lineTo(2, 2.2);
  ctx.lineTo(-15, 3.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Wooden forend under barrel
  ctx.fillStyle = '#5c422c';
  ctx.fillRect(0, -2.1, 21, 3.8);
  ctx.strokeRect(0, -2.1, 21, 3.8);
  // Steel receiver, bolt handle, barrel & front iron sight
  ctx.fillStyle = '#1e2224';
  ctx.fillRect(-1, -2.8, 12, 2.4);
  ctx.fillRect(21, -2.2, 16, 2.1);
  ctx.fillRect(35, -3.8, 1.8, 2.0);
  ctx.fillRect(6, -1.2, 1.4, 3.4); // bolt knob
  ctx.restore();

  // Rear/trigger arm drawn IN FRONT of stock so palm naturally wraps trigger neck
  seg(rearShoulder, rearElbow, 3.8, true);
  seg(rearElbow, gripHand, 3.4, true);

  // Subtle fingers wrapping beneath forend
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(supportHand.x, supportHand.y, 2.2 * scale, 0, Math.PI * 2);
  ctx.fill();

  // Head & iconic Qingyuan helmet gently gazing across at fallen comrade & flare
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.scale(facing * scale, scale);
  ctx.rotate(headTilt);

  ctx.fillStyle = rimGold;
  ctx.beginPath();
  ctx.arc(0.9, -0.6, 7.5, -Math.PI * 0.68, Math.PI * 0.30);
  ctx.fill();
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(0, 0, 7.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = FACTION_META.allies.warGreen;
  ctx.strokeStyle = '#0c0d0d';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, -1.6, 8.9, Math.PI * 0.94, Math.PI * 2.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2b3623';
  ctx.beginPath();
  ctx.ellipse(0.5, -1.3, 11.0, 2.0, 0.03, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 224, 152, 0.96)';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.arc(0, -1.6, 8.7, -Math.PI * 0.85, -Math.PI * 0.04);
  ctx.stroke();
  ctx.fillStyle = '#d4b15e';
  ctx.fillRect(4.4, -5.2, 2.2, 2.2);
  ctx.restore();
}

/**
 * Draws the fallen Qingyuan comrade lying strictly ON the opposite (right) trench slope!
 * Upper torso rests higher on the slope facing the standing soldier; lower hand hangs down
 * right next to the white unsent letter — making the narrative unmistakably clear at a glance.
 */
function drawFallenComradeOnSlope(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  getGroundY: (px: number) => number,
  scale: number
): { handWorldX: number; handWorldY: number } {
  const gy = getGroundY(centerX);
  const slope = Math.atan2(getGroundY(centerX + 20 * scale) - getGroundY(centerX - 20 * scale), 40 * scale);

  // Dark soaked blood stain hugging the slope surface beneath the comrade
  ctx.save();
  ctx.translate(centerX, gy - 1);
  ctx.rotate(slope);
  ctx.fillStyle = 'rgba(108, 14, 18, 0.68)';
  ctx.beginPath();
  ctx.ellipse(2 * scale, -1, 28 * scale, 3.8 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(centerX, gy - 5 * scale);
  ctx.rotate(slope);
  ctx.scale(scale, scale);

  const dark = '#0d0c0c';
  const rimGold = 'rgba(255, 206, 122, 0.72)';
  const seg = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    ctx.lineCap = 'round';
    ctx.strokeStyle = rimGold;
    ctx.lineWidth = w + 1.1;
    ctx.beginPath();
    ctx.moveTo(x1, y1 - 0.65);
    ctx.lineTo(x2, y2 - 0.65);
    ctx.stroke();
    ctx.strokeStyle = dark;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  // Legs resting toward trench floor (left = -x), torso lying slightly higher up slope (+x)
  seg(-6, 1, -24, 2, 3.8);
  seg(-24, 2, -37, -3, 3.4);
  seg(-6, 1, -22, -6, 3.6);
  seg(-22, -6, -34, 1, 3.2);
  // Torso slumped against the mud bank
  seg(-6, 1, 18, -4, 4.6);
  // Right arm resting awkwardly across chest
  seg(14, -3, 4, -8, 3.0);
  seg(4, -8, -4, -3, 2.8);
  // Left arm reaching down-slope toward the dropped letter at (-26, 4)!
  seg(13, -3, -6, 3, 3.0);
  seg(-6, 3, -24, 4.5, 2.8);

  // Head + slightly shifted olive steel helmet catching warm amber flare glow
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(24, -6, 5.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(25, -7.2);
  ctx.rotate(0.28);
  ctx.fillStyle = FACTION_META.allies.warGreen;
  ctx.strokeStyle = 'rgba(255, 214, 134, 0.72)';
  ctx.lineWidth = 1.05;
  ctx.beginPath();
  ctx.arc(0, 0, 7.2, Math.PI * 0.94, Math.PI * 2.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Fallen comrade's dropped rifle resting visibly on the mud just above his shoulder
  ctx.save();
  ctx.translate(22, 6);
  ctx.rotate(-0.14);
  ctx.strokeStyle = 'rgba(255, 214, 134, 0.45)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-14, -1.8);
  ctx.lineTo(24, -1.8);
  ctx.stroke();
  ctx.fillStyle = '#5c422c';
  ctx.fillRect(-14, -1.6, 17, 3.2);
  ctx.fillStyle = '#1f2326';
  ctx.fillRect(3, -1.6, 22, 2.4);
  ctx.restore();

  ctx.restore();

  const lx = -24 * scale;
  const ly = 4.5 * scale;
  return {
    handWorldX: centerX + lx * Math.cos(slope) - ly * Math.sin(slope),
    handWorldY: gy - 5 * scale + lx * Math.sin(slope) + ly * Math.cos(slope),
  };
}

function drawSandbagWall(ctx: CanvasRenderingContext2D, x: number, groundY: number, scale: number, cols = 3, rows = 3): void {
  ctx.save();
  ctx.translate(x, groundY);
  for (let r = 0; r < rows; r++) {
    const count = Math.max(1, cols - (r === rows - 1 ? 1 : 0));
    const offset = r % 2 === 1 ? 8 * scale : 0;
    for (let c = 0; c < count; c++) {
      const bx = (c - (count - 1) * 0.5) * 18 * scale + offset * 0.25;
      const by = -5 * scale - r * 8.5 * scale;
      ctx.fillStyle = r === rows - 1 ? '#574d3d' : '#40382d';
      ctx.strokeStyle = '#17130e';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx - 10 * scale, by - 4.5 * scale, 20 * scale, 9 * scale, 4 * scale);
      ctx.fill();
      ctx.stroke();
      if (r === rows - 1) {
        ctx.strokeStyle = 'rgba(255, 212, 134, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(bx - 7 * scale, by - 4.2 * scale);
        ctx.lineTo(bx + 7 * scale, by - 4.2 * scale);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawUnsentLetter(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y - 2.5 * scale);
  ctx.rotate(-0.18);
  // Subtle warm highlight aura so the tiny letter tells its story immediately
  const lg = ctx.createRadialGradient(0, 0, 2, 0, 0, 26 * scale);
  lg.addColorStop(0, 'rgba(255, 224, 152, 0.34)');
  lg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = lg;
  ctx.beginPath();
  ctx.arc(0, 0, 26 * scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#efe6d0';
  ctx.strokeStyle = 'rgba(64, 48, 32, 0.78)';
  ctx.lineWidth = 1.0;
  ctx.fillRect(-10 * scale, -6 * scale, 20 * scale, 12 * scale);
  ctx.strokeRect(-10 * scale, -6 * scale, 20 * scale, 12 * scale);
  ctx.beginPath();
  ctx.moveTo(-10 * scale, -6 * scale);
  ctx.lineTo(0, 1.5 * scale);
  ctx.lineTo(10 * scale, -6 * scale);
  ctx.stroke();
  ctx.fillStyle = '#5c7548';
  ctx.beginPath();
  ctx.arc(0, 1 * scale, 2 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTrenchTerrain(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  getGroundY: (px: number) => number,
  flareX: number,
  timberPosts: number[]
): void {
  const rng = mulberry32(30917);

  const earth = ctx.createLinearGradient(0, H * 0.62, 0, H);
  earth.addColorStop(0, '#322921');
  earth.addColorStop(0.24, '#201a15');
  earth.addColorStop(0.65, '#120f0d');
  earth.addColorStop(1, '#070605');
  ctx.fillStyle = earth;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 6) ctx.lineTo(x, getGroundY(x));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 6) ctx.lineTo(x, getGroundY(x));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.clip();

  ctx.strokeStyle = '#1b1511';
  ctx.lineWidth = 11;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 6) {
    const py = getGroundY(x) + 4;
    if (x === 0) ctx.moveTo(x, py);
    else ctx.lineTo(x, py);
  }
  ctx.stroke();

  for (let s = 0; s < 5; s++) {
    const base = H * 0.78 + s * 46;
    if (base > H) break;
    ctx.strokeStyle = `rgba(9, 7, 6, ${0.30 + s * 0.05})`;
    ctx.lineWidth = 9 + rng() * 14;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 36) {
      const y = base + Math.sin(x * 0.008 + s * 1.5) * 12;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.fillStyle = '#2d231a';
  ctx.strokeStyle = '#14100b';
  ctx.lineWidth = 1.4;
  for (const px of timberPosts) {
    const py = getGroundY(px);
    ctx.fillRect(px - 4, py - 2, 8, 54);
    ctx.strokeRect(px - 4, py - 2, 8, 54);
  }

  for (let i = 0; i < 190; i++) {
    const mx = rng() * W;
    const gy = getGroundY(mx);
    const my = gy + 12 + rng() * Math.max(40, H - gy);
    ctx.fillStyle = rng() > 0.45 ? `rgba(8, 6, 5, ${0.36 + rng() * 0.42})` : `rgba(84, 68, 54, ${0.14 + rng() * 0.16})`;
    ctx.beginPath();
    ctx.ellipse(mx, my, 3 + rng() * 14, 1.8 + rng() * 5.2, (rng() - 0.5) * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.lineWidth = 2.8;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 6) {
    const py = getGroundY(x);
    if (x === 0) ctx.moveTo(x, py);
    else ctx.lineTo(x, py);
  }
  const edge = ctx.createLinearGradient(Math.max(0, flareX - 520), 0, Math.min(W, flareX + 520), 0);
  edge.addColorStop(0, 'rgba(130, 158, 168, 0.32)');
  edge.addColorStop(0.42, 'rgba(255, 206, 122, 0.72)');
  edge.addColorStop(0.62, 'rgba(255, 224, 152, 0.88)');
  edge.addColorStop(1, 'rgba(148, 122, 108, 0.34)');
  ctx.strokeStyle = edge;
  ctx.stroke();
}

function drawGoldenRainAndGrain(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  flareX: number,
  flareY: number,
  seed: number
): void {
  const rng = mulberry32(seed);
  ctx.save();
  for (let i = 0; i < 320; i++) {
    const x = rng() * (W + 220) - 110;
    const y = rng() * H;
    const len = 24 + rng() * 52;
    const d = Math.hypot(x - flareX, y - (flareY + 180));
    const lit = Math.max(0, 1 - d / (Math.max(W, H) * 0.42));
    ctx.lineWidth = lit > 0.3 ? 1.35 : 1.0;
    ctx.strokeStyle =
      lit > 0.18
        ? `rgba(255, 222, 154, ${0.12 + lit * 0.32})`
        : `rgba(188, 212, 224, ${0.05 + rng() * 0.12})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.18, y + len);
    ctx.stroke();
  }
  ctx.restore();

  const vig = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.34, W * 0.5, H * 0.46, Math.max(W, H) * 0.82);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.75, 'rgba(4, 6, 8, 0.22)');
  vig.addColorStop(1, 'rgba(2, 3, 5, 0.72)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  const grain = document.createElement('canvas');
  grain.width = 160;
  grain.height = 160;
  const gctx = grain.getContext('2d');
  if (gctx) {
    const img = gctx.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(rng() * 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 15;
    }
    gctx.putImageData(img, 0, 0);
    const pat = ctx.createPattern(grain, 'repeat');
    if (pat) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }
}

export function renderDirectorArt(canvas: HTMLCanvasElement, format: DirectorFormat): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isLand = format === 'landscape';
  const W = isLand ? 1920 : 1080;
  const H = isLand ? 1080 : 1920;
  canvas.width = W;
  canvas.height = H;

  const horizonY = isLand ? 580 : 1120;
  const flareX = isLand ? W * 0.71 : W * 0.56;
  const flareY = isLand ? 255 : 680;

  drawDirectorSky(ctx, W, H, horizonY, flareX, flareY, isLand);
  drawFarFrontline(ctx, W, horizonY, isLand);

  const heroX = isLand ? W * 0.315 : W * 0.375;
  drawParachuteFlare(
    ctx,
    flareX,
    flareY,
    isLand ? 1.25 : 1.38,
    heroX + (isLand ? 160 : 80),
    isLand ? 810 : 1420,
    isLand ? 4411 : 5511
  );

  // Sweeping organic 2D trench profile
  const getGroundY = (px: number): number => {
    if (isLand) {
      const d = (px - W * 0.39) / 315;
      const ad = Math.abs(d);
      if (ad < 0.45) return 838 + Math.sin(px * 0.024) * 3;
      if (ad < 1.0) {
        const t = (ad - 0.45) / 0.55;
        const s = t * t * (3 - 2 * t);
        return 838 - 96 * s + Math.sin(px * 0.028) * 2.5;
      }
      return 742 + Math.sin(px * 0.011) * 14 + Math.cos(px * 0.03) * 3;
    } else {
      const d = (px - W * 0.48) / 310;
      const ad = Math.abs(d);
      if (ad < 0.44) return 1468 + Math.sin(px * 0.026) * 3;
      if (ad < 1.0) {
        const t = (ad - 0.44) / 0.56;
        const s = t * t * (3 - 2 * t);
        return 1468 - 102 * s + Math.sin(px * 0.028) * 2.5;
      }
      return 1366 + Math.sin(px * 0.013) * 12 + Math.cos(px * 0.032) * 3;
    }
  };

  // Warm puddle reflection across trench floor
  const puddleY = isLand ? 838 : 1468;
  const pX = isLand ? W * 0.39 : W * 0.48;
  const pGlow = ctx.createRadialGradient(pX, puddleY, 8, pX, puddleY, 220);
  pGlow.addColorStop(0, 'rgba(255, 206, 118, 0.44)');
  pGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pGlow;
  ctx.fillRect(pX - 240, puddleY - 8, 480, 14);

  // Small Qingyuan war flag on left parapet
  const flagX = isLand ? W * 0.195 : W * 0.145;
  const flagY = getGroundY(flagX);
  ctx.save();
  ctx.translate(flagX, flagY);
  ctx.rotate(-0.12);
  ctx.strokeStyle = '#1b1815';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 6);
  ctx.lineTo(0, -118);
  ctx.stroke();
  ctx.globalAlpha = 0.72;
  drawQingyuanWarFlag(ctx, 2, -114, 72, 42);
  ctx.restore();

  // Sandbag breastwork seated tightly on far-right forward parapet behind the fallen comrade
  const bagX = isLand ? W * 0.575 : W * 0.815;
  drawSandbagWall(ctx, bagX, getGroundY(bagX) + 8, isLand ? 1.4 : 1.25, 3, 3);

  // 2D trench soil cross-section
  drawTrenchTerrain(
    ctx,
    W,
    H,
    getGroundY,
    flareX,
    isLand ? [510, 560, 930, 975] : [285, 338, 695, 745]
  );

  // Fallen Qingyuan comrade lying right ON the opposite (right) slope facing the lone soldier!
  const comradeX = isLand ? W * 0.495 : W * 0.655;
  const comradeHand = drawFallenComradeOnSlope(ctx, comradeX, getGroundY, isLand ? 1.72 : 1.68);

  // Unsent white field letter resting cleanly on the trench floor just in front of the comrade's outstretched hand!
  const letterX = comradeHand.handWorldX - (isLand ? 44 : 34);
  drawUnsentLetter(ctx, letterX, getGroundY(letterX), isLand ? 1.42 : 1.28);

  // Lone survivor standing directly opposite, rifle held naturally in two-handed low-ready, gazing across at comrade & flare
  drawLoneHeroLowReady(ctx, heroX, getGroundY, isLand ? 1.82 : 1.92, 1, isLand ? -0.18 : -0.24);

  // Golden rain cone & 35mm theatrical film grain
  drawGoldenRainAndGrain(ctx, W, H, flareX, flareY, isLand ? 7001 : 7002);

  // Minimalist title lockup (cleanly stripped of Chinese subtitles; year = 2026 only!)
  ctx.save();
  if (isLand) {
    const title = buildCarvedTitleCanvas({
      layout: 'stacked',
      width: 960,
      height: 336,
      fireBounce: false,
      seed: 191822,
    });
    const tx = 108;
    const ty = 152;
    const wash = ctx.createRadialGradient(tx + 420, ty + 160, 30, tx + 420, ty + 160, 560);
    wash.addColorStop(0, 'rgba(6, 10, 14, 0.56)');
    wash.addColorStop(1, 'rgba(6, 10, 14, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, H);

    ctx.font = '600 16px "Segoe UI", "Arial", sans-serif';
    ctx.fillStyle = 'rgba(222, 214, 196, 0.72)';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '6px';
    ctx.fillText('QINGYUAN  ·  RED-IRON  ·  2026', tx + 18, ty - 14);

    ctx.drawImage(title, tx - 14, ty);

    // Subtle olive -> crimson frontline accent bar
    ctx.fillStyle = '#7c9669';
    ctx.fillRect(tx + 18, ty + 346, 180, 2);
    ctx.fillStyle = '#c2554e';
    ctx.fillRect(tx + 198, ty + 346, 86, 2);

    ctx.textAlign = 'right';
    ctx.font = '500 13px "Segoe UI", sans-serif';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '5px';
    ctx.fillStyle = 'rgba(224, 216, 198, 0.48)';
    ctx.fillText('GENTLEBOYYC × ANTIGRAVITY  ·  2026', W - 76, H - 40);
  } else {
    const title = buildCarvedTitleCanvas({
      layout: 'stacked',
      width: 980,
      height: 344,
      fireBounce: true,
      seed: 191822,
    });
    const wash = ctx.createRadialGradient(W * 0.5, 290, 40, W * 0.5, 290, 560);
    wash.addColorStop(0, 'rgba(6, 10, 14, 0.58)');
    wash.addColorStop(1, 'rgba(6, 10, 14, 0)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, W, 680);

    ctx.textAlign = 'center';
    ctx.font = '600 18px "Segoe UI", sans-serif';
    ctx.fillStyle = 'rgba(226, 218, 200, 0.72)';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '7px';
    ctx.fillText('REPUBLIC OF QINGYUAN   ·   RED-IRON FEDERATION', W * 0.5, 118);

    ctx.drawImage(title, (W - title.width) * 0.5, 146);

    ctx.fillStyle = '#7c9669';
    ctx.fillRect(W * 0.5 - 120, H - 96, 160, 2);
    ctx.fillStyle = '#c2554e';
    ctx.fillRect(W * 0.5 + 40, H - 96, 80, 2);

    ctx.font = '500 14px "Segoe UI", sans-serif';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '5px';
    ctx.fillStyle = 'rgba(218, 210, 194, 0.48)';
    ctx.fillText('GENTLEBOYYC × ANTIGRAVITY  ·  2026', W * 0.5, H - 56);
  }
  ctx.restore();
}
