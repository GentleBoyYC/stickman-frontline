export type HybridTextureKey = 'mud' | 'masonry' | 'armor' | 'timber';
export type SoftSpriteKey =
  | 'cloud_dark'
  | 'cloud_mid'
  | 'smoke_dark'
  | 'smoke_light'
  | 'blast_smoke'
  | 'blast_dust'
  | 'glow_amber'
  | 'glow_warm';

const TEXTURE_URLS: Partial<Record<HybridTextureKey, string>> = {
  mud: '/textures/mud_strata.jpg',
  masonry: '/textures/weathered_masonry.jpg',
  armor: '/textures/armor_plate.jpg',
};

// Target pre-baked tile dimensions (1:1 integer pixel blit, zero per-frame DOMMatrix resampling!)
const TEXTURE_TILE_SIZE: Record<HybridTextureKey, number> = {
  mud: 256,
  masonry: 224,
  armor: 192,
  timber: 192,
};

const bakedTiles: Partial<Record<HybridTextureKey, HTMLCanvasElement>> = {};
const loadStarted: Partial<Record<HybridTextureKey, boolean>> = {};
let patternCache = new WeakMap<CanvasRenderingContext2D, Partial<Record<HybridTextureKey, CanvasPattern | null>>>();
let fallbackPatternCache = new WeakMap<CanvasRenderingContext2D, Partial<Record<HybridTextureKey, CanvasPattern | null>>>();
const spriteCache: Partial<Record<SoftSpriteKey, HTMLCanvasElement | null>> = {};

/**
 * Drops per-context CanvasPattern and CanvasGradient caches after a browser GPU context restore.
 */
export function resetTextureCaches(): void {
  patternCache = new WeakMap();
  fallbackPatternCache = new WeakMap();
  gradientCache = new WeakMap();
}

function seededRand(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildFallbackCanvas(key: HybridTextureKey): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  if (key === 'mud') {
    tctx.fillStyle = '#2d241c';
    tctx.fillRect(0, 0, 128, 128);
    for (let b = 0; b < 9; b++) {
      const y = b * 14 + seededRand(b * 3) * 5;
      const h = 6 + seededRand(b * 7) * 10;
      tctx.fillStyle = b % 2 === 0 ? 'rgba(20, 15, 11, 0.34)' : 'rgba(68, 54, 41, 0.22)';
      tctx.fillRect(0, y, 128, h);
    }
    for (let i = 0; i < 120; i++) {
      const x = seededRand(i * 11 + 1) * 128;
      const y = seededRand(i * 13 + 2) * 128;
      const rx = 2 + seededRand(i * 17) * 5;
      const ry = 0.8 + seededRand(i * 19) * 2.2;
      tctx.fillStyle = i % 3 === 0 ? 'rgba(14, 10, 7, 0.26)' : 'rgba(84, 68, 52, 0.16)';
      tctx.beginPath();
      tctx.ellipse(x, y, rx, ry, seededRand(i) * 0.4, 0, Math.PI * 2);
      tctx.fill();
    }
  } else if (key === 'masonry') {
    tctx.fillStyle = '#3f3b38';
    tctx.fillRect(0, 0, 128, 128);
    for (let row = 0; row < 8; row++) {
      const y = row * 16;
      const offset = row % 2 === 0 ? 0 : 16;
      tctx.fillStyle = 'rgba(22, 20, 19, 0.28)';
      tctx.fillRect(0, y, 128, 1.5);
      for (let col = -1; col < 5; col++) {
        const bx = col * 32 + offset;
        const tone = Math.round(52 + seededRand(row * 17 + col * 7) * 18);
        tctx.fillStyle = `rgba(${tone}, ${tone - 3}, ${tone - 6}, 0.28)`;
        tctx.fillRect(bx + 1, y + 2, 30, 13);
      }
    }
    for (let s = 0; s < 12; s++) {
      const sx = seededRand(s * 29) * 128;
      tctx.fillStyle = 'rgba(18, 20, 22, 0.18)';
      tctx.fillRect(sx, 0, 2 + seededRand(s * 31) * 5, 128);
    }
  } else if (key === 'timber') {
    // Rich weathered dark plank timber (grain streaks, plank seams, damp rain stains & knots)
    tctx.fillStyle = '#3e3023';
    tctx.fillRect(0, 0, 128, 128);
    for (let p = 0; p < 4; p++) {
      const py = p * 32;
      const shade = Math.round(52 + seededRand(p * 17) * 18);
      tctx.fillStyle = `rgb(${shade + 8}, ${shade - 4}, ${shade - 16})`;
      tctx.fillRect(0, py + 1, 128, 30);
      // Fine horizontal wood grain fibers
      for (let g = 0; g < 16; g++) {
        const gy = py + 2 + g * 1.85;
        tctx.fillStyle = g % 2 === 0 ? 'rgba(20, 14, 10, 0.2)' : 'rgba(130, 102, 74, 0.12)';
        tctx.fillRect(0, gy, 128, 0.9);
      }
      // Subtle weathered wood knot
      const kx = 18 + seededRand(p * 23 + 3) * 92;
      const ky = py + 9 + seededRand(p * 29 + 7) * 14;
      tctx.fillStyle = 'rgba(22, 15, 10, 0.34)';
      tctx.beginPath();
      tctx.ellipse(kx, ky, 5, 2.5, 0.12, 0, Math.PI * 2);
      tctx.fill();
      // Plank seam groove
      tctx.fillStyle = 'rgba(14, 10, 7, 0.65)';
      tctx.fillRect(0, py, 128, 1.5);
    }
    // Faint vertical damp rainwater blotches
    for (let s = 0; s < 8; s++) {
      const sx = seededRand(s * 41) * 128;
      tctx.fillStyle = 'rgba(16, 13, 10, 0.14)';
      tctx.fillRect(sx, 0, 3 + seededRand(s * 47) * 6, 128);
    }
  } else {
    tctx.fillStyle = '#5c605e';
    tctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 64; i++) {
      const y = seededRand(i * 5) * 128;
      tctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 18, 18, 0.08)';
      tctx.fillRect(0, y, 128, 1 + seededRand(i * 9) * 1.5);
    }
  }
  return tile;
}

