import { loadCollectedLetters } from '../core/letterArchive';
import type { Faction, MapTheme } from '../core/types';
import {
  BASE_PREP_PAIRS,
  COMBAT_BARKS_ALLIES,
  COMBAT_BARKS_ENEMIES,
  ENEMY_CHAT_PAIRS,
  FRONTLINE_CHAT_PAIRS,
  HOLD_TRENCH_PAIRS,
  IFV_RIDE_PAIRS,
  MARCH_ROAD_LYRICS,
  MOURNING_LINES,
  RADIO_BULLETINS,
  VICTORY_CHEER_LINES,
  VILLAGE_CALM_PAIRS,
} from './dialogueBank';
import {
  DEFENSE_CALM_PAIRS,
  DEFENSE_WAVE_LINES,
  DRONE_SPOTTED_LINES,
  EXTENDED_LEAFLETS,
  LONG_LETTERS,
  LOW_AMMO_LINES,
  RAIN_CALM_PAIRS,
  RAIN_COMBAT_BARKS,
  RAIN_HOLD_PAIRS,
  RAIN_MARCH_LINES,
  RAIN_RADIO_BULLETINS,
  RAIN_SMOKE_PAIRS,
  TANK_SPOTTED_LINES,
  WINTER_CALM_PAIRS,
  WINTER_COMBAT_BARKS,
  WINTER_HOLD_PAIRS,
  WINTER_MARCH_LINES,
  WINTER_RADIO_BULLETINS,
  WINTER_SMOKE_PAIRS,
  type ExtendedLeafletEntry,
  type LongLetterEntry,
} from './extendedDialogueBank';

const RAIN_ONLY_RE = /下雨|冷雨|淋雨|雨水|雨幕|雨夜|冒雨|雨停|湿透|雨打|暴雨|雨雾|水坑|水沟|积水|雨声|泡雨水|淋着/;
const WINTER_ONLY_RE = /下雪|大雪|暴雪|雪原|雪地|积雪|鹅毛雪|落雪|冻僵|雪橇|雪光|冰面|冰裂|雪夜|白雪/;

export function isLineCompatibleWithTheme(text: string, theme: MapTheme): boolean {
  if (theme === 'winter') return !RAIN_ONLY_RE.test(text);
  return !WINTER_ONLY_RE.test(text);
}

export function isPairCompatibleWithTheme(pair: [string, string], theme: MapTheme): boolean {
  return isLineCompatibleWithTheme(pair[0], theme) && isLineCompatibleWithTheme(pair[1], theme);
}

/**
 * Draw-without-replacement Fisher-Yates shuffle deck so lines and letters
 * never repeat back-to-back until the entire pool has been consumed.
 */
class ShuffleDeck<T> {
  private order: number[] = [];
  private cursor = 0;

  constructor(private readonly items: readonly T[]) {}

  public next(): T {
    if (this.items.length === 0) {
      throw new Error('ShuffleDeck cannot draw from empty pool');
    }
    if (this.order.length !== this.items.length || this.cursor >= this.order.length) {
      this.order = Array.from({ length: this.items.length }, (_, i) => i);
      for (let i = this.order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.order[i];
        this.order[i] = this.order[j];
        this.order[j] = tmp;
      }
      this.cursor = 0;
    }
    return this.items[this.order[this.cursor++]];
  }

  public reset(): void {
    this.order = [];
    this.cursor = 0;
  }
}

export interface ChatContext {
  theme: MapTheme;
  inVehicle: boolean;
  faction: Faction;
  x: number;
  isDefense: boolean;
}

export class DialogueRouter {
  private decks = new Map<string, ShuffleDeck<unknown>>();
  private usedLetterIds = new Set<string>();
  private usedLeafletIds = new Set<string>();

  public reset(): void {
    this.decks.clear();
    this.usedLetterIds.clear();
    this.usedLeafletIds.clear();
  }

  private drawFrom<T>(key: string, items: readonly T[]): T {
    let deck = this.decks.get(key) as ShuffleDeck<T> | undefined;
    if (!deck) {
      deck = new ShuffleDeck(items);
      this.decks.set(key, deck as ShuffleDeck<unknown>);
    }
    return deck.next();
  }

