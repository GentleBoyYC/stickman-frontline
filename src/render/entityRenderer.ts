import { MAP_ZONES } from '../core/constants';
import { IFV_DOOR_LOCAL, TANK_HATCH_LOCAL } from '../entities/boarding';
import { clamp, type Vec2 } from '../core/math';
import type {
  Drone,
  FrontlineNode,
  PlayerNation,
  RagdollBody,
  Soldier,
  Vehicle,
  WeaponId,
} from '../core/types';
import type { WorldSimulation } from '../simulation/worldSim';
import { getCachedLinearGradient, getCachedRadialGradient, getHybridPattern, getSoftSprite } from './textures';
import { drawFactionEmblem, drawWavingFlag, resolveVisualFaction } from './flags';
export function drawDrone(ctx: CanvasRenderingContext2D, d: Drone, time: number): void {
    ctx.save();
    ctx.translate(d.x, d.y);
    const tilt = clamp(d.vx * 0.0022, -0.35, 0.35);
    ctx.rotate(tilt);

    // Compact dark quadcopter frame
    ctx.fillStyle = '#1b1d20';
    ctx.fillRect(-10, -2.5, 20, 4);
    ctx.fillRect(-4, 1, 8, 4); // Warhead / camera pod

    // Spinning rotor blades
    const span = 5 + Math.abs(Math.cos(d.rotorPhase)) * 5;
    ctx.strokeStyle = 'rgba(210, 220, 225, 0.65)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-9 - span, -4.5);
    ctx.lineTo(-9 + span, -4.5);
    ctx.moveTo(9 - span, -4.5);
    ctx.lineTo(9 + span, -4.5);
    ctx.stroke();

    // Faint blinking status LED (red for hostile, green for allied)
    if (Math.sin(time * (d.state === 'dive' ? 24 : 8)) > 0) {
      ctx.fillStyle = d.faction === 'enemies' ? '#ff3c3c' : '#6bff7b';
      ctx.beginPath();
      ctx.arc(0, 2, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

export function drawFrontlineNodes(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    nodes: FrontlineNode[],
    minX: number,
    maxX: number,
    soldierMap?: Map<number, Soldier>
  ): void {
    for (const n of nodes) {
      if (!Number.isFinite(n.x) || !Number.isFinite(n.y)) continue;
      if (n.x < minX - 180 || n.x > maxX + 180) continue;
      if (n.kind === 'enemy_hq') {
        drawEnemyHqBunker(ctx, sim, n);
        continue;
      }
      if (n.kind === 'aid_station') {
        // Canvas medical tent
        ctx.fillStyle = '#3b4236';
        ctx.beginPath();
        ctx.moveTo(n.x - 42, n.y);
        ctx.lineTo(n.x - 32, n.y - 42);
        ctx.lineTo(n.x, n.y - 54);
        ctx.lineTo(n.x + 32, n.y - 42);
        ctx.lineTo(n.x + 42, n.y);
        ctx.closePath();
        ctx.fill();
        // Red cross emblem
        ctx.fillStyle = '#b92b2b';
        ctx.fillRect(n.x - 3, n.y - 36, 6, 18);
        ctx.fillRect(n.x - 9, n.y - 30, 18, 6);
      } else if (n.kind === 'gear_rack') {
        // Subtle warm breathing glow guides new campaign players silently before they equip!
        const playerObj = sim.getPlayer();
        if (sim.mode === 'campaign' && playerObj && !playerObj.gearChecked) {
          const gp = 0.25 + 0.2 * Math.sin(sim.time * 4.2);
          const gg = ctx.createRadialGradient(n.x, n.y - 24, 6, n.x, n.y - 24, 72);
          gg.addColorStop(0, `rgba(235, 196, 108, ${gp})`);
          gg.addColorStop(1, 'rgba(235, 196, 108, 0)');
          ctx.fillStyle = gg;
          ctx.beginPath();
          ctx.arc(n.x, n.y - 24, 72, 0, Math.PI * 2);
          ctx.fill();
        }
        // Armory wooden bench & vertical rifle rack silhouettes
        ctx.fillStyle = '#3b3228';
        ctx.fillRect(n.x - 42, n.y - 14, 84, 14);
        ctx.strokeStyle = '#252624';
        ctx.lineWidth = 2.6;
        for (const rx of [-28, -14, 0, 14, 28]) {
          ctx.beginPath();
          ctx.moveTo(n.x + rx, n.y - 14);
          ctx.lineTo(n.x + rx + 2, n.y - 44);
          ctx.stroke();
        }
        ctx.fillStyle = '#535e40';
        ctx.fillRect(n.x - 36, n.y - 22, 16, 8);
      } else if (n.kind === 'fuel_depot') {
        // Spare olive & crimson fuel barrels beside pump hose
        ctx.fillStyle = '#7e2f26';
        ctx.fillRect(n.x - 24, n.y - 24, 14, 24);
        ctx.fillStyle = '#485239';
        ctx.fillRect(n.x - 6, n.y - 24, 14, 24);
        ctx.fillStyle = '#7e2f26';
        ctx.fillRect(n.x + 12, n.y - 20, 12, 20);
      } else if (n.kind === 'ammo_dump') {
        ctx.fillStyle = '#3e4232';
        ctx.fillRect(n.x - 24, n.y - 20, 22, 20);
        ctx.fillRect(n.x + 2, n.y - 16, 22, 16);
        ctx.fillRect(n.x - 12, n.y - 34, 22, 14);
        ctx.strokeStyle = '#d3b25a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(n.x - 10, n.y - 32, 18, 10);
      } else if (n.kind === 'mortar_pit') {
        // Fortified enemy mortar emplacement (destructible to silence enemy barrages!)
        if (n.hp <= 0) {
          ctx.fillStyle = '#2d2825';
          ctx.fillRect(n.x - 36, n.y - 12, 72, 12);
          ctx.strokeStyle = '#1b1a18';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(n.x - 8, n.y - 10);
          ctx.lineTo(n.x + 22, n.y - 6);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#473e38';
          for (let col = -3; col <= 3; col++) {
            ctx.beginPath();
            ctx.roundRect(n.x + col * 11 - 5, n.y - 10, 12, 9, 3);
            ctx.roundRect(n.x + col * 11 - 5, n.y - 19, 12, 9, 3);
            ctx.fill();
          }
          // Heavy tilted mortar tube & baseplate
          ctx.fillStyle = '#202224';
          ctx.fillRect(n.x - 10, n.y - 8, 20, 6);
          ctx.save();
          ctx.translate(n.x, n.y - 10);
          ctx.rotate(-0.88);
          ctx.fillStyle = '#2b2d30';
          ctx.fillRect(-4, -36, 8, 36);
          ctx.fillRect(-5, -38, 10, 5);
          if (n.cooldown > 0.05) {
            ctx.fillStyle = 'rgba(255, 208, 118, 0.9)';
            ctx.beginPath();
            ctx.arc(0, -40, 11, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          // Small integrity bar when damaged or close
          if (Math.abs(sim.cameraX - n.x) < 950 || n.hp < n.maxHp) {
            const mr = clamp(n.hp / n.maxHp, 0, 1);
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(n.x - 24, n.y - 54, 48, 4);
            ctx.fillStyle = '#d4624c';
            ctx.fillRect(n.x - 24, n.y - 54, 48 * mr, 4);
          }
        }
      } else if (n.kind === 'mg_nest') {
        // Sandbagged bunker wall + recessed firing slit + tripod-mounted heavy MG silhouette!
        const dir = n.faction === 'allies' ? 1 : -1;
        if (n.hp <= 0) {
          // Collapsed rubble & bent sandbags waiting to be rebuilt via [E]!
          ctx.fillStyle = '#38322c';
          ctx.fillRect(n.x - 32, n.y - 11, 64, 11);
          ctx.fillStyle = '#53493a';
          ctx.beginPath();
          ctx.roundRect(n.x - 24, n.y - 14, 15, 7, 3);
          ctx.roundRect(n.x + 8, n.y - 12, 16, 7, 3);
          ctx.fill();
          if (n.faction === 'allies') {
            ctx.font = '600 10px "Segoe UI", sans-serif';
            ctx.fillStyle = '#d9b65c';
            ctx.textAlign = 'center';
            ctx.fillText('受损 · [E] 重建', n.x, n.y - 24);
          }
          continue;
        }
        ctx.fillStyle = n.faction === 'allies' ? '#363b34' : '#3a3232';
        ctx.fillRect(n.x - 36, n.y - 30, 72, 30);
        // Stacked sandbag breastwork with dark seams & soft top rain glint
        ctx.fillStyle = '#5a5040';
        ctx.strokeStyle = '#241f18';
        ctx.lineWidth = 1;
        for (let row = 0; row < 3; row++) {
          for (let col = -2; col <= 2; col++) {
            ctx.beginPath();
            ctx.roundRect(n.x + col * 13 - 6, n.y - 8 - row * 8, 13, 8, 3);
            ctx.fill();
            ctx.stroke();
          }
        }
        ctx.strokeStyle = 'rgba(205, 198, 178, 0.22)';
        ctx.beginPath();
        ctx.moveTo(n.x - 28, n.y - 24);
        ctx.lineTo(n.x + 28, n.y - 24);
        ctx.stroke();
        ctx.fillStyle = '#151718';
        ctx.fillRect(n.x - 20, n.y - 24, 40, 9);
        // Tripod heavy machine gun barrel raised slightly over sandbag breastwork (tracks operator aim!)
        const opCandidate = n.operatorId !== null
          ? (soldierMap ? soldierMap.get(n.operatorId) : sim.soldiers.find((s) => s.id === n.operatorId))
          : undefined;
        const operator = opCandidate && opCandidate.alive ? opCandidate : undefined;
        const barrelAng = operator
          ? operator.aimAngle
          : dir === 1 ? -0.04 : Math.PI + 0.04;
        ctx.strokeStyle = '#1e2021';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(n.x, n.y - 16);
        ctx.lineTo(n.x - dir * 9, n.y - 2);
        ctx.moveTo(n.x, n.y - 16);
        ctx.lineTo(n.x + dir * 11, n.y - 2);
        ctx.stroke();

        ctx.save();
        try {
          ctx.translate(n.x, n.y - 26);
          ctx.rotate(barrelAng);
          const heat = clamp(sim.mgHeat.get(n.id) ?? 0, 0, 1);
          ctx.fillStyle = heat > 0.25
            ? `rgb(${Math.round(28 + heat * 222)}, ${Math.round(31 + heat * 64)}, ${Math.round(32 - heat * 18)})`
            : '#1c1f20';
          ctx.fillRect(-8, -2.5, 36, 4.5);
          if (heat > 0.42) {
            const glowSpr = getSoftSprite('glow_amber');
            if (glowSpr) {
              ctx.save();
              try {
                ctx.globalCompositeOperation = 'lighter';
                ctx.globalAlpha = clamp((heat - 0.42) * 0.72, 0, 0.42);
                ctx.drawImage(glowSpr, -8, -16, 48, 32);
              } finally {
                ctx.restore();
              }
            }
          }
          if (n.cooldown > 0.04) {
            ctx.fillStyle = 'rgba(255, 224, 130, 0.9)';
            ctx.beginPath();
            ctx.arc(31, 0, 6.5, 0, Math.PI * 2);
            ctx.fill();
          }
          // Open feed-tray lid silhouette while changing belt
          const mgReload = sim.mgReloadTimer.get(n.id) ?? 0;
          if (mgReload > 0) {
            ctx.fillStyle = '#33383a';
            ctx.beginPath();
            ctx.moveTo(-2, -2.5);
            ctx.lineTo(-9, -11);
            ctx.lineTo(-6, -12);
            ctx.lineTo(1, -2.5);
            ctx.closePath();
            ctx.fill();
          }
        } finally {
          ctx.restore();
        }

        // Ammo tin beside tripod
        const nodeVf = resolveVisualFaction(n.faction, sim.playerNation);
        ctx.fillStyle = nodeVf === 'allies' ? '#4c5637' : '#583b3b';
        ctx.fillRect(n.x - dir * 16 - 4, n.y - 24, 8, 7);
        // Small fluttering faction war flag anchored behind sandbag breastwork
        const fx = n.x - dir * 32;
        ctx.strokeStyle = '#2d261f';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(fx, n.y - 16);
        ctx.lineTo(fx, n.y - 62);
        ctx.stroke();
        drawWavingFlag(ctx, nodeVf, 'war', fx, n.y - 60, 26, 15, sim.time * 3.8 + n.id, dir);
        const mgReloadBar = sim.mgReloadTimer.get(n.id) ?? 0;
        if (mgReloadBar > 0) {
          const prog = 1 - clamp(mgReloadBar / 3.2, 0, 1);
          ctx.fillStyle = 'rgba(18, 20, 20, 0.72)';
          ctx.fillRect(n.x - 18, n.y - 46, 36, 4);
          ctx.fillStyle = '#e5b858';
          ctx.fillRect(n.x - 18, n.y - 46, 36 * prog, 4);
        } else if (n.faction === 'allies' && n.ammo <= 12) {
          ctx.font = '700 10px "Segoe UI", sans-serif';
          ctx.fillStyle = '#f08a6c';
          ctx.textAlign = 'center';
          ctx.fillText('缺弹', n.x, n.y - 52);
        }
      }

      // Subtle supply gauge bar if allied frontline node needs ammo
      if (n.faction === 'allies' && n.maxAmmo > 0 && n.x > 3000) {
        const ratio = clamp(n.ammo / n.maxAmmo, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(n.x - 22, n.y - 46, 44, 4);
        ctx.fillStyle = ratio < 0.25 ? '#e04f3e' : '#d6b458';
        ctx.fillRect(n.x - 22, n.y - 46, 44 * ratio, 4);
      }
    }
  }

export function drawEnemyHqBunker(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    n: FrontlineNode
  ): void {
    const ratio = clamp(n.hp / n.maxHp, 0, 1);
    const destroyed = n.hp <= 0;
    const x = n.x;
    const y = n.y;

    ctx.save();
    if (destroyed) {
      // Collapsed reinforced concrete ruin slab & twisted rebar
      ctx.fillStyle = '#2d2a28';
      ctx.beginPath();
      ctx.moveTo(x - 128, y + 6);
      ctx.lineTo(x - 112, y - 34);
      ctx.lineTo(x - 42, y - 48);
      ctx.lineTo(x + 28, y - 32);
      ctx.lineTo(x + 118, y - 24);
      ctx.lineTo(x + 128, y + 6);
      ctx.closePath();
      ctx.fill();

      // Broken rebar sticks & glowing ember core
      ctx.strokeStyle = '#181615';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x - 52, y - 44);
      ctx.lineTo(x - 66, y - 76);
      ctx.moveTo(x - 12, y - 38);
      ctx.lineTo(x + 4, y - 68);
      ctx.moveTo(x + 62, y - 28);
      ctx.lineTo(x + 76, y - 58);
      ctx.stroke();

      const glow = 0.25 + 0.14 * Math.sin(sim.time * 5.2);
      const ember = ctx.createRadialGradient(x - 10, y - 18, 4, x - 10, y - 18, 72);
      ember.addColorStop(0, `rgba(255, 118, 42, ${glow})`);
      ember.addColorStop(1, 'rgba(255, 80, 20, 0)');
      ctx.fillStyle = ember;
      ctx.beginPath();
      ctx.arc(x - 10, y - 18, 72, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    // Main reinforced concrete command fortress (240x114) with weathered masonry texture
    ctx.fillStyle = '#3b3735';
    ctx.beginPath();
    ctx.moveTo(x - 120, y + 6);
    ctx.lineTo(x - 110, y - 92);
    ctx.lineTo(x - 76, y - 114);
    ctx.lineTo(x + 86, y - 114);
    ctx.lineTo(x + 120, y - 88);
    ctx.lineTo(x + 120, y + 6);
    ctx.closePath();
    ctx.fill();
    const hqWallPat = getHybridPattern(ctx, 'masonry');
    if (hqWallPat) {
      ctx.save();
      ctx.globalAlpha = 0.56;
      ctx.fillStyle = hqWallPat;
      ctx.fill();
      ctx.restore();
    }

    // Sloped concrete cap & darker blast side
    ctx.fillStyle = '#4c4642';
    ctx.fillRect(x - 78, y - 116, 166, 12);
    ctx.fillStyle = '#292625';
    ctx.fillRect(x + 68, y - 104, 52, 110);

    // Armored blast door on the left approach facing allied forces
    ctx.fillStyle = '#202122';
    ctx.fillRect(x - 94, y - 52, 46, 54);
    ctx.strokeStyle = '#5c554c';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 94, y - 52, 46, 54);

    // Warm command slit windows (flicker slightly when damaged)
    const slitGlow = ratio < 0.4 && Math.sin(sim.time * 18) > 0.2 ? 'rgba(255, 130, 56, 0.35)' : 'rgba(232, 92, 58, 0.85)';
    ctx.fillStyle = slitGlow;
    ctx.fillRect(x - 54, y - 86, 52, 9);
    ctx.fillRect(x + 16, y - 86, 42, 9);

    // Subtle banner/stripe insignia (HQ nation's emblem on bunker face)
    const hqVf = resolveVisualFaction(n.faction, sim.playerNation);
    drawFactionEmblem(ctx, hqVf, x + 14, y - 53, 14);

    // Tall roof flagpole flying the waving defending National Flag!
    ctx.strokeStyle = '#2a2625';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 66, y - 116);
    ctx.lineTo(x - 66, y - 196);
    ctx.stroke();
    ctx.fillStyle = '#c9c2b4';
    ctx.beginPath();
    ctx.arc(x - 66, y - 197.5, 2.5, 0, Math.PI * 2);
    ctx.fill();
    drawWavingFlag(ctx, hqVf, 'national', x - 67, y - 194, 52, 34, sim.time * 3.1 + 0.7, -1);

    // Twin radio/radar masts on roof with pulsing warning beacon
    ctx.strokeStyle = '#232426';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x - 28, y - 116);
    ctx.lineTo(x - 28, y - 168);
    ctx.moveTo(x + 42, y - 116);
    ctx.lineTo(x + 42, y - 186);
    ctx.moveTo(x + 28, y - 154);
    ctx.lineTo(x + 56, y - 164);
    ctx.stroke();

    const beaconPulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(sim.time * 4.5));
    ctx.fillStyle = `rgba(255, 72, 56, ${beaconPulse})`;
    ctx.beginPath();
    ctx.arc(x + 42, y - 188, 4, 0, Math.PI * 2);
    ctx.fill();

    // Structural damage cracks as HP drops
    if (ratio < 0.78) {
      ctx.strokeStyle = '#141211';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x - 62, y - 110);
      ctx.lineTo(x - 48, y - 78);
      ctx.lineTo(x - 56, y - 52);
      if (ratio < 0.48) {
        ctx.moveTo(x + 24, y - 112);
        ctx.lineTo(x + 12, y - 68);
        ctx.lineTo(x + 28, y - 34);
        ctx.moveTo(x - 108, y - 64);
        ctx.lineTo(x - 74, y - 58);
      }
      ctx.stroke();
    }

    // Planted demolition charge blinking pack & countdown ring!
    if (sim.hqChargeActive) {
      const urg = clamp(1 - sim.hqChargeTimer / 8, 0, 1);
      const blink = Math.sin(sim.time * (8 + urg * 22)) > 0;
      const cx = x - 68;
      const cy = y - 26;
      ctx.fillStyle = '#383028';
      ctx.fillRect(cx - 7, cy - 5, 14, 10);
      ctx.fillStyle = blink ? '#ff4f38' : '#ffd26b';
      ctx.beginPath();
      ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle countdown pulse ring & numeric seconds
      ctx.strokeStyle = `rgba(255, 130, 62, ${blink ? 0.72 : 0.3})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, 14 + (1 - (sim.hqChargeTimer % 1)) * 24, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = '700 13px "Segoe UI", sans-serif';
      ctx.fillStyle = '#ffe29c';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.ceil(sim.hqChargeTimer)}s`, cx, cy - 18);
    }

    // Clean armor integrity bar when close or damaged
    const distToCam = Math.abs(sim.cameraX - x);
    if (distToCam < 1050 || ratio < 0.99) {
      const bw = 136;
      ctx.fillStyle = 'rgba(10, 12, 14, 0.72)';
      ctx.fillRect(x - bw * 0.5, y - 134, bw, 6);
      ctx.fillStyle = ratio < 0.35 ? '#e04f3e' : '#c95c48';
      ctx.fillRect(x - bw * 0.5 + 1, y - 133, (bw - 2) * ratio, 4);
      ctx.font = '600 11px "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(238, 226, 206, 0.88)';
      ctx.textAlign = 'center';
      ctx.fillText(n.name || (n.faction === 'allies' ? '赤铁总指挥部' : '敌军总指挥部'), x, y - 142);
    }
    ctx.restore();
  }

export function drawVehicle(
    ctx: CanvasRenderingContext2D,
    v: Vehicle,
    soldiers: Soldier[],
    showInterior: boolean,
    soldierMap?: Map<number, Soldier>,
    playerNation: PlayerNation = 'qingyuan'
  ): void {
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.angle)) return;
    const vf = resolveVisualFaction(v.faction, playerNation);

    if (v.kind === 'tank') {
      ctx.save();
      try {
      // Soft dark undercarriage contact shadow (anchors heavy armor solidly onto mud)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.44)';
      ctx.beginPath();
      ctx.ellipse(v.x, v.y + 1.5, 118, 9.5, v.angle, 0, Math.PI * 2);
      ctx.fill();
      // Tank continuous caterpillar track belt + 7 road wheels
      const cosA = Math.cos(v.angle);
      ctx.fillStyle = '#141615';
      ctx.beginPath();
      for (let i = 0; i < v.wheelOffsets.length; i++) {
        const wx = v.x + v.wheelOffsets[i] * cosA;
        const wy = v.wheelYs[i] - 9;
        if (i === 0) ctx.moveTo(wx - 12, wy - 10);
        ctx.lineTo(wx, wy - 10);
      }
      for (let i = v.wheelOffsets.length - 1; i >= 0; i--) {
        const wx = v.x + v.wheelOffsets[i] * cosA;
        const wy = v.wheelYs[i] - 9;
        ctx.lineTo(wx, wy + 10);
      }
      ctx.closePath();
      ctx.fill();

      const wheelSpin = v.x * 0.085;
      for (let i = 0; i < v.wheelOffsets.length; i++) {
        const wx = v.x + v.wheelOffsets[i] * cosA;
        const wy = v.wheelYs[i] - 10;
        ctx.fillStyle = '#202421';
        ctx.beginPath();
        ctx.arc(wx, wy, 10.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#535c4e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
        ctx.stroke();
        // Rotating lug spoke showing real wheel rolling motion
        ctx.strokeStyle = '#6c7466';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(wx - Math.cos(wheelSpin + i) * 7, wy - Math.sin(wheelSpin + i) * 7);
        ctx.lineTo(wx + Math.cos(wheelSpin + i) * 7, wy + Math.sin(wheelSpin + i) * 7);
        ctx.stroke();
      }

      const dirSign = v.faction === 'enemies' ? -1 : 1;
      ctx.translate(v.x, v.y);
      ctx.rotate(v.angle);
      ctx.scale(dirSign, 1);

      // Tank heavy cast turret + recoiling 120mm cannon with muzzle brake
      ctx.save();
      try {
      ctx.translate(8, -64);
      const localTurretAng =
        v.faction === 'enemies' ? Math.PI - (v.turretAngle - v.angle) : v.turretAngle - v.angle;
      ctx.rotate(localTurretAng);
      const recoilOffset = v.cannonRecoil * 14;
      // 120mm barrel
      ctx.fillStyle = '#2a3029';
      ctx.fillRect(20 - recoilOffset, -4.5, 64, 7.5);
      // Bore evacuator & muzzle brake
      ctx.fillStyle = '#384036';
      ctx.fillRect(42 - recoilOffset, -6, 14, 10.5);
      ctx.fillRect(80 - recoilOffset, -6.5, 9, 11.5);
      // Turret body with matching rolled-steel texture, top rain sheen & gunner optics
      ctx.fillStyle = v.destroyed ? '#221f1d' : vf === 'allies' ? '#414d36' : '#4a4141';
      ctx.strokeStyle = '#141714';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-42, 6);
      ctx.lineTo(-34, -18);
      ctx.lineTo(24, -18);
      ctx.lineTo(38, -2);
      ctx.lineTo(34, 8);
      ctx.closePath();
      ctx.fill();
      const turretArmorPat = getHybridPattern(ctx, 'armor');
      if (turretArmorPat) {
        ctx.save();
        try {
          ctx.globalAlpha = v.destroyed ? 0.25 : 0.4;
          ctx.fillStyle = turretArmorPat;
          ctx.fill();
        } finally {
          ctx.restore();
        }
      }
      ctx.stroke();
      ctx.strokeStyle = 'rgba(210, 224, 212, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-33, -17);
      ctx.lineTo(23, -17);
      ctx.stroke();
      ctx.fillStyle = '#1b2224';
      ctx.fillRect(10, -14, 9, 4);

      // Cupola collar & hinged armored hatch lid (opens smoothly when boarding/exiting!)
      const hx = TANK_HATCH_LOCAL.hatchHingeTurretX; // -22
      const hy = TANK_HATCH_LOCAL.hatchHingeTurretY; // -22
      const hw = TANK_HATCH_LOCAL.hatchWidth; // 28
      // Cupola rim collar
      ctx.fillStyle = v.destroyed ? '#1b1918' : vf === 'allies' ? '#36402d' : '#3d3434';
      ctx.fillRect(hx - 2, hy, hw + 4, 6);
      ctx.strokeStyle = '#141614';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(hx - 2, hy, hw + 4, 6);

      // Interior glow rising from open tank cupola shaft
      if (v.hatchOpen > 0.06 && !v.destroyed) {
        const shaftGlow = ctx.createLinearGradient(hx + hw * 0.5, hy, hx + hw * 0.5, hy - 34 * v.hatchOpen);
        shaftGlow.addColorStop(0, `rgba(255, 118, 52, ${0.55 * v.hatchOpen})`);
        shaftGlow.addColorStop(1, 'rgba(255, 90, 40, 0)');
        ctx.fillStyle = shaftGlow;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(hx - 10 * v.hatchOpen, hy - 34 * v.hatchOpen);
        ctx.lineTo(hx + hw + 10 * v.hatchOpen, hy - 34 * v.hatchOpen);
        ctx.lineTo(hx + hw, hy);
        ctx.closePath();
        ctx.fill();

        // Dark hatch opening cavity
        ctx.fillStyle = '#120d0c';
        ctx.fillRect(hx + 2, hy + 1, hw - 4, 5);
      }

      // Hinged steel hatch lid with interior locking wheel
      ctx.save();
      try {
        ctx.translate(hx, hy);
        ctx.rotate(-v.hatchOpen * 2.08);
        ctx.fillStyle = v.destroyed ? '#1e1c1b' : vf === 'allies' ? '#4f5d42' : '#534747';
        ctx.strokeStyle = '#141614';
        ctx.lineWidth = 1.6;
        ctx.fillRect(0, -4, hw, 4.5);
        ctx.strokeRect(0, -4, hw, 4.5);
        // Interior grab wheel / locking dog underneath lid
        ctx.fillStyle = '#242624';
        ctx.fillRect(hw * 0.5 - 5, 0.5, 10, 2.5);
      } finally {
        ctx.restore();
      }
      } finally {
        ctx.restore();
      }

      // Heavy sloped Tank Hull + seamless weathered armor plate texture + weld seams & rivets
      const tankBase = v.destroyed ? '#221f1d' : vf === 'allies' ? '#49573b' : '#4d4141';
      ctx.fillStyle = tankBase;
      ctx.strokeStyle = '#141614';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-124, -14);
      ctx.lineTo(-112, -52);
      ctx.lineTo(86, -52);
      ctx.lineTo(132, -28);
      ctx.lineTo(122, -6);
      ctx.lineTo(-120, -6);
      ctx.closePath();
      ctx.fill();
      const armorPat = getHybridPattern(ctx, 'armor');
      if (armorPat) {
        ctx.save();
        ctx.globalAlpha = v.destroyed ? 0.3 : 0.44;
        ctx.fillStyle = armorPat;
        ctx.fill();
        // Subtle rain-lit top armor sheen + muddy lower hull fade (zero clip!)
        const gradHull = getCachedLinearGradient(ctx, 'tank:hull', 0, -52, 0, -6, [
          [0, 'rgba(210, 224, 212, 0.14)'],
          [0.55, 'rgba(0, 0, 0, 0)'],
          [1, 'rgba(42, 33, 24, 0.56)'],
        ]);
        ctx.globalAlpha = 1;
        ctx.fillStyle = gradHull;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();

      // Armored side skirt plates with segmented panel seams & rivets
      ctx.fillStyle = vf === 'allies' ? '#36412d' : '#3a3131';
      ctx.fillRect(-114, -18, 226, 13);
      ctx.strokeStyle = 'rgba(18, 20, 18, 0.65)';
      ctx.lineWidth = 1.2;
      for (let sx = -76; sx <= 90; sx += 38) {
        ctx.beginPath();
        ctx.moveTo(sx, -18);
        ctx.lineTo(sx, -5);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(195, 205, 190, 0.25)';
      for (let rx = -104; rx <= 104; rx += 26) {
        ctx.fillRect(rx, -16, 1.5, 1.5);
        ctx.fillRect(rx, -47, 1.5, 1.5);
      }

      // Rear exhaust pipe & welded hull grab-rail + fender climbing step matching boarding IK handholds!
      ctx.fillStyle = '#252624';
      ctx.fillRect(-118, -32, 8, 5);
      ctx.strokeStyle = vf === 'allies' ? '#6d7860' : '#6f6160';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-116, -24);
      ctx.lineTo(-112, -46);
      ctx.moveTo(-125, -14);
      ctx.lineTo(-115, -14);
      ctx.stroke();

      if (showInterior && !v.destroyed) {
        ctx.fillStyle = 'rgba(26, 16, 14, 0.92)';
        ctx.fillRect(-52, -46, 102, 26);
        ctx.fillStyle = 'rgba(255, 195, 95, 0.78)';
        ctx.font = '700 11px monospace';
        ctx.fillText('炮塔战斗室 · 装填待命', -44, -29);
      } else {
        drawFactionEmblem(ctx, vf, 22, -32, 9);
        ctx.save();
        try {
          ctx.scale(dirSign, 1);
          ctx.fillStyle = 'rgba(235, 232, 215, 0.62)';
          ctx.font = '700 11px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(v.callsign, -32 * dirSign, -28);
        } finally {
          ctx.restore();
        }
      }

      if (!v.destroyed) {
        const col = vf === 'allies' ? '255, 240, 190' : '255, 195, 155';
        ctx.fillStyle = getCachedLinearGradient(ctx, `tank:beam:${v.faction}`, 128, -32, 320, -10, [
          [0, `rgba(${col}, 0.25)`],
          [1, `rgba(${col}, 0)`],
        ]);
        ctx.beginPath();
        ctx.moveTo(128, -32);
        ctx.lineTo(320, -62);
        ctx.lineTo(320, 18);
        ctx.closePath();
        ctx.fill();
      }
    } finally {
      ctx.restore();
    }

      if (v.hp < v.maxHp && !v.destroyed) {
        const r = clamp(v.hp / v.maxHp, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(v.x - 42, v.y - 94, 84, 4);
        ctx.fillStyle = v.immobilized ? '#e88b2e' : '#7ba65b';
        ctx.fillRect(v.x - 42, v.y - 94, 84 * r, 4);
      }
      if (!v.destroyed && v.faction === 'allies' && v.x < MAP_ZONES.baseEnd) {
        const fr = clamp(v.fuel / v.maxFuel, 0, 1);
        ctx.fillStyle = 'rgba(0,0,0,0.62)';
        ctx.fillRect(v.x - 36, v.y - 118, 72, 4);
        ctx.fillStyle = fr < 0.8 ? '#d68b3e' : '#7ba65b';
        ctx.fillRect(v.x - 36, v.y - 118, 72 * fr, 4);
        ctx.font = '600 10px "Segoe UI", sans-serif';
        ctx.fillStyle = 'rgba(236, 226, 204, 0.84)';
        ctx.textAlign = 'center';
        ctx.fillText(`油 ${Math.round(v.fuel)}% · 弹 ${v.turretAmmo}/${v.maxTurretAmmo}`, v.x, v.y - 125);
      }
      return;
    }

    // Soft dark undercarriage contact shadow under IFV hull
    ctx.save();
    try {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.40)';
    ctx.beginPath();
    ctx.ellipse(v.x, v.y + 1.5, 102, 8, v.angle, 0, Math.PI * 2);
    ctx.fill();
    // Draw IFV suspension road wheels directly on ground with rotating lug spokes
    const ifvSpin = v.x * 0.095;
    for (let i = 0; i < v.wheelOffsets.length; i++) {
      const wx = v.x + v.wheelOffsets[i];
      const wy = v.wheelYs[i] - 10;
      ctx.fillStyle = '#1c1e1d';
      ctx.beginPath();
      ctx.arc(wx, wy, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4e544c';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(wx, wy, 5.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#687062';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(wx - Math.cos(ifvSpin + i) * 8, wy - Math.sin(ifvSpin + i) * 8);
      ctx.lineTo(wx + Math.cos(ifvSpin + i) * 8, wy + Math.sin(ifvSpin + i) * 8);
      ctx.stroke();
    }

    // Chassis transform (mirror enemy IFVs so nose & cannon face LEFT toward allied lines!)
    const ifvDirSign = v.faction === 'enemies' ? -1 : 1;
    ctx.translate(v.x, v.y);
    ctx.rotate(v.angle);
    ctx.scale(ifvDirSign, 1);

    // Turret & 30mm Autocannon
    ctx.save();
    try {
      ctx.translate(14, -56);
      const ifvTurretAng =
        v.faction === 'enemies' ? Math.PI - (v.turretAngle - v.angle) : v.turretAngle - v.angle;
      ctx.rotate(ifvTurretAng);
      ctx.fillStyle = vf === 'allies' ? '#3d4735' : '#433e3d';
      ctx.strokeStyle = '#181a18';
      ctx.lineWidth = 1.4;
      ctx.fillRect(-22, -12, 42, 18);
      const ifvTurretPat = getHybridPattern(ctx, 'armor');
      if (ifvTurretPat) {
        ctx.save();
        try {
          ctx.globalAlpha = 0.36;
          ctx.fillStyle = ifvTurretPat;
          ctx.fillRect(-22, -12, 42, 18);
        } finally {
          ctx.restore();
        }
      }
      ctx.strokeRect(-22, -12, 42, 18);
      ctx.strokeStyle = 'rgba(205, 222, 208, 0.2)';
      ctx.beginPath();
      ctx.moveTo(-21, -11);
      ctx.lineTo(19, -11);
      ctx.stroke();
      ctx.fillStyle = '#252926';
      ctx.fillRect(18, -5, 32, 5);
    } finally {
      ctx.restore();
    }

    // Armored Hull Silhouette with seamless weathered rolled-steel texture, panel seams & mud splatter
    const hullColor = v.destroyed ? '#221f1d' : vf === 'allies' ? '#49553e' : '#4c4645';
    ctx.fillStyle = hullColor;
    ctx.strokeStyle = '#161816';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-104, -10);
    ctx.lineTo(-96, -46);
    ctx.lineTo(74, -46);
    ctx.lineTo(108, -22);
    ctx.lineTo(102, -4);
    ctx.lineTo(-100, -4);
    ctx.closePath();
    ctx.fill();
    const ifvArmorPat = getHybridPattern(ctx, 'armor');
    if (ifvArmorPat) {
      ctx.save();
      ctx.globalAlpha = v.destroyed ? 0.3 : 0.45;
      ctx.fillStyle = ifvArmorPat;
      ctx.fill();
      // Rain-lit upper edge highlight & damp mud weathering along lower skirt (zero clip!)
      ctx.globalAlpha = 1;
      ctx.fillStyle = getCachedLinearGradient(ctx, 'ifv:hull', 0, -46, 0, -4, [
        [0, 'rgba(210, 226, 212, 0.16)'],
        [0.55, 'rgba(0, 0, 0, 0)'],
        [1, 'rgba(42, 33, 24, 0.58)'],
      ]);
      ctx.fill();
      ctx.restore();
    }
    ctx.stroke();

    // Hull weld seams, vision ports, fender trim & bolts (gives authentic armored vehicle craft!)
    ctx.strokeStyle = 'rgba(18, 22, 18, 0.62)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-66, -45);
    ctx.lineTo(-66, -12);
    ctx.moveTo(42, -45);
    ctx.lineTo(42, -12);
    ctx.moveTo(-98, -14);
    ctx.lineTo(102, -14);
    ctx.stroke();
    // Subtle dark periscope vision slits & bolts
    ctx.fillStyle = '#1f2627';
    ctx.fillRect(52, -42, 11, 4);
    ctx.fillRect(22, -40, 8, 3.5);
    ctx.fillStyle = 'rgba(195, 206, 192, 0.25)';
    for (let bx = -84; bx <= 70; bx += 22) {
      ctx.fillRect(bx, -43, 1.5, 1.5);
      ctx.fillRect(bx, -12, 1.5, 1.5);
    }

    // Recessed dark troop doorway & warm interior red light spilling onto rear ramp
    if (v.rampOpen > 0.04 && !v.destroyed) {
      const rampClamped = clamp(v.rampOpen, 0.04, 1);
      ctx.fillStyle = '#120d0c';
      ctx.fillRect(-100, -44, 24, 39);
      const bayGlow = ctx.createRadialGradient(-94, -26, 2, -108, -14, Math.max(4, 62 * rampClamped));
      bayGlow.addColorStop(0, `rgba(255, 82, 42, ${0.46 * rampClamped})`);
      bayGlow.addColorStop(1, 'rgba(255, 45, 20, 0)');
      ctx.fillStyle = bayGlow;
      ctx.beginPath();
      ctx.moveTo(-98, -43);
      ctx.lineTo(-156 * v.rampOpen - 96 * (1 - v.rampOpen), 16);
      ctx.lineTo(-96, 16);
      ctx.closePath();
      ctx.fill();

      // Rear doorway side grab-handle
      ctx.strokeStyle = '#6f7865';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-96, -38);
      ctx.lineTo(-96, -22);
      ctx.stroke();
    }

    // Thick Armored Hydraulic Rear Ramp Door (hinge at (-100,-4), seals flush at 0, touches ground at 1!)
    const rampAngle = -v.rampOpen * IFV_DOOR_LOCAL.maxAngle;
    const rampLen = IFV_DOOR_LOCAL.rampLength;
    const midRampX = IFV_DOOR_LOCAL.hingeX - Math.sin(-rampAngle) * (rampLen * 0.55);
    const midRampY = IFV_DOOR_LOCAL.hingeY - Math.cos(-rampAngle) * (rampLen * 0.55);

    // Extending telescopic hydraulic piston struts (drawn behind ramp when opening)
    if (v.rampOpen > 0.05) {
      ctx.strokeStyle = '#8b9296';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-94, -36);
      ctx.lineTo(midRampX, midRampY);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(IFV_DOOR_LOCAL.hingeX, IFV_DOOR_LOCAL.hingeY);
    ctx.rotate(rampAngle);
    ctx.fillStyle = v.destroyed ? '#1e1c1a' : vf === 'allies' ? '#3a4332' : '#403939';
    ctx.strokeStyle = '#151715';
    ctx.lineWidth = 1.6;
    ctx.fillRect(-5, -rampLen, 6, rampLen);
    ctx.strokeRect(-5, -rampLen, 6, rampLen);
    // Subtle anti-slip ribbed boot tread strips along inner face
    ctx.fillStyle = '#5a6354';
    for (let ty = -8; ty > -rampLen + 4; ty -= 7) {
      ctx.fillRect(0.5, ty, 2.2, 2.4);
    }
    ctx.restore();

    // Interior Cutaway View when player is riding inside!
    if (showInterior && !v.destroyed) {
      ctx.fillStyle = 'rgba(26, 16, 14, 0.92)';
      ctx.fillRect(-86, -42, 148, 34);
      // Warm tactical red dome light inside troop bay
      ctx.fillStyle = getCachedRadialGradient(ctx, 'ifv:bay', -12, -38, 2, -12, -25, 75, [
        [0, 'rgba(255, 85, 45, 0.45)'],
        [1, 'rgba(255, 40, 20, 0.04)'],
      ]);
      ctx.fillRect(-86, -42, 148, 34);

      // Draw seated stickmen inside troop bay!
      for (let i = 0; i < v.passengerIds.length; i++) {
        const ps = soldierMap ? soldierMap.get(v.passengerIds[i]) : soldiers.find((s) => s.id === v.passengerIds[i]);
        if (!ps) continue;
        const sx = -64 + i * 26;
        ctx.strokeStyle = ps.isPlayer ? '#f2d98a' : '#b7bfae';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(sx, -12);
        ctx.lineTo(sx - 2, -27);
        ctx.stroke();
        ctx.fillStyle = '#3b4a32';
        ctx.beginPath();
        ctx.arc(sx - 1, -32, 4.8, Math.PI, 0);
        ctx.fill();
      }
    } else {
      // Tactical faction heraldry decal + callsign stencil (keep text un-mirrored on enemy IFVs!)
      drawFactionEmblem(ctx, vf, 26, -24, 7.5);
      ctx.save();
      try {
        ctx.scale(ifvDirSign, 1);
        ctx.fillStyle = 'rgba(235, 232, 215, 0.55)';
        ctx.font = '700 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(v.callsign, -20 * ifvDirSign, -22);
      } finally {
        ctx.restore();
      }
    }

    // Headlight beam
    if (!v.destroyed) {
      const col = vf === 'allies' ? '255, 240, 190' : '255, 195, 155';
      ctx.fillStyle = getCachedLinearGradient(ctx, `ifv:beam:${v.faction}`, 104, -28, 290, -10, [
        [0, `rgba(${col}, 0.25)`],
        [1, `rgba(${col}, 0)`],
      ]);
      ctx.beginPath();
      ctx.moveTo(104, -28);
      ctx.lineTo(295, -56);
      ctx.lineTo(295, 16);
      ctx.closePath();
      ctx.fill();
    }

    } finally {
      ctx.restore();
    }

    // Subtle HP bar only when damaged, plus base prep fuel/ammo readout
    if (v.hp < v.maxHp && !v.destroyed) {
      const r = clamp(v.hp / v.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(v.x - 36, v.y - 84, 72, 4);
      ctx.fillStyle = v.immobilized ? '#e88b2e' : '#7ba65b';
      ctx.fillRect(v.x - 36, v.y - 84, 72 * r, 4);
    }
    if (!v.destroyed && v.faction === 'allies' && v.x < MAP_ZONES.baseEnd) {
      const fr = clamp(v.fuel / v.maxFuel, 0, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      ctx.fillRect(v.x - 36, v.y - 112, 72, 4);
      ctx.fillStyle = fr < 0.8 ? '#d68b3e' : '#7ba65b';
      ctx.fillRect(v.x - 36, v.y - 112, 72 * fr, 4);
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(236, 226, 204, 0.84)';
      ctx.textAlign = 'center';
      ctx.fillText(`油 ${Math.round(v.fuel)}% · 弹 ${v.turretAmmo}/${v.maxTurretAmmo}`, v.x, v.y - 119);
    }
  }

export function drawSoldier(
  ctx: CanvasRenderingContext2D,
  s: Soldier,
  healingPatient?: Soldier,
  lightRim?: { dir: number; strength: number },
  playerNation: PlayerNation = 'qingyuan'
): void {
    const p = s.pose;
    if (
      !Number.isFinite(s.x) || !Number.isFinite(s.y) ||
      !p || !Number.isFinite(p.head.x) || !Number.isFinite(p.head.y) ||
      !Number.isFinite(p.chest.x) || !Number.isFinite(p.chest.y) ||
      !Number.isFinite(p.pelvis.x) || !Number.isFinite(p.pelvis.y)
    ) {
      return;
    }
    const isAllies = resolveVisualFaction(s.faction, playerNation) === 'allies';
    // Never flash the entire stickman body bright red on hit; keep dark ink silhouette + realistic wound bloodstains!
    const isBleedCollapsing = (s.bleedCollapseTimer ?? 0) > 0;
    const isPale = isBleedCollapsing || s.blood < 30;
    const bodyColor = '#0b0d0e';
    const rimStrength = lightRim && Number.isFinite(lightRim.strength) ? clamp(lightRim.strength, 0, 1) : 0;
    const rimColor = isPale
      ? 'rgba(166, 178, 192, 0.34)'
      : isAllies
      ? 'rgba(198, 222, 206, 0.5)'
      : 'rgba(222, 174, 168, 0.46)';
    const accentColor = isAllies ? '#73885f' : '#944343';

    // Soft grounded contact shadow under standing/crouching/running soldiers (smooth baseline prevents 1-frame flicker)
    if ((s.onGround || s.coyoteTimer > 0.04) && !s.boarding) {
      const shW = s.stance === 'prone' ? 20 : s.stance === 'crouch' ? 11.5 : 9.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(s.x, (s.visualY ?? s.y) + 1, shW, 2.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Growing dark crimson pool underneath a soldier dying from fatal blood loss
    if (isBleedCollapsing) {
      const ct = 1 - clamp((s.bleedCollapseTimer ?? 0) / 1.25, 0, 1);
      ctx.fillStyle = `rgba(88, 10, 16, ${0.28 + ct * 0.34})`;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y + 1, 8 + ct * 18, 2.4 + ct * 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    try {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    let lastStrokeStyle = '';
    let lastLineWidth = -1;
    const setStroke = (style: string, width: number) => {
      if (style !== lastStrokeStyle) {
        ctx.strokeStyle = style;
        lastStrokeStyle = style;
      }
      if (width !== lastLineWidth) {
        ctx.lineWidth = width;
        lastLineWidth = width;
      }
    };
    const drawSeg = (a: Vec2, b: Vec2, width: number, color: string) => {
      setStroke(rimColor, width + 1.4);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      setStroke(color, width);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };

    // Back limbs first for clean silhouette depth
    if (s.limbs.leftLegIntact) {
      drawSeg(p.pelvis, p.leftKnee, 3.6, bodyColor);
      drawSeg(p.leftKnee, p.leftFoot, 3.2, bodyColor);
      if ((s.woundZones.leftLeg ?? 0) > 0) drawSeg(p.pelvis, p.leftKnee, 2.4, '#8b0f18');
      if (s.dressedZones.leftLeg) drawSeg(p.pelvis, p.leftKnee, 2.8, '#e2dfd5');
    } else {
      // Severed leg stump
      drawSeg(p.pelvis, { x: p.pelvis.x - s.facing * 4, y: p.pelvis.y + 6 }, 3.4, '#8a141c');
    }

    if (s.limbs.leftArmIntact) {
      drawSeg(p.leftShoulder, p.leftElbow, 3.0, bodyColor);
      drawSeg(p.leftElbow, p.leftHand, 2.8, bodyColor);
      if ((s.woundZones.leftArm ?? 0) > 0) drawSeg(p.leftShoulder, p.leftElbow, 2.0, '#8b0f18');
      if (s.dressedZones.leftArm) drawSeg(p.leftElbow, p.leftHand, 2.2, '#e2dfd5');
    }

    // Torso & webbing accent (+ wound stain or dressed torso bandage)
    drawSeg(p.pelvis, p.chest, 4.6, bodyColor);
    drawSeg(p.pelvis, p.chest, 2.2, accentColor);
    // Distinct enemy silhouette (subtle dark-crimson trenchcoat tails & shoulder tab so faction stays readable even without helmet!)
    if (!isAllies && !s.downed && !(s.isPlayer && !s.gearChecked)) {
      ctx.fillStyle = '#4a2b2b';
      ctx.beginPath();
      ctx.moveTo(p.pelvis.x - s.facing * 2, p.pelvis.y - 1);
      ctx.lineTo(p.pelvis.x - s.facing * 8, p.pelvis.y + 9);
      ctx.lineTo(p.pelvis.x - s.facing * 1, p.pelvis.y + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8e3232';
      ctx.fillRect(p.chest.x - 2.5, p.chest.y + 1, 5, 3);
    }
    if ((s.woundZones.torso ?? 0) > 0) {
      const midTorso = { x: (p.pelvis.x + p.chest.x) * 0.5, y: (p.pelvis.y + p.chest.y) * 0.5 };
      ctx.fillStyle = 'rgba(138, 12, 22, 0.88)';
      ctx.beginPath();
      ctx.arc(midTorso.x, midTorso.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (s.dressedZones.torso) {
      const midA = { x: p.pelvis.x * 0.6 + p.chest.x * 0.4, y: p.pelvis.y * 0.6 + p.chest.y * 0.4 };
      const midB = { x: p.pelvis.x * 0.35 + p.chest.x * 0.65, y: p.pelvis.y * 0.35 + p.chest.y * 0.65 };
      drawSeg(midA, midB, 4.8, '#e3dfd3');
    }
    drawSeg(p.chest, p.neck, 3.2, bodyColor);

    // Head & Distinct Helmet Silhouette
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(p.head.x, p.head.y, 5.2, 0, Math.PI * 2);
    ctx.fill();

    if (s.limbs.helmetOn) {
      ctx.fillStyle = isAllies ? '#49583c' : '#4a3d40';
      ctx.beginPath();
      if (s.role === 'officer') {
        // Distinct peaked officer cap + radio whip antenna behind back
        ctx.arc(p.head.x, p.head.y - 1.5, 6.2, Math.PI, 0);
        ctx.lineTo(p.head.x + s.facing * 9.5, p.head.y - 1);
        ctx.lineTo(p.head.x - s.facing * 6, p.head.y - 1);
      } else if (isAllies) {
        // Rounded Brodie/M1 steel helmet
        ctx.arc(p.head.x, p.head.y - 1.2, 6.4, Math.PI * 1.05, -Math.PI * 0.05);
      } else {
        // Angular enemy helmet
        ctx.moveTo(p.head.x - 7, p.head.y + 1);
        ctx.lineTo(p.head.x - 5, p.head.y - 6);
        ctx.lineTo(p.head.x + 5, p.head.y - 6);
        ctx.lineTo(p.head.x + 7, p.head.y + 1);
      }
      ctx.closePath();
      ctx.fill();
      // Subtle wet rain specular rim glint along upper curve of steel helmet
      ctx.strokeStyle = rimStrength > 0.1
        ? `rgba(255, 212, 142, ${clamp(0.4 + rimStrength * 0.55, 0, 0.95)})`
        : isAllies ? 'rgba(205, 224, 212, 0.42)' : 'rgba(218, 198, 202, 0.36)';
      ctx.lineWidth = rimStrength > 0.1 ? 1.5 : 1.1;
      ctx.beginPath();
      ctx.arc(p.head.x, p.head.y - 1.3, 5.8, Math.PI * 1.18, Math.PI * 1.66);
      ctx.stroke();
    }

    // Dynamic fire/flare rim-light silhouette accent along the lit flank of the soldier
    if (rimStrength > 0.08 && lightRim) {
      const side = lightRim.dir >= 0 ? 1 : -1;
      ctx.strokeStyle = `rgba(255, 192, 108, ${clamp(rimStrength * 0.72, 0, 0.72)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.pelvis.x + side * 2.2, p.pelvis.y);
      ctx.lineTo(p.chest.x + side * 2.4, p.chest.y);
      ctx.lineTo(p.neck.x + side * 1.8, p.neck.y);
      ctx.stroke();
    }

    // Role-distinct backpack & tactical gear silhouettes (hide when player hasn't collected gear yet!)
    const hasGear = !(s.isPlayer && !s.gearChecked);
    if (!hasGear) {
      // Bare recruit silhouette before picking up equipment at Armory Gear Rack
    } else if (s.role === 'officer') {
      // Subtle radio antenna on officer pack
      ctx.strokeStyle = 'rgba(210, 215, 200, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.chest.x - s.facing * 3, p.chest.y + 2);
      ctx.lineTo(p.chest.x - s.facing * 5, p.head.y - 14);
      ctx.stroke();
    } else if (s.role === 'medic') {
      // Medical field pack with red cross & white medic armband
      const px = p.chest.x - s.facing * 6;
      const py = p.chest.y + 4;
      ctx.fillStyle = '#cfcdc4';
      ctx.fillRect(px - 3.5, py - 4, 7, 8);
      ctx.fillStyle = '#b92626';
      ctx.fillRect(px - 1, py - 2.5, 2, 5);
      ctx.fillRect(px - 2.5, py - 1, 5, 2);
    } else if (s.role === 'mg_gunner') {
      // Heavy ammo-box pack & brass belt link across chest
      ctx.fillStyle = '#3c4532';
      ctx.fillRect(p.chest.x - s.facing * 7 - 3, p.chest.y + 1, 6, 9);
      ctx.strokeStyle = '#d4ae4f';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(p.chest.x - s.facing * 3, p.chest.y + 2);
      ctx.lineTo(p.pelvis.x + s.facing * 2, p.pelvis.y - 2);
      ctx.stroke();
    } else if (s.role === 'sniper') {
      // Camo scrim shawl over shoulders
      ctx.fillStyle = isAllies ? '#3d4a35' : '#423937';
      ctx.beginPath();
      ctx.moveTo(p.neck.x - s.facing * 6, p.neck.y + 1);
      ctx.lineTo(p.chest.x + s.facing * 4, p.chest.y + 3);
      ctx.lineTo(p.chest.x - s.facing * 8, p.chest.y + 9);
      ctx.closePath();
      ctx.fill();
    } else if (s.role === 'at_specialist') {
      // Slung rocket launcher tube diagonally across back (when not actively holding it)
      const activeId = s.slots[s.activeSlot]?.weaponId;
      if (activeId !== 'at_launcher') {
        ctx.strokeStyle = '#3b4433';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(p.chest.x - s.facing * 7, p.head.y - 2);
        ctx.lineTo(p.pelvis.x + s.facing * 4, p.pelvis.y + 2);
        ctx.stroke();
      }
    } else if (s.role === 'sapper') {
      // Canvas demolition satchel & brass wrench strap on chest
      ctx.fillStyle = '#9c8656';
      ctx.fillRect(p.chest.x - s.facing * 2 - 3, p.chest.y + 4, 6, 5);
      ctx.strokeStyle = '#c8c4b8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.chest.x - s.facing * 4, p.chest.y + 1);
      ctx.lineTo(p.pelvis.x + s.facing * 3, p.pelvis.y - 2);
      ctx.stroke();
    } else if (s.role === 'assault') {
      // Tactical chest magazine pouches
      ctx.fillStyle = isAllies ? '#49523d' : '#523b3b';
      ctx.fillRect(p.chest.x + s.facing * 1.5 - 2.5, p.chest.y + 3, 5, 5);
    }

    // Weapon silhouette: hold in hand normally; sling neatly across back while boarding/climbing/carrying/bandaging
    const activeSlotObj = s.slots[s.activeSlot];
    const activeWeapon = activeSlotObj?.weaponId ?? 'rifle';
    const isAiCarrying =
      !s.isPlayer &&
      (s.aiVisualCarry === 'fuel' || s.aiVisualCarry === 'shell' || s.aiVisualCarry === 'medical');
    const shouldSlingWeapon =
      Boolean(activeSlotObj) &&
      activeWeapon !== 'shovel' &&
      !s.downed &&
      !isBleedCollapsing &&
      s.operatingNodeId === null &&
      s.desertionState !== 'surrendered' &&
      s.desertionState !== 'captured' &&
      (s.boarding ||
        s.climb.active ||
        s.carryingCrateId !== null ||
        isAiCarrying ||
        s.bandageTimer > 0 ||
        s.desertionState === 'fleeing');
    if (shouldSlingWeapon) {
      // Dark sling strap over chest + weapon slung diagonally across the soldier's back
      const slingTop = { x: p.chest.x - s.facing * 5.5, y: p.chest.y - 7 };
      const slingBot = { x: p.pelvis.x - s.facing * 1.5, y: p.pelvis.y + 4 };
      ctx.save();
      // Strap crossing shoulder
      ctx.strokeStyle = '#2d2a24';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.chest.x + s.facing * 1.5, p.chest.y + 1);
      ctx.lineTo(p.pelvis.x - s.facing * 2, p.pelvis.y + 1);
      ctx.stroke();
      // Slung rifle / launcher silhouette across back
      ctx.strokeStyle = '#232624';
      ctx.lineWidth = activeWeapon === 'lmg' || activeWeapon === 'sniper' ? 3.4 : 2.8;
      ctx.beginPath();
      ctx.moveTo(slingTop.x, slingTop.y);
      ctx.lineTo(slingBot.x, slingBot.y);
      ctx.stroke();
      // Stock accent
      ctx.strokeStyle = '#5f432b';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.moveTo(slingBot.x + s.facing * 0.8, slingBot.y - 3);
      ctx.lineTo(slingBot.x + s.facing * 2.2, slingBot.y + 2);
      ctx.stroke();
      ctx.restore();
    } else if (
      activeSlotObj &&
      s.operatingNodeId === null &&
      !isBleedCollapsing &&
      !s.climb.active &&
      !s.boarding &&
      s.carryingCrateId === null &&
      !isAiCarrying &&
      s.bandageTimer <= 0 &&
      !s.downed &&
      s.desertionState === 'normal'
    ) {
      drawWeaponSilhouette(ctx, s, activeWeapon);
    }

    // Visual base-prep crate carried by busy AI teammates (fuel jerrycan / artillery shell box / med kit)
    if (
      !s.isPlayer &&
      !s.downed &&
      (s.aiVisualCarry === 'fuel' || s.aiVisualCarry === 'shell' || s.aiVisualCarry === 'medical')
    ) {
      const cx = p.chest.x + s.facing * 9;
      const cy = p.chest.y + 7;
      ctx.save();
      ctx.translate(cx, cy);
      if (s.aiVisualCarry === 'fuel') {
        ctx.fillStyle = '#8d2d24';
        ctx.strokeStyle = '#1b1c19';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-5, -6, 10, 12);
        ctx.strokeRect(-5, -6, 10, 12);
      } else if (s.aiVisualCarry === 'shell') {
        ctx.fillStyle = '#485234';
        ctx.strokeStyle = '#1b1c19';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-10, -4, 20, 9);
        ctx.strokeRect(-10, -4, 20, 9);
        ctx.fillStyle = '#d9b54e';
        ctx.fillRect(-5, -1, 10, 2.5);
      } else if (s.aiVisualCarry === 'medical') {
        ctx.fillStyle = '#d2d4ce';
        ctx.strokeStyle = '#1b1c19';
        ctx.lineWidth = 1.1;
        ctx.fillRect(-6, -5, 12, 10);
        ctx.strokeRect(-6, -5, 12, 10);
        ctx.fillStyle = '#b92525';
        ctx.fillRect(-1.2, -3.5, 2.4, 7);
        ctx.fillRect(-3.5, -1.2, 7, 2.4);
      }
      ctx.restore();
    }

    // Front leg & arm
    if (s.limbs.rightLegIntact) {
      drawSeg(p.pelvis, p.rightKnee, 3.6, bodyColor);
      drawSeg(p.rightKnee, p.rightFoot, 3.2, bodyColor);
      if ((s.woundZones.rightLeg ?? 0) > 0) drawSeg(p.pelvis, p.rightKnee, 2.4, '#8b0f18');
      if (s.dressedZones.rightLeg) drawSeg(p.pelvis, p.rightKnee, 2.8, '#e2dfd5');
    } else {
      drawSeg(p.pelvis, { x: p.pelvis.x + s.facing * 4, y: p.pelvis.y + 6 }, 3.4, '#8a141c');
    }

    if (s.limbs.rightArmIntact) {
      drawSeg(p.rightShoulder, p.rightElbow, 3.0, bodyColor);
      drawSeg(p.rightElbow, p.rightHand, 2.8, bodyColor);
      if ((s.woundZones.rightArm ?? 0) > 0) drawSeg(p.rightShoulder, p.rightElbow, 2.0, '#8b0f18');
      if (s.dressedZones.rightArm) drawSeg(p.rightElbow, p.rightHand, 2.2, '#e2dfd5');
    }

    // Distinct visible white paper cigarette + glowing orange cherry ember during calm smoking animation!
    if (p.smokeEmberPos) {
      const gt = clamp(s.idleGestureTimer / Math.max(0.1, s.idleGestureDuration), 0, 1);
      const inhaling = gt > 0.25 && gt < 0.56;
      const tipX = p.smokeEmberPos.x;
      const tipY = p.smokeEmberPos.y;
      const filterX = tipX - s.facing * 6.5;
      const filterY = tipY + 0.6;
      ctx.strokeStyle = '#ebe6d8';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(filterX, filterY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();

      const glowR = inhaling ? 9.5 : 5.5;
      ctx.save();
      ctx.translate(tipX, tipY);
      ctx.fillStyle = getCachedRadialGradient(
        ctx,
        inhaling ? 'cig:in' : 'cig:idle',
        0,
        0,
        0.5,
        0,
        0,
        glowR,
        [
          [0, inhaling ? 'rgba(255, 165, 65, 0.72)' : 'rgba(255, 120, 48, 0.36)'],
          [1, 'rgba(255, 100, 35, 0)'],
        ]
      );
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = inhaling ? '#ffbc48' : '#e85d2a';
      ctx.beginPath();
      ctx.arc(tipX, tipY, inhaling ? 2.2 : 1.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Live white gauze strip & subtle progress ring during active multi-stage first-aid animation!
    if (s.healMode !== 'none') {
      const targetPt = healingPatient
        ? {
            x: (healingPatient.pose.chest.x + healingPatient.pose.pelvis.x) * 0.5,
            y: (healingPatient.pose.chest.y + healingPatient.pose.pelvis.y) * 0.5,
          }
        : { x: (p.chest.x + p.pelvis.x) * 0.5, y: (p.chest.y + p.pelvis.y) * 0.5 };

      ctx.strokeStyle = '#ece8dc';
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(p.rightHand.x, p.rightHand.y);
      ctx.lineTo(targetPt.x, targetPt.y);
      ctx.lineTo(p.leftHand.x, p.leftHand.y);
      ctx.stroke();

      // Subtle circular treatment progress arc over healer's head
      const arcY = p.head.y - 17;
      ctx.strokeStyle = 'rgba(236, 232, 220, 0.28)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(p.head.x, arcY, 7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#7cd18b';
      ctx.beginPath();
      ctx.arc(p.head.x, arcY, 7, -Math.PI * 0.5, -Math.PI * 0.5 + clamp(s.healProgress, 0, 1) * Math.PI * 2);
      ctx.stroke();
    }

    // Carried comrade visual: low combat mud-drag under fire OR shoulder fireman's carry!
    if (s.carryingSoldierId !== null) {
      if (s.draggingWounded) {
        const dragDir = -s.facing;
        const buddyHipX = p.leftHand.x + dragDir * 8;
        const buddyHipY = Math.max(s.y - 6, p.leftHand.y + 4);
        const buddyFootX = buddyHipX + dragDir * 16;
        const buddyFootY = s.y - 2.5;
        ctx.strokeStyle = isAllies ? '#3d4732' : '#4a3535';
        ctx.lineWidth = 3.8;
        ctx.beginPath();
        ctx.moveTo(buddyHipX, buddyHipY);
        ctx.lineTo(buddyFootX, buddyFootY);
        ctx.stroke();
        ctx.strokeStyle = '#151817';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(p.leftHand.x, p.leftHand.y);
        ctx.lineTo(buddyHipX + dragDir * 2, buddyHipY - 1);
        ctx.stroke();
        ctx.fillStyle = '#161916';
        ctx.beginPath();
        ctx.arc(buddyHipX, buddyHipY - 2.5, 4.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = '#3b4a32';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(p.chest.x - 10, p.chest.y - 6);
        ctx.lineTo(p.chest.x + 12, p.chest.y - 2);
        ctx.stroke();
        ctx.fillStyle = '#171a16';
        ctx.beginPath();
        ctx.arc(p.chest.x - s.facing * 11, p.chest.y - 4, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Distinct idle atmospheric props: officer binoculars, ammo-loading brass glint, helmet rainwater flick, write_letter, sharpen_shovel
    if (s.idleGesture === 'binoculars' && !s.downed && !isBleedCollapsing) {
      const bx = p.head.x + s.facing * 6;
      const by = p.head.y - 1;
      ctx.fillStyle = '#1b1d1e';
      ctx.fillRect(bx - 3, by - 2.5, 6, 4.5);
      ctx.fillStyle = 'rgba(155, 196, 214, 0.55)';
      ctx.fillRect(bx + s.facing * 2.5, by - 1.5, 1.5, 2.5);
    } else if (s.idleGesture === 'load_ammo' && !s.downed && !isBleedCollapsing) {
      ctx.fillStyle = '#e5bc55';
      ctx.beginPath();
      ctx.arc(p.rightHand.x + s.facing * 1.5, p.rightHand.y - 1, 1.6, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.idleGesture === 'write_letter' && !s.downed && !isBleedCollapsing) {
      const lx = p.leftHand.x + s.facing * 2;
      const ly = p.leftHand.y - 2;
      ctx.fillStyle = '#ece6d4';
      ctx.strokeStyle = '#6c6455';
      ctx.lineWidth = 0.7;
      ctx.fillRect(lx - 4, ly - 3, 8, 6);
      ctx.strokeRect(lx - 4, ly - 3, 8, 6);
      ctx.strokeStyle = '#2e2b25';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(p.rightHand.x, p.rightHand.y);
      ctx.lineTo(lx + 1, ly + 0.5);
      ctx.stroke();
    } else if (s.idleGesture === 'sharpen_shovel' && !s.downed && !isBleedCollapsing) {
      const sx = p.leftHand.x + s.facing * 3;
      const sy = p.leftHand.y + 1;
      ctx.fillStyle = '#534332';
      ctx.fillRect(sx - 6 * s.facing, sy - 1, 8 * s.facing, 2);
      ctx.fillStyle = '#737c80';
      ctx.beginPath();
      ctx.roundRect(sx - 3, sy - 3.5, 7, 7, 1.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 232, 238, 0.72)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(sx - 2, sy + 2.8);
      ctx.lineTo(sx + 3.5, sy + 2.8);
      ctx.stroke();
    } else if (s.idleGesture === 'shake_helmet' && !s.downed && !isBleedCollapsing) {
      const gt = clamp(s.idleGestureTimer / Math.max(0.1, s.idleGestureDuration), 0, 1);
      ctx.fillStyle = 'rgba(182, 206, 224, 0.72)';
      for (let d = 0; d < 4; d++) {
        const dropPhase = (gt * 3 + d * 0.27) % 1;
        ctx.beginPath();
        ctx.arc(
          p.head.x + s.facing * (6 + dropPhase * 14) + (d - 1.5) * 3,
          p.head.y - 2 + dropPhase * dropPhase * 16,
          1.2,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    // Subtle player identifier dot & Medic / Downed / Deserter indicators
    if (s.isPlayer) {
      ctx.fillStyle = '#e9c86b';
      ctx.beginPath();
      ctx.moveTo(p.head.x, p.head.y - 13);
      ctx.lineTo(p.head.x - 4, p.head.y - 19);
      ctx.lineTo(p.head.x + 4, p.head.y - 19);
      ctx.closePath();
      ctx.fill();
    } else if (s.desertionState === 'captured') {
      // Disarmed POW marching hands-up with a subtle muted badge
      ctx.fillStyle = 'rgba(20, 26, 30, 0.72)';
      ctx.fillRect(p.head.x - 7, p.head.y - 25, 14, 13);
      ctx.strokeStyle = s.capturedByFaction === 'allies' ? '#95b87d' : '#cc786e';
      ctx.lineWidth = 1;
      ctx.strokeRect(p.head.x - 7, p.head.y - 25, 14, 13);
      ctx.font = '700 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e8e4d8';
      ctx.fillText('俘', p.head.x, p.head.y - 15.5);
    } else if (s.desertionState === 'surrendered') {
      // Small muted white surrender pennant above kneeling soldier
      ctx.strokeStyle = '#d4d4cc';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(p.head.x - 3, p.head.y - 13);
      ctx.lineTo(p.head.x - 3, p.head.y - 25);
      ctx.stroke();
      ctx.fillStyle = 'rgba(235, 235, 226, 0.85)';
      ctx.fillRect(p.head.x - 2, p.head.y - 25, 8, 5);
    } else if (s.desertionState === 'fleeing') {
      // Clear warning mark for fleeing deserter (+ red-amber urgent tint during officer warning telegraph!)
      const warned = s.executionWarningTimer !== undefined;
      const pulse = 0.6 + 0.4 * Math.sin(performance.now() * (warned ? 0.022 : 0.01));
      ctx.font = '700 12px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = warned ? `rgba(240, 88, 64, ${pulse})` : `rgba(235, 192, 92, ${pulse})`;
      ctx.fillText('!', p.head.x, p.head.y - 16);
    } else if (s.downed && s.faction === 'allies') {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.008);
      ctx.fillStyle = `rgba(220, 58, 58, ${0.55 + pulse * 0.45})`;
      ctx.fillRect(p.head.x - 2, p.head.y - 21, 4, 10);
      ctx.fillRect(p.head.x - 5, p.head.y - 18, 10, 4);
    }

    // Enemy artillery spotter binocular glint telegraph (lets sniper/player shoot him to abort incoming barrage!)
    if (s.isSpotter && (s.spotterGlint ?? 0) > 0.05 && !s.downed) {
      const gl = clamp(s.spotterGlint ?? 0, 0, 1);
      const gx = p.head.x + s.facing * 7;
      const gy = p.head.y - 1;
      ctx.strokeStyle = `rgba(255, 248, 224, ${0.88 * gl})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(gx - 12 * gl, gy);
      ctx.lineTo(gx + 12 * gl, gy);
      ctx.moveTo(gx, gy - 12 * gl);
      ctx.lineTo(gx, gy + 12 * gl);
      ctx.stroke();
      ctx.fillStyle = '#fffdf4';
      ctx.beginPath();
      ctx.arc(gx, gy, 2.5 * gl, 0, Math.PI * 2);
      ctx.fill();
    }

    } finally {
      ctx.restore();
    }
  }

export function drawSpeechLine(ctx: CanvasRenderingContext2D, s: Soldier, slotIndex: number): void {
    const p = s.pose;
    const by = p.head.y - 26 - slotIndex * 16;
    const fade = clamp(s.speechTimer / 0.6, 0, 1);
    ctx.save();
    try {
      ctx.globalAlpha = fade;
      ctx.font = s.speechPriority >= 4 ? '600 12px "Segoe UI", sans-serif' : '500 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      // Zero-blur crisp dark drop fill (avoids expensive D3D11 Skia shadowBlur passes in Edge!)
      ctx.fillStyle = 'rgba(0, 0, 0, 0.88)';
      ctx.fillText(s.speechText, p.head.x + 1, by + 1);
      ctx.fillStyle = s.downed
        ? '#f0bab4'
        : s.desertionState !== 'normal'
        ? '#e8d7b0'
        : s.role === 'officer' && s.speechPriority >= 4
        ? '#f5dc93'
        : '#e8e2d2';
      ctx.fillText(s.speechText, p.head.x, by);
    } finally {
      ctx.restore();
    }
  }

export function drawWeaponSilhouette(ctx: CanvasRenderingContext2D, s: Soldier, id: WeaponId): void {
    const p = s.pose;
    const f = s.facing;
    ctx.save();
    ctx.translate(p.rightHand.x, p.rightHand.y);
    ctx.rotate(p.weaponAngle);
    if (f === -1) ctx.scale(1, -1);

    ctx.fillStyle = '#1f2326';
    if (id === 'shovel') {
      ctx.fillStyle = '#5c4632';
      ctx.fillRect(-6, -1.5, 24, 3);
      ctx.fillStyle = '#6f777c';
      ctx.fillRect(16, -4, 9, 8);
    } else if (id === 'at_launcher') {
      ctx.fillStyle = '#3f4936';
      ctx.fillRect(-14, -3.5, 38, 7);
    } else if (id === 'sniper') {
      ctx.fillRect(-7, -2, 36, 3.6);
      ctx.fillRect(4, -5.5, 11, 2.5); // Scope
    } else if (id === 'lmg') {
      ctx.fillRect(-8, -2.5, 32, 4.5);
      ctx.fillRect(6, 2, 7, 7); // Drum mag
      // Deployed bipod legs when prone or crouched!
      if (s.stance === 'prone' || s.stance === 'crouch') {
        ctx.strokeStyle = '#33383a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(19, 2);
        ctx.lineTo(23, 10);
        ctx.moveTo(19, 2);
        ctx.lineTo(15, 10);
        ctx.stroke();
      }
    } else if (id === 'assault') {
      ctx.fillRect(-7, -2, 25, 3.8);
      ctx.fillRect(5, 1.8, 4, 7); // Curved mag
    } else if (id === 'smg') {
      ctx.fillRect(-4, -2, 18, 3.6);
      ctx.fillRect(4, 1.5, 3, 7);
    } else if (id === 'pistol') {
      ctx.fillRect(0, -1.8, 10, 3);
    } else {
      // Bolt rifle
      ctx.fillStyle = '#4e3928';
      ctx.fillRect(-7, -1.5, 18, 3.2);
      ctx.fillStyle = '#25292c';
      ctx.fillRect(8, -1.5, 19, 2.3);
    }
    ctx.restore();
  }

export function drawBatchedSleepingRagdolls(
    ctx: CanvasRenderingContext2D,
    list: RagdollBody[],
    isAllies: boolean,
    isOld: boolean
  ): void {
    if (list.length === 0) return;
    const alpha = isOld ? 0.78 : 1;
    const bodyColor = isOld ? '#221c18' : '#0d0f10';
    const helmetColor = isAllies ? '#49583c' : '#4a3d40';

    ctx.save();
    try {
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Batch all bone rim highlights into ONE stroke call (fresh corpses only; old corpses have rimAlpha=0)
      if (!isOld) {
        ctx.strokeStyle = isAllies ? 'rgba(172, 194, 152, 0.26)' : 'rgba(198, 132, 122, 0.26)';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        for (let rIdx = 0; rIdx < list.length; rIdx++) {
          const r = list[rIdx];
          for (let i = 0; i < r.links.length; i++) {
            const link = r.links[i];
            if (!link.visible) continue;
            const a = r.nodes[link.a];
            const b = r.nodes[link.b];
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        }
        ctx.stroke();
      }

      // Batch all corpse bodies into ONE stroke call
      ctx.strokeStyle = bodyColor;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        const r = list[rIdx];
        for (let i = 0; i < r.links.length; i++) {
          const link = r.links[i];
          if (!link.visible) continue;
          const a = r.nodes[link.a];
          const b = r.nodes[link.b];
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
      }
      ctx.stroke();

      // Batch all head silhouettes into ONE fill call
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        const head = list[rIdx].nodes[2];
        ctx.moveTo(head.x + 4.9, head.y);
        ctx.arc(head.x, head.y, 4.9, 0, Math.PI * 2);
      }
      ctx.fill();

      // Keep steel helmets identically angled along each corpse's neck axis
      ctx.fillStyle = helmetColor;
      for (let rIdx = 0; rIdx < list.length; rIdx++) {
        const r = list[rIdx];
        if (!r.helmetOn) continue;
        const head = r.nodes[2];
        const chest = r.nodes[1];
        const hAng = Math.atan2(head.y - chest.y, head.x - chest.x) + Math.PI * 0.5;
        ctx.save();
        ctx.translate(head.x, head.y);
        ctx.rotate(hAng);
        ctx.beginPath();
        ctx.arc(0, -1.2, 6.0, Math.PI * 1.05, -Math.PI * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } finally {
      ctx.restore();
    }
  }

export function drawRagdoll(ctx: CanvasRenderingContext2D, r: RagdollBody, playerNation: PlayerNation = 'qingyuan'): void {
    if (!r.nodes || r.nodes.length < (r.isSeveredPart ? 2 : 11)) return;
    for (const nd of r.nodes) {
      if (!nd || !Number.isFinite(nd.x) || !Number.isFinite(nd.y)) return;
    }
    const age = Number.isFinite(r.age) ? (r.age as number) : 0;
    // Freshly fallen corpses stay clean & original (dark ink silhouette + faction tint + helmet!).
    // Only after ~12s lying in the rain do they very gradually pick up a light muddy patina.
    const mudAge = clamp((age - 12) / 36, 0, 1);
    const fadeOut = r.isSeveredPart ? clamp(r.life / 3.0, 0, 1) : 1;
    const alpha = (1 - mudAge * 0.22) * fadeOut;
    const rVf = resolveVisualFaction(r.faction, playerNation);
    const bodyColor =
      mudAge < 0.35
        ? '#0d0f10'
        : mudAge < 0.72
        ? (rVf === 'allies' ? '#171915' : '#1a1414')
        : '#221c18';
    const rimAlpha = (1 - mudAge) * 0.26;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const drawLinks = (strokeColor: string, width: number) => {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const link of r.links) {
        if (!link.visible) continue;
        const a = r.nodes[link.a];
        const b = r.nodes[link.b];
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    };

    if (rimAlpha > 0.02) {
      drawLinks(
        rVf === 'allies'
          ? `rgba(172, 194, 152, ${rimAlpha})`
          : `rgba(198, 132, 122, ${rimAlpha})`,
        r.isSeveredPart ? 4.0 : 4.5
      );
    }
    drawLinks(bodyColor, r.isSeveredPart ? 2.8 : 3.2);

    if (!r.isSeveredPart) {
      const head = r.nodes[2];
      const chest = r.nodes[1];
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4.9, 0, Math.PI * 2);
      ctx.fill();
      if (r.helmetOn) {
        // Keep steel helmet visibly resting on fallen soldier's head, angled along neck axis
        const hAng = Math.atan2(head.y - chest.y, head.x - chest.x) + Math.PI * 0.5;
        ctx.save();
        ctx.translate(head.x, head.y);
        ctx.rotate(hAng);
        ctx.fillStyle = rVf === 'allies' ? '#49583c' : '#4a3d40';
        ctx.beginPath();
        ctx.arc(0, -1.2, 6.0, Math.PI * 1.05, -Math.PI * 0.05);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    } else if (r.partLabel === 'head') {
      const head = r.nodes[1];
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 4.9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
