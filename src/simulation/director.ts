import { MAP_ZONES, WORLD_WIDTH } from '../core/constants';
import { clamp } from '../core/math';
import type { ArtilleryStrike, Drone, Faction, FrontlineNode, Soldier, SoldierRole, Vehicle, WarEvent } from '../core/types';
import type { BattlefieldTerrain } from '../world/terrain';

let nextEventId = 1;

export interface DirectorCallbacks {
  spawnSoldier: (faction: Faction, role: SoldierRole, x: number, speech?: string, squadId?: number) => Soldier;
  spawnVehicle: (faction: Faction, kind: 'ifv' | 'tank', x: number, targetX: number, callsign: string) => Vehicle;
  spawnCrate: (kind: 'ammo' | 'medical' | 'fortify' | 'shell', x: number) => void;
  spawnDrone: (faction: Faction, kind: Drone['kind'], x: number, targetX: number) => void;
  pushEvent: (ev: WarEvent) => void;
  spawnArtilleryStrike: (strike: ArtilleryStrike) => void;
  playShellWhistle: (x: number) => void;
}

/**
 * Autonomous Living War Director:
 * Keeps the 19.2km frontline dynamic regardless of where the player is,
 * orchestrates convoys, road ambushes, rolling artillery barrages, counterattacks, and reinforcements.
 */
export class WarDirector {
  public frontlineX: number = MAP_ZONES.frontlineDefault;
  public frontlineMomentum = 0; // -60..+100 fueled by ammo supply, rescues, & armor repairs!
  public battlePhase: 'clash' | 'lull' = 'lull';
  public phaseTimer = 32;
  public artilleryTimer = 42;
  public reinforcementTimer = 14;
  public crisisTimer = 40;
  public droneTimer = 85; // Very occasional battlefield drone!
  public enemyCounterTimer = 68;
  public ifvRespawnTimer = 0;
  public tankRespawnTimer = 0;
  private shuttleTimer = 26;
  private shuttleIndex = 1;
  private surgeCooldown = 0;
  private ifvIndex = 5;
  private tankIndex = 2;
  public ambushTriggered = false;
  public bridgeCrisisTriggered = false;
  public counterattackTriggered = false;
  public ceasefire = false;
  public ambientDistantArtilleryTimer = 3.5;

  public addMomentum(delta: number): void {
    this.frontlineMomentum = clamp(this.frontlineMomentum + delta, -60, 100);
  }

  /**
   * Ensures reinforcements and counterattack waves ALWAYS spawn safely off-screen away from the player
   * (returns null to skip spawning rather than popping an enemy in the player's face near map edges).
   */
  private pickSafeSpawnX(
    desiredX: number,
    faction: Faction,
    player: Soldier | undefined,
    minX: number,
    maxX: number,
    minDist = 1450
  ): number | null {
    const clamped = clamp(desiredX, minX, maxX);
    if (!player) return clamped;
    if (Math.abs(clamped - player.x) >= minDist) return clamped;

    const pushed = faction === 'enemies' ? player.x + minDist : player.x - minDist;
    if (pushed < minX || pushed > maxX) return null;
    return pushed;
  }

