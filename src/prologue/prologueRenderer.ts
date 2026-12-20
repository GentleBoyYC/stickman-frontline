import { clamp, lerp } from '../core/math';
import {
  FACTION_META,
  drawQingyuanNationalFlag,
  drawRedIronNationalFlag,
  drawWavingFlag,
} from '../render/flags';

export const PROLOGUE_DURATION = 62;

export const PROLOGUE_ACTS = [
  { start: 0, end: 4.5, label: '序章 · 灰石档案' },
  { start: 4.5, end: 17.5, label: '第一幕 · 旧约破裂' },
  { start: 17.5, end: 21.0, label: '转场 · 灰石老桥' },
  { start: 21.0, end: 34.5, label: '第二幕 · 雾夜枪响' },
  { start: 34.5, end: 49.5, label: '第三幕 · 十二月动员' },
  { start: 49.5, end: 62.0, label: '第四幕 · 12月19日' },
] as const;

const PAPER_BG = '#e8d6b0';
const WOODCUT_PAPER = '#e8dfca';
const WOODCUT_INK = '#17130f';
const SEPIA = '#6b4a2e';
const OCHRE = '#d08a3c';
const ROSE_VIOLET = '#9c6a86';
const SPOT_ORANGE = '#d9693b';

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function easeInOut(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

function fadeWindow(t: number, start: number, end: number, fadeIn = 0.6, fadeOut = 0.6): number {
  if (t <= start || t >= end) return 0;
  const a = clamp((t - start) / Math.max(0.01, fadeIn), 0, 1);
  const b = clamp((end - t) / Math.max(0.01, fadeOut), 0, 1);
  return Math.min(a, b);
}

/**
 * Deterministic woodcut-and-scrapbook prologue renderer.
 * Visual language: O69 (The English Patient) amber scrapbook map + O3 (All Quiet on the Western Front)
 * Kollwitz-style expressionist woodcut silhouettes with spot-color flags & ordnance.
 * Pure function of time t in seconds — safe for both 60fps live playback and frame-by-frame video export.
 */
export class PrologueRenderer {
  private paperTile: HTMLCanvasElement | null = null;
  private woodcutGrainTile: HTMLCanvasElement | null = null;
  private paperPatternCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

  private ensureTextures(): void {
    if (typeof document === 'undefined') return;
    if (!this.paperTile) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const g = c.getContext('2d');
      if (g) {
        g.fillStyle = PAPER_BG;
        g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 650; i++) {
          const x = hash(i * 3.1) * 256;
          const y = hash(i * 5.7) * 256;
          const r = 0.8 + hash(i * 7.3) * 2.4;
          g.fillStyle = i % 3 === 0 ? 'rgba(107, 74, 46, 0.08)' : 'rgba(255, 248, 226, 0.14)';
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
        // Subtle horizontal rag fiber lines
        g.strokeStyle = 'rgba(107, 74, 46, 0.06)';
        g.lineWidth = 0.8;
        for (let i = 0; i < 60; i++) {
          const y = hash(i * 11.9) * 256;
          g.beginPath();
          g.moveTo(0, y);
          g.lineTo(256, y + (hash(i * 17.3) - 0.5) * 6);
          g.stroke();
        }
      }
      this.paperTile = c;
    }

    if (!this.woodcutGrainTile) {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 180;
      const g = c.getContext('2d');
      if (g) {
        g.clearRect(0, 0, 320, 180);
        // Horizontal coarse woodcut grain streaks & subtle under-inked speckles (±5%)
        for (let i = 0; i < 85; i++) {
          const y = hash(i * 9.7 + 1) * 180;
          const len = 30 + hash(i * 13.1) * 140;
          const x = hash(i * 7.9) * (320 - len * 0.4);
          g.fillStyle = i % 2 === 0 ? 'rgba(232, 223, 202, 0.055)' : 'rgba(23, 19, 15, 0.05)';
          g.fillRect(x, y, len, 0.8 + hash(i * 5.2) * 1.1);
        }
        for (let i = 0; i < 240; i++) {
          g.fillStyle = i % 2 === 0 ? 'rgba(232, 223, 202, 0.06)' : 'rgba(23, 19, 15, 0.06)';
          g.fillRect(hash(i * 21.1) * 320, hash(i * 29.7) * 180, 1.4, 1.1);
        }
      }
      this.woodcutGrainTile = c;
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    rawT: number,
    w: number,
    h: number,
    hasControls = true
  ): void {
    this.ensureTextures();
    const t = clamp(rawT, 0, PROLOGUE_DURATION);
    const fitScale = Math.min(w / 1920, h / 1080);

    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      // Warm dark walnut backdrop during scrapbook act; expressionist woodcut ink afterwards
      if (t < 20.6) {
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.15, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
        bg.addColorStop(0, '#3a291c');
        bg.addColorStop(1, '#160f0a');
        ctx.fillStyle = bg;
      } else {
        ctx.fillStyle = WOODCUT_INK;
      }
      ctx.fillRect(0, 0, w, h);

      // Contain-fit 16:9 cinema frame so both national flags, charts, and labels NEVER crop on narrow viewports
      ctx.save();
      ctx.beginPath();
      ctx.rect(w * 0.5 - 960 * fitScale, h * 0.5 - 540 * fitScale, 1920 * fitScale, 1080 * fitScale);
      ctx.clip();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.scale(fitScale, fitScale);
      ctx.translate(-960, -540);

      if (t < 21.0) {
        this.renderScrapbookAct(ctx, t);
      } else if (t < 34.5) {
        this.renderFogBridgeAct(ctx, t);
      } else if (t < 49.5) {
        this.renderMobilizationAct(ctx, t);
      } else {
        this.renderDawnAttackAct(ctx, t);
      }
      ctx.restore();

      // Subtle vignette & woodcut/paper finish in screen coords
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.drawGlobalFinish(ctx, t, w, h);

      // Clean film subtitles safely above bottom player bar (auto-wraps on narrow screens!)
      this.drawSubtitles(ctx, t, w, h, fitScale, hasControls);

      // Soft opening fade-in & closing fade-out
      const openFade = t < 0.85 ? 1 - t / 0.85 : 0;
      const endFade = t > 59.4 ? clamp((t - 59.4) / 2.4, 0, 1) : 0;
      const blackAlpha = Math.max(openFade, endFade);
      if (blackAlpha > 0.005) {
        ctx.fillStyle = `rgba(10, 9, 8, ${blackAlpha})`;
        ctx.fillRect(0, 0, w, h);
      }
    } finally {
      ctx.restore();
    }
  }

  /**
   * 0.0–21.0s: O69 The English Patient amber scrapbook & inked contour map of the Greystone Corridor,
   * ending with the signature push-in transition through the taped bridge sketch into O3 woodcut night!
   */
  private renderScrapbookAct(ctx: CanvasRenderingContext2D, t: number): void {
    // Rich dark walnut desk surface
    const desk = ctx.createRadialGradient(960, 540, 180, 960, 540, 1280);
    desk.addColorStop(0, '#3e2d1f');
    desk.addColorStop(1, '#1b120c');
    ctx.fillStyle = desk;
    ctx.fillRect(0, 0, 1920, 1080);

    // Subtle stamp shake when treaty freezes or talks collapse
    let shakeX = 0;
    let shakeY = 0;
    for (const st of [11.2, 13.5, 14.3, 15.1]) {
      if (t >= st && t < st + 0.25) {
        const k = 1 - (t - st) / 0.25;
        shakeX += Math.sin(t * 95) * 9 * k;
        shakeY += Math.cos(t * 82) * 7 * k;
      }
    }

    // Camera choreography: gentle framing on dossier -> full contour map -> push-in into taped bridge card!
    let zoom = 1;
    let camX = 960;
    let camY = 540;
    if (t < 4.5) {
      const u = easeInOut(t / 4.5);
      zoom = lerp(0.92, 1.0, u);
      camY = lerp(558, 540, u);
    } else if (t < 17.5) {
      const u = easeInOut((t - 4.5) / 13.0);
      zoom = lerp(1.0, 1.06, u);
    } else {
      // Signature O69 push-in move: slide page edges straight out of frame into the taped bridge sketch!
      const u = easeInOut((t - 17.5) / 3.4);
      zoom = lerp(1.06, 4.9, Math.pow(u, 1.38));
      camX = 960;
      camY = lerp(540, 558, u);
    }

    ctx.save();
    try {
      ctx.translate(960 + shakeX, 540 + shakeY);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);

      // Soft cast shadow beneath open scrapbook sheets
      ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
      ctx.fillRect(102, 74, 1736, 956);

      // Open scrapbook double-page contour map sheet (cached pattern avoids per-frame pattern rebuild!)
      let pagePat = this.paperPatternCache.get(ctx);
      if (pagePat === undefined) {
        pagePat = this.paperTile ? ctx.createPattern(this.paperTile, 'repeat') : null;
        this.paperPatternCache.set(ctx, pagePat);
      }
      ctx.fillStyle = pagePat ?? PAPER_BG;
      ctx.fillRect(86, 56, 1748, 968);

      // Book gutter spine shadow down center (x=960)
      const spine = ctx.createLinearGradient(918, 0, 1002, 0);
      spine.addColorStop(0, 'rgba(72, 46, 28, 0)');
      spine.addColorStop(0.5, 'rgba(54, 34, 20, 0.3)');
      spine.addColorStop(1, 'rgba(72, 46, 28, 0)');
      ctx.fillStyle = spine;
      ctx.fillRect(918, 56, 84, 968);

      // Faint decorative archival border & latitude ticks
      ctx.strokeStyle = 'rgba(42, 30, 22, 0.38)';
      ctx.lineWidth = 2;
      ctx.strokeRect(116, 84, 1688, 912);
      ctx.lineWidth = 1;
      ctx.strokeRect(126, 94, 1668, 892);

      // Watercolor territory washes blooming outward after 3.2s
      const washU = easeOutCubic((t - 3.2) / 3.2);
      if (washU > 0) {
        // West bank: Qingyuan warm muted olive-sage wash
        ctx.save();
        ctx.globalAlpha = 0.24 * washU;
        ctx.fillStyle = FACTION_META.allies.olive;
        ctx.beginPath();
        ctx.moveTo(126, 94);
        ctx.lineTo(945, 94);
        ctx.bezierCurveTo(910, 320, 1015, 580, 932, 986);
        ctx.lineTo(126, 986);
        ctx.closePath();
        ctx.fill();
        ctx.restore();

        // East bank: Red-Iron rose-violet & muted crimson wash (O69 watercolor depth)
        ctx.save();
        ctx.globalAlpha = 0.2 * washU;
        ctx.fillStyle = ROSE_VIOLET;
        ctx.beginPath();
        ctx.moveTo(975, 94);
        ctx.lineTo(1794, 94);
        ctx.lineTo(1794, 986);
        ctx.lineTo(962, 986);
        ctx.bezierCurveTo(1045, 580, 940, 320, 975, 94);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.14 * washU;
        ctx.fillStyle = '#8b322e';
        ctx.fill();
        ctx.restore();

        // Warm ochre sun-wash pooled gently behind west plains village corridor
        ctx.save();
        ctx.globalAlpha = 0.14 * washU;
        ctx.fillStyle = OCHRE;
        ctx.beginPath();
        ctx.ellipse(520, 560, 320, 210, -0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Hand-drawn ink topographic contour rings on west plains & east iron hills
      ctx.strokeStyle = 'rgba(66, 46, 30, 0.28)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.ellipse(420 + i * 16, 420 + i * 8, 120 + i * 48, 70 + i * 32, -0.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(1510 - i * 12, 400 + i * 14, 130 + i * 46, 86 + i * 34, 0.22, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Central Greystone River gorge snaking north-south
      ctx.strokeStyle = '#364d52';
      ctx.lineWidth = 34;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(958, 92);
      ctx.bezierCurveTo(918, 310, 1020, 520, 956, 760);
      ctx.bezierCurveTo(932, 855, 965, 925, 948, 988);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(232, 214, 176, 0.35)';
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 18]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Shared railway line & cross-border supply corridor crossing the bridge
      ctx.strokeStyle = '#2a1e16';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(190, 620);
      ctx.bezierCurveTo(440, 595, 700, 560, 960, 558);
      ctx.bezierCurveTo(1230, 556, 1460, 588, 1730, 540);
      ctx.stroke();
      ctx.strokeStyle = '#2a1e16';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 14]);
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.setLineDash([]);

      // Place names in crisp ink calligraphy (spaced cleanly away from flag cards & river!)
      ctx.fillStyle = '#2a1e16';
      ctx.font = '700 22px "Microsoft YaHei", "PingFang SC", serif';
      ctx.textAlign = 'center';
      ctx.fillText('● 榆树村', 480, 634);
      ctx.fillText('● 灰石镇', 690, 592);
      ctx.fillText('▲ 赤铁高地矿区', 1525, 496);
      ctx.fillText('■ 东岸指挥部', 1620, 586);

      // Hand-drawn brass compass rose in lower-left corner
      this.drawCompassRose(ctx, 240, 845, 74, t * 0.08);

      // Two national flags pinned cleanly onto the map like archival cards with tape!
      const flagIn = easeOutCubic((t - 4.0) / 1.4);
      if (flagIn > 0) {
        this.drawPinnedFlagCard(ctx, 240, 172, 310, 206, 'allies', flagIn, -0.03);
        this.drawPinnedFlagCard(ctx, 1370, 172, 310, 206, 'enemies', flagIn, 0.03);
      }

      // Pressed dry wheat stalk tucked beside Qingyuan card (O69 scrapbook detail!)
      this.drawPressedWheat(ctx, 195, 420, -0.35, 1.0);

      // Act I animated drama: frost spreading across Red-Iron east hills + coal chart drop
      if (t >= 8.0) {
        const frostU = easeOutCubic((t - 8.0) / 3.0);
        ctx.save();
        ctx.globalAlpha = 0.34 * frostU;
        ctx.strokeStyle = '#ece6db';
        ctx.lineWidth = 2.4;
        for (let i = 0; i < 18; i++) {
          const sx = 1220 + hash(i * 7.1) * 520;
          const sy = 420 + hash(i * 11.3) * 410;
          const drift = (t - 8.0) * (16 + hash(i) * 14);
          const py = ((sy + drift) % 440) + 410;
          ctx.beginPath();
          ctx.moveTo(sx - 6, py);
          ctx.lineTo(sx + 6, py);
          ctx.moveTo(sx, py - 6);
          ctx.lineTo(sx, py + 6);
          ctx.stroke();
        }
        ctx.restore();

        // Compact sepia note card showing collapsing coal & grain shipments
        this.drawCoalNoteCard(ctx, 1330, 680, 360, 200, clamp((t - 8.2) / 3.0, 0, 1));
      }

      // Red-ink treaty freeze seal slamming down on the west bank (11.2s)
      if (t >= 11.15) {
        this.drawWaxStamp(ctx, 565, 765, '协定冻结', '2026 · 秋', clamp((t - 11.15) / 0.22, 0, 1), -0.14);
      }

      // Three failed negotiation stamps cascading across the border (13.5 / 14.3 / 15.1s)
      const failTimes = [13.5, 14.3, 15.1];
      failTimes.forEach((ft, idx) => {
        if (t >= ft - 0.04) {
          this.drawWaxStamp(
            ctx,
            825 + idx * 135,
            780 + (idx % 2) * 32,
            '决裂',
            `第${idx + 1}次会谈`,
            clamp((t - ft + 0.04) / 0.2, 0, 1),
            (idx - 1) * 0.16
          );
        }
      });

      // Jagged barbed-wire ink border sealing off the river corridor (14.5..17.5s)
      if (t >= 14.5) {
        const wireU = easeInOut((t - 14.5) / 2.2);
        const yEnd = lerp(110, 960, wireU);
        ctx.strokeStyle = WOODCUT_INK;
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let wy = 110; wy <= yEnd; wy += 24) {
          const wx = 960 + Math.sin(wy * 0.011) * 26 + ((Math.round(wy / 24) % 2) ? 10 : -10);
          if (wy === 110) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.stroke();
      }

      // Center taped watercolor bridge sketch card (O69 signature push-in doorway into Act II!)
      this.drawBridgeSketchCard(ctx, 790, 444, 340, 224, t);

      // Opening dossier title overlay before Act I map opens up (0..4.4s)
      const coverAlpha = fadeWindow(t, 0.2, 4.4, 0.7, 0.85);
      if (coverAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = coverAlpha;
        ctx.fillStyle = 'rgba(232, 214, 176, 0.92)';
        ctx.strokeStyle = SEPIA;
        ctx.lineWidth = 3;
        ctx.fillRect(580, 326, 760, 428);
        ctx.strokeRect(580, 326, 760, 428);
        ctx.strokeStyle = 'rgba(107, 74, 46, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(598, 344, 724, 392);

        ctx.fillStyle = '#7e2a28';
        ctx.font = '700 22px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('绝密卷宗 · 编号 2026-12-GS · 灰石走廊', 960, 416);

        ctx.fillStyle = WOODCUT_INK;
        ctx.font = '800 84px "Microsoft YaHei", "PingFang SC", serif';
        ctx.fillText('灰石之雨', 960, 526);

        ctx.fillStyle = SEPIA;
        ctx.fillRect(750, 566, 420, 3);
        ctx.font = '600 26px "Microsoft YaHei", serif';
        ctx.fillText('火柴人战线：泥泞与硝烟 · 战争序幕', 960, 622);

        ctx.fillStyle = '#5a442d';
        ctx.font = '500 20px "Microsoft YaHei", sans-serif';
        ctx.fillText('青原共和国  ×  赤铁联邦', 960, 682);
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }
  }

  private drawPinnedFlagCard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    faction: 'allies' | 'enemies',
    alpha: number,
    rot: number
  ): void {
    ctx.save();
    try {
      ctx.globalAlpha = alpha;
      ctx.translate(x + w * 0.5, y + h * 0.5);
      ctx.rotate(rot);
      ctx.translate(-w * 0.5, -h * 0.5);

      // Soft shadow & cream archival mat
      ctx.fillStyle = 'rgba(28, 18, 10, 0.28)';
      ctx.fillRect(8, 10, w, h + 46);
      ctx.fillStyle = '#f2e8d2';
      ctx.strokeStyle = 'rgba(66, 46, 30, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.fillRect(0, 0, w, h + 46);
      ctx.strokeRect(0, 0, w, h + 46);

      if (faction === 'allies') drawQingyuanNationalFlag(ctx, 14, 14, w - 28, h - 24, true);
      else drawRedIronNationalFlag(ctx, 14, 14, w - 28, h - 24, true);

      // Yellowed masking tape across top corners
      ctx.fillStyle = 'rgba(226, 204, 148, 0.72)';
      ctx.save();
      ctx.translate(18, -6);
      ctx.rotate(-0.22);
      ctx.fillRect(-26, -8, 52, 16);
      ctx.restore();
      ctx.save();
      ctx.translate(w - 18, -6);
      ctx.rotate(0.22);
      ctx.fillRect(-26, -8, 52, 16);
      ctx.restore();

      const meta = FACTION_META[faction];
      ctx.fillStyle = WOODCUT_INK;
      ctx.font = '700 22px "Microsoft YaHei", serif';
      ctx.textAlign = 'center';
      ctx.fillText(meta.name, w * 0.5, h + 18);
      ctx.fillStyle = 'rgba(72, 54, 38, 0.72)';
      ctx.font = '600 11px monospace';
      ctx.fillText(meta.english, w * 0.5, h + 36);
    } finally {
      ctx.restore();
    }
  }

  private drawBridgeSketchCard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    t: number
  ): void {
    const enterZoom = clamp((t - 17.5) / 3.2, 0, 1);
    ctx.save();
    try {
      ctx.fillStyle = 'rgba(22, 14, 8, 0.34)';
      ctx.fillRect(x + 7, y + 8, w, h);
      ctx.fillStyle = WOODCUT_PAPER;
      ctx.fillRect(x, y, w, h);

      // Inner dark woodcut preview of the Greystone river bridge (seamless match with Act II!)
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + 12, y + 12, w - 24, h - 24);
      ctx.clip();
      ctx.fillStyle = WOODCUT_INK;
      ctx.fillRect(x + 12, y + 12, w - 24, h - 24);
      // Faint moonlit woodcut sky slit
      ctx.fillStyle = WOODCUT_PAPER;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(x + 40, y + 105);
      ctx.quadraticCurveTo(x + w * 0.5, y + 54, x + w - 40, y + 98);
      ctx.lineTo(x + w - 58, y + 114);
      ctx.quadraticCurveTo(x + w * 0.5, y + 72, x + 58, y + 116);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      // Detailed carved woodcut stone bridge with piers, railings, ripples & mist streaks
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(x + 20, y + 144);
      ctx.lineTo(x + w - 20, y + 144);
      ctx.stroke();
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (let rx = x + 36; rx <= x + w - 36; rx += 22) {
        ctx.moveTo(rx, y + 135);
        ctx.lineTo(rx, y + 144);
      }
      ctx.moveTo(x + 24, y + 136);
      ctx.lineTo(x + w - 24, y + 136);
      ctx.stroke();
      // Main & flanking masonry arches + water ripples
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.arc(x + w * 0.5, y + 190, 56, Math.PI, 0);
      ctx.stroke();
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(x + 86, y + 144);
      ctx.lineTo(x + 86, y + 196);
      ctx.moveTo(x + w - 86, y + 144);
      ctx.lineTo(x + w - 86, y + 196);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(232, 223, 202, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 34, y + 192);
      ctx.lineTo(x + 112, y + 192);
      ctx.moveTo(x + 136, y + 200);
      ctx.lineTo(x + 216, y + 200);
      ctx.moveTo(x + 236, y + 190);
      ctx.lineTo(x + 306, y + 190);
      ctx.stroke();
      // Subtle spot-red glint inside fog right before transition completes
      if (enterZoom > 0.35) {
        ctx.fillStyle = `rgba(217, 68, 48, ${(enterZoom - 0.35) * 1.1})`;
        ctx.beginPath();
        ctx.arc(x + w * 0.65, y + 132, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Frame & yellowed tape corners
      ctx.strokeStyle = SEPIA;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = 'rgba(226, 204, 148, 0.78)';
      ctx.fillRect(x - 16, y + 12, 42, 14);
      ctx.fillRect(x + w - 26, y + h - 26, 42, 14);

      if (enterZoom < 0.25) {
        // Subtle parchment backing label strip so text stays razor-sharp over the river
        ctx.fillStyle = 'rgba(232, 214, 176, 0.92)';
        ctx.fillRect(x + w * 0.5 - 92, y - 30, 184, 24);
        ctx.fillStyle = WOODCUT_INK;
        ctx.font = '700 16px "Microsoft YaHei", serif';
        ctx.textAlign = 'center';
        ctx.fillText('灰石老桥 · 唯一通道', x + w * 0.5, y - 12);
      }
    } finally {
      ctx.restore();
    }
  }

  private drawCoalNoteCard(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    progress: number
  ): void {
    ctx.save();
    try {
      ctx.translate(x + w * 0.5, y + h * 0.5);
      ctx.rotate(0.035);
      ctx.translate(-w * 0.5, -h * 0.5);
      ctx.fillStyle = 'rgba(22, 14, 8, 0.26)';
      ctx.fillRect(6, 7, w, h);
      ctx.fillStyle = '#efe2c4';
      ctx.strokeStyle = SEPIA;
      ctx.lineWidth = 1.6;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeRect(0, 0, w, h);

      ctx.fillStyle = WOODCUT_INK;
      ctx.font = '700 18px "Microsoft YaHei", serif';
      ctx.textAlign = 'left';
      ctx.fillText('东岸煤粮输入统计（吨）', 22, 34);

      const bars = [0.92, 0.88, 0.76, 0.44, 0.12];
      const labels = ['6月', '7月', '8月', '9月', '10月'];
      for (let i = 0; i < bars.length; i++) {
        const bx = 34 + i * 62;
        const bh = 104 * bars[i] * easeOutCubic(clamp(progress * 1.4 - i * 0.14, 0, 1));
        ctx.fillStyle = i >= 3 ? '#7e2a28' : '#4a5b3b';
        ctx.fillRect(bx, 162 - bh, 36, bh);
        ctx.fillStyle = SEPIA;
        ctx.font = '600 14px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(labels[i], bx + 18, 184);
      }
    } finally {
      ctx.restore();
    }
  }

  private drawWaxStamp(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    title: string,
    sub: string,
    progress: number,
    angle: number
  ): void {
    const s = lerp(1.9, 1.0, easeOutCubic(progress));
    ctx.save();
    try {
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.scale(s, s);
      ctx.globalAlpha = clamp(progress * 1.6, 0, 0.88);
      ctx.strokeStyle = '#8b2422';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(-84, -38, 168, 76, 6);
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeRect(-76, -30, 152, 60);
      ctx.fillStyle = '#8b2422';
      ctx.font = '800 30px "Microsoft YaHei", serif';
      ctx.textAlign = 'center';
      ctx.fillText(title, 0, -2);
      ctx.font = '600 13px "Microsoft YaHei", sans-serif';
      ctx.fillText(sub, 0, 22);
    } finally {
      ctx.restore();
    }
  }

  private drawCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, spin: number): void {
    ctx.save();
    try {
      ctx.translate(cx, cy);
      ctx.strokeStyle = 'rgba(42, 30, 22, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
      ctx.stroke();
      ctx.rotate(spin);
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI * 0.5);
        ctx.fillStyle = i === 0 ? '#7e2a28' : '#2a1e16';
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.82);
        ctx.lineTo(10, 0);
        ctx.lineTo(0, -10);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(232, 214, 176, 0.65)';
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.82);
        ctx.lineTo(-10, 0);
        ctx.lineTo(0, -10);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = WOODCUT_INK;
      ctx.font = '700 18px serif';
      ctx.textAlign = 'center';
      ctx.fillText('N', 0, -r - 12);
    } finally {
      ctx.restore();
    }
  }

  private drawPressedWheat(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, scale: number): void {
    ctx.save();
    try {
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.scale(scale, scale);
      ctx.strokeStyle = '#9e7f3a';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(0, 120);
      ctx.quadraticCurveTo(-8, 40, 2, -90);
      ctx.stroke();
      ctx.fillStyle = '#c4a24d';
      for (let i = 0; i < 7; i++) {
        const py = -12 - i * 14;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(side * 10, py, 9, 4.2, side * 0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } finally {
      ctx.restore();
    }
  }

  /**
   * 21.0–34.5s: O3 Kollwitz-style woodcut night at the Greystone river bridge —
   * solid ink black sky/hills, crisp white contour cuts, fog convoy, fatal gunshot at 26.0s,
   * spot-crimson signal flare, shelling & collapsing north wing of the bridge!
   */
  private renderFogBridgeAct(ctx: CanvasRenderingContext2D, t: number): void {
    const lt = t - 21.0; // 0..13.5s
    const shotFired = t >= 26.0;
    const hitBridge = t >= 31.2;

    // Slight recoil camera shake on fatal shot & bridge artillery
    let sx = 0;
    let sy = 0;
    for (const [ev, mag] of [
      [26.0, 14],
      [28.9, 10],
      [29.8, 12],
      [31.2, 24],
    ] as const) {
      if (t >= ev && t < ev + 0.45) {
        const k = 1 - (t - ev) / 0.45;
        sx += Math.sin(t * 110) * mag * k;
        sy += Math.cos(t * 87) * mag * 0.7 * k;
      }
    }

    // Cinematic Act II camera: wide establishing -> push-in close-up on first rifle shot -> pull-back for flare & shelling!
    let act2Zoom = 1.0;
    let act2CamX = 960;
    let act2CamY = 540;
    if (t < 24.8) {
      act2Zoom = lerp(1.0, 1.05, easeInOut((t - 21.0) / 3.8));
    } else if (t < 25.95) {
      const pu = easeInOut((t - 24.8) / 1.15);
      act2Zoom = lerp(1.05, 2.65, pu);
      act2CamX = lerp(960, 1162, pu);
      act2CamY = lerp(540, 534, pu);
    } else if (t < 26.75) {
      const cu = clamp((t - 25.95) / 0.8, 0, 1);
      act2Zoom = lerp(2.65, 2.82, cu);
      act2CamX = 1162 - (t >= 26.0 ? Math.exp(-(t - 26.0) * 14) * 14 : 0);
      act2CamY = 534;
    } else if (t < 28.2) {
      const ru = easeInOut((t - 26.75) / 1.45);
      act2Zoom = lerp(2.82, 1.0, ru);
      act2CamX = lerp(1162, 960, ru);
      act2CamY = lerp(534, 540, ru);
    }

    ctx.save();
    try {
      ctx.translate(960 + sx, 540 + sy);
      ctx.scale(act2Zoom, act2Zoom);
      ctx.translate(-act2CamX, -act2CamY);
      // 1. Solid expressionist ink black sky (60–70% solid black)
      ctx.fillStyle = WOODCUT_INK;
      ctx.fillRect(-160, -160, 2240, 1400);

      // 2. Single cloud-gap light opening carved in tapered white woodcut strokes
      const flareLift = t >= 26.4 ? clamp((t - 26.4) / 3.2, 0, 1) : 0;
      ctx.save();
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = WOODCUT_PAPER;
      ctx.beginPath();
      ctx.moveTo(260, 250);
      ctx.quadraticCurveTo(960, 110, 1660, 230);
      ctx.quadraticCurveTo(1060, 195, 260, 250);
      ctx.closePath();
      ctx.fill();
      // Radiating gouge cuts around the light break
      ctx.strokeStyle = WOODCUT_PAPER;
      for (let i = 0; i < 28; i++) {
        const u = i / 27;
        const gx = lerp(240, 1680, u);
        const gy = 175 + Math.sin(u * Math.PI) * -38 + (hash(i * 7.1) - 0.5) * 32;
        const len = 36 + hash(i * 13.7) * 95;
        ctx.lineWidth = 2.4 + hash(i * 5.2) * 3.8;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + (hash(i * 3.3) - 0.5) * 60, gy - len * 0.45);
        ctx.stroke();
      }
      ctx.restore();

      // 3. Distant jagged mountains sculpted with Kollwitz-style woodcut fill & diagonal ridge gouges
      const ridgePts: ReadonlyArray<[number, number]> = [
        [0, 520],
        [165, 472],
        [280, 440],
        [430, 476],
        [540, 495],
        [695, 472],
        [820, 460],
        [980, 456],
        [1180, 452],
        [1335, 424],
        [1480, 398],
        [1600, 428],
        [1720, 448],
        [1825, 428],
        [1920, 412],
      ];
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-40, 745);
      for (const [rx, ry] of ridgePts) ctx.lineTo(rx, ry);
      ctx.lineTo(1960, 745);
      ctx.closePath();
      ctx.fillStyle = '#120e0b';
      ctx.fill();
      // Clip woodcut gouge hatching strictly inside mountain mass
      ctx.clip();
      ctx.strokeStyle = `rgba(232, 223, 202, ${0.22 + flareLift * 0.14})`;
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const baseX = lerp(-20, 1940, u);
        const segIdx = Math.min(ridgePts.length - 2, Math.floor(u * (ridgePts.length - 1)));
        const segT = u * (ridgePts.length - 1) - segIdx;
        const ridgeY = lerp(ridgePts[segIdx][1], ridgePts[segIdx + 1][1], segT);
        const slant = baseX < 960 ? -24 : 24;
        const depth = 28 + hash(i * 6.7) * 92;
        ctx.lineWidth = 1.4 + hash(i * 4.3) * 2.1;
        ctx.beginPath();
        ctx.moveTo(baseX, ridgeY + 6);
        ctx.lineTo(baseX + slant, ridgeY + depth);
        ctx.stroke();
      }
      // Subtle horizontal fog ribbon gouged behind the bridge deck
      ctx.fillStyle = `rgba(232, 223, 202, ${0.14 + flareLift * 0.1})`;
      ctx.fillRect(0, 560, 1920, 16);
      ctx.fillStyle = `rgba(232, 223, 202, ${0.08 + flareLift * 0.06})`;
      ctx.fillRect(0, 592, 1920, 26);
      ctx.restore();

      // Crisp white knife-cut ridge crest line
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ridgePts.forEach(([rx, ry], idx) => {
        if (idx === 0) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      });
      ctx.stroke();

      // River water reflections (carved horizontal gouge dashes)
      ctx.fillStyle = '#0e0b09';
      ctx.fillRect(0, 740, 1920, 340);
      ctx.strokeStyle = `rgba(232, 223, 202, ${0.32 + flareLift * 0.3})`;
      for (let i = 0; i < 42; i++) {
        const ry = 768 + hash(i * 11.1) * 240;
        const rx = ((hash(i * 19.3) * 2100 + t * (16 + hash(i) * 22)) % 2100) - 100;
        const rw = 42 + hash(i * 5.9) * 140;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + rw, ry);
        ctx.stroke();
      }

      // 4. Symmetrical carved stone-arch Greystone bridge (right/east wing shears off cleanly at 31.2s!)
      const dropU = hitBridge ? clamp((t - 31.2) / 1.4, 0, 1) : 0;
      const drawPier = (px: number, pw: number, topY = 650, ph = 128) => {
        ctx.fillStyle = WOODCUT_INK;
        ctx.fillRect(px, topY, pw, ph);
        ctx.strokeStyle = WOODCUT_PAPER;
        ctx.lineWidth = 3.2;
        ctx.strokeRect(px, topY, pw, ph);
        // Ashlar masonry courses & vertical woodcut chisel hatching
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let cy = topY + 26; cy < topY + ph - 8; cy += 26) {
          ctx.moveTo(px + 2, cy);
          ctx.lineTo(px + pw - 2, cy);
        }
        for (let hx = px + 10; hx < px + pw - 6; hx += 12) {
          ctx.moveTo(hx, topY + 8);
          ctx.lineTo(hx, topY + ph - 8);
        }
        ctx.stroke();
        // Waterline foam reflection beneath pier base
        ctx.strokeStyle = `rgba(232, 223, 202, ${0.42 + flareLift * 0.28})`;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(px - 18, topY + ph - 2);
        ctx.lineTo(px + pw + 18, topY + ph - 2);
        ctx.stroke();
      };
      const drawParapet = (xStart: number, xEnd: number) => {
        ctx.strokeStyle = WOODCUT_PAPER;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(xStart, 574);
        ctx.lineTo(xEnd, 574);
        for (let rx = xStart + 24; rx < xEnd - 8; rx += 32) {
          ctx.moveTo(rx, 574);
          ctx.lineTo(rx, 588);
        }
        ctx.stroke();
      };
      const drawBridgeHalf = (leftHalf: boolean, rot = 0, dy = 0) => {
        ctx.save();
        if (leftHalf) {
          ctx.translate(960, 620);
          ctx.rotate(-rot * 0.16);
          ctx.translate(-960, -620);
          ctx.fillStyle = WOODCUT_INK;
          ctx.fillRect(0, 588, 960, 62);
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(0, 588);
          ctx.lineTo(960, 588);
          ctx.moveTo(0, 650);
          ctx.lineTo(960, 650);
          ctx.stroke();
          drawParapet(0, 956);
          // Symmetrical west flanking pier, abutment pier & half of center keystone pier
          drawPier(240, 48, 650, 128);
          drawPier(426, 42, 650, 128);
          drawPier(932, 28, 650, 128);
          // Arch span with inner voussoir ring
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.arc(698, 770, 152, Math.PI, Math.PI * 1.98);
          ctx.stroke();
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(698, 770, 134, Math.PI, Math.PI * 1.98);
          ctx.stroke();
          // Bridge sentinel lamp post (west side, mirror of east side)
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(264, 588);
          ctx.lineTo(264, 528);
          ctx.stroke();
          ctx.fillStyle = 'rgba(232, 223, 202, 0.78)';
          ctx.fillRect(259, 524, 10, 8);
        } else {
          ctx.translate(1190, 620 + dy);
          ctx.rotate(rot * 0.58);
          ctx.translate(-1190, -620);
          ctx.fillStyle = WOODCUT_INK;
          ctx.fillRect(960, 588, 960, 62);
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.moveTo(960, 588);
          ctx.lineTo(1920, 588);
          ctx.moveTo(960, 650);
          ctx.lineTo(1920, 650);
          ctx.stroke();
          drawParapet(964, 1920);
          // Symmetrical east half of center pier, abutment pier & flanking pier (exact mirror of west!)
          drawPier(960, 28, 650, 128);
          drawPier(1452, 42, 650, 128);
          drawPier(1632, 48, 650, 128);
          // Symmetrical east arch span with inner voussoir ring
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.arc(1222, 770, 152, Math.PI * 1.02, 0);
          ctx.stroke();
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(1222, 770, 134, Math.PI * 1.02, 0);
          ctx.stroke();
          // Bridge sentinel lamp post (east side mirror)
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(1656, 588);
          ctx.lineTo(1656, 528);
          ctx.stroke();
          ctx.fillStyle = 'rgba(232, 223, 202, 0.78)';
          ctx.fillRect(1651, 524, 10, 8);
        }
        ctx.restore();
      };
      drawBridgeHalf(true, dropU * 0.25, 0);
      drawBridgeHalf(false, dropU * dropU, dropU * dropU * 230);

      // 5. Qingyuan supply convoy moving onto the bridge from west (spot olive-gold stripe!)
      const truckX = lerp(190, 740, clamp(lt / 6.2, 0, 1));
      ctx.save();
      ctx.translate(truckX, 584);
      ctx.fillStyle = WOODCUT_INK;
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 3.8;
      ctx.fillRect(-90, -68, 120, 52);
      ctx.strokeRect(-90, -68, 120, 52);
      ctx.fillRect(30, -48, 48, 32);
      ctx.strokeRect(30, -48, 48, 32);
      // Spot-color Qingyuan olive canvas insignia
      ctx.fillStyle = FACTION_META.allies.olive;
      ctx.fillRect(-82, -62, 104, 40);
      ctx.fillStyle = FACTION_META.allies.gold;
      ctx.fillRect(-44, -48, 28, 12);
      // Wheels
      for (const wx of [-56, 46]) {
        ctx.fillStyle = WOODCUT_INK;
        ctx.beginPath();
        ctx.arc(wx, -14, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      // Headlight cone piercing the ink fog
      ctx.fillStyle = 'rgba(232, 223, 202, 0.14)';
      ctx.beginPath();
      ctx.moveTo(78, -32);
      ctx.lineTo(360, -108);
      ctx.lineTo(360, 26);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 6. Red-Iron sentry silhouettes across the wire (east bank; ride collapsing span naturally after 31.2s!)
      ctx.save();
      if (dropU > 0.001) {
        ctx.translate(1190, 620 + dropU * dropU * 230);
        ctx.rotate(dropU * dropU * 0.58);
        ctx.translate(-1190, -620);
      }
      this.drawWoodcutSoldier(ctx, 1185, 588, -1, shotFired ? 'aim' : 'guard', 'enemies', 1.15);
      this.drawWoodcutSoldier(ctx, 1275, 588, -1, 'guard', 'enemies', 1.1);
      ctx.restore();

      // 7. Fatal first gunshot close-up burst at 26.0s (right off the sentry's rifle muzzle!)
      if (t >= 26.0 && t < 26.75) {
        const u = (t - 26.0) / 0.75;
        const flashX = 1132;
        const flashY = 516;
        ctx.save();
        ctx.globalAlpha = 1 - Math.pow(u, 1.15);
        // Directional woodcut muzzle jet firing west toward the bridge truck
        ctx.fillStyle = WOODCUT_PAPER;
        ctx.beginPath();
        ctx.moveTo(flashX, flashY - 3);
        ctx.lineTo(flashX - lerp(44, 155, u), flashY - lerp(14, 34, u));
        ctx.lineTo(flashX - lerp(28, 92, u), flashY);
        ctx.lineTo(flashX - lerp(46, 148, u), flashY + lerp(16, 36, u));
        ctx.lineTo(flashX, flashY + 3);
        ctx.closePath();
        ctx.fill();
        // Inner spot-orange cordite core (subtle O3 spot-color discipline)
        ctx.fillStyle = SPOT_ORANGE;
        ctx.beginPath();
        ctx.arc(flashX - 10, flashY, lerp(11, 28, Math.min(1, u * 2.5)), 0, Math.PI * 2);
        ctx.fill();
        // Bright white starburst ring & radiating woodcut knife rays
        ctx.strokeStyle = WOODCUT_PAPER;
        ctx.fillStyle = WOODCUT_PAPER;
        ctx.beginPath();
        ctx.arc(flashX, flashY, lerp(8, 36, u), 0, Math.PI * 2);
        ctx.fill();
        for (let r = 0; r < 16; r++) {
          const ang = (r / 16) * Math.PI * 2 + 0.15;
          ctx.lineWidth = Math.max(0.8, 3.6 * (1 - u));
          ctx.beginPath();
          ctx.moveTo(flashX + Math.cos(ang) * 14, flashY + Math.sin(ang) * 14);
          ctx.lineTo(flashX + Math.cos(ang) * (58 + u * 185), flashY + Math.sin(ang) * (58 + u * 185));
          ctx.stroke();
        }
        // Hot brass-orange drifting sparks
        ctx.fillStyle = SPOT_ORANGE;
        for (let s = 0; s < 8; s++) {
          const ang = Math.PI + (hash(s * 5.3) - 0.5) * 0.95;
          const dist = 22 + u * (110 + hash(s * 8.1) * 140);
          ctx.fillRect(flashX + Math.cos(ang) * dist - 2, flashY + Math.sin(ang) * dist - 1.5, 4.5, 3);
        }
        ctx.restore();
      }

      // 8. Spot-crimson Red-Iron signal flare soaring over the fog bridge (26.4s+)
      if (t >= 26.4) {
        const fu = clamp((t - 26.4) / 2.2, 0, 1);
        const fx = lerp(1240, 990, fu);
        const fy = 520 - Math.sin(fu * Math.PI * 0.65) * 300 + (t > 28.6 ? (t - 28.6) * 20 : 0);
        const glow = ctx.createRadialGradient(fx, fy, 4, fx, fy, 260);
        glow.addColorStop(0, 'rgba(218, 54, 46, 0.72)');
        glow.addColorStop(0.45, 'rgba(182, 38, 32, 0.24)');
        glow.addColorStop(1, 'rgba(182, 38, 32, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(fx, fy, 260, 0, Math.PI * 2);
        ctx.fill();
        // Parachute silhouette
        if (t >= 28.2) {
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(fx, fy - 42, 26, Math.PI, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(fx - 26, fy - 42);
          ctx.lineTo(fx, fy);
          ctx.moveTo(fx + 26, fy - 42);
          ctx.lineTo(fx, fy);
          ctx.stroke();
        }
        ctx.fillStyle = '#ffdbd2';
        ctx.beginPath();
        ctx.arc(fx, fy, 9, 0, Math.PI * 2);
        ctx.fill();
      }

      // 9. Artillery barrage & massive woodcut bridge splash at 31.2s (spot orange!)
      for (const [ev, bx, by, rad] of [
        [28.9, 1520, 480, 120],
        [29.8, 430, 520, 140],
        [31.2, 1085, 595, 290],
      ] as const) {
        if (t >= ev && t < ev + 1.55) {
          const u = (t - ev) / 1.55;
          ctx.save();
          ctx.globalAlpha = 1 - Math.pow(u, 1.3);
          ctx.fillStyle = SPOT_ORANGE;
          ctx.beginPath();
          for (let i = 0; i < 16; i++) {
            const ang = Math.PI + (i / 15) * Math.PI;
            const spike = i % 2 === 1 ? 1.0 : 0.42;
            const len = rad * spike * easeOutCubic(Math.min(1, u * 3.2));
            const px = bx + Math.cos(ang) * len;
            const py = by + Math.sin(ang) * len * 1.15;
            if (i === 0) ctx.moveTo(bx - rad * 0.4, by + 20);
            ctx.lineTo(px, py);
          }
          ctx.lineTo(bx + rad * 0.4, by + 20);
          ctx.closePath();
          ctx.fill();
          // White woodcut splash shards
          ctx.strokeStyle = WOODCUT_PAPER;
          ctx.lineWidth = 4;
          for (let j = 0; j < 10; j++) {
            const ang = -Math.PI * (0.1 + (j / 9) * 0.8);
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(ang) * rad * (0.5 + u * 1.1), by + Math.sin(ang) * rad * (0.5 + u * 1.1));
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // 10. Cold driving woodcut rain slashes across entire scene
      this.drawWoodcutRain(ctx, t, 85, 0.34);

      // Stark brief impact flash on the fatal shot (keeps ink-black silhouette razor sharp!)
      if (t >= 26.0 && t < 26.045) {
        ctx.fillStyle = 'rgba(232, 223, 202, 0.36)';
        ctx.fillRect(-200, -200, 2400, 1500);
      }
    } finally {
      ctx.restore();
    }
  }

  /**
   * 34.5–49.5s: Act III — December Mobilization.
   * Split woodcut diptych (Elm Village vs Red-Iron Highlands) merging into a sweeping panoramic march.
   */
  private renderMobilizationAct(ctx: CanvasRenderingContext2D, t: number): void {
    const splitPhase = t < 41.5;
    ctx.fillStyle = WOODCUT_INK;
    ctx.fillRect(0, 0, 1920, 1080);

    if (splitPhase) {
      const u = clamp((t - 34.5) / 7.0, 0, 1);

      // LEFT PANEL: Elm Village cottage lamp, Qingyuan youth & fluttering war flag
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 954, 1080);
      ctx.clip();
      // Warm spot-gold window glow in solid black woodcut night
      const wGlow = ctx.createRadialGradient(260, 560, 12, 260, 560, 340);
      wGlow.addColorStop(0, 'rgba(212, 177, 94, 0.65)');
      wGlow.addColorStop(1, 'rgba(212, 177, 94, 0)');
      ctx.fillStyle = wGlow;
      ctx.fillRect(0, 0, 954, 1080);
      // Cottage roof outline
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(80, 520);
      ctx.lineTo(260, 370);
      ctx.lineTo(440, 520);
      ctx.stroke();
      ctx.fillStyle = FACTION_META.allies.gold;
      ctx.fillRect(216, 535, 86, 68);
      // Elder silhouette waving from doorway + marching youth heading right
      this.drawWoodcutSoldier(ctx, 320, 790, 1, 'elder', 'allies', 1.45);
      this.drawWoodcutSoldier(ctx, lerp(440, 760, u), 790, 1, 'march', 'allies', 1.55, t * 5.2);
      // Qingyuan national flag waving over village camp
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(640, 790);
      ctx.lineTo(640, 260);
      ctx.stroke();
      drawWavingFlag(ctx, 'allies', 'national', 642, 266, 200, 130, t * 3.2, 1);
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, 790);
      ctx.lineTo(960, 790);
      ctx.stroke();
      ctx.fillStyle = WOODCUT_PAPER;
      ctx.font = '700 28px "Microsoft YaHei", serif';
      ctx.fillText('西岸 · 榆树村', 82, 130);
      ctx.restore();

      // RIGHT PANEL: East highlands forge glow, Red-Iron youth marching west in snow
      ctx.save();
      ctx.beginPath();
      ctx.rect(966, 0, 954, 1080);
      ctx.clip();
      const fGlow = ctx.createRadialGradient(1660, 580, 16, 1660, 580, 360);
      fGlow.addColorStop(0, 'rgba(182, 48, 42, 0.58)');
      fGlow.addColorStop(1, 'rgba(182, 48, 42, 0)');
      ctx.fillStyle = fGlow;
      ctx.fillRect(966, 0, 954, 1080);
      // Iron mill smokestacks
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 4;
      ctx.strokeRect(1560, 380, 48, 410);
      ctx.strokeRect(1660, 320, 58, 470);
      this.drawWoodcutSoldier(ctx, lerp(1480, 1160, u), 790, -1, 'march', 'enemies', 1.55, t * 5.2 + 1.2);
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(1280, 790);
      ctx.lineTo(1280, 260);
      ctx.stroke();
      drawWavingFlag(ctx, 'enemies', 'national', 1278, 266, 200, 130, t * 3.4 + 0.8, -1);
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(960, 790);
      ctx.lineTo(1920, 790);
      ctx.stroke();
      ctx.fillStyle = WOODCUT_PAPER;
      ctx.font = '700 28px "Microsoft YaHei", serif';
      ctx.textAlign = 'right';
      ctx.fillText('东岸 · 赤铁高地', 1838, 130);
      ctx.restore();

      // Coarse jagged white woodcut gouge dividing the diptych
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 10;
      ctx.beginPath();
      for (let y = 0; y <= 1080; y += 36) {
        const dx = (hash(y * 0.13) - 0.5) * 14;
        if (y === 0) ctx.moveTo(960 + dx, y);
        else ctx.lineTo(960 + dx, y);
      }
      ctx.stroke();
      this.drawWoodcutRain(ctx, t, 60, 0.25);
    } else {
      // 41.5–49.5s: Unified wide panorama — opposing columns trudging into the scarred valley under both flags
      const panU = easeInOut((t - 41.5) / 8.0);
      // Faint backlit horizon haze
      const hor = ctx.createLinearGradient(0, 280, 0, 760);
      hor.addColorStop(0, 'rgba(232, 223, 202, 0.05)');
      hor.addColorStop(0.55, 'rgba(232, 223, 202, 0.28)');
      hor.addColorStop(1, 'rgba(23, 19, 15, 0.96)');
      ctx.fillStyle = hor;
      ctx.fillRect(0, 280, 1920, 480);

      // Sweeping opposing trench ridges carved in crisp white
      ctx.fillStyle = WOODCUT_INK;
      ctx.beginPath();
      ctx.moveTo(0, 1080);
      ctx.lineTo(0, 620);
      ctx.quadraticCurveTo(420, 580, 820, 720);
      ctx.quadraticCurveTo(960, 765, 1100, 720);
      ctx.quadraticCurveTo(1500, 580, 1920, 620);
      ctx.lineTo(1920, 1080);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 4.5;
      ctx.stroke();

      // Columns of silhouettes marching toward each other across mud
      for (let i = 0; i < 6; i++) {
        const ax = 120 + i * 112 + panU * 145;
        const ay = 626 + Math.pow(ax / 920, 2) * 72;
        this.drawWoodcutSoldier(ctx, ax, ay, 1, 'march', 'allies', 0.95, t * 4.8 + i * 0.9);
      }
      for (let i = 0; i < 6; i++) {
        const ex = 1800 - i * 112 - panU * 145;
        const ey = 626 + Math.pow((1920 - ex) / 920, 2) * 72;
        this.drawWoodcutSoldier(ctx, ex, ey, -1, 'march', 'enemies', 0.95, t * 4.8 + i * 1.1);
      }

      // Opposing war flags facing off over the cratered valley
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(300, 635);
      ctx.lineTo(300, 340);
      ctx.moveTo(1620, 635);
      ctx.lineTo(1620, 340);
      ctx.stroke();
      drawWavingFlag(ctx, 'allies', 'war', 302, 345, 180, 102, t * 3.8, 1);
      drawWavingFlag(ctx, 'enemies', 'war', 1618, 345, 180, 102, t * 4.0 + 0.6, -1);

      this.drawWoodcutRain(ctx, t, 96, 0.36);
    }
  }

  /**
   * 49.5–62.0s: Act IV — December 19th. Swaying parachute illumination flare above wooden crosses
   * and the blank memorial dossier card hinting at the shared death date (2026.12.19).
   */
  private renderDawnAttackAct(ctx: CanvasRenderingContext2D, t: number): void {
    const lt = t - 49.5; // 0..12.5s
    ctx.fillStyle = WOODCUT_INK;
    ctx.fillRect(0, 0, 1920, 1080);

    // Swaying illumination flare hanging high over silent no-man's-land
    const sway = Math.sin(t * 1.2) * 28;
    const fx = 960 + sway;
    const fy = lerp(140, 290, clamp(lt / 11, 0, 1));
    const cone = ctx.createRadialGradient(fx, fy, 12, fx, fy + 240, 860);
    cone.addColorStop(0, 'rgba(232, 223, 202, 0.85)');
    cone.addColorStop(0.22, 'rgba(232, 223, 202, 0.34)');
    cone.addColorStop(1, 'rgba(23, 19, 15, 0)');
    ctx.fillStyle = cone;
    ctx.fillRect(0, 0, 1920, 1080);

    // Silk canopy + core
    ctx.strokeStyle = WOODCUT_PAPER;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(fx, fy - 48, 34, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(fx - 34, fy - 48);
    ctx.lineTo(fx, fy);
    ctx.moveTo(fx + 34, fy - 48);
    ctx.lineTo(fx, fy);
    ctx.stroke();
    ctx.fillStyle = '#fff9ea';
    ctx.beginPath();
    ctx.arc(fx, fy, 10, 0, Math.PI * 2);
    ctx.fill();

    // Horizon line & distant wooden stakes / crosses in stark white rim
    ctx.strokeStyle = WOODCUT_PAPER;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(0, 810);
    ctx.quadraticCurveTo(960, 770, 1920, 810);
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const cx = 180 + i * 142;
      const ch = 46 + (i % 3) * 18;
      ctx.beginPath();
      ctx.moveTo(cx, 800);
      ctx.lineTo(cx, 800 - ch);
      ctx.moveTo(cx - 14, 800 - ch * 0.68);
      ctx.lineTo(cx + 14, 800 - ch * 0.68);
      ctx.stroke();
    }

    // Fading blank memorial file card (2026.12.19) with names whispering past
    const cardA = fadeWindow(t, 50.8, 57.6, 1.1, 1.1);
    if (cardA > 0.01) {
      ctx.save();
      ctx.globalAlpha = cardA;
      ctx.fillStyle = 'rgba(232, 223, 202, 0.94)';
      ctx.strokeStyle = WOODCUT_INK;
      ctx.lineWidth = 4;
      ctx.fillRect(620, 360, 680, 290);
      ctx.strokeRect(620, 360, 680, 290);

      const sampleNames = ['陈明轩', '林志远', '周建国', '宋雨泽', '______'];
      const nameIdx = Math.min(sampleNames.length - 1, Math.floor(Math.max(0, t - 51.4) / 1.1));
      ctx.fillStyle = WOODCUT_INK;
      ctx.font = '800 58px "Microsoft YaHei", serif';
      ctx.textAlign = 'center';
      ctx.fillText(sampleNames[nameIdx], 960, 474);
      ctx.fillStyle = '#5c4b3a';
      ctx.fillRect(790, 504, 340, 2.5);
      ctx.font = '600 28px "Microsoft YaHei", serif';
      ctx.fillText('????.??.??  —  2026.12.19', 960, 566);
      ctx.fillStyle = '#7e2a28';
      ctx.font = '700 18px "Microsoft YaHei", sans-serif';
      ctx.fillText('青原第一营 · 待补录', 960, 616);
      ctx.restore();
    }

    // Final thesis card (57.2..61.8s)
    const endA = fadeWindow(t, 57.2, 61.6, 0.9, 1.0);
    if (endA > 0.01) {
      ctx.save();
      ctx.globalAlpha = endA;
      ctx.fillStyle = WOODCUT_PAPER;
      ctx.textAlign = 'center';
      ctx.font = '700 44px "Microsoft YaHei", serif';
      ctx.fillText('战争不是从某个人想杀另一个人开始的', 960, 468);
      ctx.fillStyle = FACTION_META.allies.gold;
      ctx.font = '700 32px "Microsoft YaHei", serif';
      ctx.fillText('你只是这片泥泞里，最普通的一员。', 960, 540);
      ctx.restore();
    }

    this.drawWoodcutRain(ctx, t, 64, 0.28);
  }

  private drawWoodcutSoldier(
    ctx: CanvasRenderingContext2D,
    x: number,
    footY: number,
    facing: 1 | -1,
    pose: 'guard' | 'aim' | 'march' | 'elder',
    faction: 'allies' | 'enemies',
    scale: number,
    phase = 0
  ): void {
    ctx.save();
    try {
      ctx.translate(x, footY);
      ctx.scale(facing * scale, scale);
      const stride = pose === 'march' ? Math.sin(phase) * 14 : 0;

      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.fillStyle = WOODCUT_INK;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Thick white woodcut rim stroke + solid black inner silhouette (signature Kollwitz look)
      const strokeLimbs = (col: string, lw: number) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        // Legs
        ctx.moveTo(0, -34);
        ctx.lineTo(-stride - 6, 0);
        ctx.moveTo(0, -34);
        ctx.lineTo(stride + 6, 0);
        // Spine
        ctx.moveTo(0, -34);
        ctx.lineTo(pose === 'elder' ? -2 : 4, -76);
        // Arms / rifle
        if (pose === 'aim') {
          ctx.moveTo(3, -68);
          ctx.lineTo(28, -62);
          ctx.moveTo(2, -68);
          ctx.lineTo(14, -60);
        } else if (pose === 'elder') {
          ctx.moveTo(-2, -66);
          ctx.lineTo(18, -88);
        } else {
          ctx.moveTo(3, -66);
          ctx.lineTo(16, -48);
          ctx.moveTo(-1, -66);
          ctx.lineTo(-10, -48);
        }
        ctx.stroke();
      };

      strokeLimbs(WOODCUT_PAPER, 11.5);
      strokeLimbs(WOODCUT_INK, 6.2);

      // Rifle silhouette
      if (pose !== 'elder') {
        ctx.strokeStyle = WOODCUT_PAPER;
        ctx.lineWidth = 5;
        ctx.beginPath();
        if (pose === 'aim') {
          ctx.moveTo(6, -62);
          ctx.lineTo(52, -64);
        } else {
          ctx.moveTo(-6, -44);
          ctx.lineTo(22, -96);
        }
        ctx.stroke();
        ctx.strokeStyle = WOODCUT_INK;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }

      // Head & iconic faction steel helmet (spot tint subtly on enemies/allies)
      ctx.fillStyle = WOODCUT_INK;
      ctx.strokeStyle = WOODCUT_PAPER;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pose === 'elder' ? -2 : 5, -88, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (pose !== 'elder') {
        ctx.fillStyle = faction === 'allies' ? FACTION_META.allies.olive : FACTION_META.enemies.crimson;
        ctx.beginPath();
        if (faction === 'allies') {
          ctx.arc(5, -90, 13.5, Math.PI * 1.05, -Math.PI * 0.05);
        } else {
          ctx.moveTo(-9, -86);
          ctx.lineTo(-5, -101);
          ctx.lineTo(14, -101);
          ctx.lineTo(18, -86);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = WOODCUT_PAPER;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  }

  private drawWoodcutRain(ctx: CanvasRenderingContext2D, t: number, count: number, alpha: number): void {
    ctx.save();
    try {
      ctx.strokeStyle = `rgba(232, 223, 202, ${alpha})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const speed = 720 + hash(i * 5.7) * 420;
        const x = ((hash(i * 11.3) * 2300 - t * 220) % 2300 + 2300) % 2300 - 180;
        const y = ((hash(i * 7.9) * 1400 + t * speed) % 1400) - 160;
        ctx.moveTo(x, y);
        ctx.lineTo(x - 16, y + 48 + hash(i) * 24);
      }
      ctx.stroke();
    } finally {
      ctx.restore();
    }
  }

  private drawGlobalFinish(ctx: CanvasRenderingContext2D, t: number, w: number, h: number): void {
    // Overlay subtle woodcut grain during O3 acts (21s+)
    if (t >= 20.8 && this.woodcutGrainTile) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(this.woodcutGrainTile, 0, 0, w, h);
      ctx.restore();
    }
    // Gentle ~20% vignette tying archival scrapbook and expressionist woodcut together
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, h * 0.34, w * 0.5, h * 0.5, w * 0.74);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, t < 20.8 ? 'rgba(28, 18, 10, 0.36)' : 'rgba(10, 8, 6, 0.44)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  private drawSubtitles(
    ctx: CanvasRenderingContext2D,
    t: number,
    w: number,
    h: number,
    scale: number,
    hasControls: boolean
  ): void {
    const cues: Array<[number, number, string]> = [
      [5.0, 9.2, '灰石河谷隔开了两个国家——西岸是青原共和国，东岸是赤铁联邦。'],
      [9.4, 13.3, '2026年秋，严寒与矿脉枯竭席卷东岸；西岸以国防为由，冻结了过境煤粮通道。'],
      [13.5, 17.5, '三次谈判接连决裂。铁丝网在一夜之间，拉遍了整条界河。'],
      [21.6, 25.7, '12月14日夜，大雾锁住灰石老桥。一队迷路的补给车误触了对岸的警戒线。'],
      [26.2, 30.8, '惊慌中的第一声走火，被两岸哨所同时误判为偷袭。'],
      [31.0, 34.3, '重炮砸塌了老桥北翼。退路，在这一夜彻底断绝。'],
      [35.2, 41.2, '72小时内，两国先后下达总动员。榆树村与东岸高地的灯火，整夜未熄。'],
      [41.8, 48.8, '三天前还共用一座桥的两岸青年，被冷雨与命令推进了同一片泥沼。'],
      [50.2, 56.6, '2026年12月19日，灰石总攻打响。阵亡名册上的姓名，还空着。'],
    ];

    const hit = cues.find(([s, e]) => t >= s && t <= e);
    if (!hit) return;
    const alpha = fadeWindow(t, hit[0], hit[1], 0.45, 0.55);
    if (alpha <= 0.01) return;

    const fontPx = Math.max(14, Math.round(28 * Math.max(0.54, scale)));
    const maxTextW = Math.max(220, w - 72);
    ctx.save();
    try {
      ctx.globalAlpha = alpha;
      ctx.font = `600 ${fontPx}px "Microsoft YaHei", "PingFang SC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Smart line wrap so long Chinese lines never clip past narrow viewports
      const text = hit[2];
      const lines: string[] = [];
      if (ctx.measureText(text).width <= maxTextW) {
        lines.push(text);
      } else {
        const splitIdx = text.search(/[。；——]/);
        if (splitIdx > 4 && splitIdx < text.length - 3) {
          lines.push(text.slice(0, splitIdx + 1));
          lines.push(text.slice(splitIdx + 1));
        } else {
          const mid = Math.floor(text.length * 0.5);
          lines.push(text.slice(0, mid));
          lines.push(text.slice(mid));
        }
      }

      const lineH = Math.round(fontPx * 1.38);
      let widest = 0;
      for (const ln of lines) widest = Math.max(widest, ctx.measureText(ln).width);
      const padX = Math.max(16, Math.round(24 * Math.max(0.65, scale)));
      const padY = Math.max(8, Math.round(12 * Math.max(0.65, scale)));
      const boxH = lines.length * lineH + padY * 2;
      const safeBottom = hasControls ? Math.max(80, Math.round(92 * Math.max(0.85, scale))) : Math.max(46, Math.round(68 * scale));
      const boxY = h - safeBottom - boxH;

      ctx.fillStyle = 'rgba(18, 14, 11, 0.78)';
      ctx.beginPath();
      ctx.roundRect(w * 0.5 - widest * 0.5 - padX, boxY, widest + padX * 2, boxH, 6);
      ctx.fill();

      ctx.fillStyle = '#f2e8cf';
      for (let i = 0; i < lines.length; i++) {
        ctx.fillText(lines[i], w * 0.5, boxY + padY + lineH * (i + 0.5));
      }
    } finally {
      ctx.restore();
    }
  }
}

export function getPrologueActLabel(t: number): string {
  const act = PROLOGUE_ACTS.find((a) => t >= a.start && t < a.end) ?? PROLOGUE_ACTS[PROLOGUE_ACTS.length - 1];
  return act.label;
}
