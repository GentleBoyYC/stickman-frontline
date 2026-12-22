import type { PlayerNation, WorldLandmark } from '../core/types';
import type { WorldSimulation } from '../simulation/worldSim';
import { drawWavingFlag, resolveVisualFaction } from './flags';
import { getHybridPattern, getSoftSprite } from './textures';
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
      // Subtle top rain darkening & floor ledger lines (plus snowcap lip in winter)
      ctx.fillStyle = 'rgba(18, 17, 16, 0.35)';
      ctx.fillRect(b.x, topY, b.width, 10);
      if (sim.mapTheme === 'winter') {
        ctx.fillStyle = 'rgba(226, 236, 246, 0.84)';
        ctx.fillRect(b.x - 1, topY - 4, b.width + 2, 5);
      }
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
