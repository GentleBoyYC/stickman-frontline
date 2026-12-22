import { MAP_ZONES } from '../core/constants';
import { clamp } from '../core/math';
import type { DefenseSpawnEntry, DefenseState, Soldier, SoldierRole } from '../core/types';
import { createIFV, createTank } from '../entities/vehicles';
import { saySoldierLine } from './ai';
import { sharedDialogueRouter } from './dialogueRouter';
import type { WorldSimulation } from './worldSim';

export const DEFENSE_HQ_X = 39800;
export const DEFENSE_LINE_1_X = 32600;
export const DEFENSE_LINE_2_X = 34800;
export const DEFENSE_LINE_3_X = 38850;
export const DEFENSE_SPAWN_X = 29450;

export const DEFENSE_TOTAL_WAVES = 4;
const PREP_DURATION = 55;
const LULL_DURATION = 35;

export function buildDefenseWaveQueue(wave: number): DefenseSpawnEntry[] {
  const q: DefenseSpawnEntry[] = [];
  const pushInfantry = (roles: SoldierRole[], baseDelay: number, spotterAt?: number) => {
    roles.forEach((role, i) => {
      q.push({
        kind: 'soldier',
        role,
        isSpotter: spotterAt === i,
        delay: baseDelay,
      });
    });
  };

  if (wave === 1) {
    // Wave 1: Recon night raid & probing infantry + flare
    pushInfantry(['rifleman', 'assault', 'rifleman', 'assault', 'medic', 'rifleman', 'assault', 'sniper'], 2.4);
  } else if (wave === 2) {
    // Wave 2: IFV-supported assault column + artillery spotter
    q.push({ kind: 'ifv', delay: 3.5 });
    pushInfantry(
      ['assault', 'rifleman', 'assault', 'mg_gunner', 'rifleman', 'sniper', 'medic', 'assault', 'at_specialist', 'rifleman', 'assault', 'sapper'],
      2.0,
      5
    );
  } else if (wave === 3) {
    // Wave 3: Tank spearhead + IFV + drone harassment + demolition sappers
    q.push({ kind: 'tank', delay: 4.0 });
    pushInfantry(['assault', 'sapper', 'mg_gunner', 'rifleman', 'at_specialist', 'medic', 'sniper'], 1.8, 6);
    q.push({ kind: 'ifv', delay: 4.5 });
    q.push({ kind: 'drone', delay: 2.5 });
    pushInfantry(['assault', 'rifleman', 'sapper', 'assault', 'at_specialist', 'mg_gunner', 'rifleman'], 1.7);
  } else {
    // Wave 4: Full-front climax offensive (2 tanks, 1 IFV, 2 drones, heavy infantry)
    q.push({ kind: 'tank', delay: 3.5 });
    pushInfantry(['assault', 'assault', 'mg_gunner', 'sapper', 'at_specialist', 'medic', 'sniper'], 1.4, 6);
    q.push({ kind: 'ifv', delay: 3.0 });
    q.push({ kind: 'drone', delay: 1.8 });
    pushInfantry(['rifleman', 'assault', 'sapper', 'mg_gunner', 'officer', 'rifleman', 'at_specialist', 'medic'], 1.4);
    q.push({ kind: 'tank', delay: 4.0 });
    q.push({ kind: 'drone', delay: 2.0 });
    pushInfantry(['assault', 'rifleman', 'assault', 'sapper', 'sniper'], 1.3);
  }
  return q;
}

export function createInitialDefenseState(): DefenseState {
  return {
    wave: 0,
    totalWaves: DEFENSE_TOTAL_WAVES,
    phase: 'prep',
    timer: PREP_DURATION,
    activeLine: 1,
    spawnQueue: [],
    spawnTimer: 0,
    minesLeft: 6,
    waveElapsed: 0,
    hqX: DEFENSE_HQ_X,
  };
}

/**
 * Configures the eastern Greystone corridor (32.6k -> 39.8k) as a 3-line Red-Iron defensive bastion.
 * Internal 'allies' = player's defending Red-Iron force; 'enemies' = attacking Qingyuan columns pushing RIGHT.
 */
