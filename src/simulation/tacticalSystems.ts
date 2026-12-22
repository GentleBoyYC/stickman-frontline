import { WORLD_WIDTH } from '../core/constants';
import { clamp, compactInPlace } from '../core/math';
import type { ArtilleryStrike, DemolitionCharge, Soldier, SoldierRole, Vehicle } from '../core/types';
import { saySoldierLine } from './ai';
import { RADIO_BULLETINS } from './dialogueBank';
import type { WorldSimulation } from './worldSim';
export function stepArtillery(sim: WorldSimulation, dt: number): void {
    const remaining: ArtilleryStrike[] = [];
    for (const st of sim.artilleryStrikes) {
      st.warningTimer -= dt;
      if (st.warningTimer <= 0 && !st.fired) {
        st.fired = true;
        const gy = sim.terrain.getTerrainY(st.x);
        sim.triggerExplosion(st.x, gy - 4, 155, 220, 1.15, true, st.faction, '死于炮击');
      } else {
        remaining.push(st);
      }
    }
    sim.artilleryStrikes = remaining;
  }

export function plantHqCharge(sim: WorldSimulation): boolean {
    const hq = sim.getEnemyHq();
    if (!hq || hq.hp <= 0 || sim.hqChargeActive || sim.victory) return false;
    sim.hqChargeActive = true;
    sim.hqChargeTimer = 8.0;
    sim.hqChargeBeepTimer = 0.25;
    sim.audio.playActionConfirm(hq.x);
    sim.audio.playDemolitionBeep(hq.x, 0.1);
    sim.events.unshift({
      id: Date.now() % 100000,
      title: '炸药已安放 · 8 秒后引爆，立即撤离要塞！',
      kind: 'supply_critical',
      x: hq.x,
      timer: 7.5,
      duration: 7.5,
    });
    // Nearby enemy defenders rally fiercely toward the base in a last-ditch defense
    for (const enemy of sim.soldiers) {
      if (enemy.alive && enemy.faction === 'enemies' && !enemy.downed && Math.abs(enemy.x - hq.x) < 1200) {
        enemy.aiAnchorX = hq.x - 160;
        enemy.desertionState = 'normal';
        if (Math.random() < 0.45) {
          saySoldierLine(enemy, '不好！他们安了炸药！拦住他们！', 3.4, 4);
        }
      }
    }
    return true;
  }

export function stepEnemyHqDemolition(sim: WorldSimulation, dt: number): void {
    const hq = sim.getEnemyHq();
    if (sim.hqChargeActive && hq && hq.hp > 0 && !sim.victory) {
      sim.hqChargeTimer -= dt;
      sim.hqChargeBeepTimer -= dt;
      const urgency = clamp(1 - sim.hqChargeTimer / 8.0, 0, 1);
      if (sim.hqChargeBeepTimer <= 0 && sim.hqChargeTimer > 0) {
        sim.hqChargeBeepTimer = clamp(0.95 - urgency * 0.72, 0.18, 0.95);
        sim.audio.playDemolitionBeep(hq.x, urgency);
        sim.spawnSparkParticles(hq.x - 42, hq.y - 26, -30, -80, 4);
      }
      if (sim.hqChargeTimer <= 0) {
        sim.hqChargeActive = false;
        sim.hqChargeTimer = 0;
        sim.triggerExplosion(hq.x - 36, hq.y - 24, 195, 290, 1.35, true, 'allies', '死于要塞爆破冲击');
        sim.damageEnemyHq(Math.max(1100, hq.hp), hq.x);
      }
    }

    if (sim.hqChainBlasts.length > 0) {
      const remaining: Array<{ timer: number; x: number; y: number; radius: number }> = [];
      for (const b of sim.hqChainBlasts) {
        b.timer -= dt;
        if (b.timer <= 0) {
          sim.triggerExplosion(b.x, b.y, b.radius, 220, 1.2, true, 'allies', '死于要塞殉爆');
        } else {
          remaining.push(b);
        }
      }
      sim.hqChainBlasts = remaining;
    }
  }

