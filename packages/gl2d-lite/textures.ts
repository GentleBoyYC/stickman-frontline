import type { UVRect } from './batcher';

export interface SpritePackEntry {
  key: string;
  source: HTMLCanvasElement | HTMLImageElement;
  width?: number;
  height?: number;
}

export interface TileLoadOptions {
  url: string;
  size?: number;
  fallback?: () => HTMLCanvasElement | null;
  nearest?: boolean;
}

export interface AtlasEntry extends UVRect {
  width: number;
  height: number;
}

/**
 * Game-agnostic WebGL2 texture atlas and repeating-tile manager.
 * Packs arbitrary canvas/image sprites into a single compact texture using
 * shelf packing (<= maxAtlasSize for broad mobile GPU compatibility) and
 * manages async image upgrades with automatic procedural fallbacks and
 * webglcontextrestored rebuild support.
 */
export class GLTextureStore {
  public atlasTex: WebGLTexture | null = null;
  public readonly atlasEntries = new Map<string, AtlasEntry>();
  private tileTextures = new Map<string, WebGLTexture>();
  private tileConfigs = new Map<string, TileLoadOptions>();
  private loadedImages = new Map<string, HTMLImageElement>();
  private gl: WebGL2RenderingContext | null = null;

  public attach(gl: WebGL2RenderingContext): void {
    this.gl = gl;
    // Re-upload any registered tiles on fresh context / context restore
    for (const [key, opts] of this.tileConfigs.entries()) {
      const img = this.loadedImages.get(key);
      if (img && img.complete && img.naturalWidth > 0) {
        this.uploadTile(gl, key, img, opts.size ?? 256, Boolean(opts.nearest));
      } else if (opts.fallback) {
        const fb = opts.fallback();
        if (fb) this.uploadTile(gl, key, fb, opts.size ?? 256, Boolean(opts.nearest));
      }
    }
  }

  /**
   * Registers a repeating power-of-two material tile texture.
   * Immediately uploads `fallback()` if provided, then upgrades seamlessly when `url` loads.
   */
  public registerTile(key: string, opts: TileLoadOptions): void {
    this.tileConfigs.set(key, opts);
    if (this.gl && !this.gl.isContextLost()) {
      const cachedImg = this.loadedImages.get(key);
      if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
        this.uploadTile(this.gl, key, cachedImg, opts.size ?? 256, Boolean(opts.nearest));
        return;
      }
      if (opts.fallback) {
        const fb = opts.fallback();
        if (fb) this.uploadTile(this.gl, key, fb, opts.size ?? 256, Boolean(opts.nearest));
      }
    }
    if (!opts.url || typeof Image === 'undefined' || this.loadedImages.has(key)) return;
    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      this.loadedImages.set(key, img);
      if (this.gl && !this.gl.isContextLost()) {
        this.uploadTile(this.gl, key, img, opts.size ?? 256, Boolean(opts.nearest));
      }
    };
    img.onerror = () => {
      // Keep procedural fallback quietly if image fails to load
    };
    img.src = opts.url;
  }

  public getTile(key: string): WebGLTexture | null {
    return this.tileTextures.get(key) ?? null;
  }

  /**
   * Shelf-packs an array of sprite sources into a single WebGL2 RGBA texture atlas.
   */
  public packAtlas(
    entries: SpritePackEntry[],
    maxWidth = 1024,
    padding = 2,
    nearest = false
  ): WebGLTexture | null {
    const gl = this.gl;
    if (!gl || gl.isContextLost() || typeof document === 'undefined' || entries.length === 0) {
      return null;
    }

    const sorted = entries
      .map((e) => {
        const w = Math.max(1, Math.round(e.width ?? (e.source instanceof HTMLImageElement ? e.source.naturalWidth || e.source.width : e.source.width)));
        const h = Math.max(1, Math.round(e.height ?? (e.source instanceof HTMLImageElement ? e.source.naturalHeight || e.source.height : e.source.height)));
        return { key: e.key, source: e.source, w, h };
      })
      .sort((a, b) => b.h - a.h);

    const safeMaxW = Math.max(64, Math.min(2048, maxWidth));
    let cursorX = padding;
    let cursorY = padding;
    let rowH = 0;
    let usedW = 0;
    const placements: Array<{ key: string; source: HTMLCanvasElement | HTMLImageElement; x: number; y: number; w: number; h: number }> = [];

    for (const item of sorted) {
      if (cursorX + item.w + padding > safeMaxW && cursorX > padding) {
        cursorX = padding;
        cursorY += rowH + padding;
        rowH = 0;
      }
      placements.push({ key: item.key, source: item.source, x: cursorX, y: cursorY, w: item.w, h: item.h });
      cursorX += item.w + padding;
      if (cursorX > usedW) usedW = cursorX;
      if (item.h > rowH) rowH = item.h;
    }

    const atlasW = nextPow2(Math.max(16, usedW));
    const atlasH = nextPow2(Math.max(16, cursorY + rowH + padding));
    const canvas = document.createElement('canvas');
    canvas.width = atlasW;
    canvas.height = atlasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, atlasW, atlasH);

    this.atlasEntries.clear();
    for (const p of placements) {
      ctx.drawImage(p.source, p.x, p.y, p.w, p.h);
      this.atlasEntries.set(p.key, {
        u0: (p.x + 0.5) / atlasW,
        v0: (p.y + 0.5) / atlasH,
        u1: (p.x + p.w - 0.5) / atlasW,
        v1: (p.y + p.h - 0.5) / atlasH,
        width: p.w,
        height: p.h,
      });
    }

    if (this.atlasTex) gl.deleteTexture(this.atlasTex);
    const tex = gl.createTexture();
    if (!tex) return null;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const filter = nearest ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.atlasTex = tex;
    return tex;
  }

  public getSprite(key: string): AtlasEntry | undefined {
    return this.atlasEntries.get(key);
  }

  private uploadTile(
    gl: WebGL2RenderingContext,
    key: string,
    src: HTMLCanvasElement | HTMLImageElement,
    size: number,
    nearest: boolean
  ): void {
    const baked = document.createElement('canvas');
    baked.width = size;
    baked.height = size;
    const bctx = baked.getContext('2d');
    if (bctx) {
      bctx.imageSmoothingEnabled = !nearest;
      bctx.drawImage(src, 0, 0, size, size);
    }

    const prev = this.tileTextures.get(key);
    const tex = prev ?? gl.createTexture();
    if (!tex) return;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, baked);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (nearest) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.tileTextures.set(key, tex);
  }

  public dispose(): void {
    const gl = this.gl;
    if (gl && !gl.isContextLost()) {
      if (this.atlasTex) gl.deleteTexture(this.atlasTex);
      for (const tex of this.tileTextures.values()) gl.deleteTexture(tex);
    }
    this.atlasTex = null;
    this.tileTextures.clear();
    this.atlasEntries.clear();
    this.gl = null;
  }
}

function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}
