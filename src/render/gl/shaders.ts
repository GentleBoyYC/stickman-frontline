// Mobile-safe GLSL ES 3.00 shaders for Stickman World War WebGL2 backend.
// Conservative precision qualifiers avoid artifacts on older Mali/Adreno GPUs.

export const COLOR_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_color;

uniform vec4 u_view; // x=camLeft, y=camTop, z=2/viewW, w=-2/viewH

out vec4 v_color;

void main() {
  float cx = (a_pos.x - u_view.x) * u_view.z - 1.0;
  float cy = (a_pos.y - u_view.y) * u_view.w + 1.0;
  gl_Position = vec4(cx, cy, 0.0, 1.0);
  v_color = a_color;
}
`;

export const COLOR_FRAG_SRC = `#version 300 es
precision mediump float;

in vec4 v_color;
out vec4 outColor;

void main() {
  outColor = vec4(v_color.rgb * v_color.a, v_color.a);
}
`;

export const SPRITE_VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in vec4 a_color;

uniform vec4 u_view; // x=camLeft, y=camTop, z=2/viewW, w=-2/viewH

out vec2 v_uv;
out vec4 v_color;

void main() {
  float cx = (a_pos.x - u_view.x) * u_view.z - 1.0;
  float cy = (a_pos.y - u_view.y) * u_view.w + 1.0;
  gl_Position = vec4(cx, cy, 0.0, 1.0);
  v_uv = a_uv;
  v_color = a_color;
}
`;

export const SPRITE_FRAG_SRC = `#version 300 es
precision mediump float;

in vec2 v_uv;
in vec4 v_color;

uniform sampler2D u_tex;

out vec4 outColor;

void main() {
  vec4 tex = texture(u_tex, v_uv);
  // Textures are uploaded un-premultiplied; output premultiplied RGBA for clean blending
  float a = tex.a * v_color.a;
  outColor = vec4(tex.rgb * v_color.rgb * a, a);
}
`;

// Single-pass full-screen atmospheric post-FX shader (replaces Canvas 2D vignette + film grain + flash + blood + collapse)
export const POSTFX_VERT_SRC = `#version 300 es
precision highp float;

out vec2 v_uv;

void main() {
  // Fullscreen oversized triangle (zero vertex buffer needed!)
  float x = (gl_VertexID == 1) ? 3.0 : -1.0;
  float y = (gl_VertexID == 2) ? 3.0 : -1.0;
  v_uv = vec2((x + 1.0) * 0.5, 1.0 - (y + 1.0) * 0.5);
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

export const POSTFX_FRAG_SRC = `#version 300 es
precision mediump float;

in highp vec2 v_uv;

uniform vec2 u_res;
uniform highp float u_time;
uniform vec4 u_vignette; // rgb + alpha
uniform float u_suppression;
uniform float u_grainAlpha;
uniform vec4 u_flash; // rgb + alpha
uniform float u_bloodAlpha;
uniform float u_collapseAlpha;
uniform float u_fadeOutAlpha;

out vec4 outColor;

float hash12(highp vec2 p) {
  highp vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 centered = v_uv - 0.5;
  float aspect = u_res.x / max(1.0, u_res.y);
  vec2 scaled = vec2(centered.x * aspect, centered.y);
  float dist = length(scaled);

  float innerR = mix(0.32, 0.19, u_suppression);
  float outerR = max(innerR + 0.1, 0.72 * aspect);
  float vigMask = smoothstep(innerR, outerR, dist);
  float vigA = vigMask * clamp(u_vignette.a + u_suppression * 0.26, 0.0, 0.88);

  // Start with vignette layer (straight alpha composited over premultiplied framebuffer via dst blend)
  vec3 rgb = u_vignette.rgb * vigA;
  float alpha = vigA;

  // Injury / bleeding pulse rim
  if (u_bloodAlpha > 0.005) {
    float bMask = smoothstep(0.24, 0.65 * aspect, dist);
    float bA = bMask * u_bloodAlpha;
    vec3 bCol = vec3(0.57, 0.04, 0.06);
    rgb = bCol * bA + rgb * (1.0 - bA);
    alpha = bA + alpha * (1.0 - bA);
  }

  // Subtle 35mm film grain (single hash, zero texture fetch)
  if (u_grainAlpha > 0.005) {
    highp vec2 gCoord = floor(v_uv * u_res * 0.65) + floor(u_time * 18.0) * 13.7;
    float n = hash12(gCoord) - 0.5;
    float gA = abs(n) * u_grainAlpha * 0.055;
    vec3 gCol = n > 0.0 ? vec3(0.86, 0.91, 0.93) : vec3(0.02, 0.04, 0.05);
    rgb = gCol * gA + rgb * (1.0 - gA);
    alpha = gA + alpha * (1.0 - gA);
  }

  // Warm explosion flash veil
  if (u_flash.a > 0.005) {
    float fA = clamp(u_flash.a, 0.0, 0.45);
    rgb = u_flash.rgb * fA + rgb * (1.0 - fA);
    alpha = fA + alpha * (1.0 - fA);
  }

  // Critical blood-loss tunnel collapse / fade-to-black
  float darkA = clamp(max(u_collapseAlpha * vigMask, u_fadeOutAlpha), 0.0, 1.0);
  if (darkA > 0.005) {
    rgb = rgb * (1.0 - darkA);
    alpha = darkA + alpha * (1.0 - darkA);
  }

  outColor = vec4(rgb, alpha);
}
`;

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 createShader failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`Shader compile error: ${log}`);
  }
  return shader;
}

export function createProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('WebGL2 createProgram failed');
  }
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  return prog;
}
