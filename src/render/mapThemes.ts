import type { MapTheme } from '../core/types';

export type RgbTuple = [number, number, number];

export interface SkyBandStops {
  top: RgbTuple;
  mid: RgbTuple;
  bot: RgbTuple;
}

/**
 * Centralized visual theme parameters for map biomes (sky, haze, precipitation,
 * ground crust, water surface, soldier rim highlights, and post-FX tint).
 * Extracting this config keeps existing 'rain' visuals 100% identical while allowing
 * future maps (e.g. 'winter') to plug in cleanly without scattering biome ifs.
 */
export interface MapThemeConfig {
  id: MapTheme;
  sky: {
    baseToVillage: SkyBandStops;
    midCorridor: SkyBandStops;
    frontlineToCitadel: SkyBandStops;
    bottomHex: string;
    backlightStops: Array<[number, string]>;
    horizonEmberRgb: RgbTuple;
    farRidgeColor: string;
    farRidgeAlpha: number;
    midHillColor: string;
    midHillAlpha: number;
    valleyMistStops: Array<[number, string]>;
    slopeBankColor: string;
    slopeBankAlpha: number;
    silhouetteColor: string;
    silhouetteAlpha: number;
    cloudBreakRgb: RgbTuple;
    mistVeilTopRgba: string;
    mistVeilBottomRgb: RgbTuple;
    mistVeilBottomScale: number;
  };
  precipitation: {
    kind: 'rain' | 'snow';
    villageLeafColor: string;
    emberColor: string;
    streakRgb: RgbTuple;
    lightAlpha: number;
    heavyAlpha: number;
    lightCount: number;
    heavyCount: number;
    splashColor: string;
  };
  canal: {
    frozen: boolean;
    topColor: string;
    bottomColor: string;
    waveStroke: string;
    rippleRgb: RgbTuple;
  };
  terrain: {
    earthFallbackStops: Array<[number, string]>;
    earthDepthStops: Array<[number, string]>;
    scorchCrustColor: string;
    baseGrassCrustColor: string;
    mudCrustColor: string;
    rimSheenColor: string;
    grassBladeColor: string;
    puddleFill: string;
    puddleHighlight: string;
    puddleRippleRgb: RgbTuple;
    bloodRgb: RgbTuple;
    footprintRgb: RgbTuple;
  };
  entities: {
    paleRimColor: string;
    alliesRimColor: string;
    enemiesRimColor: string;
    alliesHelmetGlint: string;
    enemiesHelmetGlint: string;
    breathMistEnabled: boolean;
    breathMistColor: string;
  };
  postFx: {
    vignetteRgb: RgbTuple;
    grainAlpha: number;
    flashRgb: RgbTuple;
    foregroundShadeRgb: RgbTuple;
  };
}

export const RAIN_THEME: MapThemeConfig = {
  id: 'rain',
  sky: {
    baseToVillage: { top: [26, 37, 45], mid: [64, 79, 88], bot: [118, 126, 124] },
    midCorridor: { top: [24, 34, 44], mid: [58, 74, 84], bot: [108, 122, 128] },
    frontlineToCitadel: { top: [22, 30, 38], mid: [52, 66, 74], bot: [98, 112, 118] },
    bottomHex: '#292724',
    backlightStops: [
      [0, 'rgba(210, 228, 236, 0)'],
      [0.52, 'rgba(202, 222, 232, 0.22)'],
      [1, 'rgba(130, 152, 162, 0)'],
    ],
    horizonEmberRgb: [220, 115, 55],
    farRidgeColor: '#4c5660',
    farRidgeAlpha: 0.28,
    midHillColor: '#333b44',
    midHillAlpha: 0.56,
    valleyMistStops: [
      [0, 'rgba(156, 178, 190, 0)'],
      [0.46, 'rgba(154, 176, 188, 0.26)'],
      [0.78, 'rgba(104, 122, 132, 0.14)'],
      [1, 'rgba(34, 38, 40, 0)'],
    ],
    slopeBankColor: '#2a3037',
    slopeBankAlpha: 0.42,
    silhouetteColor: '#293038',
    silhouetteAlpha: 0.44,
    cloudBreakRgb: [242, 228, 198],
    mistVeilTopRgba: 'rgba(130, 140, 148, 0)',
    mistVeilBottomRgb: [116, 122, 126],
    mistVeilBottomScale: 0.16,
  },
  precipitation: {
    kind: 'rain',
    villageLeafColor: 'rgba(186, 134, 68, 0.58)',
    emberColor: 'rgba(255, 178, 105, 0.42)',
    streakRgb: [185, 198, 210],
    lightAlpha: 0.08,
    heavyAlpha: 0.14,
    lightCount: 26,
    heavyCount: 56,
    splashColor: 'rgba(195, 212, 224, 0.34)',
  },
  canal: {
    frozen: false,
    topColor: 'rgba(34, 48, 52, 0.85)',
    bottomColor: 'rgba(14, 20, 22, 0.96)',
    waveStroke: 'rgba(165, 185, 180, 0.18)',
    rippleRgb: [185, 208, 208],
  },
  terrain: {
    earthFallbackStops: [
      [0, '#3e3328'],
      [0.28, '#282019'],
      [1, '#14100d'],
    ],
    earthDepthStops: [
      [0, 'rgba(18, 14, 10, 0.24)'],
      [0.5, 'rgba(12, 9, 7, 0.56)'],
      [1, 'rgba(8, 6, 5, 0.9)'],
    ],
    scorchCrustColor: '#1e1b19',
    baseGrassCrustColor: '#57643d',
    mudCrustColor: '#574837',
    rimSheenColor: 'rgba(198, 220, 232, 0.22)',
    grassBladeColor: '#536239',
    puddleFill: 'rgba(34, 44, 52, 0.52)',
    puddleHighlight: 'rgba(165, 184, 196, 0.2)',
    puddleRippleRgb: [182, 200, 212],
    bloodRgb: [76, 12, 16],
    footprintRgb: [18, 13, 10],
  },
  entities: {
    paleRimColor: 'rgba(166, 178, 192, 0.34)',
    alliesRimColor: 'rgba(198, 222, 206, 0.5)',
    enemiesRimColor: 'rgba(222, 174, 168, 0.46)',
    alliesHelmetGlint: 'rgba(205, 224, 212, 0.42)',
    enemiesHelmetGlint: 'rgba(218, 198, 202, 0.36)',
    breathMistEnabled: false,
    breathMistColor: 'rgba(220, 232, 242, 0.28)',
  },
  postFx: {
    vignetteRgb: [6, 10, 14],
    grainAlpha: 0.85,
    flashRgb: [255, 225, 170],
    foregroundShadeRgb: [8, 8, 10],
  },
};

const THEME_REGISTRY: Partial<Record<MapTheme, MapThemeConfig>> = {
  rain: RAIN_THEME,
};

/**
 * Resolves the active map theme config; falls back cleanly to RAIN_THEME until additional
 * themes (such as 'winter') are registered.
 */
export function getMapTheme(theme?: MapTheme): MapThemeConfig {
  return (theme && THEME_REGISTRY[theme]) || RAIN_THEME;
}
