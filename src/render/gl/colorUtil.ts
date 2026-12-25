export type RgbaFloat = readonly [number, number, number, number];

const parseCache = new Map<string, [number, number, number, number]>();
const MAX_CACHE = 512;

/**
 * Parses CSS hex (#rgb, #rrggbb, #rrggbbaa), rgb(), or rgba() strings into
 * cached normalized [r, g, b, a] floats in 0..1 with zero per-frame allocations.
 */
export function parseColor(css: string, alphaMul = 1): [number, number, number, number] {
  let base = parseCache.get(css);
  if (!base) {
    base = parseUncached(css);
    if (parseCache.size >= MAX_CACHE) {
      const oldest = parseCache.keys().next().value;
      if (oldest !== undefined) parseCache.delete(oldest);
    }
    parseCache.set(css, base);
  }
  if (alphaMul === 1) return base;
  return [base[0], base[1], base[2], base[3] * alphaMul];
}

/**
 * Writes a CSS color multiplied by alpha into a reusable target tuple or returns
 * the cached values directly via output params (zero allocations in hot loops).
 */
export function parseColorInto(
  css: string,
  out: Float32Array,
  offset: number,
  alphaMul = 1
): void {
  let base = parseCache.get(css);
  if (!base) {
    base = parseUncached(css);
    if (parseCache.size >= MAX_CACHE) {
      const oldest = parseCache.keys().next().value;
      if (oldest !== undefined) parseCache.delete(oldest);
    }
    parseCache.set(css, base);
  }
  out[offset] = base[0];
  out[offset + 1] = base[1];
  out[offset + 2] = base[2];
  out[offset + 3] = base[3] * alphaMul;
}

function parseUncached(raw: string): [number, number, number, number] {
  const s = raw.trim();
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      return [r / 255, g / 255, b / 255, 1];
    }
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return [r / 255, g / 255, b / 255, 1];
    }
    if (hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const a = parseInt(hex.slice(6, 8), 16);
      return [r / 255, g / 255, b / 255, a / 255];
    }
  } else if (s.startsWith('rgb')) {
    const open = s.indexOf('(');
    const close = s.indexOf(')');
    if (open !== -1 && close > open) {
      const parts = s.slice(open + 1, close).split(',');
      const r = Math.min(255, Math.max(0, parseFloat(parts[0]) || 0)) / 255;
      const g = Math.min(255, Math.max(0, parseFloat(parts[1]) || 0)) / 255;
      const b = Math.min(255, Math.max(0, parseFloat(parts[2]) || 0)) / 255;
      const a = parts.length >= 4 ? Math.min(1, Math.max(0, parseFloat(parts[3]))) : 1;
      return [r, g, b, Number.isFinite(a) ? a : 1];
    }
  }
  return [1, 1, 1, 1];
}

export function rgbTupleToFloat(rgb: readonly [number, number, number], a = 1): [number, number, number, number] {
  return [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, a];
}