export function callSupportFlare(sim: WorldSimulation, caller: Soldier, targetOffset = 460): boolean {
    if (sim.supportCooldown > 0 && caller.isPlayer) return false;
    sim.supportCooldown = 65;
    const fx = caller.x + caller.facing * 12;
    const fy = caller.y - 42;
    sim.flares.push({
      x: fx,
      y: fy,
      vx: caller.facing * 115,
      vy: -135,
      life: 10.5,
      maxLife: 10.5,
      color: '#ff6454',
      swayPhase: 0,
      swayAmp: 0.22,
      smokeTimer: 0,
    });
    sim.audio.playOfficerWhistle(caller.x, true);
    saySoldierLine(caller, '红星信号弹上去了！十几秒后炮群覆盖，注意隐蔽！', 3.8, 4);
    const baseTargetX = clamp(caller.x + targetOffset, 14000, WORLD_WIDTH - 400);
    for (let i = 0; i < 4; i++) {
      sim.supportBarrageQueue.push({
        timer: 10.5 + i * 0.9,
        x: clamp(baseTargetX + (i - 1.5) * 95 + (Math.random() - 0.5) * 40, 14000, WORLD_WIDTH - 360),
        faction: 'allies',
      });
    }
    // 35% chance red flare betrays position and draws light enemy counter-battery fire!
    if (Math.random() < 0.35) {
      for (let i = 0; i < 2; i++) {
        sim.supportBarrageQueue.push({
          timer: 18.5 + i * 1.4,
          x: clamp(caller.x + (Math.random() - 0.5) * 260, 13400, WORLD_WIDTH - 600),
          faction: 'enemies',
        });
      }
    }
    sim.events.unshift({
      id: Date.now() % 100000,
      title: '红色信号弹已升空 · 约 11 秒后友军迫击炮覆盖前方阵地',
      kind: 'artillery',
      x: baseTargetX,
      timer: 6.0,
      duration: 6.0,
    });
    return true;
  }

export function stepMines(sim: WorldSimulation, dt: number): void {
    if (sim.mines.length === 0) return;
    for (let i = 0; i < sim.mines.length; i++) {
      const m = sim.mines[i];
      if (!m.armed) continue;
      m.y = sim.terrain.getTerrainY(m.x);

      if (m.triggerTimer > 0) {
        m.triggerTimer -= dt;
        if (m.triggerTimer <= 0) {
          m.armed = false;
          sim.triggerExplosion(
            m.x,
            m.y - 4,
            m.kind === 'at_mine' ? 112 : 82,
            m.kind === 'at_mine' ? 290 : 190,
            1.25,
            true,
            m.faction,
            m.kind === 'at_mine' ? '触雷身亡' : '触发绊雷身亡'
          );
        }
        continue;
      }

      // 1. Armored vehicle driving over AT mine (immobilizes tank tracks & blasts IFV!)
      if (m.kind === 'at_mine') {
        let vehHit = false;
        for (const v of sim.vehicles) {
          if (v.destroyed || Math.abs(v.x - m.x) > 34) continue;
          if (v.faction === m.faction) continue;
          vehHit = true;
          v.immobilized = true;
          v.hp -= v.kind === 'tank' ? 320 : 280;
          m.armed = false;
          sim.triggerExplosion(m.x, m.y - 4, 118, 280, 1.25, true, m.faction, '触雷身亡');
          sim.events.unshift({
            id: Date.now() % 100000,
            title: `${v.callsign} 压到反坦克地雷 · 履带断裂停驶！`,
            kind: 'ifv_damaged',
            x: v.x,
            timer: 6.5,
            duration: 6.5,
          });
          if (v.hp <= 0) {
            v.destroyed = true;
            if (v.faction === 'enemies') sim.enemyVehiclesDestroyed++;
          }
          break;
        }
        if (vehHit) continue;
      }

      // 2. Infantry triggering AP tripwire OR AT mine (both can kill soldiers!)
      for (const s of sim.soldiers) {
        if (!s.alive || s.inVehicleId !== null || s.downed) continue;
        if (Math.abs(s.x - m.x) > (m.kind === 'at_mine' ? 18 : 15) || Math.abs(s.y - m.y) > 16) continue;
        // Friendly troops recognize own faction's marked mines when calm/moving slowly; careless sprinting or enemies trigger!
        if (s.faction === m.faction && Math.abs(s.vx) < 90) continue;
        // Crouching slowly avoids snapping high tripwire if careful; running/walking upright triggers it!
        if (m.kind === 'ap_tripwire' && s.stance === 'prone') continue;
        // Calm AI riflemen/officers occasionally spot & disarm enemy mines safely right at their feet
        if (!s.isPlayer && s.suppression < 0.35 && sim.director.battlePhase === 'lull' && (s.role === 'rifleman' || s.role === 'officer')) {
          m.disarmProgress += dt * 1.4;
          if (m.disarmProgress >= 1) {
            m.armed = false;
            sim.audio.playActionConfirm(m.x);
            saySoldierLine(s, m.kind === 'at_mine' ? '小心脚下！地雷我拆掉了。' : '前方绊雷，我剪了！', 2.4, 2);
          }
          continue;
        }
        m.triggerTimer = 0.14;
        sim.audio.playEmptyClick(m.x);
        break;
      }
    }
    compactInPlace(sim.mines, (m) => m.armed);
  }

