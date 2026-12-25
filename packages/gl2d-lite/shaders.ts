// Mobile-safe GLSL ES 3.00 shaders for gl2d-lite.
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
  float a = tex.a * v_color.a;
  outColor = vec4(tex.rgb * v_color.rgb * a, a);
}
`;

export const POSTFX_VERT_SRC = `#version 300 es
precision highp float;

out vec2 v_uv;

void main() {
  float x = (gl_VertexID == 1) ? 3.0 : -1.0;
  float y = (gl_VertexID == 2) ? 3.0 : -1.0;
  v_uv = vec2((x + 1.0) * 0.5, 1.0 - (y + 1.0) * 0.5);
  gl_Position = vec4(x, y, 0.0, 1.0);
}
`;

// Unified single-pass atmospheric post-FX shader:
// - Optional offscreen scene refraction for up to 4 active explosion shockwave heat ripples!
// - Up to 8 GPU dynamic warm point lights softly illuminating nearby rain/mud/terrain!
// - Vignette, suppression tunnel, subtle 35mm grain, flash, blood pulse, and blackout fade.
export const POSTFX_FRAG_SRC = `#version 300 es
precision mediump float;

in highp vec2 v_uv;

uniform int u_hasSceneTex;
uniform sampler2D u_sceneTex;
uniform vec2 u_res;
uniform highp float u_time;
uniform vec4 u_vignette; // rgb + alpha
uniform float u_suppression;
uniform float u_grainAlpha;
uniform vec4 u_flash; // rgb + alpha
uniform float u_bloodAlpha;
uniform float u_collapseAlpha;
uniform float u_fadeOutAlpha;

// Dynamic explosion shockwaves: xy = screen UV (y down), z = radius (in height-normalized units), w = strength
uniform int u_shockCount;
uniform vec4 u_shockwaves[4];

// Dynamic point lights: xy = screen UV (y down), z = radius (in height-normalized units), w = intensity
uniform int u_lightCount;
uniform vec4 u_lights[8];
uniform vec3 u_lightColors[8];

out vec4 outColor;

float hash12(highp vec2 p) {
  highp vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float aspect = u_res.x / max(1.0, u_res.y);

  // 1. Shockwave heat-haze UV refraction offset (single pass!)
  highp vec2 sampleUv = v_uv;
  float shockGlow = 0.0;
  if (u_hasSceneTex == 1 && u_shockCount > 0) {
    for (int i = 0; i < 4; i++) {
      if (i >= u_shockCount) break;
      vec4 sw = u_shockwaves[i];
      vec2 delta = vec2((v_uv.x - sw.x) * aspect, v_uv.y - sw.y);
      float d = length(delta);
      float band = abs(d - sw.z);
      float width = max(0.025, sw.z * 0.34);
      if (band < width && d > 0.002) {
        float wave = sin((d - sw.z) / width * 3.14159265);
        float atten = (1.0 - band / width);
        float disp = wave * atten * sw.w * 0.019;
        vec2 dir = delta / d;
        sampleUv += vec2(dir.x / aspect, dir.y) * disp;
        shockGlow += atten * sw.w * 0.12;
      }
    }
    sampleUv = clamp(sampleUv, vec2(0.001), vec2(0.999));
  }

  vec3 baseRgb = vec3(0.0);
  if (u_hasSceneTex == 1) {
    // Framebuffer texture has v=0 at bottom, whereas v_uv has y=0 at top
    baseRgb = texture(u_sceneTex, vec2(sampleUv.x, 1.0 - sampleUv.y)).rgb;
    baseRgb += vec3(0.95, 0.78, 0.56) * shockGlow;

    // 2. Dynamic GPU warm point lights illuminating mist, smoke & wet ground around blasts/flares
    if (u_lightCount > 0) {
      vec3 lightAdd = vec3(0.0);
      for (int i = 0; i < 8; i++) {
        if (i >= u_lightCount) break;
        vec4 lt = u_lights[i];
        vec2 ld = vec2((v_uv.x - lt.x) * aspect, v_uv.y - lt.y);
        float dist = length(ld);
        if (dist < lt.z) {
          float fall = 1.0 - dist / max(0.001, lt.z);
          lightAdd += u_lightColors[i] * (fall * fall * lt.w);
        }
      }
      // Subtle screen/multiply lift so dark mud and rain glint warmly instead of flat whiteout
      baseRgb += lightAdd * (0.28 + baseRgb * 0.92);
    }
  }

  vec2 centered = v_uv - 0.5;
  vec2 scaled = vec2(centered.x * aspect, centered.y);
  float dist = length(scaled);

  float innerR = mix(0.32, 0.19, u_suppression);
  float outerR = max(innerR + 0.1, 0.72 * aspect);
  float vigMask = smoothstep(innerR, outerR, dist);
  float vigA = vigMask * clamp(u_vignette.a + u_suppression * 0.26, 0.0, 0.88);

  vec3 overlayRgb = u_vignette.rgb * vigA;
  float overlayA = vigA;

  if (u_bloodAlpha > 0.005) {
    float bMask = smoothstep(0.24, 0.65 * aspect, dist);
    float bA = bMask * u_bloodAlpha;
    vec3 bCol = vec3(0.57, 0.04, 0.06);
    overlayRgb = bCol * bA + overlayRgb * (1.0 - bA);
    overlayA = bA + overlayA * (1.0 - bA);
  }

  if (u_grainAlpha > 0.005) {
    highp vec2 gCoord = floor(v_uv * u_res * 0.65) + floor(u_time * 18.0) * 13.7;
    float n = hash12(gCoord) - 0.5;
    float gA = abs(n) * u_grainAlpha * 0.055;
    vec3 gCol = n > 0.0 ? vec3(0.86, 0.91, 0.93) : vec3(0.02, 0.04, 0.05);
    overlayRgb = gCol * gA + overlayRgb * (1.0 - gA);
    overlayA = gA + overlayA * (1.0 - gA);
  }

  if (u_flash.a > 0.005) {
    float fA = clamp(u_flash.a, 0.0, 0.45);
    overlayRgb = u_flash.rgb * fA + overlayRgb * (1.0 - fA);
    overlayA = fA + overlayA * (1.0 - fA);
  }

  float darkA = clamp(max(u_collapseAlpha * vigMask, u_fadeOutAlpha), 0.0, 1.0);
  if (darkA > 0.005) {
    overlayRgb = overlayRgb * (1.0 - darkA);
    overlayA = darkA + overlayA * (1.0 - darkA);
  }

  if (u_hasSceneTex == 1) {
    outColor = vec4(overlayRgb + baseRgb * (1.0 - overlayA), 1.0);
  } else {
    outColor = vec4(overlayRgb, overlayA);
  }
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
