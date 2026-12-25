import { MAP_ZONES } from '../../core/constants';
import { IFV_DOOR_LOCAL, TANK_HATCH_LOCAL } from '../../entities/boarding';
import { clamp } from '../../core/math';
import type { Faction, FrontlineNode, PlayerNation, Vehicle } from '../../core/types';
import type { WorldSimulation } from '../../simulation/worldSim';
import { FACTION_META, resolveVisualFaction } from '../flags';
import type { GLBatcher2D } from './batcher';
import { parseColor } from './colorUtil';
import type { GLTextureManager } from './texturesGL';

/**
 * Authentic stencil emblem decal painted onto tank/IFV hulls (matches flags.ts drawFactionEmblem).
 * Always rendered upright and un-mirrored along hull tilt angle.
 */
function drawFactionEmblemGL(
  batch: GLBatcher2D,
  visualFaction: Faction,
  cx: number,
  cy: number,
  size: number,
  angle: number
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const pt = (lx: number, ly: number): [number, number] => [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
  const rRect = (lx: number, ly: number, w: number, h: number, col: string, alpha = 1) => {
    const [rx, ry] = pt(lx + w * 0.5, ly + h * 0.5);
    batch.fillRotatedRect(rx, ry, w, h, angle, col, alpha);
  };

  if (visualFaction === 'allies') {
    const c = FACTION_META.allies;
    batch.fillCircle(cx, cy, size, 'rgba(28,36,30,0.82)', 1, 14);
    batch.strokeArc(cx, cy, size, 0, Math.PI * 2, Math.max(1.1, size * 0.16), c.gold, 1, 14);
    // Stone bridge horizontal deck + arch cutout + wheat sun dot
    rRect(-size * 0.58, -size * 0.04, size * 1.16, size * 0.24, c.gold);
    batch.fillArcSector(cx, cy + size * 0.28, size * 0.3, size * 0.3, Math.PI + angle, Math.PI * 2 + angle, '#24302a', 1, 8);
    const [sx, sy] = pt(0, -size * 0.34);
    batch.fillCircle(sx, sy, size * 0.18, c.gold, 1, 8);
  } else {
    const c = FACTION_META.enemies;
    rRect(-size, -size * 0.72, size * 2, size * 1.44, c.crimson);
    const [x0, y0] = pt(-size, -size * 0.72);
    const [x1, y1] = pt(size, -size * 0.72);
    const [x2, y2] = pt(size, size * 0.72);
    const [x3, y3] = pt(-size, size * 0.72);
    batch.strokeLine(x0, y0, x1, y1, 1, c.charcoal);
    batch.strokeLine(x1, y1, x2, y2, 1, c.charcoal);
    batch.strokeLine(x2, y2, x3, y3, 1, c.charcoal);
    batch.strokeLine(x3, y3, x0, y0, 1, c.charcoal);
    rRect(-size * 0.16, -size * 0.52, size * 0.32, size * 1.04, c.bone);
    rRect(-size * 0.52, -size * 0.16, size * 1.04, size * 0.32, c.bone);
  }
}

/**
 * Draws a waving national flag of Qingyuan Republic or Red-Iron Federation in WebGL2.
 */
export function drawWavingFlagGL(
  batch: GLBatcher2D,
  visualFaction: Faction,
  x: number,
  y: number,
  w: number,
  h: number,
  time: number
): void {
  const segs = 4;
  const sw = w / segs;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const wy0 = Math.sin(time * 5.2 - t0 * 3.8 + x * 0.05) * 2.4 * t0;
    const wy1 = Math.sin(time * 5.2 - t1 * 3.8 + x * 0.05) * 2.4 * t1;
    const sx0 = x + i * sw;
    const sx1 = sx0 + sw;
    const drawBand = (off: number, bh: number, col: string) => {
      const c = parseColor(col);
      batch.fillQuadRGBA(sx0, y + off + wy0, sx1, y + off + wy1, sx1, y + off + bh + wy1, sx0, y + off + bh + wy0, c[0], c[1], c[2], c[3]);
    };
    if (visualFaction === 'allies') {
      const m = FACTION_META.allies;
      const bH = h / 3;
      drawBand(0, bH + 0.3, m.mist);
      drawBand(bH, bH + 0.3, m.olive);
      drawBand(bH * 2, bH, m.ironTeal);
      if (i === 0) {
        drawBand(0, h, m.gold);
      }
      if (i === 1) {
        const cx = sx0 + sw * 0.55;
        const cy = y + h * 0.5 + (wy0 + wy1) * 0.5;
        const r = Math.min(w, h) * 0.22;
        batch.fillCircle(cx, cy, r, 'rgba(30,38,34,0.82)', 1, 10);
        batch.strokeArc(cx, cy, r, 0, Math.PI * 2, 0.9, m.gold, 1, 10);
      }
    } else {
      const m = FACTION_META.enemies;
      drawBand(0, h, m.charcoal);
      drawBand(h * 0.21, h * 0.49, m.bone);
      drawBand(h * 0.26, h * 0.4, m.crimson);
      if (i === 1) {
        const cx = (sx0 + sx1) * 0.5;
        const cy = y + h * 0.46 + (wy0 + wy1) * 0.5;
        const r = h * 0.17;
        batch.fillCircle(cx, cy, r, m.crimson, 1, 8);
        batch.fillRect(cx - r * 0.24, cy - r * 0.68, r * 0.48, r * 1.36, m.bone);
        batch.fillRect(cx - r * 0.68, cy - r * 0.24, r * 1.36, r * 0.48, m.bone);
      }
    }
  }
}

