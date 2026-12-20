import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import type { PlayerInputState } from '../src/core/types';
import { startBoardingVehicle, startExitingVehicle } from '../src/entities/boarding';
import { createDrone } from '../src/entities/drones';
import { createSeveredLimbRagdoll } from '../src/entities/ragdoll';
import { BattlefieldRenderer } from '../src/render/renderer';
import { WorldSimulation } from '../src/simulation/worldSim';

function createStrictMockCtx(errors: string[], state: { depth: number; ops: number; drawImages: number; polygons: number }) {
  const checkNum = (name: string, v: unknown, nonNeg = false) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      errors.push(`${name}: non-finite (${String(v)})`);
    } else if (nonNeg && v < 0) {
      errors.push(`${name}: negative (${v})`);
    }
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
    fill: () => { state.ops++; state.polygons++; },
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
      state.ops++; state.drawImages++;
      if (!args[0]) errors.push('drawImage null');
      for (let i = 1; i < args.length; i++) checkNum(`drawImage[${i}]`, args[i]);
      if (args.length === 5 && ((args[3] as number) <= 0 || (args[4] as number) <= 0)) {
        errors.push(`drawImage bad size: ${args[3]}x${args[4]}`);
      }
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
    left: false, right: true, up: false, down: false, sprint: false,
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

