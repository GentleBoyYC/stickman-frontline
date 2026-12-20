import { GRAVITY, WORLD_WIDTH } from '../core/constants';
import { clamp } from '../core/math';
import type { Grenade, Soldier, SupplyCrate } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

let nextCrateId = 1;
let nextGrenadeId = 1;

export function createSupplyCrate(
  kind: SupplyCrate['kind'],
  x: number,
  y: number,
  amount = 100
): SupplyCrate {
  return {
    id: nextCrateId++,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    amount,
    maxAmount: amount,
    carriedById: null,
  };
}

export function createGrenade(
  ownerId: number,
  faction: Soldier['faction'],
  kind: 'frag' | 'smoke',
  x: number,
  y: number,
  vx: number,
  vy: number
): Grenade {
  return {
    id: nextGrenadeId++,
    ownerId,
    faction,
    kind,
    x,
    y,
    vx,
    vy,
    fuse: kind === 'frag' ? 1.85 : 1.0,
    smokeDuration: kind === 'smoke' ? 9.5 : 0,
    detonated: false,
  };
}

export function stepSupplyCrates(
  crates: SupplyCrate[],
  soldiers: Soldier[],
  terrain: BattlefieldTerrain,
  dt: number
): void {
  for (const crate of crates) {
    if (crate.carriedById !== null) {
      const carrier = soldiers.find((s) => s.id === crate.carriedById && s.alive && s.carryingCrateId === crate.id);
      if (carrier) {
        crate.x = carrier.pose.chest.x + carrier.facing * 11;
        crate.y = carrier.pose.chest.y + 4;
        crate.vx = carrier.vx;
        crate.vy = carrier.vy;
        continue;
      } else {
        crate.carriedById = null;
      }
    }

    crate.vy += GRAVITY * dt;
    crate.x = clamp(crate.x + crate.vx * dt, 20, WORLD_WIDTH - 20);
    crate.y += crate.vy * dt;
    crate.vx *= 0.85;

    const surf = terrain.findSupportSurface(crate.x, crate.y, false, 12);
    if (crate.y >= surf.y) {
      crate.y = surf.y;
      crate.vy = 0;
      crate.vx = 0;
    }
  }
}

export function stepGrenades(
  grenades: Grenade[],
  terrain: BattlefieldTerrain,
  dt: number
): Grenade[] {
  const newlyDetonated: Grenade[] = [];
  for (const g of grenades) {
    if (g.detonated) {
      if (g.kind === 'smoke' && g.smokeDuration > 0) {
        g.smokeDuration -= dt;
      }
      continue;
    }

    g.fuse -= dt;
    g.vy += GRAVITY * dt;
    g.x = clamp(g.x + g.vx * dt, 10, WORLD_WIDTH - 10);
    g.y += g.vy * dt;

    const surf = terrain.findSupportSurface(g.x, g.y, false, 8);
    if (g.y >= surf.y - 3) {
      g.y = surf.y - 3;
      const slope = terrain.getTerrainSlope(g.x, 8);
      g.vy = -Math.abs(g.vy) * 0.32;
      g.vx = g.vx * 0.56 + slope * 45;
      if (Math.abs(g.vy) < 25) g.vy = 0;
    }

    if (g.fuse <= 0) {
      g.detonated = true;
      newlyDetonated.push(g);
    }
  }
  return newlyDetonated;
}
