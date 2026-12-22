import { MAP_ZONES } from '../core/constants';
import { clamp } from '../core/math';
import type { WorldSimulation } from '../simulation/worldSim';
import { getMapTheme } from './mapThemes';
import { getCachedLinearGradient, getSoftSprite } from './textures';
export function drawSkyAndParallax(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    camLeft: number,
    camTop: number,
    w: number,
    h: number
  ): void {
    const theme = getMapTheme(sim.mapTheme);
    // Biome-graded overcast sky across the 42km journey (warm base dusk -> damp ruins -> cold ash -> crimson HQ!)
    const px = sim.mode === 'campaign' ? clamp(sim.cameraX / 42000, 0, 1) : 0.1;
    const mixRGB = (a: [number, number, number], b: [number, number, number], t: number): string => {
      const k = clamp(t, 0, 1);
      return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)}, ${Math.round(a[1] + (b[1] - a[1]) * k)}, ${Math.round(a[2] + (b[2] - a[2]) * k)})`;
    };
    const { baseToVillage, midCorridor, frontlineToCitadel } = theme.sky;
    let topCol: string;
    let midCol: string;
    let botCol: string;
    if (px < 0.3) {
      const u = px / 0.3;
      topCol = mixRGB(baseToVillage.top, midCorridor.top, u);
      midCol = mixRGB(baseToVillage.mid, midCorridor.mid, u);
      botCol = mixRGB(baseToVillage.bot, midCorridor.bot, u);
    } else if (px < 0.65) {
      const u = (px - 0.3) / 0.35;
      topCol = mixRGB(midCorridor.top, frontlineToCitadel.top, u);
      midCol = mixRGB(midCorridor.mid, frontlineToCitadel.mid, u);
      botCol = mixRGB(midCorridor.bot, frontlineToCitadel.bot, u);
    } else {
      const u = (px - 0.65) / 0.35;
      if (theme.id === 'winter') {
        topCol = mixRGB(frontlineToCitadel.top, [46, 54, 68], u);
        midCol = mixRGB(frontlineToCitadel.mid, [94, 102, 114], u);
        botCol = mixRGB(frontlineToCitadel.bot, [158, 148, 148], u);
      } else {
        topCol = mixRGB(frontlineToCitadel.top, [30, 26, 30], u);
        midCol = mixRGB(frontlineToCitadel.mid, [64, 54, 54], u);
        botCol = mixRGB(frontlineToCitadel.bot, [118, 86, 74], u);
      }
    }

    const qPx = Math.round(px * 40);
    const qH = Math.round(h);
    const grad = getCachedLinearGradient(ctx, `sky:${theme.id}:${qPx}:${qH}`, 0, 0, 0, h, [
      [0, topCol],
      [0.44, midCol],
      [0.74, botCol],
      [1, theme.sky.bottomHex],
    ]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // BF1 backlit overcast storm-cloud break illuminating the distant skyline horizon
    const backlight = getCachedLinearGradient(ctx, `bl:${theme.id}:${qH}`, 0, h * 0.14, 0, h * 0.72, theme.sky.backlightStops);
    ctx.fillStyle = backlight;
    ctx.fillRect(0, h * 0.14, w, h * 0.58);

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
        const qSA = Math.round(sAlpha * 40);
        const beam = getCachedLinearGradient(ctx, `slb:${qH}:${qSA}`, 0, 0, 0, -h * 0.95, [
          [0, `rgba(255, 232, 185, ${qSA / 40})`],
          [1, 'rgba(255, 232, 185, 0)'],
        ]);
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
    const [er, eg, eb] = theme.sky.horizonEmberRgb;
    const horizonGlow = getCachedLinearGradient(ctx, `hg:${theme.id}:${qFlash}:${qH}`, 0, h * 0.28, 0, h * 0.72, [
      [0, 'rgba(255, 130, 55, 0)'],
      [0.65, `rgba(${er}, ${eg}, ${eb}, ${0.14 + (qFlash / 20) * 0.28})`],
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
    ctx.globalAlpha = theme.sky.farRidgeAlpha;
    ctx.fillStyle = theme.sky.farRidgeColor;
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
    ctx.globalAlpha = theme.sky.midHillAlpha;
    ctx.fillStyle = theme.sky.midHillColor;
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

    // Cool atmospheric perspective mist separating far hills from dark midground ruins
    const qHB = Math.round(horizonBase * 0.5) * 2;
    const valleyMist = getCachedLinearGradient(ctx, `vm:${theme.id}:${qHB}`, 0, qHB - 24, 0, qHB + 148, theme.sky.valleyMistStops);
    ctx.globalAlpha = 1;
    ctx.fillStyle = valleyMist;
    ctx.fillRect(0, qHB - 24, w, 172);

    // Subtle darker mid-ground slope bank
    ctx.globalAlpha = theme.sky.slopeBankAlpha;
    ctx.fillStyle = theme.sky.slopeBankColor;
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
    ctx.globalAlpha = theme.sky.silhouetteAlpha;
    ctx.fillStyle = theme.sky.silhouetteColor;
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
      ctx.fillStyle = theme.precipitation.villageLeafColor;
      const leafCount = isSmooth ? 7 : 14;
      for (let lf = 0; lf < leafCount; lf++) {
        const lx = ((lf * 197 + sim.time * (26 + (lf % 4) * 5) - camLeft * 0.65) % (w + 60) + (w + 60)) % (w + 60) - 30;
        const ly = ((lf * 113 + sim.time * (22 + (lf % 3) * 6) + Math.sin(sim.time * 1.8 + lf) * 14) % h + h) % h;
        ctx.beginPath();
        ctx.ellipse(lx, ly, 3.2, 1.5, sim.time + lf, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = theme.precipitation.emberColor;
      const emberBase = sim.cameraX > 25000 ? 34 : 20;
      const emberCount = isSmooth ? Math.floor(emberBase * 0.5) : emberBase;
      for (let m = 0; m < emberCount; m++) {
        const mx = ((m * 173 + sim.time * (18 + (m % 5) * 4) - camLeft * 0.5) % (w + 60) + (w + 60)) % (w + 60) - 30;
        const my = ((m * 97 - sim.time * (10 + (m % 3) * 5)) % h + h) % h;
        ctx.fillRect(mx, my, 2, 2);
      }
    }

    if (cloudBreak > 0.04) {
      const [cr, cg, cb] = theme.sky.cloudBreakRgb;
      const qCB = Math.round(cloudBreak * 20);
      const rayGrad = getCachedLinearGradient(ctx, `ray:${theme.id}:${Math.round(w)}:${qH}:${qCB}`, w * 0.3, 0, w * 0.55, h * 0.72, [
        [0, `rgba(${cr}, ${cg}, ${cb}, ${(qCB / 20) * 0.22})`],
        [1, `rgba(${cr}, ${cg}, ${cb}, 0)`],
      ]);
      ctx.fillStyle = rayGrad;
      ctx.fillRect(0, 0, w, h);
    }

    // Diagonal atmospheric precipitation (snowflakes for winter, rain streaks for rain)
    ctx.restore();
    const heavyRain = sim.mode === 'campaign' && sim.cameraX > 14000;
    const [pr, pg, pb] = theme.precipitation.streakRgb;
    if (theme.precipitation.kind === 'snow') {
      const baseSnowCount = heavyRain ? theme.precipitation.heavyCount : theme.precipitation.lightCount;
      const snowCount = isSmooth ? Math.floor(baseSnowCount * 0.45) : baseSnowCount;
      const snowAlpha = clamp((heavyRain ? theme.precipitation.heavyAlpha : theme.precipitation.lightAlpha) + mistStrength * 0.14, 0.35, 0.9);
      ctx.fillStyle = `rgba(${pr}, ${pg}, ${pb}, ${snowAlpha})`;
      ctx.beginPath();
      for (let s = 0; s < snowCount; s++) {
        const layer = s % 3;
        const speedY = 38 + layer * 24 + (heavyRain ? 26 : 0);
        const speedX = 48 + layer * 30 + (heavyRain ? 42 : 0);
        const flutter = Math.sin(sim.time * (1.2 + layer * 0.4) + s * 1.7) * (10 + layer * 4);
        const sx = (((s * 149 - sim.time * speedX + flutter - camLeft * (0.28 + layer * 0.14)) % (w + 80)) + (w + 80)) % (w + 80) - 40;
        const sy = (((s * 97 + sim.time * speedY) % (h + 40)) + (h + 40)) % (h + 40) - 20;
        const r = layer === 0 ? 1.15 : layer === 1 ? 1.8 : 2.5;
        ctx.moveTo(sx + r, sy);
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
      }
      ctx.fill();
    } else {
      const rainAlpha = (heavyRain ? theme.precipitation.heavyAlpha : theme.precipitation.lightAlpha) + mistStrength * 0.06;
      ctx.strokeStyle = `rgba(${pr}, ${pg}, ${pb}, ${rainAlpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const baseRainCount = heavyRain ? theme.precipitation.heavyCount : theme.precipitation.lightCount;
      const rainCount = isSmooth ? Math.floor(baseRainCount * 0.45) : baseRainCount;
      for (let r = 0; r < rainCount; r++) {
        const rx = ((r * 137 - sim.time * (heavyRain ? 130 : 88) - camLeft * 0.35) % (w + 80) + (w + 80)) % (w + 80) - 40;
        const ry = ((r * 89 + sim.time * (heavyRain ? 440 : 340)) % (h + 40)) - 20;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - (heavyRain ? 8 : 5), ry + (heavyRain ? 22 : 16));
      }
      ctx.stroke();
    }

    if (mistStrength > 0.18 && !isSmooth) {
      const [mr, mg, mb] = theme.sky.mistVeilBottomRgb;
      const qMV = Math.round(mistStrength * 20);
      const mistVeil = getCachedLinearGradient(ctx, `mv:${theme.id}:${qH}:${qMV}`, 0, h * 0.38, 0, h * 0.85, [
        [0, theme.sky.mistVeilTopRgba],
        [1, `rgba(${mr}, ${mg}, ${mb}, ${(qMV / 20) * theme.sky.mistVeilBottomScale})`],
      ]);
      ctx.fillStyle = mistVeil;
      ctx.fillRect(0, 0, w, h);
    }
  }

