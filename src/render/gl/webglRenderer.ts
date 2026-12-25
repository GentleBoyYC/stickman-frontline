import { MAP_ZONES, TERRAIN_STEP, WEAPON_SPECS } from '../../core/constants';
import { clamp } from '../../core/math';
import { perfProbe } from '../../core/perfProbe';
import type {
  Faction,
  PlayerInputState,
  PlayerNation,
  Soldier,
  Vehicle,
  WorldLandmark,
} from '../../core/types';
import type { WorldSimulation } from '../../simulation/worldSim';
import { resolveVisualFaction } from '../flags';
import { getMapTheme, type MapThemeConfig } from '../mapThemes';
import { GLBatcher2D } from './batcher';
import { parseColor } from './colorUtil';
import { drawRagdollGL, drawSoldierGL } from './entityDrawGL';
import { GLTextureManager } from './texturesGL';
import { drawFrontlineNodeGL, drawVehicleGL, drawWavingFlagGL } from './vehicleDrawGL';
import { WorldTextOverlay } from './worldTextOverlay';

function detRand(seed: number, k: number): number {
  const s = Math.sin(seed * 19.73 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function mixRgbFloat(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number
): [number, number, number, number] {
  const k = clamp(t, 0, 1);
  return [
    (a[0] + (b[0] - a[0]) * k) / 255,
    (a[1] + (b[1] - a[1]) * k) / 255,
    (a[2] + (b[2] - a[2]) * k) / 255,
    1,
  ];
}

/**
 * Zero-dependency WebGL2 2D battlefield renderer (C1 architecture).
 * Keeps mobile VRAM low (single 512x256 sprite atlas + 4x 256px tiles + DOM text overlay pool)
 * and renders all environment, atmosphere, particles, explosions, vehicles, soldiers, and
 * single-pass GLSL post-processing in minimal batched draw calls.
 */
export class WebGLBattlefieldRenderer {
  private gl: WebGL2RenderingContext;
  private batcher: GLBatcher2D;
  private textures: GLTextureManager;
  private textOverlay: WorldTextOverlay;
  private speechCandidates: Soldier[] = [];
  private shockwavesBuf = new Float32Array(16); // 4 * vec4
  private lightsBuf = new Float32Array(32); // 8 * vec4
  private lightColorsBuf = new Float32Array(24); // 8 * vec3
  private lastDrawCalls = 0;

  constructor(gl: WebGL2RenderingContext, hudHost: HTMLElement | null) {
    this.gl = gl;
    this.batcher = new GLBatcher2D(gl);
    this.textures = new GLTextureManager();
    this.textures.init(gl);
    this.textOverlay = new WorldTextOverlay(hudHost);
  }

  public getLastDrawCalls(): number {
    return this.lastDrawCalls;
  }

  public hideOverlays(): void {
    this.textOverlay.hideAll();
  }

  public render(
    sim: WorldSimulation,
    input: PlayerInputState,
    viewW: number,
    viewH: number,
    pixelW: number,
    pixelH: number,
    isTitleMode: boolean
  ): void {
    if (this.gl.isContextLost()) return;

    const batch = this.batcher;
    const prof = perfProbe.enabled;
    const theme = getMapTheme(sim.mapTheme);

    const shakeScale = sim.settings ? sim.settings.shakeScale : 1;
    const shakeX = sim.screenShake > 0 ? (Math.random() - 0.5) * sim.screenShake * 1.4 * shakeScale : 0;
    const shakeY = sim.screenShake > 0 ? (Math.random() - 0.5) * sim.screenShake * 1.4 * shakeScale : 0;
    const zoom = clamp(sim.cameraZoom || 1, 0.72, 2.2);
    const worldViewW = viewW / zoom;
    const worldViewH = viewH / zoom;
    const safeCamX = Number.isFinite(sim.cameraX) ? clamp(sim.cameraX, 0, 42000) : 800;
    const safeCamY = Number.isFinite(sim.cameraY) ? clamp(sim.cameraY, -100, 1200) : 380;
    const camLeft = safeCamX - worldViewW * 0.5 + shakeX;
    const camTop = safeCamY - worldViewH * 0.5 + shakeY;
    const viewMinX = camLeft - 240;
    const viewMaxX = camLeft + worldViewW + 240;

    sim.refreshEntityMaps();
    const player = sim.getPlayer();

    const useSceneFbo = sim.settings?.quality !== 'smooth';
    batch.beginFrame(pixelW, pixelH, useSceneFbo);

    const timed = (label: string, fn: () => void) => {
      if (!prof) {
        fn();
        return;
      }
      const t0 = perfProbe.now();
      fn();
      perfProbe.add(`gl_${label}`, perfProbe.now() - t0);
    };

    // 1. Screen-space Sky, Backlight, Clouds, Parallax Mountains & Precipitation
    batch.setView(0, 0, viewW, viewH);
    timed('sky', () => this.drawSkyAndParallax(sim, theme, camLeft, camTop, viewW, viewH));

    // 2. World-space layers
    batch.setView(camLeft, camTop, worldViewW, worldViewH);
    timed('landmarks', () => {
      this.drawLandmarks(sim, viewMinX, viewMaxX);
      this.drawFrontlineNodes(sim, viewMinX, viewMaxX);
      this.drawCanalWater(sim, theme, viewMinX, viewMaxX);
      // Subtle atmospheric haze veil separating background landmarks from foreground combat
      batch.fillVerticalGradientRect(camLeft - 40, camTop, worldViewW + 80, worldViewH, [
        [0.25, 'rgba(66, 72, 78, 0)'],
        [0.58, 'rgba(78, 72, 66, 0.22)'],
        [0.75, 'rgba(42, 36, 31, 0.08)'],
      ]);
    });

    timed('terrain', () => {
      this.drawTerrain(sim, theme, camLeft, worldViewW, camTop + worldViewH + 220);
      this.drawPlatforms(sim, viewMinX, viewMaxX);
      this.drawObstacles(sim, viewMinX, viewMaxX);
      this.drawTrenchMist(sim, camLeft, worldViewW);
      this.drawCratesMinesPickups(sim, viewMinX, viewMaxX);
    });

    timed('ragdolls', () => {
      const len = sim.ragdolls.length;
      for (let i = 0; i < len; i++) {
        const rag = sim.ragdolls[i];
        const root = rag.nodes?.[0];
        if (!root || !Number.isFinite(root.x) || !Number.isFinite(root.y)) continue;
        if (root.x < viewMinX || root.x > viewMaxX) continue;
        drawRagdollGL(batch, rag, sim.playerNation);
      }
    });

    let interiorVeh: Vehicle | null = null;
    timed('vehicles', () => {
      for (let i = 0; i < sim.vehicles.length; i++) {
        const v = sim.vehicles[i];
        if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) continue;
        if (v.x < viewMinX - 180 || v.x > viewMaxX + 180) continue;
        if (player && player.alive && player.inVehicleId === v.id) {
          interiorVeh = v;
        } else {
          drawVehicleGL(batch, this.textures, v, false, sim.playerNation);
        }
      }
    });

    const speech = this.speechCandidates;
    speech.length = 0;
    timed('soldiers', () => {
      for (let i = 0; i < sim.soldiers.length; i++) {
        const s = sim.soldiers[i];
        if (!s.alive || s.inVehicleId !== null) continue;
        if (s.boarding && s.boarding.phase === 'close_door') continue;
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        if (s.x < viewMinX || s.x > viewMaxX) continue;
        const patient = s.healMode === 'ally' && s.healingTargetId ? sim.soldierById.get(s.healingTargetId) : undefined;
        let rimDir = 0;
        let rimStrength = 0;
        for (let k = 0; k < sim.lightFlashes.length; k++) {
          const lf = sim.lightFlashes[k];
          const dx = lf.x - s.x;
          const dy = lf.y - (s.y - 26);
          const d = Math.hypot(dx, dy);
          if (lf.r > 0 && d < lf.r * 1.45) {
            const pwr = (1 - d / (lf.r * 1.45)) * clamp(lf.life / Math.max(0.01, lf.maxLife), 0, 1);
            if (pwr > rimStrength) {
              rimStrength = pwr;
              rimDir = dx >= 0 ? 1 : -1;
            }
          }
        }
        if (rimStrength < 0.55) {
          for (let k = 0; k < sim.flares.length; k++) {
            const fl = sim.flares[k];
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
        drawSoldierGL(batch, this.textures, s, patient, lightRim, sim.playerNation, theme, sim.time);
        if (
          s.speechTimer > 0 &&
          s.speechText &&
          s.x > camLeft + 70 &&
          s.x < camLeft + worldViewW - 70 &&
          (!isTitleMode || s.x > camLeft + 460)
        ) {
          speech.push(s);
        }
      }
      if (interiorVeh) {
        drawVehicleGL(batch, this.textures, interiorVeh, true, sim.playerNation);
      }
    });

    timed('sky_ent', () => {
      this.drawFlares(sim, viewMinX, viewMaxX);
      this.drawReconPlane(sim, viewMinX, viewMaxX);
      this.drawDrones(sim, viewMinX, viewMaxX);
      this.drawArtillery(sim, viewMinX, viewMaxX);
    });

    timed('projectiles', () => this.drawProjectiles(sim, viewMinX, viewMaxX));
    timed('particles', () => this.drawParticles(sim, viewMinX, viewMaxX));
    timed('blasts', () => this.drawBlastEffects(sim, viewMinX, viewMaxX));
    timed('lights', () => this.drawLightFlashes(sim, viewMinX, viewMaxX));

    // Grenade charge trajectory dots
    if (!isTitleMode && player && player.alive && (input.fragCharging || input.smokeCharging)) {
      const ang = player.aimAngle - player.facing * 0.25;
      const power = input.grenadeChargePower;
      const spd = (input.fragCharging ? 240 : 230) + power * (input.fragCharging ? 380 : 360);
      const vx0 = Math.cos(ang) * spd + (input.fragCharging ? player.vx * 0.3 : 0);
      const vy0 = Math.sin(ang) * spd - (input.fragCharging ? 95 + power * 70 : 90 + power * 60);
      const sx = player.pose.chest.x + player.facing * 10;
      const sy = player.pose.chest.y - 4;
      const col = input.fragCharging ? 'rgba(245, 195, 110, 0.72)' : 'rgba(180, 210, 200, 0.72)';
      for (let i = 1; i <= 5; i++) {
        const tt = i * 0.09;
        batch.fillCircle(
          sx + vx0 * tt,
          sy + vy0 * tt + 0.5 * 1350 * tt * tt,
          Math.max(0.8, 2.6 - i * 0.25),
          col,
          1,
          8
        );
      }
    }

    // 3. Screen-space foreground parallax silhouette + single-pass PostFX + reticle
    batch.setView(0, 0, viewW, viewH);
    timed('fg', () => this.drawForegroundParallax(sim, theme, camLeft, viewW, viewH));

    // Screen-space mud splats
    if (!isTitleMode && sim.settings.quality !== 'smooth' && sim.mudSplats.length > 0) {
      for (let i = 0; i < sim.mudSplats.length; i++) {
        const spl = sim.mudSplats[i];
        const a = clamp(spl.life / spl.maxLife, 0, 1) * 0.42;
        batch.fillEllipse(spl.xNorm * viewW, spl.yNorm * viewH, spl.r, spl.r * 1.25, 0, 'rgba(42,32,22,1)', a, 10);
      }
    }

    timed('postfx', () => {
      const supp = player && Number.isFinite(player.suppression) ? clamp(player.suppression, 0, 1) : 0;
      let bloodAlpha = 0;
      let collapseAlpha = 0;
      if (player && (player.bleedRate > 0 || player.hp < 45 || player.blood < 32 || (player.bleedCollapseTimer ?? 0) > 0)) {
        const intensity = clamp((1 - player.hp / player.maxHp) * 0.38 + (player.bleedRate > 0 ? 0.16 : 0), 0, 0.52);
        bloodAlpha = intensity * (0.75 + 0.25 * Math.sin(sim.time * 7));
        if (player.blood < 32 || (player.bleedCollapseTimer ?? 0) > 0) {
          const collapseT =
            (player.bleedCollapseTimer ?? 0) > 0
              ? 1 - clamp((player.bleedCollapseTimer ?? 0) / 1.25, 0, 1)
              : clamp((32 - player.blood) / 32, 0, 0.7);
          const beat = 0.85 + 0.15 * Math.sin(sim.time * (player.blood < 15 ? 4.2 : 6.2));
          collapseAlpha = clamp(collapseT * 0.92 * beat, 0, 0.92);
        }
      }
      const fadeOutAlpha =
        !isTitleMode && !sim.victory && player && !player.alive
          ? clamp((sim.playerDeathTimer - 0.1) / 1.15, 0, 1) * 0.74
          : 0;

      // Collect up to 4 active explosion shockwave refraction ripples & 8 dynamic GPU point lights
      let shockCount = 0;
      let lightCount = 0;
      if (useSceneFbo) {
        const toScreenU = (wx: number) => (wx - camLeft) / Math.max(1, worldViewW);
        const toScreenV = (wy: number) => (wy - camTop) / Math.max(1, worldViewH);

        for (let i = 0; i < sim.blastEffects.length && shockCount < 4; i++) {
          const be = sim.blastEffects[i];
          if (be.age >= 0.44 || be.radius <= 0) continue;
          const su = toScreenU(be.x);
          const sv = toScreenV(be.y);
          if (su < -0.35 || su > 1.35 || sv < -0.35 || sv > 1.35) continue;
          const t = be.age / 0.44;
          const radH = ((be.radius * (0.35 + t * 2.15)) / Math.max(1, worldViewH));
          const strength = (1 - t) * (1 - t) * clamp(be.radius / 105, 0.45, 1.25);
          const o = shockCount * 4;
          this.shockwavesBuf[o] = su;
          this.shockwavesBuf[o + 1] = sv;
          this.shockwavesBuf[o + 2] = radH;
          this.shockwavesBuf[o + 3] = strength;
          shockCount++;
        }

        const pushLight = (wx: number, wy: number, radiusPx: number, intensity: number, r: number, g: number, b: number) => {
          if (lightCount >= 8 || intensity <= 0.02) return;
          const su = toScreenU(wx);
          const sv = toScreenV(wy);
          if (su < -0.5 || su > 1.5 || sv < -0.5 || sv > 1.5) return;
          const o = lightCount * 4;
          this.lightsBuf[o] = su;
          this.lightsBuf[o + 1] = sv;
          this.lightsBuf[o + 2] = radiusPx / Math.max(1, worldViewH);
          this.lightsBuf[o + 3] = intensity;
          const co = lightCount * 3;
          this.lightColorsBuf[co] = r;
          this.lightColorsBuf[co + 1] = g;
          this.lightColorsBuf[co + 2] = b;
          lightCount++;
        };

        for (let i = 0; i < sim.lightFlashes.length && lightCount < 5; i++) {
          const lf = sim.lightFlashes[i];
          const a = clamp(lf.life / Math.max(0.01, lf.maxLife), 0, 1);
          pushLight(lf.x, lf.y, lf.r * 2.4, a * a * 0.72, 1.0, 0.66, 0.34);
        }
        for (let i = 0; i < sim.flares.length && lightCount < 7; i++) {
          const fl = sim.flares[i];
          const fade = clamp(fl.life / 2.6, 0, 1);
          const red = fl.color === '#ff6454';
          pushLight(fl.x, fl.y, 440, fade * 0.42, 1.0, red ? 0.34 : 0.85, red ? 0.28 : 0.56);
        }
        if (sim.mode === 'campaign') {
          const trenchSpots = [28200, 29060, 30200, 31600, 34320, 36100];
          for (let i = 0; i < trenchSpots.length && lightCount < 8; i++) {
            const bx = trenchSpots[i] + 24;
            if (bx < viewMinX - 180 || bx > viewMaxX + 180) continue;
            const by = sim.terrain.getTerrainY(bx) - 18;
            const flicker = 0.84 + 0.16 * Math.sin(sim.time * 7.5 + bx * 0.01);
            pushLight(bx, by, 185, 0.34 * flicker, 1.0, 0.56, 0.22);
          }
        }
      }

      batch.drawPostFx({
        time: sim.time,
        width: pixelW,
        height: pixelH,
        vignetteRgb: theme.postFx.vignetteRgb,
        vignetteAlpha: 0.56,
        suppression: supp,
        grainAlpha: sim.settings.quality === 'smooth' ? 0 : theme.postFx.grainAlpha,
        flashRgb: theme.postFx.flashRgb,
        flashAlpha: Number.isFinite(sim.flashAlpha) ? clamp(sim.flashAlpha, 0, 0.28) : 0,
        bloodAlpha,
        collapseAlpha,
        fadeOutAlpha,
        shockCount,
        shockwaves: this.shockwavesBuf,
        lightCount,
        lights: this.lightsBuf,
        lightColors: this.lightColorsBuf,
      });

      // Dynamic recoil reticle drawn crisp above PostFX
      if (!isTitleMode && !sim.victory && player && player.alive) {
        const cx = input.mouseScreenX;
        const cy = input.mouseScreenY;
        const hasWeapon = Boolean(player.slots[player.activeSlot]) || player.operatingNodeId !== null;
        if (hasWeapon) {
          const activeId = player.operatingNodeId !== null ? 'lmg' : (player.slots[player.activeSlot]?.weaponId ?? 'rifle');
          const spec = WEAPON_SPECS[activeId];
          const spreadPx = clamp((spec.baseSpread + player.recoilBloom + Math.abs(player.recoilAngle) * 0.45) * 185, 6, 48);
          const col = player.reloading ? 'rgba(220, 130, 70, 0.85)' : 'rgba(242, 232, 200, 0.88)';
          batch.strokeLine(cx - spreadPx - 6, cy, cx - spreadPx, cy, 1.6, col);
          batch.strokeLine(cx + spreadPx, cy, cx + spreadPx + 6, cy, 1.6, col);
          batch.strokeLine(cx, cy - spreadPx - 6, cx, cy - spreadPx, 1.6, col);
          batch.strokeLine(cx, cy + spreadPx, cx, cy + spreadPx + 6, 1.6, col);
        }
        batch.fillCircle(cx, cy, 1.6, hasWeapon ? '#e7cf85' : 'rgba(235,226,200,0.55)', 1, 8);
      }
      batch.flush();
    });

    this.lastDrawCalls = batch.getDrawCalls();

    // Sort top 2 speech candidates without allocating a new array
    if (speech.length > 2) {
      speech.sort((a, b) => {
        if (b.speechPriority !== a.speechPriority) return b.speechPriority - a.speechPriority;
        return Math.abs(a.x - sim.cameraX) - Math.abs(b.x - sim.cameraX);
      });
    }
    this.textOverlay.update(sim, speech, safeCamX + shakeX, safeCamY + shakeY, zoom, viewW, viewH, isTitleMode);
  }

  private drawSkyAndParallax(
    sim: WorldSimulation,
    theme: MapThemeConfig,
    camLeft: number,
    camTop: number,
    w: number,
    h: number
  ): void {
    const batch = this.batcher;
    const px = sim.mode === 'campaign' ? clamp(sim.cameraX / 42000, 0, 1) : 0.1;
    const { baseToVillage, midCorridor, frontlineToCitadel } = theme.sky;
    let topC: [number, number, number, number];
    let midC: [number, number, number, number];
    let botC: [number, number, number, number];
    if (px < 0.3) {
      const u = px / 0.3;
      topC = mixRgbFloat(baseToVillage.top, midCorridor.top, u);
      midC = mixRgbFloat(baseToVillage.mid, midCorridor.mid, u);
      botC = mixRgbFloat(baseToVillage.bot, midCorridor.bot, u);
    } else if (px < 0.65) {
      const u = (px - 0.3) / 0.35;
      topC = mixRgbFloat(midCorridor.top, frontlineToCitadel.top, u);
      midC = mixRgbFloat(midCorridor.mid, frontlineToCitadel.mid, u);
      botC = mixRgbFloat(midCorridor.bot, frontlineToCitadel.bot, u);
    } else {
      const u = (px - 0.65) / 0.35;
      if (theme.id === 'winter') {
        topC = mixRgbFloat(frontlineToCitadel.top, [46, 54, 68], u);
        midC = mixRgbFloat(frontlineToCitadel.mid, [94, 102, 114], u);
        botC = mixRgbFloat(frontlineToCitadel.bot, [158, 148, 148], u);
      } else {
        topC = mixRgbFloat(frontlineToCitadel.top, [30, 26, 30], u);
        midC = mixRgbFloat(frontlineToCitadel.mid, [64, 54, 54], u);
        botC = mixRgbFloat(frontlineToCitadel.bot, [118, 86, 74], u);
      }
    }
    const endC = parseColor(theme.sky.bottomHex);
    const yMid = h * 0.44;
    const yBot = h * 0.74;
    batch.fillGradQuad(0, 0, topC, w, 0, topC, w, yMid, midC, 0, yMid, midC);
    batch.fillGradQuad(0, yMid, midC, w, yMid, midC, w, yBot, botC, 0, yBot, botC);
    batch.fillGradQuad(0, yBot, botC, w, yBot, botC, w, h, endC, 0, h, endC);

    // Backlight cloud break
    batch.fillVerticalGradientRect(0, h * 0.14, w, h * 0.58, theme.sky.backlightStops);

    // Sweeping distant searchlights near frontline/citadel
    if (sim.mode === 'campaign' && sim.cameraX > 26500 && !sim.victory) {
      const sAlpha = 0.04 + clamp((sim.cameraX - 26500) / 10000, 0, 1) * 0.12;
      const baseBeam: [number, number, number, number] = [1, 0.91, 0.725, sAlpha];
      const tipBeam: [number, number, number, number] = [1, 0.91, 0.725, 0];
      for (let idx = 0; idx < 3; idx++) {
        if (idx === 2 && sim.cameraX < 33000) continue;
        const bx = w * (idx === 0 ? 0.62 : idx === 1 ? 0.92 : 0.34);
        const by = h * 0.72;
        const sweep = Math.sin(sim.time * (0.34 + idx * 0.15) + idx * 2.1) * 0.48 - 0.3;
        const cos = Math.cos(sweep);
        const sin = Math.sin(sweep);
        const beamH = h * 0.95;
        const x0 = bx - cos * 8;
        const y0 = by - sin * 8;
        const x1 = bx + cos * 8;
        const y1 = by + sin * 8;
        const tx = bx + sin * beamH;
        const ty = by - cos * beamH;
        batch.fillGradQuad(x0, y0, baseBeam, x1, y1, baseBeam, tx + cos * 105, ty + sin * 105, tipBeam, tx - cos * 105, ty - sin * 105, tipBeam);
      }
    }

    // Horizon artillery flicker glow
    const [er, eg, eb] = theme.sky.horizonEmberRgb;
    batch.fillVerticalGradientRect(0, h * 0.28, w, h * 0.44, [
      [0, 'rgba(255, 130, 55, 0)'],
      [0.65, `rgba(${er}, ${eg}, ${eb}, ${0.14 + sim.ambientFlash * 0.28})`],
      [1, 'rgba(40, 26, 20, 0)'],
    ]);

    const isSmooth = sim.settings?.quality === 'smooth';
    const atlas = this.textures.atlasTex;
    if (atlas) {
      const cDark = this.textures.atlasUVs.get('cloud_dark');
      const cMid = this.textures.atlasUVs.get('cloud_mid');
      if (cDark && cMid) {
        const count = isSmooth ? 3 : 5;
        for (let ci = 0; ci < count; ci++) {
          const cw = 340 + (ci % 3) * 160;
          const ch = 82 + (ci % 2) * 34;
          const drift = sim.time * (4.2 + (ci % 3) * 1.8) + camLeft * 0.06;
          const cx = (((ci * 360 - drift) % (w + cw * 2)) + (w + cw * 2)) % (w + cw * 2) - cw;
          const cy = h * (0.04 + (ci % 4) * 0.075);
          batch.drawSprite(atlas, ci % 2 === 0 ? cDark : cMid, cx - cw * 0.5, cy - ch * 0.5, cw, ch, 1);
        }
      }
      if (!isSmooth) {
        const smk = this.textures.atlasUVs.get('smoke_dark');
        if (smk) {
          const horizonSmokeY = h * 0.56 - (camTop - 175) * 0.16;
          const colSpacing = 520;
          const firstCol = Math.floor((camLeft * 0.22) / colSpacing) - 1;
          const lastCol = Math.ceil((camLeft * 0.22 + w) / colSpacing) + 1;
          for (let i = firstCol; i <= lastCol; i++) {
            const seed = Math.abs(Math.sin(i * 45.123) * 19381.4) % 1;
            if (seed < (sim.mode === 'campaign' && sim.cameraX < 11000 ? 0.72 : 0.44)) continue;
            const bx = i * colSpacing - camLeft * 0.22 + seed * 140;
            for (let p = 0; p < 4; p++) {
              const u = (sim.time * 0.1 + p * 0.25 + seed) % 1;
              const pxOff = u * 44 + Math.sin(sim.time * 0.4 + p + i) * 10;
              const pyOff = u * (110 + seed * 85);
              const pr = 24 + u * 48;
              batch.drawSprite(atlas, smk, bx + pxOff - pr, horizonSmokeY - pyOff - pr, pr * 2, pr * 2, (1 - u) * 0.28);
            }
          }
        }
      }
    }

    // 3-layer parallax ridges
    const horizonBase = h * 0.49 - (camTop - 175) * 0.16;
    const farC = parseColor(theme.sky.farRidgeColor, theme.sky.farRidgeAlpha);
    for (let sx = 0; sx < w + 44; sx += 44) {
      const wx0 = sx + camLeft * 0.12;
      const wx1 = sx + 44 + camLeft * 0.12;
      const y0 = horizonBase - 22 + Math.sin(wx0 * 0.0014) * 46 + Math.sin(wx0 * 0.0038 + 1.2) * 22;
      const y1 = horizonBase - 22 + Math.sin(wx1 * 0.0014) * 46 + Math.sin(wx1 * 0.0038 + 1.2) * 22;
      batch.fillQuadRGBA(sx, y0, sx + 44, y1, sx + 44, h, sx, h, farC[0], farC[1], farC[2], farC[3]);
    }
    const midHillC = parseColor(theme.sky.midHillColor, theme.sky.midHillAlpha);
    for (let sx = 0; sx < w + 32; sx += 32) {
      const wx0 = sx + camLeft * 0.22;
      const wx1 = sx + 32 + camLeft * 0.22;
      const y0 = horizonBase + Math.sin(wx0 * 0.0024) * 34 + Math.sin(wx0 * 0.0075) * 14 + (Math.sin(wx0 * 0.017) > 0.82 ? -24 : 0);
      const y1 = horizonBase + Math.sin(wx1 * 0.0024) * 34 + Math.sin(wx1 * 0.0075) * 14 + (Math.sin(wx1 * 0.017) > 0.82 ? -24 : 0);
      batch.fillQuadRGBA(sx, y0, sx + 32, y1, sx + 32, h, sx, h, midHillC[0], midHillC[1], midHillC[2], midHillC[3]);
    }

    batch.fillVerticalGradientRect(0, horizonBase - 24, w, 172, theme.sky.valleyMistStops);

    const bankC = parseColor(theme.sky.slopeBankColor, theme.sky.slopeBankAlpha);
    for (let sx = 0; sx < w + 32; sx += 32) {
      const wx0 = sx + camLeft * 0.29;
      const wx1 = sx + 32 + camLeft * 0.29;
      const y0 = horizonBase + 40 + Math.sin(wx0 * 0.0031 + 2.4) * 18 + Math.sin(wx0 * 0.009) * 8;
      const y1 = horizonBase + 40 + Math.sin(wx1 * 0.0031 + 2.4) * 18 + Math.sin(wx1 * 0.009) * 8;
      batch.fillQuadRGBA(sx, y0, sx + 32, y1, sx + 32, h, sx, h, bankC[0], bankC[1], bankC[2], bankC[3]);
    }

    // Distant skeletal trees, smokestacks & shattered roofs (zero alpha overlap, anchored deeply into slope bank!)
    const silC = parseColor(theme.sky.silhouetteColor, theme.sky.silhouetteAlpha);
    const spacing = 165;
    const firstIdx = Math.floor((camLeft * 0.42) / spacing) - 1;
    const lastIdx = Math.ceil((camLeft * 0.42 + w) / spacing) + 1;
    for (let i = firstIdx; i <= lastIdx; i++) {
      const sx = i * spacing - camLeft * 0.42;
      const seed = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const baseY = horizonBase + 36;
      const bottomExtend = Math.max(68, h - baseY + 12);
      if (seed < 0.42) {
        batch.fillRectRGBA(sx, baseY - 62, 5, 62 + bottomExtend, silC[0], silC[1], silC[2], silC[3]);
        batch.fillQuadRGBA(sx + 5, baseY - 45, sx + 18, baseY - 58, sx + 16, baseY - 61, sx + 5, baseY - 49, silC[0], silC[1], silC[2], silC[3]);
      } else if (seed < 0.78) {
        // Upper smokestack stops exactly at roof edge baseY - 38 so semi-transparent fill NEVER double-darkens!
        batch.fillRectRGBA(sx, baseY - 82, 13, 44, silC[0], silC[1], silC[2], silC[3]);
        batch.fillRectRGBA(sx - 14, baseY - 38, 42, 38 + bottomExtend, silC[0], silC[1], silC[2], silC[3]);
      } else {
        batch.fillRectRGBA(sx - 20, baseY - 34, 44, 34 + bottomExtend, silC[0], silC[1], silC[2], silC[3]);
        batch.fillTriRGBA(sx - 20, baseY - 34, sx + 4, baseY - 66, sx + 24, baseY - 34, silC[0], silC[1], silC[2], silC[3]);
      }
    }

    // Weather wave, autumn leaves / embers, rain / snow
    const weatherWave = Math.sin(sim.time * 0.045);
    const mistStrength = clamp((weatherWave + 0.15) * 0.65, 0, 0.72);
    const inVillage = sim.mode === 'campaign' && sim.cameraX > 2600 && sim.cameraX < 12200;
    if (inVillage) {
      const leafCount = isSmooth ? 7 : 14;
      for (let lf = 0; lf < leafCount; lf++) {
        const lx = ((lf * 197 + sim.time * (26 + (lf % 4) * 5) - camLeft * 0.65) % (w + 60) + (w + 60)) % (w + 60) - 30;
        const ly = ((lf * 113 + sim.time * (22 + (lf % 3) * 6) + Math.sin(sim.time * 1.8 + lf) * 14) % h + h) % h;
        batch.fillEllipse(lx, ly, 3.2, 1.5, sim.time + lf, theme.precipitation.villageLeafColor, 1, 6);
      }
    } else {
      const emberBase = sim.cameraX > 25000 ? 34 : 20;
      const emberCount = isSmooth ? Math.floor(emberBase * 0.5) : emberBase;
      const ec = parseColor(theme.precipitation.emberColor);
      for (let m = 0; m < emberCount; m++) {
        const mx = ((m * 173 + sim.time * (18 + (m % 5) * 4) - camLeft * 0.5) % (w + 60) + (w + 60)) % (w + 60) - 30;
        const my = ((m * 97 - sim.time * (10 + (m % 3) * 5)) % h + h) % h;
        batch.fillRectRGBA(mx, my, 2, 2, ec[0], ec[1], ec[2], ec[3]);
      }
    }

    const heavy = sim.mode === 'campaign' && sim.cameraX > 14000;
    const [pr, pg, pb] = theme.precipitation.streakRgb;
    if (theme.precipitation.kind === 'snow') {
      const baseCnt = heavy ? theme.precipitation.heavyCount : theme.precipitation.lightCount;
      const cnt = isSmooth ? Math.floor(baseCnt * 0.45) : baseCnt;
      const sa = clamp((heavy ? theme.precipitation.heavyAlpha : theme.precipitation.lightAlpha) + mistStrength * 0.14, 0.35, 0.9);
      for (let s = 0; s < cnt; s++) {
        const layer = s % 3;
        const speedY = 38 + layer * 24 + (heavy ? 26 : 0);
        const speedX = 48 + layer * 30 + (heavy ? 42 : 0);
        const flutter = Math.sin(sim.time * (1.2 + layer * 0.4) + s * 1.7) * (10 + layer * 4);
        const sx = (((s * 149 - sim.time * speedX + flutter - camLeft * (0.28 + layer * 0.14)) % (w + 80)) + (w + 80)) % (w + 80) - 40;
        const sy = (((s * 97 + sim.time * speedY) % (h + 40)) + (h + 40)) % (h + 40) - 20;
        const r = layer === 0 ? 1.15 : layer === 1 ? 1.8 : 2.5;
        batch.fillCircleRGBA(sx, sy, r, pr / 255, pg / 255, pb / 255, sa, 6);
      }
    } else {
      const ra = (heavy ? theme.precipitation.heavyAlpha : theme.precipitation.lightAlpha) + mistStrength * 0.06;
      const baseCnt = heavy ? theme.precipitation.heavyCount : theme.precipitation.lightCount;
      const cnt = isSmooth ? Math.floor(baseCnt * 0.45) : baseCnt;
      const dx = heavy ? -8 : -5;
      const dy = heavy ? 22 : 16;
      for (let r = 0; r < cnt; r++) {
        const rx = ((r * 137 - sim.time * (heavy ? 130 : 88) - camLeft * 0.35) % (w + 80) + (w + 80)) % (w + 80) - 40;
        const ry = ((r * 89 + sim.time * (heavy ? 440 : 340)) % (h + 40)) - 20;
        batch.strokeLineRGBA(rx, ry, rx + dx, ry + dy, 1.05, pr / 255, pg / 255, pb / 255, ra);
      }
    }

    if (mistStrength > 0.18 && !isSmooth) {
      const [mr, mg, mb] = theme.sky.mistVeilBottomRgb;
      batch.fillVerticalGradientRect(0, h * 0.38, w, h * 0.47, [
        [0, theme.sky.mistVeilTopRgba],
        [1, `rgba(${mr}, ${mg}, ${mb}, ${mistStrength * theme.sky.mistVeilBottomScale})`],
      ]);
    }
  }

  private drawCanalWater(sim: WorldSimulation, theme: MapThemeConfig, minX: number, maxX: number): void {
    const c = MAP_ZONES.canalCenter;
    if (maxX < c - 340 || minX > c + 340) return;
    const waterTop = 618;
    const batch = this.batcher;
    batch.fillVerticalGradientRect(c - 300, waterTop, 600, 65, [
      [0, theme.canal.topColor],
      [1, theme.canal.bottomColor],
    ]);
    if (theme.canal.frozen) {
      batch.fillRect(c - 300, waterTop, 600, 6, 'rgba(232, 242, 250, 0.58)');
      for (let wx = c - 270; wx < c + 260; wx += 68) {
        batch.strokeLine(wx, waterTop + 8, wx + 24, waterTop + 26, 1.2, theme.canal.waveStroke);
        batch.strokeLine(wx + 24, waterTop + 26, wx + 10, waterTop + 46, 1.1, theme.canal.waveStroke);
      }
    } else {
      const [wr, wg, wb] = theme.canal.rippleRgb;
      for (let wx = c - 280; wx < c + 270; wx += 42) {
        const wave = Math.sin(sim.time * 2.2 + wx * 0.05) * 2;
        batch.strokeLine(wx, waterTop + 5 + wave, wx + 22, waterTop + 5 + wave, 1.1, theme.canal.waveStroke);
        const rip = (sim.time * 1.4 + wx * 0.013) % 1;
        batch.strokeEllipse(wx + 12, waterTop + 14 + (wx % 20), 4 + rip * 14, 1.5 + rip * 3, 0.9, `rgba(${wr},${wg},${wb},1)`, 0.22 * (1 - rip), 10);
      }
      // Subtle shimmering reflections of active flares & nearby blast flashes on canal water
      for (let i = 0; i < sim.flares.length; i++) {
        const fl = sim.flares[i];
        if (fl.x < c - 300 || fl.x > c + 300) continue;
        const fade = clamp(fl.life / 2.6, 0, 1);
        const red = fl.color === '#ff6454';
        for (let r = 0; r < 5; r++) {
          const rw = 26 - r * 3.5 + Math.sin(sim.time * 4.5 + r * 1.4) * 5;
          const ry = waterTop + 6 + r * 10;
          batch.strokeLine(fl.x - rw, ry, fl.x + rw, ry, 2.2, red ? 'rgba(255,112,92,1)' : 'rgba(255,228,158,1)', fade * (0.28 - r * 0.04));
        }
      }
      for (let i = 0; i < sim.lightFlashes.length; i++) {
        const lf = sim.lightFlashes[i];
        if (lf.x < c - 320 || lf.x > c + 320) continue;
        const a = clamp(lf.life / Math.max(0.01, lf.maxLife), 0, 1);
        batch.strokeLine(lf.x - 32, waterTop + 8, lf.x + 32, waterTop + 8, 3.2, 'rgba(255,186,98,1)', a * 0.34);
      }
    }
  }

  private drawTerrain(
    sim: WorldSimulation,
    theme: MapThemeConfig,
    camLeft: number,
    w: number,
    bottomY: number
  ): void {
    const batch = this.batcher;
    const startIdx = clamp(Math.floor(camLeft / TERRAIN_STEP) - 2, 0, sim.terrain.sampleCount - 1);
    const endIdx = clamp(Math.ceil((camLeft + w) / TERRAIN_STEP) + 2, 0, sim.terrain.sampleCount - 1);
    const mudTex = this.textures.getTileTexture('mud');
    if (mudTex) {
      batch.drawTerrainStrip(mudTex, startIdx, endIdx, TERRAIN_STEP, sim.terrain.heights, bottomY, this.textures.getTileWorldSize(), 1, 1, 1, 1);
      const topD = parseColor(theme.terrain.earthDepthStops[0][1]);
      const botD = parseColor(theme.terrain.earthDepthStops[theme.terrain.earthDepthStops.length - 1][1]);
      batch.drawTerrainDepthGradient(startIdx, endIdx, TERRAIN_STEP, sim.terrain.heights, bottomY, topD, botD);
    } else {
      const topF = parseColor(theme.terrain.earthFallbackStops[0][1]);
      const botF = parseColor(theme.terrain.earthFallbackStops[theme.terrain.earthFallbackStops.length - 1][1]);
      batch.drawTerrainDepthGradient(startIdx, endIdx, TERRAIN_STEP, sim.terrain.heights, bottomY, topF, botF);
    }

    // Trench timber bracing posts, duckboards & puddles
    if (sim.settings?.quality !== 'smooth') {
      const postStart = Math.max(0, Math.floor(startIdx / 6) * 6);
      for (let i = postStart; i < endIdx; i += 6) {
        if (sim.terrain.getCoverDepthAtIndex(i) < 18) continue;
        const wx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const slopeAng = clamp(Math.atan(sim.terrain.getSlopeAtIndex(i)), -0.35, 0.35);
        batch.fillRect(wx - 2.2, gy + 2, 4.4, 24, '#31251b');
        batch.fillRect(wx - 1.6, gy + 2, 1.4, 24, '#473728');
        batch.fillRotatedRect(wx, gy + 0.5, 30, 3.6, slopeAng, '#423425');
        batch.fillRotatedRect(wx, gy - 0.5, 28, 1.1, slopeAng, '#564533');
      }

      const puddleStart = Math.max(0, Math.floor(startIdx / 9) * 9);
      const [prr, prg, prb] = theme.terrain.puddleRippleRgb;
      for (let i = puddleStart; i < endIdx; i += 9) {
        if (sim.terrain.getCoverDepthAtIndex(i) < 14) continue;
        const wx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const pw = 16 + (i % 2) * 8;
        batch.fillEllipse(wx, gy + 1.2, pw, 2.1, 0, theme.terrain.puddleFill, 1, 10);
        batch.strokeLine(wx - pw * 0.5, gy + 0.7, wx + pw * 0.4, gy + 0.7, 0.85, theme.terrain.puddleHighlight);
        if (!theme.canal.frozen) {
          const rip = (sim.time * 0.9 + i * 0.29) % 1;
          batch.strokeEllipse(wx + ((i % 5) - 2) * 2.5, gy + 1.1, 2.2 + rip * (pw * 0.58), 0.6 + rip * 1.0, 0.75, `rgba(${prr},${prg},${prb},1)`, 0.22 * (1 - rip), 10);
        }
      }
    }

    // Continuous seamless ribbon crust & rim sheen (shared vertices = ZERO cracks + 3x faster!)
    const halfCrust = theme.precipitation.kind === 'snow' ? 2.9 : 2.1;
    const rimC = parseColor(theme.terrain.rimSheenColor);
    const mudC = parseColor(theme.terrain.mudCrustColor);
    const grassC = parseColor(theme.terrain.baseGrassCrustColor);
    const scorchC = parseColor(theme.terrain.scorchCrustColor);
    const crustCol = (i: number) =>
      sim.terrain.scorch[i] > 0.55
        ? scorchC
        : i * TERRAIN_STEP < 3200
        ? grassC
        : mudC;
    for (let i = startIdx; i < endIdx; i++) {
      const x0 = i * TERRAIN_STEP;
      const y0 = sim.terrain.heights[i];
      const x1 = (i + 1) * TERRAIN_STEP;
      const y1 = sim.terrain.heights[i + 1];
      const c0 = crustCol(i);
      const c1 = crustCol(i + 1);
      batch.fillGradQuad(
        x0, y0 - halfCrust, c0,
        x1, y1 - halfCrust, c1,
        x1, y1 + halfCrust, c1,
        x0, y0 + halfCrust, c0
      );
      batch.fillQuadRGBA(
        x0, y0 - halfCrust - 1.2,
        x1, y1 - halfCrust - 1.2,
        x1, y1 - halfCrust + 0.3,
        x0, y0 - halfCrust + 0.3,
        rimC[0], rimC[1], rimC[2], rimC[3]
      );
    }

    // Grass blades
    const grassStart = Math.max(0, Math.floor(startIdx / 3) * 3);
    for (let i = grassStart; i < endIdx; i += 3) {
      if (sim.terrain.scorch[i] < 0.25 && i * TERRAIN_STEP < 6500) {
        const gx = i * TERRAIN_STEP;
        const gy = sim.terrain.heights[i];
        const lean = ((i % 5) - 2) * 0.9;
        const h1 = 4 + (i % 4) * 1.2;
        batch.strokeLine(gx, gy, gx - 2 + lean, gy - h1, 1.3, theme.terrain.grassBladeColor);
        batch.strokeLine(gx + 2, gy, gx + 3.5 + lean, gy - h1 * 0.85, 1.3, theme.terrain.grassBladeColor);
      }
    }

    // Blood decals
    const [br, bg, bb] = theme.terrain.bloodRgb;
    for (let i = 0; i < sim.terrain.bloodDecals.length; i++) {
      const d = sim.terrain.bloodDecals[i];
      if (!Number.isFinite(d.x) || !Number.isFinite(d.radius) || d.radius <= 0) continue;
      if (d.x < camLeft - 40 || d.x > camLeft + w + 40) continue;
      const gy = sim.terrain.getTerrainY(d.x);
      const slopeAng = Math.atan(sim.terrain.getTerrainSlope(d.x, 8));
      batch.fillEllipseRGBA(d.x, gy + 1, d.radius, 1.9, slopeAng, br / 255, bg / 255, bb / 255, clamp(d.alpha, 0, 0.6), 8);
    }

    // Boot footprints
    if (sim.footprints && sim.footprints.length > 0) {
      const [fpr, fpg, fpb] = theme.terrain.footprintRgb;
      for (let i = 0; i < sim.footprints.length; i++) {
        const fp = sim.footprints[i];
        if (!Number.isFinite(fp.x) || !Number.isFinite(fp.y) || fp.alpha <= 0.01) continue;
        if (fp.x < camLeft - 24 || fp.x > camLeft + w + 24) continue;
        batch.fillEllipseRGBA(fp.x, fp.y + 0.8, 3.4, 1.15, fp.slope || 0, fpr / 255, fpg / 255, fpb / 255, clamp(fp.alpha, 0, 0.55), 6);
      }
    }

    // Raindrop splashes
    if (sim.settings?.quality !== 'smooth' && theme.precipitation.kind === 'rain') {
      const sStart = Math.max(0, Math.floor(startIdx / 14) * 14);
      for (let i = sStart; i < endIdx; i += 14) {
        const phase = (sim.time * 2.4 + i * 0.43) % 1;
        if (phase > 0.26) continue;
        const t = phase / 0.26;
        const gx = i * TERRAIN_STEP + ((i * 19) % 24) - 12;
        const gy = sim.terrain.heights[i];
        const spread = 1.5 + t * 5.2;
        const lift = Math.sin(t * Math.PI) * 4.5;
        batch.strokeLine(gx - spread, gy - lift, gx, gy + 0.5, 0.9, theme.precipitation.splashColor);
        batch.strokeLine(gx, gy + 0.5, gx + spread, gy - lift, 0.9, theme.precipitation.splashColor);
      }
    }
  }

  private drawPlatforms(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    const tileSz = this.textures.getTileWorldSize();
    const timberTex = this.textures.getTileTexture('timber');
    const masonryTex = this.textures.getTileTexture('masonry');
    for (let i = 0; i < sim.terrain.platforms.length; i++) {
      const p = sim.terrain.platforms[i];
      if (p.x2 < minX || p.x1 > maxX) continue;
      const pw = p.x2 - p.x1;
      if (p.kind === 'bridge') {
        batch.fillRect(p.x1, p.y, pw, p.thickness, '#3b2e22');
        if (timberTex) batch.drawTiledRect(timberTex, p.x1, p.y, pw, p.thickness, tileSz, 0.72);
        batch.strokeLine(p.x1, p.y + 0.5, p.x2, p.y + 0.5, 1, 'rgba(205,214,218,0.18)');
        for (let x = p.x1; x <= p.x2; x += 48) {
          batch.strokeLine(x, p.y, x + 24, p.y - 20, 2.4, '#25201b');
          batch.strokeLine(x + 24, p.y - 20, x + 48, p.y, 2.4, '#25201b');
          if (x > p.x1 + 20 && x < p.x2 - 20 && Math.round(x - p.x1) % 96 < 48) {
            batch.fillRect(x - 4, p.y + p.thickness, 8, 52, '#261e17');
          }
        }
      } else {
        batch.fillRect(p.x1, p.y, pw, p.thickness, p.kind === 'bunker_roof' ? '#46423d' : '#4a3b2d');
        const tex = p.kind === 'bunker_roof' ? masonryTex : timberTex;
        if (tex) batch.drawTiledRect(tex, p.x1, p.y, pw, p.thickness, tileSz, 0.55);
        batch.strokeRect(p.x1, p.y, pw, p.thickness, 1, 'rgba(18,15,12,0.65)');
      }
    }
  }

  private drawObstacles(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    const armorTex = this.textures.getTileTexture('armor');
    const tileSz = this.textures.getTileWorldSize();
    for (let i = 0; i < sim.terrain.obstacles.length; i++) {
      const o = sim.terrain.obstacles[i];
      if (o.x < minX - 80 || o.x > maxX + 80) continue;
      if (o.kind === 'sandbag') {
        batch.fillEllipse(o.x, o.y + 1, 24, 4, 0, 'rgba(0,0,0,0.34)', 1, 10);
        for (let row = 0; row < 2; row++) {
          for (let col = -1; col <= 1; col++) {
            batch.fillRect(o.x + col * 12 - 6, o.y - 9 - row * 8, 13, 8, row === 0 ? '#655b47' : '#736853');
            batch.strokeRect(o.x + col * 12 - 6, o.y - 9 - row * 8, 13, 8, 0.8, '#2b261d');
          }
        }
      } else if (o.kind === 'wire') {
        for (let cx = o.x - 18; cx <= o.x + 18; cx += 9) {
          batch.strokeEllipse(cx, o.y - 9, 9, 9, 1.4, '#6a7075', 1, 10);
        }
      } else if (o.kind === 'tank_trap') {
        batch.fillEllipse(o.x, o.y + 1, 20, 3.6, 0, 'rgba(0,0,0,0.32)', 1, 10);
        batch.strokeLine(o.x - 14, o.y, o.x + 14, o.y - 28, 4.4, '#3e4449');
        batch.strokeLine(o.x + 14, o.y, o.x - 14, o.y - 28, 4.4, '#3e4449');
        batch.strokeLine(o.x - 13, o.y - 1, o.x + 13, o.y - 27, 1.1, 'rgba(182,194,202,0.3)');
        batch.fillRect(o.x - 3, o.y - 17, 6, 6, '#202426');
      } else if (o.kind === 'wreck') {
        batch.fillEllipse(o.x, o.y + 2, 54, 6.5, 0, 'rgba(0,0,0,0.44)', 1, 10);
        batch.fillRect(o.x - 48, o.y - 30, 96, 26, '#24211f');
        if (armorTex) batch.drawTiledRect(armorTex, o.x - 48, o.y - 30, 96, 26, tileSz, 0.42);
        batch.fillCircle(o.x - 24, o.y - 6, 10, '#181715', 1, 10);
        batch.fillCircle(o.x + 24, o.y - 6, 10, '#181715', 1, 10);
      } else if (o.kind === 'tree_stump') {
        batch.fillEllipse(o.x, o.y + 1, 13, 3.2, 0, 'rgba(0,0,0,0.32)', 1, 8);
        batch.fillRect(o.x - 6, o.y - 46, 12, 46, '#2a221b');
      }
    }
  }

  private drawTrenchMist(sim: WorldSimulation, camLeft: number, w: number): void {
    const batch = this.batcher;
    const atlas = this.textures.atlasTex;
    const mistUV = this.textures.atlasUVs.get('smoke_light');
    if (atlas && mistUV) {
      for (let x = Math.floor(camLeft / 240) * 240; x < camLeft + w + 240; x += 240) {
        if (sim.terrain.getCoverDepth(x) < 10 && Math.abs(x - MAP_ZONES.canalCenter) > 260) continue;
        const gy = sim.terrain.getTerrainY(x);
        const drift = Math.sin(sim.time * 0.55 + x * 0.01) * 24;
        batch.drawSprite(atlas, mistUV, x + drift - 95, gy - 109, 190, 190, 0.085);
      }
    }
    if (sim.mode === 'campaign') {
      const trenchSpots = [28200, 29060, 30200, 31600, 34320, 36100];
      const glowUV = this.textures.atlasUVs.get('glow_amber');
      for (const tx of trenchSpots) {
        if (tx < camLeft - 180 || tx > camLeft + w + 180) continue;
        const gy = sim.terrain.getTerrainY(tx);
        const barrelX = tx + 24;
        const barrelY = sim.terrain.getTerrainY(barrelX);
        const tarpX = tx - 38;
        batch.strokeLine(tarpX - 24, gy + 2, tarpX - 24, gy - 48, 3.2, '#2d231a');
        batch.strokeLine(tarpX + 26, gy + 2, tarpX + 26, gy - 38, 3.2, '#2d231a');
        batch.fillQuadRGBA(
          tarpX - 30, gy - 50, tarpX + 32, gy - 39, tarpX + 32, gy - 33, tarpX - 30, gy - 44,
          tx > 33500 ? 0.24 : 0.227, tx > 33500 ? 0.2 : 0.258, tx > 33500 ? 0.192 : 0.196, 1
        );
        const flicker = 0.85 + 0.15 * Math.sin(sim.time * 7.5 + tx * 0.01) * Math.cos(sim.time * 13 + tx);
        batch.fillRect(barrelX - 7, barrelY - 18, 14, 18, '#222120');
        batch.strokeRect(barrelX - 7, barrelY - 18, 14, 18, 1, '#403c38');
        batch.fillRect(barrelX - 4, barrelY - 15, 8, 2.5, 'rgba(255,132,46,1)', 0.75 * flicker);
        batch.fillTriRGBA(barrelX - 4, barrelY - 18, barrelX - 1, barrelY - 25 - flicker * 4, barrelX + 3, barrelY - 18, 1, 0.77, 0.34, 0.88 * flicker);
        if (atlas && glowUV) {
          batch.setBlend('additive');
          batch.drawSprite(atlas, glowUV, barrelX - 58, barrelY - 68, 116, 102, 0.34 * flicker);
          batch.setBlend('alpha');
        }
      }
    }
  }

  private drawLandmarks(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    const masonryTex = this.textures.getTileTexture('masonry');
    const tileSz = this.textures.getTileWorldSize();
    if (sim.mode === 'campaign' && minX < 14200 && maxX > 400) {
      const firstPole = Math.max(2, Math.floor(minX / 360));
      const lastPole = Math.min(39, Math.ceil(maxX / 360));
      let prevX: number | null = null;
      let prevY: number | null = null;
      for (let i = firstPole; i <= lastPole; i++) {
        const px = i * 360;
        const py = sim.terrain.getTerrainY(px);
        const topY = py - 96;
        batch.strokeLine(px, py, px, topY, 3, 'rgba(38,34,29,0.65)');
        batch.strokeLine(px - 10, topY + 6, px + 10, topY + 6, 3, 'rgba(38,34,29,0.65)');
        if (prevX !== null && prevY !== null) {
          batch.strokeLine(prevX, prevY + 6, (prevX + px) * 0.5, (prevY + topY) * 0.5 + 14, 0.9, 'rgba(26,26,28,0.45)');
          batch.strokeLine((prevX + px) * 0.5, (prevY + topY) * 0.5 + 14, px, topY + 6, 0.9, 'rgba(26,26,28,0.45)');
        }
        prevX = px;
        prevY = topY;
      }
    }
    for (let i = 0; i < sim.terrain.landmarks.length; i++) {
      const lm = sim.terrain.landmarks[i];
      if (lm.x + lm.width < minX - 120 || lm.x - lm.width > maxX + 120) continue;
      this.drawSingleLandmark(lm, masonryTex, tileSz, sim.time, sim.playerNation);
    }
  }

  private drawSingleLandmark(
    lm: WorldLandmark,
    masonryTex: WebGLTexture | null,
    tileSz: number,
    time: number,
    playerNation: PlayerNation
  ): void {
    const batch = this.batcher;
    const hw = lm.width * 0.5;
    if (lm.kind === 'barracks' || lm.kind === 'cottage' || lm.kind === 'chapel') {
      const bodyH = Math.min(lm.height * 0.72, lm.kind === 'chapel' ? 92 : 56);
      batch.fillEllipse(lm.x, lm.y + 1, hw + 10, 5, 0, 'rgba(0,0,0,0.36)', 1, 10);
      batch.fillRect(lm.x - hw, lm.y - bodyH, lm.width, bodyH, lm.kind === 'barracks' ? '#343630' : '#4a453f');
      if (masonryTex) batch.drawTiledRect(masonryTex, lm.x - hw, lm.y - bodyH, lm.width, bodyH, tileSz, 0.42);
      batch.fillRect(lm.x - hw, lm.y - bodyH, lm.width, 8, 'rgba(10,12,12,0.42)');
      batch.fillTriRGBA(lm.x - hw - 10, lm.y - bodyH + 2, lm.x, lm.y - lm.height, lm.x + hw + 10, lm.y - bodyH + 2, 0.145, 0.153, 0.14, 1);
      if (lm.kind === 'chapel') {
        batch.fillRect(lm.x - 1.6, lm.y - lm.height - 16, 3.2, 16, '#23201d');
        batch.fillRect(lm.x - 5.5, lm.y - lm.height - 11, 11, 2.8, '#23201d');
      }
      if (lm.lit) {
        batch.fillRect(lm.x - hw * 0.42, lm.y - bodyH * 0.58, 12, 14, 'rgba(235,176,84,0.68)');
        batch.fillRect(lm.x + hw * 0.18, lm.y - bodyH * 0.58, 12, 14, 'rgba(235,176,84,0.52)');
      } else {
        batch.fillRect(lm.x - hw * 0.42, lm.y - bodyH * 0.58, 12, 14, 'rgba(22,26,28,0.68)');
      }
      batch.fillRect(lm.x - 8, lm.y - 26, 16, 26, '#221d19');
    } else if (lm.kind === 'pennant') {
      batch.strokeLine(lm.x, lm.y, lm.x, lm.y - lm.height, 2.8, '#2b241d');
      drawWavingFlagGL(batch, resolveVisualFaction('allies', playerNation), lm.x + 1, lm.y - lm.height, 30, 19, time);
    } else if (lm.kind === 'watchtower') {
      batch.strokeLine(lm.x - hw, lm.y, lm.x - hw * 0.55, lm.y - lm.height, 4, '#2f2820');
      batch.strokeLine(lm.x + hw, lm.y, lm.x + hw * 0.55, lm.y - lm.height, 4, '#2f2820');
      batch.strokeLine(lm.x - hw * 0.78, lm.y - lm.height * 0.45, lm.x + hw * 0.78, lm.y - lm.height * 0.45, 2.2, '#2f2820');
      batch.fillRect(lm.x - hw * 0.7, lm.y - lm.height, hw * 1.4, 24, '#36322d');
      batch.fillRect(lm.x - hw * 0.85, lm.y - lm.height - 6, hw * 1.7, 6, '#23201d');
    } else if (lm.kind === 'tree') {
      batch.fillRect(lm.x - 4, lm.y - lm.height * 0.68, 8, lm.height * 0.68, '#2b241d');
      batch.fillCircle(lm.x, lm.y - lm.height * 0.72, hw * 0.8, '#2d352a', 0.88, 10);
      batch.fillCircle(lm.x - hw * 0.35, lm.y - lm.height * 0.65, hw * 0.52, '#242c22', 0.82, 8);
    } else if (lm.kind === 'lamp_post') {
      batch.strokeLine(lm.x, lm.y, lm.x, lm.y - lm.height, 3, '#26292c');
      if (lm.lit) {
        batch.fillCircle(lm.x, lm.y - lm.height, 4, '#ffda88', 0.9, 8);
        const glowUV = this.textures.atlasUVs.get('glow_amber');
        if (this.textures.atlasTex && glowUV) {
          batch.setBlend('additive');
          batch.drawSprite(this.textures.atlasTex, glowUV, lm.x - 38, lm.y - lm.height - 38, 76, 76, 0.25);
          batch.setBlend('alpha');
        }
      }
    } else if (lm.kind === 'fuel_tanks') {
      batch.fillRect(lm.x - hw, lm.y - lm.height * 0.75, lm.width, lm.height * 0.75, '#464a4c');
      batch.fillEllipse(lm.x, lm.y - lm.height * 0.75, hw, 8, 0, '#5a5f62', 1, 10);
    } else if (lm.kind === 'fence') {
      for (let fx = lm.x - hw; fx <= lm.x + hw; fx += 18) {
        batch.strokeLine(fx, lm.y, fx, lm.y - 22, 2.2, '#3d3124');
      }
      batch.strokeLine(lm.x - hw, lm.y - 16, lm.x + hw, lm.y - 16, 1.8, '#4c3e2e');
      batch.strokeLine(lm.x - hw, lm.y - 8, lm.x + hw, lm.y - 8, 1.8, '#4c3e2e');
    } else {
      batch.fillRect(lm.x - hw, lm.y - lm.height * 0.5, lm.width, lm.height * 0.5, '#35322e', 0.82);
    }
  }

  private drawFrontlineNodes(sim: WorldSimulation, minX: number, maxX: number): void {
    for (let i = 0; i < sim.nodes.length; i++) {
      const n = sim.nodes[i];
      if (n.x < minX - 180 || n.x > maxX + 180) continue;
      drawFrontlineNodeGL(this.batcher, this.textures, sim, n);
    }
  }

  private drawCratesMinesPickups(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    for (let i = 0; i < sim.crates.length; i++) {
      const c = sim.crates[i];
      if (c.x < minX || c.x > maxX) continue;
      batch.fillEllipse(c.x, c.y + 1, c.kind === 'shell' ? 17 : 12, 3, 0, 'rgba(0,0,0,0.34)', 1, 8);
      if (c.kind === 'fuel') {
        batch.fillRect(c.x - 7, c.y - 20, 14, 19, '#8d2d24');
      } else if (c.kind === 'shell') {
        batch.fillRect(c.x - 15, c.y - 17, 30, 15, '#485234');
        batch.fillRect(c.x - 10, c.y - 12, 16, 4, '#d9b54e');
      } else {
        batch.fillRect(c.x - 11, c.y - 19, 22, 18, c.kind === 'ammo' ? '#4a5436' : '#d2d4ce');
        batch.fillRect(c.x - (c.kind === 'medical' ? 2 : 6), c.y - (c.kind === 'medical' ? 16 : 12), c.kind === 'medical' ? 4 : 12, c.kind === 'medical' ? 12 : 4, c.kind === 'medical' ? '#b92525' : '#d9b54e');
      }
    }
    for (let i = 0; i < sim.grenades.length; i++) {
      const g = sim.grenades[i];
      if (g.detonated || g.x < minX || g.x > maxX) continue;
      batch.fillCircle(g.x, g.y, 4, g.kind === 'smoke' ? '#92a39e' : '#3a422b', 1, 8);
    }
    for (let i = 0; i < sim.mines.length; i++) {
      const m = sim.mines[i];
      if (!m.armed || m.x < minX - 24 || m.x > maxX + 24) continue;
      if (m.kind === 'at_mine') {
        batch.fillRect(m.x - 9, m.y - 3.5, 18, 4.2, '#464d3b');
        batch.fillRect(m.x - 3.5, m.y - 5.2, 7, 2, m.triggerTimer > 0 ? '#ff6a42' : '#2a2a26');
      } else {
        batch.fillRect(m.x - 10, m.y - 11, 2.6, 11, '#4f3b28');
        batch.fillRect(m.x + 8, m.y - 9, 2.2, 9, '#4f3b28');
        batch.strokeLine(m.x - 7.5, m.y - 8, m.x + 9, m.y - 6.5, 0.9, m.triggerTimer > 0 ? 'rgba(255,110,72,0.9)' : 'rgba(210,212,198,0.52)');
      }
    }
    for (let i = 0; i < sim.pickups.length; i++) {
      const pk = sim.pickups[i];
      if (pk.x < minX - 24 || pk.x > maxX + 24) continue;
      const bob = Math.sin(sim.time * 3.1 + pk.id) * 0.9;
      batch.fillEllipse(pk.x, pk.y + 0.5, 7, 2, 0, 'rgba(14,12,10,0.42)', 1, 8);
      if (pk.kind === 'bandage') {
        batch.fillRect(pk.x - 5.5, pk.y - 7.5 + bob, 11, 7.5, '#e6e2d6');
        batch.fillRect(pk.x - 1.1, pk.y - 6.2 + bob, 2.2, 5, '#b92525');
      } else if (pk.kind === 'ammo_mag') {
        batch.fillRect(pk.x - 4.5, pk.y - 8 + bob, 9, 8, '#485234');
        batch.fillRect(pk.x - 2.6, pk.y - 6.5 + bob, 5.2, 2, '#e2be58');
      } else {
        batch.fillRect(pk.x - 6, pk.y - 7 + bob, 12, 7.5, '#ded1b2');
        batch.fillCircle(pk.x, pk.y - 3.2 + bob, 1.3, '#8b2b27', 1, 6);
      }
    }
    for (let i = 0; i < sim.demolitionCharges.length; i++) {
      const dc = sim.demolitionCharges[i];
      if (dc.x < minX - 24 || dc.x > maxX + 24) continue;
      batch.fillRect(dc.x - 6, dc.y - 9, 12, 8, '#383028');
      batch.fillCircle(dc.x, dc.y - 5, 2.2, Math.sin(sim.time * 16) > 0 ? '#ff583a' : '#ffd26b', 1, 8);
    }
  }

  private drawFlares(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    const atlas = this.textures.atlasTex;
    const glowUV = this.textures.atlasUVs.get('glow_amber');
    for (let i = 0; i < sim.flares.length; i++) {
      const fl = sim.flares[i];
      if (!Number.isFinite(fl.x) || !Number.isFinite(fl.y)) continue;
      if (fl.x < minX - 360 || fl.x > maxX + 360) continue;
      const fade = clamp(fl.life / 2.6, 0, 1);
      const flicker = 0.84 + 0.16 * Math.sin(sim.time * 28 + fl.swayPhase * 3.1) * Math.cos(sim.time * 17);
      const alpha = fade * flicker;
      const red = fl.color === '#ff6454';
      const gy = sim.terrain.getTerrainY(fl.x);
      if (fl.y > gy + 4) continue;
      const beamH = Math.max(24, Math.min(390, gy - fl.y));
      const beamRatio = beamH / 390;
      const halfBot = 10 + 270 * beamRatio;
      const topC: [number, number, number, number] = red ? [1, 0.36, 0.29, 0.32 * alpha] : [1, 0.94, 0.74, 0.26 * alpha];
      const botC: [number, number, number, number] = red ? [0.78, 0.16, 0.12, 0] : [1, 0.77, 0.43, 0];
      batch.fillGradQuad(fl.x - 10, fl.y, topC, fl.x + 10, fl.y, topC, fl.x + halfBot, fl.y + beamH, botC, fl.x - halfBot, fl.y + beamH, botC);
      if (atlas && glowUV) {
        batch.setBlend('additive');
        batch.drawSprite(atlas, glowUV, fl.x - 110, fl.y - 110, 220, 220, 0.48 * alpha, 1, red ? 0.45 : 0.95, red ? 0.38 : 0.8);
        batch.setBlend('alpha');
      }
      // Swaying silk parachute canopy once descending
      if (fl.vy >= 4) {
        const sway = Math.sin(fl.swayPhase) * fl.swayAmp;
        const cosS = Math.cos(sway);
        const sinS = Math.sin(sway);
        const rPt = (lx: number, ly: number): [number, number] => [fl.x + lx * cosS - ly * sinS, fl.y + lx * sinS + ly * cosS];
        const [sx0, sy0] = rPt(0, -4);
        for (const off of [-16, -7, 7, 16]) {
          const [cx, cy] = rPt(off, -28);
          batch.strokeLine(sx0, sy0, cx, cy, 0.85, 'rgba(215,208,192,1)', 0.5 * fade);
        }
        const [domeX, domeY] = rPt(0, -27);
        batch.fillArcSector(domeX, domeY, 16, 12, Math.PI + sway, Math.PI * 2 + sway, red ? '#d69c92' : '#e6d8b4', 0.82 * alpha, 10);
      }
      batch.fillRect(fl.x - 2.5, fl.y - 5, 5, 7, '#2d2b28');
      batch.strokeLine(fl.x - 22 * flicker, fl.y + 2, fl.x + 22 * flicker, fl.y + 2, 1.4, red ? 'rgba(255,128,110,1)' : 'rgba(255,248,212,1)', 0.72 * alpha);
      batch.strokeLine(fl.x, fl.y - 14 * flicker, fl.x, fl.y + 18 * flicker, 1.4, red ? 'rgba(255,128,110,1)' : 'rgba(255,248,212,1)', 0.72 * alpha);
      batch.fillCircle(fl.x, fl.y + 2, 4.4 * flicker, red ? '#ffebe6' : '#fffdf0', 1, 8);
    }
  }

  private drawReconPlane(sim: WorldSimulation, minX: number, maxX: number): void {
    const rp = sim.reconPlane;
    if (!rp || !Number.isFinite(rp.x) || rp.x < minX - 180 || rp.x > maxX + 180) return;
    const batch = this.batcher;
    const dir = rp.vx >= 0 ? 1 : -1;
    const py = rp.y + Math.sin(sim.time * 1.4 + rp.seed) * 4;
    batch.strokeLine(rp.x - dir * 26, py, rp.x - dir * 96, py + 2, 3, 'rgba(205,212,218,0.16)');
    batch.fillRect(rp.x - 24, py - 3, 48, 6, 'rgba(30,34,38,0.72)');
    batch.fillRect(rp.x - 6, py - 9, 14, 3, 'rgba(30,34,38,0.72)');
  }

  private drawDrones(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    for (let i = 0; i < sim.drones.length; i++) {
      const d = sim.drones[i];
      if (!d.alive || d.x < minX || d.x > maxX) continue;
      batch.fillRect(d.x - 7, d.y - 3, 14, 5, '#272a2d');
      const spin = 6 + Math.abs(Math.sin(sim.time * 38)) * 5;
      batch.strokeLine(d.x - 10 - spin * 0.5, d.y - 6, d.x - 10 + spin * 0.5, d.y - 6, 1.5, '#cbd4dc', 0.7);
      batch.strokeLine(d.x + 10 - spin * 0.5, d.y - 6, d.x + 10 + spin * 0.5, d.y - 6, 1.5, '#cbd4dc', 0.7);
      batch.fillCircle(d.x, d.y + 1, 1.8, d.faction === 'allies' ? '#7ce8a0' : '#ff6454', 1, 6);
    }
  }

  private drawArtillery(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    for (let i = 0; i < sim.artilleryStrikes.length; i++) {
      const st = sim.artilleryStrikes[i];
      if (st.x < minX || st.x > maxX) continue;
      const gy = sim.terrain.getTerrainY(st.x);
      const t = 1 - clamp(st.warningTimer / Math.max(0.01, st.totalWarning), 0, 1);
      if (t > 0.22) {
        const sy = gy - (1 - t) * 480;
        batch.strokeLine(st.x - 10, sy - 56, st.x - 1, sy - 8, 2.6, 'rgba(220,222,216,0.34)');
        batch.strokeLine(st.x - 2, sy - 12, st.x, sy, 3.2, '#1b1d1e');
        batch.fillCircle(st.x, sy, 1.8, 'rgba(255,220,148,0.85)', 1, 6);
      }
      batch.fillEllipse(st.x, gy - 1, Math.max(1, 14 + t * 14), 2.8, 0, 'rgba(38,28,22,1)', 0.18 + t * 0.28, 10);
    }
  }

  private drawProjectiles(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    for (let i = 0; i < sim.projectiles.length; i++) {
      const p = sim.projectiles[i];
      if (p.x < minX || p.x > maxX) continue;
      if (p.isTankShell) {
        batch.strokeLine(p.prevX, p.prevY, p.x, p.y, 4.6, '#ffdf85');
      } else if (p.weaponId === 'at_launcher') {
        batch.strokeLine(p.prevX, p.prevY, p.x, p.y, 4, '#ffbf5e');
      } else if (p.isShrapnel) {
        batch.strokeLine(p.x - (p.x - p.prevX) * 1.9, p.y - (p.y - p.prevY) * 1.9, p.x, p.y, 2.0, 'rgba(255,162,62,0.72)');
        batch.strokeLine(p.prevX, p.prevY, p.x, p.y, 1.0, '#fff0b8');
      } else if (p.isTracer) {
        batch.strokeLine(p.x - (p.x - p.prevX) * 2.6, p.y - (p.y - p.prevY) * 2.6, p.x, p.y, 3.8, 'rgba(255,168,68,0.45)');
        batch.strokeLine(p.prevX, p.prevY, p.x, p.y, 1.8, '#fff3b0');
      } else {
        batch.strokeLine(p.prevX, p.prevY, p.x, p.y, p.isAutocannon ? 3.2 : 1.7, p.isAutocannon ? '#ff9d3b' : '#ffe89c');
      }
    }
  }

  private drawParticles(sim: WorldSimulation, minX: number, maxX: number): void {
    const batch = this.batcher;
    const atlas = this.textures.atlasTex;
    const smkDark = this.textures.atlasUVs.get('smoke_dark');
    const smkLight = this.textures.atlasUVs.get('smoke_light');
    const blastSmk = this.textures.atlasUVs.get('blast_smoke');
    const blastDust = this.textures.atlasUVs.get('blast_dust');

    for (let i = 0; i < sim.particles.length; i++) {
      const pt = sim.particles[i];
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || pt.size <= 0 || pt.maxLife <= 0) continue;
      if (pt.x < minX || pt.x > maxX) continue;
      const ratio = clamp(pt.life / pt.maxLife, 0, 1);
      const a = clamp(pt.alpha * ratio, 0, 1);
      if (pt.kind === 'fire') {
        batch.fillCircle(pt.x, pt.y, pt.size * 1.12, pt.color, a * 0.45, 8);
        batch.fillCircle(pt.x, pt.y, pt.size * 0.42, '#fff3c4', a * 0.68, 6);
      } else if ((pt.kind === 'smoke' || pt.kind === 'smoke_screen') && atlas) {
        const uv =
          (pt.color === '#221f1d' || pt.color === '#2e2a27') && blastSmk
            ? blastSmk
            : pt.color === '#6b5c4b' && blastDust
            ? blastDust
            : pt.kind === 'smoke_screen' || pt.color === '#d8ddd8'
            ? smkLight
            : smkDark;
        if (uv) {
          batch.drawSprite(
            atlas,
            uv,
            pt.x - pt.size,
            pt.y - pt.size,
            pt.size * 2,
            pt.size * 2,
            a * (pt.kind === 'smoke_screen' ? 0.42 : pt.color === '#221f1d' ? 0.78 : 0.54)
          );
        }
      } else if (pt.kind === 'shrapnel') {
        const ang = Math.atan2(pt.vy, pt.vx);
        const len = 6 + Math.min(18, Math.hypot(pt.vx, pt.vy) * 0.022);
        batch.strokeLine(pt.x - Math.cos(ang) * len, pt.y - Math.sin(ang) * len, pt.x, pt.y, Math.max(0.6, pt.size * 0.65), pt.color, a);
        batch.fillCircle(pt.x, pt.y, 1.3, '#fff3c4', a, 6);
      } else if (pt.kind === 'debris' || pt.kind === 'casing') {
        batch.fillRotatedRect(pt.x, pt.y, pt.kind === 'casing' ? 4 : pt.size * 1.6, pt.kind === 'casing' ? 2 : pt.size * 1.1, pt.rot, pt.color, a);
      } else {
        batch.fillCircle(pt.x, pt.y, pt.size, pt.color, a, 6);
      }
    }
  }

  private drawBlastEffects(sim: WorldSimulation, minX: number, maxX: number): void {
    if (sim.blastEffects.length === 0) return;
    const batch = this.batcher;
    const atlas = this.textures.atlasTex;
    const blastSmk = this.textures.atlasUVs.get('blast_smoke');
    const smkDark = this.textures.atlasUVs.get('smoke_dark');
    const dustUV = this.textures.atlasUVs.get('blast_dust');
    const amberUV = this.textures.atlasUVs.get('glow_amber');
    const isSmooth = sim.settings?.quality === 'smooth';

    for (let b = 0; b < sim.blastEffects.length; b++) {
      const be = sim.blastEffects[b];
      if (!Number.isFinite(be.x) || !Number.isFinite(be.y) || be.radius <= 0) continue;
      if (be.x < minX - be.radius * 3 || be.x > maxX + be.radius * 3) continue;
      const p = clamp(be.age / Math.max(0.1, be.duration), 0, 1);
      const scale = clamp(be.radius / 100, 0.42, 2.2);

      // Layer 1: jagged flash
      if (be.age < 0.14) {
        const fa = 1 - be.age / 0.14;
        const spikes = isSmooth ? 7 : 11;
        for (let i = 0; i < spikes; i++) {
          const ang = be.airburst
            ? (i / spikes) * Math.PI * 2 + detRand(be.seed, i) * 0.4
            : -Math.PI * (0.04 + (i / Math.max(1, spikes - 1)) * 0.92);
          const len = be.radius * (0.55 + detRand(be.seed, i + 20) * 0.5) * (0.65 + fa * 0.35);
          const px = Math.cos(ang);
          const py = Math.sin(ang);
          const nx = -py * 8 * scale;
          const ny = px * 8 * scale;
          batch.fillTriRGBA(be.x + nx, be.y + ny, be.x + px * len, be.y + py * len, be.x - nx, be.y - ny, 1, 0.68, 0.23, fa * 0.9);
          batch.fillTriRGBA(be.x + nx * 0.5, be.y + ny * 0.5, be.x + px * len * 0.58, be.y + py * len * 0.58, be.x - nx * 0.5, be.y - ny * 0.5, 1, 0.99, 0.9, fa * 0.96);
        }
      }

      // Layer 2: dark earth / shrapnel jets
      const jetMaxAge = be.airburst ? 0.46 : 0.58;
      if (be.age < jetMaxAge) {
        const jt = be.age / jetMaxAge;
        const curve = be.airburst
          ? Math.pow(jt, 0.46)
          : jt < 0.32 ? Math.pow(jt / 0.32, 0.52) : Math.max(0.15, 1 - Math.pow((jt - 0.32) / 0.68, 1.35) * 0.62);
        const ja = clamp((1 - Math.pow(jt, 1.4)) * 0.86, 0, 0.86);
        const cnt = isSmooth ? 5 : 9;
        for (let j = 0; j < cnt; j++) {
          const ang = be.airburst
            ? (j / cnt) * Math.PI * 2 + (detRand(be.seed, 40 + j) - 0.5) * 0.38
            : -Math.PI * 0.5 + ((j / Math.max(1, cnt - 1)) - 0.5) * 0.95;
          const len = be.radius * (0.85 + detRand(be.seed, 60 + j) * 0.55) * curve;
          const w = Math.max(3, 8 * scale * (1 - jt * 0.35));
          const nx = -Math.sin(ang) * w * 0.5;
          const ny = Math.cos(ang) * w * 0.5;
          batch.fillTriRGBA(be.x + nx, be.y + ny, be.x + Math.cos(ang) * len, be.y + Math.sin(ang) * len + jt * jt * 26 * scale, be.x - nx, be.y - ny, 0.14, 0.11, 0.08, ja);
        }
      }

      // Layer 3 & 4: dust wave + billowing Defilade soot smoke + ember core
      if (atlas && dustUV && !be.airburst && p < 0.78) {
        const dt = p / 0.78;
        const easeOut = 1 - Math.pow(1 - dt, 2.4);
        const lat = be.radius * (0.28 + easeOut * 1.45);
        const pw = be.radius * (0.72 + easeOut * 0.92);
        const ph = Math.max(18, be.radius * (0.28 + easeOut * 0.22));
        const da = clamp((1 - Math.pow(dt, 1.5)) * 0.68, 0, 0.68);
        batch.drawSprite(atlas, dustUV, be.x - lat * 0.85 - pw * 0.55, be.y - ph * 0.88, pw, ph, da);
        batch.drawSprite(atlas, dustUV, be.x + lat * 0.85 - pw * 0.45, be.y - ph * 0.88, pw, ph, da);
      }
      if (atlas && (blastSmk || smkDark)) {
        const uv = blastSmk ?? smkDark!;
        const lobes = isSmooth ? 4 : 7;
        const fade = 1 - Math.pow(p, 1.9);
        for (let l = 0; l < lobes; l++) {
          const delay = be.airburst ? 0 : l * 0.035;
          const lt = clamp((p - delay) / Math.max(0.15, 1 - delay), 0, 1);
          const lx = be.airburst
            ? be.x + Math.cos((l / lobes) * Math.PI * 2 + detRand(be.seed, 110 + l) * 0.45) * be.radius * (0.14 + Math.pow(p, 0.62) * 0.52)
            : be.x + (detRand(be.seed, 120 + l) - 0.5) * be.radius * (0.42 + lt * 0.58) + p * 28 * scale;
          const ly = be.airburst
            ? be.y + Math.sin((l / lobes) * Math.PI * 2 + detRand(be.seed, 110 + l) * 0.45) * be.radius * (0.14 + Math.pow(p, 0.62) * 0.48) - p * 24 * scale
            : be.y - Math.pow(lt, 0.66) * clamp(be.radius * 1.38, 66, 175) * (0.28 + (l / Math.max(1, lobes - 1)) * 0.82);
          const lobeR = Math.max(14, be.radius * (0.28 + detRand(be.seed, 150 + l) * 0.16 + Math.pow(lt, 0.65) * 0.34));
          batch.drawSprite(atlas, l % 3 === 2 && smkDark ? smkDark : uv, lx - lobeR, ly - lobeR * 0.88, lobeR * 2, lobeR * 1.8, clamp(fade * 0.78, 0, 0.84));
        }
        if (amberUV && be.age < 0.38) {
          const gt = be.age / 0.38;
          const gR = Math.max(18, be.radius * (0.68 + gt * 0.28));
          batch.setBlend('additive');
          batch.drawSprite(atlas, amberUV, be.x - gR, be.y - gR * 0.95 - gt * 22 * scale, gR * 2, gR * 1.55, clamp((1 - Math.pow(gt, 1.3)) * 0.62, 0, 0.62));
          batch.setBlend('alpha');
        }
      }
    }
  }

  private drawLightFlashes(sim: WorldSimulation, minX: number, maxX: number): void {
    const atlas = this.textures.atlasTex;
    const amberUV = this.textures.atlasUVs.get('glow_amber');
    const warmUV = this.textures.atlasUVs.get('glow_warm');
    if (!atlas || !amberUV || !warmUV) return;
    if (sim.lightFlashes.length === 0 && sim.flares.length === 0) return;
    const batch = this.batcher;
    batch.setBlend('additive');
    for (let i = 0; i < sim.lightFlashes.length; i++) {
      const lf = sim.lightFlashes[i];
      if (!Number.isFinite(lf.x) || lf.r <= 0 || lf.maxLife <= 0) continue;
      if (lf.x < minX - lf.r || lf.x > maxX + lf.r) continue;
      const a = clamp(lf.life / lf.maxLife, 0, 1);
      batch.drawSprite(atlas, amberUV, lf.x - lf.r, lf.y - lf.r, lf.r * 2, lf.r * 2, a * a * 0.65);
    }
    for (let i = 0; i < sim.flares.length; i++) {
      const fl = sim.flares[i];
      if (fl.x < minX - 280 || fl.x > maxX + 280) continue;
      const gy = sim.terrain.getTerrainY(fl.x);
      const distY = gy - fl.y;
      if (distY > 0 && distY < 460) {
        const fade = clamp(fl.life / 2.6, 0, 1) * (1 - distY / 460);
        const poolR = 140 + distY * 0.35;
        batch.drawSprite(atlas, warmUV, fl.x - poolR, gy - 44, poolR * 2, 76, clamp(fade * 0.42, 0, 0.35));
      }
    }
    batch.setBlend('alpha');
  }

  private drawForegroundParallax(
    sim: WorldSimulation,
    theme: MapThemeConfig,
    camLeft: number,
    w: number,
    h: number
  ): void {
    if (sim.settings?.quality === 'smooth') return;
    const batch = this.batcher;
    const [fr, fg, fb] = theme.postFx.foregroundShadeRgb;
    const topC: [number, number, number, number] = [fr / 255, fg / 255, fb / 255, 0];
    const botC: [number, number, number, number] = [fr / 255, fg / 255, fb / 255, 0.42];
    batch.fillGradQuad(0, h - 78, topC, w, h - 78, topC, w, h, botC, 0, h, botC);

    const factor = 1.28;
    const spacing = 260;
    const first = Math.floor((camLeft * factor) / spacing) - 1;
    const last = Math.ceil((camLeft * factor + w) / spacing) + 1;
    for (let i = first; i <= last; i++) {
      const seed = Math.abs(Math.sin(i * 73.13 + 4.9) * 43758.5453) % 1;
      const sx = i * spacing - camLeft * factor + (seed - 0.5) * 52;
      const baseY = h + 6;
      if (seed < 0.32) {
        batch.strokeLine(sx, baseY, sx + (seed - 0.16) * 26, baseY - 56 - seed * 26, 3.6, 'rgba(10,10,12,0.56)');
        for (let a = 0; a < 3; a++) {
          batch.strokeEllipse(sx + 16 + a * 14, baseY - 18 - a * 3, 12, 12, 1.3, 'rgba(12,12,14,0.52)', 1, 10);
        }
      } else if (seed < 0.78) {
        const sway = Math.sin(sim.time * 1.45 + i * 1.7) * 5;
        for (let b = -3; b <= 3; b++) {
          const bh = 22 + Math.abs(Math.sin(i + b * 2.1)) * 28;
          batch.strokeLine(sx + b * 7, baseY, sx + b * 12 + sway, baseY - bh, 2.0, 'rgba(10,10,12,0.52)');
        }
      }
    }
  }

  public dispose(): void {
    this.textOverlay.dispose();
    this.textures.dispose(this.gl);
    this.batcher.dispose();
  }
}

export function getFactionColor(f: Faction, playerNation: PlayerNation): string {
  return resolveVisualFaction(f, playerNation) === 'allies' ? '#586947' : '#6c413d';
}