export function repairVehicleStep(sim: WorldSimulation, v: Vehicle, mechanic: Soldier): boolean {
    if (v.destroyed || (!v.immobilized && v.hp >= v.maxHp * 0.99)) return false;
    const stepGain = mechanic.role === 'sapper' ? 0.55 : 0.34;
    v.repairProgress = clamp(v.repairProgress + stepGain, 0, 1);
    sim.audio.playWrenchClank(v.x);
    sim.spawnSparkParticles(v.x, v.y - 12, (Math.random() - 0.5) * 90, -110, 7);
    if (v.repairProgress >= 1) {
      v.repairProgress = 0;
      v.immobilized = false;
      v.hp = Math.min(v.maxHp, v.hp + v.maxHp * 0.45);
      sim.tasksCompleted++;
      sim.director.addMomentum(16);
      sim.audio.playActionConfirm(v.x);
      saySoldierLine(mechanic, `${v.callsign} 修好了，履带能转了！`, 2.6, 3);
      return true;
    }
    return false;
  }

export function plantDemolitionCharge(
  sim: WorldSimulation,
  obstacleId: number,
  x: number,
  y: number,
  planterRole?: SoldierRole
): DemolitionCharge {
    const fuse = planterRole === 'sapper' ? 2.2 : 3.0;
    const dc: DemolitionCharge = {
      id: sim.nextMiscId++,
      obstacleId,
      x,
      y,
      timer: fuse,
      maxTimer: fuse,
    };
    sim.demolitionCharges.push(dc);
    sim.audio.playActionConfirm(x);
    sim.audio.playDemolitionBeep(x, 0.2);
    return dc;
  }

export function stepDemolitionCharges(sim: WorldSimulation, dt: number): void {
    if (sim.demolitionCharges.length === 0) return;
    let write = 0;
    for (let i = 0; i < sim.demolitionCharges.length; i++) {
      const dc = sim.demolitionCharges[i];
      const prevSec = Math.ceil(dc.timer);
      dc.timer -= dt;
      if (dc.timer > 0 && Math.ceil(dc.timer) < prevSec) {
        sim.audio.playDemolitionBeep(dc.x, 1 - dc.timer / dc.maxTimer);
        sim.spawnSparkParticles(dc.x, dc.y - 6, 0, -65, 3);
      }
      if (dc.timer <= 0) {
        const obsIdx = sim.terrain.obstacles.findIndex((o) => o.id === dc.obstacleId);
        if (obsIdx >= 0) sim.terrain.obstacles.splice(obsIdx, 1);
        sim.triggerExplosion(dc.x, dc.y - 4, 88, 175, 0.9, false, 'allies', '死于爆破冲击');
        sim.tasksCompleted++;
        sim.director.addMomentum(8);
      } else {
        sim.demolitionCharges[write++] = dc;
      }
    }
    sim.demolitionCharges.length = write;
  }