export function initDefenseBattlefield(sim: WorldSimulation): void {
  const ds = createInitialDefenseState();
  sim.defenseState = ds;
  sim.director.frontlineX = DEFENSE_LINE_1_X;

  // Build 3-line defensive nodes (using 'allies' internally so player interactions & HQ visuals mirror cleanly!)
  const rackX = DEFENSE_LINE_2_X - 180;
  const ammoX = DEFENSE_LINE_2_X + 190;
  const aidX = DEFENSE_LINE_2_X + 340;
  const mortarX = DEFENSE_LINE_3_X - 420;

  const mkNode = (
    id: number,
    name: string,
    kind: 'ammo_dump' | 'aid_station' | 'mg_nest' | 'mortar_pit' | 'enemy_hq' | 'gear_rack',
    x: number,
    maxHp: number,
    maxAmmo: number,
    maxSupplies = 100
  ) => ({
    id,
    name,
    kind,
    faction: 'allies' as const,
    x,
    y: sim.terrain.getTerrainY(x),
    ammo: maxAmmo,
    maxAmmo,
    supplies: maxSupplies,
    maxSupplies,
    hp: maxHp,
    maxHp,
    operatorId: null,
    cooldown: 0,
  });

  sim.nodes = [
    mkNode(1, '军械棚', 'gear_rack', rackX, 1000, 999),
    mkNode(2, '一线重机枪阵地', 'mg_nest', DEFENSE_LINE_1_X, 260, 180),
    mkNode(3, '主战壕重机枪阵地', 'mg_nest', DEFENSE_LINE_2_X + 40, 300, 200),
    mkNode(4, '东岸弹药库', 'ammo_dump', ammoX, 1000, 600),
    mkNode(5, '战地救护站', 'aid_station', aidX, 1000, 99),
    mkNode(6, '守军迫击炮坑', 'mortar_pit', mortarX, 320, 120),
    mkNode(7, '赤铁总指挥部', 'enemy_hq', DEFENSE_HQ_X, 1600, 0),
  ];

  // Clear distant base obstacles & place fresh barbed wire & sandbags in front of Line 1 and Line 2
  const addObs = (kind: 'wire' | 'sandbag' | 'tank_trap', ox: number, w: number, h: number, hp: number) => {
    sim.terrain.obstacles.push({
      id: 8000 + sim.terrain.obstacles.length,
      kind,
      x: ox,
      y: sim.terrain.getTerrainY(ox),
      width: w,
      height: h,
      hp,
    });
  };
  addObs('wire', DEFENSE_LINE_1_X - 240, 56, 24, 150);
  addObs('tank_trap', DEFENSE_LINE_1_X - 160, 32, 26, 240);
  addObs('sandbag', DEFENSE_LINE_1_X - 42, 34, 18, 180);
  addObs('wire', DEFENSE_LINE_2_X - 310, 56, 24, 150);
  addObs('sandbag', DEFENSE_LINE_2_X - 40, 36, 18, 220);
  addObs('tank_trap', DEFENSE_LINE_3_X - 200, 34, 28, 260);

  // Starter defensive armor (1 friendly IFV parked flat at 35200px plateau + 1 friendly Tank guarding Lines 2 & 3)
  const defIfv = createIFV('allies', DEFENSE_LINE_2_X + 400, sim.terrain, '铁棘-02', DEFENSE_LINE_1_X + 120);
  defIfv.turretAngle = Math.PI;
  defIfv.turretAmmo = 120;
  defIfv.fuel = defIfv.maxFuel;
  const defTank = createTank('allies', DEFENSE_LINE_3_X - 540, sim.terrain, '赤锤-01', DEFENSE_LINE_2_X + 180);
  defTank.turretAngle = Math.PI;
  defTank.turretAmmo = 24;
  defTank.fuel = defTank.maxFuel;
  sim.vehicles.push(defIfv, defTank);

  // Spawn Player equipped beside the Line 2 gear rack facing WEST (-1)
  const player = sim.spawnSoldier('allies', sim.selectedPlayerRole, rackX + 26, undefined, true, 1);
  player.facing = -1;
  player.aimAngle = Math.PI;
  const initialMemorial = sim.drawNextMemorial();
  player.memorial = initialMemorial;
  player.name = initialMemorial.name;
  sim.playerId = player.id;
  sim.applyPlayerRoleLoadout(sim.selectedPlayerRole, false);

  // Defending Red-Iron garrison across all 3 lines (Squad 1 at Line 2, Squad 2 at Line 1, Squad 3 at HQ)
  const squad1: Array<[SoldierRole, number, string?]> = [
    ['officer', DEFENSE_LINE_2_X - 80, '全员听令：修好工事、布雷备弹，青原人马上就要压过来了！'],
    ['mg_gunner', DEFENSE_LINE_2_X + 32],
    ['medic', aidX - 24],
    ['at_specialist', DEFENSE_LINE_2_X - 20],
  ];
  for (const [r, x, sp] of squad1) {
    const s = sim.spawnSoldier('allies', r, x, sp, false, 1);
    s.facing = -1;
    s.aiAnchorX = x;
  }
  sim.squadTotalCount = sim.soldiers.filter((s) => s.faction === 'allies' && s.squadId === 1 && !s.isPlayer).length;

  const line1Troops: Array<[SoldierRole, number]> = [
    ['rifleman', DEFENSE_LINE_1_X - 18],
    ['assault', DEFENSE_LINE_1_X + 46],
    ['mg_gunner', DEFENSE_LINE_1_X + 10],
  ];
  for (const [r, x] of line1Troops) {
    const s = sim.spawnSoldier('allies', r, x, undefined, false, 2);
    s.facing = -1;
    s.aiAnchorX = x;
  }
  const hqGuards: Array<[SoldierRole, number]> = [
    ['sniper', DEFENSE_LINE_3_X - 110],
    ['rifleman', DEFENSE_LINE_3_X + 60],
  ];
  for (const [r, x] of hqGuards) {
    const s = sim.spawnSoldier('allies', r, x, undefined, false, 3);
    s.facing = -1;
    s.aiAnchorX = x;
  }

  // Starter forward supply crates + 2 initial friendly mines ahead of Line 1
  sim.spawnCrate('ammo', DEFENSE_LINE_1_X + 95);
  sim.spawnCrate('ammo', DEFENSE_LINE_2_X + 130);
  sim.spawnCrate('medical', aidX + 48);
  sim.mines = [
    {
      id: 9101,
      kind: 'at_mine',
      faction: 'allies',
      x: DEFENSE_LINE_1_X - 380,
      y: sim.terrain.getTerrainY(DEFENSE_LINE_1_X - 380),
      armed: true,
      triggerTimer: 0,
      disarmProgress: 0,
    },
    {
      id: 9102,
      kind: 'ap_tripwire',
      faction: 'allies',
      x: DEFENSE_LINE_1_X - 520,
      y: sim.terrain.getTerrainY(DEFENSE_LINE_1_X - 520),
      armed: true,
      triggerTimer: 0,
      disarmProgress: 0,
    },
  ];

  sim.cameraX = player.x - 160;
  sim.cameraY = player.y - 110;
  sim.events.push({
    id: 0,
    title: '死守东岸 · 整备阶段：军械棚 [E] 换兵种 · [B] 布设地雷 · 靠近弹药库 [E] 可提前迎敌',
    kind: 'supply_critical',
    x: rackX,
    timer: 12,
    duration: 12,
  });
}