export function drawCanalWater(ctx: CanvasRenderingContext2D, sim: WorldSimulation, minX: number, maxX: number): void {
    const c = MAP_ZONES.canalCenter;
    if (maxX < c - 340 || minX > c + 340) return;
    const theme = getMapTheme(sim.mapTheme);
    const waterTop = 618;
    const grad = getCachedLinearGradient(ctx, `canal:${theme.id}`, 0, waterTop, 0, 680, [
      [0, theme.canal.topColor],
      [1, theme.canal.bottomColor],
    ]);
    ctx.fillStyle = grad;
    ctx.fillRect(c - 300, waterTop, 600, 65);
    ctx.strokeStyle = theme.canal.waveStroke;
    ctx.lineWidth = theme.canal.frozen ? 1.2 : 1;
    const [wr, wg, wb] = theme.canal.rippleRgb;
    if (theme.canal.frozen) {
      // Frozen glacial river sheet: pale snow-dusted banks + jagged ice fracture lines
      ctx.fillStyle = 'rgba(232, 242, 250, 0.58)';
      ctx.fillRect(c - 300, waterTop, 600, 6);
      ctx.beginPath();
      for (let wx = c - 270; wx < c + 260; wx += 68) {
        ctx.moveTo(wx, waterTop + 8);
        ctx.lineTo(wx + 24, waterTop + 26);
        ctx.lineTo(wx + 10, waterTop + 46);
        ctx.moveTo(wx + 24, waterTop + 26);
        ctx.lineTo(wx + 44, waterTop + 34);
      }
      ctx.stroke();
      ctx.strokeStyle = `rgba(${wr}, ${wg}, ${wb}, 0.35)`;
      ctx.beginPath();
      for (let wx = c - 260; wx < c + 260; wx += 84) {
        ctx.moveTo(wx, waterTop + 14);
        ctx.lineTo(wx + 32, waterTop + 12);
      }
      ctx.stroke();
    } else {
      for (let wx = c - 280; wx < c + 270; wx += 42) {
        const wave = Math.sin(sim.time * 2.2 + wx * 0.05) * 2;
        ctx.beginPath();
        ctx.moveTo(wx, waterTop + 5 + wave);
        ctx.lineTo(wx + 22, waterTop + 5 + wave);
        ctx.stroke();
        // Subtle raindrop surface ripple rings
        const rip = ((sim.time * 1.4 + wx * 0.013) % 1);
        ctx.strokeStyle = `rgba(${wr}, ${wg}, ${wb}, ${0.22 * (1 - rip)})`;
        ctx.beginPath();
        ctx.ellipse(wx + 12, waterTop + 14 + (wx % 20), 4 + rip * 14, 1.5 + rip * 3, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = theme.canal.waveStroke;
      }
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
          if (sim.mapTheme === 'winter') {
            ctx.fillStyle = 'rgba(226, 236, 244, 0.82)';
            ctx.beginPath();
            ctx.moveTo(tarpX - 30, gy - 50);
            ctx.quadraticCurveTo(tarpX + 1, gy - 41, tarpX + 32, gy - 39);
            ctx.lineTo(tarpX + 32, gy - 42);
            ctx.quadraticCurveTo(tarpX + 1, gy - 45, tarpX - 30, gy - 53);
            ctx.closePath();
            ctx.fill();
          }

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
