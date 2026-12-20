import { WEAPON_SPECS } from '../core/constants';
import type { MemorialEntry } from '../core/memorialRoster';
import type {
  Faction,
  FrontlineNode,
  PlayerInputState,
  Soldier,
  SoldierRole,
  SupplyCrate,
  Vehicle,
  WarEvent,
} from '../core/types';
import { createIFV, createTank } from '../entities/vehicles';
import type { BattlefieldTerrain } from '../world/terrain';

export interface TutorialStepDef {
  title: string;
  hint: string;
}

export const TUTORIAL_STEPS: readonly TutorialStepDef[] = [
  { title: '移动与姿势', hint: '按 A/D 左右移动，按 C 蹲伏，按 Z 匍匐' },
  { title: '翻越弹坑', hint: '向右推进并用 W/Space 翻越前方的弹坑土坡' },
  { title: '射击与换弹', hint: '左键击倒前方真人靶，再按 R 换弹' },
  { title: '挖掘战壕', hint: '按 4 切出工兵铲，按住左键挖土筑掩体' },
  { title: '急救包扎', hint: '走到前方倒地伤员旁按 F 进行包扎' },
  { title: '搬运整备', hint: '按 E 拎起燃油桶，走到步战车旁按 E 加油' },
  { title: '登车开火', hint: '按 E 登车 → 按 F 切炮手位左键开炮 → 再按 E 下车' },
  { title: '投雷与近战', hint: '长按 G 投掷手雷（或 Q 烟雾），按 X 近战撞击' },
];

export interface RangeTargetSlot {
  x: number;
  role: SoldierRole;
  stance: 'stand' | 'crouch';
  respawnTimer: number;
  soldierId: number | null;
}

export interface TutorialFlags {
  moved: boolean;
  crouched: boolean;
  proned: boolean;
  climbed: boolean;
  shotTarget: boolean;
  reloaded: boolean;
  dugTrench: boolean;
  healedAlly: boolean;
  deliveredFuel: boolean;
  boarded: boolean;
  firedTurret: boolean;
  exited: boolean;
  threwGrenade: boolean;
  meleed: boolean;
}

export function createDefaultTutorialFlags(): TutorialFlags {
  return {
    moved: false,
    crouched: false,
    proned: false,
    climbed: false,
    shotTarget: false,
    reloaded: false,
    dugTrench: false,
    healedAlly: false,
    deliveredFuel: false,
    boarded: false,
    firedTurret: false,
    exited: false,
    threwGrenade: false,
    meleed: false,
  };
}

export function equipAllRangeWeapons(s: Soldier): void {
  const allIds = ['rifle', 'assault', 'smg', 'lmg', 'sniper', 'at_launcher', 'pistol', 'shovel'] as const;
  s.slots = allIds.map((id) => {
    const spec = WEAPON_SPECS[id];
    return {
      weaponId: id,
      magAmmo: spec.magSize,
      reserveAmmo: spec.category === 'tool' ? 0 : spec.magSize * 12,
    };
  });
  s.activeSlot = 1; // default to assault rifle
  s.fragGrenades = 5;
  s.smokeGrenades = 5;
  s.bandages = 5;
}

export interface ModeSceneCallbacks {
  spawnSoldier: (
    faction: Faction,
    role: SoldierRole,
    x: number,
    speech?: string,
    isPlayer?: boolean,
    squadId?: number
  ) => Soldier;
  spawnCrate: (kind: SupplyCrate['kind'], x: number) => SupplyCrate;
  drawNextMemorial: () => MemorialEntry;
}

