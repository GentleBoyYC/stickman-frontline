import type { Faction } from './types';

export interface CollectedLetterRecord {
  id: string;
  faction: Faction;
  title: string;
  sender: string;
  recipient: string;
  dateLabel: string;
  summary: string;
  body: string[];
  fallenSoldierName?: string;
  collectedAt: number;
}

export interface CollectedLeafletRecord {
  id: string;
  faction: Faction;
  title: string;
  summary: string;
  body: string[];
  collectedAt: number;
}

const LETTER_ARCHIVE_KEY = 'stickman_frontline_letters_v1';
const LEAFLET_ARCHIVE_KEY = 'stickman_frontline_leaflets_v1';

export function loadCollectedLetters(): CollectedLetterRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LETTER_ARCHIVE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is CollectedLetterRecord =>
        Boolean(e) &&
        typeof e.id === 'string' &&
        typeof e.title === 'string' &&
        Array.isArray(e.body)
    );
  } catch {
    return [];
  }
}

export function recordCollectedLetter(entry: Omit<CollectedLetterRecord, 'collectedAt'>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const list = loadCollectedLetters();
    if (list.some((item) => item.id === entry.id)) return;
    list.unshift({
      ...entry,
      collectedAt: Date.now(),
    });
    if (list.length > 60) list.length = 60;
    localStorage.setItem(LETTER_ARCHIVE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadCollectedLeaflets(): CollectedLeafletRecord[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(LEAFLET_ARCHIVE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is CollectedLeafletRecord =>
        Boolean(e) &&
        typeof e.id === 'string' &&
        typeof e.title === 'string' &&
        Array.isArray(e.body)
    );
  } catch {
    return [];
  }
}

export function recordCollectedLeaflet(entry: Omit<CollectedLeafletRecord, 'collectedAt'>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const list = loadCollectedLeaflets();
    if (list.some((item) => item.id === entry.id)) return;
    list.unshift({
      ...entry,
      collectedAt: Date.now(),
    });
    if (list.length > 40) list.length = 40;
    localStorage.setItem(LEAFLET_ARCHIVE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}
