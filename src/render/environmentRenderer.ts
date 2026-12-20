import { MAP_ZONES, TERRAIN_STEP } from '../core/constants';
import { clamp } from '../core/math';
import type { PlayerNation, SupplyCrate, WorldLandmark } from '../core/types';
import type { WorldSimulation } from '../simulation/worldSim';
import { getCachedLinearGradient, getHybridPattern, getSoftSprite } from './textures';
import { drawWavingFlag, resolveVisualFaction } from './flags';

export function drawSkyAndParallax(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    camLeft: number,
    camTop: number,
    w: number,
    h: number
  ): void {
    // Biome-graded overcast sky across the 42km journey (warm base dusk -> damp ruins -> cold ash -> crimson HQ!)
    const px = sim.mode === 'campaign' ? clamp(sim.cameraX / 42000, 0, 1) : 0.1;
    const mixRGB = (a: [number, number, number], b: [number, number, number], t: number): string => {
      const k = clamp(t, 0, 1);
      return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)}, ${Math.round(a[1] + (b[1] - a[1]) * k)}, ${Math.round(a[2] + (b[2] - a[2]) * k)})`;
    };
    let topCol: string;
    let midCol: string;
    let botCol: string;
    if (px < 0.3) {
      // Base -> Villages: cool BF1 rain-slate dusk with faint horizon warmth
      const u = px / 0.3;
      topCol = mixRGB([26, 37, 45], [24, 34, 44], u);
      midCol = mixRGB([64, 79, 88], [58, 74, 84], u);
      botCol = mixRGB([118, 126, 124], [108, 122, 128], u);
    } else if (px < 0.65) {
      // Canal Ruins -> No-Man's-Land: cold desaturated cyan-slate mist
      const u = (px - 0.3) / 0.35;
      topCol = mixRGB([24, 34, 44], [22, 30, 38], u);
      midCol = mixRGB([58, 74, 84], [52, 66, 74], u);
      botCol = mixRGB([108, 122, 128], [98, 112, 118], u);
    } else {
      // Frontline -> Enemy Citadel: slate storm clouds warmed by distant ember glow
      const u = (px - 0.65) / 0.35;
      topCol = mixRGB([22, 30, 38], [30, 26, 30], u);
      midCol = mixRGB([52, 66, 74], [64, 54, 54], u);
      botCol = mixRGB([98, 112, 118], [118, 86, 74], u);
    }

    const qPx = Math.round(px * 40);
    const qH = Math.round(h);
    const grad = getCachedLinearGradient(ctx, `sky:${qPx}:${qH}`, 0, 0, 0, h, [
      [0, topCol],
      [0.44, midCol],
      [0.74, botCol],
      [1, '#292724'],
    ]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // BF1 backlit overcast storm-cloud break illuminating the distant skyline horizon
    const backlight = getCachedLinearGradient(ctx, `bl:${qH}`, 0, h * 0.24, 0, h * 0.66, [
      [0, 'rgba(210, 228, 236, 0)'],
      [0.52, 'rgba(202, 222, 232, 0.22)'],
      [1, 'rgba(130, 152, 162, 0)'],
    ]);
    ctx.fillStyle = backlight;
    ctx.fillRect(0, h * 0.24, w, h * 0.42);

    // Distant sweeping searchlight beams drifting across frontline trenches, brightening near the enemy citadel!
    if (sim.mode === 'campaign' && sim.cameraX > 26500 && !sim.victory) {
      const sAlpha = 0.04 + clamp((sim.cameraX - 26500) / 10000, 0, 1) * 0.12;
      for (const idx of [0, 1, 2]) {
        if (idx === 2 && sim.cameraX < 33000) continue;
        const bx = w * (idx === 0 ? 0.62 : idx === 1 ? 0.92 : 0.34);
        const sweep = Math.sin(sim.time * (0.34 + idx * 0.15) + idx * 2.1) * 0.48 - 0.3;
        ctx.save();
        ctx.translate(bx, h * 0.72);
        ctx.rotate(sweep);
        const beam = ctx.createLinearGradient(0, 0, 0, -h * 0.95);
        beam.addColorStop(0, `rgba(255, 232, 185, ${sAlpha})`);
        beam.addColorStop(1, 'rgba(255, 232, 185, 0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(-8, 0);
        ctx.lineTo(8, 0);
        ctx.lineTo(105, -h * 0.95);
        ctx.lineTo(-105, -h * 0.95);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // Distant artillery horizon flicker & warm ember glow
    const qFlash = Math.round(sim.ambientFlash * 20);
    const horizonGlow = getCachedLinearGradient(ctx, `hg:${qFlash}:${qH}`, 0, h * 0.28, 0, h * 0.72, [
      [0, 'rgba(255, 130, 55, 0)'],
      [0.65, `rgba(220, 115, 55, ${0.14 + (qFlash / 20) * 0.28})`],
      [1, 'rgba(40, 26, 20, 0)'],
    ]);
    ctx.fillStyle = horizonGlow;
    ctx.fillRect(0, 0, w, h);

    // Slow drifting overcast storm-cloud strata using cached soft sprites (zero per-frame gradient allocation!)
    const isSmoothSky = sim.settings?.quality === 'smooth';
    const cloudDark = getSoftSprite('cloud_dark');
    const cloudMid = getSoftSprite('cloud_mid');
    if (cloudDark && cloudMid) {
      const cloudCount = isSmoothSky ? 3 : 5;
      for (let ci = 0; ci < cloudCount; ci++) {
        const cw = 340 + (ci % 3) * 160;
        const ch = 82 + (ci % 2) * 34;
        const drift = sim.time * (4.2 + (ci % 3) * 1.8) + camLeft * 0.06;
        const cx = (((ci * 360 - drift) % (w + cw * 2)) + (w + cw * 2)) % (w + cw * 2) - cw;
        const cy = h * (0.04 + (ci % 4) * 0.075);
        ctx.drawImage(ci % 2 === 0 ? cloudDark : cloudMid, cx - cw * 0.5, cy - ch * 0.5, cw, ch);
      }
    }

    // Soft organic distant horizon smoke plumes via cached smoke sprite
    if (!isSmoothSky) {
      const smokeSprite = getSoftSprite('smoke_dark');
      if (smokeSprite) {
        const horizonSmokeY = h * 0.56 - (camTop - 175) * 0.16;
        const colSpacing = 520;
        const firstCol = Math.floor((camLeft * 0.22) / colSpacing) - 1;
        const lastCol = Math.ceil((camLeft * 0.22 + w) / colSpacing) + 1;
        ctx.save();
        for (let i = firstCol; i <= lastCol; i++) {
          const seed = Math.abs(Math.sin(i * 45.123) * 19381.4) % 1;
          if (seed < (sim.mode === 'campaign' && sim.cameraX < 11000 ? 0.72 : 0.44)) continue;
          const bx = i * colSpacing - camLeft * 0.22 + seed * 140;
          for (let p = 0; p < 4; p++) {
            const u = (sim.time * 0.1 + p * 0.25 + seed) % 1;
            const pxOff = u * 44 + Math.sin(sim.time * 0.4 + p + i) * 10;
            const pyOff = u * (110 + seed * 85);
            const pr = 24 + u * 48;
            ctx.globalAlpha = (1 - u) * 0.28;
            ctx.drawImage(smokeSprite, bx + pxOff - pr, horizonSmokeY - pyOff - pr, pr * 2, pr * 2);
          }
        }
        ctx.restore();
      }
    }

    // Multi-layer atmospheric mountain silhouettes & fog depth grading (0.12x far ridge -> 0.22x mid ridge -> 0.29x slope)
    const horizonBase = h * 0.49 - (camTop - 175) * 0.16;
    ctx.save();
    // Far faint ridge melted into sky haze
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#4c5660';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let sx = 0; sx <= w + 40; sx += 44) {
      const wx = sx + camLeft * 0.12;
      const ridge = Math.sin(wx * 0.0014) * 46 + Math.sin(wx * 0.0038 + 1.2) * 22;
      ctx.lineTo(sx, horizonBase - 22 + ridge);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Primary distant silhouette hills & shattered ridges
    ctx.globalAlpha = 0.56;
    ctx.fillStyle = '#333b44';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let sx = 0; sx <= w + 40; sx += 32) {
      const wx = sx + camLeft * 0.22;
      const hill =
        Math.sin(wx * 0.0024) * 34 +
        Math.sin(wx * 0.0075) * 14 +
        (Math.sin(wx * 0.017) > 0.82 ? -24 : 0);
      ctx.lineTo(sx, horizonBase + hill);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Cool slate-blue atmospheric perspective mist separating far hills from dark midground ruins (BF1 Scheme B!)
    const qHB = Math.round(horizonBase * 0.5) * 2;
    const valleyMist = getCachedLinearGradient(ctx, `vm:${qHB}`, 0, qHB - 24, 0, qHB + 148, [
      [0, 'rgba(156, 178, 190, 0)'],
      [0.46, 'rgba(154, 176, 188, 0.26)'],
      [0.78, 'rgba(104, 122, 132, 0.14)'],
      [1, 'rgba(34, 38, 40, 0)'],
    ]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = valleyMist;
    ctx.fillRect(0, qHB - 24, w, 172);

    // Subtle darker mid-ground slope bank
    ctx.globalAlpha = 0.42;
    ctx.fillStyle = '#2a3037';
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let sx = 0; sx <= w + 40; sx += 32) {
      const wx = sx + camLeft * 0.29;
      const bank = Math.sin(wx * 0.0031 + 2.4) * 18 + Math.sin(wx * 0.009) * 8;
      ctx.lineTo(sx, horizonBase + 40 + bank);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Distant skeletal trees, ruined smokestacks & church spires (soft low-contrast silhouettes)
    ctx.globalAlpha = 0.44;
    ctx.fillStyle = '#293038';
    const spacing = 165;
    const firstIdx = Math.floor((camLeft * 0.42) / spacing) - 1;
    const lastIdx = Math.ceil((camLeft * 0.42 + w) / spacing) + 1;
    for (let i = firstIdx; i <= lastIdx; i++) {
      const sx = i * spacing - camLeft * 0.42;
      const seed = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const baseY = horizonBase + 36;
      if (seed < 0.42) {
        // Broken skeletal tree
        ctx.fillRect(sx, baseY - 62, 5, 62);
        ctx.beginPath();
        ctx.moveTo(sx + 2, baseY - 42);
        ctx.lineTo(sx + 18, baseY - 58);
        ctx.lineTo(sx + 16, baseY - 61);
        ctx.lineTo(sx + 2, baseY - 46);
        ctx.fill();
      } else if (seed < 0.78) {
        // Ruined factory smokestack / watchtower
        ctx.fillRect(sx, baseY - 82, 13, 82);
        ctx.fillRect(sx - 14, baseY - 38, 42, 38);
      } else {
        // Shattered gable roof
        ctx.beginPath();
        ctx.moveTo(sx - 20, baseY);
        ctx.lineTo(sx - 20, baseY - 44);
        ctx.lineTo(sx + 4, baseY - 66);
        ctx.lineTo(sx + 24, baseY - 34);
        ctx.lineTo(sx + 24, baseY);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Dynamic time-varying weather modulation (drizzle -> rolling mist -> brief faint cloudbreak)
    const weatherWave = Math.sin(sim.time * 0.045);
    const mistStrength = clamp((weatherWave + 0.15) * 0.65, 0, 0.72);
    const cloudBreak = clamp((-weatherWave - 0.35) * 0.5, 0, 0.28);
    const isSmooth = sim.settings?.quality === 'smooth';

    // Subtle drifting autumn leaves in quiet villages, shifting to heavier rain & ash embers past 14km!
    const inVillageZone = sim.mode === 'campaign' && sim.cameraX > 2600 && sim.cameraX < 12200;
    if (inVillageZone) {
      ctx.fillStyle = 'rgba(186, 134, 68, 0.58)';
      const leafCount = isSmooth ? 7 : 14;
      for (let lf = 0; lf < leafCount; lf++) {
        const lx = ((lf * 197 + sim.time * (26 + (lf % 4) * 5) - camLeft * 0.65) % (w + 60) + (w + 60)) % (w + 60) - 30;
        const ly = ((lf * 113 + sim.time * (22 + (lf % 3) * 6) + Math.sin(sim.time * 1.8 + lf) * 14) % h + h) % h;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 3.2, 1.5, sim.time + lf, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(255, 178, 105, 0.42)';
      const emberBase = sim.cameraX > 25000 ? 34 : 20;
      const emberCount = isSmooth ? Math.floor(emberBase * 0.5) : emberBase;
      for (let m = 0; m < emberCount; m++) {
        const mx = ((m * 173 + sim.time * (18 + (m % 5) * 4) - camLeft * 0.5) % (w + 60) + (w + 60)) % (w + 60) - 30;
        const my = ((m * 97 - sim.time * (10 + (m % 3) * 5)) % h + h) % h;
        ctx.fillRect(mx, my, 2, 2);
      }
    }

    if (cloudBreak > 0.04) {
      const rayGrad = ctx.createLinearGradient(w * 0.3, 0, w * 0.55, h * 0.72);
      rayGrad.addColorStop(0, `rgba(242, 228, 198, ${cloudBreak * 0.22})`);
      rayGrad.addColorStop(1, 'rgba(242, 228, 198, 0)');
      ctx.fillStyle = rayGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Diagonal atmospheric rain streaks (modulated over time & graphics quality!)
    ctx.restore();
    const heavyRain = sim.mode === 'campaign' && sim.cameraX > 14000;
    const rainAlpha = (heavyRain ? 0.14 : 0.08) + mistStrength * 0.06;
    ctx.strokeStyle = `rgba(185, 198, 210, ${rainAlpha})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const baseRainCount = heavyRain ? 56 : 26;
    const rainCount = isSmooth ? Math.floor(baseRainCount * 0.45) : baseRainCount;
    for (let r = 0; r < rainCount; r++) {
      const rx = ((r * 137 - sim.time * (heavyRain ? 130 : 88) - camLeft * 0.35) % (w + 80) + (w + 80)) % (w + 80) - 40;
      const ry = ((r * 89 + sim.time * (heavyRain ? 440 : 340)) % (h + 40)) - 20;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - (heavyRain ? 8 : 5), ry + (heavyRain ? 22 : 16));
    }
    ctx.stroke();

    if (mistStrength > 0.18 && !isSmooth) {
      const mistVeil = ctx.createLinearGradient(0, h * 0.38, 0, h * 0.85);
      mistVeil.addColorStop(0, 'rgba(130, 140, 148, 0)');
      mistVeil.addColorStop(1, `rgba(116, 122, 126, ${mistStrength * 0.16})`);
      ctx.fillStyle = mistVeil;
      ctx.fillRect(0, 0, w, h);
    }
  }

