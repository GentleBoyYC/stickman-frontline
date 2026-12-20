import { WORLD_WIDTH } from '../core/constants';
import { clamp, dist, pointToSegmentDist } from '../core/math';
import type { BodyZone, Faction, Soldier } from '../core/types';
import { startBoardingVehicle, startExitingVehicle } from '../entities/boarding';
import { createGrenade } from '../entities/interactables';
import { testProjectileHitDrone } from '../entities/drones';
import { applyDamageToSoldier, testProjectileHitSoldier, tryFireSoldierWeapon } from '../entities/weapons';
import { spawnSandDust, spawnShrapnelBurst, spawnWoodSplinters } from './particleFx';
import type { WorldSimulation } from './worldSim';
export function findCrosshairTargetedDeserter(sim: WorldSimulation, 
    mouseWorldX: number,
    mouseWorldY: number,
    shooterFaction: Faction
  ): number | null {
    const cursor = { x: mouseWorldX, y: mouseWorldY };
    for (const s of sim.soldiers) {
      if (
        !s.alive ||
        s.faction !== shooterFaction ||
        (s.desertionState !== 'fleeing' && s.desertionState !== 'surrendered') ||
        s.inVehicleId !== null
      ) {
        continue;
      }
      const bodyDist = pointToSegmentDist(
        cursor,
        { x: s.x, y: s.y },
        { x: s.pose.head.x, y: s.pose.head.y - 12 }
      ).dist;
      const chestDist = dist(cursor, s.pose.chest);
      if (bodyDist <= 30 || chestDist <= 30) {
        return s.id;
      }
    }
    return null;
  }

export function performMeleeStrike(sim: WorldSimulation, attacker: Soldier, withShovel: boolean): void {
    attacker.meleeCooldown = 0.45;
    attacker.meleeAnimTimer = 0.24;
    if (attacker.isPlayer && sim.mode === 'tutorial') sim.tutorialFlags.meleed = true;
    sim.audio.playMeleeWhoosh(attacker.x);

    // Also clear barbed wire directly ahead with shovel/rifle butt
    for (const obs of sim.terrain.obstacles) {
      if (obs.kind === 'wire' && Math.abs(obs.x - (attacker.x + attacker.facing * 24)) < 38) {
        obs.hp -= withShovel ? 75 : 40;
      }
    }
    sim.terrain.obstacles = sim.terrain.obstacles.filter((o) => o.hp > 0);

    for (const s of sim.soldiers) {
      if (!s.alive || s.faction === attacker.faction || s.inVehicleId !== null) continue;
      const dx = (s.x - attacker.x) * attacker.facing;
      if (dx >= -12 && dx <= 54 && Math.abs(s.y - attacker.y) < 42) {
        const dmg = withShovel ? 68 : 48;
        const out = applyDamageToSoldier(
          s,
          'torso',
          dmg,
          attacker.facing * 310,
          -120,
          0.05,
          s.pose.chest,
          sim.terrain
        );
        s.hitStunTimer = 0.55; // Knock staggered enemy off aim!
        sim.spawnBloodParticles(s.pose.chest.x, s.pose.chest.y, attacker.facing * 140, -50, 9);
        sim.audio.playFleshImpact(s.pose.chest.x, false);
        for (const rag of out.spawnedRagdolls) sim.ragdolls.push(rag);
        if (out.killed) {
          attacker.kills++;
          s.deathReason = withShovel ? '死于工兵铲近战' : '死于近身搏斗';
          sim.handleSoldierFatality(s);
          sim.recordKill(s.faction);
          sim.maybeSpawnLootPickup(s.x, s.y);
          sim.triggerWitnessReactions(s);
        }
        break;
      }
    }
  }

