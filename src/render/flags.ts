import type { Faction, PlayerNation } from '../core/types';

/**
 * Maps internal simulation faction ('allies' = advancing player side, 'enemies' = defending side)
 * onto visual national identity so the unlockable Red-Iron mirror campaign cleanly swaps flags,
 * uniforms, hulls, and labels without inverting terrain or physics direction.
 */
export function resolveVisualFaction(simFaction: Faction, playerNation: PlayerNation = 'qingyuan'): Faction {
  if (playerNation !== 'rediron') return simFaction;
  return simFaction === 'allies' ? 'enemies' : 'allies';
}

export function getNationMeta(simFaction: Faction, playerNation: PlayerNation = 'qingyuan') {
  return FACTION_META[resolveVisualFaction(simFaction, playerNation)];
}

export const FACTION_META = {
  allies: {
    name: '青原共和国',
    shortName: '青原',
    english: 'REPUBLIC OF QINGYUAN',
    mist: '#465359',
    olive: '#4a5b3b',
    ironTeal: '#2e3b38',
    gold: '#d4b15e',
    warGreen: '#3c4a31',
    ink: '#17130f',
    cream: '#e6dcc4',
  },
  enemies: {
    name: '赤铁联邦',
    shortName: '赤铁',
    english: 'RED-IRON FEDERATION',
    charcoal: '#2a2829',
    crimson: '#7e2a28',
    warCrimson: '#6f2321',
    bone: '#c9c2b4',
    ironEdge: '#1a1819',
  },
} as const;

/**
 * Draws the National Flag of the Republic of Qingyuan (3:2 ratio recommended):
 * Cold mist-grey / mud olive / dark iron-teal horizontal bands,
 * wheat-gold hoist stripe, and bronze-gold ring framing bridge arch + wheat stalks.
 */