describe('Render safety around 1597m/1654m and Defilade-style explosions', () => {
  it('renders cleanly across 28746px (1597m), 29772px (1654m), MG nests, counterattack, boarding, zoom, and blasts', () => {
    const errors: string[] = [];
    const mainState = { depth: 0, ops: 0, drawImages: 0, polygons: 0 };
    const offState = { depth: 0, ops: 0, drawImages: 0, polygons: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => createStrictMockCtx(errors, offState) }),
    };
    const origErr = console.error;
    const errSpy: unknown[] = [];
    console.error = (...a: unknown[]) => errSpy.push(a);

    try {
      const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
      sim.startMode('campaign');
      const renderer = new BattlefieldRenderer();
      const ctx = createStrictMockCtx(errors, mainState);
      const p = sim.getPlayer()!;
      p.gearChecked = true;
      sim.convoyDeparted = true;

      const ifv = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'ifv')!;
      const tank = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'tank')!;
      ifv.x = 28820; ifv.y = sim.terrain.getTerrainY(ifv.x) - 14; ifv.targetX = 31500;
      tank.x = 29480; tank.y = sim.terrain.getTerrainY(tank.x) - 16; tank.targetX = 32000;

      sim.drones.push(createDrone('enemies', 'fpv', 29100, sim.terrain, 28900));
      sim.reconPlane = { x: 28800, y: 150, vx: 120, dropDone: false, seed: 1.2 };
      sim.flares.push({ x: 29000, y: 180, vx: 4, vy: 10, life: 12, maxLife: 12, color: '#ffe8a8', swayPhase: 0.4, swayAmp: 0.2, smokeTimer: 0 });
      sim.ragdolls.push(createSeveredLimbRagdoll('enemies', { x: 28900, y: 500 }, { x: 28910, y: 500 }, 20, -40, 'head', true));
      const mg = sim.nodes.find((n) => n.kind === 'mg_nest' && n.faction === 'allies')!;
      sim.mgHeat.set(mg.id, 0.92);
      const allyBoard = sim.spawnSoldier('allies', 'rifleman', ifv.x - 160, undefined, false, 2);
      startBoardingVehicle(allyBoard, ifv);

      for (const camX of [28746, 29060, 29250, 29650, 29772, 30150, 41100]) {
        p.x = camX;
        p.y = sim.terrain.getTerrainY(camX);
        p.visualY = p.y;
        sim.cameraX = camX;
        sim.cameraY = p.y - 100;
        sim.triggerExplosion(camX + 90, sim.terrain.getTerrainY(camX + 90), 135, 140, 0.9, true, 'enemies');
        expect(sim.shockwaves.length).toBe(0);
        expect(sim.blastEffects.length).toBeGreaterThan(0);
        if (camX === 29772) startBoardingVehicle(p, tank);
        for (let f = 0; f < 30; f++) {
          const inp = makeInput(camX + 220, p.y - 30, { fireHeld: f % 6 === 0, fragCharging: f === 8 });
          sim.step(inp, 1 / 60, 1440, 820);
          sim.cameraZoom = f % 3 === 0 ? 0.72 : f % 3 === 1 ? 1.0 : 2.1;
          renderer.render(ctx, sim, inp, 1440, 820, false);
          expect(mainState.depth).toBe(0);
        }
        if (p.inVehicleId !== null) startExitingVehicle(p, tank);
      }

      mg.hp = 0;
      sim.getEnemyHq()!.hp = 0;
      for (const camX of [29250, 41100]) {
        sim.cameraX = camX;
        renderer.render(ctx, sim, makeInput(camX, 500), 1440, 820, false);
      }
      expect(mainState.drawImages).toBeGreaterThan(0);
      expect(mainState.polygons).toBeGreaterThan(0);
    } finally {
      console.error = origErr;
      (globalThis as Record<string, unknown>).document = origDoc;
    }

    expect(errors).toEqual([]);
    expect(errSpy).toEqual([]);
  });

  it('spawns Defilade-style lingering blast effects without shockwave rings and isolates layer faults', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0, drawImages: 0, polygons: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => createStrictMockCtx(errors, state) }),
    };
    const origErr = console.error;
    console.error = () => {};

    try {
      const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
      sim.startMode('campaign');
      const renderer = new BattlefieldRenderer();
      const ctx = createStrictMockCtx(errors, state);

      const x = 29060;
      const y = sim.terrain.getTerrainY(x);
      sim.cameraX = x;
      sim.cameraY = y - 100;
      sim.triggerExplosion(x, y, 140, 180, 1.0, true, 'enemies');

      expect(sim.shockwaves.length).toBe(0);
      expect(sim.blastEffects.length).toBe(1);
      expect(sim.blastEffects[0].duration).toBeGreaterThan(2.0);

      // Inject a throwing node to prove a fault in one world layer NEVER blanks terrain/blasts/soldiers!
      const badNode = {
        id: 99999, name: 'broken', kind: 'mg_nest' as const, faction: 'allies' as const,
        x, y, ammo: 0, maxAmmo: 0, supplies: 0, maxSupplies: 0, maxHp: 100,
        operatorId: null, cooldown: 0,
      };
      Object.defineProperty(badNode, 'hp', { get() { throw new Error('simulated node draw crash'); } });
      sim.nodes.push(badNode as typeof sim.nodes[number]);

      const opsBefore = state.ops;
      for (const age of [0.03, 0.22, 0.55, 1.3]) {
        sim.blastEffects[0].age = age;
        renderer.render(ctx, sim, makeInput(x + 120, y), 1440, 820, false);
        expect(state.depth).toBe(0);
      }
      expect(state.ops).toBeGreaterThan(opsBefore + 200);
      expect(state.polygons).toBeGreaterThan(0);
      expect(state.drawImages).toBeGreaterThan(0);
    } finally {
      console.error = origErr;
      (globalThis as Record<string, unknown>).document = origDoc;
    }

    expect(errors).toEqual([]);
  });

  it('makes IFV 30mm autocannon lethal with shrapnel and renders mid-air blasts spherically in 360 degrees', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0, drawImages: 0, polygons: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => createStrictMockCtx(errors, state) }),
    };

    try {
      const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
      sim.startMode('campaign');
      const renderer = new BattlefieldRenderer();
      const ctx = createStrictMockCtx(errors, state);

      // 1. Verify IFV 30mm autocannon spawns real shrapnel slivers & kills an enemy soldier on direct hit
      const x = 22500;
      const gy = sim.terrain.getTerrainY(x);
      sim.terrain.obstacles = sim.terrain.obstacles.filter((o) => Math.abs(o.x - x) > 80);
      const target = sim.spawnSoldier('enemies', 'rifleman', x, undefined, false, 102);
      target.hp = 100;
      target.maxHp = 100;
      target.hitStunTimer = 0.25;
      sim.step(makeInput(x + 120, gy), 1 / 60, 1440, 820);
      sim.projectiles.push({
        id: 777001,
        ownerId: -1,
        faction: 'allies',
        weaponId: 'lmg',
        x: target.pose.chest.x - 12,
        y: target.pose.chest.y,
        prevX: target.pose.chest.x - 12,
        prevY: target.pose.chest.y,
        vx: 1380,
        vy: 0,
        damage: 168,
        knockback: 540,
        dismemberFactor: 1.35,
        penetrationLeft: 0,
        blastRadius: 58,
        isAutocannon: true,
        life: 1.0,
        hitIds: [],
      });
      sim.step(makeInput(x + 120, gy), 1 / 60, 1440, 820);
      expect(target.alive).toBe(false);
      expect(sim.projectiles.some((p) => p.isShrapnel && p.faction === 'allies')).toBe(true);

      // 2. Verify high mid-air detonation sets airburst=true, emits downward shrapnel/particles, and skips ground crater
      sim.blastEffects = [];
      sim.projectiles = [];
      const airX = 29500;
      const groundBefore = sim.terrain.getTerrainY(airX);
      const airY = groundBefore - 170;
      sim.triggerExplosion(airX, airY, 72, 168, 1.35, true, 'allies');
      expect(sim.blastEffects[0].airburst).toBe(true);
      expect(sim.blastEffects[0].groundY).toBeCloseTo(groundBefore, 0);
      expect(sim.terrain.getTerrainY(airX)).toBeCloseTo(groundBefore, 1);
      expect(sim.projectiles.some((p) => p.isShrapnel && p.vy > 0)).toBe(true);

      // Ground detonation sets airburst=false
      sim.triggerExplosion(airX + 120, sim.terrain.getTerrainY(airX + 120), 72, 168, 1.35, false, 'allies');
      expect(sim.blastEffects[1].airburst).toBe(false);

      sim.cameraX = airX;
      sim.cameraY = airY + 40;
      for (const age of [0.04, 0.22, 0.55, 1.15]) {
        sim.blastEffects[0].age = age;
        renderer.render(ctx, sim, makeInput(airX, airY), 1440, 820, false);
        expect(state.depth).toBe(0);
      }
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
    }

    expect(errors).toEqual([]);
  });

  it('guards against corrupted base transforms, NaN craters, runaway cameraY, and nested tank save leaks', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0, drawImages: 0, polygons: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => createStrictMockCtx(errors, state) }),
    };
    const origErr = console.error;
    console.error = () => {};

    try {
      const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
      sim.startMode('campaign');
      const renderer = new BattlefieldRenderer();
      const setTransformCalls: unknown[][] = [];
      const rawCtx = createStrictMockCtx(errors, state) as unknown as Record<string, unknown>;
      const ctx = new Proxy(rawCtx, {
        get(target, prop) {
          if (prop === 'getTransform') {
            return () => ({ a: 1, b: 0, c: 0, d: 1, e: -28746, f: -500 });
          }
          if (prop === 'setTransform') {
            return (...args: unknown[]) => {
              setTransformCalls.push(args);
            };
          }
          return target[String(prop)];
        },
      }) as unknown as CanvasRenderingContext2D;

      const x = 28746;
      const gyBefore = sim.terrain.getTerrainY(x);
      sim.terrain.carveCrater(x, 60, Number.NaN, true);
      expect(Number.isFinite(sim.terrain.getTerrainY(x))).toBe(true);
      expect(sim.terrain.getTerrainY(x)).toBeCloseTo(gyBefore, 2);

      // Runaway cameraY clamps safely back inside vertical world bounds
      sim.cameraY = 99999;
      sim.step(makeInput(x, gyBefore), 1 / 60, 1440, 820);
      expect(sim.cameraY).toBeLessThanOrEqual(960);
      expect(sim.cameraY).toBeGreaterThanOrEqual(80);

      // Inject a throwing getter on tank turretAngle to verify nested ctx.save() never leaks!
      const tank = sim.vehicles.find((v) => v.faction === 'allies' && v.kind === 'tank')!;
      tank.x = x;
      tank.y = gyBefore - 16;
      sim.cameraX = x;
      sim.cameraY = gyBefore - 80;
      Object.defineProperty(tank, 'turretAngle', { get() { throw new Error('simulated tank turret crash'); } });

      renderer.render(ctx, sim, makeInput(x, gyBefore), 1440, 820, false, 1.5);
      expect(state.depth).toBe(0);
      expect(setTransformCalls.some((args) => args[0] === 1.5 && args[3] === 1.5 && args[4] === 0 && args[5] === 0)).toBe(true);
    } finally {
      console.error = origErr;
      (globalThis as Record<string, unknown>).document = origDoc;
    }

    expect(errors).toEqual([]);
  });
});
