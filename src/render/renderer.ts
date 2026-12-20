import { WEAPON_SPECS } from '../core/constants';
import { IFV_DOOR_LOCAL, TANK_HATCH_LOCAL } from '../entities/boarding';
import { clamp } from '../core/math';
import type { PlayerInputState, RagdollBody, Soldier, Vehicle } from '../core/types';
import type { WorldSimulation } from '../simulation/worldSim';
import {
  drawCanalWater,
  drawFlares,
  drawForegroundParallax,
  drawLandmarks,
  drawObstacles,
  drawPlatforms,
  drawRuinedBuildings,
  drawSkyAndParallax,
  drawSupplyCrate,
  drawTerrain,
  drawTrenchMist,
} from './environmentRenderer';
import {
  drawBatchedSleepingRagdolls,
  drawDrone,
  drawFrontlineNodes,
  drawRagdoll,
  drawSoldier,
  drawSpeechLine,
  drawVehicle,
} from './entityRenderer';
import { getCachedLinearGradient, getCachedRadialGradient, getSoftSprite } from './textures';
import { resolveVisualFaction } from './flags';
export class BattlefieldRenderer {
  private loggedLabels = new Set<string>();
  private lastErrorSummary = '';
  private speechCandidates: Soldier[] = [];
  private ragFreshAllies: RagdollBody[] = [];
  private ragFreshEnemies: RagdollBody[] = [];
  private ragOldAllies: RagdollBody[] = [];
  private ragOldEnemies: RagdollBody[] = [];
  private ragDynamic: RagdollBody[] = [];
  private promptWidthCache = new Map<string, number>();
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

  private recordLayerError(label: string, err: unknown): void {
    const msg = `${label}: ${err instanceof Error ? err.message : String(err)}`;
    this.lastErrorSummary = msg;
    if (!this.loggedLabels.has(label)) {
      this.loggedLabels.add(label);
      console.error(`[BattlefieldRenderer] layer error in ${label}:`, err);
    }
    if (typeof window !== 'undefined') {
      const wObj = window as unknown as { __STICKMAN_RENDER_ERRORS__?: string[] };
      if (!wObj.__STICKMAN_RENDER_ERRORS__) wObj.__STICKMAN_RENDER_ERRORS__ = [];
      if (wObj.__STICKMAN_RENDER_ERRORS__.length < 20) {
        if (!wObj.__STICKMAN_RENDER_ERRORS__.includes(msg)) {
          wObj.__STICKMAN_RENDER_ERRORS__.push(msg);
        }
      }
    }
  }

