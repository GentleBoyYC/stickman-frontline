import { GRAVITY, WORLD_WIDTH } from '../core/constants';
import { clamp, pointToSegmentDist } from '../core/math';
import type { Drone, Faction, Soldier, Vehicle } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

let nextDroneId = 1;

export function createDrone(
  faction: Faction,
  kind: Drone['kind'],
  x: number,
  terrain: BattlefieldTerrain,
  targetX: number
): Drone {
  const gy = terrain.getTerrainY(x);
  return {
    id: nextDroneId++,
    faction,
    kind,
    x: clamp(x, 120, WORLD_WIDTH - 120),
    y: gy - (kind === 'recon' ? 245 : 195),
    vx: faction === 'enemies' ? -75 : 75,
    vy: 0,
    hp: kind === 'recon' ? 32 : 24,
    maxHp: kind === 'recon' ? 32 : 24,
    targetX,
    targetY: terrain.getTerrainY(targetX) - 18,
    state: 'patrol',
    timer: kind === 'recon' ? 16 : 6.5,
    rotorPhase: Math.random() * Math.PI * 2,
    buzzTimer: 0.2,
    alive: true,
  };
}

export interface DroneStepResult {
  detonatedDrones: Array<{ x: number; y: number; radius: number; damage: number }>;
  spotRequests: Array<{ x: number; faction: Faction }>;
  buzzEvents: Array<{ x: number; diving: boolean }>;
}

export function stepDrones(
  drones: Drone[],
  terrain: BattlefieldTerrain,
  soldiers: Soldier[],
  vehicles: Vehicle[],
  dt: number
): DroneStepResult {
  const res: DroneStepResult = {
    detonatedDrones: [],
    spotRequests: [],
    buzzEvents: [],
  };

  for (const d of drones) {
    if (!d.alive) continue;
    d.rotorPhase = (d.rotorPhase + dt * (d.state === 'dive' ? 52 : 34)) % (Math.PI * 2);
    d.timer -= dt;
    d.buzzTimer -= dt;

    if (d.buzzTimer <= 0) {
      d.buzzTimer = d.state === 'dive' ? 0.16 : 0.36;
      res.buzzEvents.push({ x: d.x, diving: d.state === 'dive' });
    }

    if (d.state === 'crashing') {
      d.vy += GRAVITY * 0.65 * dt;
      d.x = clamp(d.x + d.vx * dt, 30, WORLD_WIDTH - 30);
      d.y += d.vy * dt;
      const gy = terrain.getTerrainY(d.x);
      if (d.y >= gy - 4) {
        d.alive = false;
        res.detonatedDrones.push({
          x: d.x,
          y: gy - 3,
          radius: d.kind === 'fpv' ? 68 : 26,
          damage: d.kind === 'fpv' ? 110 : 35,
        });
      }
      continue;
    }

    if (d.kind === 'recon') {
      // Orbit/hover above target area spotting enemies for mortar fire
      const desiredX = d.targetX + Math.sin(d.rotorPhase * 0.03) * 140;
      const desiredY = terrain.getTerrainY(d.x) - 235 + Math.cos(d.rotorPhase * 0.05) * 18;
      d.vx += clamp((desiredX - d.x) * 1.4 - d.vx * 1.2, -140, 140) * dt;
      d.vy += clamp((desiredY - d.y) * 2.2 - d.vy * 1.8, -120, 120) * dt;
      d.x = clamp(d.x + d.vx * dt, 60, WORLD_WIDTH - 60);
      d.y += d.vy * dt;

      if (d.state === 'patrol' && Math.abs(d.x - d.targetX) < 220) {
        d.state = 'spot';
      }
      if (d.state === 'spot' && Math.random() < dt * 0.14) {
        const hostile = soldiers.find(
          (s) => s.alive && s.faction !== d.faction && Math.abs(s.x - d.x) < 420
        );
        if (hostile) {
          res.spotRequests.push({ x: hostile.x, faction: d.faction });
        }
      }
      if (d.timer <= 0) {
        // Exfiltrate upward off map
        d.vy = -120;
        if (d.y < -100) d.alive = false;
      }
    } else {
      // FPV Strike Drone
      if (d.state === 'patrol') {
        const desiredY = terrain.getTerrainY(d.x) - 175;
        const dx = d.targetX - d.x;
        d.vx += clamp(Math.sign(dx) * 155 - d.vx * 0.9, -200, 200) * dt;
        d.vy += clamp((desiredY - d.y) * 2.5 - d.vy * 1.8, -140, 140) * dt;
        d.x = clamp(d.x + d.vx * dt, 60, WORLD_WIDTH - 60);
        d.y += d.vy * dt;

        // Lock onto enemy vehicle or infantry cluster within 360px
        if (Math.abs(dx) < 360 || d.timer <= 2.4) {
          const vehTarget = vehicles.find(
            (v) => !v.destroyed && v.faction !== d.faction && Math.abs(v.x - d.x) < 460
          );
          const infTarget = soldiers.find(
            (s) => s.alive && s.faction !== d.faction && s.inVehicleId === null && Math.abs(s.x - d.x) < 420
          );
          if (vehTarget) {
            d.targetX = vehTarget.x;
            d.targetY = vehTarget.y - 26;
          } else if (infTarget) {
            d.targetX = infTarget.x;
            d.targetY = infTarget.pose.chest.y;
          } else {
            d.targetY = terrain.getTerrainY(d.targetX) - 10;
          }
          d.state = 'dive';
        }
      } else if (d.state === 'dive') {
        const tx = d.targetX - d.x;
        const ty = d.targetY - d.y;
        const len = Math.hypot(tx, ty) || 1;
        const diveSpeed = 335;
        d.vx += ((tx / len) * diveSpeed - d.vx) * clamp(dt * 4.5, 0, 1);
        d.vy += ((ty / len) * diveSpeed - d.vy) * clamp(dt * 4.5, 0, 1);
        d.x = clamp(d.x + d.vx * dt, 30, WORLD_WIDTH - 30);
        d.y += d.vy * dt;

        const gy = terrain.getTerrainY(d.x);
        const hitVeh = vehicles.some(
          (v) => !v.destroyed && v.faction !== d.faction && Math.abs(d.x - v.x) < v.width * 0.45 && d.y >= v.y - v.height
        );
        if (d.y >= gy - 5 || hitVeh || len < 16) {
          d.alive = false;
          res.detonatedDrones.push({
            x: d.x,
            y: Math.min(d.y, gy - 3),
            radius: 88,
            damage: 185,
          });
        }
      }
    }
  }

  return res;
}

export function testProjectileHitDrone(
  prevPos: { x: number; y: number },
  currPos: { x: number; y: number },
  drone: Drone
): boolean {
  if (!drone.alive || drone.state === 'crashing') return false;
  const hit = pointToSegmentDist({ x: drone.x, y: drone.y }, prevPos, currPos);
  return hit.dist <= 13;
}