function kickOffLoad(key: HybridTextureKey): void {
  const url = TEXTURE_URLS[key];
  if (!url || typeof Image === 'undefined' || typeof document === 'undefined' || loadStarted[key]) return;
  loadStarted[key] = true;
  const img = new Image();
  img.decoding = 'async';
  img.onload = () => {
    // Pre-scale once onto a compact offscreen tile so every frame uses ultra-fast 1:1 pattern blit
    const size = TEXTURE_TILE_SIZE[key];
    const tile = document.createElement('canvas');
    tile.width = size;
    tile.height = size;
    const tctx = tile.getContext('2d');
    if (tctx) {
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(img, 0, 0, size, size);
      bakedTiles[key] = tile;
    }
  };
  img.onerror = () => {
    // Keep procedural fallback quietly if missing
  };
  img.src = url;
}

/**
 * Returns a fast 1:1 repeating CanvasPattern backed by pre-scaled offscreen tiles
 * once loaded, falling back gracefully to procedural CanvasPatterns in Vitest/Node.
 */
export function getHybridPattern(
  ctx: CanvasRenderingContext2D,
  key: HybridTextureKey
): CanvasPattern | null {
  kickOffLoad(key);

  const baked = bakedTiles[key];
  if (baked) {
    let map = patternCache.get(ctx);
    if (!map) {
      map = {};
      patternCache.set(ctx, map);
    }
    if (map[key] === undefined) {
      map[key] = ctx.createPattern(baked, 'repeat');
    }
    return map[key] ?? null;
  }

  let fb = fallbackPatternCache.get(ctx);
  if (!fb) {
    fb = {};
    fallbackPatternCache.set(ctx, fb);
  }
  if (fb[key] === undefined) {
    const tile = buildFallbackCanvas(key);
    fb[key] = tile ? ctx.createPattern(tile, 'repeat') : null;
  }
  return fb[key] ?? null;
}

/**
 * Returns pre-baked soft radial sprites (clouds, smoke puffs, warm glows) so
 * rendering never allocates dozens of expensive per-frame createRadialGradient objects.
 */