export function startNextDefenseWave(sim: WorldSimulation): boolean {
  const ds = sim.defenseState;
  if (!ds || (ds.phase !== 'prep' && ds.phase !== 'lull')) return false;
  if (ds.wave >= ds.totalWaves) return false;

  ds.wave += 1;
  ds.phase = 'wave';
  ds.waveElapsed = 0;
  ds.spawnQueue = buildDefenseWaveQueue(ds.wave);
  ds.spawnTimer = 1.0;
  sim.director.battlePhase = 'clash';

  const waveTitles = [
    '第 1 波：青原侦察小队试探接近！',
    '第 2 波：青原步战车突击群发起进攻！',
    '第 3 波：装甲集群与无人机逼近防线！',
    '第 4 波（终局）：青原全线总攻，死守赤铁指挥部！',
  ];
  sim.events.unshift({
    id: Date.now() % 100000,
    title: waveTitles[clamp(ds.wave - 1, 0, waveTitles.length - 1)],
    kind: 'counterattack',
    x: DEFENSE_LINE_1_X,
    timer: 7.5,
    duration: 7.5,
  });

  // Illumination flare soaring over No-Man's-Land on every wave start
  sim.flares.push({
    x: DEFENSE_LINE_1_X - 420,
    y: sim.terrain.getTerrainY(DEFENSE_LINE_1_X - 420) - 240,
    vx: 14,
    vy: -80,
    life: 16,
    maxLife: 16,
    color: ds.wave >= 3 ? '#ff6454' : '#ffe5a3',
    swayPhase: 0.4,
    swayAmp: 0.22,
    smokeTimer: 0,
  });

  const officer = sim.soldiers.find((s) => s.alive && s.faction === 'allies' && s.role === 'officer');
  if (officer) {
    saySoldierLine(officer, ds.wave === 4 ? '最后一道总攻！绝不后退半步！' : sharedDialogueRouter.drawDefenseWaveLine(), 3.4, 4);
  }
  sim.audio.playOfficerWhistle(DEFENSE_LINE_2_X, false);
  return true;
}

