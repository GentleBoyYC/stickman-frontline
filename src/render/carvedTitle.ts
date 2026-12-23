export type CarvedTitleLayout = 'single' | 'stacked';

export interface CarvedTitleOptions {
  layout: CarvedTitleLayout;
  /** Subtle warm fire bounce tint along bottom edge (poster over burning wreck). */
  fireBounce?: boolean;
  /** Deterministic seed for stone grain, cracks, and battle chips. */
  seed?: number;
  /** Optional width hint for crisp offscreen rendering. */
  width?: number;
  height?: number;
}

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

interface GlyphBox {
  ch: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  top: number;
  bot: number;
}

/**
 * Draws a crisp miniature stickman soldier silhouette directly into a mask context
 * (used with destination-out to carve battle scenes cleanly into the stone letters).
 * Local origin (0, 0) sits at the soldier's feet; height is roughly ~18-20 units × s.
 */
function carveSoldier(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  facing: 1 | -1,
  pose: 'march' | 'charge' | 'kneel' | 'crawl' | 'lmg' | 'carry' | 'bayonet' | 'rocket'
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';

  const seg = (x1: number, y1: number, x2: number, y2: number, w: number) => {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  if (pose === 'march') {
    seg(0, -10, -4, 0, 2.2);
    seg(0, -10, 4, 0, 2.2);
    seg(0, -10, 0, -19, 2.6);
    seg(0, -17, -4, -12, 1.8);
    seg(0, -17, 3, -12, 1.8);
    // Rifle sloped across shoulder
    seg(-5, -13, 5, -24, 1.5);
    ctx.beginPath();
    ctx.arc(0.4, -22, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose === 'charge' || pose === 'bayonet') {
    seg(-1, -10, -7, 0, 2.2);
    seg(-1, -10, 6, -1, 2.2);
    seg(-1, -10, 4, -18, 2.6);
    seg(3, -16, 10, -13, 1.8);
    seg(2, -16, -4, -12, 1.7);
    // Weapon thrust forward (longer bayonet line for melee charge)
    seg(3, -14, pose === 'bayonet' ? 18 : 13, -14.5, 1.6);
    ctx.beginPath();
    ctx.arc(5.5, -21, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose === 'kneel') {
    seg(-1, -7, -6, 0, 2.2);
    seg(-1, -7, 5, -4, 2.2);
    seg(5, -4, 5, 0, 2.0);
    seg(-1, -7, 2, -15, 2.6);
    seg(2, -13, 9, -12.5, 1.8);
    seg(3, -13.2, 14, -13.5, 1.6);
    ctx.beginPath();
    ctx.arc(2.8, -18, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose === 'lmg') {
    seg(-2, -6, -8, 0, 2.2);
    seg(-2, -6, 4, 0, 2.1);
    seg(-2, -6, 2, -13, 2.5);
    // Heavy bipod MG + muzzle tracer slot
    seg(1, -11, 13, -11.5, 1.9);
    seg(10, -11.5, 11.5, -5, 1.1);
    seg(14, -11.5, 23, -11.5, 0.9);
    ctx.beginPath();
    ctx.arc(3.2, -16, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose === 'rocket') {
    seg(-1, -7, -6, 0, 2.2);
    seg(-1, -7, 5, -3, 2.1);
    seg(5, -3, 5, 0, 2.0);
    seg(-1, -7, 2, -15, 2.5);
    // Shoulder-mounted bazooka tube
    seg(-7, -15.5, 11, -17.5, 2.5);
    // Subtle backblast notch
    seg(-9, -15.2, -16, -13, 1.3);
    seg(-9, -15.8, -15, -18.5, 1.3);
    ctx.beginPath();
    ctx.arc(2.6, -18.2, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (pose === 'carry') {
    // One crouched soldier hauling a fallen comrade
    seg(-2, -9, -7, 0, 2.2);
    seg(-2, -9, 3, 0, 2.2);
    seg(-2, -9, 4, -17, 2.6);
    seg(3, -15, 9, -11, 1.8);
    // Comrade draped slightly lower
    seg(8, -11, -4, -15, 2.4);
    seg(-4, -15, -11, -10, 2.0);
    ctx.beginPath();
    ctx.arc(5.5, -19.5, 2.4, 0, Math.PI * 2);
    ctx.arc(10.5, -11, 2.1, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // crawl
    seg(-7, -2.5, 4, -4, 2.5);
    seg(-7, -2.5, -14, -1.5, 2.0);
    seg(3, -4, 13, -5, 1.6);
    ctx.beginPath();
    ctx.arc(6.5, -6.2, 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function carveTank(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, facing: 1 | -1): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * s, s);
  ctx.fillStyle = '#000';
  // Hull silhouette matching game IFV / tank proportions
  ctx.beginPath();
  ctx.moveTo(-18, -2);
  ctx.lineTo(-16, -9);
  ctx.lineTo(13, -9);
  ctx.lineTo(19, -4);
  ctx.lineTo(17, 0);
  ctx.lineTo(-17, 0);
  ctx.closePath();
  ctx.fill();
  // Turret + long barrel breaching out into negative space
  ctx.fillRect(-6, -14, 13, 6);
  ctx.fillRect(6, -12.5, 18, 2.4);
  // Subtle muzzle blast spark cut
  ctx.beginPath();
  ctx.moveTo(24, -11.3);
  ctx.lineTo(31, -14.2);
  ctx.lineTo(29, -11.3);
  ctx.lineTo(32, -8.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function carveCraterChip(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, rng: () => number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#000';
  ctx.beginPath();
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = -rx + t * rx * 2;
    const edge = Math.sin(t * Math.PI);
    const jag = 0.65 + rng() * 0.55;
    const py = -edge * ry * jag;
    if (i === 0) ctx.moveTo(px, 2);
    ctx.lineTo(px, py);
  }
  ctx.lineTo(rx, 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function carveFlag(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lean: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean);
  ctx.scale(s, s);
  ctx.fillStyle = '#000';
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -24);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -24);
  ctx.quadraticCurveTo(8, -22, 16, -24);
  ctx.lineTo(13, -18.5);
  ctx.lineTo(16, -13);
  ctx.quadraticCurveTo(8, -15, 0, -13);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function carveCross(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, lean: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(lean);
  ctx.scale(s, s);
  ctx.fillStyle = '#000';
  ctx.fillRect(-1.4, -18, 2.8, 18);
  ctx.fillRect(-6, -13.5, 12, 2.6);
  // Helmet silhouette hanging crookedly atop the memorial cross
  ctx.beginPath();
  ctx.arc(0, -18.5, 3.6, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function carveWire(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-7, 0);
  ctx.lineTo(7, -12);
  ctx.moveTo(7, 0);
  ctx.lineTo(-7, -12);
  ctx.stroke();
  ctx.lineWidth = 0.9;
  for (const ox of [-5, 0, 5]) {
    ctx.beginPath();
    ctx.arc(ox, -5, 4.5, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function carveCrack(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, angle: number, rng: () => number): void {
  ctx.save();
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1.15 + rng() * 0.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  let cx = x;
  let cy = y;
  ctx.moveTo(cx, cy);
  const segs = 3 + Math.floor(rng() * 3);
  for (let i = 0; i < segs; i++) {
    const a = angle + (rng() - 0.5) * 0.72;
    const l = len / segs;
    cx += Math.cos(a) * l;
    cy += Math.sin(a) * l;
    ctx.lineTo(cx, cy);
  }
  ctx.stroke();
  ctx.restore();
}

function layoutGlyphBoxes(ctx: CanvasRenderingContext2D, text: string, centerX: number, baselineY: number, letterSpacingPx: number, fontSize: number): GlyphBox[] {
  const chars = Array.from(text);
  const widths = chars.map((ch) => (ch === ' ' ? fontSize * 0.28 : ctx.measureText(ch).width));
  const totalW = widths.reduce((a, b) => a + b, 0) + letterSpacingPx * Math.max(0, chars.length - 1);
  let curX = centerX - totalW * 0.5;
  const boxes: GlyphBox[] = [];
  for (let i = 0; i < chars.length; i++) {
    const w = widths[i];
    if (chars[i] !== ' ') {
      boxes.push({
        ch: chars[i],
        x: curX,
        y: baselineY,
        w,
        h: fontSize * 0.76,
        cx: curX + w * 0.5,
        top: baselineY - fontSize * 0.38,
        bot: baselineY + fontSize * 0.38,
      });
    }
    curX += w + letterSpacingPx;
  }
  return boxes;
}

function drawLineTextManual(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  midY: number,
  letterSpacingPx: number,
  fontSize: number
): GlyphBox[] {
  const boxes = layoutGlyphBoxes(ctx, text, centerX, midY, letterSpacingPx, fontSize);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const b of boxes) {
    ctx.fillText(b.ch, b.cx, midY);
  }
  return boxes;
}

/**
 * Renders the carved Greystone Monument battle typography "STICKMAN WORLD WAR"
 * onto a transparent-background offscreen canvas, ready to composite anywhere
 * (1920×1080 cover, 1080×1920 poster, AND the live game main menu!).
 */
export function buildCarvedTitleCanvas(opts: CarvedTitleOptions): HTMLCanvasElement {
  const isStacked = opts.layout === 'stacked';
  const W = opts.width ?? (isStacked ? 1040 : 1840);
  const H = opts.height ?? (isStacked ? 360 : 210);
  const rng = mulberry32(opts.seed ?? 191811);

  const fontSize = isStacked ? Math.round(H * 0.42) : Math.round(H * 0.59);
  const spacing = isStacked ? fontSize * 0.065 : fontSize * 0.08;
  const fontSpec = `900 ${fontSize}px "Impact", "Arial Black", "Segoe UI Black", sans-serif`;

  // 1. Build clean solid text silhouette mask + measure every letter box
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = W;
  maskCanvas.height = H;
  const mctx = maskCanvas.getContext('2d')!;
  mctx.font = fontSpec;
  mctx.fillStyle = '#ffffff';

  const line1Boxes = isStacked
    ? drawLineTextManual(mctx, 'STICKMAN', W * 0.5, H * 0.29, spacing, fontSize)
    : drawLineTextManual(mctx, 'STICKMAN WORLD WAR', W * 0.5, H * 0.54, spacing, fontSize);
  const line2Boxes = isStacked
    ? drawLineTextManual(mctx, 'WORLD WAR', W * 0.5, H * 0.75, spacing * 0.85, fontSize)
    : [];

  // Record outer flying stone chip positions near shell blast breaches & flags
  const flyingChips: Array<{ x: number; y: number; r: number }> = [];

  // 2. Carve the CONTINUOUS NARRATIVE BATTLEFIELD into the letter strokes!
  mctx.globalCompositeOperation = 'destination-out';

  const carveBattleRow = (boxes: GlyphBox[], rowKind: 'full' | 'top' | 'bottom') => {
    const s = fontSize / 120;
    const nonSpace = boxes;
    const byIdx = (i: number) => nonSpace[Math.min(nonSpace.length - 1, Math.max(0, i))];

    // Subtle battle-worn bottom & edge stone chips across letters (preserves crisp readability!)
    for (const b of nonSpace) {
      if (rng() < 0.72) {
        carveCraterChip(mctx, b.x + b.w * (0.2 + rng() * 0.6), b.bot + 2, (5 + rng() * 8) * s, (5 + rng() * 7) * s, rng);
      }
      if (rng() < 0.45) {
        carveCrack(
          mctx,
          b.x + b.w * (0.2 + rng() * 0.6),
          rng() > 0.5 ? b.top + 3 : b.bot - 3,
          (14 + rng() * 18) * s,
          rng() > 0.5 ? Math.PI * 0.5 + (rng() - 0.5) * 0.9 : -Math.PI * 0.5 + (rng() - 0.5) * 0.9,
          rng
        );
      }
      // Small stray bullet pockmarks
      const dots = 1 + Math.floor(rng() * 2);
      for (let d = 0; d < dots; d++) {
        mctx.beginPath();
        mctx.arc(b.x + b.w * (0.18 + rng() * 0.64), b.top + b.h * (0.18 + rng() * 0.64), (1.3 + rng() * 1.9) * s, 0, Math.PI * 2);
        mctx.fill();
      }
    }

    if (rowKind === 'full' || rowKind === 'top') {
      // STICKMAN: [0]=S [1]=T [2]=I [3]=C [4]=K [5]=M [6]=A [7]=N
      const bS = byIdx(0);
      const bT = byIdx(1);
      const bC = byIdx(3);
      const bK = byIdx(4);
      const bM = byIdx(5);
      const bA = byIdx(6);
      const bN = byIdx(7);

      // S: Marching infantry stepping out of lower curve solid stone
      carveSoldier(mctx, bS.cx - 2 * s, bS.bot - 2 * s, 1.0 * s, 1, 'march');
      // T: Lookout soldier crouched solidly ON top crossbar inner ledge
      carveSoldier(mctx, bT.cx, bT.top + 24 * s, 0.92 * s, 1, 'kneel');
      // C: Crater lip bite + charging soldier anchored firmly at bottom curve
      carveCraterChip(mctx, bC.x + 12 * s, bC.bot - 1 * s, 10 * s, 9 * s, rng);
      carveSoldier(mctx, bC.cx + 2 * s, bC.bot - 2 * s, 0.95 * s, 1, 'charge');
      // K: Heavy MG gunner seated solidly in lower solid stem
      carveSoldier(mctx, bK.x + 15 * s, bK.bot - 2 * s, 0.95 * s, 1, 'lmg');
      // M: Dramatic trench dip carved across M with soldier hauling comrade!
      carveCraterChip(mctx, bM.cx, bM.bot + 2, 16 * s, 12 * s, rng);
      carveSoldier(mctx, bM.cx - 6 * s, bM.bot - 10 * s, 0.94 * s, 1, 'carry');
      // A: Rifleman kneeling solidly along lower left leg stroke
      carveSoldier(mctx, bA.x + bA.w * 0.24, bA.bot - 2 * s, 0.9 * s, 1, 'kneel');
      // N: Planting a banner clearly inside upper right solid stone stroke!
      carveFlag(mctx, bN.x + bN.w * 0.62, bN.top + 30 * s, 0.96 * s, 0.08);
      carveSoldier(mctx, bN.cx - 8 * s, bN.bot - 2 * s, 0.92 * s, 1, 'charge');
    }

    if (rowKind === 'full' || rowKind === 'bottom') {
      const off = rowKind === 'full' ? 8 : 0;
      // WORLD WAR: [0]=W [1]=O [2]=R [3]=L [4]=D [5]=W [6]=A [7]=R
      const bW1 = byIdx(off + 0);
      const bO = byIdx(off + 1);
      const bR1 = byIdx(off + 2);
      const bL = byIdx(off + 3);
      const bD = byIdx(off + 4);
      const bW2 = byIdx(off + 5);
      const bA2 = byIdx(off + 6);
      const bR2 = byIdx(off + 7);

      // W1: Artillery blast crater notch blown out of top shoulder + flying stone chips!
      carveCraterChip(mctx, bW1.cx, bW1.top + 2, 16 * s, 14 * s, rng);
      carveCrack(mctx, bW1.cx - 4 * s, bW1.top + 12 * s, 28 * s, Math.PI * 0.62, rng);
      carveCrack(mctx, bW1.cx + 5 * s, bW1.top + 10 * s, 24 * s, Math.PI * 0.36, rng);
      for (let i = 0; i < 6; i++) {
        flyingChips.push({
          x: bW1.cx + (rng() - 0.5) * 44 * s,
          y: bW1.top - (6 + rng() * 18) * s,
          r: (1.5 + rng() * 2.8) * s,
        });
      }
      carveSoldier(mctx, bW1.x + bW1.w * 0.25, bW1.bot - 3 * s, 0.9 * s, 1, 'crawl');

      // O: Iconic armored IFV/tank carved across the bottom arch firing right!
      carveTank(mctx, bO.cx + 2 * s, bO.bot - 3 * s, 1.05 * s, 1);

      // R1: Soldier scrambling upward along solid lower stroke
      carveSoldier(mctx, bR1.x + bR1.w * 0.28, bR1.bot - 2 * s, 0.92 * s, 1, 'charge');

      // L: Sandbag trench lip & AT rocket specialist standing solidly on L's bottom bar!
      carveCraterChip(mctx, bL.x + bL.w * 0.72, bL.bot + 2, 12 * s, 7 * s, rng);
      carveSoldier(mctx, bL.x + 17 * s, bL.bot - 2 * s, 0.95 * s, 1, 'rocket');

      // D: Crawling survivor / medic rushing along solid bottom base
      carveSoldier(mctx, bD.x + 18 * s, bD.bot - 2 * s, 0.92 * s, 1, 'crawl');
      carveCrack(mctx, bD.x + bD.w * 0.65, bD.top + 6 * s, 24 * s, Math.PI * 0.7, rng);

      // W2: Barbed wire X-stakes & close-quarters bayonet duelists anchored on base!
      carveWire(mctx, bW2.cx, bW2.bot - 1 * s, 1.0 * s);
      carveSoldier(mctx, bW2.x + bW2.w * 0.24, bW2.bot - 2 * s, 0.92 * s, 1, 'bayonet');
      carveSoldier(mctx, bW2.x + bW2.w * 0.78, bW2.bot - 2 * s, 0.9 * s, -1, 'bayonet');

      // A2: Quiet fallen memorial cross + hanging helmet carved into bottom slope
      carveCross(mctx, bA2.cx, bA2.bot - 1 * s, 1.05 * s, -0.09);

      // R2: Corner artillery chip + clear ragged flag carved INSIDE upper right stone face!
      carveCraterChip(mctx, bR2.x + bR2.w - 4 * s, bR2.top + 2, 11 * s, 9 * s, rng);
      carveFlag(mctx, bR2.x + bR2.w * 0.44, bR2.top + 32 * s, 1.05 * s, 0.08);
      for (let i = 0; i < 4; i++) {
        flyingChips.push({
          x: bR2.x + bR2.w - (rng() * 14) * s,
          y: bR2.top - (4 + rng() * 14) * s,
          r: (1.4 + rng() * 2.2) * s,
        });
      }
    }
  };

  if (isStacked) {
    carveBattleRow(line1Boxes, 'top');
    carveBattleRow(line2Boxes, 'bottom');
  } else {
    carveBattleRow(line1Boxes, 'full');
  }
  mctx.globalCompositeOperation = 'source-over';

  // 3. Paint the weathered Greystone Monument surface clipped strictly inside the carved mask!
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = W;
  stoneCanvas.height = H;
  const sctx = stoneCanvas.getContext('2d')!;
  sctx.drawImage(maskCanvas, 0, 0);

  sctx.globalCompositeOperation = 'source-in';
  const stoneGrad = sctx.createLinearGradient(0, 0, 0, H);
  stoneGrad.addColorStop(0, '#eae7df'); // rain-washed pale granite top
  stoneGrad.addColorStop(0.32, '#c6c3ba'); // weathered Greystone face
  stoneGrad.addColorStop(0.68, '#93918a'); // damp aged slate mid-tone
  stoneGrad.addColorStop(1, '#686762'); // soaked stone plinth base
  sctx.fillStyle = stoneGrad;
  sctx.fillRect(0, 0, W, H);

  // Switch to source-atop so subsequent speckles, rain stains & cracks paint INSIDE the letter alpha without wiping it!
  sctx.globalCompositeOperation = 'source-atop';

  // Granite mineral speckles & quartz flecks
  for (let i = 0; i < (isStacked ? 2800 : 2200); i++) {
    const px = rng() * W;
    const py = rng() * H;
    const r = 0.6 + rng() * 2.2;
    sctx.fillStyle =
      rng() > 0.52 ? `rgba(28, 30, 32, ${0.06 + rng() * 0.14})` : `rgba(248, 246, 238, ${0.06 + rng() * 0.16})`;
    sctx.fillRect(px, py, r, r);
  }

  // Vertical cold-rain dark weeping stains along the monument face
  for (let i = 0; i < 42; i++) {
    const sx = rng() * W;
    const sw = 3 + rng() * 14;
    const sy = rng() * H * 0.35;
    const sh = H * (0.28 + rng() * 0.65);
    const rg = sctx.createLinearGradient(0, sy, 0, sy + sh);
    rg.addColorStop(0, 'rgba(34, 38, 40, 0)');
    rg.addColorStop(0.25, `rgba(26, 30, 32, ${0.08 + rng() * 0.13})`);
    rg.addColorStop(1, 'rgba(26, 30, 32, 0)');
    sctx.fillStyle = rg;
    sctx.fillRect(sx, sy, sw, sh);
  }

  // Fine hairline carved stone weathering veins
  sctx.strokeStyle = 'rgba(26, 28, 30, 0.24)';
  sctx.lineWidth = 0.9;
  for (let i = 0; i < 22; i++) {
    let cx = rng() * W;
    let cy = rng() * H;
    sctx.beginPath();
    sctx.moveTo(cx, cy);
    for (let k = 0; k < 4; k++) {
      cx += (rng() - 0.5) * 36;
      cy += 6 + rng() * 22;
      sctx.lineTo(cx, cy);
    }
    sctx.stroke();
  }

  // Subtle warm orange bounce along bottom central stone face (links title to burning wreck below!)
  if (opts.fireBounce) {
    const fg = sctx.createRadialGradient(W * 0.5, H * 1.05, 16, W * 0.5, H * 1.05, W * 0.38);
    fg.addColorStop(0, 'rgba(255, 168, 78, 0.28)');
    fg.addColorStop(0.55, 'rgba(210, 92, 34, 0.10)');
    fg.addColorStop(1, 'rgba(0,0,0,0)');
    sctx.fillStyle = fg;
    sctx.fillRect(0, 0, W, H);
  }

  // 4. Inner Chiseled Bevel & Emboss (makes EVERY carved soldier & crater notch feel genuinely recessed into stone!)
  const makeInvertedEdge = (color: string): HTMLCanvasElement => {
    const ec = document.createElement('canvas');
    ec.width = W;
    ec.height = H;
    const ectx = ec.getContext('2d')!;
    ectx.fillStyle = color;
    ectx.fillRect(0, 0, W, H);
    ectx.globalCompositeOperation = 'destination-out';
    ectx.drawImage(maskCanvas, 0, 0);
    return ec;
  };
  const lightEdge = makeInvertedEdge('rgba(252, 250, 242, 0.72)');
  const darkEdge = makeInvertedEdge('rgba(16, 18, 20, 0.85)');

  sctx.globalCompositeOperation = 'source-atop';
  // Top-left rain skylight catches inner lip of carved cutouts
  sctx.drawImage(lightEdge, 1.5, 1.6);
  // Bottom-right dark recessed chisel groove wall
  sctx.drawImage(darkEdge, -1.8, -1.8);
  sctx.globalCompositeOperation = 'source-over';

  // 5. Final composite with deep drop shadow + chipped stone flying specks
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const octx = out.getContext('2d')!;

  octx.save();
  octx.shadowColor = 'rgba(0, 0, 0, 0.9)';
  octx.shadowBlur = isStacked ? 28 : 22;
  octx.shadowOffsetY = isStacked ? 10 : 7;
  octx.drawImage(stoneCanvas, 0, 0);
  octx.restore();

  // Sharp floating grey stone dust specks burst off artillery notches
  octx.fillStyle = '#c4c1b8';
  for (const chip of flyingChips) {
    octx.beginPath();
    octx.arc(chip.x, chip.y, chip.r, 0, Math.PI * 2);
    octx.fill();
  }

  return out;
}