export function drawVehicleGL(
  batch: GLBatcher2D,
  textures: GLTextureManager,
  v: Vehicle,
  showInterior: boolean,
  playerNation: PlayerNation
): void {
  if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.angle)) return;
  const vf = resolveVisualFaction(v.faction, playerNation);
  const dir = v.faction === 'enemies' ? -1 : 1;
  const cos = Math.cos(v.angle);
  const sin = Math.sin(v.angle);
  const toW = (lx: number, ly: number): [number, number] => {
    const mx = lx * dir;
    return [v.x + mx * cos - ly * sin, v.y + mx * sin + ly * cos];
  };
  const armorTex = textures.getTileTexture('armor');
  const tileSz = textures.getTileWorldSize();

  const drawLocalQuad = (
    lx0: number, ly0: number, lx1: number, ly1: number,
    lx2: number, ly2: number, lx3: number, ly3: number,
    col: string, alpha = 1
  ) => {
    const [x0, y0] = toW(lx0, ly0);
    const [x1, y1] = toW(lx1, ly1);
    const [x2, y2] = toW(lx2, ly2);
    const [x3, y3] = toW(lx3, ly3);
    const c = parseColor(col, alpha);
    batch.fillQuadRGBA(x0, y0, x1, y1, x2, y2, x3, y3, c[0], c[1], c[2], c[3]);
  };

  const drawLocalRect = (x: number, y: number, w: number, h: number, col: string, alpha = 1) => {
    drawLocalQuad(x, y, x + w, y, x + w, y + h, x, y + h, col, alpha);
  };

  const drawArmorTexOnLocal = (
    lx0: number, ly0: number, lx1: number, ly1: number,
    lx2: number, ly2: number, lx3: number, ly3: number,
    alpha: number
  ) => {
    if (!armorTex) return;
    const inv = 1 / Math.max(1, tileSz);
    const [x0, y0] = toW(lx0, ly0);
    const [x1, y1] = toW(lx1, ly1);
    const [x2, y2] = toW(lx2, ly2);
    const [x3, y3] = toW(lx3, ly3);
    batch.drawTexturedQuad(
      armorTex, x0, y0, x1, y1, x2, y2, x3, y3,
      lx0 * inv, ly0 * inv, lx1 * inv, ly1 * inv, lx2 * inv, ly2 * inv, lx3 * inv, ly3 * inv,
      alpha
    );
  };

  const drawLocalLine = (lx0: number, ly0: number, lx1: number, ly1: number, w: number, col: string, alpha = 1) => {
    const [x0, y0] = toW(lx0, ly0);
    const [x1, y1] = toW(lx1, ly1);
    batch.strokeLine(x0, y0, x1, y1, w, col, alpha);
  };

  if (v.kind === 'tank') {
    // Contact shadow
    batch.fillEllipse(v.x, v.y + 1.5, 118, 9.5, v.angle, 'rgba(0,0,0,0.44)', 1, 12);

    // Track belt & rotating road wheels
    const cosA = Math.cos(v.angle);
    if (v.wheelOffsets.length >= 2) {
      const firstX = v.x + v.wheelOffsets[0] * cosA - 10;
      const lastX = v.x + v.wheelOffsets[v.wheelOffsets.length - 1] * cosA + 10;
      const wy = v.wheelYs[0] - 9;
      batch.fillQuadRGBA(firstX, wy - 10, lastX, wy - 10, lastX, wy + 10, firstX, wy + 10, 0.078, 0.086, 0.082, 1);
    }
    const wheelSpin = v.x * 0.085;
    for (let i = 0; i < v.wheelOffsets.length; i++) {
      const wx = v.x + v.wheelOffsets[i] * cosA;
      const wy = v.wheelYs[i] - 10;
      batch.fillCircle(wx, wy, 10.5, '#202421', 1, 10);
      batch.strokeArc(wx, wy, 4.5, 0, Math.PI * 2, 2, '#535c4e', 1, 8);
      batch.strokeLine(
        wx - Math.cos(wheelSpin + i) * 7, wy - Math.sin(wheelSpin + i) * 7,
        wx + Math.cos(wheelSpin + i) * 7, wy + Math.sin(wheelSpin + i) * 7,
        1.4, '#6c7466'
      );
    }

    // Cast turret & recoiling 120mm cannon
    const [tx, ty] = toW(8, -64);
    const ta = v.turretAngle;
    const tCos = Math.cos(ta);
    const tSin = Math.sin(ta);
    const rec = v.cannonRecoil * 14;
    const bPt = (bx: number, by: number): [number, number] => [tx + bx * tCos - by * tSin, ty + bx * tSin + by * tCos];
    const [b0x, b0y] = bPt(20 - rec, 0);
    const [b1x, b1y] = bPt(84 - rec, 0);
    batch.strokeLine(b0x, b0y, b1x, b1y, 7.5, '#2a3029');
    const [e0x, e0y] = bPt(42 - rec, 0);
    const [e1x, e1y] = bPt(56 - rec, 0);
    batch.strokeLine(e0x, e0y, e1x, e1y, 10.5, '#384036');
    const [m0x, m0y] = bPt(80 - rec, 0);
    const [m1x, m1y] = bPt(89 - rec, 0);
    batch.strokeLine(m0x, m0y, m1x, m1y, 11.5, '#384036');

    // Turret body
    const turretCol = v.destroyed ? '#221f1d' : vf === 'allies' ? '#414d36' : '#4a4141';
    drawLocalQuad(-34, -82, 32, -82, 46, -66, -34, -56, turretCol);
    drawArmorTexOnLocal(-34, -82, 32, -82, 46, -66, -34, -56, v.destroyed ? 0.25 : 0.4);
    drawLocalLine(-25, -81, 31, -81, 1.3, 'rgba(210,224,212,0.28)');
    drawLocalRect(18, -78, 9, 4, '#1b2224');

    // Cupola collar & hinged rotating armored hatch lid + interior shaft glow
    const hx = 8 + TANK_HATCH_LOCAL.hatchHingeTurretX;
    const hy = -64 + TANK_HATCH_LOCAL.hatchHingeTurretY;
    const hw = TANK_HATCH_LOCAL.hatchWidth;
    drawLocalRect(hx - 2, hy, hw + 4, 6, v.destroyed ? '#1b1918' : vf === 'allies' ? '#36402d' : '#3d3434');
    if (v.hatchOpen > 0.06 && !v.destroyed) {
      drawLocalRect(hx + 2, hy + 1, hw - 4, 5, '#120d0c');
      const [gx, gy] = toW(hx + hw * 0.5, hy);
      const glowUV = textures.atlasUVs.get('glow_amber');
      if (textures.atlasTex && glowUV) {
        batch.setBlend('additive');
        batch.drawSprite(textures.atlasTex, glowUV, gx - 28, gy - 36, 56, 42, 0.42 * v.hatchOpen, 1, 0.46, 0.22);
        batch.setBlend('alpha');
      }
    }
    const hatchAng = -v.hatchOpen * 2.08;
    const lidX1 = hx + Math.cos(hatchAng) * hw;
    const lidY1 = hy + Math.sin(hatchAng) * hw;
    drawLocalLine(hx, hy - 2, lidX1, lidY1 - 2, 4.5, v.destroyed ? '#1e1c1b' : vf === 'allies' ? '#4f5d42' : '#534747');

    // Sloped heavy tank hull (split into 2 clean quads for exact sloped nose silhouette!)
    const hullCol = v.destroyed ? '#221f1d' : vf === 'allies' ? '#49573b' : '#4d4141';
    drawLocalQuad(-112, -52, 86, -52, 86, -6, -120, -6, hullCol);
    drawLocalQuad(86, -52, 132, -28, 122, -6, 86, -6, hullCol);
    drawArmorTexOnLocal(-112, -52, 86, -52, 86, -6, -120, -6, v.destroyed ? 0.28 : 0.44);
    drawArmorTexOnLocal(86, -52, 132, -28, 122, -6, 86, -6, v.destroyed ? 0.28 : 0.44);
    // Rain-lit upper edge & muddy lower edge
    drawLocalLine(-112, -52, 86, -52, 2.0, 'rgba(210,224,212,0.22)');
    drawLocalLine(86, -52, 132, -28, 1.8, 'rgba(210,224,212,0.18)');
    drawLocalRect(-114, -18, 226, 13, vf === 'allies' ? '#36412d' : '#3a3131');
    for (let sx = -76; sx <= 90; sx += 38) {
      drawLocalLine(sx, -18, sx, -5, 1.2, 'rgba(18,20,18,0.68)');
    }
    for (let rx = -104; rx <= 104; rx += 26) {
      drawLocalRect(rx, -16, 1.5, 1.5, 'rgba(195,205,190,0.28)');
      drawLocalRect(rx, -47, 1.5, 1.5, 'rgba(195,205,190,0.28)');
    }

    // Authentic faction stencil emblem decal & headlight beam
    if (showInterior && !v.destroyed) {
      drawLocalRect(-52, -46, 102, 26, 'rgba(26,16,14,0.92)');
    } else {
      const [ex, ey] = toW(22, -33);
      drawFactionEmblemGL(batch, vf, ex, ey, 9.2, v.angle);
    }
    if (!v.destroyed) {
      const [l0x, l0y] = toW(128, -32);
      const [l1x, l1y] = toW(320, -62);
      const [l2x, l2y] = toW(320, 18);
      batch.fillTriRGBA(l0x, l0y, l1x, l1y, l2x, l2y, 1, 0.92, 0.72, 0.14);
    }

    // HP / fuel bar
    if (v.hp < v.maxHp && !v.destroyed) {
      const r = clamp(v.hp / v.maxHp, 0, 1);
      batch.fillRect(v.x - 42, v.y - 94, 84, 4, 'rgba(0,0,0,0.6)');
      batch.fillRect(v.x - 42, v.y - 94, 84 * r, 4, v.immobilized ? '#e88b2e' : '#7ba65b');
    }
    return;
  }

  // --- IFV ---
  batch.fillEllipse(v.x, v.y + 1.5, 102, 8, v.angle, 'rgba(0,0,0,0.42)', 1, 12);
  const ifvSpin = v.x * 0.095;
  for (let i = 0; i < v.wheelOffsets.length; i++) {
    const wx = v.x + v.wheelOffsets[i];
    const wy = v.wheelYs[i] - 10;
    batch.fillCircle(wx, wy, 11.5, '#1c1e1d', 1, 10);
    batch.strokeArc(wx, wy, 5.5, 0, Math.PI * 2, 2, '#4e544c', 1, 8);
    batch.strokeLine(
      wx - Math.cos(ifvSpin + i) * 8, wy - Math.sin(ifvSpin + i) * 8,
      wx + Math.cos(ifvSpin + i) * 8, wy + Math.sin(ifvSpin + i) * 8,
      1.4, '#687062'
    );
  }

  // Turret & 30mm autocannon
  const [tx, ty] = toW(14, -56);
  const tCos = Math.cos(v.turretAngle);
  const tSin = Math.sin(v.turretAngle);
  const bPt = (bx: number, by: number): [number, number] => [tx + bx * tCos - by * tSin, ty + bx * tSin + by * tCos];
  const [b0x, b0y] = bPt(18, -2);
  const [b1x, b1y] = bPt(50, -2);
  batch.strokeLine(b0x, b0y, b1x, b1y, 5, '#252926');
  const turCol = v.destroyed ? '#221f1d' : vf === 'allies' ? '#3d4735' : '#433e3d';
  drawLocalRect(-8, -68, 42, 18, turCol);
  drawArmorTexOnLocal(-8, -68, 34, -68, 34, -50, -8, -50, 0.36);
  drawLocalLine(-8, -68, 34, -68, 1.3, 'rgba(205,222,208,0.24)');

  // Sloped armored IFV hull
  const hullCol = v.destroyed ? '#221f1d' : vf === 'allies' ? '#49553e' : '#4c4645';
  drawLocalQuad(-96, -46, 74, -46, 74, -4, -100, -4, hullCol);
  drawLocalQuad(74, -46, 108, -22, 102, -4, 74, -4, hullCol);
  drawArmorTexOnLocal(-96, -46, 74, -46, 74, -4, -100, -4, v.destroyed ? 0.3 : 0.45);
  drawArmorTexOnLocal(74, -46, 108, -22, 102, -4, 74, -4, v.destroyed ? 0.3 : 0.45);
  drawLocalLine(-96, -46, 74, -46, 2.0, 'rgba(210,226,212,0.24)');
  drawLocalLine(74, -46, 108, -22, 1.8, 'rgba(210,226,212,0.2)');
  drawLocalLine(-66, -45, -66, -12, 1.1, 'rgba(18,22,18,0.62)');
  drawLocalLine(42, -45, 42, -12, 1.1, 'rgba(18,22,18,0.62)');
  drawLocalLine(-98, -14, 102, -14, 1.1, 'rgba(18,22,18,0.62)');
  // Vision slits & rivets
  drawLocalRect(52, -42, 11, 4, '#1f2627');
  drawLocalRect(22, -40, 8, 3.5, '#1f2627');
  for (let bx = -84; bx <= 70; bx += 22) {
    drawLocalRect(bx, -43, 1.5, 1.5, 'rgba(195,206,192,0.28)');
    drawLocalRect(bx, -12, 1.5, 1.5, 'rgba(195,206,192,0.28)');
  }
  // Authentic faction stencil emblem decal on IFV flank
  if (!showInterior || v.destroyed) {
    const [ex, ey] = toW(-6, -30);
    drawFactionEmblemGL(batch, vf, ex, ey, 8.6, v.angle);
  }

  // Open rear ramp & interior glow
  if (v.rampOpen > 0.04 && !v.destroyed) {
    drawLocalRect(-100, -44, 24, 39, '#120d0c');
    const [gx, gy] = toW(-94, -26);
    const glowUV = textures.atlasUVs.get('glow_amber');
    if (textures.atlasTex && glowUV) {
      batch.setBlend('additive');
      batch.drawSprite(textures.atlasTex, glowUV, gx - 38, gy - 38, 76, 76, 0.35 * v.rampOpen, 1, 0.4, 0.25);
      batch.setBlend('alpha');
    }
  }
  const rampAngle = -v.rampOpen * IFV_DOOR_LOCAL.maxAngle;
  const rLen = IFV_DOOR_LOCAL.rampLength;
  const rx1 = IFV_DOOR_LOCAL.hingeX - Math.sin(-rampAngle) * rLen;
  const ry1 = IFV_DOOR_LOCAL.hingeY - Math.cos(-rampAngle) * rLen;
  drawLocalLine(IFV_DOOR_LOCAL.hingeX, IFV_DOOR_LOCAL.hingeY, rx1, ry1, 6, v.destroyed ? '#1e1c1a' : vf === 'allies' ? '#3a4332' : '#403939');
  if (v.rampOpen > 0.05) {
    drawLocalLine(-94, -36, (IFV_DOOR_LOCAL.hingeX + rx1) * 0.5, (IFV_DOOR_LOCAL.hingeY + ry1) * 0.5, 2.2, '#8b9296');
  }

  // Interior cutaway
  if (showInterior && !v.destroyed) {
    drawLocalRect(-86, -42, 148, 34, 'rgba(26,16,14,0.92)');
  }

  // Forward headlight cone
  if (!v.destroyed) {
    const [l0x, l0y] = toW(106, -24);
    const [l1x, l1y] = toW(270, -50);
    const [l2x, l2y] = toW(270, 14);
    batch.fillTriRGBA(l0x, l0y, l1x, l1y, l2x, l2y, 1, 0.94, 0.78, 0.12);
  }

  // Subtle HP / fuel bar
  if (v.hp < v.maxHp && !v.destroyed) {
    const r = clamp(v.hp / v.maxHp, 0, 1);
    batch.fillRect(v.x - 36, v.y - 84, 72, 4, 'rgba(0,0,0,0.6)');
    batch.fillRect(v.x - 36, v.y - 84, 72 * r, 4, v.immobilized ? '#e88b2e' : '#7ba65b');
  }
  if (!v.destroyed && v.faction === 'allies' && v.x < MAP_ZONES.baseEnd) {
    const fr = clamp(v.fuel / v.maxFuel, 0, 1);
    batch.fillRect(v.x - 32, v.y - 98, 64, 4, 'rgba(0,0,0,0.6)');
    batch.fillRect(v.x - 32, v.y - 98, 64 * fr, 4, fr < 0.8 ? '#d68b3e' : '#7ba65b');
  }
}