export function stepSpottersAndLullAmbience(sim: WorldSimulation, player: Soldier | undefined, dt: number): void {
    if (sim.mode !== 'campaign' || sim.victory || sim.defeat) return;

    // 1. Enemy Artillery Spotter targeting glint + cancelable barrage!
    let hasSpotter = false;
    for (const s of sim.soldiers) {
      if (!s.alive || !s.isSpotter || s.faction !== 'enemies' || s.downed) continue;
      hasSpotter = true;
      const targetX = player?.alive && Math.abs(player.x - s.x) < 1050 ? player.x : null;
      if (targetX !== null && s.suppression < 0.58) {
        s.spotterTimer = (s.spotterTimer ?? 14) - dt;
        // Brief bright binocular lens glint during final 3.2s telegraph window!
        s.spotterGlint = s.spotterTimer < 3.2 ? clamp(1 - Math.abs(Math.sin(sim.time * 9)) * 0.4, 0, 1) : 0;
        if (s.spotterTimer <= 0) {
          s.spotterTimer = 26;
          s.spotterGlint = 0;
          saySoldierLine(s, '坐标已标定，炮火覆盖！', 2.4, 3);
          for (let k = 0; k < 2; k++) {
            sim.artilleryStrikes.push({
              x: clamp(targetX + (k === 0 ? -48 : 54) + (Math.random() - 0.5) * 40, 13400, WORLD_WIDTH - 400),
              warningTimer: 2.35 + k * 0.75,
              totalWarning: 2.35 + k * 0.75,
              faction: 'enemies',
              fired: false,
            });
          }
          sim.audio.playShellWhistle(targetX);
        }
      } else {
        s.spotterGlint = 0;
      }
    }
    if (!hasSpotter && sim.campaignRoleMode === 'offense' && sim.director.frontlineX > 26000) {
      sim.spotterSpawnTimer -= dt;
      if (sim.spotterSpawnTimer <= 0) {
        sim.spotterSpawnTimer = 78;
        const sx = clamp(sim.director.frontlineX + 820, 29000, WORLD_WIDTH - 1200);
        if (!player || Math.abs(sx - player.x) > 1200) {
          const sp = sim.spawnSoldier('enemies', 'sniper', sx, undefined, false, 102);
          sp.isSpotter = true;
          sp.spotterTimer = 15;
          sp.spotterGlint = 0;
        }
      }
    }

    // 2. Quiet Lull Radio Bulletin & Rare Distant Harmonica across the rainy trenches!
    if (sim.director.battlePhase === 'lull' && player?.alive && player.x > 13200) {
      sim.radioBulletinTimer -= dt;
      if (sim.radioBulletinTimer <= 0) {
        sim.radioBulletinTimer = 58 + Math.random() * 28;
        const msg = RADIO_BULLETINS[Math.floor(Math.random() * RADIO_BULLETINS.length)];
        sim.audio.playRadioChatter();
        sim.events.unshift({
          id: Date.now() % 100000,
          title: msg,
          kind: 'supply_critical',
          x: player.x,
          timer: 6.0,
          duration: 6.0,
        });
      }
      if (sim.artilleryStrikes.length === 0) {
        sim.harmonicaTimer -= dt;
        if (sim.harmonicaTimer <= 0) {
          sim.harmonicaTimer = 95 + Math.random() * 45;
          const harmX = sim.director.frontlineX + 260;
          sim.audio.playDistantHarmonica(harmX);
          const nearAlly = sim.soldiers.find(
            (a) => a.alive && !a.isPlayer && a.faction === 'allies' && !a.downed && Math.abs(a.x - player.x) < 260
          );
          if (nearAlly) {
            saySoldierLine(nearAlly, '……听见没？对面战壕有人在吹口琴。', 3.6, 2);
          }
        }
      }
    }
  }

export function acceptSurrender(sim: WorldSimulation, captor: Soldier, captive: Soldier): void {
    if (!captive.alive || captive.desertionState !== 'surrendered' || captor.faction === captive.faction) return;
    captive.desertionState = 'captured';
    captive.capturedByFaction = captor.faction;
    captive.escortById = captor.id;
    captive.slots = [];
    captive.downed = false;
    captive.stance = 'stand';
    captive.executionWarningTimer = undefined;
    captive.executionTargetId = null;
    const marchDir: 1 | -1 = captor.faction === 'allies' ? -1 : 1;
    captive.facing = marchDir;
    captive.aimAngle = marchDir === 1 ? 0 : Math.PI;
    captive.aiBarkTimer = 4.5;

    const captorLines =
      captor.faction === 'allies'
        ? ['放下武器，跟我走！', '举手！带回后方！', '别动，你现在是俘虏！']
        : ['滚后面去，别耍花样！', '手举高！往我们营地走！', '算你识相，快走！'];
    const captiveLines = ['别开枪，我配合！', '谢谢你不杀我……', '我投降了，我跟着走……'];
    saySoldierLine(captor, captorLines[(captor.id + captive.id) % captorLines.length], 2.8, 4);
    saySoldierLine(captive, captiveLines[captive.id % captiveLines.length], 2.8, 4);
    sim.audio.playActionConfirm(captive.x);

    if (captor.faction === 'allies') {
      sim.tasksCompleted++;
      sim.director.addMomentum(16);
      sim.events.unshift({
        id: Date.now() % 100000 + captive.id,
        title: `接受了一名敌军投降（正在押往我方后方）`,
        kind: 'supply_critical',
        x: captive.x,
        timer: 4.5,
        duration: 4.5,
      });
    } else {
      sim.director.addMomentum(-12);
      sim.events.unshift({
        id: Date.now() % 100000 + captive.id,
        title: `一名友军向敌军投降被俘`,
        kind: 'supply_critical',
        x: captive.x,
        timer: 4.5,
        duration: 4.5,
      });
    }
  }
