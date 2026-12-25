/**
 * Checks whether the current browser environment appears able to create a WebGL2 context
 * without mutating the target game canvas.
 */
export function isWebGL2Supported(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2', {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    return true;
  } catch {
    return false;
  }
}

export interface GLContextOptions {
  antialias?: boolean;
  powerPreference?: WebGLPowerPreference;
}

export function createWebGL2Context(
  canvas: HTMLCanvasElement,
  opts: GLContextOptions = {}
): WebGL2RenderingContext | null {
  try {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      depth: false,
      stencil: false,
      antialias: opts.antialias ?? true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: opts.powerPreference ?? 'default',
    });
    if (!gl) return null;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return gl;
  } catch {
    return null;
  }
}