  /**
   * Draws an unseen long family letter preferring the fallen soldier's faction.
   * Resets cleanly only after all 38 letters have been issued.
   */
  public drawLetter(faction: Faction): LongLetterEntry {
    const archivedIds = new Set(loadCollectedLetters().map((l) => l.id));
    if (this.usedLetterIds.size >= LONG_LETTERS.length) {
      this.usedLetterIds.clear();
    }
    const isFresh = (l: LongLetterEntry) => !this.usedLetterIds.has(l.id) && !archivedIds.has(l.id);
    const facFresh = LONG_LETTERS.filter((l) => l.faction === faction && isFresh(l));
    const anyFresh = LONG_LETTERS.filter(isFresh);
    const facUnseen = LONG_LETTERS.filter((l) => l.faction === faction && !this.usedLetterIds.has(l.id));
    const pool =
      facFresh.length > 0
        ? facFresh
        : anyFresh.length > 0
        ? anyFresh
        : facUnseen.length > 0
        ? facUnseen
        : LONG_LETTERS.filter((l) => !this.usedLetterIds.has(l.id));
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? LONG_LETTERS[0];
    this.usedLetterIds.add(picked.id);
    return picked;
  }

  /**
   * Draws an unseen extended propaganda leaflet preferring the issuing faction.
   */
  public drawLeaflet(faction?: Faction): ExtendedLeafletEntry {
    if (this.usedLeafletIds.size >= EXTENDED_LEAFLETS.length) {
      this.usedLeafletIds.clear();
    }
    const facUnseen = faction
      ? EXTENDED_LEAFLETS.filter((l) => l.faction === faction && !this.usedLeafletIds.has(l.id))
      : [];
    const pool = facUnseen.length > 0 ? facUnseen : EXTENDED_LEAFLETS.filter((l) => !this.usedLeafletIds.has(l.id));
    const picked = pool[Math.floor(Math.random() * pool.length)] ?? EXTENDED_LEAFLETS[0];
    this.usedLeafletIds.add(picked.id);
    return picked;
  }

  public drawChatPair(ctx: ChatContext): [string, string] {
    const { theme, inVehicle, faction, x, isDefense } = ctx;
    if (inVehicle) {
      const key = `chat:veh:${theme}`;
      return this.drawFrom(
        key,
        IFV_RIDE_PAIRS.filter((p) => isPairCompatibleWithTheme(p, theme))
      );
    }

    if (isDefense) {
      const key = `chat:def:${theme}`;
      const hold = theme === 'winter' ? WINTER_HOLD_PAIRS : RAIN_HOLD_PAIRS;
      const smoke = theme === 'winter' ? WINTER_SMOKE_PAIRS : RAIN_SMOKE_PAIRS;
      return this.drawFrom(key, [...DEFENSE_CALM_PAIRS, ...hold, ...smoke]);
    }

    if (faction === 'allies' && x < 3200) {
      const key = `chat:base:${theme}`;
      const smoke = theme === 'winter' ? WINTER_SMOKE_PAIRS : RAIN_SMOKE_PAIRS;
      const base = BASE_PREP_PAIRS.filter((p) => isPairCompatibleWithTheme(p, theme));
      return this.drawFrom(key, [...base, ...smoke.slice(0, 4)]);
    }

    if (faction === 'allies' && x >= 3200 && x < 12000) {
      const key = `chat:village:${theme}`;
      const village = VILLAGE_CALM_PAIRS.filter((p) => isPairCompatibleWithTheme(p, theme));
      const weatherCalm = (theme === 'winter' ? WINTER_CALM_PAIRS : RAIN_CALM_PAIRS).slice(0, 10);
      return this.drawFrom(key, [...village, ...weatherCalm]);
    }

    if (faction === 'allies' && x > 27000) {
      const key = `chat:hold:${theme}`;
      const holdW = theme === 'winter' ? WINTER_HOLD_PAIRS : RAIN_HOLD_PAIRS;
      const calmW = theme === 'winter' ? WINTER_CALM_PAIRS : RAIN_CALM_PAIRS;
      const smokeW = theme === 'winter' ? WINTER_SMOKE_PAIRS : RAIN_SMOKE_PAIRS;
      const legacyHold = HOLD_TRENCH_PAIRS.filter((p) => isPairCompatibleWithTheme(p, theme));
      return this.drawFrom(key, [...holdW, ...calmW, ...smokeW, ...legacyHold]);
    }

    if (faction === 'allies') {
      const key = `chat:front:${theme}`;
      const calmW = theme === 'winter' ? WINTER_CALM_PAIRS : RAIN_CALM_PAIRS;
      const smokeW = theme === 'winter' ? WINTER_SMOKE_PAIRS : RAIN_SMOKE_PAIRS;
      const legacyFront = FRONTLINE_CHAT_PAIRS.filter((p) => isPairCompatibleWithTheme(p, theme));
      return this.drawFrom(key, [...calmW, ...smokeW, ...legacyFront]);
    }

    const key = `chat:enemy:${theme}`;
    const calmW = theme === 'winter' ? WINTER_CALM_PAIRS : RAIN_CALM_PAIRS;
    const smokeW = theme === 'winter' ? WINTER_SMOKE_PAIRS : RAIN_SMOKE_PAIRS;
    const legacyEnemy = ENEMY_CHAT_PAIRS.filter((p) => isPairCompatibleWithTheme(p, theme));
    return this.drawFrom(key, [...calmW, ...smokeW, ...legacyEnemy]);
  }

