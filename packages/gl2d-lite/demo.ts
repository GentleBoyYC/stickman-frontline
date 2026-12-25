import {
  DynamicResolutionController,
  FixedStepLoop,
  GLBatcher2D,
  GLTextureStore,
  ParticlePool,
  createWebGL2Context,
} from './index';

const canvas = document.getElementById('demo-canvas') as HTMLCanvasElement;
const hud = document.getElementById('hud') as HTMLElement;
const gl = createWebGL2Context(canvas, { antialias: true });
if (!gl) {
  hud.textContent = '当前浏览器不支持 WebGL2';
  throw new Error('WebGL2 unsupported');
}

const batch = new GLBatcher2D(gl);
const drs = new DynamicResolutionController();
const pool = new ParticlePool(2400);
const textures = new GLTextureStore();
textures.attach(gl);

function buildGlowSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 96;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(48, 48, 2, 48, 48, 46);
  g.addColorStop(0, 'rgba(255, 224, 152, 1)');
  g.addColorStop(0.45, 'rgba(255, 148, 62, 0.45)');
  g.addColorStop(1, 'rgba(255, 120, 42, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 96, 96);
  return c;
}

function buildCheckerTile(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#252b30';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#2f373d';
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      if ((x + y) % 2 === 0) ctx.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  return c;
}

textures.packAtlas([{ key: 'glow', source: buildGlowSprite() }], 256, 2);
textures.registerTile('ground', { url: '', size: 128, fallback: buildCheckerTile });

interface Shock { x: number; y: number; age: number; duration: number; radius: number; }
const shocks: Shock[] = [];
const shockBuf = new Float32Array(16);
const lightBuf = new Float32Array(32);
const lightColBuf = new Float32Array(24);

let viewW = window.innerWidth;
let viewH = window.innerHeight;
let dpr = Math.min(window.devicePixelRatio || 1, 2);
let simTime = 0;
let fpsEma = 60;

function resize(): void {
  viewW = Math.max(1, window.innerWidth);
  viewH = Math.max(1, window.innerHeight);
  dpr = Math.max(0.75, Math.min(window.devicePixelRatio || 1, 2) * drs.getScale());
  canvas.width = Math.max(1, Math.floor(viewW * dpr));
  canvas.height = Math.max(1, Math.floor(viewH * dpr));
}
window.addEventListener('resize', resize);
resize();

function triggerBlast(x: number, y: number): void {
  shocks.push({ x, y, age: 0, duration: 0.65, radius: 190 });
  if (shocks.length > 4) shocks.shift();
  for (let i = 0; i < 64; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 80 + Math.random() * 280;
    const isSmoke = i % 3 === 0;
    pool.spawn({
      x,
      y,
      vx: Math.cos(ang) * spd * (isSmoke ? 0.35 : 1),
      vy: Math.sin(ang) * spd * (isSmoke ? 0.35 : 1) - (isSmoke ? 45 : 80),
      size: isSmoke ? 12 + Math.random() * 14 : 2.5 + Math.random() * 2.5,
      life: isSmoke ? 1.1 + Math.random() * 0.5 : 0.45 + Math.random() * 0.45,
      r: isSmoke ? 0.16 : 1.0,
      g: isSmoke ? 0.15 : 0.72 + Math.random() * 0.25,
      b: isSmoke ? 0.14 : 0.28,
      a: isSmoke ? 0.65 : 0.95,
      gravityScale: isSmoke ? -0.05 : 0.55,
      drag: isSmoke ? 2.2 : 0.8,
      growRate: isSmoke ? 16 : 0,
      kind: isSmoke ? 1 : 0,
    });
  }
}

canvas.addEventListener('pointerdown', (e) => {
  const rect = canvas.getBoundingClientRect();
  triggerBlast(e.clientX - rect.left, e.clientY - rect.top);
});

