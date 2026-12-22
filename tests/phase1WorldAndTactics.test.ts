import { afterEach, describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import {
  QINGYUAN_SQUAD_NAMES,
  RED_IRON_SOLDIER_NAMES,
  loadMemorialWall,
  recordFallenOnWall,
} from '../src/core/memorialWall';
import type { PlayerInputState } from '../src/core/types';
import { createTank } from '../src/entities/vehicles';
import { BattlefieldRenderer } from '../src/render/renderer';
import { LEAFLET_QUOTES, LETTER_EXCERPTS, RADIO_BULLETINS } from '../src/simulation/dialogueBank';
import { WorldSimulation } from '../src/simulation/worldSim';

function createStrictMockCtx(errors: string[], state: { depth: number; ops: number }) {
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

afterEach(() => {
  (globalThis as Record<string, unknown>).localStorage = origLocalStorage;
});

describe('Phase 1: Worldbuilding, humanity, and frontline tactics', () => {
  it('assigns named Qingyuan and Red-Iron comrades and tracks Squad 1 survivors accurately', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');

    const aiAllies = sim.soldiers.filter((s) => s.faction === 'allies' && !s.isPlayer);
    const aiEnemies = sim.soldiers.filter((s) => s.faction === 'enemies');
    expect(aiAllies.length).toBeGreaterThan(0);
    expect(aiEnemies.length).toBeGreaterThan(0);
    expect(aiAllies.every((s) => QINGYUAN_SQUAD_NAMES.includes(s.name))).toBe(true);
    expect(aiEnemies.every((s) => RED_IRON_SOLDIER_NAMES.includes(s.name))).toBe(true);

    expect(sim.squadTotalCount).toBeGreaterThan(0);
    expect(sim.getSquadSurvivorCount()).toBe(sim.squadTotalCount);

    const mate = sim.soldiers.find((s) => s.alive && s.faction === 'allies' && s.squadId === 1 && !s.isPlayer)!;
    mate.alive = false;
    expect(sim.getSquadSurvivorCount()).toBe(sim.squadTotalCount - 1);
  });

  it('persists, deduplicates, clamps, and caps the memorial wall in localStorage', () => {
    const store = new Map<string, string>();
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };

    expect(loadMemorialWall()).toEqual([]);

    recordFallenOnWall({
      name: '周卫民',
      birthDate: '2001.05.12',
      deathDate: '2026.08.20',
      distanceMeters: -15,
      faction: 'allies',
    });
    // Duplicate (same name + deathDate) should be ignored
    recordFallenOnWall({
      name: '周卫民',
      birthDate: '2001.05.12',
      deathDate: '2026.08.20',
      distanceMeters: 420,
      faction: 'allies',
    });

    const first = loadMemorialWall();
    expect(first.length).toBe(1);
    expect(first[0].distanceMeters).toBe(0);
    expect(first[0].age).toBe(25);
    expect(first[0].faction).toBe('allies');

    // Fill past cap of 80
    for (let i = 0; i < 85; i++) {
      recordFallenOnWall({
        name: `烈士${i}`,
        birthDate: '1998.01.01',
        deathDate: '2026.09.01',
        distanceMeters: i * 10,
      });
    }
    const capped = loadMemorialWall();
    expect(capped.length).toBe(80);
    expect(capped[0].name).toBe('烈士84');
  });

  it('allows reading propaganda leaflets and collecting unsent family letters with [E]', () => {
    expect(LEAFLET_QUOTES.length).toBeGreaterThan(0);
    expect(LETTER_EXCERPTS.length).toBeGreaterThan(0);
    expect(RADIO_BULLETINS.length).toBeGreaterThan(0);

    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const player = sim.getPlayer()!;
    player.alive = true;
    player.x = 29000;
    player.y = sim.terrain.getTerrainY(player.x);
    sim.mines = [];
    sim.pickups = [];

    // Ensure no vehicles or supply crates steal [E] priority
    sim.vehicles = [];
    const q = LEAFLET_QUOTES[0];
    sim.spawnSpecialPickup('leaflet', player.x + 8, q.faction, q.title, q.text);
    sim.step(makeInput(player.x, player.y, { interactPressed: true }), 1 / 60, 1280, 720);

    expect(sim.leafletsRead).toBe(1);
    expect(sim.pickups.length).toBe(0);
    expect(sim.activeNote?.title).toBe(q.title);
    expect(sim.activeNote?.text).toBe(q.text);

    // Advance past expandable note preview toast timer (11s)
    for (let i = 0; i < 800; i++) {
      sim.step(makeInput(player.x, player.y), 1 / 60, 1280, 720);
      if (!sim.activeNote) break;
    }
    expect(sim.activeNote).toBeNull();

    // Now test unsent family letter pickup (ignore unrelated battlefield drops from the 400-frame lull)
    sim.pickups = [];
    const letterText = LETTER_EXCERPTS[0];
    sim.spawnSpecialPickup('letter', player.x - 6, 'allies', '许青松的家书', letterText, '许青松');
    sim.step(makeInput(player.x, player.y, { interactPressed: true }), 1 / 60, 1280, 720);

    expect(sim.lettersCollected).toBe(1);
    expect(sim.pickups.some((p) => p.title === '许青松的家书')).toBe(false);
    expect(sim.activeNote?.title).toBe('许青松未寄出的家书');
    expect(sim.activeNote?.text).toBe(letterText);
  });

  it('telegraphs enemy spotter glint, calls barrage if ignored, suppresses glint, and cancels on death', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const player = sim.getPlayer()!;
    player.alive = true;
    const spotter = sim.soldiers.find((s) => s.alive && s.faction === 'enemies' && s.isSpotter)!;
    expect(spotter).toBeTruthy();

    spotter.x = 30000;
    spotter.y = sim.terrain.getTerrainY(spotter.x);
    spotter.downed = false;
    spotter.suppression = 0;
    spotter.spotterTimer = 2.0;
    spotter.hp = spotter.maxHp;

    // Place player within 1050px so spotter locks on and glints
    player.x = spotter.x - 600;
    player.y = sim.terrain.getTerrainY(player.x);
    sim.artilleryStrikes = [];

    sim.step(makeInput(player.x + 200, player.y), 1 / 60, 1280, 720);
    expect(spotter.spotterGlint ?? 0).toBeGreaterThan(0);

    // Suppression halts glint and pauses countdown
    spotter.suppression = 0.8;
    sim.step(makeInput(player.x + 200, player.y), 1 / 60, 1280, 720);
    expect(spotter.spotterGlint).toBe(0);

    // Clear suppression and let timer finish -> calls 2 enemy artillery shells
    spotter.suppression = 0;
    spotter.spotterTimer = 0.05;
    for (let i = 0; i < 6; i++) {
      sim.step(makeInput(player.x + 200, player.y), 1 / 60, 1280, 720);
    }
    expect(sim.artilleryStrikes.filter((st) => st.faction === 'enemies').length).toBeGreaterThanOrEqual(2);

    // Killing the spotter cancels threat, increments tasksCompleted, and emits notice
    const prevTasks = sim.tasksCompleted;
    sim.events = [];
    spotter.isSpotter = true;
    sim.triggerExplosion(spotter.x, spotter.y, 120, 420, 1.0, false, 'allies');
    expect(spotter.alive).toBe(false);
    expect(spotter.isSpotter).toBe(false);
    expect(sim.tasksCompleted).toBeGreaterThan(prevTasks);
    expect(sim.events.some((e) => e.title.includes('炮兵观察员已被击毙'))).toBe(true);
  });

  it('repairs immobilized friendly armor with field wrench and blasts wire obstacles with satchel charges', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const mechanic = sim.getPlayer()!;
    mechanic.alive = true;

    // 1. Field wrench repair restores immobilized tank across 3 steps (0.34 * 3 >= 1)
    const tx = 28900;
    const tank = createTank('allies', tx, sim.terrain, 'IRON-1', tx + 500);
    tank.immobilized = true;
    tank.hp = tank.maxHp * 0.3;
    tank.repairProgress = 0;
    const baseHp = tank.hp;
    sim.vehicles.push(tank);

    const prevTasks = sim.tasksCompleted;
    expect(sim.repairVehicleStep(tank, mechanic)).toBe(false);
    expect(tank.repairProgress).toBeCloseTo(0.34, 2);
    expect(sim.repairVehicleStep(tank, mechanic)).toBe(false);
    expect(sim.repairVehicleStep(tank, mechanic)).toBe(true);
    expect(tank.immobilized).toBe(false);
    expect(tank.repairProgress).toBe(0);
    expect(tank.hp).toBeGreaterThan(baseHp);
    expect(sim.tasksCompleted).toBe(prevTasks + 1);

    // 2. Demolition charge removes wire obstacle after 3.0s fuse
    const wire = { id: 9991, kind: 'wire' as const, x: 29120, y: sim.terrain.getTerrainY(29120), width: 44, height: 22, hp: 100 };
    sim.terrain.obstacles.push(wire);
    const dc = sim.plantDemolitionCharge(wire.id, wire.x, wire.y);
    expect(sim.demolitionCharges.length).toBe(1);
    expect(dc.timer).toBe(3.0);

    const inp = makeInput(wire.x - 100, wire.y);
    for (let i = 0; i < 190; i++) {
      sim.step(inp, 1 / 60, 1280, 720);
      if (sim.demolitionCharges.length === 0) break;
    }
    expect(sim.demolitionCharges.length).toBe(0);
    expect(sim.terrain.obstacles.some((o) => o.id === wire.id)).toBe(false);
    expect(sim.tasksCompleted).toBeGreaterThan(prevTasks + 1);
  });

  it('renders leaflets, letters, demolition charges, spotter glint, and active parchment note cleanly', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 128, height: 128, getContext: () => createStrictMockCtx(errors, state) }),
    };

    try {
      const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
      sim.startMode('campaign');
      const renderer = new BattlefieldRenderer();
      const ctx = createStrictMockCtx(errors, state);

      const cx = 29060;
      const gy = sim.terrain.getTerrainY(cx);
      sim.cameraX = cx;
      sim.cameraY = gy - 80;

      sim.spawnSpecialPickup('leaflet', cx - 35, 'enemies', '赤铁传单', '停火归家吧。');
      sim.spawnSpecialPickup('letter', cx + 30, 'allies', '周卫民的家书', '家里麦子黄了。', '周卫民');
      sim.plantDemolitionCharge(8888, cx + 65, gy);

      const spotter = sim.soldiers.find((s) => s.alive && s.faction === 'enemies' && s.isSpotter)!;
      spotter.x = cx + 120;
      spotter.y = sim.terrain.getTerrainY(spotter.x);
      spotter.spotterGlint = 0.9;

      sim.activeNote = {
        title: '周卫民未寄出的家书',
        text: '妈，等北桥修好我就回来。',
        faction: 'allies',
        timer: 5.0,
        maxTimer: 6.5,
      };

      const inp = makeInput(cx, gy - 30);
      renderer.render(ctx, sim, inp, 1280, 720, false);

      expect(state.depth).toBe(0);
      expect(state.ops).toBeGreaterThan(200);
      expect(errors).toEqual([]);
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
    }
  });
});
