import { clamp } from '../core/math';
import type { Particle } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

export function spawnMuzzleParticles(
  particles: Particle[],
  x: number,
  y: number,
  angle: number,
  heavy: boolean
): void {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Distinct muzzle flash core for spotting firing positions in dusk/rain
  particles.push({
    x: x + cos * 3,
    y: y + sin * 3,
    vx: cos * 22,
    vy: sin * 22,
    size: heavy ? 11 : 7,
    life: 0.08,
    maxLife: 0.08,
    kind: 'fire',
    color: '#ffe696',
    gravityScale: 0,
    rot: 0,
    vRot: 0,
    alpha: 0.95,
  });
  for (let i = 0; i < (heavy ? 5 : 3); i++) {
    const spread = (Math.random() - 0.5) * 0.42;
    const spd = (120 + Math.random() * 170) * (heavy ? 1.25 : 1);
    particles.push({
      x,
      y,
      vx: Math.cos(angle + spread) * spd,
      vy: Math.sin(angle + spread) * spd,
      size: heavy ? 4.5 : 3,
      life: 0.12 + Math.random() * 0.08,
      maxLife: 0.2,
      kind: 'fire',
      color: i % 2 === 0 ? '#ffd56a' : '#ff9838',
      gravityScale: 0,
      rot: 0,
      vRot: 0,
      alpha: 0.85,
    });
  }
  particles.push({
    x: x + cos * 6,
    y: y + sin * 6,
    vx: cos * 38 + (Math.random() - 0.5) * 18,
    vy: sin * 38 - 22,
    size: heavy ? 12 : 8,
    life: 0.72,
    maxLife: 0.72,
    kind: 'smoke',
    color: '#c8cfd6',
    gravityScale: -0.04,
    rot: Math.random() * 6,
    vRot: 0.6,
    alpha: 0.42,
  });
}

export function spawnBrassCasing(
  particles: Particle[],
  x: number,
  y: number,
  ejectDir: number
): void {
  particles.push({
    x,
    y: y - 4,
    vx: ejectDir * (55 + Math.random() * 45),
    vy: -95 - Math.random() * 45,
    size: 2.2,
    life: 0.85,
    maxLife: 0.85,
    kind: 'casing',
    color: '#e5bc55',
    gravityScale: 0.85,
    rot: Math.random() * 6,
    vRot: (Math.random() - 0.5) * 18,
    alpha: 0.95,
  });
}

export function spawnBloodParticles(
  particles: Particle[],
  goreEnabled: boolean,
  x: number,
  y: number,
  dirVx: number,
  dirVy: number,
  count: number
): void {
  if (!goreEnabled) return;
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y,
      vx: dirVx * (0.45 + Math.random() * 0.85) + (Math.random() - 0.5) * 85,
      vy: dirVy * (0.45 + Math.random() * 0.85) - Math.random() * 75,
      size: 1.8 + Math.random() * 2.8,
      life: 0.38 + Math.random() * 0.42,
      maxLife: 0.8,
      kind: 'blood',
      color: Math.random() > 0.3 ? '#9f111b' : '#6c0810',
      gravityScale: 0.85,
      rot: 0,
      vRot: 0,
      alpha: 0.95,
    });
  }
}

export function spawnDirtParticles(
  particles: Particle[],
  x: number,
  y: number,
  count: number,
  winter = false
): void {
  for (let i = 0; i < count; i++) {
    const color = winter
      ? Math.random() > 0.45
        ? '#dce6ee'
        : Math.random() > 0.45
        ? '#b8c8d4'
        : '#2b3036'
      : Math.random() > 0.4
      ? '#4a3d31'
      : '#2d251e';
    particles.push({
      x,
      y: y - 2,
      vx: (Math.random() - 0.5) * 170,
      vy: -70 - Math.random() * 145,
      size: 2.2 + Math.random() * 3.4,
      life: 0.45 + Math.random() * 0.45,
      maxLife: 0.9,
      kind: 'dirt',
      color,
      gravityScale: 0.95,
      rot: Math.random() * 6,
      vRot: (Math.random() - 0.5) * 12,
      alpha: 0.9,
    });
  }
}

export function spawnSandDust(particles: Particle[], x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    particles.push({
      x: x + (Math.random() - 0.5) * 8,
      y: y - 2,
      vx: (Math.random() - 0.5) * 95,
      vy: -25 - Math.random() * 65,
      size: 5 + Math.random() * 7,
      life: 0.42 + Math.random() * 0.35,
      maxLife: 0.77,
      kind: 'smoke',
      color: '#b09f7c',
      gravityScale: -0.02,
      rot: 0,
      vRot: 0,
      alpha: 0.46,
    });
  }
}

