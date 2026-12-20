import { clamp } from '../core/math';
import type { Faction, Soldier } from '../core/types';
import { saySoldierLine } from './ai';
import { MG_NEST_LINES } from './dialogueBank';
import type { WorldSimulation } from './worldSim';
export function stepFrontlineNodes(sim: WorldSimulation, dt: number): void {
    // 1. Lightweight AI Logistics: nearby riflemen/medics repair damaged armor & top up depleted MG nests!
    for (const s of sim.soldiers) {
      if (!s.alive || s.isPlayer || s.downed || (s.bleedCollapseTimer ?? 0) > 0 || s.inVehicleId !== null || s.desertionState !== 'normal') continue;
      if (s.role !== 'rifleman' && s.role !== 'medic') continue;
      for (const v of sim.vehicles) {
        if (v.destroyed || v.faction !== s.faction || (!v.immobilized && v.hp >= v.maxHp * 0.85)) continue;
        if (Math.abs(v.x - s.x) < 95) {
          v.hp = Math.min(v.maxHp, v.hp + 12 * dt);
          if (v.immobilized && v.hp >= v.maxHp * 0.55) {
            v.immobilized = false;
            saySoldierLine(s, `${v.callsign} 履带抢修好了！`, 2.6, 2);
          }
          break;
        }
      }
      if (s.role === 'rifleman') {
        for (const n of sim.nodes) {
          if (n.kind !== 'mg_nest' || n.faction !== s.faction) continue;
          if (Math.abs(n.x - s.x) >= 88) continue;
          // Engineers/riflemen slowly rebuild damaged/collapsed sandbag MG nests too!
          if (n.hp < n.maxHp) {
            n.hp = Math.min(n.maxHp, n.hp + 18 * dt);
            if (n.hp >= n.maxHp * 0.45 && n.ammo < 40) {
              n.ammo = 60;
              saySoldierLine(s, '机枪沙袋重新垒起来了！', 2.4, 2);
            }
            break;
          }
          if (n.ammo < 140) {
            n.ammo = Math.min(n.maxAmmo, n.ammo + 5.5 * dt);
            if (n.ammo > 35 && n.ammo < 37 && s.aiBarkTimer <= 0) {
              s.aiBarkTimer = 8;
              saySoldierLine(s, MG_NEST_LINES[(s.id + n.id) % MG_NEST_LINES.length], 2.4, 2);
            }
            break;
          }
        }
      }
    }

    // 2. Heavy MG nests: real AI gunnery, barrel heat cooling/steam, and dynamic capture/flip!
    for (const n of sim.nodes) {
      if (n.cooldown > 0) n.cooldown = Math.max(0, n.cooldown - dt);

      // Active enemy mortar emplacement actually launches visible high-angle barrages (destructible!)
      if (n.kind === 'mortar_pit' && n.hp > 0 && sim.mode === 'campaign' && !sim.victory) {
        if (n.cooldown <= 0 && sim.director.battlePhase === 'clash') {
          const targetAlly = sim.soldiers.find(
            (s) => s.alive && s.faction === 'allies' && s.x > 25500 && Math.abs(s.x - n.x) < 11000
          );
          if (targetAlly) {
            n.cooldown = 19 + Math.random() * 10;
            const aimX = clamp(targetAlly.x + (Math.random() - 0.5) * 320, 25000, n.x - 180);
            sim.artilleryStrikes.push({
              x: aimX,
              warningTimer: 2.35,
              totalWarning: 2.35,
              faction: 'enemies',
              fired: false,
            });
            sim.audio.playShellWhistle(aimX);
            // Launch muzzle puff climbing skyward from the mortar tube
            for (let k = 0; k < 5; k++) {
              sim.particles.push({
                x: n.x + 22,
                y: n.y - 34,
                vx: -25 + (Math.random() - 0.5) * 28,
                vy: -135 - Math.random() * 65,
                size: 7 + Math.random() * 5,
                life: 0.9,
                maxLife: 0.9,
                kind: 'smoke',
                color: '#dcd8ce',
                gravityScale: -0.05,
                rot: 0,
                vRot: 0.4,
                alpha: 0.52,
              });
            }
          } else {
            n.cooldown = 4;
          }
        }
        continue;
      }

      if (n.kind !== 'mg_nest' || n.hp <= 0) continue;

      const relT = sim.mgReloadTimer.get(n.id) ?? 0;
      if (relT > 0) {
        const nextRel = Math.max(0, relT - dt);
        sim.mgReloadTimer.set(n.id, nextRel);
        if (nextRel <= 0) {
          sim.mgBeltFired.set(n.id, 0);
          sim.audio.playBoltCycle(n.x, true);
        }
      }

      const prevHeat = sim.mgHeat.get(n.id) ?? 0;
      const nextHeat = Math.max(0, prevHeat - dt * 0.16);
      sim.mgHeat.set(n.id, nextHeat);
      if (nextHeat > 0.45 && Math.random() < dt * (nextHeat > 0.72 ? 15 : 8)) {
        const dir = n.faction === 'allies' ? 1 : -1;
        const hot = nextHeat > 0.72;
        sim.particles.push({
          x: n.x + dir * (16 + Math.random() * 10),
          y: n.y - 28,
          vx: (Math.random() - 0.5) * 16,
          vy: (hot ? -32 : -22) - Math.random() * 16,
          size: hot ? 5.2 + Math.random() * 3.8 : 3.5 + Math.random() * 2.5,
          life: hot ? 0.95 : 0.75,
          maxLife: hot ? 0.95 : 0.75,
          kind: 'smoke',
          color: '#d8ddd8',
          gravityScale: -0.035,
          rot: 0,
          vRot: 0.3,
          alpha: hot ? 0.44 : 0.32,
        });
      }

      // Dynamic capture/flip when opposing infantry overrun an undefended MG nest!
      if (n.x > 13000) {
        const oppFaction: Faction = n.faction === 'allies' ? 'enemies' : 'allies';
        const defenders = sim.soldiers.filter(
          (s) => s.alive && !s.downed && s.faction === n.faction && Math.abs(s.x - n.x) < 135
        ).length;
        const attackers = sim.soldiers.filter(
          (s) => s.alive && !s.downed && s.faction === oppFaction && Math.abs(s.x - n.x) < 135
        ).length;
        if (attackers > 0 && defenders === 0) {
          const cap = (sim.mgCaptureTimer.get(n.id) ?? 0) + dt;
          sim.mgCaptureTimer.set(n.id, cap);
          if (cap >= 2.2) {
            sim.mgCaptureTimer.set(n.id, 0);
            n.faction = oppFaction;
            n.operatorId = null;
            n.ammo = Math.max(n.ammo, 90);
            for (const s of sim.soldiers) {
              if (s.operatingNodeId === n.id) s.operatingNodeId = null;
            }
            sim.events.unshift({
              id: Date.now() % 100000,
              title: oppFaction === 'allies' ? `已夺取 ${n.name} · 可按 [E] 调转机枪开火` : `警报：${n.name} 失守被敌军占领！`,
              kind: 'counterattack',
              x: n.x,
              timer: 6.5,
              duration: 6.5,
            });
            sim.audio.playOfficerWhistle(n.x, true);
          }
        } else {
          sim.mgCaptureTimer.set(n.id, Math.max(0, (sim.mgCaptureTimer.get(n.id) ?? 0) - dt * 0.6));
        }
      }

      // Release dead/departed operator cleanly
      const playerOp = sim.getPlayer();
      if (playerOp && playerOp.alive && playerOp.operatingNodeId === n.id) {
        n.operatorId = playerOp.id;
        continue;
      }
      const existingCandidate = n.operatorId !== null ? sim.getSoldierById(n.operatorId) : undefined;
      const existingOp =
        existingCandidate &&
        existingCandidate.alive &&
        !existingCandidate.isPlayer &&
        !existingCandidate.downed &&
        existingCandidate.faction === n.faction &&
        Math.abs(existingCandidate.x - n.x) < 62
          ? existingCandidate
          : undefined;
      let gunner = existingOp;
      if (!gunner) {
        gunner = sim.soldiers.find(
          (s) =>
            s.alive &&
            !s.isPlayer &&
            !s.downed &&
            s.faction === n.faction &&
            (s.role === 'mg_gunner' || s.role === 'rifleman') &&
            s.desertionState === 'normal' &&
            Math.abs(s.x - n.x) < 62
        );
        n.operatorId = gunner ? gunner.id : null;
      }
      if (!gunner || n.ammo <= 0 || nextHeat > 0.96 || n.cooldown > 0 || (sim.mgReloadTimer.get(n.id) ?? 0) > 0) continue;

      // Acquire closest hostile in clear firing arc
      const dir: 1 | -1 = n.faction === 'allies' ? 1 : -1;
      let target: Soldier | undefined;
      let bestDist = 820;
      for (const e of sim.soldiers) {
        if (!e.alive || e.faction === n.faction || e.inVehicleId !== null) continue;
        const dx = (e.x - n.x) * dir;
        if (dx < 36 || dx > bestDist) continue;
        if (!sim.terrain.raycastTerrain(n.x + dir * 24, n.y - 26, e.pose.chest.x, e.pose.chest.y)) {
          bestDist = dx;
          target = e;
        }
      }
      if (!target) continue;

      gunner.facing = dir;
      gunner.stance = 'crouch';
      const rawAng = Math.atan2(target.pose.chest.y - (n.y - 26), target.pose.chest.x - n.x);
      gunner.aimAngle = dir === 1 ? clamp(rawAng, -0.55, 0.55) : Math.PI + clamp(Math.atan2(Math.sin(rawAng - Math.PI), Math.cos(rawAng - Math.PI)), -0.55, 0.55);
      n.ammo = Math.max(0, n.ammo - 1);
      n.cooldown = 0.13;
      const beltCount = (sim.mgBeltFired.get(n.id) ?? 0) + 1;
      if (beltCount >= 45 && n.ammo > 0) {
        // Authentic MG belt-swap reload window (~3.2s) creating real tactical push openings!
        sim.mgBeltFired.set(n.id, 0);
        sim.mgReloadTimer.set(n.id, 3.2);
        sim.audio.playHatchClank(n.x, true);
        saySoldierLine(gunner, '打空一条弹链！掩护我换弹链！', 2.8, 3);
      } else {
        sim.mgBeltFired.set(n.id, beltCount);
      }
      sim.mgHeat.set(n.id, clamp(nextHeat + 0.045, 0, 1));
      const shotAng = gunner.aimAngle + (Math.random() - 0.5) * 0.065;
      const mx = n.x + Math.cos(shotAng) * 29;
      const my = n.y - 26 + Math.sin(shotAng) * 29;
      sim.projectiles.push({
        id: sim.nextMgProjId++,
        ownerId: gunner.id,
        faction: n.faction,
        weaponId: 'lmg',
        x: mx,
        y: my,
        prevX: mx,
        prevY: my,
        vx: Math.cos(shotAng) * 1680,
        vy: Math.sin(shotAng) * 1680,
        damage: 42,
        knockback: 165,
        dismemberFactor: 0.2,
        penetrationLeft: 1,
        blastRadius: 0,
        isTracer: true,
        life: 1.5,
        hitIds: [],
      });
      sim.audio.playGunshot(mx, 0.8, true);
      sim.spawnMuzzleParticles(mx, my, shotAng, true);
      sim.spawnBrassCasing(n.x - dir * 2, n.y - 22, -dir);
    }
  }
