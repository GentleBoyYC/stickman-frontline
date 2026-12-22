import { describe, expect, it } from 'vitest';
import { formatPromptHtml, mapPromptKeyToIcons } from '../src/input/touchGlyphs';

describe('touchGlyphs console-style prompt mapping', () => {
  it('leaves desktop prompt text unchanged when forceTouch is false', () => {
    const raw = '军械棚 [E] 领取装备 · [F / E] 包扎 · 按 A/D 移动';
    expect(formatPromptHtml(raw, false)).toBe(raw);
  });

  it('maps keyboard hints into matching console-style icon badges on touch', () => {
    const prep = formatPromptHtml('战前整备：军械棚 [E] 领取装备 · 未领取装备 · 前往军械棚按 [E]', true);
    expect(prep).not.toContain('[E]');
    expect(prep).toContain('./icons/interact.png');
    expect(prep).toContain('vkey-interact');

    const med = formatPromptHtml('流血 [F包扎] · [F / E] 包扎伤员', true);
    expect(med).not.toContain('[F');
    expect(med).not.toContain('[E]');
    expect(med).toContain('./icons/bandage.png');
    expect(med).toContain('./icons/interact.png');

    const tut = formatPromptHtml('按 A/D 左右移动，按 C 蹲伏，按 Z 匍匐，用 W/Space 翻越，按住左键挖土，再按 R 换弹', true);
    expect(tut).not.toMatch(/A\/D|W\/Space|左键|按\s*[CZR]/);
    expect(tut).toContain('./icons/move.png');
    expect(tut).toContain('./icons/crouch.png');
    expect(tut).toContain('./icons/prone.png');
    expect(tut).toContain('./icons/jump.png');
    expect(tut).toContain('./icons/fire.png');
    expect(tut).toContain('./icons/reload.png');

    const mine = formatPromptHtml('余雷4 [B]', true);
    expect(mine).not.toContain('[B]');
    expect(mine).toContain('./icons/mine.png');

    expect(formatPromptHtml('按 [空格] 或点击继续', true)).toBe('轻触屏幕继续');
    expect(formatPromptHtml('[L] 展开阅读', true)).toBe('点按展开阅读');
    expect(formatPromptHtml('收起信纸 [L / Esc]', true)).toBe('收起信纸 ');
  });

  it('maps canvas world prompt keys cleanly to icon badge metadata', () => {
    expect(mapPromptKeyToIcons('E').map((b) => b.icon)).toEqual(['interact']);
    expect(mapPromptKeyToIcons('F / E').map((b) => b.icon)).toEqual(['bandage', 'interact']);
    expect(mapPromptKeyToIcons('B').map((b) => b.icon)).toEqual(['mine']);
  });
});
