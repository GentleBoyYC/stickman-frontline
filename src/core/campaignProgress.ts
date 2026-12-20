import type { PlayerNation } from './types';

export interface CampaignProgress {
  qingyuanCleared: boolean;
  redironCleared: boolean;
  lastClearedAt: number | null;
}

const PROGRESS_KEY = 'stickman_frontline_progress_v1';

export function loadCampaignProgress(): CampaignProgress {
  try {
    if (typeof localStorage === 'undefined') {
      return { qingyuanCleared: false, redironCleared: false, lastClearedAt: null };
    }
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) {
      return { qingyuanCleared: false, redironCleared: false, lastClearedAt: null };
    }
    const parsed = JSON.parse(raw) as Partial<CampaignProgress>;
    return {
      qingyuanCleared: Boolean(parsed.qingyuanCleared),
      redironCleared: Boolean(parsed.redironCleared),
      lastClearedAt: typeof parsed.lastClearedAt === 'number' ? parsed.lastClearedAt : null,
    };
  } catch {
    return { qingyuanCleared: false, redironCleared: false, lastClearedAt: null };
  }
}

export function markCampaignCleared(nation: PlayerNation): CampaignProgress {
  const prev = loadCampaignProgress();
  const next: CampaignProgress = {
    qingyuanCleared: prev.qingyuanCleared || nation === 'qingyuan',
    redironCleared: prev.redironCleared || nation === 'rediron',
    lastClearedAt: Date.now(),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}