export function drawCanalWater(ctx: CanvasRenderingContext2D, sim: WorldSimulation, minX: number, maxX: number): void {
    const c = MAP_ZONES.canalCenter;
    if (maxX < c - 340 || minX > c + 340) return;
    const waterTop = 618;
    const grad = getCachedLinearGradient(ctx, 'canal', 0, waterTop, 0, 680, [
      [0, 'rgba(34, 48, 52, 0.85)'],
      [1, 'rgba(14, 20, 22, 0.96)'],
    ]);
    ctx.fillStyle = grad;
    ctx.fillRect(c - 300, waterTop, 600, 65);
    ctx.strokeStyle = 'rgba(165, 185, 180, 0.18)';
    ctx.lineWidth = 1;
    for (let wx = c - 280; wx < c + 270; wx += 42) {
      const wave = Math.sin(sim.time * 2.2 + wx * 0.05) * 2;
      ctx.beginPath();
      ctx.moveTo(wx, waterTop + 5 + wave);
      ctx.lineTo(wx + 22, waterTop + 5 + wave);
      ctx.stroke();
      // Subtle raindrop surface ripple rings
      const rip = ((sim.time * 1.4 + wx * 0.013) % 1);
      ctx.strokeStyle = `rgba(185, 208, 208, ${0.22 * (1 - rip)})`;
      ctx.beginPath();
      ctx.ellipse(wx + 12, waterTop + 14 + (wx % 20), 4 + rip * 14, 1.5 + rip * 3, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(165, 185, 180, 0.18)';
    }
  }

export function drawTrenchMist(ctx: CanvasRenderingContext2D, sim: WorldSimulation, camLeft: number, w: number): void {
    const mistSpr = getSoftSprite('smoke_light');
    if (mistSpr) {
      ctx.save();
      ctx.globalAlpha = 0.085;
      for (let x = Math.floor(camLeft / 240) * 240; x < camLeft + w + 240; x += 240) {
        const cover = sim.terrain.getCoverDepth(x);
        if (cover < 10 && Math.abs(x - MAP_ZONES.canalCenter) > 260) continue;
        const gy = sim.terrain.getTerrainY(x);
        const drift = Math.sin(sim.time * 0.55 + x * 0.01) * 24;
        ctx.drawImage(mistSpr, x + drift - 95, gy - 109, 190, 190);
      }
      ctx.restore();
    }

    // Trench night rain-tarps & warm glowing oil-drum braziers (fixed world positions, zero flicker!)
    if (sim.mode === 'campaign') {
      const trenchSpots = [28200, 29060, 30200, 31600, 34320, 36100];
      const glowAmber = getSoftSprite('glow_amber');
      for (const tx of trenchSpots) {
        if (tx < camLeft - 180 || tx > camLeft + w + 180) continue;
        const gy = sim.terrain.getTerrainY(tx);
        const isEnemy = tx > 33500;
        const tarpX = tx - 38;
        const barrelX = tx + 24;
        const barrelY = sim.terrain.getTerrainY(barrelX);
        if (!Number.isFinite(gy) || !Number.isFinite(barrelY)) continue;

        // Slanted wooden shelter poles + sagging canvas rain tarp with weathered crease ribs
        ctx.save();
        try {
          ctx.strokeStyle = '#2d231a';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(tarpX - 24, gy + 2);
          ctx.lineTo(tarpX - 24, gy - 48);
          ctx.moveTo(tarpX + 26, gy + 2);
          ctx.lineTo(tarpX + 26, gy - 38);
          ctx.stroke();

          ctx.fillStyle = isEnemy ? '#3d3331' : '#3a4232';
          ctx.beginPath();
          ctx.moveTo(tarpX - 30, gy - 50);
          ctx.quadraticCurveTo(tarpX + 1, gy - 41, tarpX + 32, gy - 39);
          ctx.lineTo(tarpX + 32, gy - 33);
          ctx.quadraticCurveTo(tarpX + 1, gy - 35, tarpX - 30, gy - 44);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(20, 18, 15, 0.35)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(tarpX - 10, gy - 46);
          ctx.lineTo(tarpX - 8, gy - 40);
          ctx.moveTo(tarpX + 12, gy - 42);
          ctx.lineTo(tarpX + 14, gy - 36);
          ctx.stroke();
          ctx.strokeStyle = '#1b1612';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(tarpX - 30, gy - 50);
          ctx.quadraticCurveTo(tarpX + 1, gy - 41, tarpX + 32, gy - 39);
          ctx.lineTo(tarpX + 32, gy - 33);
          ctx.quadraticCurveTo(tarpX + 1, gy - 35, tarpX - 30, gy - 44);
          ctx.closePath();
          ctx.stroke();

          // Oil-drum brazier glowing softly in the rainy dark
          const flicker = 0.85 + 0.15 * Math.sin(sim.time * 7.5 + tx * 0.01) * Math.cos(sim.time * 13 + tx);
          ctx.fillStyle = '#222120';
          ctx.fillRect(barrelX - 7, barrelY - 18, 14, 18);
          ctx.strokeStyle = '#403c38';
          ctx.lineWidth = 1;
          ctx.strokeRect(barrelX - 7, barrelY - 18, 14, 18);
          ctx.fillStyle = '#110f0e';
          ctx.fillRect(barrelX - 5, barrelY - 15, 10, 4);
          ctx.fillStyle = `rgba(255, 132, 46, ${0.75 * flicker})`;
          ctx.fillRect(barrelX - 4, barrelY - 15, 8, 2.5);
          // Animated tiny flame tongues
          ctx.fillStyle = `rgba(255, 198, 86, ${0.88 * flicker})`;
          ctx.beginPath();
          ctx.moveTo(barrelX - 4, barrelY - 18);
          ctx.lineTo(barrelX - 1, barrelY - 25 - flicker * 4);
          ctx.lineTo(barrelX + 3, barrelY - 18);
          ctx.fill();

          if (glowAmber) {
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = 0.34 * flicker;
            ctx.drawImage(glowAmber, barrelX - 58, barrelY - 68, 116, 102);
          }
        } finally {
          ctx.restore();
        }
      }
    }
  }

export function drawFlares(ctx: CanvasRenderingContext2D, sim: WorldSimulation, minX: number, maxX: number): void {
    for (const fl of sim.flares) {
      if (!Number.isFinite(fl.x) || !Number.isFinite(fl.y)) continue;
      if (fl.x < minX - 360 || fl.x > maxX + 360) continue;
      const fade = clamp(fl.life / 2.6, 0, 1);
      // Realistic sputtering magnesium burn flicker
      const flicker = 0.84 + 0.16 * Math.sin(sim.time * 28 + fl.swayPhase * 3.1) * Math.cos(sim.time * 17);
      const alpha = fade * flicker;
      const sway = Math.sin(fl.swayPhase) * fl.swayAmp;
      const isRedSignal = fl.color === '#ff6454';
      const rising = fl.vy < 4;

      // 1. Wide volumetric downward illumination beam lighting rain & battlefield silhouettes
      ctx.save();
      try {
      const beam = ctx.createLinearGradient(fl.x, fl.y, fl.x, fl.y + 390);
      beam.addColorStop(0, isRedSignal ? `rgba(255, 92, 74, ${0.32 * alpha})` : `rgba(255, 240, 188, ${0.26 * alpha})`);
      beam.addColorStop(0.35, isRedSignal ? `rgba(235, 62, 50, ${0.16 * alpha})` : `rgba(255, 212, 138, ${0.13 * alpha})`);
      beam.addColorStop(1, isRedSignal ? 'rgba(200, 40, 32, 0)' : 'rgba(255, 196, 110, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(fl.x - 10, fl.y);
      ctx.lineTo(fl.x + 10, fl.y);
      ctx.lineTo(fl.x + 280, fl.y + 390);
      ctx.lineTo(fl.x - 280, fl.y + 390);
      ctx.closePath();
      ctx.fill();

      // Atmospheric halo scattering around the burning flare
      const halo = ctx.createRadialGradient(fl.x, fl.y, 2, fl.x, fl.y, isRedSignal ? 150 : 135);
      halo.addColorStop(0, isRedSignal ? `rgba(255, 120, 96, ${0.65 * alpha})` : `rgba(255, 250, 224, ${0.55 * alpha})`);
      halo.addColorStop(0.28, isRedSignal ? `rgba(240, 56, 46, ${0.28 * alpha})` : `rgba(255, 224, 148, ${0.22 * alpha})`);
      halo.addColorStop(1, isRedSignal ? 'rgba(200, 40, 32, 0)' : 'rgba(255, 195, 110, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(fl.x, fl.y, isRedSignal ? 150 : 135, 0, Math.PI * 2);
      ctx.fill();

      // 2. Pendulum-swaying silk parachute canopy (once deployed after apex!)
      ctx.translate(fl.x, fl.y);
      if (!rising) {
        ctx.rotate(sway);
        const canopyY = -30;
        const canopyR = 16;

        // Shroud lines
        ctx.strokeStyle = `rgba(215, 208, 192, ${0.5 * fade})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (const off of [-canopyR, -canopyR * 0.45, canopyR * 0.45, canopyR]) {
          ctx.moveTo(off, canopyY + 2);
          ctx.lineTo(0, -4);
        }
        ctx.stroke();

        // Segmented silk parachute dome (lit subtly from underneath by the burning flare!)
        const silk = ctx.createLinearGradient(0, canopyY - 12, 0, canopyY + 4);
        silk.addColorStop(0, `rgba(185, 178, 165, ${0.7 * fade})`);
        silk.addColorStop(1, isRedSignal ? `rgba(255, 128, 112, ${0.9 * alpha})` : `rgba(255, 232, 176, ${0.88 * alpha})`);
        ctx.fillStyle = silk;
        ctx.beginPath();
        ctx.arc(0, canopyY + 3, canopyR, Math.PI, 0);
        ctx.quadraticCurveTo(canopyR * 0.5, canopyY + 6, 0, canopyY + 2);
        ctx.quadraticCurveTo(-canopyR * 0.5, canopyY + 6, -canopyR, canopyY + 3);
        ctx.closePath();
        ctx.fill();

        // Subtle canopy gore ribs
        ctx.strokeStyle = `rgba(92, 82, 72, ${0.42 * fade})`;
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(-6, canopyY - 10);
        ctx.quadraticCurveTo(-8, canopyY - 3, -7, canopyY + 3);
        ctx.moveTo(6, canopyY - 10);
        ctx.quadraticCurveTo(8, canopyY - 3, 7, canopyY + 3);
        ctx.stroke();
      }

      // Suspended cylindrical flare canister
      ctx.fillStyle = '#2d2b28';
      ctx.fillRect(-2.5, -5, 5, 7);

      // Blinding magnesium / crimson core + subtle diffraction cross-flare
      ctx.strokeStyle = isRedSignal ? `rgba(255, 128, 110, ${0.82 * alpha})` : `rgba(255, 248, 212, ${0.72 * alpha})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-22 * flicker, 2);
      ctx.lineTo(22 * flicker, 2);
      ctx.moveTo(0, -14 * flicker);
      ctx.lineTo(0, 18 * flicker);
      ctx.stroke();

      ctx.fillStyle = isRedSignal ? '#ffebe6' : '#fffdf0';
      ctx.beginPath();
      ctx.arc(0, 2, (isRedSignal ? 4.8 : 4.2) * flicker, 0, Math.PI * 2);
      ctx.fill();
      } finally {
        ctx.restore();
      }
    }
  }

export function drawLandmarks(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    minX: number,
    maxX: number
  ): void {
    // Weathered wooden telegraph poles & sagging wire stretching from base toward the front (leads the eye!)
    if (sim.mode === 'campaign' && minX < 14200 && maxX > 400) {
      const poleSpacing = 360;
      const firstPole = Math.max(2, Math.floor(minX / poleSpacing));
      const lastPole = Math.min(39, Math.ceil(maxX / poleSpacing));
      ctx.save();
      ctx.strokeStyle = 'rgba(38, 34, 29, 0.65)';
      ctx.lineWidth = 3;
      let prevTopX: number | null = null;
      let prevTopY: number | null = null;
      for (let i = firstPole; i <= lastPole; i++) {
        const px = i * poleSpacing;
        const py = sim.terrain.getTerrainY(px);
        const topY = py - 96;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px, topY);
        ctx.moveTo(px - 10, topY + 6);
        ctx.lineTo(px + 10, topY + 6);
        ctx.stroke();
        if (prevTopX !== null && prevTopY !== null) {
          ctx.lineWidth = 0.9;
          ctx.strokeStyle = 'rgba(26, 26, 28, 0.45)';
          ctx.beginPath();
          ctx.moveTo(prevTopX, prevTopY + 6);
          ctx.quadraticCurveTo((prevTopX + px) * 0.5, (prevTopY + topY) * 0.5 + 18, px, topY + 6);
          ctx.stroke();
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(38, 34, 29, 0.65)';
        }
        prevTopX = px;
        prevTopY = topY;
      }
      ctx.restore();
    }

    for (const lm of sim.terrain.landmarks) {
      if (lm.x + lm.width < minX - 120 || lm.x - lm.width > maxX + 120) continue;
      drawSingleLandmark(ctx, lm, sim.time, sim.playerNation);
    }

    // Quiet, harmless village civilian silhouettes standing by doorways watching troops march past
    if (sim.mode === 'campaign') {
      const civilians = [
        { x: 4990, height: 34 },
        { x: 5592, height: 32 },
        { x: 9478, height: 34 },
      ];
      for (const civ of civilians) {
        if (civ.x < minX - 40 || civ.x > maxX + 40) continue;
        const gy = sim.terrain.getTerrainY(civ.x);
        ctx.save();
        ctx.strokeStyle = 'rgba(32, 30, 28, 0.8)';
        ctx.fillStyle = 'rgba(32, 30, 28, 0.8)';
        ctx.lineWidth = 2.6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(civ.x - 3, gy);
        ctx.lineTo(civ.x, gy - 14);
        ctx.lineTo(civ.x + 3, gy);
        ctx.moveTo(civ.x, gy - 14);
        ctx.lineTo(civ.x, gy - civ.height + 6);
        ctx.moveTo(civ.x - 4, gy - civ.height + 15);
        ctx.lineTo(civ.x, gy - civ.height + 11);
        ctx.lineTo(civ.x + 4, gy - civ.height + 15);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(civ.x, gy - civ.height + 2, 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

export function drawSingleLandmark(
    ctx: CanvasRenderingContext2D,
    lm: WorldLandmark,
    time: number,
    playerNation: PlayerNation = 'qingyuan'
  ): void {
    const x = lm.x;
    const y = lm.y;
    ctx.save();

    if (lm.kind === 'barracks') {
      const hw = lm.width * 0.5;
      // Ground foundation shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.ellipse(x, y + 1, hw + 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#343630';
      ctx.fillRect(x - hw, y - 56, lm.width, 56);
      const wallPat = getHybridPattern(ctx, 'masonry');
      if (wallPat) {
        ctx.save();
        ctx.globalAlpha = 0.42;
        ctx.fillStyle = wallPat;
        ctx.fillRect(x - hw, y - 56, lm.width, 56);
        ctx.restore();
      }
      // Rainwater eave overhang shadow
      ctx.fillStyle = 'rgba(10, 12, 12, 0.42)';
      ctx.fillRect(x - hw, y - 56, lm.width, 8);
      // Corrugated pitched roof with subtle crest highlight
      ctx.fillStyle = '#252724';
      ctx.beginPath();
      ctx.moveTo(x - hw - 10, y - 54);
      ctx.lineTo(x, y - lm.height);
      ctx.lineTo(x + hw + 10, y - 54);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(145, 152, 150, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - hw - 10, y - 54);
      ctx.lineTo(x, y - lm.height);
      ctx.lineTo(x + hw + 10, y - 54);
      ctx.stroke();
      // Timber beams & warm lantern-lit multi-pane windows
      ctx.fillStyle = '#1e201b';
      ctx.fillRect(x - 16, y - 34, 32, 34);
      ctx.strokeStyle = '#3a342a';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x - 16, y - 34, 32, 34);
      for (const wx of [x - hw + 30, x - hw + 68, x + hw - 88, x + hw - 50]) {
        ctx.fillStyle = lm.lit ? 'rgba(232, 174, 92, 0.68)' : '#1a1d1f';
        ctx.fillRect(wx, y - 38, 22, 18);
        ctx.strokeStyle = '#26211c';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wx, y - 38, 22, 18);
        ctx.beginPath();
        ctx.moveTo(wx + 11, y - 38);
        ctx.lineTo(wx + 11, y - 20);
        ctx.moveTo(wx, y - 29);
        ctx.lineTo(wx + 22, y - 29);
        ctx.stroke();
        if (lm.lit) {
          const glowSpr = getSoftSprite('glow_warm');
          if (glowSpr) {
            ctx.save();
            ctx.globalAlpha = 0.24;
            ctx.drawImage(glowSpr, wx + 11 - 38, y - 29 - 38, 76, 76);
            ctx.restore();
          }
        }
      }
      // Small brick chimney
      ctx.fillStyle = '#2b2826';
      ctx.fillRect(x + 48, y - lm.height - 6, 12, 22);
    } else if (lm.kind === 'watchtower') {
      ctx.strokeStyle = '#322b24';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x - 20, y);
      ctx.lineTo(x - 14, y - 108);
      ctx.moveTo(x + 20, y);
      ctx.lineTo(x + 14, y - 108);
      ctx.moveTo(x - 18, y - 36);
      ctx.lineTo(x + 16, y - 72);
      ctx.moveTo(x + 18, y - 36);
      ctx.lineTo(x - 16, y - 72);
      ctx.stroke();
      ctx.fillStyle = '#36322b';
      ctx.fillRect(x - 26, y - 134, 52, 28);
      ctx.fillStyle = '#242320';
      ctx.fillRect(x - 30, y - 140, 60, 7);
      if (lm.lit) {
        ctx.fillStyle = 'rgba(242, 186, 98, 0.65)';
        ctx.fillRect(x - 16, y - 126, 32, 8);
      }
    } else if (lm.kind === 'camo_net') {
      const hw = lm.width * 0.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(x, y + 1, hw + 6, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2e2a23';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(x - hw, y);
      ctx.lineTo(x - hw, y - lm.height + 6);
      ctx.moveTo(x + hw, y);
      ctx.lineTo(x + hw, y - lm.height + 6);
      // Guy ropes staking awning outward
      ctx.lineWidth = 1.1;
      ctx.strokeStyle = 'rgba(84, 78, 66, 0.65)';
      ctx.moveTo(x - hw - 6, y - lm.height + 6);
      ctx.lineTo(x - hw - 22, y);
      ctx.moveTo(x + hw + 6, y - lm.height + 6);
      ctx.lineTo(x + hw + 22, y);
      ctx.stroke();
      // Draped camo netting tarp with mottled camouflage strips
      ctx.fillStyle = 'rgba(56, 65, 44, 0.9)';
      ctx.beginPath();
      ctx.moveTo(x - hw - 8, y - lm.height + 10);
      ctx.quadraticCurveTo(x, y - lm.height + 18, x + hw + 8, y - lm.height + 10);
      ctx.lineTo(x + hw + 6, y - lm.height);
      ctx.lineTo(x - hw - 6, y - lm.height);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(30, 35, 24, 0.55)';
      ctx.lineWidth = 1.3;
      for (let nx = x - hw + 4; nx < x + hw - 4; nx += 14) {
        ctx.beginPath();
        ctx.moveTo(nx, y - lm.height + 2);
        ctx.lineTo(nx + 7, y - lm.height + 12);
        ctx.stroke();
      }
      if (lm.label) {
        ctx.font = '600 10px "Segoe UI", sans-serif';
        ctx.fillStyle = 'rgba(225, 215, 190, 0.62)';
        ctx.textAlign = 'center';
        ctx.fillText(lm.label, x, y - lm.height - 6);
      }
    } else if (lm.kind === 'fuel_tanks') {
      const armorPat = getHybridPattern(ctx, 'armor');
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.ellipse(x - 6, y + 1, 56, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const ox of [-52, -10]) {
        ctx.fillStyle = '#474336';
        ctx.fillRect(x + ox, y - 46, 36, 46);
        if (armorPat) {
          ctx.save();
          ctx.globalAlpha = 0.34;
          ctx.fillStyle = armorPat;
          ctx.fillRect(x + ox, y - 46, 36, 46);
          ctx.restore();
        }
        // Cylindrical side shading & horizontal steel ribs
        ctx.fillStyle = 'rgba(210, 218, 200, 0.1)';
        ctx.fillRect(x + ox + 5, y - 46, 8, 46);
        ctx.fillStyle = 'rgba(12, 12, 12, 0.28)';
        ctx.fillRect(x + ox + 26, y - 46, 10, 46);
        ctx.fillStyle = '#9c3a2b';
        ctx.fillRect(x + ox, y - 28, 36, 6);
        ctx.strokeStyle = '#1f1d19';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(x + ox, y - 46, 36, 46);
      }
      ctx.fillStyle = '#333638';
      ctx.fillRect(x + 34, y - 34, 14, 34);
      ctx.fillStyle = '#6c7270';
      ctx.fillRect(x + 37, y - 28, 8, 6);
      if (lm.label) {
        ctx.font = '600 10px "Segoe UI", sans-serif';
        ctx.fillStyle = 'rgba(225, 215, 190, 0.62)';
        ctx.textAlign = 'center';
        ctx.fillText(lm.label, x, y - 54);
      }
    } else if (lm.kind === 'truck_prop') {
      const armorPat = getHybridPattern(ctx, 'armor');
      // Soft ground shadow under supply truck
      ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
      ctx.beginPath();
      ctx.ellipse(x - 2, y + 1, 58, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Canvas-covered cargo bed with arched tarp ribs
      ctx.fillStyle = '#31372b';
      ctx.fillRect(x - 54, y - 48, 72, 34);
      ctx.strokeStyle = 'rgba(18, 22, 18, 0.55)';
      ctx.lineWidth = 1.3;
      for (let rx = x - 42; rx <= x + 6; rx += 16) {
        ctx.beginPath();
        ctx.moveTo(rx, y - 48);
        ctx.lineTo(rx, y - 14);
        ctx.stroke();
      }
      // Cab with metallic armor grain & rainy windshield highlight
      ctx.fillStyle = '#3c4534';
      ctx.fillRect(x + 18, y - 36, 32, 22);
      if (armorPat) {
        ctx.save();
        ctx.globalAlpha = 0.36;
        ctx.fillStyle = armorPat;
        ctx.fillRect(x + 18, y - 36, 32, 22);
        ctx.restore();
      }
      ctx.fillStyle = '#1f282b';
      ctx.fillRect(x + 34, y - 33, 12, 9);
      ctx.strokeStyle = 'rgba(195, 215, 218, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 36, y - 31);
      ctx.lineTo(x + 41, y - 26);
      ctx.stroke();
      // Wheels with steel hubs
      for (const wx of [x - 32, x + 32]) {
        ctx.fillStyle = '#181a19';
        ctx.beginPath();
        ctx.arc(wx, y - 10, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#50564b';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(wx, y - 10, 4.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (lm.kind === 'gate') {
      ctx.fillStyle = '#36322d';
      ctx.fillRect(x - 36, y - 62, 10, 62);
      ctx.fillRect(x + 26, y - 62, 10, 62);
      // Striped wooden barrier raised gently for convoy
      ctx.save();
      ctx.translate(x - 28, y - 28);
      ctx.rotate(-0.42);
      ctx.fillStyle = '#d4c9b2';
      ctx.fillRect(0, -3, 66, 6);
      ctx.fillStyle = '#9c362c';
      for (let bx = 8; bx < 60; bx += 16) ctx.fillRect(bx, -3, 8, 6);
      ctx.restore();
      if (lm.label) {
        ctx.font = '600 10px "Segoe UI", sans-serif';
        ctx.fillStyle = 'rgba(232, 222, 198, 0.72)';
        ctx.textAlign = 'center';
        ctx.fillText(lm.label, x, y - 68);
      }
    } else if (lm.kind === 'pennant') {
      ctx.strokeStyle = '#3e3932';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - lm.height);
      ctx.stroke();
      ctx.fillStyle = '#d4b15e';
      ctx.beginPath();
      ctx.arc(x, y - lm.height - 1.5, 2.2, 0, Math.PI * 2);
      ctx.fill();
      const flagFaction = resolveVisualFaction(x > 32500 ? 'enemies' : 'allies', playerNation);
      if (lm.label) {
        // Main camp / sector flagpole flies the full National Flag above unit war pennant
        drawWavingFlag(ctx, flagFaction, 'national', x + 1, y - lm.height + 2, 46, 30, time * 3.4 + x * 0.02, 1);
        drawWavingFlag(ctx, flagFaction, 'war', x + 1, y - lm.height + 36, 36, 18, time * 4.1 + x * 0.03 + 1.1, 1);
      } else {
        drawWavingFlag(ctx, flagFaction, 'war', x + 1, y - lm.height + 2, 38, 22, time * 3.8 + x * 0.02, 1);
      }
    } else if (lm.kind === 'lamp_post') {
      ctx.strokeStyle = '#252626';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y - lm.height);
      ctx.lineTo(x + 10, y - lm.height);
      ctx.stroke();
      if (lm.lit) {
        const flicker = 0.88 + 0.12 * Math.sin(time * 6 + x);
        const glowSpr = getSoftSprite('glow_warm');
        if (glowSpr) {
          ctx.save();
          ctx.globalAlpha = 0.44 * flicker;
          ctx.drawImage(glowSpr, x + 10 - 62, y - lm.height + 4 - 62, 124, 124);
          ctx.restore();
        }
        ctx.fillStyle = '#ffe29c';
        ctx.beginPath();
        ctx.arc(x + 10, y - lm.height + 3, 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (lm.kind === 'cottage') {
      const hw = lm.width * 0.5;
      const wallH = lm.height - 34;
      // Soft ground contact shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x, y + 1, hw + 8, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lm.variant === 1 ? '#45403c' : '#3d3936';
      ctx.fillRect(x - hw, y - wallH, lm.width, wallH);
      const wallPat = getHybridPattern(ctx, 'masonry');
      if (wallPat) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = wallPat;
        ctx.fillRect(x - hw, y - wallH, lm.width, wallH);
        ctx.restore();
      }
      // Subtle plinth base & eave shadow
      ctx.fillStyle = 'rgba(12, 11, 10, 0.36)';
      ctx.fillRect(x - hw, y - wallH, lm.width, 7);
      ctx.fillRect(x - hw, y - 8, lm.width, 8);
      // Pitched slate/tile roof with subtle wet rain rim
      ctx.fillStyle = '#292422';
      ctx.beginPath();
      ctx.moveTo(x - hw - 10, y - wallH + 4);
      ctx.lineTo(x, y - lm.height);
      ctx.lineTo(x + hw + 10, y - wallH + 4);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(155, 162, 168, 0.16)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x - hw - 10, y - wallH + 4);
      ctx.lineTo(x, y - lm.height);
      ctx.lineTo(x + hw + 10, y - wallH + 4);
      ctx.stroke();
      // Stone chimney (+ gentle warm hearth woodsmoke drifting up from lit cottages!)
      ctx.fillStyle = '#312c29';
      ctx.fillRect(x + hw * 0.42, y - lm.height + 4, 12, 26);
      if (lm.lit) {
        const chX = x + hw * 0.42 + 6;
        const chY = y - lm.height + 3;
        for (let p = 0; p < 4; p++) {
          const t = (time * 0.3 + p * 0.25 + x * 0.001) % 1;
          ctx.fillStyle = `rgba(186, 184, 178, ${(1 - t) * 0.22})`;
          ctx.beginPath();
          ctx.arc(chX - t * 30 + Math.sin(time + p) * 3, chY - t * 48, 4.5 + t * 10, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Timber door & warm glowing multi-pane cottage windows
      ctx.fillStyle = '#1f1915';
      ctx.fillRect(x - 10, y - 30, 20, 30);
      ctx.strokeStyle = '#3c3229';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(x - 10, y - 30, 20, 30);
      for (const wx of [x - hw + 22, x + hw - 42]) {
        ctx.fillStyle = lm.lit ? 'rgba(235, 176, 95, 0.68)' : '#1e2023';
        ctx.fillRect(wx, y - wallH + 16, 20, 18);
        ctx.strokeStyle = '#241e19';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(wx, y - wallH + 16, 20, 18);
        ctx.beginPath();
        ctx.moveTo(wx + 10, y - wallH + 16);
        ctx.lineTo(wx + 10, y - wallH + 34);
        ctx.moveTo(wx, y - wallH + 25);
        ctx.lineTo(wx + 20, y - wallH + 25);
        ctx.stroke();
        if (lm.lit) {
          const glowSpr = getSoftSprite('glow_warm');
          if (glowSpr) {
            ctx.save();
            ctx.globalAlpha = 0.24;
            ctx.drawImage(glowSpr, wx + 10 - 40, y - wallH + 25 - 40, 80, 80);
            ctx.restore();
          }
        }
      }
    } else if (lm.kind === 'chapel') {
      const hw = lm.width * 0.5;
      ctx.fillStyle = '#3c3834';
      ctx.fillRect(x - hw, y - 62, lm.width, 62);
      ctx.fillRect(x - 20, y - 108, 40, 48);
      const wallPat = getHybridPattern(ctx, 'masonry');
      if (wallPat) {
        ctx.save();
        ctx.globalAlpha = 0.48;
        ctx.fillStyle = wallPat;
        ctx.fillRect(x - hw, y - 62, lm.width, 62);
        ctx.fillRect(x - 20, y - 108, 40, 48);
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(12, 11, 10, 0.34)';
      ctx.fillRect(x - hw, y - 62, lm.width, 7);
      ctx.fillStyle = '#272423';
      ctx.beginPath();
      ctx.moveTo(x - 24, y - 108);
      ctx.lineTo(x, y - lm.height);
      ctx.lineTo(x + 24, y - 108);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5c554c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y - lm.height);
      ctx.lineTo(x, y - lm.height - 14);
      ctx.moveTo(x - 5, y - lm.height - 9);
      ctx.lineTo(x + 5, y - lm.height - 9);
      ctx.stroke();
      if (lm.lit) {
        ctx.fillStyle = 'rgba(232, 174, 92, 0.58)';
        ctx.beginPath();
        ctx.arc(x - 32, y - 34, 8, Math.PI, 0);
        ctx.rect(x - 40, y - 34, 16, 16);
        ctx.arc(x + 32, y - 34, 8, Math.PI, 0);
        ctx.rect(x + 24, y - 34, 16, 16);
        ctx.fill();
      }
    } else if (lm.kind === 'well') {
      ctx.fillStyle = '#47433f';
      ctx.fillRect(x - 14, y - 14, 28, 14);
      ctx.strokeStyle = '#2e261f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x - 12, y - 14);
      ctx.lineTo(x - 12, y - 34);
      ctx.moveTo(x + 12, y - 14);
      ctx.lineTo(x + 12, y - 34);
      ctx.stroke();
      ctx.fillStyle = '#2e2824';
      ctx.beginPath();
      ctx.moveTo(x - 18, y - 32);
      ctx.lineTo(x, y - 42);
      ctx.lineTo(x + 18, y - 32);
      ctx.closePath();
      ctx.fill();
    } else if (lm.kind === 'haystack') {
      ctx.fillStyle = '#635334';
      ctx.beginPath();
      ctx.arc(x, y - 4, lm.width * 0.45, Math.PI, 0);
      ctx.lineTo(x + lm.width * 0.5, y);
      ctx.lineTo(x - lm.width * 0.5, y);
      ctx.closePath();
      ctx.fill();
    } else if (lm.kind === 'fence') {
      ctx.strokeStyle = '#3b3026';
      ctx.lineWidth = 2;
      const hw = lm.width * 0.5;
      ctx.beginPath();
      ctx.moveTo(x - hw, y - 14);
      ctx.lineTo(x + hw, y - 14);
      ctx.moveTo(x - hw, y - 7);
      ctx.lineTo(x + hw, y - 7);
      for (let fx = x - hw; fx <= x + hw; fx += 18) {
        ctx.moveTo(fx, y);
        ctx.lineTo(fx, y - 20);
      }
      ctx.stroke();
    } else if (lm.kind === 'tree') {
      // Bare weathered autumn tree silhouettes matching gloomy war mood
      ctx.strokeStyle = '#2b241d';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (lm.variant === 1 ? -4 : 3), y - lm.height * 0.65);
      ctx.stroke();
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, y - lm.height * 0.48);
      ctx.lineTo(x - 22, y - lm.height * 0.72);
      ctx.moveTo(x + 2, y - lm.height * 0.55);
      ctx.lineTo(x + 24, y - lm.height * 0.78);
      ctx.moveTo(x, y - lm.height * 0.62);
      ctx.lineTo(x - 8, y - lm.height);
      ctx.stroke();
    } else if (lm.kind === 'signpost') {
      ctx.fillStyle = '#3a3026';
      ctx.fillRect(x - 2, y - lm.height, 4, lm.height);
      ctx.fillStyle = '#5c4d3b';
      ctx.fillRect(x - 28, y - lm.height + 4, 58, 14);
      if (lm.label) {
        ctx.font = '600 9px "Segoe UI", sans-serif';
        ctx.fillStyle = '#e5dcc5';
        ctx.textAlign = 'center';
        ctx.fillText(lm.label, x + 1, y - lm.height + 14);
      }
    }

    ctx.restore();
  }

export function drawRuinedBuildings(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    minX: number,
    maxX: number
  ): void {
    const wallPat = getHybridPattern(ctx, 'masonry');
    for (const b of sim.terrain.buildings) {
      if (b.x + b.width < minX || b.x > maxX) continue;
      const wallH = b.floors * b.floorHeight;
      const topY = b.baseY - wallH;
      // Grounding contact shadow beneath ruined building
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(b.x + b.width * 0.5, b.baseY + 2, b.width * 0.54, 6, 0, 0, Math.PI * 2);
      ctx.fill();

      // Softened mid-background masonry base + seamless weathered plaster/brick texture
      ctx.fillStyle = 'rgba(54, 50, 48, 0.8)';
      ctx.fillRect(b.x, topY, b.width, wallH);
      if (wallPat) {
        ctx.save();
        ctx.globalAlpha = 0.52;
        ctx.fillStyle = wallPat;
        ctx.fillRect(b.x, topY, b.width, wallH);
        ctx.restore();
      }
      // Subtle top rain darkening & floor ledger lines
      ctx.fillStyle = 'rgba(18, 17, 16, 0.35)';
      ctx.fillRect(b.x, topY, b.width, 10);
      for (let f = 1; f < b.floors; f++) {
        ctx.fillRect(b.x, b.baseY - f * b.floorHeight - 3, b.width, 4);
      }

      // Blown-out masonry side buttresses
      ctx.fillStyle = 'rgba(72, 66, 61, 0.78)';
      ctx.fillRect(b.x, topY, 10, wallH);
      ctx.fillRect(b.x + b.width - 10, topY + (b.damagedSide === 'right' ? 32 : 0), 10, wallH);

      // Soft recessed window cutouts with stone sills & subtle jagged interior darkness
      for (let f = 0; f < b.floors; f++) {
        const wy = b.baseY - (f + 1) * b.floorHeight + 16;
        for (let wx = b.x + 28; wx < b.x + b.width - 44; wx += 54) {
          ctx.fillStyle = 'rgba(20, 22, 25, 0.76)';
          ctx.fillRect(wx, wy, 24, 30);
          ctx.fillStyle = 'rgba(84, 78, 72, 0.65)';
          ctx.fillRect(wx - 2, wy + 29, 28, 3);
        }
      }

      // Faded painted wartime slogan on ground-floor plaster wall
      const slogans = ['守住灰石', '愿冬去春来', '北桥已断'];
      ctx.save();
      ctx.font = '700 11px "Microsoft YaHei", serif';
      ctx.fillStyle = 'rgba(214, 200, 174, 0.28)';
      ctx.textAlign = 'center';
      ctx.fillText(slogans[Math.round(b.x) % slogans.length], b.x + b.width * 0.5, b.baseY - 12);
      ctx.restore();
    }
  }

export function drawTerrain(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    camLeft: number,
    w: number,
    bottomY: number
  ): void {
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
      ctx.fillStyle = getCachedLinearGradient(ctx, 'earth:fb', 0, 460, 0, 740, [
        [0, '#3e3328'],
        [0.28, '#282019'],
        [1, '#14100d'],
      ]);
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
        ctx.fillStyle = getCachedLinearGradient(ctx, 'earth:depth', 0, 440, 0, 760, [
          [0, 'rgba(18, 14, 10, 0.24)'],
          [0.5, 'rgba(12, 9, 7, 0.56)'],
          [1, 'rgba(8, 6, 5, 0.9)'],
        ]);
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
      for (let i = puddleStart; i < endIdx; i += 9) {
        const cover = sim.terrain.getCoverDepthAtIndex(i);
        if (cover < 14) continue;
        const wx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const pw = 16 + (i % 2) * 8;
        ctx.fillStyle = 'rgba(34, 44, 52, 0.52)';
        ctx.beginPath();
        ctx.ellipse(wx, gy + 1.2, pw, 2.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(165, 184, 196, 0.2)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(wx - pw * 0.5, gy + 0.7);
        ctx.lineTo(wx + pw * 0.4, gy + 0.7);
        ctx.stroke();
        // Gentle slow raindrop ripple ring
        const rip = (sim.time * 0.9 + (i * 0.29)) % 1;
        ctx.strokeStyle = `rgba(182, 200, 212, ${0.22 * (1 - rip)})`;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.ellipse(wx + ((i % 5) - 2) * 2.5, gy + 1.1, 2.2 + rip * (pw * 0.58), 0.6 + rip * 1.0, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      } finally {
        ctx.restore();
      }
    }

    // Top mud/scorch crust line (batched by color for crisp 60fps rendering)
    ctx.lineWidth = 4;
    let batchColor = '';
    for (let i = startIdx; i < endIdx; i++) {
      const sc = sim.terrain.scorch[i];
      const segColor = sc > 0.55 ? '#1e1b19' : i * TERRAIN_STEP < 3200 ? '#57643d' : '#574837';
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

    // Subtle BF1 rain-soaked overcast rim sheen along terrain lip so ground silhouettes read sharply
    ctx.strokeStyle = 'rgba(198, 220, 232, 0.22)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(startIdx * TERRAIN_STEP, sim.terrain.heights[startIdx] - 1.2);
    for (let i = startIdx + 1; i <= endIdx; i++) {
      ctx.lineTo(i * TERRAIN_STEP, sim.terrain.heights[i] - 1.2);
    }
    ctx.stroke();

    // World-index-aligned grass blades so panning NEVER strobes
    const grassStart = Math.max(0, Math.floor(startIdx / 3) * 3);
    ctx.strokeStyle = '#536239';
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
    for (const d of sim.terrain.bloodDecals) {
      if (!Number.isFinite(d.x) || !Number.isFinite(d.radius) || d.radius <= 0) continue;
      if (d.x < camLeft - 40 || d.x > camLeft + w + 40) continue;
      const gy = sim.terrain.getTerrainY(d.x);
      const slopeAng = Math.atan(sim.terrain.getTerrainSlope(d.x, 8));
      if (!Number.isFinite(gy) || !Number.isFinite(slopeAng)) continue;
      ctx.fillStyle = `rgba(76, 12, 16, ${clamp(d.alpha, 0, 0.6)})`;
      ctx.beginPath();
      ctx.ellipse(d.x, gy + 1, d.radius, 1.8, slopeAng, 0, Math.PI * 2);
      ctx.fill();
    }

    // Transient wet-mud boot footprints fading steadily in the rain
    if (sim.footprints && sim.footprints.length > 0) {
      for (const fp of sim.footprints) {
        if (!Number.isFinite(fp.x) || !Number.isFinite(fp.y) || !Number.isFinite(fp.alpha) || fp.alpha <= 0.01) continue;
        if (fp.x < camLeft - 24 || fp.x > camLeft + w + 24) continue;
        ctx.fillStyle = `rgba(18, 13, 10, ${clamp(fp.alpha, 0, 0.55)})`;
        ctx.beginPath();
        ctx.ellipse(fp.x, fp.y + 0.8, 3.4, 1.15, Number.isFinite(fp.slope) ? fp.slope : 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle raindrop micro-splashes bouncing off wet mud & trench boards (world-grid aligned, zero flicker!)
    if (sim.settings?.quality !== 'smooth') {
      const splashStep = 14;
      const sStart = Math.max(0, Math.floor(startIdx / splashStep) * splashStep);
      ctx.strokeStyle = 'rgba(195, 212, 224, 0.34)';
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

export function drawForegroundParallax(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    camLeft: number,
    _camTop: number,
    w: number,
    h: number
  ): void {
    if (sim.settings?.quality === 'smooth') return;
    // Subtle dark feathered bottom depth vignette + sparse passing reeds/barbed wire (never blocks gameplay!)
    const factor = 1.28;
    const spacing = 260;
    const first = Math.floor((camLeft * factor) / spacing) - 1;
    const last = Math.ceil((camLeft * factor + w) / spacing) + 1;
    ctx.save();
    const edgeShade = getCachedLinearGradient(ctx, `fg:${Math.round(h)}`, 0, h - 78, 0, h, [
      [0, 'rgba(8, 8, 10, 0)'],
      [1, 'rgba(8, 8, 10, 0.42)'],
    ]);
    ctx.fillStyle = edgeShade;
    ctx.fillRect(0, h - 78, w, 78);

    ctx.fillStyle = 'rgba(10, 10, 12, 0.56)';
    ctx.strokeStyle = 'rgba(12, 12, 14, 0.52)';
    for (let i = first; i <= last; i++) {
      const seed = Math.abs(Math.sin(i * 73.13 + 4.9) * 43758.5453) % 1;
      const sx = i * spacing - camLeft * factor + (seed - 0.5) * 52;
      const baseY = h + 6;
      if (seed < 0.32) {
        // Crooked barbed-wire fence stake + coiled foreground silhouette
        ctx.lineWidth = 3.6;
        ctx.beginPath();
        ctx.moveTo(sx, baseY);
        ctx.lineTo(sx + (seed - 0.16) * 26, baseY - 56 - seed * 26);
        ctx.stroke();
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        for (let a = 0; a < 3; a++) {
          ctx.arc(sx + 16 + a * 14, baseY - 18 - a * 3, 12, 0, Math.PI * 2);
        }
        ctx.stroke();
      } else if (seed < 0.78) {
        // Soft swaying wild grass blades near bottom frame edge
        const sway = Math.sin(sim.time * 1.45 + i * 1.7) * 5;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        for (let b = -3; b <= 3; b++) {
          const bh = 22 + Math.abs(Math.sin(i + b * 2.1)) * 28;
          ctx.moveTo(sx + b * 7, baseY);
          ctx.quadraticCurveTo(sx + b * 9 + sway * 0.45, baseY - bh * 0.55, sx + b * 12 + sway, baseY - bh);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
