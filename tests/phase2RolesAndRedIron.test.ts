import { afterEach, describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import { loadCampaignProgress, markCampaignCleared } from '../src/core/campaignProgress';
import { MAP_ZONES } from '../src/core/constants';
import { QINGYUAN_SQUAD_NAMES, RED_IRON_SOLDIER_NAMES } from '../src/core/memorialWall';
import type { PlayerInputState } from '../src/core/types';
import { createTank } from '../src/entities/vehicles';
import { getRecoilMultiplier } from '../src/entities/weapons';
import { getNationMeta, resolveVisualFaction } from '../src/render/flags';
import { BattlefieldRenderer } from '../src/render/renderer';
import { WorldSimulation } from '../src/simulation/worldSim';

function createStrictMockCtx(errors: string[], state: { depth: number; ops: number }) {
  const checkNum = (name: string, v: unknown, nonNeg = false) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`${name}: non-finite (${String(v)})`);
    else if (nonNeg && v < 0) errors.push(`${name}: negative (${v})`);
  };
  const gradStub = {
    addColorStop: (off: number, col: string) => {
      checkNum('grad.addColorStop.off', off, true);
      if (off > 1) errors.push(`grad.addColorStop.off > 1 (${off})`);
      if (typeof col !== 'string' || col.includes('NaN')) errors.push(`grad.addColorStop.col bad (${col})`);
    },
  };
  const noopMethods = new Set([
    'beginPath', 'closePath', 'stroke', 'clip', 'clearRect', 'setTransform',
    'resetTransform', 'setLineDash', 'fillText', 'strokeText', 'rect', 'moveTo', 'lineTo',
    'quadraticCurveTo', 'bezierCurveTo', 'translate', 'rotate', 'scale', 'transform', 'fillRect', 'strokeRect',
  ]);
  const raw: Record<string, unknown> = {
    globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000', strokeStyle: '#000',
    lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', font: '12px sans-serif',
    textAlign: 'left', textBaseline: 'alphabetic', shadowColor: 'transparent',
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    save: () => { state.depth++; },
    restore: () => { state.depth--; if (state.depth < 0) errors.push(`restore underflow depth=${state.depth}`); },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    fill: () => { state.ops++; },
    arc: (x: number, y: number, r: number, a0: number, a1: number) => {
      state.ops++; checkNum('arc.x', x); checkNum('arc.y', y); checkNum('arc.r', r, true); checkNum('arc.a0', a0); checkNum('arc.a1', a1);
    },
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number, a0: number, a1: number) => {
      state.ops++; checkNum('ellipse.x', x); checkNum('ellipse.y', y); checkNum('ellipse.rx', rx, true); checkNum('ellipse.ry', ry, true);
      checkNum('ellipse.rot', rot); checkNum('ellipse.a0', a0); checkNum('ellipse.a1', a1);
    },
    roundRect: (x: number, y: number, w: number, h: number, r: number) => {
      state.ops++; checkNum('roundRect.x', x); checkNum('roundRect.y', y); checkNum('roundRect.w', w); checkNum('roundRect.h', h); checkNum('roundRect.r', r, true);
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      state.ops++; checkNum('rgrad.x0', x0); checkNum('rgrad.y0', y0); checkNum('rgrad.r0', r0, true);
      checkNum('rgrad.x1', x1); checkNum('rgrad.y1', y1); checkNum('rgrad.r1', r1, true); return gradStub;
    },
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      state.ops++; checkNum('lgrad.x0', x0); checkNum('lgrad.y0', y0); checkNum('lgrad.x1', x1); checkNum('lgrad.y1', y1); return gradStub;
    },
    drawImage: (...args: unknown[]) => {
      state.ops++;
      if (!args[0]) errors.push('drawImage null');
      for (let i = 1; i < args.length; i++) checkNum(`drawImage[${i}]`, args[i]);
    },
    createPattern: () => ({}),
    measureText: (t: string) => ({ width: t.length * 7 }),
  };
  return new Proxy(raw, {
    set(target, prop, value) {
      if (prop === 'globalAlpha') checkNum('globalAlpha', value, true);
      if ((prop === 'fillStyle' || prop === 'strokeStyle') && typeof value === 'string' && value.includes('NaN')) {
        errors.push(`${String(prop)} has NaN: ${value}`);
      }
      if (prop === 'lineWidth' && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
        errors.push(`lineWidth bad: ${String(value)}`);
      }
      target[String(prop)] = value;
      return true;
    },
    get(target, prop) {
      if (prop in target) return target[String(prop)];
      if (typeof prop === 'string' && noopMethods.has(prop)) {
        return (...args: unknown[]) => {
          state.ops++;
          for (let i = 0; i < args.length; i++) {
            if (typeof args[i] === 'number' && !Number.isFinite(args[i])) errors.push(`${prop}[${i}] non-finite: ${String(args[i])}`);
          }
        };
      }
      return undefined;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function makeInput(mouseWorldX: number, mouseWorldY: number, over: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    left: false, right: false, up: false, down: false, sprint: false,
    jumpPressed: false, crouchToggle: false, proneToggle: false,
    fireHeld: false, firePressed: false, altFireHeld: false,
    reloadPressed: false, interactPressed: false, bandagePressed: false,
    fragPressed: false, smokePressed: false, fragCharging: false, smokeCharging: false,
    grenadeChargePower: 0, fragReleasePower: null, smokeReleasePower: null,
    meleePressed: false, callHelpPressed: false, slotPressed: null,
    mouseWorldX, mouseWorldY, mouseScreenX: 640, mouseScreenY: 360,
    ...over,
  };
}

const origLocalStorage = (globalThis as Record<string, unknown>).localStorage;

function installMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
}

afterEach(() => {
  (globalThis as Record<string, unknown>).localStorage = origLocalStorage;
});

describe('Phase 2: Armory roles and Red-Iron Federation mirror campaign', () => {
  it('equips all selectable armory roles with authentic kits and triggers roleMenuRequest at gear_rack', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const player = sim.getPlayer()!;
    player.alive = true;
    player.x = MAP_ZONES.gearRackX;
    player.y = sim.terrain.getTerrainY(player.x);
    player.gearChecked = false;
    sim.roleMenuRequest = false;

    // Pressing [E] at gear rack equips default role immediately AND requests the role picker modal
    sim.step(makeInput(player.x, player.y, { interactPressed: true }), 1 / 60, 1280, 720);
    expect(player.gearChecked).toBe(true);
    expect(sim.roleMenuRequest).toBe(true);

    sim.applyPlayerRoleLoadout('mg_gunner', false);
    expect(player.role).toBe('mg_gunner');
    expect(player.slots[0].weaponId).toBe('lmg');

    sim.applyPlayerRoleLoadout('medic', false);
    expect(player.role).toBe('medic');
    expect(player.slots[0].weaponId).toBe('smg');
    expect(player.bandages).toBe(6);
    expect(player.smokeGrenades).toBe(3);

    sim.applyPlayerRoleLoadout('at_specialist', false);
    expect(player.role).toBe('at_specialist');
    expect(player.slots.some((s) => s.weaponId === 'at_launcher')).toBe(true);
    expect(player.fragGrenades).toBe(3);

    sim.applyPlayerRoleLoadout('sapper', false);
    expect(player.role).toBe('sapper');
    expect(player.slots[0].weaponId).toBe('rifle');
    expect(player.slots.some((s) => s.weaponId === 'shovel')).toBe(true);
    expect(player.fragGrenades).toBe(3);
  });

  it('applies real gameplay perks for mg_gunner, medic, and sapper roles', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const player = sim.getPlayer()!;
    player.alive = true;

    // 1. MG gunner crouch/prone recoil advantage
    player.stance = 'crouch';
    player.role = 'assault';
    const baseRecoil = getRecoilMultiplier(player, sim.terrain);
    player.role = 'mg_gunner';
    const mgRecoil = getRecoilMultiplier(player, sim.terrain);
    expect(mgRecoil).toBeLessThan(baseRecoil);

    // 2. Medic faster self-bandaging
    player.hp = 60;
    player.bleedRate = 2;
    player.bandages = 4;
    player.healMode = 'none';
    player.role = 'medic';
    sim.step(makeInput(player.x, player.y, { bandagePressed: true }), 1 / 60, 1280, 720);
    expect(player.healDuration).toBeCloseTo(1.45, 2);

    // 3. Sapper 2-step tank wrench repair & 2.2s demolition charge fuse
    const tx = 28900;
    const tank = createTank('allies', tx, sim.terrain, 'SAPPER-T', tx + 400);
    tank.immobilized = true;
    tank.hp = tank.maxHp * 0.3;
    tank.repairProgress = 0;
    player.role = 'sapper';
    expect(sim.repairVehicleStep(tank, player)).toBe(false);
    expect(tank.repairProgress).toBeCloseTo(0.55, 2);
    expect(sim.repairVehicleStep(tank, player)).toBe(true);
    expect(tank.immobilized).toBe(false);

    const dc = sim.plantDemolitionCharge(777, tx, sim.terrain.getTerrainY(tx), 'sapper');
    expect(dc.timer).toBeCloseTo(2.2, 2);
  });

  it('persists campaign unlock progress and flips flags, names, and HQ victory text for Red-Iron mirror campaign', () => {
    installMockLocalStorage();
    expect(loadCampaignProgress().qingyuanCleared).toBe(false);

    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign', 'qingyuan');
    expect(resolveVisualFaction('allies', sim.playerNation)).toBe('allies');
    expect(getNationMeta('allies', sim.playerNation).shortName).toBe('青原');

    // Clearing Qingyuan unlocks Red-Iron campaign & sets justUnlockedRedIron flag
    const hq = sim.getEnemyHq()!;
    sim.damageEnemyHq(hq.hp + 100, hq.x);
    expect(sim.victory).toBe(true);
    expect(sim.justUnlockedRedIron).toBe(true);
    expect(loadCampaignProgress().qingyuanCleared).toBe(true);

    // Clearing again should NOT re-fire justUnlockedRedIron
    sim.startMode('campaign', 'rediron');
    expect(sim.playerNation).toBe('rediron');
    expect(resolveVisualFaction('allies', sim.playerNation)).toBe('enemies');
    expect(resolveVisualFaction('enemies', sim.playerNation)).toBe('allies');
    expect(getNationMeta('allies', sim.playerNation).shortName).toBe('赤铁');
    expect(getNationMeta('enemies', sim.playerNation).shortName).toBe('青原');

    // Name pools are swapped cleanly for Red-Iron perspective
    const comrades = sim.soldiers.filter((s) => s.faction === 'allies' && !s.isPlayer);
    const defenders = sim.soldiers.filter((s) => s.faction === 'enemies');
    expect(comrades.every((s) => RED_IRON_SOLDIER_NAMES.includes(s.name))).toBe(true);
    expect(defenders.every((s) => QINGYUAN_SQUAD_NAMES.includes(s.name))).toBe(true);

    // Completing Red-Iron records redironCleared & emits Qingyuan HQ fallen banner
    const qh = sim.getEnemyHq()!;
    sim.events = [];
    sim.damageEnemyHq(qh.hp + 100, qh.x);
    expect(loadCampaignProgress().redironCleared).toBe(true);
    expect(sim.events.some((e) => e.title.includes('青原河谷指挥部已陷落'))).toBe(true);
    expect(sim.justUnlockedRedIron).toBe(false);

    // Helper sanity
    markCampaignCleared('qingyuan');
    expect(loadCampaignProgress().qingyuanCleared).toBe(true);
  });

  it('renders Red-Iron mirror campaign (sapper soldier, armor, flags, HQ, ragdolls) cleanly with zero errors', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => createStrictMockCtx(errors, state) }),
    };

    try {
      const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
      sim.startMode('campaign', 'rediron');
      const player = sim.getPlayer()!;
      player.alive = true;
      sim.applyPlayerRoleLoadout('sapper', false);
      const renderer = new BattlefieldRenderer();
      const ctx = createStrictMockCtx(errors, state);

      // Render both frontline battle zone & defending HQ zone under Red-Iron mirror visuals
      for (const camX of [29060, MAP_ZONES.enemyHqX - 120]) {
        const gy = sim.terrain.getTerrainY(camX);
        sim.cameraX = camX;
        sim.cameraY = gy - 90;
        player.x = camX - 40;
        player.y = gy;
        renderer.render(ctx, sim, makeInput(camX, gy - 20), 1280, 720, false);
        expect(state.depth).toBe(0);
      }
      expect(state.ops).toBeGreaterThan(200);
      expect(errors).toEqual([]);
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
    }
  });
});
