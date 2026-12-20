import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import type { PlayerInputState } from '../src/core/types';
import { createTank } from '../src/entities/vehicles';
import { BattlefieldRenderer } from '../src/render/renderer';
import { computeSoldierAI } from '../src/simulation/ai';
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

describe('Immersion, tactical hazards, and AI adaptation', () => {
  it('delays distant explosion audio by speed of sound', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    sim.cameraX = 28000;
    sim.scheduledSounds.length = 0;

    // Distant blast (> 120px away) queues delayed explosion sound
    const farX = 28900;
    sim.triggerExplosion(farX, sim.terrain.getTerrainY(farX), 110, 120, 0.8, false, 'enemies');
    const delayed = sim.scheduledSounds.filter((s) => s.kind === 'explosion');
    expect(delayed.length).toBe(1);
    expect(delayed[0].timer).toBeGreaterThan(0.5);

    // Close blast (< 120px away) plays immediately without queuing
    sim.scheduledSounds.length = 0;
    sim.triggerExplosion(28050, sim.terrain.getTerrainY(28050), 90, 100, 0.8, false, 'enemies');
    expect(sim.scheduledSounds.filter((s) => s.kind === 'explosion').length).toBe(0);
  });

  it('triggers MG nest belt-change reload and makes AI push during opposing reload window', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const enemyMg = sim.nodes.find((n) => n.kind === 'mg_nest' && n.faction === 'enemies')!;
    enemyMg.hp = enemyMg.maxHp;
    const allyAssaulter = sim.spawnSoldier('allies', 'assault', enemyMg.x - 360, undefined, false, 77);
    const enemyDefender = sim.spawnSoldier('enemies', 'rifleman', enemyMg.x - 40, undefined, false, 88);
    sim.mgReloadTimer.set(enemyMg.id, 2.4);

    // Ensure clear sightline & bark readiness
    const inp = makeInput(allyAssaulter.x + 200, allyAssaulter.y);
    sim.step(inp, 1 / 60, 1280, 720);
    allyAssaulter.aiBarkTimer = 0;

    const decision = computeSoldierAI(
      allyAssaulter,
      [allyAssaulter, enemyDefender],
      [],
      [],
      [],
      [],
      [enemyMg],
      sim.terrain,
      enemyMg.x,
      null,
      1 / 60,
      'clash',
      [],
      [],
      sim.mgReloadTimer
    );
    expect(decision.intent.moveX).toBeGreaterThan(0);
    expect(decision.intent.sprint).toBe(true);
    expect(allyAssaulter.speechText).toContain('换弹链');
  });

  it('makes ap_tripwire & at_mine lethal to infantry, at_mine immobilize tanks, and supports disarm & calm AI warning', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const x1 = 28500;
    const gy1 = sim.terrain.getTerrainY(x1);
    const x2 = 28800;
    const gy2 = sim.terrain.getTerrainY(x2);
    const x3 = 29200;
    const gy3 = sim.terrain.getTerrainY(x3);

    const m1 = { id: 901, kind: 'ap_tripwire' as const, faction: 'enemies' as const, x: x1, y: gy1, armed: true, triggerTimer: 0, disarmProgress: 0 };
    const m2 = { id: 902, kind: 'at_mine' as const, faction: 'enemies' as const, x: x2, y: gy2, armed: true, triggerTimer: 0, disarmProgress: 0 };
    const m3 = { id: 903, kind: 'at_mine' as const, faction: 'enemies' as const, x: x3, y: gy3, armed: true, triggerTimer: 0, disarmProgress: 0 };
    sim.mines = [m1, m2, m3];

    // 1. AP tripwire kills enemy-faction opposing soldier
    const victim1 = sim.spawnSoldier('allies', 'rifleman', x1, undefined, false, 50);
    victim1.x = x1; victim1.y = gy1; victim1.vx = 110; victim1.stance = 'stand'; victim1.suppression = 0.8;
    // 2. AT mine kills opposing infantry directly over it
    const victim2 = sim.spawnSoldier('allies', 'rifleman', x2, undefined, false, 51);
    victim2.x = x2; victim2.y = gy2; victim2.vx = 110; victim2.stance = 'stand'; victim2.suppression = 0.8;
    // 3. AT mine immobilizes tank
    const tank = createTank('allies', x3, sim.terrain, 'TEST-TANK', x3 + 400);
    tank.x = x3; tank.y = gy3;
    sim.vehicles.push(tank);

    const inp = makeInput(x1, gy1);
    for (let i = 0; i < 45; i++) sim.step(inp, 1 / 60, 1280, 720);

    expect(m1.armed).toBe(false);
    expect(m2.armed).toBe(false);
    expect(m3.armed).toBe(false);
    expect(sim.mines.length).toBe(0);
    expect(victim1.alive).toBe(false);
    expect(victim2.alive).toBe(false);
    expect(tank.immobilized).toBe(true);

    // 4. Calm AI rifleman spots mine ahead in lull & slows down to disarm
    const x4 = 29600;
    const gy4 = sim.terrain.getTerrainY(x4);
    const mine4 = { id: 904, kind: 'ap_tripwire' as const, faction: 'enemies' as const, x: x4 + 50, y: gy4, armed: true, triggerTimer: 0, disarmProgress: 0 };
    const scout = sim.spawnSoldier('allies', 'rifleman', x4, undefined, false, 52);
    const dMine = computeSoldierAI(scout, [scout], [], [], [], [], [], sim.terrain, x4 + 200, null, 1 / 60, 'lull', [], [mine4]);
    expect(scout.stance).toBe('crouch');
    expect(dMine.intent.moveX).toBeLessThan(0.6);
    expect(dMine.intent.moveX).toBeGreaterThan(0);

    // 5. Player [E] disarms mine safely
    const player = sim.getPlayer()!;
    player.alive = true;
    player.x = mine4.x - 10;
    player.y = gy4;
    sim.mines = [mine4];
    sim.step(makeInput(mine4.x, gy4, { interactPressed: true }), 1 / 60, 1280, 720);
    expect(mine4.armed).toBe(false);
  });

  it('arcs red signal flare upward into slow parachute descent and queues delayed artillery', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign');
    const officer = sim.soldiers.find((s) => s.alive && s.faction === 'allies' && s.role === 'officer')!;
    officer.x = 28600;
    officer.y = sim.terrain.getTerrainY(officer.x);
    sim.supportCooldown = 0;
    sim.flares.length = 0;
    sim.events.length = 0;
    sim.artilleryStrikes.length = 0;

    expect(sim.callSupportFlare(officer, 460)).toBe(true);
    expect(sim.flares.length).toBe(1);
    expect(sim.flares[0].vy).toBeLessThan(0);
    expect(sim.events.some((e) => e.title.includes('红色信号弹'))).toBe(true);

    // Step ~1.8s so flare decelerates past apex into gentle parachute descent
    const inp = makeInput(officer.x + 120, officer.y);
    for (let i = 0; i < 108; i++) sim.step(inp, 1 / 60, 1280, 720);
    expect(sim.flares[0].vy).toBeGreaterThan(0);
    expect(sim.flares[0].vy).toBeLessThanOrEqual(14.01);

    // Continue stepping past ~11s so queued allied mortar barrage actually spawns
    let sawAlliedBarrage = false;
    for (let i = 0; i < 660; i++) {
      sim.step(inp, 1 / 60, 1280, 720);
      if (sim.artilleryStrikes.some((st) => st.faction === 'allies')) {
        sawAlliedBarrage = true;
        break;
      }
    }
    expect(sawAlliedBarrage).toBe(true);
  });

  it('renders mines, pickups, footprints, red flares, draggingWounded, MG reload bar, and lull props cleanly', () => {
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
      sim.mines = [
        { id: 1, kind: 'at_mine', faction: 'enemies', x: cx - 50, y: gy, armed: true, triggerTimer: 0, disarmProgress: 0.4 },
        { id: 2, kind: 'ap_tripwire', faction: 'enemies', x: cx + 60, y: gy, armed: true, triggerTimer: 0.1, disarmProgress: 0 },
      ];
      sim.pickups = [
        { id: 3, kind: 'bandage', x: cx - 20, y: gy, life: 30 },
        { id: 4, kind: 'ammo_mag', x: cx + 25, y: gy, life: 30 },
      ];
      sim.footprints = [
        { x: cx - 10, y: gy, alpha: 0.35, slope: 0.05 },
        { x: cx + 10, y: gy, alpha: 0.25, slope: -0.05 },
      ];
      sim.flares = [
        { x: cx - 80, y: gy - 140, vx: 40, vy: -60, life: 8, maxLife: 10.5, color: '#ff6454', swayPhase: 0.2, swayAmp: 0.2, smokeTimer: 0 },
        { x: cx + 90, y: gy - 220, vx: 2, vy: 12, life: 6, maxLife: 10.5, color: '#ff6454', swayPhase: 1.0, swayAmp: 0.2, smokeTimer: 0 },
      ];
      const mg = sim.nodes.find((n) => n.kind === 'mg_nest' && n.faction === 'allies')!;
      mg.x = cx + 110; mg.y = sim.terrain.getTerrainY(mg.x); mg.hp = mg.maxHp;
      sim.mgReloadTimer.set(mg.id, 1.8);

      const dragger = sim.spawnSoldier('allies', 'rifleman', cx - 110, undefined, false, 60);
      const patient = sim.spawnSoldier('allies', 'rifleman', cx - 130, undefined, false, 61);
      dragger.carryingSoldierId = patient.id;
      dragger.draggingWounded = true;

      const writer = sim.spawnSoldier('allies', 'rifleman', cx - 75, undefined, false, 62);
      writer.idleGesture = 'write_letter';
      writer.idleGestureTimer = 1.0;
      writer.idleGestureDuration = 4.6;

      const sharpener = sim.spawnSoldier('allies', 'rifleman', cx + 45, undefined, false, 63);
      sharpener.idleGesture = 'sharpen_shovel';
      sharpener.idleGestureTimer = 1.0;
      sharpener.idleGestureDuration = 3.8;

      const inp = makeInput(cx + 40, gy - 20);
      sim.step(inp, 1 / 60, 1280, 720);
      renderer.render(ctx, sim, inp, 1280, 720, false);

      expect(state.depth).toBe(0);
      expect(state.ops).toBeGreaterThan(200);
      expect(errors).toEqual([]);

      // Clear nearby mine first so [E] targets the bandage pickup (disarm rightly takes priority over looting!)
      const p = sim.getPlayer()!;
      p.alive = true;
      p.bandages = 1;
      p.x = sim.pickups[0].x;
      p.y = sim.pickups[0].y;
      sim.mines = [];
      sim.step(makeInput(p.x, p.y, { interactPressed: true }), 1 / 60, 1280, 720);
      expect(p.bandages).toBe(2);
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
    }
  });
});
