import type { Faction } from './types';
import { computeAgeAtDate } from './memorialRoster';

export interface MemorialWallEntry {
  name: string;
  birthDate: string;
  deathDate: string;
  age: number;
  distanceMeters: number;
  faction: Faction;
  recordedAt: number;
}

const MEMORIAL_WALL_KEY = 'stickman_frontline_memorial_wall_v1';

export const QINGYUAN_SQUAD_NAMES: readonly string[] = [
  '周卫民', '许青松', '孟德海', '沈志远', '程大勇', '魏晓斌',
  '陆家明', '姜文涛', '顾承泽', '范建华', '方永昌', '石磊',
  '邱志强', '白小川', '廖明辉', '邵俊峰', '崔文杰', '侯长青',
];

export const RED_IRON_SOLDIER_NAMES: readonly string[] = [
  '铁川', '韩烈', '严峻', '耿岩', '岳石', '郝锋',
  '焦刚', '段寒', '雷鸣', '秦铁', '彭锐', '柴明',
];

export function loadMemorialWall(): MemorialWallEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(MEMORIAL_WALL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is MemorialWallEntry =>
        Boolean(e) && typeof e.name === 'string' && typeof e.birthDate === 'string' && typeof e.deathDate === 'string'
    );
  } catch {
    return [];
  }
}

export function recordFallenOnWall(entry: {
  name: string;
  birthDate: string;
  deathDate: string;
  distanceMeters: number;
  faction?: Faction;
}): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const list = loadMemorialWall();
    if (list.some((item) => item.name === entry.name && item.deathDate === entry.deathDate)) {
      return;
    }
    const age = computeAgeAtDate(entry.birthDate, entry.deathDate);
    list.unshift({
      name: entry.name,
      birthDate: entry.birthDate,
      deathDate: entry.deathDate,
      age,
      distanceMeters: Math.max(0, Math.round(entry.distanceMeters)),
      faction: entry.faction ?? 'allies',
      recordedAt: Date.now(),
    });
    if (list.length > 80) list.length = 80;
    localStorage.setItem(MEMORIAL_WALL_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}
