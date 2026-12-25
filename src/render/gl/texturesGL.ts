import { getSoftSprite, type HybridTextureKey, type SoftSpriteKey } from '../textures';

export interface AtlasUV {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  w: number;
  h: number;
}

const TILE_KEYS: HybridTextureKey[] = ['mud', 'masonry', 'armor', 'timber'];
const TILE_SIZE = 256;

const TILE_URLS: Partial<Record<HybridTextureKey, string>> = {
  mud: 'textures/mud_strata.jpg',
  masonry: 'textures/weathered_masonry.jpg',
  armor: 'textures/armor_plate.jpg',
};

const SPRITE_KEYS: SoftSpriteKey[] = [
  'cloud_dark',
  'cloud_mid',
  'smoke_dark',
  'smoke_light',
  'blast_smoke',
  'blast_dust',
  'glow_amber',
  'glow_warm',
];

function seededRand(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildProceduralTile(key: HybridTextureKey): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TILE_SIZE;
  c.height = TILE_SIZE;
  const tctx = c.getContext('2d')!;
  if (key === 'mud') {
    tctx.fillStyle = '#2d241c';
    tctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let b = 0; b < 18; b++) {
      const y = b * 14 + seededRand(b * 3) * 5;
      const h = 6 + seededRand(b * 7) * 10;
      tctx.fillStyle = b % 2 === 0 ? 'rgba(20, 15, 11, 0.34)' : 'rgba(68, 54, 41, 0.22)';
      tctx.fillRect(0, y, TILE_SIZE, h);
    }
    for (let i = 0; i < 240; i++) {
      const x = seededRand(i * 11 + 1) * TILE_SIZE;
      const y = seededRand(i * 13 + 2) * TILE_SIZE;
      const rx = 2 + seededRand(i * 17) * 6;
      const ry = 0.8 + seededRand(i * 19) * 2.5;
      tctx.fillStyle = i % 3 === 0 ? 'rgba(14, 10, 7, 0.28)' : 'rgba(86, 68, 52, 0.18)';
      tctx.beginPath();
      tctx.ellipse(x, y, rx, ry, seededRand(i) * 0.4, 0, Math.PI * 2);
      tctx.fill();
    }
  } else if (key === 'masonry') {
    tctx.fillStyle = '#3f3b38';
    tctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let row = 0; row < 16; row++) {
      const y = row * 16;
      const off = row % 2 === 0 ? 0 : 16;
      tctx.fillStyle = 'rgba(22, 20, 19, 0.32)';
      tctx.fillRect(0, y, TILE_SIZE, 1.5);
      for (let col = -1; col < 9; col++) {
        const bx = col * 32 + off;
        const tone = Math.round(52 + seededRand(row * 17 + col * 7) * 20);
        tctx.fillStyle = `rgba(${tone}, ${tone - 3}, ${tone - 6}, 0.32)`;
        tctx.fillRect(bx + 1, y + 2, 30, 13);
      }
    }
  } else if (key === 'timber') {
    tctx.fillStyle = '#3e3023';
    tctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let p = 0; p < 8; p++) {
      const py = p * 32;
      const shade = Math.round(52 + seededRand(p * 17) * 18);
      tctx.fillStyle = `rgb(${shade + 8}, ${shade - 4}, ${shade - 16})`;
      tctx.fillRect(0, py + 1, TILE_SIZE, 30);
      for (let g = 0; g < 16; g++) {
        const gy = py + 2 + g * 1.85;
        tctx.fillStyle = g % 2 === 0 ? 'rgba(20, 14, 10, 0.22)' : 'rgba(130, 102, 74, 0.14)';
        tctx.fillRect(0, gy, TILE_SIZE, 0.9);
      }
      tctx.fillStyle = 'rgba(14, 10, 7, 0.65)';
      tctx.fillRect(0, py, TILE_SIZE, 1.5);
    }
  } else {
    tctx.fillStyle = '#5c605e';
    tctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let i = 0; i < 120; i++) {
      const y = seededRand(i * 5) * TILE_SIZE;
      tctx.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 18, 18, 0.09)';
      tctx.fillRect(0, y, TILE_SIZE, 1 + seededRand(i * 9) * 1.5);
    }
  }
  return c;
}

/**
 * Manages GPU textures for the WebGL2 renderer:
 * - One compact 512x256 RGBA atlas containing all 8 soft radial sprites (clouds, smoke, dust, glows)
 * - Four power-of-two 256x256 REPEAT-tiled material textures (mud, masonry, armor, timber)
 * Safe under mobile texture limits (max 512px) and rebuilds cleanly after webglcontextrestored.
 */
