import { parseColor } from './colorUtil';
import {
  COLOR_FRAG_SRC,
  COLOR_VERT_SRC,
  POSTFX_FRAG_SRC,
  POSTFX_VERT_SRC,
  SPRITE_FRAG_SRC,
  SPRITE_VERT_SRC,
  createProgram,
} from './shaders';

export interface UVRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

const MAX_COLOR_VERTS = 48000;
const COLOR_STRIDE = 6; // x, y, r, g, b, a
const MAX_SPRITE_QUADS = 8192;
const SPRITE_STRIDE = 8; // x, y, u, v, r, g, b, a

export type BlendMode = 'alpha' | 'additive';

export interface PostFxParams {
  time: number;
  width: number;
  height: number;
  vignetteRgb: readonly [number, number, number];
  vignetteAlpha: number;
  suppression: number;
  grainAlpha: number;
  flashRgb: readonly [number, number, number];
  flashAlpha: number;
  bloodAlpha: number;
  collapseAlpha: number;
  fadeOutAlpha: number;
  shockCount?: number;
  shockwaves?: Float32Array; // 4 * vec4(screenU, screenV, radiusHNorm, strength)
  lightCount?: number;
  lights?: Float32Array; // 8 * vec4(screenU, screenV, radiusHNorm, intensity)
  lightColors?: Float32Array; // 8 * vec3(r, g, b)
}

/**
 * Zero-allocation WebGL2 2D batch renderer (gl2d-lite core).
 * Pre-allocates Float32Array vertex buffers and streams via bufferSubData to avoid
 * per-frame GC spikes and mobile GPU pipeline stalls. Supports optional offscreen
 * scene FBO for single-pass shockwave refraction & multi-point dynamic lighting.
 */
export class GLBatcher2D {
  private gl: WebGL2RenderingContext;
  private colorProg: WebGLProgram;
  private spriteProg: WebGLProgram;
  private postProg: WebGLProgram;

  private colorVao: WebGLVertexArrayObject;
  private colorVbo: WebGLBuffer;
  private colorBuf = new Float32Array(MAX_COLOR_VERTS * COLOR_STRIDE);
  private colorCount = 0;
  private uColorView: WebGLUniformLocation | null;

  private spriteVao: WebGLVertexArrayObject;
  private spriteVbo: WebGLBuffer;
  private spriteIbo: WebGLBuffer;
  private spriteBuf = new Float32Array(MAX_SPRITE_QUADS * 4 * SPRITE_STRIDE);
  private spriteQuadCount = 0;
  private uSpriteView: WebGLUniformLocation | null;
  private uSpriteTex: WebGLUniformLocation | null;

  private postVao: WebGLVertexArrayObject;
  private uPostHasScene: WebGLUniformLocation | null;
  private uPostSceneTex: WebGLUniformLocation | null;
  private uPostRes: WebGLUniformLocation | null;
  private uPostTime: WebGLUniformLocation | null;
  private uPostVig: WebGLUniformLocation | null;
  private uPostSupp: WebGLUniformLocation | null;
  private uPostGrain: WebGLUniformLocation | null;
  private uPostFlash: WebGLUniformLocation | null;
  private uPostBlood: WebGLUniformLocation | null;
  private uPostCollapse: WebGLUniformLocation | null;
  private uPostFadeOut: WebGLUniformLocation | null;
  private uPostShockCount: WebGLUniformLocation | null;
  private uPostShocks: WebGLUniformLocation | null;
  private uPostLightCount: WebGLUniformLocation | null;
  private uPostLights: WebGLUniformLocation | null;
  private uPostLightColors: WebGLUniformLocation | null;

  private sceneFbo: WebGLFramebuffer | null = null;
  private sceneTex: WebGLTexture | null = null;
  private sceneW = 0;
  private sceneH = 0;
  private usingSceneFbo = false;