export function buildTrainingRangeScene(
  terrain: BattlefieldTerrain,
  vehicles: Vehicle[],
  events: WarEvent[],
  cb: ModeSceneCallbacks,
  spawnTargetVehicle: () => void
): {
  nodes: FrontlineNode[];
  player: Soldier;
  rangeTargets: RangeTargetSlot[];
  cameraX: number;
  cameraY: number;
} {
  terrain.flattenRange(200, 4100, 566);
  terrain.carveCrater(2250, 44, 24, false);
  terrain.obstacles = [
    { id: 5001, kind: 'sandbag', x: 2140, y: terrain.getTerrainY(2140), width: 42, height: 22, hp: 9999 },
    { id: 5002, kind: 'sandbag', x: 2660, y: terrain.getTerrainY(2660), width: 42, height: 22, hp: 9999 },
    { id: 5003, kind: 'sandbag', x: 3000, y: terrain.getTerrainY(3000), width: 42, height: 22, hp: 9999 },
  ];
  terrain.landmarks = [
    { kind: 'barracks', x: 240, y: terrain.getTerrainY(240), width: 200, height: 80, lit: true },
    { kind: 'camo_net', x: 460, y: terrain.getTerrainY(460), width: 136, height: 62, label: '全武器架' },
    { kind: 'fuel_tanks', x: 680, y: terrain.getTerrainY(680), width: 120, height: 58, label: '油料站' },
    { kind: 'camo_net', x: 880, y: terrain.getTerrainY(880), width: 136, height: 64, label: '弹药库' },
    { kind: 'signpost', x: 1920, y: terrain.getTerrainY(1920), width: 40, height: 52, label: '靶道 20m' },
    { kind: 'signpost', x: 2700, y: terrain.getTerrainY(2700), width: 40, height: 52, label: '靶道 60m' },
    { kind: 'signpost', x: 3360, y: terrain.getTerrainY(3360), width: 40, height: 52, label: '重靶区' },
    { kind: 'lamp_post', x: 540, y: terrain.getTerrainY(540), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 1120, y: terrain.getTerrainY(1120), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 1520, y: terrain.getTerrainY(1520), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 2080, y: terrain.getTerrainY(2080), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 2820, y: terrain.getTerrainY(2820), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 3680, y: terrain.getTerrainY(3680), width: 10, height: 74, lit: true },
  ];
  const nodes: FrontlineNode[] = [
    { id: 1, name: '全武器整备架', kind: 'gear_rack', faction: 'allies', x: 460, y: terrain.getTerrainY(460), ammo: 999, maxAmmo: 999, supplies: 999, maxSupplies: 999, hp: 9999, maxHp: 9999, operatorId: null, cooldown: 0 },
    { id: 2, name: '靶场油料站', kind: 'fuel_depot', faction: 'allies', x: 680, y: terrain.getTerrainY(680), ammo: 0, maxAmmo: 0, supplies: 999, maxSupplies: 999, hp: 9999, maxHp: 9999, operatorId: null, cooldown: 0 },
    { id: 3, name: '靶场弹药库', kind: 'ammo_dump', faction: 'allies', x: 880, y: terrain.getTerrainY(880), ammo: 999, maxAmmo: 999, supplies: 999, maxSupplies: 999, hp: 9999, maxHp: 9999, operatorId: null, cooldown: 0 },
    { id: 4, name: '靶场医疗棚', kind: 'aid_station', faction: 'allies', x: 1060, y: terrain.getTerrainY(1060), ammo: 0, maxAmmo: 0, supplies: 999, maxSupplies: 999, hp: 9999, maxHp: 9999, operatorId: null, cooldown: 0 },
  ];

  const player = cb.spawnSoldier('allies', 'assault', 560, undefined, true, 1);
  const idEntry = cb.drawNextMemorial();
  player.memorial = idEntry;
  player.name = idEntry.name;
  equipAllRangeWeapons(player);

  const rangeIfv = createIFV('allies', 1280, terrain, '试验-IFV', 1280);
  rangeIfv.fuel = 100;
  rangeIfv.turretAmmo = rangeIfv.maxTurretAmmo;
  const rangeTank = createTank('allies', 1680, terrain, '试验-TANK', 1680);
  rangeTank.fuel = 100;
  rangeTank.turretAmmo = rangeTank.maxTurretAmmo;
  vehicles.push(rangeIfv, rangeTank);

  const rangeTargets: RangeTargetSlot[] = [
    { x: 2020, role: 'rifleman', stance: 'stand', respawnTimer: 0, soldierId: null },
    { x: 2210, role: 'assault', stance: 'crouch', respawnTimer: 0, soldierId: null },
    { x: 2450, role: 'mg_gunner', stance: 'stand', respawnTimer: 0, soldierId: null },
    { x: 2740, role: 'sniper', stance: 'crouch', respawnTimer: 0, soldierId: null },
    { x: 3070, role: 'rifleman', stance: 'crouch', respawnTimer: 0, soldierId: null },
    { x: 3390, role: 'at_specialist', stance: 'stand', respawnTimer: 0, soldierId: null },
  ];
  for (const slot of rangeTargets) {
    const t = cb.spawnSoldier('enemies', slot.role, slot.x, undefined, false, 199);
    t.stance = slot.stance;
    t.facing = -1;
    t.aimAngle = Math.PI;
    slot.soldierId = t.id;
  }

  spawnTargetVehicle();
  cb.spawnCrate('fuel', 725);
  cb.spawnCrate('shell', 925);
  events.push({
    id: 0,
    title: '训练场：1–8 切换全武器 · A/D 驾驶载具 · 真人靶与靶车自动刷新',
    kind: 'supply_critical',
    x: player.x,
    timer: 8,
    duration: 8,
  });

  return {
    nodes,
    player,
    rangeTargets,
    cameraX: player.x + 180,
    cameraY: player.y - 120,
  };
}

