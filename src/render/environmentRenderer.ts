import { TERRAIN_STEP } from '../core/constants';
import { clamp } from '../core/math';
import type { SupplyCrate } from '../core/types';
import type { WorldSimulation } from '../simulation/worldSim';
import { getMapTheme } from './mapThemes';
import { getCachedLinearGradient, getHybridPattern } from './textures';

export { drawCanalWater, drawFlares, drawForegroundParallax, drawSkyAndParallax, drawTrenchMist } from './skyAndAtmosphereRenderer';
export { drawLandmarks, drawRuinedBuildings, drawSingleLandmark } from './landmarkRenderer';
export function drawTerrain(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    camLeft: number,
    w: number,
    bottomY: number
  ): void {
    const theme = getMapTheme(sim.mapTheme);
    const startIdx = clamp(Math.floor(camLeft / TERRAIN_STEP) - 2, 0, sim.terrain.sampleCount - 1);
    const endIdx = clamp(Math.ceil((camLeft + w) / TERRAIN_STEP) + 2, 0, sim.terrain.sampleCount - 1);

    // Deep earth fill (guard every sample so a stray NaN can never break the terrain polygon)
    ctx.beginPath();
    ctx.moveTo(startIdx * TERRAIN_STEP, bottomY);
    for (let i = startIdx; i <= endIdx; i++) {
      const hy = sim.terrain.heights[i];
      ctx.lineTo(i * TERRAIN_STEP, Number.isFinite(hy) ? hy : 560);
    }
    ctx.lineTo(endIdx * TERRAIN_STEP, bottomY);
    ctx.closePath();

    // Hybrid mud/gravel/strata fill in a single clipped-free pass using pre-scaled 1:1 pattern blit!
    const fillEarthFallback = () => {
      ctx.fillStyle = getCachedLinearGradient(ctx, `earth:fb:${theme.id}`, 0, 460, 0, 740, theme.terrain.earthFallbackStops);
      ctx.fill();
    };
    const mudPat = getHybridPattern(ctx, 'mud');
    if (mudPat) {
      let patOk = false;
      try {
        ctx.fillStyle = mudPat;
        ctx.fill();
        patOk = true;
      } catch {
        patOk = false;
      }
      if (patOk) {
        ctx.fillStyle = getCachedLinearGradient(ctx, `earth:depth:${theme.id}`, 0, 440, 0, 760, theme.terrain.earthDepthStops);
        ctx.fill();
      } else {
        fillEarthFallback();
      }
    } else {
      fillEarthFallback();
    }

    // World-index-aligned subsoil strata stones (aligned modulo 7 so panning NEVER flickers!)
    const stoneStart = Math.floor(startIdx / 7) * 7;
    ctx.fillStyle = 'rgba(205, 178, 146, 0.032)';
    for (let i = Math.max(0, stoneStart); i < endIdx; i += 7) {
      const gx = i * TERRAIN_STEP;
      const gy = sim.terrain.heights[i];
      ctx.fillRect(gx, gy + 16 + ((i * 17) % 24), 10, 3);
      ctx.fillRect(gx + 14, gy + 40 + ((i * 29) % 38), 16, 4);
    }

    // Trench timber bracing posts, duckboards & calm reflective puddles (WORLD-INDEX ALIGNED — zero pan flicker!)
    const isSmoothGround = sim.settings?.quality === 'smooth';
    if (!isSmoothGround) {
      ctx.save();
      try {
      const postStart = Math.max(0, Math.floor(startIdx / 6) * 6);
      for (let i = postStart; i < endIdx; i += 6) {
        const cover = sim.terrain.getCoverDepthAtIndex(i);
        if (cover < 18) continue;
        const wx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const slopeAng = clamp(Math.atan(sim.terrain.getSlopeAtIndex(i)), -0.35, 0.35);
        // Vertical timber revetment stake anchored into mud wall
        ctx.fillStyle = '#31251b';
        ctx.fillRect(wx - 2.2, gy + 2, 4.4, 24);
        ctx.fillStyle = '#473728';
        ctx.fillRect(wx - 1.6, gy + 2, 1.4, 24);
        // Sloped wooden duckboard plank resting flush on trench floor
        ctx.save();
        try {
          ctx.translate(wx, gy + 0.5);
          ctx.rotate(slopeAng);
          ctx.fillStyle = '#423425';
          ctx.fillRect(-15, -1.8, 30, 3.6);
          ctx.fillStyle = '#564533';
          ctx.fillRect(-14, -1.6, 28, 1.1);
          ctx.strokeStyle = '#1e160f';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(-6, -1.8);
          ctx.lineTo(-6, 1.8);
          ctx.moveTo(6, -1.8);
          ctx.lineTo(6, 1.8);
          ctx.stroke();
        } finally {
          ctx.restore();
        }
      }

      const puddleStart = Math.max(0, Math.floor(startIdx / 9) * 9);
      const [prr, prg, prb] = theme.terrain.puddleRippleRgb;
      for (let i = puddleStart; i < endIdx; i += 9) {
        const cover = sim.terrain.getCoverDepthAtIndex(i);
        if (cover < 14) continue;
        const wx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const pw = 16 + (i % 2) * 8;
        ctx.fillStyle = theme.terrain.puddleFill;
        ctx.beginPath();
        ctx.ellipse(wx, gy + 1.2, pw, 2.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = theme.terrain.puddleHighlight;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(wx - pw * 0.5, gy + 0.7);
        ctx.lineTo(wx + pw * 0.4, gy + 0.7);
        ctx.stroke();
        if (theme.canal.frozen) {
          // Crisp frost ice fracture lines across frozen trench puddle
          ctx.strokeStyle = `rgba(${prr}, ${prg}, ${prb}, 0.45)`;
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(wx - pw * 0.4, gy + 0.6);
          ctx.lineTo(wx, gy + 1.5);
          ctx.lineTo(wx + pw * 0.35, gy + 0.8);
          ctx.stroke();
        } else {
          // Gentle slow raindrop ripple ring
          const rip = (sim.time * 0.9 + (i * 0.29)) % 1;
          ctx.strokeStyle = `rgba(${prr}, ${prg}, ${prb}, ${0.22 * (1 - rip)})`;
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.ellipse(wx + ((i % 5) - 2) * 2.5, gy + 1.1, 2.2 + rip * (pw * 0.58), 0.6 + rip * 1.0, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      } finally {
        ctx.restore();
      }
    }

    // Top mud/snow/scorch crust line (batched by color for crisp 60fps rendering)
    ctx.lineWidth = theme.precipitation.kind === 'snow' ? 5.5 : 4;
    let batchColor = '';
    for (let i = startIdx; i < endIdx; i++) {
      const sc = sim.terrain.scorch[i];
      const segColor =
        sc > 0.55
          ? theme.terrain.scorchCrustColor
          : i * TERRAIN_STEP < 3200
          ? theme.terrain.baseGrassCrustColor
          : theme.terrain.mudCrustColor;
      if (segColor !== batchColor) {
        if (batchColor !== '') ctx.stroke();
        batchColor = segColor;
        ctx.strokeStyle = batchColor;
        ctx.beginPath();
        ctx.moveTo(i * TERRAIN_STEP, sim.terrain.heights[i]);
      }
      ctx.lineTo((i + 1) * TERRAIN_STEP, sim.terrain.heights[i + 1]);
    }
    if (batchColor !== '') ctx.stroke();

    // Subtle rain-soaked overcast rim sheen along terrain lip so ground silhouettes read sharply
    ctx.strokeStyle = theme.terrain.rimSheenColor;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(startIdx * TERRAIN_STEP, sim.terrain.heights[startIdx] - 1.2);
    for (let i = startIdx + 1; i <= endIdx; i++) {
      ctx.lineTo(i * TERRAIN_STEP, sim.terrain.heights[i] - 1.2);
    }
    ctx.stroke();

    // World-index-aligned grass blades so panning NEVER strobes
    const grassStart = Math.max(0, Math.floor(startIdx / 3) * 3);
    ctx.strokeStyle = theme.terrain.grassBladeColor;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = grassStart; i < endIdx; i += 3) {
      const sc = sim.terrain.scorch[i];
      if (sc < 0.25 && i * TERRAIN_STEP < 6500) {
        const gx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const lean = ((i % 5) - 2) * 0.9;
        const h1 = 4 + (i % 4) * 1.2;
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx - 2 + lean, gy - h1);
        ctx.moveTo(gx + 2, gy);
        ctx.lineTo(gx + 3.5 + lean, gy - h1 * 0.85);
      }
    }
    ctx.stroke();

    // Blood decals soaked subtly into mud and aligned to terrain slope
    const [br, bg, bb] = theme.terrain.bloodRgb;
    for (const d of sim.terrain.bloodDecals) {
      if (!Number.isFinite(d.x) || !Number.isFinite(d.radius) || d.radius <= 0) continue;
      if (d.x < camLeft - 40 || d.x > camLeft + w + 40) continue;
      const gy = sim.terrain.getTerrainY(d.x);
      const slopeAng = Math.atan(sim.terrain.getTerrainSlope(d.x, 8));
      if (!Number.isFinite(gy) || !Number.isFinite(slopeAng)) continue;
      ctx.fillStyle = `rgba(${br}, ${bg}, ${bb}, ${clamp(d.alpha, 0, 0.6)})`;
      ctx.beginPath();
      ctx.ellipse(d.x, gy + 1, d.radius, 1.8, slopeAng, 0, Math.PI * 2);
      ctx.fill();
    }

    // Transient boot footprints fading steadily in precipitation
    if (sim.footprints && sim.footprints.length > 0) {
      const [fpr, fpg, fpb] = theme.terrain.footprintRgb;
      for (const fp of sim.footprints) {
        if (!Number.isFinite(fp.x) || !Number.isFinite(fp.y) || !Number.isFinite(fp.alpha) || fp.alpha <= 0.01) continue;
        if (fp.x < camLeft - 24 || fp.x > camLeft + w + 24) continue;
        ctx.fillStyle = `rgba(${fpr}, ${fpg}, ${fpb}, ${clamp(fp.alpha, 0, 0.55)})`;
        ctx.beginPath();
        ctx.ellipse(fp.x, fp.y + 0.8, 3.4, 1.15, Number.isFinite(fp.slope) ? fp.slope : 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle raindrop micro-splashes bouncing off wet mud & trench boards (world-grid aligned, zero flicker!)
    if (sim.settings?.quality !== 'smooth' && theme.precipitation.kind === 'rain') {
      const splashStep = 14;
      const sStart = Math.max(0, Math.floor(startIdx / splashStep) * splashStep);
      ctx.strokeStyle = theme.precipitation.splashColor;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = sStart; i < endIdx; i += splashStep) {
        const phase = (sim.time * 2.4 + (i * 0.43)) % 1;
        if (phase > 0.26) continue;
        const t = phase / 0.26;
        const gx = i * TERRAIN_STEP + ((i * 19) % 24) - 12;
        const gy = sim.terrain.heights[i];
        const spread = 1.5 + t * 5.2;
        const lift = Math.sin(t * Math.PI) * 4.5;
        ctx.moveTo(gx - spread, gy - lift);
        ctx.lineTo(gx, gy + 0.5);
        ctx.lineTo(gx + spread, gy - lift);
      }
      ctx.stroke();
    }
  }

export function drawPlatforms(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    minX: number,
    maxX: number
  ): void {
    const timberPat = getHybridPattern(ctx, 'timber');
    for (const p of sim.terrain.platforms) {
      if (p.x2 < minX || p.x1 > maxX) continue;
      if (p.kind === 'bridge') {
        // Wooden bridge pilings & truss deck textured with wet dark timber
        ctx.fillStyle = '#3b2e22';
        ctx.fillRect(p.x1, p.y, p.x2 - p.x1, p.thickness);
        if (timberPat) {
          ctx.save();
          ctx.globalAlpha = 0.72;
          ctx.fillStyle = timberPat;
          ctx.fillRect(p.x1, p.y, p.x2 - p.x1, p.thickness);
          ctx.restore();
        }
        ctx.strokeStyle = 'rgba(205, 214, 218, 0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x1, p.y + 0.5);
        ctx.lineTo(p.x2, p.y + 0.5);
        ctx.stroke();
        ctx.strokeStyle = '#25201b';
        ctx.lineWidth = 2.4;
        for (let x = p.x1; x <= p.x2; x += 48) {
          ctx.beginPath();
          ctx.moveTo(x, p.y);
          ctx.lineTo(x + 24, p.y - 20);
          ctx.lineTo(x + 48, p.y);
          ctx.stroke();
          // Support pilings reaching down into canal water
          if (x > p.x1 + 20 && x < p.x2 - 20 && Math.round(x - p.x1) % 96 < 48) {
            ctx.fillStyle = '#261e17';
            ctx.fillRect(x - 4, p.y + p.thickness, 8, 52);
          }
        }
      } else {
        ctx.fillStyle = p.kind === 'bunker_roof' ? '#46423d' : '#4a3b2d';
        ctx.fillRect(p.x1, p.y, p.x2 - p.x1, p.thickness);
        const roofPat = p.kind === 'bunker_roof' ? getHybridPattern(ctx, 'masonry') : timberPat;
        if (roofPat) {
          ctx.save();
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = roofPat;
          ctx.fillRect(p.x1, p.y, p.x2 - p.x1, p.thickness);
          ctx.restore();
        }
        ctx.strokeStyle = 'rgba(18, 15, 12, 0.65)';
        ctx.lineWidth = 1;
        ctx.strokeRect(p.x1, p.y, p.x2 - p.x1, p.thickness);
      }
    }
  }

export function drawObstacles(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    minX: number,
    maxX: number
  ): void {
    for (const o of sim.terrain.obstacles) {
      if (o.x < minX - 80 || o.x > maxX + 80) continue;
      if (o.kind === 'sandbag') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
        ctx.beginPath();
        ctx.ellipse(o.x, o.y + 1, 24, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#6c624d';
        for (let row = 0; row < 2; row++) {
          for (let col = -1; col <= 1; col++) {
            ctx.beginPath();
            ctx.roundRect(o.x + col * 12 - 6, o.y - 9 - row * 8, 13, 8, 3);
            ctx.fill();
          }
        }
      } else if (o.kind === 'wire') {
        ctx.strokeStyle = '#6a7075';
        ctx.lineWidth = 1.4;
        for (let cx = o.x - 18; cx <= o.x + 18; cx += 9) {
          ctx.beginPath();
          ctx.arc(cx, o.y - 9, 9, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (o.kind === 'tank_trap') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(o.x, o.y + 1, 20, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#3e4449';
        ctx.lineWidth = 4.4;
        ctx.beginPath();
        ctx.moveTo(o.x - 14, o.y);
        ctx.lineTo(o.x + 14, o.y - 28);
        ctx.moveTo(o.x + 14, o.y);
        ctx.lineTo(o.x - 14, o.y - 28);
        ctx.stroke();
        // Wet rain metallic highlight edge & center gusset bolt
        ctx.strokeStyle = 'rgba(182, 194, 202, 0.3)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(o.x - 13, o.y - 1);
        ctx.lineTo(o.x + 13, o.y - 27);
        ctx.stroke();
        ctx.fillStyle = '#202426';
        ctx.fillRect(o.x - 3, o.y - 17, 6, 6);
      } else if (o.kind === 'wreck') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
        ctx.beginPath();
        ctx.ellipse(o.x, o.y + 2, 54, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#24211f';
        ctx.fillRect(o.x - 48, o.y - 30, 96, 26);
        const armorPat = getHybridPattern(ctx, 'armor');
        if (armorPat) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.fillStyle = armorPat;
          ctx.fillRect(o.x - 48, o.y - 30, 96, 26);
          ctx.restore();
        }
        ctx.fillStyle = '#181715';
        ctx.beginPath();
        ctx.arc(o.x - 24, o.y - 6, 10, 0, Math.PI * 2);
        ctx.arc(o.x + 24, o.y - 6, 10, 0, Math.PI * 2);
        ctx.fill();
      } else if (o.kind === 'tree_stump') {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.beginPath();
        ctx.ellipse(o.x, o.y + 1, 13, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#2a221b';
        ctx.fillRect(o.x - 6, o.y - 46, 12, 46);
      }
    }
  }

export function drawSupplyCrate(ctx: CanvasRenderingContext2D, c: SupplyCrate): void {
    ctx.save();
    // Soft ground contact shadow beneath supply crate
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 1, c.kind === 'shell' ? 17 : 12, 3.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(c.x, c.y - 10);
    if (c.kind === 'fuel') {
      // Red steel fuel jerrycan with handle
      ctx.fillStyle = '#8d2d24';
      ctx.strokeStyle = '#1b1c19';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-7, -10, 14, 19);
      ctx.strokeRect(-7, -10, 14, 19);
      ctx.fillStyle = '#23201e';
      ctx.fillRect(-3, -13, 6, 3);
      ctx.strokeStyle = '#d4b375';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-4, -3);
      ctx.lineTo(4, 3);
      ctx.moveTo(4, -3);
      ctx.lineTo(-4, 3);
      ctx.stroke();
    } else if (c.kind === 'shell') {
      // Long olive artillery/tank cannon shell crate with brass nose silhouette
      ctx.fillStyle = '#485234';
      ctx.strokeStyle = '#1b1c19';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-15, -7, 30, 15);
      ctx.strokeRect(-15, -7, 30, 15);
      ctx.fillStyle = '#d9b54e';
      ctx.fillRect(-10, -2, 16, 4);
      ctx.beginPath();
      ctx.moveTo(6, -2);
      ctx.lineTo(11, 0);
      ctx.lineTo(6, 2);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = c.kind === 'ammo' ? '#4a5436' : '#d2d4ce';
      ctx.strokeStyle = '#1b1c19';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-11, -9, 22, 18);
      ctx.strokeRect(-11, -9, 22, 18);
      if (c.kind === 'medical') {
        ctx.fillStyle = '#b92525';
        ctx.fillRect(-2, -6, 4, 12);
        ctx.fillRect(-6, -2, 12, 4);
      } else {
        ctx.fillStyle = '#d9b54e';
        ctx.fillRect(-6, -2, 12, 4);
      }
    }
    ctx.restore();
  }