const loop = new FixedStepLoop({
  update(dt) {
    simTime += dt;
    pool.update(dt, 980);
    for (let i = shocks.length - 1; i >= 0; i--) {
      shocks[i].age += dt;
      if (shocks[i].age >= shocks[i].duration) shocks.splice(i, 1);
    }
    if (Math.random() < dt * 18) {
      pool.spawn({
        x: Math.random() * viewW,
        y: -10,
        vx: -60,
        vy: 380,
        size: 1.6,
        life: viewH / 360,
        r: 0.72, g: 0.82, b: 0.92, a: 0.28,
        kind: 2,
      });
    }
  },
  render(_alpha, gapMs) {
    if (gapMs > 1 && gapMs < 200) {
      fpsEma += (1000 / gapMs - fpsEma) * 0.08;
      if (drs.sample(gapMs, 1.0, 0.72)) resize();
    }

    batch.beginFrame(canvas.width, canvas.height, true);
    batch.setView(0, 0, viewW, viewH);

    // Sky gradient + tiled ground
    batch.fillVerticalGradientRect(0, 0, viewW, viewH, [
      [0, '#121a21'],
      [0.65, '#2b3944'],
      [1, '#1a2024'],
    ]);
    const tile = textures.getTile('ground');
    if (tile) batch.drawTiledRect(tile, 0, viewH * 0.72, viewW, viewH * 0.28, 128, 1);

    // Articulated rotating arm demo using capsule primitive
    const cx = viewW * 0.5;
    const cy = viewH * 0.72;
    const a1 = -Math.PI * 0.5 + Math.sin(simTime * 1.4) * 0.45;
    const ex = cx + Math.cos(a1) * 76;
    const ey = cy + Math.sin(a1) * 76;
    batch.fillCapsule(cx, cy, ex, ey, 10, '#6a7c5e');
    batch.fillCircle(ex, ey, 9, '#d4b15e');

    // Particles from zero-GC TypedArray pool (2-pass grouped by shader = ~5 total Draw Calls!)
    for (let i = 0; i < pool.count; i++) {
      if (pool.kind[i] === 1) continue;
      const a = pool.a[i] * (pool.life[i] / pool.maxLife[i]);
      if (pool.kind[i] === 2) {
        batch.strokeLineRGBA(pool.x[i], pool.y[i], pool.x[i] - 4, pool.y[i] + 16, 1.2, pool.r[i], pool.g[i], pool.b[i], a);
      } else {
        batch.fillCircleRGBA(pool.x[i], pool.y[i], pool.size[i], pool.r[i], pool.g[i], pool.b[i], a, 6);
      }
    }
    const glow = textures.getSprite('glow');
    if (textures.atlasTex && glow) {
      for (let i = 0; i < pool.count; i++) {
        if (pool.kind[i] !== 1) continue;
        const a = pool.a[i] * (pool.life[i] / pool.maxLife[i]);
        batch.drawSprite(textures.atlasTex, glow, pool.x[i] - pool.size[i], pool.y[i] - pool.size[i], pool.size[i] * 2, pool.size[i] * 2, a * 0.5, pool.r[i], pool.g[i], pool.b[i]);
      }
    }

    // Shockwave refraction + dynamic warm point lights
    let sc = 0;
    let lc = 0;
    for (let i = 0; i < shocks.length && sc < 4; i++) {
      const s = shocks[i];
      const t = s.age / s.duration;
      shockBuf[sc * 4] = s.x / viewW;
      shockBuf[sc * 4 + 1] = s.y / viewH;
      shockBuf[sc * 4 + 2] = (s.radius * (0.2 + t * 1.6)) / viewH;
      shockBuf[sc * 4 + 3] = (1 - t) * (1 - t) * 1.2;
      sc++;
      if (lc < 8) {
        lightBuf[lc * 4] = s.x / viewW;
        lightBuf[lc * 4 + 1] = s.y / viewH;
        lightBuf[lc * 4 + 2] = (s.radius * 2.2) / viewH;
        lightBuf[lc * 4 + 3] = (1 - t) * 0.85;
        lightColBuf[lc * 3] = 1.0;
        lightColBuf[lc * 3 + 1] = 0.68;
        lightColBuf[lc * 3 + 2] = 0.34;
        lc++;
      }
    }
    // Ambient beacon light orbiting center
    if (lc < 8) {
      lightBuf[lc * 4] = (cx + Math.cos(simTime * 0.9) * 140) / viewW;
      lightBuf[lc * 4 + 1] = (viewH * 0.42 + Math.sin(simTime * 1.3) * 40) / viewH;
      lightBuf[lc * 4 + 2] = 0.52;
      lightBuf[lc * 4 + 3] = 0.42;
      lightColBuf[lc * 3] = 0.95;
      lightColBuf[lc * 3 + 1] = 0.78;
      lightColBuf[lc * 3 + 2] = 0.48;
      lc++;
    }

    batch.drawPostFx({
      time: simTime,
      width: canvas.width,
      height: canvas.height,
      vignetteRgb: [6, 10, 14],
      vignetteAlpha: 0.52,
      suppression: 0,
      grainAlpha: 0.6,
      flashRgb: [255, 225, 170],
      flashAlpha: 0,
      bloodAlpha: 0,
      collapseAlpha: 0,
      fadeOutAlpha: 0,
      shockCount: sc,
      shockwaves: shockBuf,
      lightCount: lc,
      lights: lightBuf,
      lightColors: lightColBuf,
    });

    hud.textContent = `gl2d-lite demo | ${fpsEma.toFixed(1)} FPS | dc=${batch.getDrawCalls()} | particles=${pool.count}/${pool.capacity} | 点击屏幕触发冲击波折射`;
  },
});

triggerBlast(viewW * 0.5, viewH * 0.45);
loop.start();
