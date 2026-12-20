import { GRAVITY } from '../core/constants';
import { clamp, type Vec2 } from '../core/math';
import type { BodyZone, RagdollBody, RagdollLink, RagdollNode, Soldier } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

let nextRagdollId = 1;

function makeNode(x: number, y: number, vx: number, vy: number, dt: number, radius = 3): RagdollNode {
  return {
    x,
    y,
    oldX: x - vx * dt,
    oldY: y - vy * dt,
    radius,
  };
}

/**
 * Spawns a full articulated Verlet ragdoll matching the soldier's current pose,
 * missing any severed limbs and preserving exact impact impulse!
 */
export function createSoldierRagdoll(
  soldier: Soldier,
  impulseX: number,
  impulseY: number,
  hitZone: BodyZone
): RagdollBody {
  const dt = 1 / 60;
  const p = soldier.pose;
  const baseVx = soldier.vx * 0.65;
  const baseVy = soldier.vy * 0.5;

  const zoneBoost = (zone: BodyZone): [number, number] => {
    if (zone === hitZone) return [impulseX, impulseY];
    return [impulseX * 0.35, impulseY * 0.35];
  };

  const [px, py] = zoneBoost('torso');
  const [hx, hy] = zoneBoost('head');
  const [lax, lay] = zoneBoost('leftArm');
  const [rax, ray] = zoneBoost('rightArm');
  const [llx, lly] = zoneBoost('leftLeg');
  const [rlx, rly] = zoneBoost('rightLeg');

  // Indices:
  // 0=pelvis, 1=chest, 2=head, 3=lElbow, 4=lHand, 5=rElbow, 6=rHand, 7=lKnee, 8=lFoot, 9=rKnee, 10=rFoot
  const nodes: RagdollNode[] = [
    makeNode(p.pelvis.x, p.pelvis.y, baseVx + px, baseVy + py, dt, 3.5),
    makeNode(p.chest.x, p.chest.y, baseVx + px * 1.1, baseVy + py * 1.1, dt, 3.5),
    makeNode(p.head.x, p.head.y, baseVx + hx, baseVy + hy, dt, 5.5),
    makeNode(p.leftElbow.x, p.leftElbow.y, baseVx + lax, baseVy + lay, dt, 2.5),
    makeNode(p.leftHand.x, p.leftHand.y, baseVx + lax, baseVy + lay, dt, 2.5),
    makeNode(p.rightElbow.x, p.rightElbow.y, baseVx + rax, baseVy + ray, dt, 2.5),
    makeNode(p.rightHand.x, p.rightHand.y, baseVx + rax, baseVy + ray, dt, 2.5),
    makeNode(p.leftKnee.x, p.leftKnee.y, baseVx + llx, baseVy + lly, dt, 2.8),
    makeNode(p.leftFoot.x, p.leftFoot.y, baseVx + llx, baseVy + lly, dt, 2.8),
    makeNode(p.rightKnee.x, p.rightKnee.y, baseVx + rlx, baseVy + rly, dt, 2.8),
    makeNode(p.rightFoot.x, p.rightFoot.y, baseVx + rlx, baseVy + rly, dt, 2.8),
  ];

  const linkDist = (a: number, b: number) =>
    Math.max(4, Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y));

  const links: RagdollLink[] = [
    { a: 0, b: 1, len: linkDist(0, 1), visible: true }, // Spine
    { a: 1, b: 2, len: linkDist(1, 2), visible: true }, // Neck
    // Left arm
    { a: 1, b: 3, len: linkDist(1, 3), visible: soldier.limbs.leftArmIntact },
    { a: 3, b: 4, len: linkDist(3, 4), visible: soldier.limbs.leftArmIntact },
    // Right arm
    { a: 1, b: 5, len: linkDist(1, 5), visible: soldier.limbs.rightArmIntact },
    { a: 5, b: 6, len: linkDist(5, 6), visible: soldier.limbs.rightArmIntact },
    // Left leg
    { a: 0, b: 7, len: linkDist(0, 7), visible: soldier.limbs.leftLegIntact },
    { a: 7, b: 8, len: linkDist(7, 8), visible: soldier.limbs.leftLegIntact },
    // Right leg
    { a: 0, b: 9, len: linkDist(0, 9), visible: soldier.limbs.rightLegIntact },
    { a: 9, b: 10, len: linkDist(9, 10), visible: soldier.limbs.rightLegIntact },
    // Structural spine rigidity & shoulder/hip cross-braces (invisible)
    { a: 0, b: 2, len: linkDist(0, 2) * 0.92, visible: false },
  ];

  return {
    id: nextRagdollId++,
    faction: soldier.faction,
    nodes,
    links,
    helmetOn: soldier.limbs.helmetOn,
    mudLevel: soldier.mudLevel,
    bloodPool: 0,
    life: 99999, // Persistent until pool cap evicts oldest/farthest corpse
    age: 0,
    sleeping: false,
    isSeveredPart: false,
    bleedEmitTimer: 0,
  };
}