export function drawFrontlineNodeGL(
  batch: GLBatcher2D,
  textures: GLTextureManager,
  sim: WorldSimulation,
  n: FrontlineNode
): void {
  const vf = resolveVisualFaction(n.faction, sim.playerNation);
  const dir = n.faction === 'allies' ? 1 : -1;
  const masonryTex = textures.getTileTexture('masonry');
  const tileSz = textures.getTileWorldSize();

  if (n.kind === 'enemy_hq') {
    const ratio = clamp(n.hp / Math.max(1, n.maxHp), 0, 1);
    batch.fillRect(n.x - 110, n.y - 112, 220, 112, '#322d2c');
    if (masonryTex) batch.drawTiledRect(masonryTex, n.x - 110, n.y - 112, 220, 112, tileSz, 0.42);
    batch.fillRect(n.x - 36, n.y - 148, 72, 36, '#2a2524');
    batch.fillRect(n.x - 102, n.y - 42, 38, 12, '#141211');
    batch.fillRect(n.x + 64, n.y - 42, 38, 12, '#141211');
    batch.strokeLine(n.x + 42, n.y - 112, n.x + 42, n.y - 186, 2.6, '#1e1c1b');
    const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(sim.time * 4.5));
    batch.fillCircle(n.x + 42, n.y - 188, 4, '#ff4838', pulse, 8);
    // Waving HQ national flag
    batch.strokeLine(n.x - 16, n.y - 148, n.x - 16, n.y - 210, 3, '#1e1c1a');
    drawWavingFlagGL(batch, vf, n.x - 15, n.y - 210, 48, 30, sim.time);
    // Armor integrity bar
    if (Math.abs(sim.cameraX - n.x) < 1050 || ratio < 0.99) {
      batch.fillRect(n.x - 68, n.y - 134, 136, 6, 'rgba(10,12,14,0.72)');
      batch.fillRect(n.x - 67, n.y - 133, 134 * ratio, 4, ratio < 0.35 ? '#e04f3e' : '#c95c48');
    }
    return;
  }

  if (n.kind === 'aid_station') {
    batch.fillQuadRGBA(n.x - 32, n.y - 42, n.x + 32, n.y - 42, n.x + 42, n.y, n.x - 42, n.y, 0.23, 0.26, 0.21, 1);
    batch.fillTriRGBA(n.x - 32, n.y - 42, n.x, n.y - 54, n.x + 32, n.y - 42, 0.2, 0.23, 0.18, 1);
    batch.fillRect(n.x - 3, n.y - 36, 6, 18, '#b92b2b');
    batch.fillRect(n.x - 9, n.y - 30, 18, 6, '#b92b2b');
  } else if (n.kind === 'gear_rack') {
    const playerObj = sim.getPlayer();
    if (sim.mode === 'campaign' && playerObj && !playerObj.gearChecked) {
      const gp = 0.25 + 0.2 * Math.sin(sim.time * 4.2);
      const glowUV = textures.atlasUVs.get('glow_amber');
      if (textures.atlasTex && glowUV) {
        batch.setBlend('additive');
        batch.drawSprite(textures.atlasTex, glowUV, n.x - 72, n.y - 96, 144, 144, gp * 1.1);
        batch.setBlend('alpha');
      }
    }
    batch.fillRect(n.x - 42, n.y - 14, 84, 14, '#3b3228');
    for (const rx of [-28, -14, 0, 14, 28]) {
      batch.strokeLine(n.x + rx, n.y - 14, n.x + rx + 2, n.y - 44, 2.6, '#252624');
    }
    batch.fillRect(n.x - 36, n.y - 22, 16, 8, '#535e40');
  } else if (n.kind === 'fuel_depot') {
    batch.fillRect(n.x - 24, n.y - 24, 14, 24, '#7e2f26');
    batch.fillRect(n.x - 6, n.y - 24, 14, 24, '#485239');
    batch.fillRect(n.x + 12, n.y - 20, 12, 20, '#7e2f26');
  } else if (n.kind === 'ammo_dump') {
    batch.fillRect(n.x - 24, n.y - 20, 22, 20, '#3e4232');
    batch.fillRect(n.x + 2, n.y - 16, 22, 16, '#3e4232');
    batch.fillRect(n.x - 12, n.y - 34, 22, 14, '#3e4232');
    batch.strokeRect(n.x - 10, n.y - 32, 18, 10, 1.5, '#d3b25a');
  } else if (n.kind === 'mortar_pit') {
    if (n.hp <= 0) {
      batch.fillRect(n.x - 36, n.y - 12, 72, 12, '#2d2825');
      batch.strokeLine(n.x - 8, n.y - 10, n.x + 22, n.y - 6, 3, '#1b1a18');
    } else {
      for (let col = -3; col <= 3; col++) {
        batch.fillRect(n.x + col * 11 - 5, n.y - 10, 12, 9, '#473e38');
        batch.fillRect(n.x + col * 11 - 5, n.y - 19, 12, 9, '#514740');
      }
      batch.fillRect(n.x - 10, n.y - 8, 20, 6, '#202224');
      batch.strokeLine(n.x, n.y - 10, n.x - 28, n.y - 34, 8, '#2b2d30');
      if (n.cooldown > 0.05) batch.fillCircle(n.x - 31, n.y - 37, 10, '#ffd076', 0.85, 8);
    }
  } else if (n.kind === 'mg_nest') {
    if (n.hp <= 0) {
      batch.fillRect(n.x - 32, n.y - 11, 64, 11, '#38322c');
      return;
    }
    batch.fillRect(n.x - 36, n.y - 30, 72, 30, n.faction === 'allies' ? '#363b34' : '#3a3232');
    for (let row = 0; row < 3; row++) {
      for (let col = -2; col <= 2; col++) {
        batch.fillRect(n.x + col * 13 - 6, n.y - 8 - row * 8, 13, 8, row === 2 ? '#645a48' : '#5a5040');
        batch.strokeRect(n.x + col * 13 - 6, n.y - 8 - row * 8, 13, 8, 0.9, '#241f18');
      }
    }
    batch.fillRect(n.x - 20, n.y - 24, 40, 9, '#151718');
    batch.strokeLine(n.x, n.y - 16, n.x - dir * 9, n.y - 2, 2.2, '#1e2021');
    batch.strokeLine(n.x, n.y - 16, n.x + dir * 11, n.y - 2, 2.2, '#1e2021');
    const op = n.operatorId !== null ? sim.soldierById.get(n.operatorId) : undefined;
    const ang = op && op.alive ? op.aimAngle : dir === 1 ? -0.04 : Math.PI + 0.04;
    batch.strokeLine(n.x, n.y - 26, n.x + Math.cos(ang) * 30, n.y - 26 + Math.sin(ang) * 30, 4.5, '#1c1f20');
    if (n.cooldown > 0.04) batch.fillCircle(n.x + Math.cos(ang) * 33, n.y - 26 + Math.sin(ang) * 33, 6.5, '#ffe082', 0.9, 8);
    // Waving faction pennant
    const fx = n.x - dir * 32;
    batch.strokeLine(fx, n.y - 16, fx, n.y - 54, 2, '#2d261f');
    drawWavingFlagGL(batch, vf, fx, n.y - 54, 24, 15, sim.time);
  }
}
