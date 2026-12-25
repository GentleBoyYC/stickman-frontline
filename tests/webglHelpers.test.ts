import { describe, expect, it } from 'vitest';
import { parseColor } from '../src/render/gl/colorUtil';
import { DynamicResolutionController } from '../src/render/gl/drs';
import { DEFAULT_SETTINGS, loadSettings } from '../src/core/settings';

describe('WebGL2 helpers: colorUtil, DRS, and renderer backend setting', () => {
  it('parses hex, rgb, and rgba colors accurately with caching', () => {
    const hex = parseColor('#ff8000');
    expect(hex[0]).toBeCloseTo(1, 3);
    expect(hex[1]).toBeCloseTo(128 / 255, 3);
    expect(hex[2]).toBeCloseTo(0, 3);
    expect(hex[3]).toBeCloseTo(1, 3);

    const shortHex = parseColor('#0f0');
    expect(shortHex).toEqual([0, 1, 0, 1]);

    const rgba = parseColor('rgba(50, 100, 200, 0.5)');
    expect(rgba[0]).toBeCloseTo(50 / 255, 3);
    expect(rgba[1]).toBeCloseTo(100 / 255, 3);
    expect(rgba[2]).toBeCloseTo(200 / 255, 3);
    expect(rgba[3]).toBeCloseTo(0.5, 3);

    // Same reference returned from cache when alphaMul = 1
    expect(parseColor('#ff8000')).toBe(hex);
  });

  it('drops resolution smoothly under sustained slow frames and recovers when fast', () => {
    const drs = new DynamicResolutionController();
    expect(drs.getScale()).toBe(1.0);

    let changedDown = false;
    for (let i = 0; i < 80; i++) {
      if (drs.sample(32, 1.0, 0.72)) changedDown = true;
    }
    expect(changedDown).toBe(true);
    expect(drs.getScale()).toBeLessThan(1.0);

    let changedUp = false;
    for (let i = 0; i < 500; i++) {
      if (drs.sample(12, 1.0, 0.72)) changedUp = true;
    }
    expect(changedUp).toBe(true);
    expect(drs.getScale()).toBeCloseTo(1.0, 1);
  });

  it('defaults renderer backend setting to auto', () => {
    expect(DEFAULT_SETTINGS.renderer).toBe('auto');
    expect(loadSettings().renderer).toBe('auto');
  });
});
