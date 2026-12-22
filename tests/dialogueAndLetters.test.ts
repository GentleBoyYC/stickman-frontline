import { describe, expect, it } from 'vitest';
import { BattlefieldAudio } from '../src/audio/soundEngine';
import type { PlayerInputState } from '../src/core/types';
import { DialogueRouter } from '../src/simulation/dialogueRouter';
import { EXTENDED_LEAFLETS, LONG_LETTERS } from '../src/simulation/extendedDialogueBank';
import { WorldSimulation } from '../src/simulation/worldSim';

const RAIN_ONLY_RE = /下雨|冷雨|淋雨|雨水|雨幕|雨夜|冒雨|雨停|湿透|雨打|暴雨|雨雾|水坑|水沟|积水|雨声|泡雨水|淋着/;
const WINTER_ONLY_RE = /下雪|大雪|暴雪|雪原|雪地|积雪|鹅毛雪|落雪|冻僵|雪橇|雪光|冰面|冰裂|雪夜|白雪/;

function makeInput(x: number, y: number, over: Partial<PlayerInputState> = {}): PlayerInputState {
  return {
    left: false, right: false, up: false, down: false, sprint: false,
    jumpPressed: false, crouchToggle: false, proneToggle: false,
    fireHeld: false, firePressed: false, altFireHeld: false,
    reloadPressed: false, interactPressed: false, bandagePressed: false,
    fragPressed: false, smokePressed: false, fragCharging: false, smokeCharging: false,
    grenadeChargePower: 0, fragReleasePower: null, smokeReleasePower: null,
    meleePressed: false, callHelpPressed: false, slotPressed: null,
    plantMinePressed: false,
    mouseScreenX: 640, mouseScreenY: 360,
    mouseWorldX: x + 120, mouseWorldY: y - 24,
    ...over,
  };
}

describe('Extended dialogue bank, anti-repeat decks & weather gating', () => {
  it('provides 38+ long multi-paragraph letters and 16+ leaflets without duplicates before exhaustion', () => {
    expect(LONG_LETTERS.length).toBeGreaterThanOrEqual(38);
    expect(EXTENDED_LEAFLETS.length).toBeGreaterThanOrEqual(16);

    const router = new DialogueRouter();
    const seenLetters = new Set<string>();
    for (let i = 0; i < LONG_LETTERS.length; i++) {
      const l = router.drawLetter(i % 2 === 0 ? 'allies' : 'enemies');
      expect(l.body.length).toBeGreaterThanOrEqual(2);
      expect(l.summary.length).toBeGreaterThan(8);
      expect(seenLetters.has(l.id)).toBe(false);
      seenLetters.add(l.id);
    }
    expect(seenLetters.size).toBe(LONG_LETTERS.length);

    const seenLeaflets = new Set<string>();
    for (let i = 0; i < EXTENDED_LEAFLETS.length; i++) {
      const lf = router.drawLeaflet(i % 2 === 0 ? 'allies' : 'enemies');
      expect(lf.body.length).toBeGreaterThanOrEqual(2);
      expect(seenLeaflets.has(lf.id)).toBe(false);
      seenLeaflets.add(lf.id);
    }
    expect(seenLeaflets.size).toBe(EXTENDED_LEAFLETS.length);
  });

  it('strictly prevents rain-only lines in winter and snow-only lines in rain', () => {
    const router = new DialogueRouter();
    for (let i = 0; i < 200; i++) {
      const pair = router.drawChatPair({
        theme: 'winter',
        inVehicle: i % 11 === 0,
        faction: i % 2 === 0 ? 'allies' : 'enemies',
        x: i % 5 === 0 ? 1500 : i % 5 === 1 ? 6500 : i % 5 === 2 ? 18000 : 29500,
        isDefense: i % 7 === 0,
      });
      expect(RAIN_ONLY_RE.test(pair[0]), `winter leak: ${pair[0]}`).toBe(false);
      expect(RAIN_ONLY_RE.test(pair[1]), `winter leak: ${pair[1]}`).toBe(false);
    }
    for (let i = 0; i < 80; i++) {
      expect(RAIN_ONLY_RE.test(router.drawMarchLine('winter'))).toBe(false);
      expect(RAIN_ONLY_RE.test(router.drawCombatBark('winter', i % 2 === 0 ? 'allies' : 'enemies'))).toBe(false);
      expect(RAIN_ONLY_RE.test(router.drawRadioBulletin('winter'))).toBe(false);
      expect(RAIN_ONLY_RE.test(router.drawMourningLine('winter'))).toBe(false);
      expect(RAIN_ONLY_RE.test(router.drawVictoryCheer('winter'))).toBe(false);
    }

    for (let i = 0; i < 200; i++) {
      const pair = router.drawChatPair({
        theme: 'rain',
        inVehicle: i % 11 === 0,
        faction: i % 2 === 0 ? 'allies' : 'enemies',
        x: i % 5 === 0 ? 1500 : i % 5 === 1 ? 6500 : i % 5 === 2 ? 18000 : 29500,
        isDefense: i % 7 === 0,
      });
      expect(WINTER_ONLY_RE.test(pair[0]), `rain leak: ${pair[0]}`).toBe(false);
      expect(WINTER_ONLY_RE.test(pair[1]), `rain leak: ${pair[1]}`).toBe(false);
    }
    for (let i = 0; i < 80; i++) {
      expect(WINTER_ONLY_RE.test(router.drawMarchLine('rain'))).toBe(false);
      expect(WINTER_ONLY_RE.test(router.drawCombatBark('rain', i % 2 === 0 ? 'allies' : 'enemies'))).toBe(false);
      expect(WINTER_ONLY_RE.test(router.drawRadioBulletin('rain'))).toBe(false);
      expect(WINTER_ONLY_RE.test(router.drawMourningLine('rain'))).toBe(false);
      expect(WINTER_ONLY_RE.test(router.drawVictoryCheer('rain'))).toBe(false);
    }
  });

  it('populates full expandable letter metadata on pickup with [E]', () => {
    const sim = new WorldSimulation(new BattlefieldAudio(), 1944);
    sim.startMode('campaign', 'qingyuan', 'offense', 'winter');
    const player = sim.getPlayer()!;
    player.alive = true;
    player.x = 25000;
    player.y = sim.terrain.getTerrainY(player.x);
    sim.vehicles = [];
    sim.mines = [];
    sim.pickups = [];

    const letter = LONG_LETTERS[0];
    sim.spawnSpecialPickup('letter', player.x + 6, letter.faction, letter.title, letter.body.join('\n\n'), letter.sender, {
      entryId: letter.id,
      summary: letter.summary,
      body: letter.body,
      recipient: letter.recipient,
      dateLabel: letter.dateLabel,
    });
    sim.step(makeInput(player.x, player.y, { interactPressed: true }), 1 / 60, 1280, 720);

    expect(sim.lettersCollected).toBe(1);
    expect(sim.activeNote?.title).toBe(letter.title);
    expect(sim.activeNote?.summary).toBe(letter.summary);
    expect(sim.activeNote?.body?.length).toBe(letter.body.length);
    expect(sim.activeNote?.recipient).toBe(letter.recipient);
    expect(sim.activeNote?.dateLabel).toBe(letter.dateLabel);
  });
});