export function spawnWoodSplinters(particles: Particle[], x: number, y: number, count: number): void {
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y: y - 3,
      vx: (Math.random() - 0.5) * 210,
      vy: -80 - Math.random() * 150,
      size: 2.6 + Math.random() * 2.8,
      life: 0.55 + Math.random() * 0.45,
      maxLife: 1.0,
      kind: 'debris',
      color: i % 2 === 0 ? '#6e4e30' : '#4a341e',
      gravityScale: 0.92,
      rot: Math.random() * 6,
      vRot: (Math.random() - 0.5) * 16,
      alpha: 0.94,
    });
  }
}

export function spawnSparkParticles(
  particles: Particle[],
  x: number,
  y: number,
  vx: number,
  vy: number,
  count: number
): void {
  for (let i = 0; i < count; i++) {
    particles.push({
      x,
      y,
      vx: vx + (Math.random() - 0.5) * 180,
      vy: vy - Math.random() * 140,
      size: 1.8 + Math.random() * 2,
      life: 0.25 + Math.random() * 0.22,
      maxLife: 0.47,
      kind: 'spark',
      color: '#ffe07d',
      gravityScale: 0.65,
      rot: 0,
      vRot: 0,
      alpha: 1,
    });
  }
}

export function spawnShrapnelBurst(
  particles: Particle[],
  x: number,
  y: number,
  radius: number,
  smoothMode = false,
  airburst = false
): void {
  const hotCount = Math.floor(clamp(radius * (smoothMode ? 0.12 : 0.22), 8, 30));
  for (let i = 0; i < hotCount; i++) {
    const ang = airburst
      ? (i / hotCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45
      : -Math.PI * (0.04 + Math.random() * 0.92);
    const spd = 290 + Math.random() * (radius * 5.2 + 240);
    particles.push({
      x: x + (Math.random() - 0.5) * 10,
      y: y - (airburst ? 0 : 4),
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - (airburst ? 0 : 40),
      size: 2.2 + Math.random() * 2.2,
      life: 0.24 + Math.random() * 0.28,
      maxLife: 0.52,
      kind: 'shrapnel',
      color: i % 3 === 0 ? '#ffe6a3' : i % 3 === 1 ? '#ff9842' : '#4a433e',
      gravityScale: airburst ? 0.48 : 0.72,
      rot: ang,
      vRot: (Math.random() - 0.5) * 16,
      alpha: 0.96,
    });
  }

  const debrisCount = Math.floor(clamp(radius * (smoothMode ? 0.055 : 0.1), 4, 14));
  for (let i = 0; i < debrisCount; i++) {
    const ang = airburst
      ? Math.random() * Math.PI * 2
      : -Math.PI * (0.12 + Math.random() * 0.76);
    const spd = 160 + Math.random() * 340;
    particles.push({
      x,
      y: y - (airburst ? 0 : 6),
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - (airburst ? 0 : 80),
      size: 3.5 + Math.random() * 4.0,
      life: 0.75 + Math.random() * 0.7,
      maxLife: 1.45,
      kind: 'debris',
      color: Math.random() > 0.45 ? '#262422' : '#473c31',
      gravityScale: 1.0,
      rot: Math.random() * 6,
      vRot: (Math.random() - 0.5) * 14,
      alpha: 0.92,
    });
  }
}

export function stepParticlesList(
  particles: Particle[],
  terrain: BattlefieldTerrain,
  dt: number
): Particle[] {
  let write = 0;
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) continue;

    p.vy += 1200 * p.gravityScale * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vRot * dt;

    if (p.kind === 'smoke' || p.kind === 'smoke_screen') {
      p.size += dt * 11;
      p.vx *= 0.97;
    } else if (p.kind === 'blood' || p.kind === 'dirt' || p.kind === 'casing' || p.kind === 'debris' || p.kind === 'shrapnel') {
      const gy = terrain.getTerrainY(p.x);
      if (p.y >= gy) {
        p.y = gy;
        if (p.kind === 'shrapnel') {
          // Hot shrapnel either digs in or skips low across the mud once
          p.vy = -Math.abs(p.vy) * 0.28;
          p.vx *= 0.42;
          p.life -= 0.14;
        } else {
          p.vy = -Math.abs(p.vy) * 0.25;
          p.vx *= 0.5;
        }
        if (p.kind === 'blood' && Math.random() < 0.06) {
          terrain.addBloodDecal(p.x, p.size * 1.1);
        }
      }
    }
    particles[write++] = p;
  }
  particles.length = write;
  if (particles.length > 900) {
    particles.splice(0, particles.length - 900);
  }
  return particles;
}
