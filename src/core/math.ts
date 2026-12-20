export interface Vec2 {
  x: number;
  y: number;
}

export function vec2(x = 0, y = 0): Vec2 {
  return { x, y };
}

export function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

export function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distSq(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

/**
 * In-place two-pointer array compaction to eliminate per-frame .filter() GC allocations.
 */
export function compactInPlace<T>(arr: T[], keep: (item: T) => boolean): void {
  let write = 0;
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (keep(item)) {
      arr[write++] = item;
    }
  }
  arr.length = write;
}

export function normalize(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-6) return { x: 1, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Analytic 2-bone IK solver in 2D.
 * bendDir: +1 or -1 determines knee/elbow bend side relative to root->target vector.
 */
export function solveTwoBoneIK(
  root: Vec2,
  target: Vec2,
  len1: number,
  len2: number,
  bendDir: 1 | -1
): { joint: Vec2; end: Vec2 } {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = Math.max(0.001, len1 + len2 - 0.01);
  const minReach = Math.abs(len1 - len2) + 0.01;
  const d = clamp(rawDist, minReach, maxReach);

  const dirX = rawDist > 1e-5 ? dx / rawDist : 1;
  const dirY = rawDist > 1e-5 ? dy / rawDist : 0;

  const cosAngle = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const angle = Math.acos(cosAngle);
  const baseAngle = Math.atan2(dirY, dirX);
  const jointAngle = baseAngle + bendDir * angle;

  const joint: Vec2 = {
    x: root.x + Math.cos(jointAngle) * len1,
    y: root.y + Math.sin(jointAngle) * len1,
  };

  const end: Vec2 =
    rawDist > maxReach
      ? {
          x: root.x + dirX * maxReach,
          y: root.y + dirY * maxReach,
        }
      : { x: target.x, y: target.y };

  return { joint, end };
}

/**
 * Distance from point P to segment AB, plus closest point parameter t in [0, 1].
 */
export function pointToSegmentDist(
  p: Vec2,
  a: Vec2,
  b: Vec2
): { dist: number; t: number; closest: Vec2 } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    return { dist: dist(p, a), t: 0, closest: { x: a.x, y: a.y } };
  }
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq, 0, 1);
  const closest = { x: a.x + abx * t, y: a.y + aby * t };
  return { dist: dist(p, closest), t, closest };
}

/**
 * Segment-segment intersection returning earliest parameter t on segment AB in [0, 1], or null.
 */
export function segmentIntersect(
  a: Vec2,
  b: Vec2,
  c: Vec2,
  d: Vec2
): { t: number; point: Vec2 } | null {
  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return null;
  const uNum = (c.x - a.x) * rY - (c.y - a.y) * rX;
  const tNum = (c.x - a.x) * sY - (c.y - a.y) * sX;
  const t = tNum / denom;
  const u = uNum / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return {
      t,
      point: { x: a.x + t * rX, y: a.y + t * rY },
    };
  }
  return null;
}