export function buildTutorialScene(
  terrain: BattlefieldTerrain,
  vehicles: Vehicle[],
  cb: ModeSceneCallbacks
): {
  nodes: FrontlineNode[];
  player: Soldier;
  tutorialDummyId: number;
  cameraX: number;
  cameraY: number;
} {
  terrain.flattenRange(200, 3200, 566);
  terrain.carveCrater(790, 62, 34, false);
  terrain.obstacles = [
    { id: 6001, kind: 'sandbag', x: 1180, y: terrain.getTerrainY(1180), width: 40, height: 22, hp: 9999 },
  ];
  terrain.landmarks = [
    { kind: 'barracks', x: 260, y: terrain.getTerrainY(260), width: 180, height: 76, lit: true },
    { kind: 'signpost', x: 700, y: terrain.getTerrainY(700), width: 44, height: 48, label: '翻越' },
    { kind: 'signpost', x: 1030, y: terrain.getTerrainY(1030), width: 44, height: 48, label: '射击' },
    { kind: 'signpost', x: 1290, y: terrain.getTerrainY(1290), width: 44, height: 48, label: '挖壕' },
    { kind: 'signpost', x: 1480, y: terrain.getTerrainY(1480), width: 44, height: 48, label: '急救' },
    { kind: 'signpost', x: 1700, y: terrain.getTerrainY(1700), width: 44, height: 48, label: '加油' },
    { kind: 'signpost', x: 1960, y: terrain.getTerrainY(1960), width: 44, height: 48, label: '登车' },
    { kind: 'lamp_post', x: 500, y: terrain.getTerrainY(500), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 1100, y: terrain.getTerrainY(1100), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 1580, y: terrain.getTerrainY(1580), width: 10, height: 74, lit: true },
    { kind: 'lamp_post', x: 2040, y: terrain.getTerrainY(2040), width: 10, height: 74, lit: true },
  ];
  const nodes: FrontlineNode[] = [
    { id: 1, name: '教学弹药架', kind: 'gear_rack', faction: 'allies', x: 380, y: terrain.getTerrainY(380), ammo: 999, maxAmmo: 999, supplies: 999, maxSupplies: 999, hp: 9999, maxHp: 9999, operatorId: null, cooldown: 0 },
    { id: 2, name: '教学油料站', kind: 'fuel_depot', faction: 'allies', x: 1620, y: terrain.getTerrainY(1620), ammo: 0, maxAmmo: 0, supplies: 999, maxSupplies: 999, hp: 9999, maxHp: 9999, operatorId: null, cooldown: 0 },
  ];

  const player = cb.spawnSoldier('allies', 'assault', 460, undefined, true, 1);
  const idEntry = cb.drawNextMemorial();
  player.memorial = idEntry;
  player.name = idEntry.name;
  player.bandages = 5;
  player.fragGrenades = 5;
  player.smokeGrenades = 5;

  const dummy = cb.spawnSoldier('enemies', 'rifleman', 1120, undefined, false, 199);
  dummy.facing = -1;
  dummy.aimAngle = Math.PI;

  const wounded = cb.spawnSoldier('allies', 'rifleman', 1480, '按 [F] 帮我包扎一下！', false, 1);
  wounded.hp = 30;
  wounded.downed = true;
  wounded.stance = 'downed';
  wounded.bleedRate = 0.05;

  cb.spawnCrate('fuel', 1680);
  const tutIfv = createIFV('allies', 1940, terrain, '教学-IFV', 1940);
  tutIfv.fuel = 65;
  tutIfv.turretAmmo = tutIfv.maxTurretAmmo;
  vehicles.push(tutIfv);

  return {
    nodes,
    player,
    tutorialDummyId: dummy.id,
    cameraX: player.x + 140,
    cameraY: player.y - 120,
  };
}

export function evaluateTutorialStep(
  soldiers: Soldier[],
  player: Soldier | undefined,
  input: PlayerInputState,
  flags: TutorialFlags,
  currentStep: number,
  completed: boolean,
  onAdvance: (nextStep: number, finished: boolean, playerX: number) => void
): { nextStep: number; finished: boolean } {
  if (!player || !player.alive || completed) {
    return { nextStep: currentStep, finished: completed };
  }
  if (Math.abs(player.vx) > 20) flags.moved = true;
  if (player.stance === 'crouch') flags.crouched = true;
  if (player.stance === 'prone') flags.proned = true;
  if (player.climb.active || player.x > 845) flags.climbed = true;
  if (player.reloading || input.reloadPressed) flags.reloaded = true;
  if (player.inVehicleId !== null) flags.boarded = true;
  if (flags.boarded && player.inVehicleId === null && !player.boarding) {
    flags.exited = true;
  }
  if (!soldiers.some((s) => s.faction === 'allies' && !s.isPlayer && s.downed)) {
    flags.healedAlly = true;
  }

  const stepDone = [
    flags.moved && flags.crouched && flags.proned,
    flags.climbed,
    flags.shotTarget && flags.reloaded,
    flags.dugTrench,
    flags.healedAlly,
    flags.deliveredFuel,
    flags.boarded && flags.firedTurret && flags.exited,
    flags.threwGrenade && flags.meleed,
  ];
  let nextStep = currentStep;
  while (nextStep < stepDone.length && stepDone[nextStep]) {
    nextStep++;
  }
  const finished = nextStep >= TUTORIAL_STEPS.length;
  if (nextStep > currentStep) {
    onAdvance(nextStep, finished, player.x);
  }
  return { nextStep, finished };
}
