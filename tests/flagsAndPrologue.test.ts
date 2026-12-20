import { describe, expect, it } from 'vitest';
import {
  drawFactionEmblem,
  drawQingyuanNationalFlag,
  drawQingyuanWarFlag,
  drawRedIronNationalFlag,
  drawRedIronWarFlag,
  drawWavingFlag,
  getNationalFlagSvg,
} from '../src/render/flags';
import { PROLOGUE_DURATION, PrologueRenderer, getPrologueActLabel } from '../src/prologue/prologueRenderer';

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
    textAlign: 'left', textBaseline: 'alphabetic',
    save: () => { state.depth++; },
    restore: () => { state.depth--; if (state.depth < 0) errors.push(`restore underflow depth=${state.depth}`); },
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
    measureText: (t: string) => ({ width: t.length * 14 }),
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

describe('Qingyuan vs Red-Iron flags and 62s woodcut prologue animation', () => {
  it('renders both national flags, war flags, waving flags, emblems, and SVG icons cleanly', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0 };
    const ctx = createStrictMockCtx(errors, state);

    drawQingyuanNationalFlag(ctx, 10, 10, 120, 80);
    drawRedIronNationalFlag(ctx, 140, 10, 120, 80);
    drawQingyuanWarFlag(ctx, 10, 110, 100, 60);
    drawRedIronWarFlag(ctx, 140, 110, 100, 60);
    drawWavingFlag(ctx, 'allies', 'national', 20, 200, 56, 36, 1.4, 1);
    drawWavingFlag(ctx, 'enemies', 'war', 220, 200, 48, 28, 2.1, -1);
    drawFactionEmblem(ctx, 'allies', 50, 280, 12);
    drawFactionEmblem(ctx, 'enemies', 180, 280, 12);

    expect(state.depth).toBe(0);
    expect(state.ops).toBeGreaterThan(80);
    expect(errors).toEqual([]);

    const svgAllies = getNationalFlagSvg('allies');
    const svgEnemies = getNationalFlagSvg('enemies');
    expect(svgAllies).toContain('<svg');
    expect(svgAllies).toContain('青原共和国');
    expect(svgEnemies).toContain('<svg');
    expect(svgEnemies).toContain('赤铁联邦');
  });

  it('renders every act and transition of the 62s prologue deterministically with zero errors', () => {
    const errors: string[] = [];
    const state = { depth: 0, ops: 0 };
    const origDoc = (globalThis as Record<string, unknown>).document;
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 256, height: 256, getContext: () => createStrictMockCtx(errors, state) }),
    };

    try {
      const renderer = new PrologueRenderer();
      const ctx = createStrictMockCtx(errors, state);
      const timestamps = [0.5, 2.5, 7.0, 12.0, 16.0, 19.5, 23.0, 26.05, 28.0, 31.5, 38.0, 45.0, 53.0, 59.0, PROLOGUE_DURATION - 0.1];

      for (const t of timestamps) {
        renderer.render(ctx, t, 1920, 1080);
        expect(state.depth).toBe(0);
        expect(getPrologueActLabel(t).length).toBeGreaterThan(0);
      }

      // Same t produces deterministic exact draw-op count
      const s1 = { depth: 0, ops: 0 };
      const s2 = { depth: 0, ops: 0 };
      renderer.render(createStrictMockCtx(errors, s1), 26.5, 1920, 1080);
      renderer.render(createStrictMockCtx(errors, s2), 26.5, 1920, 1080);
      expect(s1.ops).toBe(s2.ops);
      expect(s1.depth).toBe(0);
      expect(s2.depth).toBe(0);
    } finally {
      (globalThis as Record<string, unknown>).document = origDoc;
    }

    expect(errors).toEqual([]);
  });
});
