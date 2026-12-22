import type { MapTheme, PlayerNation } from './types';

export interface CampaignCheckpoint {
  sectorId: string;
  sectorName: string;
  playerNation?: PlayerNation;
  mapTheme?: MapTheme;
  playerX: number;
  frontlineX: number;
  elapsedTime: number;
  warKillsAllies: number;
  warKillsEnemies: number;
  enemyVehiclesDestroyed: number;
  tasksCompleted: number;
  fallenPlayerNames: Array<{ name: string; birthDate: string; deathDate: string }>;
  savedAt: number;
}

const CHECKPOINT_KEY = 'stickman_frontline_checkpoint_v1';

export const CHECKPOINT_MILESTONES: ReadonlyArray<{ id: string; name: string; x: number }> = [
  { id: 'elm_village', name: '榆树村', x: 4800 },
  { id: 'graystone', name: '灰石镇', x: 9400 },
  { id: 'canal_ruins', name: '废墟河谷', x: 14900 },
  { id: 'nomans_land', name: '无人区前沿', x: 20400 },
  { id: 'frontline_trench', name: '前沿战壕', x: 28400 },
  { id: 'enemy_ridge', name: '敌军纵深', x: 35800 },
];

export function loadCheckpoint(): CampaignCheckpoint | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(CHECKPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CampaignCheckpoint>;
    if (typeof parsed.playerX !== 'number' || !Number.isFinite(parsed.playerX)) return null;
    if (typeof parsed.sectorName !== 'string' || typeof parsed.sectorId !== 'string') return null;
    return {
      sectorId: parsed.sectorId,
      sectorName: parsed.sectorName,
      playerNation: parsed.playerNation === 'rediron' ? 'rediron' : 'qingyuan',
      mapTheme: parsed.mapTheme === 'winter' ? 'winter' : 'rain',
      playerX: parsed.playerX,
      frontlineX: typeof parsed.frontlineX === 'number' ? parsed.frontlineX : 30800,
      elapsedTime: typeof parsed.elapsedTime === 'number' ? parsed.elapsedTime : 0,
      warKillsAllies: typeof parsed.warKillsAllies === 'number' ? parsed.warKillsAllies : 0,
      warKillsEnemies: typeof parsed.warKillsEnemies === 'number' ? parsed.warKillsEnemies : 0,
      enemyVehiclesDestroyed: typeof parsed.enemyVehiclesDestroyed === 'number' ? parsed.enemyVehiclesDestroyed : 0,
      tasksCompleted: typeof parsed.tasksCompleted === 'number' ? parsed.tasksCompleted : 0,
      fallenPlayerNames: Array.isArray(parsed.fallenPlayerNames) ? parsed.fallenPlayerNames : [],
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveCheckpoint(cp: CampaignCheckpoint): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CHECKPOINT_KEY, JSON.stringify(cp));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearCheckpoint(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CHECKPOINT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}