  public drawMarchLine(theme: MapTheme): string {
    const key = `march:${theme}`;
    const weatherLines = theme === 'winter' ? WINTER_MARCH_LINES : RAIN_MARCH_LINES;
    const legacy = MARCH_ROAD_LYRICS.filter((l) => isLineCompatibleWithTheme(l, theme));
    return this.drawFrom(key, [...weatherLines, ...legacy]);
  }

  public drawCombatBark(theme: MapTheme, faction: Faction): string {
    const key = `bark:${theme}:${faction}`;
    const weatherLines = theme === 'winter' ? WINTER_COMBAT_BARKS : RAIN_COMBAT_BARKS;
    const legacyBase = faction === 'allies' ? COMBAT_BARKS_ALLIES : COMBAT_BARKS_ENEMIES;
    const legacy = legacyBase.filter((l) => isLineCompatibleWithTheme(l, theme));
    return this.drawFrom(key, [...weatherLines, ...legacy]);
  }

  public drawRadioBulletin(theme: MapTheme): string {
    const key = `radio:${theme}`;
    const weatherLines = theme === 'winter' ? WINTER_RADIO_BULLETINS : RAIN_RADIO_BULLETINS;
    const legacy = RADIO_BULLETINS.filter((l) => isLineCompatibleWithTheme(l, theme));
    return this.drawFrom(key, [...weatherLines, ...legacy]);
  }

  public drawDefenseWaveLine(): string {
    return this.drawFrom('defense:wave', DEFENSE_WAVE_LINES);
  }

  public drawLowAmmoLine(): string {
    return this.drawFrom('tactic:low_ammo', LOW_AMMO_LINES);
  }

  public drawTankSpottedLine(): string {
    return this.drawFrom('tactic:tank', TANK_SPOTTED_LINES);
  }

  public drawDroneSpottedLine(): string {
    return this.drawFrom('tactic:drone', DRONE_SPOTTED_LINES);
  }

  public drawMourningLine(theme: MapTheme): string {
    const key = `mourning:${theme}`;
    return this.drawFrom(
      key,
      MOURNING_LINES.filter((l) => isLineCompatibleWithTheme(l, theme))
    );
  }

  public drawVictoryCheer(theme: MapTheme): string {
    const key = `victory:${theme}`;
    return this.drawFrom(
      key,
      VICTORY_CHEER_LINES.filter((l) => isLineCompatibleWithTheme(l, theme))
    );
  }
}

export const sharedDialogueRouter = new DialogueRouter();