  private activeMode: 'none' | 'color' | 'sprite' = 'none';
  private activeTex: WebGLTexture | null = null;
  private activeBlend: BlendMode = 'alpha';
  private viewLeft = 0;
  private viewTop = 0;
  private viewW = 1280;
  private viewH = 720;
  private drawCalls = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.colorProg = createProgram(gl, COLOR_VERT_SRC, COLOR_FRAG_SRC);
    this.spriteProg = createProgram(gl, SPRITE_VERT_SRC, SPRITE_FRAG_SRC);
    this.postProg = createProgram(gl, POSTFX_VERT_SRC, POSTFX_FRAG_SRC);

    this.uColorView = gl.getUniformLocation(this.colorProg, 'u_view');
    this.uSpriteView = gl.getUniformLocation(this.spriteProg, 'u_view');
    this.uSpriteTex = gl.getUniformLocation(this.spriteProg, 'u_tex');

    this.uPostHasScene = gl.getUniformLocation(this.postProg, 'u_hasSceneTex');
    this.uPostSceneTex = gl.getUniformLocation(this.postProg, 'u_sceneTex');
    this.uPostRes = gl.getUniformLocation(this.postProg, 'u_res');
    this.uPostTime = gl.getUniformLocation(this.postProg, 'u_time');
    this.uPostVig = gl.getUniformLocation(this.postProg, 'u_vignette');
    this.uPostSupp = gl.getUniformLocation(this.postProg, 'u_suppression');
    this.uPostGrain = gl.getUniformLocation(this.postProg, 'u_grainAlpha');
    this.uPostFlash = gl.getUniformLocation(this.postProg, 'u_flash');
    this.uPostBlood = gl.getUniformLocation(this.postProg, 'u_bloodAlpha');
    this.uPostCollapse = gl.getUniformLocation(this.postProg, 'u_collapseAlpha');
    this.uPostFadeOut = gl.getUniformLocation(this.postProg, 'u_fadeOutAlpha');
    this.uPostShockCount = gl.getUniformLocation(this.postProg, 'u_shockCount');
    this.uPostShocks = gl.getUniformLocation(this.postProg, 'u_shockwaves');
    this.uPostLightCount = gl.getUniformLocation(this.postProg, 'u_lightCount');
    this.uPostLights = gl.getUniformLocation(this.postProg, 'u_lights');
    this.uPostLightColors = gl.getUniformLocation(this.postProg, 'u_lightColors');

    const cVao = gl.createVertexArray();
    const cVbo = gl.createBuffer();
    if (!cVao || !cVbo) throw new Error('WebGL2 color buffer init failed');
    this.colorVao = cVao;
    this.colorVbo = cVbo;
    gl.bindVertexArray(this.colorVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.colorBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, COLOR_STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, COLOR_STRIDE * 4, 8);
    gl.bindVertexArray(null);