  public update(
    soldiers: Soldier[],
    vehicles: Vehicle[],
    drones: Drone[],
    nodes: FrontlineNode[],
    terrain: BattlefieldTerrain,
    player: Soldier | undefined,
    cb: DirectorCallbacks,
    dt: number
  ): void {
    // 1. Recompute active frontlineX + Logistics Momentum Push!
    if (this.ceasefire) {
      return;
    }
    this.surgeCooldown = Math.max(0, this.surgeCooldown - dt);
    const activeAllies = soldiers.filter((s) => s.alive && !s.downed && s.faction === 'allies' && s.x > 18600);
    const activeEnemies = soldiers.filter((s) => s.alive && !s.downed && s.faction === 'enemies' && s.x > 18600);
    if (activeAllies.length > 0 && activeEnemies.length > 0) {
      const leadAlly = activeAllies.reduce((m, s) => Math.max(m, s.x), 19000);
      const leadEnemy = activeEnemies.reduce((m, s) => Math.min(m, s.x), WORLD_WIDTH - 400);
      const clashMid = clamp((leadAlly + leadEnemy) * 0.5, 20000, 40850);
      this.frontlineX += (clashMid - this.frontlineX) * clamp(dt * 0.25, 0, 1);
    }

    // Check frontline supply nodes: well-fed MG nests & aid stations build offensive momentum; dry nests erode it
    const mgNest = nodes.find((n) => n.faction === 'allies' && n.kind === 'mg_nest');
    const aidTent = nodes.find((n) => n.faction === 'allies' && n.kind === 'aid_station' && n.x > 13000);
    if (mgNest) {
      if (mgNest.ammo >= 55) this.addMomentum(dt * 0.85);
      else if (mgNest.ammo <= 12) this.addMomentum(-dt * 0.75);
    }
    if (aidTent && aidTent.supplies >= 45) {
      this.addMomentum(dt * 0.35);
    }
    this.frontlineMomentum *= Math.exp(-0.015 * dt);

    // Advance armored vehicles' targetX organically as offensive momentum grows!
    const armorTarget = clamp(29200 + this.frontlineMomentum * 115, 28200, 40700);
    for (const v of vehicles) {
      if (v.faction === 'allies' && !v.destroyed && v.x >= MAP_ZONES.baseEnd) {
        v.targetX = Math.max(v.targetX, armorTarget);
      }
    }

    // High offensive momentum spawns a fresh assault wave behind the line!
    if (this.frontlineMomentum >= 42 && this.surgeCooldown <= 0) {
      const surgeX = this.pickSafeSpawnX(
        this.frontlineX - 1050,
        'allies',
        player,
        13400,
        39000,
        1350
      );
      if (surgeX !== null) {
        this.surgeCooldown = 44;
        cb.spawnSoldier('allies', 'assault', surgeX, '后勤补给充足，突击组压上去！', 2);
        cb.spawnSoldier('allies', 'rifleman', surgeX - 45, undefined, 2);
      }
    }

    // 1b. Balanced war pacing: ~22s intense clashes & ~38s calm holding lulls!
    this.phaseTimer -= dt;
    if (this.phaseTimer <= 0) {
      if (this.battlePhase === 'clash') {
        this.battlePhase = 'lull';
        this.phaseTimer = 38;
      } else {
        this.battlePhase = 'clash';
        this.phaseTimer = 22;
      }
    }

    // 1c. Periodic Dynamic Enemy Counterattacks against allied held trenches & MG nests!
    this.enemyCounterTimer -= dt;
    if (this.enemyCounterTimer <= 0 && !this.ceasefire && this.frontlineX > 25000) {
      const waveX = this.pickSafeSpawnX(
        this.frontlineX + 1650,
        'enemies',
        player,
        31200,
        WORLD_WIDTH - 480,
        1500
      );
      if (waveX !== null) {
        this.enemyCounterTimer = 78 + Math.random() * 34;
        const count = 3 + Math.floor(Math.random() * 2);
        const roles: SoldierRole[] = ['assault', 'rifleman', 'mg_gunner', 'at_specialist'];
        for (let i = 0; i < count; i++) {
          cb.spawnSoldier(
            'enemies',
            roles[i % roles.length],
            clamp(waveX + i * 52, 31200, WORLD_WIDTH - 260),
            i === 0 ? '全线反攻！拿下他们的机枪阵地！' : undefined,
            102
          );
        }
        // Push enemy armor forward during major counterattacks
        for (const v of vehicles) {
          if (v.faction === 'enemies' && !v.destroyed) {
            v.targetX = clamp(this.frontlineX - 380, 22000, 39000);
          }
        }
        if (Math.abs((player?.x ?? 0) - this.frontlineX) < 3400) {
          cb.pushEvent({
            id: nextEventId++,
            title: '警报：敌军集结反攻，正在向我方阵地大举压来！',
            kind: 'counterattack',
            x: waveX,
            timer: 8.5,
            duration: 8.5,
          });
        }
      } else {
        this.enemyCounterTimer = 18;
      }
    }

    // 2. Keep war populated across sector garrisons without overcrowding any single screen!
    this.reinforcementTimer -= dt;
    if (this.reinforcementTimer <= 0 && this.battlePhase === 'clash') {
      this.reinforcementTimer = 14;
      const alliesCount = soldiers.filter((s) => s.alive && s.faction === 'allies').length;
      const enemiesCount = soldiers.filter((s) => s.alive && s.faction === 'enemies').length;

      if (alliesCount < 12) {
        const rawAllyX = player && player.x > 22000 ? this.frontlineX - 2400 : 760;
        const spawnX = this.pickSafeSpawnX(
          rawAllyX + (Math.random() - 0.5) * 140,
          'allies',
          player,
          680,
          39200,
          1350
        );
        if (spawnX !== null) {
          const hasOfficer = soldiers.some((s) => s.alive && s.faction === 'allies' && s.role === 'officer');
          const roles: SoldierRole[] = ['rifleman', 'assault', 'mg_gunner', 'medic', 'at_specialist'];
          const role: SoldierRole = !hasOfficer && Math.random() < 0.3 ? 'officer' : roles[Math.floor(Math.random() * roles.length)];
          cb.spawnSoldier('allies', role, spawnX, undefined, 2);
        }
      }
      if (enemiesCount < 15) {
        const spawnX = this.pickSafeSpawnX(
          this.frontlineX + 1950 + Math.random() * 650,
          'enemies',
          player,
          32400,
          WORLD_WIDTH - 420,
          1500
        );
        if (spawnX !== null) {
          const hasEnemyOfficer = soldiers.some((s) => s.alive && s.faction === 'enemies' && s.role === 'officer');
          const roles: SoldierRole[] = ['rifleman', 'assault', 'mg_gunner', 'sniper', 'at_specialist', 'medic'];
          const role: SoldierRole = !hasEnemyOfficer && Math.random() < 0.3 ? 'officer' : roles[Math.floor(Math.random() * roles.length)];
          cb.spawnSoldier('enemies', role, spawnX, undefined, 102);
        }
      }
    }

    // 2b. Allied IFV & Tank Replacement Reinforcements when destroyed!
    const hasAliveAllyIfv = vehicles.some(
      (v) => v.faction === 'allies' && v.kind === 'ifv' && !v.destroyed
    );
    if (!hasAliveAllyIfv) {
      if (this.ifvRespawnTimer <= 0) {
        this.ifvRespawnTimer = 12; // 12s countdown once previous IFV is lost
      } else {
        this.ifvRespawnTimer -= dt;
        if (this.ifvRespawnTimer <= 0) {
          this.ifvRespawnTimer = 0;
          const num = String(this.ifvIndex++).padStart(2, '0');
          const callsign = `铁锤-${num}`;
          const spawnX = clamp((player ? player.x : this.frontlineX - 1000) - 920, 1800, 31200);
          const targetX = clamp(Math.max(this.frontlineX - 360, spawnX + 1600), 14000, 37000);
          const replIfv = cb.spawnVehicle('allies', 'ifv', spawnX, targetX, callsign);
          replIfv.fuel = replIfv.maxFuel;
          replIfv.turretAmmo = replIfv.maxTurretAmmo;
          // Escort squad arriving with the replacement IFV (organized Squad 3)
          cb.spawnSoldier('allies', 'rifleman', spawnX - 40, `增援步战车 ${callsign} 赶到！`, 3);
          cb.spawnSoldier('allies', 'assault', spawnX - 80, undefined, 3);
          cb.spawnSoldier('allies', 'medic', spawnX - 115, undefined, 3);
          cb.pushEvent({
            id: nextEventId++,
            title: `无线电通报：增援步战车 ${callsign} 正从后方驰援前线`,
            kind: 'supply_critical',
            x: spawnX,
            timer: 7.5,
            duration: 7.5,
          });
        }
      }
    } else {
      this.ifvRespawnTimer = 0;
    }

    const hasAliveAllyTank = vehicles.some(
      (v) => v.faction === 'allies' && v.kind === 'tank' && !v.destroyed
    );
    if (!hasAliveAllyTank) {
      if (this.tankRespawnTimer <= 0) {
        this.tankRespawnTimer = 38;
      } else {
        this.tankRespawnTimer -= dt;
        if (this.tankRespawnTimer <= 0) {
          this.tankRespawnTimer = 0;
          const num = String(this.tankIndex++).padStart(2, '0');
          const callsign = `铁盾-${num}`;
          const spawnX = clamp((player ? player.x : this.frontlineX - 1200) - 1150, 2000, 30800);
          const targetX = clamp(this.frontlineX - 180, 16000, 37800);
          const replTank = cb.spawnVehicle('allies', 'tank', spawnX, targetX, callsign);
          replTank.fuel = replTank.maxFuel;
          replTank.turretAmmo = replTank.maxTurretAmmo;
          cb.pushEvent({
            id: nextEventId++,
            title: `装甲增援：主战坦克 ${callsign} 已投入战线`,
            kind: 'supply_critical',
            x: spawnX,
            timer: 7.5,
            duration: 7.5,
          });
        }
      }
    } else {
      this.tankRespawnTimer = 0;
    }

    // 2c. Rear Highway Shuttle IFV when player is stranded on foot far from any allied transport
    if (player && player.alive && player.inVehicleId === null && player.x > 3600 && player.x < 25200) {
      const nearAllyIfv = vehicles.some(
        (v) =>
          v.faction === 'allies' &&
          v.kind === 'ifv' &&
          !v.destroyed &&
          !v.immobilized &&
          v.x >= player.x - 1800 &&
          v.x <= player.x + 1200
      );
      if (!nearAllyIfv) {
        this.shuttleTimer -= dt;
        if (this.shuttleTimer <= 0) {
          this.shuttleTimer = 42;
          const spawnX = this.pickSafeSpawnX(player.x - 1380, 'allies', player, 1800, 26000, 1180);
          if (spawnX !== null) {
            const callsign = `后勤-0${this.shuttleIndex++}`;
            const shuttle = cb.spawnVehicle('allies', 'ifv', spawnX, Math.max(29200, this.frontlineX - 420), callsign);
            shuttle.fuel = shuttle.maxFuel;
            shuttle.turretAmmo = shuttle.maxTurretAmmo;
            cb.pushEvent({
              id: nextEventId++,
              title: `后方运输车 ${callsign} 正沿公路驶来 · 可按 [V] 或 [E] 招手搭车`,
              kind: 'supply_critical',
              x: spawnX,
              timer: 7.0,
              duration: 7.0,
            });
          }
        }
      } else {
        this.shuttleTimer = 26;
      }
    }

    // 3. Sector 2 Convoy Ambush when player or lead IFV reaches the ruined village/canal!
    const leadIfv = vehicles.find((v) => v.faction === 'allies' && !v.destroyed);
    const convoyX = Math.max(player ? player.x : 0, leadIfv ? leadIfv.x : 0);

    if (!this.bridgeCrisisTriggered && convoyX > 13600) {
      this.bridgeCrisisTriggered = true;
      const ambBase = this.pickSafeSpawnX(15120, 'enemies', player, 14900, 18500, 1250);
      if (ambBase !== null) {
        cb.spawnSoldier('enemies', 'at_specialist', ambBase, '打掉他们的步战车！');
        cb.spawnSoldier('enemies', 'assault', ambBase + 200);
        cb.spawnSoldier('enemies', 'rifleman', ambBase + 420);
        cb.pushEvent({
          id: nextEventId++,
          title: '前方河谷废墟遭遇敌军反坦克伏击',
          kind: 'ambush',
          x: ambBase + 130,
          timer: 8,
          duration: 8,
        });
      }
    }

    if (!this.ambushTriggered && convoyX > 17250) {
      this.ambushTriggered = true;
      const amb2 = this.pickSafeSpawnX(18350, 'enemies', player, 17400, 21600, 1250);
      if (amb2 !== null) {
        cb.spawnSoldier('enemies', 'sniper', amb2);
        cb.spawnSoldier('enemies', 'mg_gunner', amb2 + 520);
        cb.spawnSoldier('enemies', 'at_specialist', amb2 + 860);
      }
      const woundedX = this.pickSafeSpawnX(19450, 'enemies', player, 18500, 23000, 1100);
      if (woundedX !== null) {
        const wounded = cb.spawnSoldier('allies', 'rifleman', woundedX, '步战车中弹前还有兄弟困在前方弹坑！');
        wounded.hp = 24;
        wounded.downed = true;
        wounded.stance = 'downed';
        wounded.bleedRate = 1.6;
      }
    }

    // 4. Rolling Artillery Barrages along active combat zone (NEVER shells peaceful base/villages!)
    if (this.battlePhase === 'clash') {
      this.artilleryTimer -= dt;
    }
    if (this.artilleryTimer <= 0) {
      const mortarAlive = nodes.some((n) => n.kind === 'mortar_pit' && n.hp > 0);
      this.artilleryTimer = (mortarAlive ? 38 : 96) + Math.random() * 22;
      const zoneCenter =
        player && player.x > 18400
          ? clamp(this.frontlineX + (Math.random() - 0.5) * 1600, 19200, 40200)
          : clamp(this.frontlineX + (Math.random() - 0.5) * 1000, 24000, 38500);

      const shells = 3 + Math.floor(Math.random() * 3);
      for (let i = 0; i < shells; i++) {
        const sx = clamp(zoneCenter + (Math.random() - 0.5) * 440, 17800, WORLD_WIDTH - 240);
        const warning = 1.65 + i * 0.48;
        cb.spawnArtilleryStrike({
          x: sx,
          warningTimer: warning,
          totalWarning: warning,
          faction: Math.random() > 0.35 ? 'enemies' : 'allies',
          fired: false,
        });
        if (i === 0) {
          cb.playShellWhistle(sx);
        }
      }

      if (Math.abs((player?.x ?? 0) - zoneCenter) < 1500) {
        cb.pushEvent({
          id: nextEventId++,
          title: '迫击炮弹幕来袭 · 立即寻找弹坑或战壕隐蔽',
          kind: 'artillery',
          x: zoneCenter,
          timer: 5.5,
          duration: 5.5,
        });
      }
    }

    // 5. Enemy mechanized counterattack when player reaches the frontline trenches
    if (!this.counterattackTriggered && (player?.x ?? 0) > 29600) {
      this.counterattackTriggered = true;
      const infBase = this.pickSafeSpawnX(36800, 'enemies', player, 32600, WORLD_WIDTH - 900, 1500);
      if (infBase !== null) {
        const eIfv = cb.spawnVehicle('enemies', 'ifv', clamp(infBase + 1400, 34000, WORLD_WIDTH - 500), 31600, '铁狼-09');
        eIfv.fuel = eIfv.maxFuel;
        eIfv.turretAmmo = eIfv.maxTurretAmmo;
        const eTank = cb.spawnVehicle('enemies', 'tank', clamp(infBase + 2400, 34800, WORLD_WIDTH - 360), 32600, '黑铁-12');
        eTank.fuel = eTank.maxFuel;
        eTank.turretAmmo = eTank.maxTurretAmmo;
        cb.spawnSoldier('enemies', 'assault', infBase, '全线反扑！夺回前哨战壕！');
        cb.spawnSoldier('enemies', 'assault', infBase + 120);
        cb.spawnSoldier('enemies', 'mg_gunner', infBase + 240);
        cb.spawnSoldier('enemies', 'at_specialist', infBase + 340);
        cb.pushEvent({
          id: nextEventId++,
          title: '警报：敌军装甲车率突击队发动大反攻',
          kind: 'counterattack',
          x: infBase,
          timer: 9,
          duration: 9,
        });
      }
    }

    // 6. Periodic distant frontline crisis / supply drop
    this.crisisTimer -= dt;
    if (this.crisisTimer <= 0) {
      this.crisisTimer = 42 + Math.random() * 18;
      const roll = Math.random();
      if (roll < 0.45) {
        const dropX = player && player.x > 26000 ? 28200 : 16120;
        const pick = Math.random();
        const kind: 'ammo' | 'shell' | 'medical' = pick < 0.45 ? 'ammo' : pick < 0.78 ? 'shell' : 'medical';
        cb.spawnCrate(kind, dropX + (Math.random() - 0.5) * 90);
      } else {
        const cx = this.pickSafeSpawnX(
          this.frontlineX - 1100 + (Math.random() - 0.5) * 400,
          'allies',
          player,
          20400,
          35500,
          1200
        );
        if (cx !== null) {
          const ally = cb.spawnSoldier('allies', 'rifleman', cx, '伤员在弹坑里……请求救援');
          ally.hp = 24;
          ally.downed = true;
          ally.stance = 'downed';
          ally.bleedRate = 1.4;
          terrain.carveCrater(cx, 54, 24, true);
        }
      }
    }
    // 7. Very occasional Drone (only near the real combat zone!)
    if (this.battlePhase === 'clash') {
      this.droneTimer -= dt;
    }
    if (this.droneTimer <= 0 && drones.length === 0) {
      this.droneTimer = 85 + Math.random() * 50;
      const faction: Faction = Math.random() > 0.25 ? 'enemies' : 'allies';
      const kind: Drone['kind'] = Math.random() > 0.48 ? 'recon' : 'fpv';
      const targetX = clamp(
        player && player.x > 17500
          ? player.x + (Math.random() - 0.5) * 700
          : this.frontlineX + (Math.random() - 0.5) * 500,
        17500,
        WORLD_WIDTH - 500
      );
      const spawnX = clamp(targetX + (faction === 'enemies' ? 780 : -780), 300, WORLD_WIDTH - 300);
      cb.spawnDrone(faction, kind, spawnX, targetX);
      if (Math.abs((player?.x ?? 0) - targetX) < 1000 && faction === 'enemies' && kind === 'fpv') {
        cb.pushEvent({
          id: nextEventId++,
          title: '低空蜂鸣预警 · 敌军FPV自杀无人机逼近',
          kind: 'ambush',
          x: targetX,
          timer: 4.5,
          duration: 4.5,
        });
      }
    }
  }
}