export class GLTextureManager {
  public atlasTex: WebGLTexture | null = null;
  public atlasUVs = new Map<SoftSpriteKey, AtlasUV>();
  private tileTextures: Partial<Record<HybridTextureKey, WebGLTexture>> = {};
  private tileImages: Partial<Record<HybridTextureKey, HTMLImageElement>> = {};
  private loadStarted = false;
  private gl: WebGL2RenderingContext | null = null;

  public init(gl: WebGL2RenderingContext): void {
    this.gl = gl;
    this.atlasTex = null;
    this.tileTextures = {};
    this.atlasUVs.clear();

    this.buildSpriteAtlas(gl);
    for (const key of TILE_KEYS) {
      const img = this.tileImages[key];
      if (img && img.complete && img.naturalWidth > 0) {
        this.uploadTile(gl, key, img);
      } else {
        this.uploadTile(gl, key, buildProceduralTile(key));
      }
    }
    this.kickOffImageLoads();
  }

  public getTileTexture(key: HybridTextureKey): WebGLTexture | null {
    return this.tileTextures[key] ?? null;
  }

  public getTileWorldSize(): number {
    return TILE_SIZE;
  }

  private kickOffImageLoads(): void {
    if (this.loadStarted || typeof Image === 'undefined') return;
    this.loadStarted = true;
    for (const key of TILE_KEYS) {
      const url = TILE_URLS[key];
      if (!url) continue;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.tileImages[key] = img;
        if (this.gl && !this.gl.isContextLost()) {
          this.uploadTile(this.gl, key, img);
        }
      };
      img.onerror = () => {
        // Keep procedural tile quietly
      };
      img.src = url;
    }
  }

  private uploadTile(
    gl: WebGL2RenderingContext,
    key: HybridTextureKey,
    src: HTMLCanvasElement | HTMLImageElement
  ): void {
    const baked = document.createElement('canvas');
    baked.width = TILE_SIZE;
    baked.height = TILE_SIZE;
    const bctx = baked.getContext('2d');
    if (bctx) {
      bctx.imageSmoothingEnabled = true;
      bctx.drawImage(src, 0, 0, TILE_SIZE, TILE_SIZE);
    }

    const existing = this.tileTextures[key];
    const tex = existing ?? gl.createTexture();
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, baked);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.tileTextures[key] = tex;
  }

  private buildSpriteAtlas(gl: WebGL2RenderingContext): void {
    const atlasW = 512;
    const atlasH = 256;
    const canvas = document.createElement('canvas');
    canvas.width = atlasW;
    canvas.height = atlasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, atlasW, atlasH);

    // Pack clouds in top row (160x64 each), 6 square 96x96 sprites across remaining space (<= 512x256!)
    const pad = 2;
    const placements: Partial<Record<SoftSpriteKey, [number, number, number, number]>> = {
      cloud_dark: [pad, pad, 160, 64],
      cloud_mid: [168, pad, 160, 64],
      smoke_dark: [pad, 72, 96, 96],
      smoke_light: [102, 72, 96, 96],
      blast_smoke: [202, 72, 96, 96],
      blast_dust: [302, 72, 96, 96],
      glow_amber: [402, 72, 96, 96],
      glow_warm: [336, 2, 64, 64],
    };

    for (const key of SPRITE_KEYS) {
      const slot = placements[key];
      const spr = getSoftSprite(key);
      if (!slot || !spr) continue;
      const [x, y, w, h] = slot;
      ctx.drawImage(spr, x, y, w, h);
      this.atlasUVs.set(key, {
        u0: (x + 0.5) / atlasW,
        v0: (y + 0.5) / atlasH,
        u1: (x + w - 0.5) / atlasW,
        v1: (y + h - 0.5) / atlasH,
        w,
        h,
      });
    }

    const tex = gl.createTexture();
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.atlasTex = tex;
  }

  public dispose(gl: WebGL2RenderingContext | null): void {
    if (gl && !gl.isContextLost()) {
      if (this.atlasTex) gl.deleteTexture(this.atlasTex);
      for (const k of TILE_KEYS) {
        const t = this.tileTextures[k];
        if (t) gl.deleteTexture(t);
      }
    }
    this.atlasTex = null;
    this.tileTextures = {};
    this.atlasUVs.clear();
    this.gl = null;
  }
}