export function getSoftSprite(key: SoftSpriteKey): HTMLCanvasElement | null {
  if (spriteCache[key] !== undefined) return spriteCache[key] ?? null;
  if (typeof document === 'undefined') {
    spriteCache[key] = null;
    return null;
  }
  const c = document.createElement('canvas');
  const isCloud = key === 'cloud_dark' || key === 'cloud_mid';
  c.width = isCloud ? 160 : 96;
  c.height = isCloud ? 64 : 96;
  const gctx = c.getContext('2d');
  if (!gctx) {
    spriteCache[key] = null;
    return null;
  }

  const stampLobe = (cx: number, cy: number, r: number, innerCol: string, midCol: string, outerCol: string) => {
    const g = gctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
    g.addColorStop(0, innerCol);
    g.addColorStop(0.55, midCol);
    g.addColorStop(1, outerCol);
    gctx.fillStyle = g;
    gctx.beginPath();
    gctx.arc(cx, cy, r, 0, Math.PI * 2);
    gctx.fill();
  };

  if (key === 'blast_dust') {
    // Organic gritty earthy shock-dust cloud (multi-lobed cauliflower profile, hugs mud surface)
    stampLobe(34, 54, 28, 'rgba(92, 78, 62, 0.72)', 'rgba(84, 72, 58, 0.36)', 'rgba(72, 62, 50, 0)');
    stampLobe(60, 52, 30, 'rgba(84, 72, 58, 0.74)', 'rgba(76, 65, 52, 0.38)', 'rgba(66, 56, 46, 0)');
    stampLobe(47, 40, 26, 'rgba(104, 90, 74, 0.56)', 'rgba(86, 74, 60, 0.24)', 'rgba(70, 60, 50, 0)');
  } else if (key === 'blast_smoke') {
    // Dense turbulent soot-black Defilade-style ordnance smoke puff (multi-lobed volumetric silhouette)
    stampLobe(48, 52, 34, 'rgba(16, 14, 13, 0.96)', 'rgba(28, 25, 23, 0.72)', 'rgba(40, 36, 33, 0)');
    stampLobe(35, 42, 26, 'rgba(22, 19, 18, 0.88)', 'rgba(36, 32, 29, 0.54)', 'rgba(46, 42, 38, 0)');
    stampLobe(60, 40, 27, 'rgba(20, 17, 16, 0.9)', 'rgba(34, 30, 28, 0.56)', 'rgba(44, 40, 36, 0)');
    stampLobe(48, 30, 24, 'rgba(34, 30, 27, 0.78)', 'rgba(48, 43, 39, 0.38)', 'rgba(54, 48, 44, 0)');
  } else if (key === 'cloud_dark' || key === 'cloud_mid') {
    gctx.save();
    gctx.translate(80, 32);
    gctx.scale(2.5, 1);
    const g = gctx.createRadialGradient(0, 0, 4, 0, 0, 31);
    if (key === 'cloud_dark') {
      g.addColorStop(0, 'rgba(18, 22, 27, 0.32)');
      g.addColorStop(0.55, 'rgba(24, 28, 34, 0.14)');
      g.addColorStop(1, 'rgba(22, 26, 32, 0)');
    } else {
      g.addColorStop(0, 'rgba(58, 62, 70, 0.22)');
      g.addColorStop(0.55, 'rgba(42, 46, 52, 0.08)');
      g.addColorStop(1, 'rgba(32, 36, 42, 0)');
    }
    gctx.fillStyle = g;
    gctx.beginPath();
    gctx.arc(0, 0, 31, 0, Math.PI * 2);
    gctx.fill();
    gctx.restore();
  } else if (key === 'smoke_dark' || key === 'smoke_light') {
    if (key === 'smoke_dark') {
      stampLobe(48, 52, 34, 'rgba(36, 35, 36, 0.88)', 'rgba(42, 42, 44, 0.44)', 'rgba(42, 42, 44, 0)');
      stampLobe(37, 41, 24, 'rgba(44, 43, 44, 0.68)', 'rgba(46, 46, 48, 0.28)', 'rgba(44, 44, 46, 0)');
      stampLobe(60, 42, 24, 'rgba(40, 39, 40, 0.68)', 'rgba(44, 44, 46, 0.28)', 'rgba(44, 44, 46, 0)');
    } else {
      const g = gctx.createRadialGradient(48, 48, 6, 48, 48, 47);
      g.addColorStop(0, 'rgba(202, 208, 214, 0.9)');
      g.addColorStop(0.55, 'rgba(182, 188, 194, 0.38)');
      g.addColorStop(1, 'rgba(182, 188, 194, 0)');
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, 96, 96);
    }
  } else if (key === 'glow_amber') {
    const g = gctx.createRadialGradient(48, 48, 2, 48, 48, 47);
    g.addColorStop(0, 'rgba(255, 194, 98, 0.92)');
    g.addColorStop(0.35, 'rgba(255, 152, 58, 0.42)');
    g.addColorStop(1, 'rgba(255, 130, 42, 0)');
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 96, 96);
  } else {
    const g = gctx.createRadialGradient(48, 48, 4, 48, 48, 47);
    g.addColorStop(0, 'rgba(255, 228, 158, 0.85)');
    g.addColorStop(0.42, 'rgba(255, 196, 108, 0.28)');
    g.addColorStop(1, 'rgba(255, 178, 86, 0)');
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 96, 96);
  }

  spriteCache[key] = c;
  return c;
}

let gradientCache = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasGradient>>();

/**
 * Reuses CanvasGradient instances per context/key so static & quantized gradients
 * never allocate hundreds of per-frame gradient objects.
 */
export function getCachedLinearGradient(
  ctx: CanvasRenderingContext2D,
  key: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  stops: Array<[number, string]>
): CanvasGradient {
  let map = gradientCache.get(ctx);
  if (!map) {
    map = new Map();
    gradientCache.set(ctx, map);
  }
  const hit = map.get(key);
  if (hit) return hit;
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (let i = 0; i < stops.length; i++) {
    g.addColorStop(stops[i][0], stops[i][1]);
  }
  if (map.size >= 96) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, g);
  return g;
}

export function getCachedRadialGradient(
  ctx: CanvasRenderingContext2D,
  key: string,
  x0: number,
  y0: number,
  r0: number,
  x1: number,
  y1: number,
  r1: number,
  stops: Array<[number, string]>
): CanvasGradient {
  let map = gradientCache.get(ctx);
  if (!map) {
    map = new Map();
    gradientCache.set(ctx, map);
  }
  const hit = map.get(key);
  if (hit) return hit;
  const g = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
  for (let i = 0; i < stops.length; i++) {
    g.addColorStop(stops[i][0], stops[i][1]);
  }
  if (map.size >= 96) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, g);
  return g;
}