export function applySoldierActions(sim: WorldSimulation, 
    s: Soldier,
    firePressed: boolean,
    fireHeld: boolean,
    throwFrag: boolean,
    throwSmoke: boolean,
    digTrench: boolean,
    healSelf: boolean,
    healTargetId: number | null,
    boardVehicleId: number | null,
    exitVehicle: boolean,
    targetedDeserterId: number | null = null,
    fragPower = 0.65,
    smokePower = 0.65
  ): void {
    if (exitVehicle && s.inVehicleId !== null && !s.boarding) {
      const v = sim.getVehicleById(s.inVehicleId);
      if (v && !v.destroyed) {
        startExitingVehicle(s, v);
      } else {
        sim.forceExitVehicle(s);
      }
      return;
    }

    if (boardVehicleId !== null && s.inVehicleId === null && !s.boarding) {
      const v = sim.getVehicleById(boardVehicleId);
      if (v && !v.destroyed && v.passengerIds.length < 5) {
        startBoardingVehicle(s, v);
      }
      return;
    }

    if (healTargetId !== null && s.bandages > 0 && s.healMode === 'none') {
      const target = sim.getSoldierById(healTargetId);
      if (target && target.alive) {
        const dur = s.role === 'medic' ? 1.6 : 2.5;
        s.healMode = 'ally';
        s.healProgress = 0;
        s.healDuration = dur;
        s.bandageTimer = dur;
        s.healingTargetId = target.id;
        s.stance = 'crouch';
        s.facing = target.x >= s.x ? 1 : -1;
        sim.audio.playBandageWrap(s.x);
        return;
      }
    }

    if (healSelf && s.bandages > 0 && s.healMode === 'none' && (s.bleedRate > 0 || s.hp < s.maxHp)) {
      const dur = s.role === 'medic' ? 1.45 : 2.2;
      s.healMode = 'self';
      s.healProgress = 0;
      s.healDuration = dur;
      s.bandageTimer = dur;
      s.healingTargetId = null;
      if (!s.downed && s.stance !== 'prone') s.stance = 'crouch';
      sim.audio.playBandageWrap(s.x);
      return;
    }

    if (digTrench && s.digCooldown <= 0 && s.onGround && !s.climb.active) {
      s.digCooldown = s.role === 'sapper' ? 0.16 : 0.28;
      const digX = s.x + s.facing * 22;
      const dug = sim.terrain.digTrench(digX, s.facing, 30, s.role === 'sapper' ? 12.5 : 9.5);
      if (dug) {
        if (s.isPlayer && sim.mode === 'tutorial') sim.tutorialFlags.dugTrench = true;
        sim.audio.playDigDirt(digX);
        sim.spawnDirtParticles(digX, sim.terrain.getTerrainY(digX), 8);
      }
    }

    if (throwFrag && s.fragGrenades > 0) {
      if (s.isPlayer && sim.mode === 'tutorial') sim.tutorialFlags.threwGrenade = true;
      s.fragGrenades -= 1;
      const ang = s.aimAngle - s.facing * 0.25;
      const spd = 240 + fragPower * 380;
      sim.grenades.push(
        createGrenade(
          s.id,
          s.faction,
          'frag',
          s.pose.chest.x + s.facing * 10,
          s.pose.chest.y - 4,
          Math.cos(ang) * spd + s.vx * 0.3,
          Math.sin(ang) * spd - 95 - fragPower * 70
        )
      );
      sim.audio.playActionConfirm(s.x);
    }

    if (throwSmoke && s.smokeGrenades > 0) {
      if (s.isPlayer && sim.mode === 'tutorial') sim.tutorialFlags.threwGrenade = true;
      s.smokeGrenades -= 1;
      const ang = s.aimAngle - s.facing * 0.25;
      const spd = 230 + smokePower * 360;
      sim.grenades.push(
        createGrenade(
          s.id,
          s.faction,
          'smoke',
          s.pose.chest.x + s.facing * 10,
          s.pose.chest.y - 4,
          Math.cos(ang) * spd,
          Math.sin(ang) * spd - 90 - smokePower * 60
        )
      );
    }

    const fireRes = tryFireSoldierWeapon(s, firePressed, fireHeld, sim.terrain);
    if (fireRes.emptyClick) {
      sim.audio.playEmptyClick(s.x);
    } else if (fireRes.fired && fireRes.projectile && fireRes.spec && fireRes.muzzlePos && fireRes.aimAngle !== undefined) {
      fireRes.projectile.targetedDeserterId = targetedDeserterId;
      s.lastCombatTimer = 8.5;
      sim.projectiles.push(fireRes.projectile);
      sim.audio.playGunshot(fireRes.muzzlePos.x, fireRes.spec.soundPitch, fireRes.spec.heavyWeapon);
      if (fireRes.spec.id === 'rifle' || fireRes.spec.id === 'sniper') {
        sim.scheduledSounds.push({
          timer: fireRes.spec.id === 'sniper' ? 0.34 : 0.24,
          kind: fireRes.spec.id === 'sniper' ? 'bolt_heavy' : 'bolt',
          x: s.x,
        });
      }
      const wId = fireRes.spec.id;
      const flashR =
        wId === 'at_launcher' ? 152 :
        wId === 'sniper' ? 124 :
        wId === 'lmg' ? 104 :
        wId === 'rifle' ? 88 :
        wId === 'assault' ? 74 :
        wId === 'smg' ? 56 : 46;
      const flashDur =
        wId === 'at_launcher' || wId === 'sniper' ? 0.13 :
        wId === 'lmg' || wId === 'rifle' ? 0.1 : 0.075;
      sim.spawnMuzzleParticles(fireRes.muzzlePos.x, fireRes.muzzlePos.y, fireRes.aimAngle, fireRes.spec.heavyWeapon);
      sim.pushLightFlash(
        fireRes.muzzlePos.x,
        fireRes.muzzlePos.y,
        flashR,
        fireRes.spec.heavyWeapon ? 'rgba(255, 192, 92, 0.8)' : 'rgba(255, 212, 128, 0.56)',
        flashDur
      );
      sim.spawnBrassCasing(s.pose.chest.x, s.pose.chest.y, -s.facing);
      if (s.isPlayer) {
        const shakeAmt =
          wId === 'at_launcher' ? 6.4 :
          wId === 'sniper' ? 5.2 :
          wId === 'lmg' ? 3.5 :
          wId === 'rifle' ? 3.0 :
          wId === 'assault' ? 2.2 :
          wId === 'smg' ? 1.5 : 1.2;
        sim.screenShake = Math.max(sim.screenShake, shakeAmt);
      }
      // Alert/suppress enemies near bullet path
      for (const other of sim.soldiers) {
        if (other.alive && other.faction !== s.faction && Math.abs(other.x - s.x) < 620) {
          other.suppression = clamp(other.suppression + 0.16, 0, 1);
        }
      }
    }
  }