export function plantDefenseMine(sim: WorldSimulation, planter: Soldier): boolean {
  const ds = sim.defenseState;
  if (!ds || ds.minesLeft <= 0 || !planter.alive || planter.inVehicleId !== null) return false;
  const mx = clamp(planter.x + planter.facing * 24, MAP_ZONES.forwardAidX, DEFENSE_HQ_X - 240);
  const kind = ds.minesLeft % 2 === 0 ? 'at_mine' : 'ap_tripwire';
  ds.minesLeft -= 1;
  sim.mines.push({
    id: 9200 + Math.floor(Math.random() * 90000),
    kind,
    faction: 'allies',
    x: mx,
    y: sim.terrain.getTerrainY(mx),
    armed: true,
    triggerTimer: 0,
    disarmProgress: 0,
  });
  sim.audio.playActionConfirm(mx);
  sim.tasksCompleted++;
  saySoldierLine(
    planter,
    `${kind === 'at_mine' ? '反坦克雷' : '绊线雷'}埋好了！（剩余 ${ds.minesLeft} 枚）`,
    2.2,
    2
  );
  return true;
}

export function stepDefenseMode(sim: WorldSimulation, dt: number): void {
  const ds = sim.defenseState;
  if (!ds || sim.victory || sim.defeat) return;

  const hq = sim.getEnemyHq();
  if (!hq || hq.hp <= 0) {
    ds.phase = 'lost';
    sim.triggerDefeat();
    return;
  }

  // Track dynamic 3-line defensive retreat when attackers push past Line 1 or Line 2
  const deepestAttacker = sim.soldiers.reduce(
    (mx, s) => (s.alive && s.faction === 'enemies' ? Math.max(mx, s.x) : mx),
    0
  );
  const deepestVeh = sim.vehicles.reduce(
    (mx, v) => (!v.destroyed && v.faction === 'enemies' ? Math.max(mx, v.x) : mx),
    0
  );
  const breachX = Math.max(deepestAttacker, deepestVeh);
  if (ds.activeLine === 1 && breachX > DEFENSE_LINE_1_X + 750) {
    ds.activeLine = 2;
    sim.director.frontlineX = DEFENSE_LINE_2_X;
    for (const d of sim.soldiers) {
      if (d.alive && d.faction === 'allies' && !d.isPlayer && d.aiAnchorX < DEFENSE_LINE_2_X - 180) {
        d.aiAnchorX = DEFENSE_LINE_2_X + (d.id % 5) * 32;
      }
    }
    sim.events.unshift({
      id: Date.now() % 100000,
      title: '前沿铁丝网失守 · 吹哨退守第二道主战壕防线！',
      kind: 'counterattack',
      x: DEFENSE_LINE_2_X,
      timer: 6.5,
      duration: 6.5,
    });
    sim.audio.playOfficerWhistle(DEFENSE_LINE_2_X, true);
    sim.audio.playDefenseAlarm();
  } else if (ds.activeLine === 2 && breachX > DEFENSE_LINE_2_X + 1650) {
    ds.activeLine = 3;
    sim.director.frontlineX = DEFENSE_LINE_3_X;
    for (const d of sim.soldiers) {
      if (d.alive && d.faction === 'allies' && !d.isPlayer && d.aiAnchorX < DEFENSE_LINE_3_X - 240) {
        d.aiAnchorX = DEFENSE_LINE_3_X + (d.id % 5) * 36;
      }
    }
    sim.events.unshift({
      id: Date.now() % 100000,
      title: '主战壕被突破 · 全部退回赤铁总指挥部死守！',
      kind: 'counterattack',
      x: DEFENSE_LINE_3_X,
      timer: 7.5,
      duration: 7.5,
    });
    sim.audio.playOfficerWhistle(DEFENSE_LINE_3_X, true);
    sim.audio.playDefenseAlarm();
  }

  if (ds.phase === 'prep' || ds.phase === 'lull') {
    sim.director.battlePhase = 'lull';
    ds.timer -= dt;
    if (ds.timer <= 0) {
      startNextDefenseWave(sim);
    }
    return;
  }

  if (ds.phase === 'wave') {
    ds.waveElapsed += dt;
    // Drain spawn queue safely west of the player's trench
    if (ds.spawnQueue.length > 0) {
      ds.spawnTimer -= dt;
      if (ds.spawnTimer <= 0) {
        const entry = ds.spawnQueue.shift()!;
        ds.spawnTimer = entry.delay;
        const spawnX = clamp(DEFENSE_SPAWN_X + (Math.random() - 0.5) * 280, 28600, 30600);
        if (entry.kind === 'soldier') {
          const s = sim.spawnSoldier('enemies', entry.role ?? 'rifleman', spawnX, undefined, false, 100 + ds.wave);
          s.facing = 1;
          s.aiAnchorX = DEFENSE_HQ_X - 180;
          if (entry.isSpotter) {
            s.isSpotter = true;
            s.spotterTimer = 14;
            s.spotterGlint = 0;
          }
        } else if (entry.kind === 'ifv') {
          const v = createIFV('enemies', spawnX - 120, sim.terrain, `青原-${ds.wave}车`, DEFENSE_HQ_X - 380);
          v.turretAngle = 0;
          sim.vehicles.push(v);
        } else if (entry.kind === 'tank') {
          const v = createTank('enemies', spawnX - 180, sim.terrain, `青原重甲-${ds.wave}`, DEFENSE_HQ_X - 420);
          v.turretAngle = 0;
          sim.vehicles.push(v);
        } else if (entry.kind === 'drone') {
          sim.spawnDrone('enemies', 'fpv', spawnX, DEFENSE_LINE_2_X + 120);
        }
      }
    }

    // Light periodic harassing mortar fire during waves 2-4
    if (ds.wave >= 2 && Math.random() < dt * (0.04 * ds.wave)) {
      const targetX = clamp(
        (ds.activeLine === 1 ? DEFENSE_LINE_1_X : ds.activeLine === 2 ? DEFENSE_LINE_2_X : DEFENSE_LINE_3_X) +
          (Math.random() - 0.5) * 320,
        DEFENSE_LINE_1_X - 240,
        DEFENSE_HQ_X - 120
      );
      sim.artilleryStrikes.push({
        x: targetX,
        warningTimer: 2.4,
        totalWarning: 2.4,
        faction: 'enemies',
        fired: false,
      });
      sim.audio.playShellWhistle(targetX);
    }

    // Check wave completion (all queued spawned AND <= 0 alive enemy soldiers & vehicles!)
    const aliveAttackers = sim.soldiers.filter((s) => s.alive && s.faction === 'enemies').length;
    const aliveVeh = sim.vehicles.filter((v) => !v.destroyed && v.faction === 'enemies').length;
    if (ds.spawnQueue.length === 0 && aliveAttackers === 0 && aliveVeh === 0) {
      if (ds.wave >= ds.totalWaves) {
        ds.phase = 'won';
        sim.triggerDefenseVictory();
      } else {
        ds.phase = 'lull';
        ds.timer = LULL_DURATION;
        ds.minesLeft = Math.min(8, ds.minesLeft + 2);
        // Small defender reinforcement squad arrives at HQ between waves
        for (const r of ['rifleman', 'assault'] as SoldierRole[]) {
          const rx = DEFENSE_LINE_3_X - 80 + Math.random() * 120;
          const ally = sim.spawnSoldier('allies', r, rx, undefined, false, 1);
          ally.facing = -1;
          ally.aiAnchorX = ds.activeLine === 1 ? DEFENSE_LINE_1_X : ds.activeLine === 2 ? DEFENSE_LINE_2_X : DEFENSE_LINE_3_X;
        }
        sim.events.unshift({
          id: Date.now() % 100000,
          title: `第 ${ds.wave} 波已击退 · 战歇 35 秒：补雷(+2)、修车、救人（靠近弹药库 [E] 立即迎敌）`,
          kind: 'supply_critical',
          x: DEFENSE_LINE_2_X,
          timer: 8.5,
          duration: 8.5,
        });
      }
    }
  }
}
