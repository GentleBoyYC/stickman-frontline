import { buildCarvedTitleCanvas } from '../src/render/carvedTitle';
import {
  drawFactionEmblem,
  drawQingyuanNationalFlag,
  drawRedIronNationalFlag,
  FACTION_META,
} from '../src/render/flags';
import { RAIN_THEME } from '../src/render/mapThemes';

export type PosterFormat = 'landscape' | 'portrait';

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

/**
 * Renders a game-authentic waving national flag onto an offscreen canvas with cloth folds
 * and soft feathered edges so both flags appear distinctly yet atmospherically in the clouds.
 */
function drawAtmosphericFlag(
  ctx: CanvasRenderingContext2D,
  faction: 'allies' | 'enemies',
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
  phase: number,
  flipWave = false
): void {
  const off = document.createElement('canvas');
  const ow = 600;
  const oh = 400;
  off.width = ow;
  off.height = oh;
  const octx = off.getContext('2d');
  if (!octx) return;

  if (faction === 'allies') drawQingyuanNationalFlag(octx, 0, 0, ow, oh, false);
  else drawRedIronNationalFlag(octx, 0, 0, ow, oh, false);

  const waved = document.createElement('canvas');
  waved.width = ow + 44;
  waved.height = oh + 60;
  const wctx = waved.getContext('2d');
  if (!wctx) return;

  const strips = 80;
  const sw = ow / strips;
  for (let i = 0; i < strips; i++) {
    const u = i / strips;
    const wave = Math.sin(u * Math.PI * 2.4 + phase) * 16 * (0.28 + 0.72 * (flipWave ? 1 - u : u));
    const slope = Math.cos(u * Math.PI * 2.4 + phase);
    wctx.drawImage(off, i * sw, 0, sw + 0.9, oh, 22 + i * sw, 30 + wave, sw + 0.9, oh);
    wctx.fillStyle = slope > 0 ? `rgba(255,248,232,${slope * 0.16})` : `rgba(8,10,12,${-slope * 0.28})`;
    wctx.fillRect(22 + i * sw, 30 + wave, sw + 0.9, oh);
  }

  wctx.globalCompositeOperation = 'destination-in';
  const gx = wctx.createLinearGradient(0, 0, waved.width, 0);
  if (faction === 'allies') {
    gx.addColorStop(0, 'rgba(0,0,0,0.82)');
    gx.addColorStop(0.55, 'rgba(0,0,0,0.92)');
    gx.addColorStop(0.84, 'rgba(0,0,0,0.38)');
    gx.addColorStop(1, 'rgba(0,0,0,0)');
  } else {
    gx.addColorStop(0, 'rgba(0,0,0,0)');
    gx.addColorStop(0.16, 'rgba(0,0,0,0.38)');
    gx.addColorStop(0.45, 'rgba(0,0,0,0.92)');
    gx.addColorStop(1, 'rgba(0,0,0,0.82)');
  }
  wctx.fillStyle = gx;
  wctx.fillRect(0, 0, waved.width, waved.height);

  const gy = wctx.createLinearGradient(0, 0, 0, waved.height);
  gy.addColorStop(0, 'rgba(0,0,0,0)');
  gy.addColorStop(0.18, 'rgba(0,0,0,0.92)');
  gy.addColorStop(0.82, 'rgba(0,0,0,0.88)');
  gy.addColorStop(1, 'rgba(0,0,0,0)');
  wctx.fillStyle = gy;
  wctx.fillRect(0, 0, waved.width, waved.height);

  wctx.globalCompositeOperation = 'destination-out';
  const rng = mulberry32(faction === 'allies' ? 104729 : 229931);
  for (let s = 0; s < 16; s++) {
    wctx.fillStyle = `rgba(0,0,0,${0.05 + rng() * 0.12})`;
    wctx.beginPath();
    wctx.ellipse(rng() * waved.width, rng() * waved.height, 10 + rng() * 28, 12 + rng() * 38, rng() * Math.PI, 0, Math.PI * 2);
    wctx.fill();
  }
  wctx.globalCompositeOperation = 'source-over';

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.filter = 'blur(0.45px) saturate(1.08) contrast(1.06)';
  ctx.drawImage(waved, x, y, w, h);
  ctx.restore();
}