export function stepProjectiles(sim: WorldSimulation, dt: number): void {
    const projs = sim.projectiles;
    let write = 0;

    for (let pi = 0; pi < projs.length; pi++) {
      const p = projs[pi];
      p.life -= dt;
      if (p.life <= 0) continue;

      p.prevX = p.x;
      p.prevY = p.y;
      if (p.weaponId === 'at_launcher') {
        p.vy += 120 * dt;
        // Rocket trail smoke
        if (Math.random() < 0.85) {
          sim.particles.push({
            x: p.x,
            y: p.y,
            vx: -p.vx * 0.08 + (Math.random() - 0.5) * 30,
            vy: -p.vy * 0.08 + (Math.random() - 0.5) * 30,
            size: 7 + Math.random() * 6,
            life: 0.45,
            maxLife: 0.45,
            kind: 'smoke',
            color: '#d4d0c8',
            gravityScale: -0.05,
            rot: 0,
            vRot: 0,
            alpha: 0.6,
          });
        }
      } else if (p.isShrapnel) {
        p.vy += 680 * dt; // Heavy jagged steel fragments drop sharply across craters
      } else {
        p.vy += 260 * dt; // Subtle realistic bullet drop
      }

      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.x < 0 || p.x > WORLD_WIDTH) continue;

      // 1. Check vehicle hull collisions (Tanks deflect small-arms fire!)
      let hitVehicle = false;
      for (const v of sim.vehicles) {
        if (v.destroyed || v.faction === p.faction) continue;
        if (Math.abs(p.x - v.x) < v.width * 0.48 && p.y > v.y - v.height && p.y < v.y + 12) {
          hitVehicle = true;
          const isHeavyAT = p.blastRadius > 0 || p.isTankShell || p.isAutocannon || p.weaponId === 'sniper';
          if (v.kind === 'tank' && !isHeavyAT) {
            // Small arms spark and ricochet harmlessly off tank armor!
            sim.spawnSparkParticles(p.x, p.y, -p.vx * 0.25, -p.vy * 0.25 - 60, 5);
            sim.audio.playArmorRicochet(p.x);
            sim.audio.playMaterialImpact(p.x, 'metal');
            if (sim.mode === 'training_range') {
              sim.hitPopups.push({ x: p.x, y: p.y - 8, vy: -34, text: '跳弹', color: '#e6cf85', life: 0.75, maxLife: 0.75 });
            }
            break;
          }
          const armorDmg = p.isAutocannon
            ? (v.kind === 'tank' ? p.damage * 0.28 : p.damage * 0.72)
            : p.blastRadius > 0
            ? p.damage
            : v.kind === 'tank'
            ? p.damage * 0.25
            : p.damage * 0.14;
          v.hp -= armorDmg;
          sim.spawnSparkParticles(p.x, p.y, -p.vx * 0.15, -p.vy * 0.15, 7);
          sim.audio.playMaterialImpact(p.x, 'metal');
          const insideHitVeh = sim.getPlayer();
          if (insideHitVeh && insideHitVeh.alive && insideHitVeh.inVehicleId === v.id) {
            sim.audio.playArmorCabinThud(v.x);
            sim.screenShake = Math.max(sim.screenShake, p.blastRadius > 0 ? 10 : 5);
          }
          if (sim.mode === 'training_range') {
            sim.hitPopups.push({ x: p.x, y: p.y - 10, vy: -38, text: `装甲 -${Math.round(armorDmg)}`, color: '#ffbe6b', life: 0.85, maxLife: 0.85 });
          }
          if (p.blastRadius > 0) {
            const bLabel = p.isAutocannon
              ? '死于 30mm 机炮破片'
              : p.isTankShell
              ? '死于坦克主炮爆炸'
              : p.weaponId === 'at_launcher'
              ? '死于反坦克火箭弹'
              : '死于爆炸冲击';
            triggerExplosion(sim, p.x, p.y, p.blastRadius, p.damage, p.dismemberFactor, false, p.faction, undefined, bLabel);
          }
          if (v.hp < v.maxHp * 0.45 && !v.immobilized && v.hp > 0) {
            v.immobilized = true;
            sim.events.unshift({
              id: Date.now() % 100000,
              title: `${v.callsign} 履带/引擎受损停驶 · 需下车作战或抢修`,
              kind: 'ifv_damaged',
              x: v.x,
              timer: 7,
              duration: 7,
            });
          } else if (v.hp <= 0) {
            v.destroyed = true;
            if (v.faction === 'enemies') sim.enemyVehiclesDestroyed++;
            triggerExplosion(sim, v.x, v.y - 25, 165, 200, 1.15, true, undefined, undefined, '死于战车殉爆');
          }
          break;
        }
      }
      if (hitVehicle) continue;

      // 1b. Check airborne Drones!
      let hitDrone = false;
      for (const d of sim.drones) {
        if (!d.alive || d.faction === p.faction) continue;
        if (testProjectileHitDrone({ x: p.prevX, y: p.prevY }, { x: p.x, y: p.y }, d)) {
          hitDrone = true;
          if (p.blastRadius > 0) {
            // High-explosive / 30mm autocannon / tank shell detonating mid-air on a drone!
            d.hp -= p.damage;
            triggerExplosion(sim, d.x, d.y, p.blastRadius, p.damage, p.dismemberFactor, false, p.faction);
            if (d.hp <= 0) {
              d.alive = false;
            }
          } else {
            d.hp -= p.damage;
            sim.spawnSparkParticles(d.x, d.y, p.vx * 0.1, -60, 6);
            if (d.hp <= 0) {
              d.state = 'crashing';
              d.vx = p.vx * 0.18;
              d.vy = -40;
            }
          }
          break;
        }
      }
      if (hitDrone) continue;

      // 1c. Check reinforced HQ Bunker (small arms ricochet; heavy AT/cannon/blast damages concrete)
      const hq = sim.getEnemyHq();
      if (hq && hq.hp > 0 && p.faction !== hq.faction) {
        if (Math.abs(p.x - hq.x) < 120 && p.y > hq.y - 118 && p.y < hq.y + 8) {
          const isHeavy = p.blastRadius > 0 || p.isTankShell || p.isAutocannon;
          if (!isHeavy) {
            sim.spawnSparkParticles(p.x, p.y, -p.vx * 0.22, -p.vy * 0.22 - 50, 5);
            sim.audio.playArmorRicochet(p.x);
            sim.audio.playMaterialImpact(p.x, 'concrete');
            if (p.ownerId === sim.playerId && sim.hqSmallArmsHintCooldown <= 0) {
              sim.hqSmallArmsHintCooldown = 12;
              sim.events.unshift({
                id: Date.now() % 100000,
                title: '普通子弹无法穿透要塞混凝土 · 需重武器或贴近 [E] 安放炸药',
                kind: 'supply_critical',
                x: hq.x,
                timer: 5.5,
                duration: 5.5,
              });
            }
          } else {
            sim.spawnDirtParticles(p.x, p.y, 10);
            sim.spawnSparkParticles(p.x, p.y, -p.vx * 0.15, -80, 6);
            if (p.blastRadius > 0) {
              triggerExplosion(sim, p.x, p.y, p.blastRadius, p.damage, p.dismemberFactor, false, p.faction);
            } else {
              sim.damageEnemyHq(p.isAutocannon ? p.damage * 0.95 : p.damage, p.x);
            }
          }
          continue;
        }
      }

      // 2. Check obstacle sandbags/tank traps/tree stumps (with sandy dust & wood splinter debris!)
      let consumedByObstacle = false;
      for (const obs of sim.terrain.obstacles) {
        if (obs.hp <= 0 || obs.kind === 'wire') continue;
        if (Math.abs(p.x - obs.x) < obs.width * 0.5 && p.y > obs.y - obs.height && p.y <= obs.y + 4) {
          if (obs.kind === 'tree_stump') {
            obs.hp -= p.damage * 0.5;
            spawnWoodSplinters(sim.particles, p.x, p.y, 5);
            sim.audio.playMaterialImpact(p.x, 'dirt');
            if (p.blastRadius > 0) {
              triggerExplosion(sim, p.x, p.y, p.blastRadius, p.damage, p.dismemberFactor, false, p.faction);
            }
            consumedByObstacle = true;
            break;
          }
          obs.hp -= p.damage;
          if (obs.kind === 'tank_trap' || obs.kind === 'wreck') {
            sim.spawnSparkParticles(p.x, p.y, -p.vx * 0.2, -p.vy * 0.2 - 50, 5);
            sim.audio.playMaterialImpact(p.x, 'metal');
          } else if (obs.kind === 'sandbag') {
            spawnSandDust(sim.particles, p.x, p.y, 4);
            sim.spawnDirtParticles(p.x, p.y, 2);
            sim.audio.playMaterialImpact(p.x, 'dirt');
          } else {
            sim.spawnDirtParticles(p.x, p.y, 4);
            sim.audio.playMaterialImpact(p.x, 'dirt');
          }
          if (p.blastRadius > 0) {
            const bLabel = p.isAutocannon
              ? '死于 30mm 机炮破片'
              : p.isTankShell
              ? '死于坦克主炮爆炸'
              : p.weaponId === 'at_launcher'
              ? '死于反坦克火箭弹'
              : '死于爆炸冲击';
            triggerExplosion(sim, p.x, p.y, p.blastRadius, p.damage, p.dismemberFactor, false, p.faction, undefined, bLabel);
          }
          consumedByObstacle = true;
          break;
        }
      }
      if (consumedByObstacle) continue;

      // 2a. Bullets/shrapnel shooting an armed landmine or tripwire set it off!
      let hitMine = false;
      for (const m of sim.mines) {
        if (!m.armed) continue;
        if (Math.abs(p.x - m.x) < 16 && Math.abs(p.y - (m.y - 6)) < 16) {
          m.armed = false;
          hitMine = true;
          triggerExplosion(
            sim,
            m.x,
            m.y - 4,
            m.kind === 'at_mine' ? 112 : 82,
            m.kind === 'at_mine' ? 280 : 185,
            1.25,
            true,
            p.faction,
            undefined,
            m.kind === 'at_mine' ? '触雷身亡' : '触发绊雷身亡'
          );
          break;
        }
      }
      if (hitMine) continue;

      // 2b. Near-miss bullet whiz/crack sound & suppression feedback on living player!
      const player = sim.getPlayer();
      if (player && player.alive && p.faction !== player.faction && !p.whizzedPlayer && player.inVehicleId === null) {
        const dPlayer = dist({ x: p.x, y: p.y }, player.pose.head);
        if (dPlayer < 88) {
          p.whizzedPlayer = true;
          sim.audio.playBulletCrack(p.x);
          player.suppression = clamp(player.suppression + 0.24, 0, 1);
        }
      }

      // 3. Check skeletal bone hits against ALL soldiers
      // Loyal teammates are ALWAYS immune; deserters can ONLY be hit if deliberately targeted!
      let consumed = false;
      for (const s of sim.soldiers) {
        if (!s.alive || p.hitIds.includes(s.id) || s.desertionState === 'captured') continue;
        if (s.faction === p.faction) {
          if (s.desertionState === 'normal' || p.targetedDeserterId !== s.id) continue;
        }
        const hit = testProjectileHitSoldier({ x: p.prevX, y: p.prevY }, { x: p.x, y: p.y }, s);
        if (hit) {
          p.hitIds.push(s.id);
          if (p.blastRadius > 0) {
            const bLabel = p.isAutocannon
              ? '死于 30mm 机炮直击'
              : p.isTankShell
              ? '死于坦克主炮直击'
              : p.weaponId === 'at_launcher'
              ? '死于反坦克火箭弹'
              : '死于爆炸冲击';
            triggerExplosion(
              sim,
              hit.point.x,
              hit.point.y,
              p.blastRadius,
              p.damage,
              p.dismemberFactor,
              true,
              p.faction,
              { soldierId: s.id, zone: hit.zone, vx: p.vx, vy: p.vy },
              bLabel
            );
            consumed = true;
            break;
          }

          const velLen = Math.hypot(p.vx, p.vy) || 1;
          const impX = (p.vx / velLen) * p.knockback;
          const impY = (p.vy / velLen) * p.knockback;

          const outcome = applyDamageToSoldier(
            s,
            hit.zone,
            p.damage,
            impX,
            impY,
            p.dismemberFactor,
            hit.point,
            sim.terrain
          );

          // Training Range floating hit zone & damage popup (never shown in Campaign!)
          if (sim.mode === 'training_range') {
            const zLabel = hit.zone === 'head' ? '头' : hit.zone === 'torso' ? '胸' : hit.zone.includes('Arm') ? '臂' : '腿';
            sim.hitPopups.push({
              x: hit.point.x,
              y: hit.point.y - 12,
              vy: -42,
              text: `${zLabel} ${Math.round(p.damage)}`,
              color: hit.zone === 'head' ? '#ff7d5c' : '#f2e6c8',
              life: 0.9,
              maxLife: 0.9,
            });
          }

          // Spawn rich directional blood splatter spray & crimson mist (never flashing body red!)
          sim.spawnBloodParticles(
            hit.point.x,
            hit.point.y,
            (p.vx / velLen) * 235,
            (p.vy / velLen) * 145 - 55,
            outcome.dismemberedZone ? 28 : 16
          );
          // Subtle crimson blood mist puff at exit wound
          sim.particles.push({
            x: hit.point.x + (p.vx / velLen) * 5,
            y: hit.point.y,
            vx: (p.vx / velLen) * 55,
            vy: -14,
            size: outcome.dismemberedZone ? 14 : 8,
            life: 0.28,
            maxLife: 0.28,
            kind: 'smoke',
            color: '#7a0a12',
            gravityScale: 0.04,
            rot: 0,
            vRot: 0,
            alpha: 0.55,
          });

          sim.audio.playFleshImpact(hit.point.x, Boolean(outcome.dismemberedZone));
          if (outcome.helmetPopped) {
            sim.audio.playHelmetPing(hit.point.x);
            sim.spawnSparkParticles(hit.point.x, hit.point.y, impX * 0.4, -120, 4);
          }

          for (const rag of outcome.spawnedRagdolls) {
            sim.ragdolls.push(rag);
          }

          if (outcome.killed) {
            const shooter = sim.getSoldierById(p.ownerId);
            if (shooter) shooter.kills++;
            if (p.isShrapnel) {
              s.deathReason = '被炮弹破片击中';
            } else if (p.isAutocannon) {
              s.deathReason = '死于 30mm 机炮直射';
            } else if (p.isTankShell) {
              s.deathReason = '死于坦克主炮直击';
            } else if (hit.zone === 'head') {
              s.deathReason = p.weaponId === 'sniper' ? '遭狙击手爆头' : '头部中弹';
            } else {
              const map: Record<string, string> = {
                sniper: '遭狙击步枪击中',
                lmg: '死于机枪火力扫射',
                smg: '死于冲锋枪近射',
                assault: '死于突击步枪射击',
                pistol: '死于手枪近距射击',
                at_launcher: '死于反坦克火箭弹',
              };
              s.deathReason = map[p.weaponId] ?? '躯干中弹';
            }
            sim.handleSoldierFatality(s);
            sim.recordKill(s.faction);
            sim.maybeSpawnLootPickup(s.x, s.y);
            sim.triggerWitnessReactions(s);
          }

          if (s.isPlayer) {
            sim.screenShake = Math.max(sim.screenShake, 7.5);
          }

          if (p.penetrationLeft > 0) {
            p.penetrationLeft -= 1;
            p.damage *= 0.65;
          } else {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) continue;

      // 4. Terrain raycast impact
      const terrainHit = sim.terrain.raycastTerrain(p.prevX, p.prevY, p.x, p.y);
      if (terrainHit) {
        if (p.blastRadius > 0) {
          const bLabel = p.isAutocannon
            ? '死于 30mm 机炮破片'
            : p.isTankShell
            ? '死于坦克主炮爆炸'
            : p.weaponId === 'at_launcher'
            ? '死于反坦克火箭弹'
            : '死于爆炸冲击';
          triggerExplosion(sim, terrainHit.x, terrainHit.y, p.blastRadius, p.damage, p.dismemberFactor, true, p.faction, undefined, bLabel);
        } else {
          sim.spawnDirtParticles(terrainHit.x, terrainHit.y, p.isAutocannon ? 9 : 4);
        }
        continue;
      }

      projs[write++] = p;
    }

    projs.length = write;
  }

export function triggerExplosion(sim: WorldSimulation,
    x: number,
    y: number,
    radius: number,
    maxDamage: number,
    dismemberFactor: number,
    carveTerrain: boolean,
    blastFaction?: Faction,
    directHit?: { soldierId: number; zone: BodyZone; vx: number; vy: number },
    causeLabel?: string
  ): void {
    const resolvedCause = causeLabel ?? (radius >= 90 ? '死于炮击' : '死于爆炸冲击');
    // Speed-of-sound delayed distant explosions (flash appears first, thunderous boom follows!)
    const blastDist = Math.abs(x - sim.cameraX);
    if (blastDist < 120) {
      sim.audio.playExplosion(x, radius);
    } else {
      sim.scheduledSounds.push({
        timer: clamp((blastDist - 120) / 950, 0.08, 1.65),
        kind: 'explosion',
        x,
        radius,
      });
    }
    const supportY = sim.terrain.findSupportSurface(x, y + 8, false, 16).y;
    const heightAboveGround = supportY - y;
    const isAirburst = heightAboveGround > 26;

    if (carveTerrain && radius >= 48 && heightAboveGround <= radius * 0.65) {
      sim.terrain.carveCrater(x, radius * 0.58, clamp(radius * 0.32, 16, 48), true);
    }

    // Visual jagged hot-steel fragmentation splinters & tumbling debris (360° in mid-air!)
    if (radius >= 34) {
      spawnShrapnelBurst(sim.particles, x, y, radius, sim.settings.quality === 'smooth', isAirburst);
    }

    // Real physical fragmentation slivers arcing outward (includes 30mm autocannon radius >= 45!)
    if (radius >= 45 && sim.projectiles.length < 180) {
      const sliverCount = Math.floor(clamp(radius * 0.068, 4, 12));
      const baseFaction: Faction = blastFaction ?? 'enemies';
      for (let i = 0; i < sliverCount; i++) {
        const ang = isAirburst
          ? ((i + Math.random() * 0.72) / sliverCount) * Math.PI * 2
          : -Math.PI * (0.04 + ((i + Math.random() * 0.7) / sliverCount) * 0.92);
        const spd = 560 + Math.random() * 440;
        sim.projectiles.push({
          id: sim.nextMgProjId++,
          ownerId: -999,
          faction: baseFaction,
          weaponId: 'pistol',
          x: x + Math.cos(ang) * 8,
          y: y - (isAirburst ? 0 : 6) + Math.sin(ang) * 8,
          prevX: x,
          prevY: y - (isAirburst ? 0 : 6),
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          damage: clamp(maxDamage * 0.24, 22, 48),
          knockback: 110,
          dismemberFactor: clamp(dismemberFactor * 0.45, 0.18, 0.65),
          penetrationLeft: 0,
          blastRadius: 0,
          isShrapnel: true,
          life: 0.34 + Math.random() * 0.24,
          hitIds: directHit ? [directHit.soldierId] : [],
        });
      }
    }

    // Defilade-inspired detonation: ground eruption OR full 360° spherical mid-air burst!
    sim.pushBlastEffect(x, y, radius, isAirburst, supportY);
    sim.pushLightFlash(
      x,
      y - (isAirburst ? 0 : 12),
      radius * 2.1,
      'rgba(255, 192, 102, 0.92)',
      clamp(0.12 + radius * 0.0006, 0.12, 0.24)
    );
    const isSmoothBlast = sim.settings.quality === 'smooth';
    if (!isAirburst) {
      // Steep high-velocity dark mud & earth clod eruption column (classic trench-shell geyser!)
      const plumeCount = isSmoothBlast
        ? Math.floor(clamp(radius * 0.075, 5, 10))
        : Math.floor(clamp(radius * 0.15, 10, 24));
      for (let g = 0; g < plumeCount; g++) {
        const cone = (Math.random() - 0.5) * Math.min(0.62, 0.24 + radius * 0.002);
        const speed = 260 + Math.random() * clamp(radius * 3.1, 180, 460);
        sim.particles.push({
          x: x + (Math.random() - 0.5) * Math.min(28, radius * 0.24),
          y: y - 4,
          vx: Math.sin(cone) * speed,
          vy: -Math.cos(cone) * speed,
          size: 3.0 + Math.random() * 5.2,
          life: 1.05 + Math.random() * 0.85,
          maxLife: 1.9,
          kind: 'dirt',
          color: g % 3 === 0 ? '#16120e' : g % 2 === 0 ? '#2b221a' : '#3e3226',
          gravityScale: 1.18,
          rot: Math.random() * 6,
          vRot: (Math.random() - 0.5) * 11,
          alpha: 0.96,
        });
      }

      // Ground-hugging gritty blast dust wave skimming laterally along the mud
      const skirtCount = isSmoothBlast ? 4 : 8;
      for (let k = 0; k < skirtCount; k++) {
        const side = k % 2 === 0 ? 1 : -1;
        sim.particles.push({
          x: x + side * (8 + Math.random() * 18),
          y: y - 5 - Math.random() * 6,
          vx: side * (85 + Math.random() * clamp(radius * 1.1, 60, 145)),
          vy: -8 - Math.random() * 20,
          size: 16 + Math.random() * 18,
          life: 0.95 + Math.random() * 0.65,
          maxLife: 1.6,
          kind: 'smoke',
          color: '#6b5c4b',
          gravityScale: -0.015,
          rot: Math.random() * 6,
          vRot: (Math.random() - 0.5) * 1.0,
          alpha: 0.42,
        });
      }
    } else if (heightAboveGround < Math.max(150, radius * 2.5)) {
      // Airburst close enough to terrain kicks up a subtle secondary dust wave on the real ground below!
      const dustCount = isSmoothBlast ? 2 : 4;
      for (let k = 0; k < dustCount; k++) {
        const side = k % 2 === 0 ? 1 : -1;
        sim.particles.push({
          x: x + side * (10 + Math.random() * 24),
          y: supportY - 5,
          vx: side * (65 + Math.random() * 75),
          vy: -6 - Math.random() * 16,
          size: 13 + Math.random() * 14,
          life: 0.75 + Math.random() * 0.45,
          maxLife: 1.2,
          kind: 'smoke',
          color: '#6b5c4b',
          gravityScale: -0.015,
          rot: Math.random() * 6,
          vRot: (Math.random() - 0.5) * 0.8,
          alpha: 0.34,
        });
      }
    }

    // Brief fierce HE flash fragments (full 360° in mid-air!)
    const fireCount = Math.floor(clamp(radius * 0.06, 3, 7));
    for (let i = 0; i < fireCount; i++) {
      const ang = isAirburst
        ? (i / Math.max(1, fireCount)) * Math.PI * 2 + (Math.random() - 0.5) * 0.5
        : -Math.PI * (0.2 + Math.random() * 0.6);
      const spd = 65 + Math.random() * (radius * 1.85);
      sim.particles.push({
        x: x + (Math.random() - 0.5) * 12,
        y: y - (isAirburst ? 0 : 5),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - (isAirburst ? 0 : 32),
        size: 4.5 + Math.random() * 6.5,
        life: 0.11 + Math.random() * 0.09,
        maxLife: 0.2,
        kind: 'fire',
        color: i < 2 ? '#fff8da' : '#ff942e',
        gravityScale: isAirburst ? -0.04 : -0.14,
        rot: Math.random() * 6,
        vRot: (Math.random() - 0.5) * 8,
        alpha: 0.88,
      });
    }
    // Dense billowing soot & ash smoke drifting outward (spherical for airburst, rising plume on ground)
    const smokeCount = isSmoothBlast ? 5 : 10;
    for (let i = 0; i < smokeCount; i++) {
      if (isAirburst) {
        const ang = (i / smokeCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const spd = 34 + Math.random() * (radius * 0.85);
        sim.particles.push({
          x: x + Math.cos(ang) * radius * 0.14,
          y: y + Math.sin(ang) * radius * 0.14,
          vx: Math.cos(ang) * spd - 10,
          vy: Math.sin(ang) * spd - 12,
          size: 20 + Math.random() * 20,
          life: 2.0 + Math.random() * 1.2,
          maxLife: 3.2,
          kind: 'smoke',
          color: i % 3 === 0 ? '#2e2a27' : '#221f1d',
          gravityScale: -0.025,
          rot: Math.random() * 6,
          vRot: (Math.random() - 0.5) * 0.85,
          alpha: 0.6,
        });
      } else {
        const high = i >= smokeCount / 2;
        sim.particles.push({
          x: x + (Math.random() - 0.5) * radius * (high ? 0.34 : 0.48),
          y: y - (high ? 22 + Math.random() * 28 : 8),
          vx: -14 + (Math.random() - 0.5) * 44,
          vy: (high ? -78 : -34) - Math.random() * 52,
          size: (high ? 24 : 18) + Math.random() * 22,
          life: 2.3 + Math.random() * 1.35,
          maxLife: 3.65,
          kind: 'smoke',
          color: i % 3 === 0 ? '#2e2a27' : '#221f1d',
          gravityScale: -0.042,
          rot: Math.random() * 6,
          vRot: (Math.random() - 0.5) * 0.85,
          alpha: 0.62,
        });
      }
    }

    // Close-blast shellshock: cascading trench grit falling from top of view & brief muffled ear-ring
    const player = sim.getPlayer();
    if (player && player.alive && radius >= 68 && Math.abs(player.x - x) < 520) {
      sim.audio.playCloseBlastShellshock();
      if (!isSmoothBlast) {
        for (let d = 0; d < 14; d++) {
          sim.particles.push({
            x: sim.cameraX + (Math.random() - 0.5) * 960,
            y: sim.cameraY - 340 - Math.random() * 80,
            vx: (Math.random() - 0.5) * 24,
            vy: 90 + Math.random() * 130,
            size: 1.4 + Math.random() * 1.8,
            life: 1.2 + Math.random() * 0.8,
            maxLife: 2.0,
            kind: 'dirt',
            color: '#463a2e',
            gravityScale: 0.35,
            rot: 0,
            vRot: 0,
            alpha: 0.55,
          });
        }
      }
    }

    // Screen shake & flash proportional to proximity to camera
    const camDist = Math.abs(x - sim.cameraX);
    if (camDist < 950) {
      const prox = 1 - camDist / 950;
      sim.screenShake = Math.max(sim.screenShake, prox * clamp(radius * 0.16, 4, 22));
      sim.flashAlpha = Math.max(sim.flashAlpha, Math.min(0.28, prox * 0.28));
      if (camDist < 420 && sim.mudSplats.length < 10) {
        const count = prox > 0.65 ? 3 : 2;
        for (let m = 0; m < count; m++) {
          const onLeft = Math.random() < 0.5;
          sim.mudSplats.push({
            xNorm: onLeft ? 0.04 + Math.random() * 0.18 : 0.78 + Math.random() * 0.18,
            yNorm: 0.12 + Math.random() * 0.62,
            r: 5 + Math.random() * 11,
            life: 2.8 + Math.random() * 1.4,
            maxLife: 4.2,
          });
        }
      }
    }

    // Wake nearby sleeping corpses so craters/blasts toss or settle them cleanly (no floating bodies!)
    const wakeR = Math.max(radius * 1.4, 90);
    for (const r of sim.ragdolls) {
      const root = r.nodes[0];
      if (!root) continue;
      const dx = root.x - x;
      const dy = root.y - y;
      const d = Math.hypot(dx, dy);
      if (d < wakeR) {
        r.sleeping = false;
        if (d < radius * 1.1) {
          const push = (1 - d / (radius * 1.1)) * 2.2;
          const nx = d > 1 ? dx / d : 0;
          const ny = d > 1 ? dy / d : -1;
          root.oldX -= nx * push;
          root.oldY -= (ny - 0.6) * push;
        }
      }
    }

    // Nearby soldiers reflexively duck/startle at loud blasts & cannon fire
    for (const s of sim.soldiers) {
      if (!s.alive || s.inVehicleId !== null || s.downed) continue;
      if (Math.abs(s.x - x) < Math.max(480, radius * 4)) {
        s.startleTimer = 0.34;
      }
    }

    // Apply blast overpressure & shrapnel to ALL soldiers in radius (guaranteed full lethal impact on direct hit!)
    for (const s of sim.soldiers) {
      if (!s.alive || s.inVehicleId !== null) continue;
      if (directHit && s.id === directHit.soldierId) {
        const velLen = Math.hypot(directHit.vx, directHit.vy) || 1;
        const outcome = applyDamageToSoldier(
          s,
          directHit.zone,
          maxDamage,
          (directHit.vx / velLen) * 520,
          (directHit.vy / velLen) * 320 - 150,
          dismemberFactor * 1.45,
          { x, y },
          sim.terrain
        );
        sim.spawnBloodParticles(x, y, (directHit.vx / velLen) * 240, -135, outcome.dismemberedZone ? 30 : 18);
        for (const rag of outcome.spawnedRagdolls) {
          sim.ragdolls.push(rag);
        }
        if (outcome.killed) {
          s.deathReason = resolvedCause;
          sim.handleSoldierFatality(s);
          sim.recordKill(s.faction);
          sim.maybeSpawnLootPickup(s.x, s.y);
          sim.triggerWitnessReactions(s);
        }
        s.lastCombatTimer = 9.5;
        continue;
      }
      const d = dist({ x, y }, s.pose.pelvis);
      if (d < radius) {
        const falloff = Math.pow(1 - d / radius, 1.15);
        const dmg = maxDamage * falloff;
        const dirX = s.pose.pelvis.x - x;
        const dirY = s.pose.pelvis.y - y - 18;
        const len = Math.hypot(dirX, dirY) || 1;
        const zones = ['leftLeg', 'rightLeg', 'leftArm', 'rightArm', 'torso'] as const;
        const hitZone = zones[Math.floor(Math.random() * zones.length)];

        const outcome = applyDamageToSoldier(
          s,
          hitZone,
          dmg,
          (dirX / len) * (420 * falloff),
          (dirY / len) * (340 * falloff) - 120,
          dismemberFactor * falloff * 1.35,
          s.pose.pelvis,
          sim.terrain
        );

        sim.spawnBloodParticles(
          s.pose.pelvis.x,
          s.pose.pelvis.y,
          (dirX / len) * 160,
          -110,
          outcome.dismemberedZone ? 20 : 10
        );
        for (const rag of outcome.spawnedRagdolls) {
          sim.ragdolls.push(rag);
        }
        if (outcome.killed) {
          s.deathReason = resolvedCause;
          sim.handleSoldierFatality(s);
          sim.recordKill(s.faction);
          sim.maybeSpawnLootPickup(s.x, s.y);
        }
        s.lastCombatTimer = 9.5;
      } else if (d < radius * 2.4) {
        s.suppression = clamp(s.suppression + 0.65, 0, 1);
        s.lastCombatTimer = 8.5;
      }
    }

    // Also damage vehicles inside blast radius (AT/Tank/Artillery splash!)
    for (const v of sim.vehicles) {
      if (v.destroyed) continue;
      const d = Math.abs(v.x - x);
      if (d < radius + v.width * 0.4) {
        const falloff = clamp(1 - d / (radius + v.width * 0.45), 0.15, 1);
        v.hp -= maxDamage * falloff * (v.kind === 'tank' ? 0.8 : 1.0);
        if (v.hp < v.maxHp * 0.45 && !v.immobilized && v.hp > 0) {
          v.immobilized = true;
        } else if (v.hp <= 0 && !v.destroyed) {
          v.destroyed = true;
          if (v.faction === 'enemies') sim.enemyVehiclesDestroyed++;
        }
      }
    }

    // Destroy obstacles in blast
    for (const obs of sim.terrain.obstacles) {
      if (obs.hp > 0 && Math.abs(obs.x - x) < radius * 0.95) {
        obs.hp -= maxDamage * 0.9;
      }
    }
    sim.terrain.obstacles = sim.terrain.obstacles.filter((o) => o.hp > 0);
    // Keep frontline structures grounded and allow explosives to wreck MG nests & mortar pits!
    for (const n of sim.nodes) {
      if (Math.abs(n.x - x) < radius * 1.45) {
        n.y = sim.terrain.getTerrainY(n.x);
      }
      if ((n.kind === 'mortar_pit' || n.kind === 'mg_nest') && n.hp > 0 && Math.abs(n.x - x) < radius + 42) {
        const dNode = Math.abs(n.x - x);
        const falloff = clamp(1 - dNode / (radius + 52), 0.25, 1);
        n.hp = Math.max(0, n.hp - maxDamage * falloff * 0.9);
        if (n.hp <= 0 && n.kind === 'mortar_pit') {
          n.operatorId = null;
          sim.tasksCompleted++;
          sim.director.addMomentum(28);
          sim.events.unshift({
            id: Date.now() % 100000,
            title: '敌军迫击炮阵地已被摧毁 · 敌方炮火大幅减弱！',
            kind: 'supply_critical',
            x: n.x,
            timer: 7.5,
            duration: 7.5,
          });
        }
      }
    }

    // Damage HQ fortress if opposing blast reaches it
    const hq = sim.getEnemyHq();
    if (hq && hq.hp > 0 && (!blastFaction || blastFaction !== hq.faction)) {
      const dHq = Math.abs(hq.x - x);
      if (dHq < radius + 115) {
        const falloff = clamp(1 - dHq / (radius + 125), 0.25, 1);
        sim.damageEnemyHq(maxDamage * falloff * 1.15, x);
      }
    }
  }
