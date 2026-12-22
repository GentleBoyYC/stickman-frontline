import { WEAPON_SPECS } from '../core/constants';
import { clamp } from '../core/math';
import type { PlayerInputState, Soldier } from '../core/types';
import type { WorldSimulation } from '../simulation/worldSim';
import { resolveVisualFaction } from './flags';
import { getMapTheme } from './mapThemes';
import { getCachedRadialGradient } from './textures';

export class PostFxRenderer {
  private filmGrainTile: HTMLCanvasElement | null = null;
  private filmGrainCache = new WeakMap<CanvasRenderingContext2D, CanvasPattern | null>();

  private getFilmGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
    if (typeof document === 'undefined') return null;
    if (!this.filmGrainTile) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      if (g) {
        for (let i = 0; i < 420; i++) {
          const x = (Math.sin(i * 127.1) * 43758.5453) % 1;
          const y = (Math.sin(i * 311.7) * 43758.5453) % 1;
          const px = Math.abs(x) * 128;
          const py = Math.abs(y) * 128;
          g.fillStyle = i % 2 === 0 ? 'rgba(220, 232, 238, 0.06)' : 'rgba(6, 10, 12, 0.08)';
          g.fillRect(px, py, 1.4, 1.4);
        }
      }
      this.filmGrainTile = c;
    }
    let pat = this.filmGrainCache.get(ctx);
    if (pat === undefined) {
      pat = ctx.createPattern(this.filmGrainTile, 'repeat');
      this.filmGrainCache.set(ctx, pat);
    }
    return pat;
  }

  public draw(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    player: Soldier | undefined,
    input: PlayerInputState,
    w: number,
    h: number,
    isTitleMode: boolean,
    lastErrorSummary: string
  ): void {
    // Cinematic vignette + subtle peripheral suppression tunnel when enemy rounds snap overhead
    const theme = getMapTheme(sim.mapTheme);
    const safeW = Math.max(10, Number.isFinite(w) ? w : 1280);
    const safeH = Math.max(10, Number.isFinite(h) ? h : 720);
    const supp = player && Number.isFinite(player.suppression) ? clamp(player.suppression, 0, 1) : 0;
    const qSupp = Math.round(supp * 20);
    const vigInner = Math.max(1, safeH * clamp(0.3 - (qSupp / 20) * 0.1, 0.16, 0.3));
    const vigOuter = Math.max(vigInner + 1, safeW * 0.72);
    const vigOuterAlpha = clamp(0.56 + (qSupp / 20) * 0.26, 0.56, 0.84);
    const [vr, vg, vb] = theme.postFx.vignetteRgb;
    const vig = getCachedRadialGradient(
      ctx,
      `vig:${theme.id}:${Math.round(safeW)}:${Math.round(safeH)}:${qSupp}`,
      safeW * 0.5,
      safeH * 0.5,
      vigInner,
      safeW * 0.5,
      safeH * 0.5,
      vigOuter,
      [
        [0, 'rgba(0,0,0,0)'],
        [1, `rgba(${vr},${vg},${vb},${vigOuterAlpha})`],
      ]
    );
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, safeW, safeH);

    // Subtle BF1 35mm film grain pass (cached 128px tile; skipped in smooth quality mode for 60fps!)
    if (sim.settings.quality !== 'smooth') {
      const grainPat = this.getFilmGrainPattern(ctx);
      if (grainPat) {
        ctx.save();
        try {
          ctx.globalAlpha = theme.postFx.grainAlpha;
          ctx.fillStyle = grainPat;
          ctx.fillRect(0, 0, safeW, safeH);
        } finally {
          ctx.restore();
        }
      }
    }

    const flash = Number.isFinite(sim.flashAlpha) ? clamp(sim.flashAlpha, 0, 0.28) : 0;
    if (flash > 0.01) {
      const [fr, fg, fb] = theme.postFx.flashRgb;
      ctx.fillStyle = `rgba(${fr}, ${fg}, ${fb}, ${flash})`;
      ctx.fillRect(0, 0, safeW, safeH);
    }

    // Subtle dark mud droplets & streaks sliding slowly down screen edges after close explosions
    if (!isTitleMode && sim.settings.quality !== 'smooth' && sim.mudSplats.length > 0) {
      ctx.save();
      for (const spl of sim.mudSplats) {
        const a = clamp(spl.life / spl.maxLife, 0, 1) * 0.42;
        ctx.fillStyle = `rgba(42, 32, 22, ${a})`;
        const sx = spl.xNorm * w;
        const sy = spl.yNorm * h;
        ctx.beginPath();
        ctx.ellipse(sx, sy, spl.r, spl.r * 1.25, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Player injury & bleeding pulse (+ dramatic fading tunnel vision during critical blood loss / collapse!)
    if (player && (player.bleedRate > 0 || player.hp < 45 || player.blood < 32 || (player.bleedCollapseTimer ?? 0) > 0)) {
      const intensity = clamp(
        (1 - player.hp / player.maxHp) * 0.38 + (player.bleedRate > 0 ? 0.16 : 0),
        0,
        0.52
      );
      const pulse = 0.75 + 0.25 * Math.sin(sim.time * 7);
      const qBlood = Math.round(clamp(intensity * pulse, 0, 0.52) * 20);
      const bloodGrad = getCachedRadialGradient(
        ctx,
        `bld:${Math.round(safeW)}:${Math.round(safeH)}:${qBlood}`,
        safeW * 0.5,
        safeH * 0.5,
        Math.max(1, safeH * 0.25),
        safeW * 0.5,
        safeH * 0.5,
        Math.max(2, safeW * 0.65),
        [
          [0, 'rgba(130, 8, 12, 0)'],
          [1, `rgba(145, 10, 16, ${qBlood / 20})`],
        ]
      );
      ctx.fillStyle = bloodGrad;
      ctx.fillRect(0, 0, safeW, safeH);

      if (player.blood < 32 || (player.bleedCollapseTimer ?? 0) > 0) {
        const collapseT =
          (player.bleedCollapseTimer ?? 0) > 0
            ? 1 - clamp((player.bleedCollapseTimer ?? 0) / 1.25, 0, 1)
            : clamp((32 - player.blood) / 32, 0, 0.7);
        const beat = 0.85 + 0.15 * Math.sin(sim.time * (player.blood < 15 ? 4.2 : 6.2));
        const qCol = Math.round(collapseT * 16);
        const qBeat = Math.round(beat * 8);
        const outerR = Math.max(2, safeW * 0.64);
        const innerR = clamp(safeH * clamp(0.32 - (qCol / 16) * 0.24, 0.05, 0.32), 1, outerR - 1);
        const blackOut = getCachedRadialGradient(
          ctx,
          `bo:${Math.round(safeW)}:${Math.round(safeH)}:${qCol}:${qBeat}`,
          safeW * 0.5,
          safeH * 0.5,
          innerR,
          safeW * 0.5,
          safeH * 0.5,
          outerR,
          [
            [0, `rgba(10, 6, 8, ${(qCol / 16) * 0.28})`],
            [1, `rgba(4, 4, 6, ${clamp((qCol / 16) * 0.92 * (qBeat / 8), 0, 0.92)})`],
          ]
        );
        ctx.fillStyle = blackOut;
        ctx.fillRect(0, 0, safeW, safeH);
      }
    }

    // Solemn BF1 dimming veil when player dies (never on AI deaths or Victory)
    if (!isTitleMode && !sim.victory && player && !player.alive) {
      const fade = clamp((sim.playerDeathTimer - 0.1) / 1.15, 0, 1);
      ctx.fillStyle = `rgba(6, 7, 9, ${fade * 0.74})`;
      ctx.fillRect(0, 0, w, h);
    }

    // Dynamic Recoil Reticle (shows real bloom & spread dynamically; subtle dot when unarmed!)
    if (!isTitleMode && !sim.victory && player && player.alive) {
      const cx = input.mouseScreenX;
      const cy = input.mouseScreenY;
      const hasWeapon = Boolean(player.slots[player.activeSlot]) || player.operatingNodeId !== null;
      const activeId = player.operatingNodeId !== null ? 'lmg' : (player.slots[player.activeSlot]?.weaponId ?? 'rifle');
      const spec = WEAPON_SPECS[activeId];
      const spreadPx = hasWeapon
        ? clamp((spec.baseSpread + player.recoilBloom + Math.abs(player.recoilAngle) * 0.45) * 185, 6, 48)
        : 0;

      ctx.save();
      if (hasWeapon) {
        ctx.strokeStyle = player.reloading ? 'rgba(220, 130, 70, 0.85)' : 'rgba(242, 232, 200, 0.88)';
        ctx.lineWidth = 1.6;
        const len = 6;
        ctx.beginPath();
        ctx.moveTo(cx - spreadPx - len, cy);
        ctx.lineTo(cx - spreadPx, cy);
        ctx.moveTo(cx + spreadPx, cy);
        ctx.lineTo(cx + spreadPx + len, cy);
        ctx.moveTo(cx, cy - spreadPx - len);
        ctx.lineTo(cx, cy - spreadPx);
        ctx.moveTo(cx, cy + spreadPx);
        ctx.lineTo(cx, cy + spreadPx + len);
        ctx.stroke();
      }

      ctx.fillStyle = hasWeapon ? '#e7cf85' : 'rgba(235, 226, 200, 0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Subtle transient zoom readout badge when user adjusts Ctrl+Wheel or presses [0] to reset
    if (!isTitleMode && sim.zoomHintTimer > 0) {
      const a = clamp(sim.zoomHintTimer / 0.45, 0, 1);
      ctx.save();
      ctx.globalAlpha = a * 0.9;
      ctx.font = '600 12px "Segoe UI", sans-serif';
      const label = Math.abs(sim.cameraZoom - 1) < 0.02 ? '视角已重置 (1.0x)' : `视角 ${sim.cameraZoom.toFixed(2)}x · 按 [0] 重置`;
      const bw = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(14, 17, 20, 0.8)';
      ctx.strokeStyle = 'rgba(225, 195, 125, 0.48)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(w * 0.5 - bw * 0.5, 76, bw, 24, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#efe6cf';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, w * 0.5, 88);
      ctx.restore();
    }

    // Non-intrusive paper slip overlay when reading a leaflet or fallen comrade's letter
    if (!isTitleMode && sim.activeNote) {
      const nt = sim.activeNote;
      const fade = Math.min(clamp(nt.timer / 0.6, 0, 1), clamp((nt.maxTimer - nt.timer + 0.15) / 0.35, 0, 1));
      ctx.save();
      try {
        ctx.globalAlpha = fade;
        const cardW = Math.min(440, Math.max(260, w - 64));
        const cardH = 74;
        const cx = w * 0.5 - cardW * 0.5;
        const cy = h - 168;
        ctx.fillStyle = 'rgba(232, 218, 186, 0.94)';
        const ntCol = nt.faction && resolveVisualFaction(nt.faction, sim.playerNation) === 'enemies' ? '#7e2a28' : '#4a5b3b';
        ctx.strokeStyle = ntCol;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(cx, cy, cardW, cardH, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = ntCol;
        ctx.font = '700 12px "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(nt.title, w * 0.5, cy + 22);

        ctx.fillStyle = '#231b15';
        ctx.font = '500 13px "Microsoft YaHei", serif';
        ctx.fillText(nt.text, w * 0.5, cy + 48, cardW - 28);
      } finally {
        ctx.restore();
      }
    }

    // Non-intrusive live diagnostic notice ONLY when a world layer actually throws an exception
    if (lastErrorSummary) {
      ctx.save();
      try {
        ctx.font = '600 11px monospace';
        const txt = `[渲染异常] ${lastErrorSummary.slice(0, 76)}`;
        const bw = ctx.measureText(txt).width + 16;
        ctx.fillStyle = 'rgba(42, 14, 14, 0.85)';
        ctx.fillRect(12, 12, bw, 22);
        ctx.fillStyle = '#ff9c8a';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, 20, 23);
      } finally {
        ctx.restore();
      }
    }
  }
}