  public render(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    input: PlayerInputState,
    w: number,
    h: number,
    isTitleMode: boolean,
    dpr?: number
  ): void {
    const maybeLost = ctx as unknown as { isContextLost?: () => boolean };
    if (typeof maybeLost.isContextLost === 'function' && maybeLost.isContextLost()) {
      return;
    }

    // Always start each frame from an explicit DPR transform instead of trusting prior frame's matrix
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    const safeDpr = dpr !== undefined && Number.isFinite(dpr) && dpr > 0 ? dpr : null;
    const baseMatrix = safeDpr === null && typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
    const resetBaseTransform = () => {
      if (typeof ctx.setTransform !== 'function') return;
      if (safeDpr !== null) {
        ctx.setTransform(safeDpr, 0, 0, safeDpr, 0, 0);
      } else if (baseMatrix) {
        ctx.setTransform(baseMatrix);
      }
    };
    resetBaseTransform();

    const shakeScale = sim.settings ? sim.settings.shakeScale : 1;
    const shakeX = sim.screenShake > 0 ? (Math.random() - 0.5) * sim.screenShake * 1.4 * shakeScale : 0;
    const shakeY = sim.screenShake > 0 ? (Math.random() - 0.5) * sim.screenShake * 1.4 * shakeScale : 0;
    const zoom = clamp(sim.cameraZoom || 1, 0.72, 2.2);
    const viewW = w / zoom;
    const viewH = h / zoom;
    const safeCamX = Number.isFinite(sim.cameraX) ? clamp(sim.cameraX, 0, 42000) : 800;
    const safeCamY = Number.isFinite(sim.cameraY) ? clamp(sim.cameraY, -100, 1200) : 380;
    const camLeft = safeCamX - viewW * 0.5 + shakeX;
    const camTop = safeCamY - viewH * 0.5 + shakeY;
    const viewMinX = camLeft - 240;
    const viewMaxX = camLeft + viewW + 240;

    const resetPaintState = () => {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      if (typeof ctx.setLineDash === 'function') ctx.setLineDash([]);
    };

    const safeLayer = (label: string, fn: () => void) => {
      ctx.save();
      try {
        resetBaseTransform();
        resetPaintState();
        fn();
      } catch (err) {
        this.recordLayerError(label, err);
      } finally {
        ctx.restore();
        resetBaseTransform();
        resetPaintState();
      }
    };

    const safeWorldLayer = (label: string, fn: () => void) => {
      ctx.save();
      try {
        resetBaseTransform();
        resetPaintState();
        ctx.translate(w * 0.5, h * 0.5);
        ctx.scale(zoom, zoom);
        ctx.translate(-safeCamX - shakeX, -safeCamY - shakeY);
        fn();
      } catch (err) {
        this.recordLayerError(label, err);
      } finally {
        ctx.restore();
        resetBaseTransform();
        resetPaintState();
      }
    };

    // 1. Overcast War Sky & Horizon Glow (screen space, always fills viewport)
    safeLayer('sky', () => drawSkyAndParallax(ctx, sim, camLeft, camTop, w, h));

    // Keep O(1) entity maps synced once per frame (safe even when render() is called outside step()!)
    sim.refreshEntityMaps();
    const soldierMap = sim.soldierById;
    const vehicleMap = sim.vehicleById;
    const player = sim.getPlayer();

    // 2. Background Landmarks (Base, Villages, Ruins & Field Facilities muted behind atmospheric haze!)
    safeWorldLayer('landmarks', () => drawLandmarks(ctx, sim, viewMinX, viewMaxX));
    safeWorldLayer('ruins', () => drawRuinedBuildings(ctx, sim, viewMinX, viewMaxX));
    safeWorldLayer('nodes', () => drawFrontlineNodes(ctx, sim, sim.nodes, viewMinX, viewMaxX, soldierMap));
    safeWorldLayer('canal', () => drawCanalWater(ctx, sim, viewMinX, viewMaxX));

    // Subtle atmospheric haze veil separating background ruins from foreground combat
    safeWorldLayer('haze', () => {
      const qTop = Math.round(camTop * 0.1) * 10;
      const qVH = Math.round(viewH * 0.1) * 10;
      const hazeGrad = getCachedLinearGradient(ctx, `haze:${qTop}:${qVH}`, 0, qTop + qVH * 0.25, 0, qTop + qVH * 0.72, [
        [0, 'rgba(66, 72, 78, 0)'],
        [0.65, 'rgba(78, 72, 66, 0.22)'],
        [1, 'rgba(42, 36, 31, 0.08)'],
      ]);
      ctx.fillStyle = hazeGrad;
      ctx.fillRect(camLeft - 40, camTop, viewW + 80, viewH);
    });

    // 3. Deformable Terrain, Mud, Scorch, & Blood Decals (each isolated so nothing can ever blank the ground!)
    safeWorldLayer('terrain', () => drawTerrain(ctx, sim, camLeft, viewW, camTop + viewH + 180));
    safeWorldLayer('platforms', () => drawPlatforms(ctx, sim, viewMinX, viewMaxX));
    safeWorldLayer('obstacles', () => drawObstacles(ctx, sim, viewMinX, viewMaxX));
    safeWorldLayer('trenchMist', () => drawTrenchMist(ctx, sim, camLeft, viewW));

    // 4. Supply Crates & Grenades
    safeWorldLayer('crates_grenades', () => {
      for (const c of sim.crates) {
        if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
        if (c.x < viewMinX || c.x > viewMaxX) continue;
        drawSupplyCrate(ctx, c);
      }
      for (const g of sim.grenades) {
        if (g.detonated || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
        if (g.x < viewMinX || g.x > viewMaxX) continue;
        ctx.fillStyle = g.kind === 'smoke' ? '#92a39e' : '#3a422b';
        ctx.beginPath();
        ctx.arc(g.x, g.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // 4b. Landmines (AT iron plates & AP tripwires) and dropped battlefield loot pickups
    safeWorldLayer('mines_pickups', () => {
      for (const m of sim.mines) {
        if (!m.armed || !Number.isFinite(m.x) || !Number.isFinite(m.y)) continue;
        if (m.x < viewMinX - 24 || m.x > viewMaxX + 24) continue;
        const mVf = resolveVisualFaction(m.faction, sim.playerNation);
        if (m.kind === 'at_mine') {
          // Low weathered olive-iron pressure disk half-sunk in mud
          ctx.fillStyle = mVf === 'allies' ? '#464d3b' : '#4a3d3b';
          ctx.strokeStyle = '#191918';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(m.x - 9, m.y - 3.5, 18, 4.2, 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = m.triggerTimer > 0 ? '#ff6a42' : '#2a2a26';
          ctx.fillRect(m.x - 3.5, m.y - 5.2, 7, 2);
        } else {
          // Wooden stake + dark canister + faint taut tripwire across ankle height
          ctx.fillStyle = '#4f3b28';
          ctx.fillRect(m.x - 10, m.y - 11, 2.6, 11);
          ctx.fillRect(m.x + 8, m.y - 9, 2.2, 9);
          ctx.fillStyle = mVf === 'allies' ? '#3f4933' : '#4c3835';
          ctx.fillRect(m.x - 12.5, m.y - 11, 6, 5.5);
          ctx.strokeStyle = m.triggerTimer > 0 ? 'rgba(255, 110, 72, 0.92)' : 'rgba(210, 212, 198, 0.52)';
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.moveTo(m.x - 7.5, m.y - 8);
          ctx.lineTo(m.x + 9, m.y - 6.5);
          ctx.stroke();
        }
        if (m.disarmProgress > 0.02) {
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(m.x - 11, m.y - 18, 22, 3);
          ctx.fillStyle = '#86cf8e';
          ctx.fillRect(m.x - 11, m.y - 18, 22 * clamp(m.disarmProgress, 0, 1), 3);
        }
      }

      for (const pk of sim.pickups) {
        if (!Number.isFinite(pk.x) || !Number.isFinite(pk.y)) continue;
        if (pk.x < viewMinX - 24 || pk.x > viewMaxX + 24) continue;
        const bob = Math.sin(sim.time * 3.1 + pk.id) * 0.9;
        ctx.fillStyle = 'rgba(14, 12, 10, 0.42)';
        ctx.beginPath();
        ctx.ellipse(pk.x, pk.y + 0.5, 7, 2, 0, 0, Math.PI * 2);
        ctx.fill();
        if (pk.kind === 'bandage') {
          ctx.fillStyle = '#e6e2d6';
          ctx.strokeStyle = '#252320';
          ctx.lineWidth = 0.9;
          ctx.fillRect(pk.x - 5.5, pk.y - 7.5 + bob, 11, 7.5);
          ctx.strokeRect(pk.x - 5.5, pk.y - 7.5 + bob, 11, 7.5);
          ctx.fillStyle = '#b92525';
          ctx.fillRect(pk.x - 1.1, pk.y - 6.2 + bob, 2.2, 5);
          ctx.fillRect(pk.x - 2.6, pk.y - 4.7 + bob, 5.2, 2.2);
        } else if (pk.kind === 'ammo_mag') {
          // Curved dark-olive rifle/SMG magazine pouch with brass glint
          ctx.fillStyle = '#485234';
          ctx.strokeStyle = '#1e201b';
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.roundRect(pk.x - 4.5, pk.y - 8 + bob, 9, 8, 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#e2be58';
          ctx.fillRect(pk.x - 2.6, pk.y - 6.5 + bob, 5.2, 2);
        } else if (pk.kind === 'leaflet') {
          // Folded propaganda paper leaflet tinted with issuing nation's stripe
          ctx.fillStyle = '#e7dec6';
          ctx.strokeStyle = '#4d4131';
          ctx.lineWidth = 0.8;
          ctx.fillRect(pk.x - 5.5, pk.y - 7.5 + bob, 11, 7.5);
          ctx.strokeRect(pk.x - 5.5, pk.y - 7.5 + bob, 11, 7.5);
          ctx.fillStyle = pk.faction && resolveVisualFaction(pk.faction, sim.playerNation) === 'enemies' ? '#7e2a28' : '#4a5b3b';
          ctx.fillRect(pk.x - 4.5, pk.y - 6.5 + bob, 9, 2);
        } else {
          // Mud-dusted unopened family letter envelope with crimson wax dot
          ctx.fillStyle = '#ded1b2';
          ctx.strokeStyle = '#5c4b36';
          ctx.lineWidth = 0.8;
          ctx.fillRect(pk.x - 6, pk.y - 7 + bob, 12, 7.5);
          ctx.strokeRect(pk.x - 6, pk.y - 7 + bob, 12, 7.5);
          ctx.beginPath();
          ctx.moveTo(pk.x - 6, pk.y - 7 + bob);
          ctx.lineTo(pk.x, pk.y - 3 + bob);
          ctx.lineTo(pk.x + 6, pk.y - 7 + bob);
          ctx.stroke();
          ctx.fillStyle = '#8b2b27';
          ctx.beginPath();
          ctx.arc(pk.x, pk.y - 3.2 + bob, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Planted wire/obstacle demolition satchel charges with blinking indicator & countdown
      for (const dc of sim.demolitionCharges) {
        if (!Number.isFinite(dc.x) || !Number.isFinite(dc.y)) continue;
        if (dc.x < viewMinX - 24 || dc.x > viewMaxX + 24) continue;
        const blink = Math.sin(sim.time * 16) > 0;
        ctx.fillStyle = '#383028';
        ctx.fillRect(dc.x - 6, dc.y - 9, 12, 8);
        ctx.fillStyle = blink ? '#ff583a' : '#ffd26b';
        ctx.beginPath();
        ctx.arc(dc.x, dc.y - 5, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '700 10px monospace';
        ctx.fillStyle = '#ffe5a3';
        ctx.textAlign = 'center';
        ctx.fillText(`${Math.ceil(dc.timer)}s`, dc.x, dc.y - 16);
      }
    });

    // 5. Ragdolls & Severed Limbs (batch fresh & old settled corpses by faction to slash draw calls!)
    safeWorldLayer('ragdolls', () => {
      this.ragFreshAllies.length = 0;
      this.ragFreshEnemies.length = 0;
      this.ragOldAllies.length = 0;
      this.ragOldEnemies.length = 0;
      this.ragDynamic.length = 0;

      for (let i = 0; i < sim.ragdolls.length; i++) {
        const rag = sim.ragdolls[i];
        const root = rag.nodes?.[0];
        if (!root || !Number.isFinite(root.x) || !Number.isFinite(root.y)) continue;
        if (root.x < viewMinX || root.x > viewMaxX) continue;
        if (!rag.isSeveredPart && rag.nodes.length >= 11) {
          let allFinite = true;
          for (let k = 0; k < rag.nodes.length; k++) {
            const nd = rag.nodes[k];
            if (!nd || !Number.isFinite(nd.x) || !Number.isFinite(nd.y)) {
              allFinite = false;
              break;
            }
          }
          if (!allFinite) continue;
          const age = Number.isFinite(rag.age) ? (rag.age as number) : 0;
          if (age <= 12) {
            if (rag.faction === 'allies') this.ragFreshAllies.push(rag);
            else this.ragFreshEnemies.push(rag);
            continue;
          }
          if (age >= 48) {
            if (rag.faction === 'allies') this.ragOldAllies.push(rag);
            else this.ragOldEnemies.push(rag);
            continue;
          }
        }
        this.ragDynamic.push(rag);
      }

      drawBatchedSleepingRagdolls(ctx, this.ragOldAllies, sim.playerNation !== 'rediron', true);
      drawBatchedSleepingRagdolls(ctx, this.ragOldEnemies, sim.playerNation === 'rediron', true);
      drawBatchedSleepingRagdolls(ctx, this.ragFreshAllies, sim.playerNation !== 'rediron', false);
      drawBatchedSleepingRagdolls(ctx, this.ragFreshEnemies, sim.playerNation === 'rediron', false);

      for (let i = 0; i < this.ragDynamic.length; i++) {
        try {
          drawRagdoll(ctx, this.ragDynamic[i], sim.playerNation);
        } catch (err) {
          this.recordLayerError('ragdoll_item', err);
        }
      }
    });

    // 6. Vehicles: exterior vehicles behind walking soldiers, occupied cutaway vehicle rendered cleanly above
    let interiorVeh: Vehicle | null = null;
    safeWorldLayer('vehicles', () => {
      for (const v of sim.vehicles) {
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
        if (v.x < viewMinX - 180 || v.x > viewMaxX + 180) continue;
        const showInterior = Boolean(player && player.alive && player.inVehicleId === v.id);
        if (showInterior) {
          interiorVeh = v;
        } else {
          try {
            drawVehicle(ctx, v, sim.soldiers, false, soldierMap, sim.playerNation);
          } catch (err) {
            this.recordLayerError('vehicle_item', err);
          }
        }
      }
    });

    // 7. Living Soldiers (Allies, Enemies & Player rendered identically, with safe try/finally clip!)
    const speechCandidates = this.speechCandidates;
    speechCandidates.length = 0;
    safeWorldLayer('soldiers', () => {
      for (const s of sim.soldiers) {
        if (!s.alive || s.inVehicleId !== null) continue;
        if (s.boarding && s.boarding.phase === 'close_door') continue;
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        if (s.x < viewMinX || s.x > viewMaxX) continue;
        const patient = s.healMode === 'ally' && s.healingTargetId
          ? soldierMap.get(s.healingTargetId)
          : undefined;
        let rimDir = 0;
        let rimStrength = 0;
        for (const lf of sim.lightFlashes) {
          const dx = lf.x - s.x;
          const dy = lf.y - (s.y - 26);
          const d = Math.hypot(dx, dy);
          if (lf.r > 0 && d < lf.r * 1.45) {
            const power = (1 - d / (lf.r * 1.45)) * clamp(lf.life / Math.max(0.01, lf.maxLife), 0, 1);
            if (power > rimStrength) {
              rimStrength = power;
              rimDir = dx >= 0 ? 1 : -1;
            }
          }
        }
        if (rimStrength < 0.55) {
          for (const fl of sim.flares) {
            const dx = fl.x - s.x;
            const d = Math.abs(dx);
            if (d < 340) {
              const pwr = (1 - d / 340) * clamp(fl.life / 2.6, 0, 1) * 0.5;
              if (pwr > rimStrength) {
                rimStrength = pwr;
                rimDir = dx >= 0 ? 1 : -1;
              }
            }
          }
        }
        const lightRim = rimStrength > 0.08 ? { dir: rimDir, strength: rimStrength } : undefined;
        try {
          if (s.boarding && s.boarding.clipMode !== 'none') {
            const bv = vehicleMap.get(s.boarding.vehicleId);
            if (bv) {
              ctx.save();
              try {
                ctx.globalAlpha = clamp(s.boarding.clipAlpha, 0, 1);
                const bvDir = bv.faction === 'enemies' ? -1 : 1;
                if (s.boarding.clipMode === 'tank_hatch') {
                  ctx.translate(bv.x, bv.y);
                  ctx.rotate(bv.angle);
                  ctx.beginPath();
                  const rimY = TANK_HATCH_LOCAL.cupolaRimY + 6;
                  ctx.rect(-320, -360, 640, 360 + rimY);
                  ctx.clip();
                  ctx.rotate(-bv.angle);
                  ctx.translate(-bv.x, -bv.y);
                } else {
                  ctx.translate(bv.x, bv.y);
                  ctx.rotate(bv.angle);
                  ctx.scale(bvDir, 1);
                  ctx.beginPath();
                  ctx.rect(-340, -180, 340 + IFV_DOOR_LOCAL.hingeX + 8, 280);
                  ctx.clip();
                  ctx.scale(bvDir, 1);
                  ctx.rotate(-bv.angle);
                  ctx.translate(-bv.x, -bv.y);
                }
                drawSoldier(ctx, s, patient, lightRim, sim.playerNation);
              } finally {
                ctx.restore();
              }
            } else {
              drawSoldier(ctx, s, patient, lightRim, sim.playerNation);
            }
          } else {
            drawSoldier(ctx, s, patient, lightRim, sim.playerNation);
          }
        } catch (err) {
          this.recordLayerError('soldier_item', err);
        }
        if (
          s.speechTimer > 0 &&
          s.speechText &&
          s.x > camLeft + 70 &&
          s.x < camLeft + viewW - 70 &&
          (!isTitleMode || s.x > camLeft + 460)
        ) {
          speechCandidates.push(s);
        }
      }
      if (interiorVeh) {
        drawVehicle(ctx, interiorVeh, sim.soldiers, true, soldierMap, sim.playerNation);
      }
    });

    // 7b. Throttled, borderless atmospheric speech (max 2 on screen so battle stays clean!)
    safeWorldLayer('speech', () => {
      speechCandidates.sort((a, b) => {
        if (b.speechPriority !== a.speechPriority) return b.speechPriority - a.speechPriority;
        return Math.abs(a.x - sim.cameraX) - Math.abs(b.x - sim.cameraX);
      });
      const maxBubbles = Math.min(2, speechCandidates.length);
      for (let i = 0; i < maxBubbles; i++) {
        drawSpeechLine(ctx, speechCandidates[i], i);
      }
    });

    // 7.5 Illumination Flares, Rare Drones & Distant Recon Biplane Silhouette
    safeWorldLayer('sky_entities', () => {
      drawFlares(ctx, sim, viewMinX, viewMaxX);
      if (sim.reconPlane && Number.isFinite(sim.reconPlane.x) && sim.reconPlane.x >= viewMinX - 180 && sim.reconPlane.x <= viewMaxX + 180) {
        const rp = sim.reconPlane;
        const dir = rp.vx >= 0 ? 1 : -1;
        ctx.save();
        try {
          ctx.translate(rp.x, rp.y + Math.sin(sim.time * 1.4 + rp.seed) * 4);
          ctx.scale(dir, 1);
          ctx.strokeStyle = 'rgba(205, 212, 218, 0.16)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(-26, 0);
          ctx.lineTo(-96, 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(30, 34, 38, 0.72)';
          ctx.beginPath();
          ctx.moveTo(-24, 0);
          ctx.lineTo(18, -3);
          ctx.lineTo(24, 0);
          ctx.lineTo(18, 4);
          ctx.lineTo(-22, 3);
          ctx.closePath();
          ctx.fill();
          ctx.fillRect(-25, -8, 6, 8);
          ctx.fillRect(-4, -9, 14, 2.6);
          ctx.fillRect(-2, 1.5, 13, 2.4);
          ctx.strokeStyle = 'rgba(210, 218, 224, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          const propH = 4 + Math.abs(Math.sin(sim.time * 48)) * 5;
          ctx.moveTo(25, -propH);
          ctx.lineTo(25, propH);
          ctx.stroke();
        } finally {
          ctx.restore();
        }
      }
      for (const d of sim.drones) {
        if (!d.alive || !Number.isFinite(d.x) || !Number.isFinite(d.y)) continue;
        if (d.x < viewMinX || d.x > viewMaxX) continue;
        drawDrone(ctx, d, sim.time);
      }
    });

    // 8. Incoming Artillery Shadows / Whistling Steel Shell & Air Streak
    safeWorldLayer('artillery', () => {
      for (const st of sim.artilleryStrikes) {
        if (!Number.isFinite(st.x) || st.x < viewMinX || st.x > viewMaxX) continue;
        const gy = sim.terrain.getTerrainY(st.x);
        const t = 1 - clamp(st.warningTimer / Math.max(0.01, st.totalWarning), 0, 1);
        if (t > 0.22) {
          const shellY = gy - (1 - t) * 480;
          ctx.strokeStyle = 'rgba(220, 222, 216, 0.34)';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(st.x - 10, shellY - 56);
          ctx.lineTo(st.x - 1, shellY - 8);
          ctx.stroke();
          ctx.strokeStyle = '#1b1d1e';
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(st.x - 2, shellY - 12);
          ctx.lineTo(st.x, shellY);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 220, 148, 0.85)';
          ctx.beginPath();
          ctx.arc(st.x, shellY, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = `rgba(38, 28, 22, ${0.18 + t * 0.28})`;
        ctx.beginPath();
        ctx.ellipse(st.x, gy - 1, Math.max(1, 14 + t * 14), 2.8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // 9. Bullets & Luminous Tracers
    safeWorldLayer('projectiles', () => {
      for (const p of sim.projectiles) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.prevX) || !Number.isFinite(p.prevY)) continue;
        if (p.x < viewMinX || p.x > viewMaxX) continue;
        if (p.isTankShell) {
          ctx.strokeStyle = '#ffdf85';
          ctx.lineWidth = 4.6;
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else if (p.weaponId === 'at_launcher') {
          ctx.strokeStyle = '#ffbf5e';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else if (p.isShrapnel) {
          const tailX = p.x - (p.x - p.prevX) * 1.9;
          const tailY = p.y - (p.y - p.prevY) * 1.9;
          ctx.strokeStyle = 'rgba(255, 162, 62, 0.72)';
          ctx.lineWidth = 2.0;
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.strokeStyle = '#fff0b8';
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else if (p.isTracer) {
          const tailX = p.x - (p.x - p.prevX) * 2.6;
          const tailY = p.y - (p.y - p.prevY) * 2.6;
          ctx.strokeStyle = 'rgba(255, 168, 68, 0.45)';
          ctx.lineWidth = 3.8;
          ctx.beginPath();
          ctx.moveTo(tailX, tailY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
          ctx.strokeStyle = '#fff3b0';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        } else {
          ctx.strokeStyle = p.isAutocannon ? '#ff9d3b' : '#ffe89c';
          ctx.lineWidth = p.isAutocannon ? 3.2 : 1.7;
          ctx.beginPath();
          ctx.moveTo(p.prevX, p.prevY);
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
      }
    });

    // 10. Particles (Blood spray, dirt, casings, cauliflower dust & smoke sprites — ultra-fast sprite blit!)
    safeWorldLayer('particles', () => {
      const smokeDarkSpr = getSoftSprite('smoke_dark');
      const smokeLightSpr = getSoftSprite('smoke_light');
      const blastSmokeSpr = getSoftSprite('blast_smoke');
      const blastDustSpr = getSoftSprite('blast_dust');
      for (const pt of sim.particles) {
        if (
          !Number.isFinite(pt.x) || !Number.isFinite(pt.y) ||
          !Number.isFinite(pt.size) || pt.size <= 0 ||
          !Number.isFinite(pt.life) || !Number.isFinite(pt.maxLife) || pt.maxLife <= 0
        ) continue;
        if (pt.x < viewMinX || pt.x > viewMaxX) continue;
        const ratio = clamp(pt.life / pt.maxLife, 0, 1);
        if (pt.kind === 'fire') {
          ctx.fillStyle = pt.color;
          ctx.globalAlpha = clamp(pt.alpha * ratio * 0.45, 0, 1);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size * 1.12, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = clamp(pt.alpha * ratio * 0.68, 0, 1);
          ctx.fillStyle = '#fff3c4';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else if (pt.kind === 'smoke' || pt.kind === 'smoke_screen') {
          const spr =
            (pt.color === '#221f1d' || pt.color === '#2e2a27') && blastSmokeSpr
              ? blastSmokeSpr
              : pt.color === '#6b5c4b' && blastDustSpr
              ? blastDustSpr
              : pt.kind === 'smoke_screen' || pt.color === '#d8ddd8'
              ? smokeLightSpr
              : smokeDarkSpr;
          ctx.globalAlpha = clamp(
            pt.alpha * ratio * (pt.kind === 'smoke_screen' ? 0.42 : pt.color === '#221f1d' ? 0.78 : pt.color === '#6b5c4b' ? 0.56 : 0.52),
            0,
            1
          );
          if (spr) {
            ctx.drawImage(spr, pt.x - pt.size, pt.y - pt.size, pt.size * 2, pt.size * 2);
          } else {
            ctx.fillStyle = pt.color;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (pt.kind === 'shrapnel') {
          const ang = Math.atan2(pt.vy, pt.vx);
          const len = 6 + Math.min(18, Math.hypot(pt.vx, pt.vy) * 0.022);
          ctx.globalAlpha = clamp(pt.alpha * ratio, 0, 1);
          ctx.strokeStyle = pt.color;
          ctx.lineWidth = Math.max(0.5, pt.size * 0.65);
          ctx.beginPath();
          ctx.moveTo(pt.x - Math.cos(ang) * len, pt.y - Math.sin(ang) * len);
          ctx.lineTo(pt.x, pt.y);
          ctx.stroke();
          ctx.fillStyle = '#fff3c4';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.3, 0, Math.PI * 2);
          ctx.fill();
        } else if (pt.kind === 'debris') {
          ctx.save();
          try {
            ctx.fillStyle = pt.color;
            ctx.globalAlpha = clamp(pt.alpha * ratio, 0, 1);
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.rot);
            ctx.beginPath();
            ctx.moveTo(-pt.size, -pt.size * 0.55);
            ctx.lineTo(pt.size * 0.85, -pt.size * 0.4);
            ctx.lineTo(pt.size * 0.6, pt.size * 0.75);
            ctx.lineTo(-pt.size * 0.7, pt.size * 0.45);
            ctx.closePath();
            ctx.fill();
          } finally {
            ctx.restore();
          }
        } else if (pt.kind === 'casing') {
          ctx.save();
          try {
            ctx.fillStyle = pt.color;
            ctx.globalAlpha = clamp(pt.alpha * ratio, 0, 1);
            ctx.translate(pt.x, pt.y);
            ctx.rotate(pt.rot);
            ctx.fillRect(-2, -1, 4, 2);
          } finally {
            ctx.restore();
          }
        } else {
          ctx.fillStyle = pt.color;
          ctx.globalAlpha = clamp(pt.alpha * ratio, 0, 1);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    });

    // 10b. Defilade-Style Ordnance Explosions (NO cartoon domes or concentric rings!)
    // Jagged incandescent flash -> steep black earth & mud geyser jets -> low shock-dust wave -> dense billowing soot plume!
    safeWorldLayer('blastEffects', () => {
      if (sim.blastEffects.length === 0) return;
      const blastSmk = getSoftSprite('blast_smoke');
      const smokeDarkSpr = getSoftSprite('smoke_dark');
      const dustSpr = getSoftSprite('blast_dust');
      const amberSpr = getSoftSprite('glow_amber');
      const isSmooth = sim.settings?.quality === 'smooth';
      const detRand = (seed: number, k: number) => {
        const s = Math.sin(seed * 19.73 + k * 78.233) * 43758.5453;
        return s - Math.floor(s);
      };

      for (const be of sim.blastEffects) {
        if (!Number.isFinite(be.x) || !Number.isFinite(be.y) || !Number.isFinite(be.radius) || be.radius <= 0) continue;
        if (be.x < viewMinX - be.radius * 3 || be.x > viewMaxX + be.radius * 3) continue;
        const dur = Math.max(0.1, be.duration);
        const p = clamp(be.age / dur, 0, 1);
        const scale = clamp(be.radius / 100, 0.42, 2.2);

        if (be.airburst) {
          // --- AIRBURST MODE: Full 360° spherical flak/HE detonation with zero fake ground cut-off! ---
          // Layer 1: Full 360° jagged incandescent starburst flash (0..0.14s)
          if (be.age < 0.14) {
            const ft = be.age / 0.14;
            const fa = 1 - ft;
            const spikeCount = isSmooth ? 8 : 13;
            const drawStar = (sizeMul: number, color: string, alpha: number) => {
              ctx.globalAlpha = clamp(alpha, 0, 1);
              ctx.fillStyle = color;
              ctx.beginPath();
              for (let i = 0; i < spikeCount * 2; i++) {
                const ang = (i / (spikeCount * 2)) * Math.PI * 2 + detRand(be.seed, 5) * 0.6;
                const isTip = i % 2 === 1;
                const j = detRand(be.seed, i + sizeMul * 12);
                const len = be.radius * sizeMul * (isTip ? 0.48 + j * 0.46 : 0.2 + j * 0.14) * (0.68 + fa * 0.32);
                const px = be.x + Math.cos(ang) * len;
                const py = be.y + Math.sin(ang) * len;
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.fill();
            };
            drawStar(1.02, '#c84b18', fa * fa * 0.86);
            drawStar(0.72, '#ffad3b', fa * 0.92);
            drawStar(0.44, '#fffce6', fa * 0.96);
          }

          // Layer 2: Full 360° dark soot & shrapnel streak rays extending outward & downward (0..0.46s)
          if (be.age < 0.46) {
            const jt = be.age / 0.46;
            const extCurve = Math.pow(jt, 0.46);
            const rayAlpha = clamp((1 - Math.pow(jt, 1.35)) * 0.84, 0, 0.84);
            const rayCount = isSmooth ? 6 : 11;
            ctx.globalAlpha = rayAlpha;
            for (let j = 0; j < rayCount; j++) {
              const ang = (j / rayCount) * Math.PI * 2 + (detRand(be.seed, 40 + j) - 0.5) * 0.38;
              const peakLen = be.radius * (0.85 + detRand(be.seed, 60 + j) * 0.72);
              const curLen = peakLen * extCurve;
              const baseW = Math.max(3, (5 + detRand(be.seed, 80 + j) * 6) * scale * (1 - jt * 0.45));
              const perpX = -Math.sin(ang) * baseW * 0.5;
              const perpY = Math.cos(ang) * baseW * 0.5;
              const sagY = jt * jt * 24 * scale;
              ctx.fillStyle = j % 3 === 0 ? '#181513' : j % 2 === 0 ? '#2a2420' : '#3a332d';
              ctx.beginPath();
              ctx.moveTo(be.x + perpX, be.y + perpY);
              ctx.lineTo(be.x + Math.cos(ang) * curLen, be.y + Math.sin(ang) * curLen + sagY);
              ctx.lineTo(be.x - perpX, be.y - perpY);
              ctx.closePath();
              ctx.fill();
            }
          }

          // Layer 3: Expanding turbulent spherical dark soot-grey puffball radiating all around (incl. below!)
          const smkSprite = blastSmk ?? smokeDarkSpr;
          if (smkSprite) {
            const lobeCount = isSmooth ? 5 : 9;
            const windDrift = p * 26 * scale;
            const lift = Math.pow(p, 0.85) * 28 * scale;
            const fade = 1 - Math.pow(p, 1.85);
            for (let l = 0; l < lobeCount; l++) {
              const ang = (l / lobeCount) * Math.PI * 2 + detRand(be.seed, 110 + l) * 0.45;
              const spread = be.radius * (0.14 + Math.pow(p, 0.62) * (0.34 + detRand(be.seed, 130 + l) * 0.36));
              const lx = be.x + Math.cos(ang) * spread + windDrift * 0.55;
              const ly = be.y + Math.sin(ang) * spread * 0.92 - lift;
              const lobeR = Math.max(14, be.radius * (0.28 + detRand(be.seed, 150 + l) * 0.14 + Math.pow(p, 0.65) * 0.32));
              const spr = l % 3 === 2 && smokeDarkSpr ? smokeDarkSpr : smkSprite;
              ctx.globalAlpha = clamp(fade * (l < 3 ? 0.78 : 0.64), 0, 0.82);
              ctx.drawImage(spr, lx - lobeR, ly - lobeR, lobeR * 2, lobeR * 2);
            }
            if (amberSpr && be.age < 0.36) {
              const gt = be.age / 0.36;
              const fireFlicker = 0.78 + 0.22 * Math.sin(be.age * 52 + be.seed);
              const gR = Math.max(18, be.radius * (0.64 + gt * 0.26));
              ctx.globalCompositeOperation = 'lighter';
              ctx.globalAlpha = clamp((1 - Math.pow(gt, 1.3)) * 0.6 * fireFlicker, 0, 0.6);
              ctx.drawImage(amberSpr, be.x - gR, be.y - gR, gR * 2, gR * 2);
              ctx.globalCompositeOperation = 'source-over';
            }
          }

          // Layer 4: Subtle real-ground dust kick-up straight beneath low airbursts (grounds the blast spatially!)
          const dustSprite = dustSpr ?? smokeDarkSpr;
          const dropY = Number.isFinite(be.groundY) ? be.groundY - be.y : 9999;
          if (dustSprite && dropY > 20 && dropY < be.radius * 2.8 && p < 0.72) {
            const dt = p / 0.72;
            const prox = clamp(1 - dropY / (be.radius * 2.8), 0.15, 1);
            const gW = be.radius * (0.8 + dt * 1.15) * (0.6 + prox * 0.5);
            const gH = Math.max(14, be.radius * (0.2 + dt * 0.16));
            ctx.globalAlpha = clamp((1 - Math.pow(dt, 1.4)) * 0.48 * prox, 0, 0.48);
            ctx.drawImage(dustSprite, be.x - gW * 0.5, be.groundY - gH * 0.85, gW, gH);
          }
          continue;
        }

        // --- GROUND ERUPTION MODE: Defilade upward flash crown + mud geyser + low shock-dust + smoke column ---
        // Layer 1: Asymmetric jagged white-hot/amber detonation flash crown (0..0.14s)
        if (be.age < 0.14) {
          const ft = be.age / 0.14;
          const fa = 1 - ft;
          const spikeCount = isSmooth ? 7 : 11;
          const drawCrown = (sizeMul: number, color: string, alpha: number) => {
            ctx.globalAlpha = clamp(alpha, 0, 1);
            ctx.fillStyle = color;
            ctx.beginPath();
            for (let i = 0; i < spikeCount * 2; i++) {
              const frac = i / (spikeCount * 2 - 1);
              const ang = -Math.PI * (0.02 + frac * 0.96);
              const isTip = i % 2 === 1;
              const j = detRand(be.seed, i + sizeMul * 10);
              const upBias = 0.72 + Math.sin(frac * Math.PI) * 0.58;
              const len = be.radius * sizeMul * upBias * (isTip ? 0.52 + j * 0.42 : 0.22 + j * 0.12) * (0.65 + (1 - ft) * 0.35);
              const px = be.x + Math.cos(ang) * len;
              const py = be.y - 2 + Math.sin(ang) * len;
              if (i === 0) ctx.moveTo(be.x - be.radius * 0.25 * sizeMul, be.y + 2);
              ctx.lineTo(px, py);
            }
            ctx.lineTo(be.x + be.radius * 0.25 * sizeMul, be.y + 2);
            ctx.closePath();
            ctx.fill();
          };
          drawCrown(1.08, '#c84b18', fa * fa * 0.85);
          drawCrown(0.76, '#ffad3b', fa * 0.92);
          drawCrown(0.46, '#fffce6', fa * 0.96);
        }

        // Layer 2: Steep jagged dark mud/earth/shrapnel geyser jets (0..0.58s — signature Defilade impact punch!)
        if (be.age < 0.58) {
          const jt = be.age / 0.58;
          // Fast explosive rise followed by gravity slump
          const heightCurve = jt < 0.32 ? Math.pow(jt / 0.32, 0.52) : Math.max(0.15, 1 - Math.pow((jt - 0.32) / 0.68, 1.35) * 0.62);
          const jetAlpha = clamp((1 - Math.pow(jt, 1.4)) * 0.88, 0, 0.88);
          const jetCount = isSmooth ? 5 : 9;
          ctx.globalAlpha = jetAlpha;
          for (let j = 0; j < jetCount; j++) {
            const norm = (j / (jetCount - 1)) - 0.5;
            const spreadAng = norm * 0.92 + (detRand(be.seed, 40 + j) - 0.5) * 0.22;
            const peakLen = be.radius * (0.85 + (1 - Math.abs(norm) * 1.15) * 0.78 + detRand(be.seed, 60 + j) * 0.45);
            const curLen = peakLen * heightCurve;
            const baseW = Math.max(4, (7 + detRand(be.seed, 80 + j) * 8) * scale * (1 - jt * 0.35));
            const tipX = be.x + Math.sin(spreadAng) * curLen;
            const tipY = be.y - Math.cos(spreadAng) * curLen + jt * jt * 28 * scale;
            const bx = be.x + norm * be.radius * 0.28;
            ctx.fillStyle = j % 3 === 0 ? '#14110e' : j % 2 === 0 ? '#241c15' : '#33281e';
            ctx.beginPath();
            ctx.moveTo(bx - baseW * 0.5, be.y + 3);
            ctx.lineTo(tipX + (detRand(be.seed, 95 + j) - 0.5) * 5, tipY);
            ctx.lineTo(bx + baseW * 0.5, be.y + 3);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Layer 3: Low-hugging sideways shock-dust cloud skimming along the trench/mud surface
        const dustSprite = dustSpr ?? smokeDarkSpr;
        if (dustSprite && p < 0.78) {
          const dt = p / 0.78;
          const easeOut = 1 - Math.pow(1 - dt, 2.4);
          const lateral = be.radius * (0.28 + easeOut * 1.45);
          const puffW = be.radius * (0.72 + easeOut * 0.92);
          const puffH = Math.max(18, be.radius * (0.28 + easeOut * 0.22));
          ctx.globalAlpha = clamp((1 - Math.pow(dt, 1.5)) * 0.68, 0, 0.68);
          ctx.drawImage(dustSprite, be.x - lateral * 0.85 - puffW * 0.55, be.y - puffH * 0.88, puffW, puffH);
          ctx.drawImage(dustSprite, be.x + lateral * 0.85 - puffW * 0.45, be.y - puffH * 0.88, puffW, puffH);
          // Central dense ground dust boil
          const cW = be.radius * (0.95 + easeOut * 0.75);
          const cH = puffH * 1.15;
          ctx.globalAlpha = clamp((1 - dt) * 0.58, 0, 0.58);
          ctx.drawImage(dustSprite, be.x - cW * 0.5, be.y - cH * 0.82, cW, cH);
        }

        // Layer 4: Multi-lobed heavy billowing Defilade soot-black smoke plume (with dying ember core inside!)
        const smkSprite = blastSmk ?? smokeDarkSpr;
        if (smkSprite) {
          const lobeCount = isSmooth ? 4 : 7;
          const windDrift = p * 28 * scale;
          const maxRise = clamp(be.radius * 1.38, 66, 175);
          const fade = 1 - Math.pow(p, 1.9);
          for (let l = 0; l < lobeCount; l++) {
            const delay = l * 0.035;
            const lt = clamp((p - delay) / Math.max(0.15, 1 - delay), 0, 1);
            if (lt <= 0) continue;
            const lRise = Math.pow(lt, 0.66) * maxRise * (0.28 + (l / Math.max(1, lobeCount - 1)) * 0.82);
            const spreadX = (detRand(be.seed, 120 + l) - 0.5) * be.radius * (0.42 + lt * 0.58) + windDrift * (0.4 + l * 0.12);
            const lobeR = Math.max(14, be.radius * (0.28 + detRand(be.seed, 150 + l) * 0.16 + Math.pow(lt, 0.65) * 0.36));
            const spr = l % 3 === 2 && smokeDarkSpr ? smokeDarkSpr : smkSprite;
            ctx.globalAlpha = clamp(fade * (0.64 + (l < 3 ? 0.18 : 0)), 0, 0.84);
            ctx.drawImage(spr, be.x + spreadX - lobeR, be.y - lRise - lobeR * 0.88, lobeR * 2, lobeR * 1.8);
          }

          // Internal orange fire glow illuminating the belly inside dark smoke during early detonation (0..0.38s)
          if (amberSpr && be.age < 0.38) {
            const gt = be.age / 0.38;
            const fireFlicker = 0.78 + 0.22 * Math.sin(be.age * 52 + be.seed);
            const gR = Math.max(18, be.radius * (0.68 + gt * 0.28));
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = clamp((1 - Math.pow(gt, 1.3)) * 0.62 * fireFlicker, 0, 0.62);
            ctx.drawImage(amberSpr, be.x - gR, be.y - gR * 0.95 - gt * 22 * scale, gR * 2, gR * 1.55);
            ctx.globalCompositeOperation = 'source-over';
          }
        }
      }
      ctx.globalAlpha = 1;
    });

    // Additive local dynamic lighting (muzzle/blast/flare ground pools)
    safeWorldLayer('lightFlashes', () => {
      if (sim.lightFlashes.length === 0 && sim.flares.length === 0) return;
      const amberGlow = getSoftSprite('glow_amber');
      const warmGlow = getSoftSprite('glow_warm');
      if (!amberGlow || !warmGlow) return;
      ctx.globalCompositeOperation = 'lighter';
      for (const lf of sim.lightFlashes) {
        if (!Number.isFinite(lf.x) || !Number.isFinite(lf.y) || !Number.isFinite(lf.r) || lf.r <= 0 || lf.maxLife <= 0) continue;
        if (lf.x < viewMinX - lf.r || lf.x > viewMaxX + lf.r) continue;
        const a = clamp(lf.life / lf.maxLife, 0, 1);
        ctx.globalAlpha = a * a * 0.65;
        ctx.drawImage(amberGlow, lf.x - lf.r, lf.y - lf.r, lf.r * 2, lf.r * 2);
      }
      for (const fl of sim.flares) {
        if (!Number.isFinite(fl.x) || !Number.isFinite(fl.y)) continue;
        if (fl.x < viewMinX - 280 || fl.x > viewMaxX + 280) continue;
        const gy = sim.terrain.getTerrainY(fl.x);
        const distY = gy - fl.y;
        if (distY > 0 && distY < 460) {
          const fade = clamp(fl.life / 2.6, 0, 1) * (1 - distY / 460);
          const poolR = 140 + distY * 0.35;
          ctx.globalAlpha = clamp(fade * 0.42, 0, 0.35);
          ctx.drawImage(warmGlow, fl.x - poolR, gy - 44, poolR * 2, 76);
        }
      }
    });

    // 11. World-Space Contextual Interaction Tag, Grenade Charge Arc & Training Popups
    safeWorldLayer('world_ui', () => {
      if (!isTitleMode && player && player.alive && (input.fragCharging || input.smokeCharging)) {
        const ang = player.aimAngle - player.facing * 0.25;
        const power = input.grenadeChargePower;
        const spd = (input.fragCharging ? 240 : 230) + power * (input.fragCharging ? 380 : 360);
        const vx0 = Math.cos(ang) * spd + (input.fragCharging ? player.vx * 0.3 : 0);
        const vy0 = Math.sin(ang) * spd - (input.fragCharging ? 95 + power * 70 : 90 + power * 60);
        const sx = player.pose.chest.x + player.facing * 10;
        const sy = player.pose.chest.y - 4;
        ctx.fillStyle = input.fragCharging ? 'rgba(245, 195, 110, 0.72)' : 'rgba(180, 210, 200, 0.72)';
        for (let i = 1; i <= 5; i++) {
          const tt = i * 0.09;
          const px = sx + vx0 * tt;
          const py = sy + vy0 * tt + 0.5 * 1350 * tt * tt;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.5, 2.6 - i * 0.25), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!isTitleMode && sim.activePrompt) {
        const pr = sim.activePrompt;
        ctx.save();
        try {
          ctx.font = '600 12px "Segoe UI", sans-serif';
          const label = `[${pr.key}] ${pr.label}`;
          let textW = this.promptWidthCache.get(label);
          if (textW === undefined) {
            textW = ctx.measureText(label).width;
            if (this.promptWidthCache.size >= 128) this.promptWidthCache.clear();
            this.promptWidthCache.set(label, textW);
          }
          const pw = textW + 16;
          ctx.fillStyle = 'rgba(14, 17, 20, 0.84)';
          ctx.strokeStyle = 'rgba(225, 185, 105, 0.65)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(pr.worldX - pw * 0.5, pr.worldY - 22, pw, 22, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#f2e8cf';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, pr.worldX, pr.worldY - 11);
        } finally {
          ctx.restore();
        }
      }

      if (sim.mode === 'training_range' && sim.hitPopups.length > 0) {
        ctx.save();
        try {
          ctx.font = '700 12px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          for (const pop of sim.hitPopups) {
            const a = clamp(pop.life / Math.max(0.01, pop.maxLife), 0, 1);
            ctx.globalAlpha = a;
            ctx.fillStyle = pop.color;
            ctx.fillText(pop.text, pop.x, pop.y);
          }
        } finally {
          ctx.restore();
        }
      }
    });

    // 11b. Fast-scrolling dark foreground parallax silhouette layer for cinematic depth
    safeLayer('foreground', () => drawForegroundParallax(ctx, sim, camLeft, camTop, w, h));

    // 12. Screen Vignette, Injury Pulse & Flash
    safeLayer('postfx', () => this.drawPostFX(ctx, sim, player, input, w, h, isTitleMode));
  }

  private drawPostFX(
    ctx: CanvasRenderingContext2D,
    sim: WorldSimulation,
    player: Soldier | undefined,
    input: PlayerInputState,
    w: number,
    h: number,
    isTitleMode: boolean
  ): void {
    // Cinematic vignette + subtle peripheral suppression tunnel when enemy rounds snap overhead
    const safeW = Math.max(10, Number.isFinite(w) ? w : 1280);
    const safeH = Math.max(10, Number.isFinite(h) ? h : 720);
    const supp = player && Number.isFinite(player.suppression) ? clamp(player.suppression, 0, 1) : 0;
    const qSupp = Math.round(supp * 20);
    const vigInner = Math.max(1, safeH * clamp(0.3 - (qSupp / 20) * 0.1, 0.16, 0.3));
    const vigOuter = Math.max(vigInner + 1, safeW * 0.72);
    const vigOuterAlpha = clamp(0.56 + (qSupp / 20) * 0.26, 0.56, 0.84);
    const vig = getCachedRadialGradient(
      ctx,
      `vig:${Math.round(safeW)}:${Math.round(safeH)}:${qSupp}`,
      safeW * 0.5,
      safeH * 0.5,
      vigInner,
      safeW * 0.5,
      safeH * 0.5,
      vigOuter,
      [
        [0, 'rgba(0,0,0,0)'],
        [1, `rgba(6,10,14,${vigOuterAlpha})`],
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
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = grainPat;
          ctx.fillRect(0, 0, safeW, safeH);
        } finally {
          ctx.restore();
        }
      }
    }

    const flash = Number.isFinite(sim.flashAlpha) ? clamp(sim.flashAlpha, 0, 0.28) : 0;
    if (flash > 0.01) {
      ctx.fillStyle = `rgba(255, 225, 170, ${flash})`;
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
      const bloodGrad = ctx.createRadialGradient(
        safeW * 0.5,
        safeH * 0.5,
        Math.max(1, safeH * 0.25),
        safeW * 0.5,
        safeH * 0.5,
        Math.max(2, safeW * 0.65)
      );
      bloodGrad.addColorStop(0, 'rgba(130, 8, 12, 0)');
      bloodGrad.addColorStop(1, `rgba(145, 10, 16, ${intensity * pulse})`);
      ctx.fillStyle = bloodGrad;
      ctx.fillRect(0, 0, safeW, safeH);

      if (player.blood < 32 || (player.bleedCollapseTimer ?? 0) > 0) {
        const collapseT =
          (player.bleedCollapseTimer ?? 0) > 0
            ? 1 - clamp((player.bleedCollapseTimer ?? 0) / 1.25, 0, 1)
            : clamp((32 - player.blood) / 32, 0, 0.7);
        const beat = 0.85 + 0.15 * Math.sin(sim.time * (player.blood < 15 ? 4.2 : 6.2));
        const outerR = Math.max(2, safeW * 0.64);
        const innerR = clamp(safeH * clamp(0.32 - collapseT * 0.24, 0.05, 0.32), 1, outerR - 1);
        const blackOut = ctx.createRadialGradient(safeW * 0.5, safeH * 0.5, innerR, safeW * 0.5, safeH * 0.5, outerR);
        blackOut.addColorStop(0, `rgba(10, 6, 8, ${collapseT * 0.28})`);
        blackOut.addColorStop(1, `rgba(4, 4, 6, ${clamp(collapseT * 0.92 * beat, 0, 0.92)})`);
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
    if (this.lastErrorSummary) {
      ctx.save();
      try {
        ctx.font = '600 11px monospace';
        const txt = `[渲染异常] ${this.lastErrorSummary.slice(0, 76)}`;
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
