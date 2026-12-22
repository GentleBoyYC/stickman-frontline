import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import type { PlayerInputState } from '../src/core/types';
import { getMapTheme } from '../src/render/mapThemes';
import { BattlefieldRenderer } from '../src/render/renderer';
import { WorldSimulation } from '../src/simulation/worldSim';

function createStrictMockContext() {
  let depth = 0;
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlur: 0,
    shadowColor: 'transparent',
    save: () => {
      depth++;
    },
    restore: () => {
      depth = Math.max(0, depth - 1);
    },
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    arc: noop,
    ellipse: noop,
    rect: noop,
    roundRect: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    fillText: noop,
    strokeText: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    clip: noop,
    setLineDash: noop,
    setTransform: noop,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    drawImage: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    createPattern: () => ({}),
    measureText: (txt: string) => ({ width: txt.length * 7 }),
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    getDepth: () => depth,
  };
}

function makeInput(x: number, y: number): PlayerInputState {
  return {
    left: false, right: false, up: false, down: false, sprint: false,
    jumpPressed: false, crouchToggle: false, proneToggle: false,
    fireHeld: false, firePressed: false, altFireHeld: false,
    reloadPressed: false, interactPressed: false, bandagePressed: false,
    fragPressed: false, smokePressed: false, fragCharging: false, smokeCharging: false,
    grenadeChargePower: 0, fragReleasePower: null, smokeReleasePower: null,
    meleePressed: false, callHelpPressed: false, slotPressed: null,
    plantMinePressed: false,
    mouseScreenX: 640, mouseScreenY: 360,
    mouseWorldX: x + 120, mouseWorldY: y - 24,
  };
}

describe('Winter map theme', () => {
  it('registers distinct rain and winter theme configs', () => {
    const rain = getMapTheme('rain');
    const winter = getMapTheme('winter');
    expect(rain.id).toBe('rain');
    expect(rain.precipitation.kind).toBe('rain');
    expect(rain.canal.frozen).toBe(false);
    expect(rain.entities.breathMistEnabled).toBe(false);

    expect(winter.id).toBe('winter');
    expect(winter.precipitation.kind).toBe('snow');
    expect(winter.canal.frozen).toBe(true);
    expect(winter.entities.breathMistEnabled).toBe(true);
    expect(winter.terrain.baseGrassCrustColor).not.toBe(rain.terrain.baseGrassCrustColor);
    expect(winter.terrain.bloodRgb[0]).toBeGreaterThan(rain.terrain.bloodRgb[0]);
  });

  it('preserves winter mapTheme across offense, defense, reset, and snow debris', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign', 'qingyuan', 'offense', 'winter');
    expect(sim.mapTheme).toBe('winter');

    sim.resetBattlefield();
    expect(sim.mapTheme).toBe('winter');

    sim.particles = [];
    sim.spawnDirtParticles(1200, 520, 18);
    expect(sim.particles.some((p) => p.color === '#dce6ee' || p.color === '#b8c8d4')).toBe(true);

    sim.startMode('campaign', 'rediron', 'defense', 'winter');
    expect(sim.mapTheme).toBe('winter');
    expect(sim.defenseState?.totalWaves).toBe(4);
  });

  it('renders winter sky, snowfall, frozen canal, breath mist, and snow-dusted trenches cleanly', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    const renderer = new BattlefieldRenderer();
    const { ctx, getDepth } = createStrictMockContext();

    sim.startMode('campaign', 'qingyuan', 'offense', 'winter');
    const player = sim.getPlayer()!;
    player.alive = true;

    for (const x of [1600, 9400, 15000, 29060, 34800]) {
      player.x = x;
      player.y = sim.terrain.getTerrainY(x);
      sim.cameraX = x;
      sim.cameraY = player.y - 70;
      sim.footprints.push({ x: x + 12, y: player.y, alpha: 0.4, slope: 0.05 });
      sim.terrain.addBloodDecal(x + 24, 10);
      sim.step(makeInput(player.x, player.y), 1 / 60, 1280, 720);
      renderer.render(ctx, sim, makeInput(player.x, player.y), 1280, 720, false, 1);
      expect(getDepth()).toBe(0);
    }
  });
});