export function drawQingyuanNationalFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  border = true
): void {
  const c = FACTION_META.allies;
  ctx.save();
  try {
    const bandH = h / 3;
    ctx.fillStyle = c.mist;
    ctx.fillRect(x, y, w, bandH + 0.5);
    ctx.fillStyle = c.olive;
    ctx.fillRect(x, y + bandH, w, bandH + 0.5);
    ctx.fillStyle = c.ironTeal;
    ctx.fillRect(x, y + bandH * 2, w, bandH + 0.5);

    // Narrow wheat-gold vertical hoist bar
    const hoistW = Math.max(1.8, w * 0.11);
    ctx.fillStyle = c.gold;
    ctx.fillRect(x, y, hoistW, h);

    // Subtle dark hairline separating hoist stripe
    ctx.fillStyle = 'rgba(23, 19, 15, 0.45)';
    ctx.fillRect(x + hoistW, y, Math.max(0.6, w * 0.012), h);

    // Center-left bronze-gold emblem: circular ring + Greystone bridge arch + paired wheat ears
    const cx = x + hoistW + (w - hoistW) * 0.44;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.24;

    // Outer emblem backing disc for strong readability over stripe seams
    ctx.fillStyle = 'rgba(30, 38, 34, 0.78)';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    ctx.fill();

    // Outer wheat-gold ring
    ctx.strokeStyle = c.gold;
    ctx.lineWidth = Math.max(1.0, r * 0.16);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    // Stone bridge arch silhouette inside ring
    ctx.fillStyle = c.gold;
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.62, cy + r * 0.26);
    ctx.lineTo(cx + r * 0.62, cy + r * 0.26);
    ctx.lineTo(cx + r * 0.62, cy - r * 0.04);
    ctx.lineTo(cx - r * 0.62, cy - r * 0.04);
    ctx.closePath();
    ctx.fill();

    // Arch cutout
    ctx.fillStyle = '#25312d';
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.34, r * 0.32, Math.PI, 0);
    ctx.closePath();
    ctx.fill();

    // Rising twin wheat stalks above the bridge
    if (r >= 6) {
      ctx.strokeStyle = c.gold;
      ctx.lineWidth = Math.max(0.8, r * 0.1);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.04);
      ctx.quadraticCurveTo(cx - r * 0.34, cy - r * 0.3, cx - r * 0.28, cy - r * 0.66);
      ctx.moveTo(cx, cy - r * 0.04);
      ctx.quadraticCurveTo(cx + r * 0.34, cy - r * 0.3, cx + r * 0.28, cy - r * 0.66);
      ctx.stroke();
      for (const side of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
          ctx.beginPath();
          ctx.ellipse(
            cx + side * (r * (0.24 + k * 0.06)),
            cy - r * (0.34 + k * 0.2),
            Math.max(0.8, r * 0.09),
            Math.max(1.2, r * 0.17),
            side * 0.48,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = c.gold;
          ctx.fill();
        }
      }
      // Subtle horizon river ripples beneath arch
      ctx.strokeStyle = 'rgba(212, 177, 94, 0.72)';
      ctx.lineWidth = Math.max(0.6, r * 0.07);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.46, cy + r * 0.48);
      ctx.lineTo(cx + r * 0.46, cy + r * 0.48);
      ctx.moveTo(cx - r * 0.28, cy + r * 0.64);
      ctx.lineTo(cx + r * 0.28, cy + r * 0.64);
      ctx.stroke();
    } else {
      ctx.fillStyle = c.gold;
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.32, Math.max(1, r * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }

    if (border) {
      ctx.strokeStyle = 'rgba(23, 19, 15, 0.75)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, h);
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Draws the National Flag of the Red-Iron Federation (3:2 ratio recommended):
 * Dark iron charcoal field, slightly elevated crimson band edged in bone-white hairlines,
 * and bone-white geometric iron cross-gear emblem (seamlessly matches Enemy HQ insignia).
 */
export function drawRedIronNationalFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  border = true
): void {
  const c = FACTION_META.enemies;
  ctx.save();
  try {
    ctx.fillStyle = c.charcoal;
    ctx.fillRect(x, y, w, h);

    // Slightly above-center heavy crimson band
    const bandY = y + h * 0.26;
    const bandH = h * 0.4;
    const trimH = Math.max(0.9, h * 0.045);

    ctx.fillStyle = c.bone;
    ctx.fillRect(x, bandY - trimH, w, trimH + 0.3);
    ctx.fillRect(x, bandY + bandH - 0.3, w, trimH);

    ctx.fillStyle = c.crimson;
    ctx.fillRect(x, bandY, w, bandH);

    // Left-of-center bone-white geometric iron cross + forge ring
    const cx = x + w * 0.34;
    const cy = bandY + bandH * 0.5;
    const r = Math.min(w * 0.16, bandH * 0.44);

    if (r >= 5) {
      ctx.strokeStyle = c.charcoal;
      ctx.lineWidth = Math.max(0.9, r * 0.16);
      ctx.fillStyle = c.crimson;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Iron cog ticks around emblem
      ctx.fillStyle = c.bone;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        ctx.save();
        ctx.translate(cx + Math.cos(ang) * r * 0.9, cy + Math.sin(ang) * r * 0.9);
        ctx.rotate(ang);
        ctx.fillRect(-r * 0.14, -r * 0.14, r * 0.28, r * 0.28);
        ctx.restore();
      }
    }

    // Core bone-white forged cross (exact heritage match with enemy HQ wall emblem)
    const armL = r * 0.85;
    const armT = Math.max(1.4, r * 0.32);
    ctx.fillStyle = c.bone;
    ctx.fillRect(cx - armT * 0.5, cy - armL, armT, armL * 2);
    ctx.fillRect(cx - armL * 0.88, cy - armT * 0.5, armL * 1.76, armT);
    ctx.fillStyle = c.charcoal;
    ctx.fillRect(cx - armT * 0.18, cy - armT * 0.18, armT * 0.36, armT * 0.36);

    if (border) {
      ctx.strokeStyle = 'rgba(15, 13, 14, 0.8)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, h);
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Draws the swallow-tail Qingyuan War Flag (军旗) with valley chevrons & crossed rifles/helmet.
 */
export function drawQingyuanWarFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const c = FACTION_META.allies;
  ctx.save();
  try {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w * 0.78, y + h * 0.5);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = c.warGreen;
    ctx.fill();
    ctx.strokeStyle = c.gold;
    ctx.lineWidth = Math.max(1.0, Math.min(w, h) * 0.045);
    ctx.stroke();

    // Twin valley chevron stripes
    ctx.strokeStyle = 'rgba(212, 177, 94, 0.55)';
    ctx.lineWidth = Math.max(0.8, h * 0.055);
    ctx.beginPath();
    ctx.moveTo(x + w * 0.08, y + h * 0.78);
    ctx.lineTo(x + w * 0.28, y + h * 0.52);
    ctx.lineTo(x + w * 0.48, y + h * 0.78);
    ctx.stroke();

    // Crossed rifle silhouettes & steel dome helmet emblem
    const cx = x + w * 0.36;
    const cy = y + h * 0.44;
    const r = Math.min(w, h) * 0.26;
    ctx.strokeStyle = c.cream;
    ctx.lineWidth = Math.max(0.9, r * 0.14);
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.9, cy + r * 0.55);
    ctx.lineTo(cx + r * 0.9, cy - r * 0.55);
    ctx.moveTo(cx - r * 0.9, cy - r * 0.55);
    ctx.lineTo(cx + r * 0.9, cy + r * 0.55);
    ctx.stroke();

    ctx.fillStyle = c.gold;
    ctx.beginPath();
    ctx.arc(cx, cy - r * 0.1, r * 0.52, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

/**
 * Draws the pointed Red-Iron War Flag (军旗) with iron-tooth border & forged hammer-cross emblem.
 */
export function drawRedIronWarFlag(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const c = FACTION_META.enemies;
  ctx.save();
  try {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y + h * 0.5);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fillStyle = c.warCrimson;
    ctx.fill();
    ctx.strokeStyle = c.ironEdge;
    ctx.lineWidth = Math.max(1.2, Math.min(w, h) * 0.06);
    ctx.stroke();

    // Inner bone-white triangle trim
    ctx.strokeStyle = 'rgba(201, 194, 180, 0.52)';
    ctx.lineWidth = Math.max(0.7, Math.min(w, h) * 0.03);
    ctx.beginPath();
    ctx.moveTo(x + w * 0.08, y + h * 0.14);
    ctx.lineTo(x + w * 0.8, y + h * 0.5);
    ctx.lineTo(x + w * 0.08, y + h * 0.86);
    ctx.closePath();
    ctx.stroke();

    // Forged hammer-cross inside iron ring
    const cx = x + w * 0.3;
    const cy = y + h * 0.5;
    const r = Math.min(w, h) * 0.22;
    ctx.strokeStyle = c.charcoal;
    ctx.lineWidth = Math.max(0.8, r * 0.18);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = c.bone;
    ctx.fillRect(cx - r * 0.16, cy - r * 0.68, r * 0.32, r * 1.36);
    ctx.fillRect(cx - r * 0.6, cy - r * 0.18, r * 1.2, r * 0.36);
  } finally {
    ctx.restore();
  }
}

/**
 * Renders a smoothly rippling cloth flag attached to a pole using vertical sine-wave strips.
 */
export function drawWavingFlag(
  ctx: CanvasRenderingContext2D,
  faction: Faction,
  kind: 'national' | 'war',
  poleX: number,
  topY: number,
  w: number,
  h: number,
  wavePhase: number,
  dir: 1 | -1 = 1
): void {
  if (w <= 0 || h <= 0) return;
  const strips = Math.max(5, Math.min(10, Math.round(w / 5)));
  const sw = w / strips;
  ctx.save();
  try {
    ctx.translate(poleX, topY);
    if (dir === -1) ctx.scale(-1, 1);

    for (let i = 0; i < strips; i++) {
      const u0 = i / strips;
      const u1 = (i + 1) / strips;
      const dy0 = Math.sin(wavePhase - u0 * 4.4) * (h * 0.12) * u0;
      const dy1 = Math.sin(wavePhase - u1 * 4.4) * (h * 0.12) * u1;
      const shade = Math.cos(wavePhase - u0 * 4.4) * 0.11 * u0;
      const sx0 = i * sw;
      const sx1 = (i + 1) * sw + 0.6;

      ctx.save();
      try {
        ctx.beginPath();
        if (kind === 'war' && faction === 'enemies') {
          const h0 = h * (1 - u0);
          const h1 = h * (1 - u1);
          const mid = h * 0.5;
          ctx.moveTo(sx0, mid - h0 * 0.5 + dy0);
          ctx.lineTo(sx1, mid - h1 * 0.5 + dy1);
          ctx.lineTo(sx1, mid + h1 * 0.5 + dy1);
          ctx.lineTo(sx0, mid + h0 * 0.5 + dy0);
        } else {
          ctx.moveTo(sx0, dy0);
          ctx.lineTo(sx1, dy1);
          ctx.lineTo(sx1, h + dy1);
          ctx.lineTo(sx0, h + dy0);
        }
        ctx.closePath();
        ctx.clip();

        ctx.translate(0, (dy0 + dy1) * 0.5);
        if (kind === 'national') {
          if (faction === 'allies') drawQingyuanNationalFlag(ctx, 0, 0, w, h, true);
          else drawRedIronNationalFlag(ctx, 0, 0, w, h, true);
        } else {
          if (faction === 'allies') drawQingyuanWarFlag(ctx, 0, 0, w, h);
          else drawRedIronWarFlag(ctx, 0, 0, w, h);
        }
        if (shade > 0.01) {
          ctx.fillStyle = `rgba(255, 248, 224, ${shade})`;
          ctx.fillRect(sx0, 0, sx1 - sx0, h);
        } else if (shade < -0.01) {
          ctx.fillStyle = `rgba(10, 8, 6, ${-shade * 1.4})`;
          ctx.fillRect(sx0, 0, sx1 - sx0, h);
        }
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Compact vehicle/bunker stencil emblem decal (matches faction national heraldry).
 */
export function drawFactionEmblem(
  ctx: CanvasRenderingContext2D,
  faction: Faction,
  cx: number,
  cy: number,
  size: number
): void {
  ctx.save();
  try {
    if (faction === 'allies') {
      const c = FACTION_META.allies;
      ctx.fillStyle = 'rgba(28, 36, 30, 0.72)';
      ctx.beginPath();
      ctx.arc(cx, cy, size, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c.gold;
      ctx.lineWidth = Math.max(1, size * 0.16);
      ctx.stroke();
      ctx.fillStyle = c.gold;
      ctx.fillRect(cx - size * 0.58, cy - size * 0.05, size * 1.16, size * 0.24);
      ctx.fillStyle = '#24302a';
      ctx.beginPath();
      ctx.arc(cx, cy + size * 0.28, size * 0.3, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = c.gold;
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.34, size * 0.18, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const c = FACTION_META.enemies;
      ctx.fillStyle = c.crimson;
      ctx.strokeStyle = c.charcoal;
      ctx.lineWidth = Math.max(0.8, size * 0.12);
      ctx.fillRect(cx - size, cy - size * 0.72, size * 2, size * 1.44);
      ctx.strokeRect(cx - size, cy - size * 0.72, size * 2, size * 1.44);
      ctx.fillStyle = c.bone;
      ctx.fillRect(cx - size * 0.16, cy - size * 0.52, size * 0.32, size * 1.04);
      ctx.fillRect(cx - size * 0.52, cy - size * 0.16, size * 1.04, size * 0.32);
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Crisp inline SVG national flag icons for the HUD frontline strip.
 */
export function getNationalFlagSvg(faction: Faction, width = 20, height = 13): string {
  if (faction === 'allies') {
    const c = FACTION_META.allies;
    return `<svg viewBox="0 0 30 20" width="${width}" height="${height}" aria-label="${c.name}" style="display:block;border:1px solid rgba(255,244,210,0.35);border-radius:1px;flex-shrink:0">
      <rect width="30" height="7" fill="${c.mist}"/>
      <rect y="6.6" width="30" height="7" fill="${c.olive}"/>
      <rect y="13.2" width="30" height="6.8" fill="${c.ironTeal}"/>
      <rect width="3.6" height="20" fill="${c.gold}"/>
      <circle cx="15" cy="10" r="4.8" fill="rgba(30,38,34,0.82)" stroke="${c.gold}" stroke-width="1"/>
      <rect x="12" y="10.2" width="6" height="1.5" fill="${c.gold}"/>
      <circle cx="15" cy="7.9" r="1.2" fill="${c.gold}"/>
    </svg>`;
  }
  const c = FACTION_META.enemies;
  return `<svg viewBox="0 0 30 20" width="${width}" height="${height}" aria-label="${c.name}" style="display:block;border:1px solid rgba(255,214,204,0.32);border-radius:1px;flex-shrink:0">
    <rect width="30" height="20" fill="${c.charcoal}"/>
    <rect y="4.2" width="30" height="9.8" fill="${c.bone}"/>
    <rect y="5.1" width="30" height="8" fill="${c.crimson}"/>
    <circle cx="10.5" cy="9.1" r="3.4" fill="${c.crimson}" stroke="${c.charcoal}" stroke-width="0.9"/>
    <rect x="9.7" y="6.5" width="1.6" height="5.2" fill="${c.bone}"/>
    <rect x="8.1" y="8.3" width="4.8" height="1.6" fill="${c.bone}"/>
  </svg>`;
}