function drawLayeredCloudsAndSky(ctx: CanvasRenderingContext2D, W: number, H: number, horizonY: number): void {
  const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
  const top = RAIN_THEME.sky.frontlineToCitadel.top;
  const mid = RAIN_THEME.sky.frontlineToCitadel.mid;
  skyGrad.addColorStop(0, `rgb(${top[0] - 8}, ${top[1] - 9}, ${top[2] - 8})`);
  skyGrad.addColorStop((horizonY / H) * 0.56, `rgb(${mid[0] - 4}, ${mid[1] - 3}, ${mid[2] - 2})`);
  skyGrad.addColorStop(horizonY / H, '#5a666d');
  skyGrad.addColorStop(Math.min(1, horizonY / H + 0.14), '#2a2622');
  skyGrad.addColorStop(1, '#100e0c');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, W, H);

  const leftGlow = ctx.createRadialGradient(W * 0.16, horizonY * 0.55, 20, W * 0.16, horizonY * 0.55, W * 0.54);
  leftGlow.addColorStop(0, 'rgba(104, 134, 114, 0.28)');
  leftGlow.addColorStop(0.6, 'rgba(66, 86, 84, 0.12)');
  leftGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, W, H);

  const rightGlow = ctx.createRadialGradient(W * 0.84, horizonY * 0.54, 20, W * 0.84, horizonY * 0.54, W * 0.54);
  rightGlow.addColorStop(0, 'rgba(176, 62, 54, 0.28)');
  rightGlow.addColorStop(0.6, 'rgba(108, 42, 38, 0.12)');
  rightGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, W, H);

  const slit = ctx.createRadialGradient(W * 0.5, horizonY * 0.94, 10, W * 0.5, horizonY * 0.84, Math.max(W, H) * 0.44);
  slit.addColorStop(0, 'rgba(255, 184, 108, 0.28)');
  slit.addColorStop(0.32, 'rgba(186, 198, 206, 0.16)');
  slit.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = slit;
  ctx.fillRect(0, 0, W, H);

  const rng = mulberry32(42071);
  for (let i = 0; i < 46; i++) {
    const cx = rng() * W * 1.15 - W * 0.075;
    const cy = rng() * horizonY * 0.9;
    const rx = (0.09 + rng() * 0.18) * W;
    const ry = rx * (0.28 + rng() * 0.22);
    const tone = i % 3 === 0 ? '16,20,24' : i % 3 === 1 ? '44,54,62' : '82,92,98';
    const g = ctx.createRadialGradient(cx, cy, ry * 0.12, cx, cy, rx);
    g.addColorStop(0, `rgba(${tone}, ${0.12 + rng() * 0.18})`);
    g.addColorStop(1, `rgba(${tone}, 0)`);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

function drawDistantBattlefield(ctx: CanvasRenderingContext2D, W: number, horizonY: number, seed: number): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = 'rgba(42, 49, 55, 0.68)';
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 120);
  for (let x = 0; x <= W; x += 28) {
    const n = Math.sin(x * 0.0042 + 1.2) * 30 + Math.sin(x * 0.011) * 14 + Math.cos(x * 0.023) * 6;
    ctx.lineTo(x, horizonY - 22 + n);
  }
  ctx.lineTo(W, horizonY + 180);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#1f252a';
  ctx.beginPath();
  ctx.moveTo(0, horizonY + 260);
  for (let x = 0; x <= W; x += 24) {
    const n = Math.sin(x * 0.006 + 0.4) * 18 + Math.cos(x * 0.016) * 8;
    ctx.lineTo(x, horizonY + 12 + n);
  }
  ctx.lineTo(W, horizonY + 280);
  ctx.closePath();
  ctx.fill();

  // Left: Qingyuan ruined Greystone village church
  const lx = W * 0.095;
  const ly = horizonY + 12;
  ctx.fillStyle = 'rgba(23, 28, 32, 0.88)';
  ctx.fillRect(lx, ly - 60, 30, 72);
  ctx.beginPath();
  ctx.moveTo(lx - 4, ly - 60);
  ctx.lineTo(lx + 15, ly - 102);
  ctx.lineTo(lx + 34, ly - 60);
  ctx.closePath();
  ctx.fill();
  ctx.fillRect(lx - 42, ly - 32, 46, 44);
  ctx.fillStyle = 'rgba(218, 174, 96, 0.46)';
  ctx.fillRect(lx + 11, ly - 44, 8, 14);

  // Right: Red-Iron factory smokestacks
  const rx = W * 0.84;
  const ry = horizonY + 14;
  ctx.fillStyle = 'rgba(23, 20, 22, 0.88)';
  ctx.fillRect(rx, ry - 86, 12, 92);
  ctx.fillRect(rx + 28, ry - 114, 14, 120);
  ctx.fillRect(rx - 30, ry - 38, 92, 44);
  ctx.fillStyle = 'rgba(220, 88, 52, 0.42)';
  ctx.fillRect(rx + 2, ry - 18, 18, 4);
  ctx.fillRect(rx + 32, ry - 22, 22, 4);

  const drawDeadTree = (tx: number, ty: number, scale: number, lean: number) => {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(lean);
    ctx.strokeStyle = '#151718';
    ctx.lineCap = 'round';
    ctx.lineWidth = 7.5 * scale;
    ctx.beginPath();
    ctx.moveTo(0, 12);
    ctx.lineTo(0, -112 * scale);
    ctx.stroke();
    ctx.lineWidth = 3.4 * scale;
    for (const [sy, ex, ey] of [
      [-55, -24, -84],
      [-74, 28, -104],
      [-88, -18, -118],
      [-40, 22, -60],
    ]) {
      ctx.beginPath();
      ctx.moveTo(0, sy * scale);
      ctx.lineTo(ex * scale, ey * scale);
      ctx.stroke();
    }
    ctx.restore();
  };
  drawDeadTree(W * 0.04, horizonY + 42, 1.05, -0.06);
  drawDeadTree(W * 0.21, horizonY + 26, 0.72, 0.08);
  drawDeadTree(W * 0.77, horizonY + 28, 0.76, -0.05);
  drawDeadTree(W * 0.945, horizonY + 46, 1.15, 0.09);

  const mist = ctx.createLinearGradient(0, horizonY - 90, 0, horizonY + 130);
  mist.addColorStop(0, 'rgba(128, 146, 156, 0)');
  mist.addColorStop(0.55, 'rgba(116, 128, 134, 0.24)');
  mist.addColorStop(1, 'rgba(30, 26, 22, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(0, horizonY - 90, W, 220);

  for (let i = 0; i < 4; i++) {
    const fx = W * (0.18 + rng() * 0.64);
    const fy = horizonY + 2 + rng() * 14;
    const g = ctx.createRadialGradient(fx, fy, 1, fx, fy, 32 + rng() * 26);
    g.addColorStop(0, 'rgba(255, 168, 86, 0.42)');
    g.addColorStop(1, 'rgba(255, 100, 30, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(fx, fy, 56, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws organic turbulent layered fire & rising black smoke column emerging from the breached IFV roof.
 */
function drawRealisticExplosionFire(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  smokeHeight: number,
  seed: number
): void {
  const rng = mulberry32(seed);

  // Billowing thick dark soot smoke column curving upward
  const smokeSteps = 34;
  for (let i = 0; i < smokeSteps; i++) {
    const t = i / (smokeSteps - 1);
    const sy = y - 10 * scale - t * smokeHeight;
    const drift = Math.sin(t * 3.8 + 0.5) * 28 * scale + t * 48 * scale * (0.3 + rng() * 0.3);
    const sx = x + drift + (rng() - 0.5) * 28 * scale * (0.3 + t);
    const r = (24 + t * 92) * scale * (0.78 + rng() * 0.42);
    const g = ctx.createRadialGradient(sx, sy, r * 0.08, sx, sy, r);
    const isLitUnderbelly = t < 0.28 && i % 2 === 0;
    const col = isLitUnderbelly ? '72,30,16' : '15,16,18';
    const a = (1 - t * 0.62) * (t < 0.22 ? 0.72 : 0.42);
    g.addColorStop(0, `rgba(${col}, ${a})`);
    g.addColorStop(0.5, `rgba(22, 19, 19, ${a * 0.55})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wide volumetric orange glow illuminating the crater and opposing duelists
  const glowR = 250 * scale;
  const glow = ctx.createRadialGradient(x, y - 22 * scale, 10 * scale, x, y - 22 * scale, glowR);
  glow.addColorStop(0, 'rgba(255, 224, 134, 0.72)');
  glow.addColorStop(0.24, 'rgba(255, 118, 34, 0.44)');
  glow.addColorStop(0.52, 'rgba(182, 48, 18, 0.16)');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y - 22 * scale, glowR, 0, Math.PI * 2);
  ctx.fill();

  // Organic multi-puff turbulent flames
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const puffs = 44;
  for (let i = 0; i < puffs; i++) {
    const t = Math.pow(rng(), 1.4);
    const spread = (1 - t * 0.45) * 38 * scale;
    const px = x + (rng() - 0.5) * spread + Math.sin(t * 5.2) * 9 * scale;
    const py = y - 6 * scale - t * 92 * scale;
    const pr = (11 + (1 - t) * 21 + rng() * 10) * scale;
    const g = ctx.createRadialGradient(px, py, pr * 0.08, px, py, pr);
    if (t < 0.28) {
      g.addColorStop(0, 'rgba(255, 232, 168, 0.25)');
      g.addColorStop(0.45, 'rgba(255, 134, 34, 0.20)');
      g.addColorStop(1, 'rgba(210, 44, 10, 0)');
    } else if (t < 0.68) {
      g.addColorStop(0, 'rgba(255, 166, 48, 0.24)');
      g.addColorStop(0.55, 'rgba(220, 66, 16, 0.16)');
      g.addColorStop(1, 'rgba(130, 18, 6, 0)');
    } else {
      g.addColorStop(0, 'rgba(232, 86, 20, 0.18)');
      g.addColorStop(0.6, 'rgba(128, 26, 8, 0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
    }
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Streaked rising embers
  for (let i = 0; i < 68; i++) {
    const ex = x + (rng() - 0.42) * 240 * scale;
    const ey = y - (14 + rng() * smokeHeight * 1.05);
    const len = (4 + rng() * 12);
    const ang = -Math.PI * 0.5 + (rng() - 0.35) * 0.55;
    ctx.strokeStyle = rng() > 0.3 ? `rgba(255, 192, 86, ${0.44 + rng() * 0.5})` : `rgba(255, 102, 34, ${0.42 + rng() * 0.48})`;
    ctx.lineWidth = 1.4 + rng() * 1.8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex + Math.cos(ang) * len, ey + Math.sin(ang) * len);
    ctx.stroke();
  }
}

/**
 * Draws the game-authentic destroyed IFV at TRUE IN-GAME SCALE relative to soldiers!
 * (Game proportions: IFV hull = 212 x 46 units, soldier height = ~56-88 units -> IFV length ≈ 3.8x soldier height, hull roof ≈ soldier chest/head!).
 * Grounded tightly onto the 2D crater contour using left/right wheel contact sampling.
 */
function drawDestroyedBurningIFV(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  getGroundY: (px: number) => number,
  scale: number,
  smokeHeight: number,
  seed: number
): { wreckTopY: number } {
  const halfWheelSpan = 74 * scale;
  const leftGround = getGroundY(centerX - halfWheelSpan);
  const rightGround = getGroundY(centerX + halfWheelSpan);
  const tilt = Math.atan2(rightGround - leftGround, halfWheelSpan * 2);
  // Rest wheel bottoms slightly sunk (~3px) into the wet mud surface line
  const groundMidY = (leftGround + rightGround) * 0.5 + 3;
  // In local coords, wheel bottom is at y = +10
  const originY = groundMidY - 10 * scale * Math.cos(tilt);

  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const fireLocalX = -8 * scale;
  const fireLocalY = -36 * scale;
  const fireWX = centerX + fireLocalX * cos - fireLocalY * sin;
  const fireWY = originY + fireLocalX * sin + fireLocalY * cos;

  // Smoke & fire column behind hull breach
  drawRealisticExplosionFire(ctx, fireWX, fireWY, scale, smokeHeight, seed);

  ctx.save();
  ctx.translate(centerX, originY);
  ctx.rotate(tilt);
  ctx.scale(scale, scale);

  // Subtle grounded 2D mud contact shadow directly beneath belly
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.fillRect(-100, 3, 200, 8);

  // Hull silhouette (-104..108, -46..-4) matching src/render/vehicleAndNodeRenderer.ts verbatim!
  ctx.fillStyle = '#1b1715';
  ctx.strokeStyle = '#090807';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-104, -10);
  ctx.lineTo(-96, -46);
  ctx.lineTo(-34, -46);
  ctx.lineTo(-20, -31); // jagged armor breach
  ctx.lineTo(-4, -38);
  ctx.lineTo(14, -30);
  ctx.lineTo(30, -46);
  ctx.lineTo(74, -46);
  ctx.lineTo(108, -22);
  ctx.lineTo(102, -4);
  ctx.lineTo(-100, -4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Warm orange internal glow rim along blasted roof lip
  ctx.strokeStyle = 'rgba(255, 168, 72, 0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-40, -46);
  ctx.lineTo(-34, -46);
  ctx.lineTo(-20, -31);
  ctx.lineTo(-4, -38);
  ctx.lineTo(14, -30);
  ctx.lineTo(30, -46);
  ctx.lineTo(66, -46);
  ctx.stroke();

  // Cold rain sheen on intact sloped steel edges
  ctx.strokeStyle = 'rgba(182, 206, 218, 0.34)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-95, -45);
  ctx.lineTo(-50, -45);
  ctx.moveTo(74, -45);
  ctx.lineTo(106, -22);
  ctx.stroke();

  // Hull weld seams, vision slits, rivet dots (matching game renderer)
  ctx.strokeStyle = 'rgba(8, 8, 8, 0.82)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-66, -45);
  ctx.lineTo(-66, -12);
  ctx.moveTo(42, -45);
  ctx.lineTo(42, -12);
  ctx.moveTo(-98, -14);
  ctx.lineTo(102, -14);
  ctx.stroke();
  ctx.fillStyle = '#242b2d';
  ctx.fillRect(52, -42, 11, 4);
  ctx.fillRect(22, -40, 8, 3.5);
  ctx.fillStyle = 'rgba(195, 206, 192, 0.25)';
  for (let bx = -84; bx <= 70; bx += 22) {
    ctx.fillRect(bx, -43, 1.4, 1.4);
    ctx.fillRect(bx, -12, 1.4, 1.4);
  }

  // Rear hydraulic troop ramp blown open, resting UP along the crater slope (never piercing underground!)
  ctx.save();
  ctx.translate(-100, -4);
  ctx.rotate(-0.98);
  ctx.fillStyle = '#191615';
  ctx.strokeStyle = '#090807';
  ctx.lineWidth = 1.2;
  ctx.fillRect(-5, -40, 6, 40);
  ctx.strokeRect(-5, -40, 6, 40);
  ctx.restore();

  // Scorched Qingyuan emblem + callsign stencil
  ctx.save();
  ctx.globalAlpha = 0.56;
  drawFactionEmblem(ctx, 'allies', 50, -26, 7.6);
  ctx.fillStyle = 'rgba(226, 218, 202, 0.62)';
  ctx.font = '700 10.5px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('铁锤-04', -34, -22);
  ctx.restore();

  // Broken lower track belt & roadwheels (missing wheel 2 for blast damage!)
  ctx.fillStyle = '#12100f';
  ctx.strokeStyle = '#362f2b';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-88, -2);
  ctx.lineTo(-34, -2);
  ctx.moveTo(-2, -2);
  ctx.lineTo(84, -2);
  ctx.stroke();

  const wheelXs = [-82, -52, -20, 12, 46, 78];
  for (let i = 0; i < wheelXs.length; i++) {
    if (i === 2) continue;
    const wx = wheelXs[i];
    const wy = i === 3 ? -1.5 : 0;
    ctx.beginPath();
    ctx.arc(wx, wy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#4e443e';
    ctx.beginPath();
    ctx.arc(wx, wy, 4.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#362f2b';
  }

  // Detached tilted turret & bent 30mm autocannon barrel
  ctx.save();
  ctx.translate(42, -50);
  ctx.rotate(0.38);
  ctx.fillStyle = '#1d1917';
  ctx.strokeStyle = '#090807';
  ctx.lineWidth = 1.5;
  ctx.fillRect(-24, -12, 46, 18);
  ctx.strokeRect(-24, -12, 46, 18);
  ctx.fillStyle = '#24201e';
  ctx.fillRect(20, -6, 38, 5.2);
  ctx.strokeStyle = 'rgba(255, 160, 72, 0.72)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-22, -12);
  ctx.lineTo(14, -12);
  ctx.stroke();
  ctx.restore();

  // Foreground fire glow licking right over breach edge
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [fx, fy, fr] of [
    [-22, -35, 15],
    [-4, -38, 18],
    [14, -34, 14],
  ]) {
    const fg = ctx.createRadialGradient(fx, fy, 1, fx, fy, fr);
    fg.addColorStop(0, 'rgba(255, 224, 146, 0.42)');
    fg.addColorStop(0.5, 'rgba(255, 106, 24, 0.22)');
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(fx, fy, fr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  ctx.restore();

  return { wreckTopY: originY - 56 * scale };
}

/**
 * Draws a fallen stickman soldier lying STRICTLY ON TOP OF the 2D ground contour line!
 * Never buried underground: samples the terrain slope directly under the corpse and rests its body flush on the surface.
 */
function drawSurfaceCorpse(
  ctx: CanvasRenderingContext2D,
  x: number,
  getGroundY: (px: number) => number,
  scale: number,
  faction: 'allies' | 'enemies',
  pose: number,
  withRifle: boolean,
  stackOffsetY = 0,
  fireProximity = 0.5
): void {
  const isAllies = faction === 'allies';
  const gy = getGroundY(x);
  const slope = Math.atan2(getGroundY(x + 14 * scale) - getGroundY(x - 14 * scale), 28 * scale);

  // Blood seep hugging the surface contour directly underneath the body
  ctx.save();
  ctx.translate(x, gy - stackOffsetY * 0.2);
  ctx.rotate(slope);
  ctx.fillStyle = 'rgba(104, 12, 16, 0.66)';
  ctx.beginPath();
  ctx.ellipse(0, -1, 24 * scale, 3.2 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Body sits ON the surface contour (y = -5 local so torso rests flush on soil, NEVER inside mud!)
  ctx.save();
  ctx.translate(x, gy - 4.5 * scale - stackOffsetY);
  ctx.rotate(slope);
  ctx.scale(pose % 2 === 0 ? scale : -scale, scale);

  const limbCol = '#0d0c0c';
  const rimCol =
    fireProximity > 0.55
      ? 'rgba(232, 146, 82, 0.56)'
      : isAllies
      ? 'rgba(156, 184, 146, 0.48)'
      : 'rgba(196, 134, 126, 0.46)';
  const drawSeg = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    ctx.lineCap = 'round';
    ctx.strokeStyle = rimCol;
    ctx.lineWidth = w + 1.4;
    ctx.beginPath();
    ctx.moveTo(x1, y1 - 0.6);
    ctx.lineTo(x2, y2 - 0.6);
    ctx.stroke();
    ctx.strokeStyle = limbCol;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  if (pose === 0) {
    // Lying flat on back, one knee raised sharply into the rain
    drawSeg(-14, 0, 12, -2, 4.4);
    drawSeg(-14, 0, -26, -12, 3.6);
    drawSeg(-26, -12, -37, 2, 3.2);
    drawSeg(-14, 0, -34, 2, 3.4);
    drawSeg(8, -2, 22, 2, 3.0);
    drawSeg(8, -2, -2, -10, 2.8);
  } else if (pose === 1) {
    // Face-down slumped sprawled on crater rim
    drawSeg(-15, 0, 11, -3, 4.4);
    drawSeg(-15, 0, -31, 2, 3.5);
    drawSeg(-31, 2, -41, -3, 3.0);
    drawSeg(-15, 0, -27, -6, 3.2);
    drawSeg(9, -3, 25, 2, 3.0);
    drawSeg(9, -3, 18, -11, 2.8);
  } else if (pose === 2) {
    // Curled sideways clutching chest
    drawSeg(-12, 0, 11, -7, 4.4);
    drawSeg(-12, 0, -24, -10, 3.5);
    drawSeg(-24, -10, -32, 2, 3.0);
    drawSeg(-12, 0, -25, 3, 3.2);
    drawSeg(8, -6, 17, 2, 2.8);
    drawSeg(8, -6, 2, 2, 2.8);
  } else {
    // Fallen forward draped low across slope
    drawSeg(-16, 1, 13, -1, 4.4);
    drawSeg(-16, 1, -34, -4, 3.5);
    drawSeg(-16, 1, -30, 3, 3.2);
    drawSeg(10, -1, 27, -3, 3.0);
    drawSeg(10, -1, 2, -11, 2.8);
  }

  // Head + crisp faction steel helmet
  const hx = pose === 2 ? 17 : 19;
  const hy = pose === 2 ? -9 : -5;
  ctx.fillStyle = limbCol;
  ctx.beginPath();
  ctx.arc(hx, hy, 5.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isAllies ? '#495c3a' : '#4a2b2a';
  ctx.strokeStyle = isAllies ? 'rgba(182, 206, 168, 0.58)' : 'rgba(218, 138, 128, 0.55)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.arc(hx, hy - 1.2, 6.5, Math.PI * 0.92, Math.PI * 2.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (withRifle) {
    ctx.save();
    ctx.translate(10, 2.5);
    ctx.rotate(-0.08);
    ctx.strokeStyle = '#242725';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(22, 0);
    ctx.stroke();
    ctx.strokeStyle = '#62452f';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-17, 0.4);
    ctx.lineTo(-5, 0.4);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws a hero stickman duelist whose BOTH FEET are pinned directly to the real 2D ground
 * profile using getGroundY(backFootX) and getGroundY(frontFootX) — just like the game's IK solver!
 */
function drawDuelistSoldier(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  getGroundY: (px: number) => number,
  scale: number,
  faction: 'allies' | 'enemies',
  facing: 1 | -1
): { muzzleWorldX: number; muzzleWorldY: number } {
  const isAllies = faction === 'allies';
  const rimFire = 'rgba(255, 166, 80, 0.80)';
  const rimCold = isAllies ? 'rgba(154, 186, 168, 0.42)' : 'rgba(196, 134, 128, 0.38)';
  const bodyColor = '#0c0d0e';

  // Exact world-space foot grounding on the 2D ground curve (2-bone IK style!)
  const backFootWX = centerX + facing * -25 * scale;
  const frontFootWX = centerX + facing * 19 * scale;
  const backFootWY = getGroundY(backFootWX);
  const frontFootWY = getGroundY(frontFootWX);
  const baseMidY = (backFootWY + frontFootWY) * 0.5;

  const pelvis = { x: centerX + facing * -2 * scale, y: baseMidY - 36 * scale };
  const chest = { x: centerX + facing * 4 * scale, y: baseMidY - 67 * scale };
  const head = { x: centerX + facing * 6 * scale, y: baseMidY - 80 * scale };

  // Two-bone IK knee helper ensuring EXACT foot placement with natural bend
  const solveKnee = (hipX: number, hipY: number, footX: number, footY: number, l1: number, l2: number) => {
    const dx = footX - hipX;
    const dy = footY - hipY;
    const d = Math.min(l1 + l2 - 0.5, Math.max(Math.abs(l1 - l2) + 0.5, Math.hypot(dx, dy)));
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const mx = hipX + (a * dx) / d;
    const my = hipY + (a * dy) / d;
    // Bend knee forward toward facing direction
    const nx = -dy / d;
    const ny = dx / d;
    const cand1 = { x: mx + nx * h, y: my + ny * h };
    const cand2 = { x: mx - nx * h, y: my - ny * h };
    return (cand1.x - mx) * facing >= (cand2.x - mx) * facing ? cand1 : cand2;
  };

  const backKnee = solveKnee(pelvis.x, pelvis.y, backFootWX, backFootWY, 22 * scale, 22 * scale);
  const frontKnee = solveKnee(pelvis.x, pelvis.y, frontFootWX, frontFootWY, 22 * scale, 22 * scale);

  const drawLimb = (
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    w: number,
    fireEdge = true,
    coldEdge = false
  ) => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (fireEdge) {
      ctx.strokeStyle = rimFire;
      ctx.lineWidth = w * scale + 0.4;
      ctx.beginPath();
      ctx.moveTo(p1.x + facing * 1.1 * scale, p1.y - 0.3 * scale);
      ctx.lineTo(p2.x + facing * 1.1 * scale, p2.y - 0.3 * scale);
      ctx.stroke();
    }
    if (coldEdge) {
      ctx.strokeStyle = rimCold;
      ctx.lineWidth = w * scale + 0.3;
      ctx.beginPath();
      ctx.moveTo(p1.x - facing * 0.9 * scale, p1.y - 0.3 * scale);
      ctx.lineTo(p2.x - facing * 0.9 * scale, p2.y - 0.3 * scale);
      ctx.stroke();
    }
    ctx.strokeStyle = bodyColor;
    ctx.lineWidth = w * scale;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  };

  // Subtle grounded 2D foot-sole contacts sitting directly on soil line
  for (const [fx, fy] of [
    [backFootWX, backFootWY],
    [frontFootWX, frontFootWY],
  ]) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    ctx.beginPath();
    ctx.ellipse(fx, fy + 1, 8 * scale, 2.2 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft trailing scarf/ribbon blown outward by the explosion shockwave
  ctx.save();
  ctx.strokeStyle = isAllies ? 'rgba(84, 106, 68, 0.88)' : 'rgba(136, 46, 42, 0.88)';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4.2 * scale;
  ctx.beginPath();
  ctx.moveTo(chest.x - facing * scale, chest.y + scale);
  ctx.bezierCurveTo(
    chest.x - facing * 12 * scale,
    chest.y + 5 * scale,
    chest.x - facing * 22 * scale,
    chest.y - 2 * scale,
    chest.x - facing * 32 * scale,
    chest.y + 9 * scale
  );
  ctx.stroke();
  ctx.lineWidth = 2.6 * scale;
  ctx.beginPath();
  ctx.moveTo(chest.x - facing * scale, chest.y + 3 * scale);
  ctx.bezierCurveTo(
    chest.x - facing * 11 * scale,
    chest.y + 10 * scale,
    chest.x - facing * 20 * scale,
    chest.y + 8 * scale,
    chest.x - facing * 27 * scale,
    chest.y + 17 * scale
  );
  ctx.stroke();
  ctx.restore();

  // Back leg
  drawLimb(pelvis, backKnee, 4.4, false, true);
  drawLimb(backKnee, { x: backFootWX, y: backFootWY }, 4.0, false, true);

  // Relaxed trailing balance arm
  const backElbow = { x: chest.x - facing * 11 * scale, y: chest.y + 19 * scale };
  const backHand = { x: chest.x - facing * 15 * scale, y: chest.y + 33 * scale };
  drawLimb({ x: chest.x - facing * scale, y: chest.y + 4 * scale }, backElbow, 3.6, false, true);
  drawLimb(backElbow, backHand, 3.2, false, true);

  // Torso
  drawLimb(pelvis, chest, 5.4, true, true);

  // Tactical cross chest strap
  ctx.strokeStyle = isAllies ? 'rgba(212, 177, 94, 0.65)' : 'rgba(201, 194, 180, 0.60)';
  ctx.lineWidth = 1.4 * scale;
  ctx.beginPath();
  ctx.moveTo(chest.x - facing * 3 * scale, chest.y + 4 * scale);
  ctx.lineTo(pelvis.x + facing * 3 * scale, pelvis.y - 2 * scale);
  ctx.stroke();

  // Front bent leg planted exact on soil contour
  drawLimb(pelvis, frontKnee, 4.6, true, false);
  drawLimb(frontKnee, { x: frontFootWX, y: frontFootWY }, 4.2, true, false);

  // Head + game-authentic steel helmet
  ctx.save();
  ctx.translate(head.x, head.y);
  ctx.scale(facing * scale, scale);
  ctx.fillStyle = rimFire;
  ctx.beginPath();
  ctx.arc(0.9, 0, 7.3, -Math.PI * 0.42, Math.PI * 0.42);
  ctx.fill();
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.arc(0, 0, 7.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isAllies ? FACTION_META.allies.warGreen : '#312627';
  ctx.strokeStyle = '#0c0d0d';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, -1.5, 8.6, Math.PI * 0.94, Math.PI * 2.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = isAllies ? '#2b3623' : '#6f2321';
  ctx.beginPath();
  ctx.ellipse(0.5, -1.2, 10.5, 1.9, 0.03, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 200, 128, 0.88)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(0, -1.5, 8.4, -Math.PI * 0.46, -Math.PI * 0.02);
  ctx.stroke();
  ctx.fillStyle = isAllies ? '#d4b15e' : '#c9c2b4';
  ctx.fillRect(4.4, -5.2, 2.2, 2.2);
  ctx.restore();

  // Single outstretched shooting arm aiming military pistol straight across the crater!
  const shoulder = { x: chest.x + facing * scale, y: chest.y + 3 * scale };
  const elbow = { x: chest.x + facing * 21 * scale, y: chest.y + 2 * scale };
  const hand = { x: chest.x + facing * 40 * scale, y: chest.y + 0.5 * scale };
  drawLimb(shoulder, elbow, 4.0, true, false);
  drawLimb(elbow, hand, 3.6, true, false);

  ctx.save();
  ctx.translate(hand.x, hand.y);
  ctx.scale(facing * scale, scale);
  ctx.fillStyle = 'rgba(220, 232, 238, 0.65)';
  ctx.fillRect(-2.5, -6.2, 19.5, 1.1);
  ctx.fillStyle = '#181a1c';
  ctx.strokeStyle = '#090a0b';
  ctx.lineWidth = 0.8;
  ctx.fillRect(-3, -5.6, 20.5, 4.8);
  ctx.strokeRect(-3, -5.6, 20.5, 4.8);
  ctx.fillRect(15, -7.2, 2.0, 2.0);
  ctx.beginPath();
  ctx.moveTo(-2.5, -1);
  ctx.lineTo(2.6, -1);
  ctx.lineTo(1.2, 6.2);
  ctx.lineTo(-4.2, 5.8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeRect(2.2, -1.2, 4.2, 3.2);
  ctx.fillStyle = 'rgba(255, 240, 208, 0.9)';
  ctx.beginPath();
  ctx.arc(17.8, -4.6, 1.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  return {
    muzzleWorldX: hand.x + facing * 19 * scale,
    muzzleWorldY: hand.y - 4.2 * scale,
  };
}

function drawBarbedWireOnSurface(
  ctx: CanvasRenderingContext2D,
  x: number,
  getGroundY: (px: number) => number,
  w: number,
  scale: number
): void {
  const rng = mulberry32(Math.round(x * 13));
  const gy = getGroundY(x);
  const slope = Math.atan2(getGroundY(x + 40) - getGroundY(x - 40), 80);
  ctx.save();
  ctx.translate(x, gy);
  ctx.rotate(slope);
  ctx.strokeStyle = '#12100f';
  ctx.lineWidth = 4.0 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-w * 0.42, 4 * scale);
  ctx.lineTo(-w * 0.36, -32 * scale);
  ctx.moveTo(w * 0.42, 4 * scale);
  ctx.lineTo(w * 0.35, -28 * scale);
  ctx.stroke();

  ctx.strokeStyle = '#1f1d1b';
  ctx.lineWidth = 1.55 * scale;
  for (let i = 0; i < 6; i++) {
    const lx = -w * 0.42 + (i / 5) * w * 0.84 + (rng() - 0.5) * 12 * scale;
    const ly = -12 * scale + (rng() - 0.5) * 6 * scale;
    const rx = (14 + rng() * 9) * scale;
    const ry = (11 + rng() * 7) * scale;
    ctx.beginPath();
    ctx.ellipse(lx, ly, rx, ry, (rng() - 0.5) * 0.8, 0, Math.PI * 2);
    ctx.stroke();
    for (let b = 0; b < 3; b++) {
      const a = rng() * Math.PI * 2;
      const bx = lx + Math.cos(a) * rx;
      const by = ly + Math.sin(a) * ry;
      ctx.beginPath();
      ctx.moveTo(bx - 2.8 * scale, by - 2.8 * scale);
      ctx.lineTo(bx + 2.8 * scale, by + 2.8 * scale);
      ctx.moveTo(bx - 2.8 * scale, by + 2.8 * scale);
      ctx.lineTo(bx + 2.8 * scale, by - 2.8 * scale);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Pure 2D side-scrolling cross-section crater & layered earth strata!
 * Zero bodies buried underground — underground soil strictly contains authentic 2D soil layers,
 * buried stones, shell shrapnel, old timber planks, and roots, just like the game!
 */
function drawCraterAndTerrain2D(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  groundY: number,
  craterHalfW: number,
  craterDepth: number,
  fireGlowX: number,
  fireGlowY: number
): { getGroundY: (px: number) => number } {
  const cx = W * 0.5;
  const rng = mulberry32(99103);

  // Smooth flat shoulders on left/right rims where duelists stand + broad flat-bottomed blast crater for the huge IFV!
  const getGroundY = (px: number): number => {
    const d = (px - cx) / craterHalfW;
    const ad = Math.abs(d);
    if (ad < 0.50) {
      // Wide scorched crater floor so the giant IFV rests cleanly with full wheel clearance
      return groundY + craterDepth + Math.sin(px * 0.022) * 3.0;
    }
    if (ad < 1.0) {
      const t = (ad - 0.50) / 0.50;
      const s = t * t * (3 - 2 * t);
      return groundY + craterDepth * (1 - s) + Math.sin(px * 0.03) * 2.8;
    }
    if (ad < 1.36) {
      const t = (ad - 1.0) / 0.36;
      const lip = Math.sin(t * Math.PI) * 18;
      return groundY - lip + Math.sin(px * 0.028) * 2.2;
    }
    return groundY + Math.sin(px * 0.015) * 6 + Math.cos(px * 0.037) * 2.5;
  };

  // Thin rain-soaked crater puddle sheet sitting right on top of the flat crater floor
  const puddleY = groundY + craterDepth - 1;
  ctx.fillStyle = 'rgba(42, 34, 28, 0.9)';
  ctx.fillRect(cx - craterHalfW * 0.56, puddleY - 3, craterHalfW * 1.12, 10);
  const pGlow = ctx.createRadialGradient(fireGlowX, puddleY, 8, fireGlowX, puddleY, craterHalfW * 0.56);
  pGlow.addColorStop(0, 'rgba(255, 168, 72, 0.65)');
  pGlow.addColorStop(0.55, 'rgba(202, 82, 28, 0.25)');
  pGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = pGlow;
  ctx.fillRect(cx - craterHalfW * 0.56, puddleY - 5, craterHalfW * 1.12, 12);

  // Main 2D side-view soil mass
  const earthGrad = ctx.createLinearGradient(0, groundY - 20, 0, H);
  earthGrad.addColorStop(0, '#3a3026');
  earthGrad.addColorStop(0.18, '#282019');
  earthGrad.addColorStop(0.55, '#171310');
  earthGrad.addColorStop(1, '#090807');
  ctx.fillStyle = earthGrad;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, getGroundY(x));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  // Clip underground 2D soil strata details (stones, roots, horizontal earth bands, old planks — NO corpses underground!)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 8) ctx.lineTo(x, getGroundY(x));
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.clip();

  // Scorched top soil crust band matching game renderer
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#241d17';
  ctx.beginPath();
  for (let x = 0; x <= W; x += 8) {
    const py = getGroundY(x) + 4;
    if (x === 0) ctx.moveTo(x, py);
    else ctx.lineTo(x, py);
  }
  ctx.stroke();

  // Subtle geological mud strata bands
  for (let s = 0; s < 5; s++) {
    const base = groundY + craterDepth + 24 + s * 48;
    if (base > H) break;
    ctx.strokeStyle = `rgba(12, 10, 8, ${0.28 + s * 0.06})`;
    ctx.lineWidth = 8 + rng() * 14;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 36) {
      const y = base + Math.sin(x * 0.008 + s * 1.4) * 14;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Scattered buried pebbles, tiny deep roots & old wood splinter cross-sections (authentic 2D game soil cross-section!)
  for (let i = 0; i < 200; i++) {
    const mx = rng() * W;
    const gy = getGroundY(mx);
    const my = gy + 12 + rng() * Math.max(40, H - gy);
    ctx.fillStyle = rng() > 0.45 ? `rgba(10, 8, 7, ${0.34 + rng() * 0.4})` : `rgba(82, 68, 54, ${0.14 + rng() * 0.18})`;
    ctx.beginPath();
    ctx.ellipse(mx, my, 3 + rng() * 14, 1.8 + rng() * 5.5, (rng() - 0.5) * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle buried timber/stone fragments deep in soil for authentic geological detail (zero bodies underground!)
  for (const [fx, depth] of [
    [0.2, 95],
    [0.44, 130],
    [0.72, 108],
    [0.86, 175],
    [0.14, 210],
  ]) {
    const bx = W * fx;
    const by = getGroundY(bx) + depth;
    if (by < H - 24) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate((rng() - 0.5) * 0.25);
      ctx.fillStyle = 'rgba(26, 20, 16, 0.72)';
      ctx.fillRect(-18, -4, 36, 8);
      ctx.restore();
    }
  }

  // Faint warm blast bounce strictly along upper soil crust near crater center
  const crustGlow = ctx.createRadialGradient(fireGlowX, fireGlowY + 60, 20, cx, groundY + craterDepth, craterHalfW * 0.95);
  crustGlow.addColorStop(0, 'rgba(255, 118, 34, 0.28)');
  crustGlow.addColorStop(0.55, 'rgba(130, 48, 22, 0.10)');
  crustGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = crustGlow;
  ctx.fillRect(0, groundY - 30, W, H - groundY + 30);

  ctx.restore();

  // Sharp rain-wet surface contour sheen catching cold sky & orange firelight
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 8) {
    const py = getGroundY(x);
    if (x === 0) ctx.moveTo(x, py);
    else ctx.lineTo(x, py);
  }
  const edgeGrad = ctx.createLinearGradient(0, 0, W, 0);
  edgeGrad.addColorStop(0, 'rgba(138, 162, 152, 0.36)');
  edgeGrad.addColorStop(0.28, 'rgba(255, 160, 82, 0.52)');
  edgeGrad.addColorStop(0.5, 'rgba(255, 198, 112, 0.82)');
  edgeGrad.addColorStop(0.72, 'rgba(255, 154, 78, 0.52)');
  edgeGrad.addColorStop(1, 'rgba(168, 110, 104, 0.36)');
  ctx.strokeStyle = edgeGrad;
  ctx.stroke();

  return { getGroundY };
}

function drawRainAndGrain(ctx: CanvasRenderingContext2D, W: number, H: number, seed: number): void {
  const rng = mulberry32(seed);
  ctx.save();
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 290; i++) {
    const x = rng() * (W + 200) - 100;
    const y = rng() * H;
    const len = 26 + rng() * 48;
    const isNearFire = Math.abs(x - W * 0.5) < W * 0.24 && y > H * 0.22 && y < H * 0.86;
    ctx.strokeStyle = isNearFire
      ? `rgba(255, 196, 146, ${0.09 + rng() * 0.15})`
      : `rgba(196, 214, 224, ${0.06 + rng() * 0.14})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.22, y + len);
    ctx.stroke();
  }
  ctx.restore();

  const vig = ctx.createRadialGradient(W * 0.5, H * 0.52, Math.min(W, H) * 0.34, W * 0.5, H * 0.52, Math.max(W, H) * 0.8);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(0.74, 'rgba(6, 8, 10, 0.24)');
  vig.addColorStop(1, 'rgba(3, 4, 5, 0.78)');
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
      img.data[i + 3] = 16;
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

function drawTitleLockup(
  ctx: CanvasRenderingContext2D,
  W: number,
  topY: number,
  format: PosterFormat
): void {
  const cx = W * 0.5;
  const isLand = format === 'landscape';
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Seamless full-height radial soft wash behind monument title (zero hard edge)
  ctx.save();
  const centerY = isLand ? topY + 26 : topY + 90;
  ctx.translate(cx, centerY);
  ctx.scale(1.65, 0.78);
  const bg = ctx.createRadialGradient(0, 0, 40, 0, 0, W * 0.44);
  bg.addColorStop(0, 'rgba(6, 9, 12, 0.52)');
  bg.addColorStop(0.58, 'rgba(6, 9, 12, 0.24)');
  bg.addColorStop(1, 'rgba(6, 9, 12, 0)');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(0, 0, W * 0.44, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Eyebrow line
  const eyebrowY = isLand ? topY - 72 : topY - 94;
  ctx.font = `600 ${isLand ? 18 : 20}px "Segoe UI", "Arial", sans-serif`;
  ctx.fillStyle = 'rgba(232, 224, 208, 0.8)';
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '7px';
  ctx.fillText('QINGYUAN REPUBLIC   ·   RED-IRON FEDERATION', cx, eyebrowY);

  ctx.strokeStyle = 'rgba(212, 177, 94, 0.62)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - (isLand ? 250 : 190), eyebrowY + 22);
  ctx.lineTo(cx - 14, eyebrowY + 22);
  ctx.moveTo(cx + 14, eyebrowY + 22);
  ctx.lineTo(cx + (isLand ? 250 : 190), eyebrowY + 22);
  ctx.stroke();
  ctx.fillStyle = '#c85548';
  ctx.beginPath();
  ctx.arc(cx, eyebrowY + 22, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Greystone Monument Carved Narrative Title (pure procedural negative-space battle carvings!)
  if (isLand) {
    const titleCanvas = buildCarvedTitleCanvas({
      layout: 'single',
      width: 1840,
      height: 224,
      fireBounce: true,
      seed: 191811,
    });
    ctx.drawImage(titleCanvas, cx - titleCanvas.width * 0.5, topY - 60);
    ctx.font = '500 19px "Songti SC", "STSong", "Microsoft YaHei", serif';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '15px';
    ctx.fillStyle = 'rgba(236, 228, 212, 0.80)';
    ctx.fillText('火柴人战线 · 泥泞与硝烟', cx, topY + 150);
  } else {
    const titleCanvas = buildCarvedTitleCanvas({
      layout: 'stacked',
      width: 1020,
      height: 360,
      fireBounce: true,
      seed: 191822,
    });
    ctx.drawImage(titleCanvas, cx - titleCanvas.width * 0.5, topY - 72);
    ctx.font = '500 22px "Songti SC", "STSong", "Microsoft YaHei", serif';
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '14px';
    ctx.fillStyle = 'rgba(236, 228, 212, 0.82)';
    ctx.fillText('火柴人战线 · 泥泞与硝烟', cx, topY + 308);
  }

  ctx.restore();
}

export function renderPoster(canvas: HTMLCanvasElement, format: PosterFormat): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isLand = format === 'landscape';
  const W = isLand ? 1920 : 1080;
  const H = isLand ? 1080 : 1920;
  canvas.width = W;
  canvas.height = H;

  const horizonY = isLand ? 548 : 1080;
  const groundY = isLand ? 732 : 1385;
  const craterHalfW = isLand ? 610 : 410;
  const craterDepth = isLand ? 185 : 178;

  // TRUE 2D IN-GAME SCALE:
  // Soldier height ≈ 88 * heroScale; IFV hull = 212 * wreckScale wide, 46 * wreckScale tall (+ turret!).
  // Landscape: heroH ≈ 141px -> IFV length ≈ 657px (4.6× soldier height!), hull roof ≈ 143px tall (towering armored beast!)
  // Portrait:  heroH ≈ 111px -> IFV length ≈ 513px (4.6× soldier height!), hull roof ≈ 111px tall!
  const heroScale = isLand ? 1.60 : 1.26;
  const wreckScale = isLand ? 3.10 : 2.42;
  const corpseScale = heroScale * 0.94;
  const wreckX = W * 0.5 + (isLand ? 10 : 4);

  // 1. Stormy battlefield sky + opposing faction ambient washes
  drawLayeredCloudsAndSky(ctx, W, H, horizonY);

  // 2. Faint waving opposing national flags blended into each soldier's sky/smoke side
  if (isLand) {
    drawAtmosphericFlag(ctx, 'allies', -16, 180, 680, 455, 0.28, 0.7, false);
    drawAtmosphericFlag(ctx, 'enemies', W - 664, 180, 680, 455, 0.30, 2.3, true);
  } else {
    drawAtmosphericFlag(ctx, 'allies', -28, 535, 560, 380, 0.30, 0.8, false);
    drawAtmosphericFlag(ctx, 'enemies', W - 532, 535, 560, 380, 0.32, 2.5, true);
  }

  // 3. Distant hills, church & factory silhouettes, dead trees, mist
  drawDistantBattlefield(ctx, W, horizonY, isLand ? 31337 : 61613);

  // 4. Deep 2D side-view crater & layered soil strata (ZERO bodies buried underground!)
  const { getGroundY } = drawCraterAndTerrain2D(
    ctx,
    W,
    H,
    groundY,
    craterHalfW,
    craterDepth,
    wreckX,
    groundY + craterDepth - 110
  );

  // 5. Giant destroyed burning IFV resting solidly on the real crater floor contour!
  drawDestroyedBurningIFV(
    ctx,
    wreckX,
    getGroundY,
    wreckScale,
    isLand ? 320 : 620,
    isLand ? 8812 : 9912
  );

  // 6. Barbed wire stakes planted flush ON TOP of the outer surface rims
  drawBarbedWireOnSurface(ctx, W * 0.055, getGroundY, 130, isLand ? 1.15 : 0.92);
  drawBarbedWireOnSurface(ctx, W * 0.945, getGroundY, 130, isLand ? 1.15 : 0.92);

  // 7. Fallen corpses lying strictly ON TOP OF the 2D crater slopes, outer rims & beside the IFV ramp/nose (none crushed inside wheels!)
  // Format: [xFraction, faction, pose, withRifle, stackOffsetY, fireProximity]
  const corpseSpecs: Array<[number, 'allies' | 'enemies', number, boolean, number, number]> = isLand
    ? [
        [0.095, 'allies', 1, true, 0, 0.2],
        [0.212, 'allies', 0, true, 0, 0.42],
        [0.250, 'allies', 2, false, 9, 0.58],
        [0.286, 'enemies', 3, true, 0, 0.7],
        [0.318, 'allies', 0, false, 6, 0.82],
        [0.692, 'enemies', 1, true, 0, 0.78],
        [0.726, 'allies', 2, true, 8, 0.68],
        [0.762, 'enemies', 0, false, 0, 0.54],
        [0.795, 'enemies', 3, true, 0, 0.42],
        [0.902, 'enemies', 0, true, 0, 0.22],
      ]
    : [
        [0.068, 'allies', 1, true, 0, 0.2],
        [0.185, 'allies', 0, true, 0, 0.52],
        [0.222, 'enemies', 2, false, 8, 0.68],
        [0.258, 'allies', 3, true, 0, 0.8],
        [0.742, 'enemies', 1, true, 0, 0.8],
        [0.785, 'allies', 2, false, 8, 0.68],
        [0.822, 'enemies', 0, true, 0, 0.52],
        [0.932, 'enemies', 1, true, 0, 0.22],
      ];

  for (const [fx, fac, pose, rifle, stackY, prox] of corpseSpecs) {
    drawSurfaceCorpse(ctx, W * fx, getGroundY, corpseScale, fac, pose, rifle, stackY, prox);
  }

  // Fallen stray helmet sitting directly ON the crater wall surface
  const hx = W * (isLand ? 0.275 : 0.285);
  const hy = getGroundY(hx);
  ctx.save();
  ctx.translate(hx, hy - 2);
  ctx.rotate(0.45);
  ctx.fillStyle = FACTION_META.allies.warGreen;
  ctx.strokeStyle = 'rgba(220, 198, 152, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, 0, 9.5 * (isLand ? 1.15 : 1.0), Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 8. HERO DUELISTS standing with BOTH FEET grounded via 2-bone IK on the left/right crater rims!
  const leftHeroX = isLand ? W * 0.160 : W * 0.135;
  const rightHeroX = isLand ? W * 0.840 : W * 0.865;
  const leftMuzzle = drawDuelistSoldier(ctx, leftHeroX, getGroundY, heroScale, 'allies', 1);
  const rightMuzzle = drawDuelistSoldier(ctx, rightHeroX, getGroundY, heroScale, 'enemies', -1);

  // Subtle tense sightline dashed whisper cleanly passing OVER the burning IFV hull roof!
  const tensionLine = ctx.createLinearGradient(
    leftMuzzle.muzzleWorldX,
    leftMuzzle.muzzleWorldY,
    rightMuzzle.muzzleWorldX,
    rightMuzzle.muzzleWorldY
  );
  tensionLine.addColorStop(0, 'rgba(255, 224, 178, 0.22)');
  tensionLine.addColorStop(0.5, 'rgba(255, 210, 148, 0.04)');
  tensionLine.addColorStop(1, 'rgba(255, 224, 178, 0.22)');
  ctx.strokeStyle = tensionLine;
  ctx.lineWidth = 1.1;
  ctx.setLineDash([12, 18]);
  ctx.beginPath();
  ctx.moveTo(leftMuzzle.muzzleWorldX, leftMuzzle.muzzleWorldY);
  ctx.lineTo(rightMuzzle.muzzleWorldX, rightMuzzle.muzzleWorldY);
  ctx.stroke();
  ctx.setLineDash([]);

  // 9. Cold driving rain, vignette & film grain
  drawRainAndGrain(ctx, W, H, isLand ? 5519 : 7719);

  // 10. Cinematic solid weathered title
  drawTitleLockup(ctx, W, isLand ? 164 : 210, format);

  // 11. Bottom credit hairline
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `500 ${isLand ? 13 : 16}px "Segoe UI", "Arial", sans-serif`;
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '5px';
  ctx.fillStyle = 'rgba(222, 216, 202, 0.48)';
  ctx.fillText('GENTLEBOYYC  ×  ANTIGRAVITY   ·   2026', W * 0.5, H - (isLand ? 28 : 42));
  ctx.restore();
}