    const sVao = gl.createVertexArray();
    const sVbo = gl.createBuffer();
    const sIbo = gl.createBuffer();
    if (!sVao || !sVbo || !sIbo) throw new Error('WebGL2 sprite buffer init failed');
    this.spriteVao = sVao;
    this.spriteVbo = sVbo;
    this.spriteIbo = sIbo;
    const indices = new Uint16Array(MAX_SPRITE_QUADS * 6);
    for (let i = 0; i < MAX_SPRITE_QUADS; i++) {
      const v = i * 4;
      const idx = i * 6;
      indices[idx] = v;
      indices[idx + 1] = v + 1;
      indices[idx + 2] = v + 2;
      indices[idx + 3] = v;
      indices[idx + 4] = v + 2;
      indices[idx + 5] = v + 3;
    }
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteVbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.spriteBuf.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.spriteIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, SPRITE_STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, SPRITE_STRIDE * 4, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SPRITE_STRIDE * 4, 16);
    gl.bindVertexArray(null);

    const pVao = gl.createVertexArray();
    if (!pVao) throw new Error('WebGL2 postFx VAO init failed');
    this.postVao = pVao;
  }

  private ensureSceneFbo(pixelW: number, pixelH: number): boolean {
    const gl = this.gl;
    if (pixelW < 2 || pixelH < 2) return false;
    if (this.sceneFbo && this.sceneTex && this.sceneW === pixelW && this.sceneH === pixelH) {
      return true;
    }
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) return false;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, pixelW, pixelH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!ok) {
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
      this.sceneTex = null;
      this.sceneFbo = null;
      this.sceneW = 0;
      this.sceneH = 0;
      return false;
    }
    this.sceneTex = tex;
    this.sceneFbo = fbo;
    this.sceneW = pixelW;
    this.sceneH = pixelH;
    return true;
  }

  public beginFrame(pixelW: number, pixelH: number, useSceneFbo = false): void {
    const gl = this.gl;
    this.usingSceneFbo = useSceneFbo && this.ensureSceneFbo(pixelW, pixelH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.usingSceneFbo ? this.sceneFbo : null);
    gl.viewport(0, 0, pixelW, pixelH);
    gl.clearColor(0.05, 0.067, 0.078, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    this.setBlendInternal('alpha');
    this.colorCount = 0;
    this.spriteQuadCount = 0;
    this.activeMode = 'none';
    this.activeTex = null;
    this.drawCalls = 0;
  }

  public setView(left: number, top: number, width: number, height: number): void {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    if (
      this.viewLeft === left &&
      this.viewTop === top &&
      this.viewW === safeW &&
      this.viewH === safeH
    ) {
      return;
    }
    this.flush();
    this.viewLeft = left;
    this.viewTop = top;
    this.viewW = safeW;
    this.viewH = safeH;
  }

  public setBlend(mode: BlendMode): void {
    if (this.activeBlend === mode) return;
    this.flush();
    this.setBlendInternal(mode);
  }

  private setBlendInternal(mode: BlendMode): void {
    this.activeBlend = mode;
    if (mode === 'additive') {
      this.gl.blendFunc(this.gl.ONE, this.gl.ONE);
    } else {
      this.gl.blendFunc(this.gl.ONE, this.gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  public getDrawCalls(): number {
    return this.drawCalls;
  }

  public flush(): void {
    if (this.colorCount > 0) this.flushColor();
    if (this.spriteQuadCount > 0) this.flushSprites();
  }

  private ensureColorSpace(vertsNeeded: number): void {
    if (this.activeMode === 'sprite') this.flushSprites();
    if (this.colorCount + vertsNeeded > MAX_COLOR_VERTS) this.flushColor();
    this.activeMode = 'color';
  }

  private ensureSpriteSpace(tex: WebGLTexture): void {
    if (this.activeMode === 'color') this.flushColor();
    if (this.activeTex && this.activeTex !== tex) this.flushSprites();
    if (this.spriteQuadCount >= MAX_SPRITE_QUADS) this.flushSprites();
    this.activeMode = 'sprite';
    this.activeTex = tex;
  }

  private flushColor(): void {
    if (this.colorCount === 0) return;
    const gl = this.gl;
    gl.useProgram(this.colorProg);
    gl.uniform4f(this.uColorView, this.viewLeft, this.viewTop, 2 / this.viewW, -2 / this.viewH);
    gl.bindVertexArray(this.colorVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colorVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.colorBuf.subarray(0, this.colorCount * COLOR_STRIDE));
    gl.drawArrays(gl.TRIANGLES, 0, this.colorCount);
    this.colorCount = 0;
    this.drawCalls++;
  }

  private flushSprites(): void {
    if (this.spriteQuadCount === 0 || !this.activeTex) return;
    const gl = this.gl;
    gl.useProgram(this.spriteProg);
    gl.uniform4f(this.uSpriteView, this.viewLeft, this.viewTop, 2 / this.viewW, -2 / this.viewH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.activeTex);
    gl.uniform1i(this.uSpriteTex, 0);
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.spriteBuf.subarray(0, this.spriteQuadCount * 4 * SPRITE_STRIDE));
    gl.drawElements(gl.TRIANGLES, this.spriteQuadCount * 6, gl.UNSIGNED_SHORT, 0);
    this.spriteQuadCount = 0;
    this.drawCalls++;
  }

  private pushColorVert(x: number, y: number, r: number, g: number, b: number, a: number): void {
    const o = this.colorCount * COLOR_STRIDE;
    const buf = this.colorBuf;
    buf[o] = x; buf[o + 1] = y; buf[o + 2] = r; buf[o + 3] = g; buf[o + 4] = b; buf[o + 5] = a;
    this.colorCount++;
  }

  public fillTriRGBA(
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number,
    r: number, g: number, b: number, a: number
  ): void {
    if (a <= 0.002) return;
    this.ensureColorSpace(3);
    this.pushColorVert(x0, y0, r, g, b, a);
    this.pushColorVert(x1, y1, r, g, b, a);
    this.pushColorVert(x2, y2, r, g, b, a);
  }

  public fillQuadRGBA(
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
    r: number, g: number, b: number, a: number
  ): void {
    if (a <= 0.002) return;
    this.ensureColorSpace(6);
    this.pushColorVert(x0, y0, r, g, b, a);
    this.pushColorVert(x1, y1, r, g, b, a);
    this.pushColorVert(x2, y2, r, g, b, a);
    this.pushColorVert(x0, y0, r, g, b, a);
    this.pushColorVert(x2, y2, r, g, b, a);
    this.pushColorVert(x3, y3, r, g, b, a);
  }

  public fillGradQuad(
    x0: number, y0: number, c0: readonly [number, number, number, number],
    x1: number, y1: number, c1: readonly [number, number, number, number],
    x2: number, y2: number, c2: readonly [number, number, number, number],
    x3: number, y3: number, c3: readonly [number, number, number, number]
  ): void {
    this.ensureColorSpace(6);
    this.pushColorVert(x0, y0, c0[0], c0[1], c0[2], c0[3]);
    this.pushColorVert(x1, y1, c1[0], c1[1], c1[2], c1[3]);
    this.pushColorVert(x2, y2, c2[0], c2[1], c2[2], c2[3]);
    this.pushColorVert(x0, y0, c0[0], c0[1], c0[2], c0[3]);
    this.pushColorVert(x2, y2, c2[0], c2[1], c2[2], c2[3]);
    this.pushColorVert(x3, y3, c3[0], c3[1], c3[2], c3[3]);
  }

  public fillRect(x: number, y: number, w: number, h: number, css: string, alpha = 1): void {
    const c = parseColor(css);
    this.fillQuadRGBA(x, y, x + w, y, x + w, y + h, x, y + h, c[0], c[1], c[2], c[3] * alpha);
  }

  public fillRectRGBA(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a: number): void {
    this.fillQuadRGBA(x, y, x + w, y, x + w, y + h, x, y + h, r, g, b, a);
  }

  public fillRotatedRect(cx: number, cy: number, w: number, h: number, angle: number, css: string, alpha = 1): void {
    const c = parseColor(css);
    const a = c[3] * alpha;
    if (a <= 0.002) return;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const rx = cos * w * 0.5;
    const ry = sin * w * 0.5;
    const ux = -sin * h * 0.5;
    const uy = cos * h * 0.5;
    this.fillQuadRGBA(
      cx - rx - ux, cy - ry - uy, cx + rx - ux, cy + ry - uy,
      cx + rx + ux, cy + ry + uy, cx - rx + ux, cy - ry + uy,
      c[0], c[1], c[2], a
    );
  }

  public fillVerticalGradientRect(x: number, y: number, w: number, h: number, stops: Array<[number, string]>, alphaMul = 1): void {
    if (stops.length < 2) return;
    for (let i = 0; i < stops.length - 1; i++) {
      const c0 = parseColor(stops[i][1]);
      const c1 = parseColor(stops[i + 1][1]);
      const y0 = y + h * stops[i][0];
      const y1 = y + h * stops[i + 1][0];
      const top: [number, number, number, number] = [c0[0], c0[1], c0[2], c0[3] * alphaMul];
      const bot: [number, number, number, number] = [c1[0], c1[1], c1[2], c1[3] * alphaMul];
      this.fillGradQuad(x, y0, top, x + w, y0, top, x + w, y1, bot, x, y1, bot);
    }
  }

  public strokeLine(x0: number, y0: number, x1: number, y1: number, width: number, css: string, alpha = 1): void {
    const c = parseColor(css);
    this.strokeLineRGBA(x0, y0, x1, y1, width, c[0], c[1], c[2], c[3] * alpha);
  }

  public strokeLineRGBA(
    x0: number, y0: number, x1: number, y1: number, width: number,
    r: number, g: number, b: number, a: number
  ): void {
    if (a <= 0.002 || width <= 0.05) return;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy);
    if (len < 0.001) return;
    const hw = width * 0.5;
    const nx = (-dy / len) * hw;
    const ny = (dx / len) * hw;
    this.fillQuadRGBA(x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny, r, g, b, a);
  }

  public fillCapsule(x0: number, y0: number, x1: number, y1: number, width: number, css: string, alpha = 1): void {
    const c = parseColor(css);
    const a = c[3] * alpha;
    if (a <= 0.002) return;
    this.strokeLineRGBA(x0, y0, x1, y1, width, c[0], c[1], c[2], a);
    const r = width * 0.5;
    if (r >= 1.2) {
      this.fillCircleRGBA(x0, y0, r, c[0], c[1], c[2], a, 6);
      this.fillCircleRGBA(x1, y1, r, c[0], c[1], c[2], a, 6);
    }
  }

  public fillCircle(cx: number, cy: number, radius: number, css: string, alpha = 1, segments = 12): void {
    const c = parseColor(css);
    this.fillCircleRGBA(cx, cy, radius, c[0], c[1], c[2], c[3] * alpha, segments);
  }

  public fillCircleRGBA(cx: number, cy: number, radius: number, r: number, g: number, b: number, a: number, segments = 12): void {
    if (a <= 0.002 || radius <= 0.1) return;
    this.fillEllipseRGBA(cx, cy, radius, radius, 0, r, g, b, a, segments);
  }

  public fillEllipse(cx: number, cy: number, rx: number, ry: number, rot: number, css: string, alpha = 1, segments = 12): void {
    const c = parseColor(css);
    this.fillEllipseRGBA(cx, cy, rx, ry, rot, c[0], c[1], c[2], c[3] * alpha, segments);
  }

  public fillEllipseRGBA(
    cx: number, cy: number, rx: number, ry: number, rot: number,
    r: number, g: number, b: number, a: number, segments = 12
  ): void {
    if (a <= 0.002 || rx <= 0.05 || ry <= 0.05) return;
    const seg = Math.max(5, segments);
    this.ensureColorSpace(seg * 3);
    const cosR = rot === 0 ? 1 : Math.cos(rot);
    const sinR = rot === 0 ? 0 : Math.sin(rot);
    const step = (Math.PI * 2) / seg;
    let prevX = cx + rx * cosR;
    let prevY = cy + rx * sinR;
    for (let i = 1; i <= seg; i++) {
      const ang = i * step;
      const lx = Math.cos(ang) * rx;
      const ly = Math.sin(ang) * ry;
      const px = cx + lx * cosR - ly * sinR;
      const py = cy + lx * sinR + ly * cosR;
      this.pushColorVert(cx, cy, r, g, b, a);
      this.pushColorVert(prevX, prevY, r, g, b, a);
      this.pushColorVert(px, py, r, g, b, a);
      prevX = px;
      prevY = py;
    }
  }

  public strokeEllipse(cx: number, cy: number, rx: number, ry: number, width: number, css: string, alpha = 1, segments = 14): void {
    const c = parseColor(css);
    const a = c[3] * alpha;
    if (a <= 0.002 || rx <= 0.2 || ry <= 0.2) return;
    const step = (Math.PI * 2) / segments;
    let prevX = cx + rx;
    let prevY = cy;
    for (let i = 1; i <= segments; i++) {
      const ang = i * step;
      const px = cx + Math.cos(ang) * rx;
      const py = cy + Math.sin(ang) * ry;
      this.strokeLineRGBA(prevX, prevY, px, py, width, c[0], c[1], c[2], a);
      prevX = px;
      prevY = py;
    }
  }

  public strokeArc(cx: number, cy: number, radius: number, a0: number, a1: number, width: number, css: string, alpha = 1, segments = 10): void {
    const c = parseColor(css);
    const a = c[3] * alpha;
    if (a <= 0.002 || radius <= 0.2) return;
    const seg = Math.max(3, segments);
    const step = (a1 - a0) / seg;
    let px = cx + Math.cos(a0) * radius;
    let py = cy + Math.sin(a0) * radius;
    for (let i = 1; i <= seg; i++) {
      const ang = a0 + i * step;
      const nx = cx + Math.cos(ang) * radius;
      const ny = cy + Math.sin(ang) * radius;
      this.strokeLineRGBA(px, py, nx, ny, width, c[0], c[1], c[2], a);
      px = nx;
      py = ny;
    }
  }

  public fillArcSector(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, css: string, alpha = 1, segments = 10): void {
    const c = parseColor(css);
    const a = c[3] * alpha;
    if (a <= 0.002 || rx <= 0.1 || ry <= 0.1) return;
    const seg = Math.max(4, segments);
    this.ensureColorSpace(seg * 3);
    const step = (a1 - a0) / seg;
    let px = cx + Math.cos(a0) * rx;
    let py = cy + Math.sin(a0) * ry;
    for (let i = 1; i <= seg; i++) {
      const ang = a0 + i * step;
      const nx = cx + Math.cos(ang) * rx;
      const ny = cy + Math.sin(ang) * ry;
      this.pushColorVert(cx, cy, c[0], c[1], c[2], a);
      this.pushColorVert(px, py, c[0], c[1], c[2], a);
      this.pushColorVert(nx, ny, c[0], c[1], c[2], a);
      px = nx;
      py = ny;
    }
  }

  public strokeRect(x: number, y: number, w: number, h: number, lineW: number, css: string, alpha = 1): void {
    this.strokeLine(x, y, x + w, y, lineW, css, alpha);
    this.strokeLine(x + w, y, x + w, y + h, lineW, css, alpha);
    this.strokeLine(x + w, y + h, x, y + h, lineW, css, alpha);
    this.strokeLine(x, y + h, x, y, lineW, css, alpha);
  }

  public fillPolygonRGBA(xs: number[], ys: number[], count: number, r: number, g: number, b: number, a: number): void {
    if (a <= 0.002 || count < 3) return;
    this.ensureColorSpace((count - 2) * 3);
    const x0 = xs[0];
    const y0 = ys[0];
    for (let i = 1; i < count - 1; i++) {
      this.pushColorVert(x0, y0, r, g, b, a);
      this.pushColorVert(xs[i], ys[i], r, g, b, a);
      this.pushColorVert(xs[i + 1], ys[i + 1], r, g, b, a);
    }
  }

  public drawSprite(
    tex: WebGLTexture, uv: UVRect, x: number, y: number, w: number, h: number,
    alpha = 1, tintR = 1, tintG = 1, tintB = 1
  ): void {
    if (alpha <= 0.002) return;
    this.ensureSpriteSpace(tex);
    const o = this.spriteQuadCount * 4 * SPRITE_STRIDE;
    const buf = this.spriteBuf;
    const x1 = x + w;
    const y1 = y + h;
    buf[o] = x; buf[o + 1] = y; buf[o + 2] = uv.u0; buf[o + 3] = uv.v0;
    buf[o + 4] = tintR; buf[o + 5] = tintG; buf[o + 6] = tintB; buf[o + 7] = alpha;
    buf[o + 8] = x1; buf[o + 9] = y; buf[o + 10] = uv.u1; buf[o + 11] = uv.v0;
    buf[o + 12] = tintR; buf[o + 13] = tintG; buf[o + 14] = tintB; buf[o + 15] = alpha;
    buf[o + 16] = x1; buf[o + 17] = y1; buf[o + 18] = uv.u1; buf[o + 19] = uv.v1;
    buf[o + 20] = tintR; buf[o + 21] = tintG; buf[o + 22] = tintB; buf[o + 23] = alpha;
    buf[o + 24] = x; buf[o + 25] = y1; buf[o + 26] = uv.u0; buf[o + 27] = uv.v1;
    buf[o + 28] = tintR; buf[o + 29] = tintG; buf[o + 30] = tintB; buf[o + 31] = alpha;
    this.spriteQuadCount++;
  }

  public drawTexturedQuad(
    tex: WebGLTexture,
    x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, x3: number, y3: number,
    u0: number, v0: number, u1: number, v1: number, u2: number, v2: number, u3: number, v3: number,
    alpha = 1, tintR = 1, tintG = 1, tintB = 1
  ): void {
    if (alpha <= 0.002) return;
    this.ensureSpriteSpace(tex);
    const o = this.spriteQuadCount * 4 * SPRITE_STRIDE;
    const buf = this.spriteBuf;
    buf[o] = x0; buf[o + 1] = y0; buf[o + 2] = u0; buf[o + 3] = v0;
    buf[o + 4] = tintR; buf[o + 5] = tintG; buf[o + 6] = tintB; buf[o + 7] = alpha;
    buf[o + 8] = x1; buf[o + 9] = y1; buf[o + 10] = u1; buf[o + 11] = v1;
    buf[o + 12] = tintR; buf[o + 13] = tintG; buf[o + 14] = tintB; buf[o + 15] = alpha;
    buf[o + 16] = x2; buf[o + 17] = y2; buf[o + 18] = u2; buf[o + 19] = v2;
    buf[o + 20] = tintR; buf[o + 21] = tintG; buf[o + 22] = tintB; buf[o + 23] = alpha;
    buf[o + 24] = x3; buf[o + 25] = y3; buf[o + 26] = u3; buf[o + 27] = v3;
    buf[o + 28] = tintR; buf[o + 29] = tintG; buf[o + 30] = tintB; buf[o + 31] = alpha;
    this.spriteQuadCount++;
  }

  public drawTiledRect(
    tex: WebGLTexture, x: number, y: number, w: number, h: number,
    tileWorldSize: number, alpha = 1, tintR = 1, tintG = 1, tintB = 1
  ): void {
    const inv = 1 / Math.max(1, tileWorldSize);
    this.drawTexturedQuad(
      tex, x, y, x + w, y, x + w, y + h, x, y + h,
      x * inv, y * inv, (x + w) * inv, y * inv, (x + w) * inv, (y + h) * inv, x * inv, (y + h) * inv,
      alpha, tintR, tintG, tintB
    );
  }

  public drawTerrainStrip(
    tex: WebGLTexture, startIdx: number, endIdx: number, step: number,
    heights: Float32Array | number[], bottomY: number, tileWorldSize: number,
    tintR = 1, tintG = 1, tintB = 1, alpha = 1
  ): void {
    const inv = 1 / Math.max(1, tileWorldSize);
    for (let i = startIdx; i < endIdx; i++) {
      this.ensureSpriteSpace(tex);
      const x0 = i * step;
      const x1 = (i + 1) * step;
      const y0 = Number.isFinite(heights[i]) ? heights[i] : 560;
      const y1 = Number.isFinite(heights[i + 1]) ? heights[i + 1] : 560;
      const o = this.spriteQuadCount * 4 * SPRITE_STRIDE;
      const buf = this.spriteBuf;
      buf[o] = x0; buf[o + 1] = y0; buf[o + 2] = x0 * inv; buf[o + 3] = y0 * inv;
      buf[o + 4] = tintR; buf[o + 5] = tintG; buf[o + 6] = tintB; buf[o + 7] = alpha;
      buf[o + 8] = x1; buf[o + 9] = y1; buf[o + 10] = x1 * inv; buf[o + 11] = y1 * inv;
      buf[o + 12] = tintR; buf[o + 13] = tintG; buf[o + 14] = tintB; buf[o + 15] = alpha;
      buf[o + 16] = x1; buf[o + 17] = bottomY; buf[o + 18] = x1 * inv; buf[o + 19] = bottomY * inv;
      buf[o + 20] = tintR; buf[o + 21] = tintG; buf[o + 22] = tintB; buf[o + 23] = alpha;
      buf[o + 24] = x0; buf[o + 25] = bottomY; buf[o + 26] = x0 * inv; buf[o + 27] = bottomY * inv;
      buf[o + 28] = tintR; buf[o + 29] = tintG; buf[o + 30] = tintB; buf[o + 31] = alpha;
      this.spriteQuadCount++;
    }
  }

  public drawTerrainDepthGradient(
    startIdx: number, endIdx: number, step: number,
    heights: Float32Array | number[], bottomY: number,
    topColor: readonly [number, number, number, number],
    botColor: readonly [number, number, number, number]
  ): void {
    for (let i = startIdx; i < endIdx; i++) {
      const x0 = i * step;
      const x1 = (i + 1) * step;
      const y0 = Number.isFinite(heights[i]) ? heights[i] : 560;
      const y1 = Number.isFinite(heights[i + 1]) ? heights[i + 1] : 560;
      this.fillGradQuad(x0, y0, topColor, x1, y1, topColor, x1, bottomY, botColor, x0, bottomY, botColor);
    }
  }

  public drawPostFx(params: PostFxParams): void {
    this.flush();
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, Math.max(1, params.width), Math.max(1, params.height));
    if (this.usingSceneFbo) {
      gl.disable(gl.BLEND);
    } else {
      this.setBlendInternal('alpha');
    }
    gl.useProgram(this.postProg);
    gl.bindVertexArray(this.postVao);
    gl.uniform1i(this.uPostHasScene, this.usingSceneFbo && this.sceneTex ? 1 : 0);
    if (this.usingSceneFbo && this.sceneTex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.uniform1i(this.uPostSceneTex, 0);
    }
    gl.uniform2f(this.uPostRes, Math.max(1, params.width), Math.max(1, params.height));
    gl.uniform1f(this.uPostTime, params.time);
    gl.uniform4f(this.uPostVig, params.vignetteRgb[0] / 255, params.vignetteRgb[1] / 255, params.vignetteRgb[2] / 255, params.vignetteAlpha);
    gl.uniform1f(this.uPostSupp, params.suppression);
    gl.uniform1f(this.uPostGrain, params.grainAlpha);
    gl.uniform4f(this.uPostFlash, params.flashRgb[0] / 255, params.flashRgb[1] / 255, params.flashRgb[2] / 255, params.flashAlpha);
    gl.uniform1f(this.uPostBlood, params.bloodAlpha);
    gl.uniform1f(this.uPostCollapse, params.collapseAlpha);
    gl.uniform1f(this.uPostFadeOut, params.fadeOutAlpha);

    const sc = this.usingSceneFbo ? Math.min(4, params.shockCount ?? 0) : 0;
    gl.uniform1i(this.uPostShockCount, sc);
    if (sc > 0 && params.shockwaves) {
      gl.uniform4fv(this.uPostShocks, params.shockwaves);
    }
    const lc = this.usingSceneFbo ? Math.min(8, params.lightCount ?? 0) : 0;
    gl.uniform1i(this.uPostLightCount, lc);
    if (lc > 0 && params.lights && params.lightColors) {
      gl.uniform4fv(this.uPostLights, params.lights);
      gl.uniform3fv(this.uPostLightColors, params.lightColors);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    this.setBlendInternal('alpha');
    this.usingSceneFbo = false;
    this.activeMode = 'none';
    this.drawCalls++;
  }

  public dispose(): void {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    if (this.sceneTex) gl.deleteTexture(this.sceneTex);
    if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
    gl.deleteProgram(this.colorProg);
    gl.deleteProgram(this.spriteProg);
    gl.deleteProgram(this.postProg);
    gl.deleteBuffer(this.colorVbo);
    gl.deleteBuffer(this.spriteVbo);
    gl.deleteBuffer(this.spriteIbo);
    gl.deleteVertexArray(this.colorVao);
    gl.deleteVertexArray(this.spriteVao);
    gl.deleteVertexArray(this.postVao);
  }
}