/**
 * Creates a severed limb / head ragdoll piece launched violently away from the body!
 */
export function createSeveredLimbRagdoll(
  faction: Soldier['faction'],
  startA: Vec2,
  startB: Vec2,
  vx: number,
  vy: number,
  label: string,
  helmetOn = false
): RagdollBody {
  const dt = 1 / 60;
  const spinOffset = (Math.random() - 0.5) * 90;
  const nodes: RagdollNode[] = [
    makeNode(startA.x, startA.y, vx, vy - 50, dt, 3),
    makeNode(startB.x, startB.y, vx + spinOffset, vy - 95, dt, 3.5),
  ];
  const len = Math.max(8, Math.hypot(startB.x - startA.x, startB.y - startA.y));
  return {
    id: nextRagdollId++,
    faction,
    nodes,
    links: [{ a: 0, b: 1, len, visible: true }],
    helmetOn,
    mudLevel: 0.2,
    bloodPool: 0,
    life: 60, // Severed limbs linger for 60s before fading out
    age: 0,
    sleeping: false,
    isSeveredPart: true,
    partLabel: label,
    bleedEmitTimer: 0.02,
  };
}

/**
 * Steps Verlet integration, constraint relaxation, and terrain collision for ragdolls.
 */
export function stepRagdoll(
  body: RagdollBody,
  terrain: BattlefieldTerrain,
  dt: number,
  onBloodDrop?: (x: number, y: number, vx: number, vy: number) => void
): void {
  body.age = (body.age ?? 0) + dt;
  if (body.isSeveredPart) {
    body.life -= dt;
  }
  if (body.sleeping) {
    return;
  }

  const clampedDt = Math.min(dt, 0.033);
  const damping = 0.992;
  let maxDisp = 0;

  for (const n of body.nodes) {
    if (n.pinned) continue;
    const vx = (n.x - n.oldX) * damping;
    const vy = (n.y - n.oldY) * damping;
    maxDisp = Math.max(maxDisp, Math.abs(vx) + Math.abs(vy));
    n.oldX = n.x;
    n.oldY = n.y;
    n.x += vx;
    n.y += vy + GRAVITY * clampedDt * clampedDt;
  }

  // Constraint relaxation & terrain collisions
  for (let iter = 0; iter < 5; iter++) {
    for (const link of body.links) {
      if (!link.visible && iter > 1) continue;
      const a = body.nodes[link.a];
      const b = body.nodes[link.b];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.001;
      const diff = (link.len - d) / d;
      const half = 0.5 * diff;
      a.x -= dx * half;
      a.y -= dy * half;
      b.x += dx * half;
      b.y += dy * half;
    }

    for (const n of body.nodes) {
      const groundY = terrain.findSupportSurface(n.x, n.y, false, 10).y;
      if (n.y + n.radius > groundY) {
        const vx = n.x - n.oldX;
        const vy = n.y - n.oldY;
        n.y = groundY - n.radius;
        // Ground friction
        n.oldX = n.x - vx * 0.72;
        if (Math.abs(vy) > 1.8) {
          n.oldY = n.y + vy * 0.18;
        } else {
          n.oldY = n.y;
        }
        // Accumulate mud gently over time instead of caking freshly fallen bodies instantly
        body.mudLevel = Math.min(0.65, body.mudLevel + 0.002);
      }
    }
  }

  // Severed limbs emit trailing arterial blood arcs briefly while flying through the air
  if (body.isSeveredPart && body.age < 2.5 && onBloodDrop) {
    body.bleedEmitTimer -= dt;
    if (body.bleedEmitTimer <= 0) {
      body.bleedEmitTimer = 0.035;
      const n = body.nodes[0];
      const vx = (n.x - n.oldX) * 40;
      const vy = (n.y - n.oldY) * 40;
      onBloodDrop(n.x, n.y, -vx * 0.25 + (Math.random() - 0.5) * 35, -vy * 0.25 - 30);
    }
  }

  // Ground blood pooling beneath corpse (subtle soak)
  const root = body.nodes[0];
  const rootGround = terrain.getTerrainY(root.x);
  if (Math.abs(root.y - rootGround) < 12 && body.bloodPool < 1) {
    body.bloodPool += dt * 0.35;
    if (Math.random() < dt * 0.9) {
      terrain.addBloodDecal(root.x + (Math.random() - 0.5) * 10, clamp(4 + body.bloodPool * 6, 3, 10));
    }
  }

  // Sleep settled ragdolls after ~4s so retaining 80 corpses stays silky smooth
  if (body.age >= 4.0 && maxDisp < 0.28) {
    body.sleeping = true;
  }
}
