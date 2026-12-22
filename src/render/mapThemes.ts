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

export const WINTER_THEME: MapThemeConfig = {
  id: 'winter',
  sky: {
    baseToVillage: { top: [78, 94, 110], mid: [142, 158, 172], bot: [204, 214, 222] },
    midCorridor: { top: [68, 84, 100], mid: [128, 146, 160], bot: [192, 204, 214] },
    frontlineToCitadel: { top: [54, 68, 84], mid: [106, 122, 136], bot: [168, 182, 194] },
    bottomHex: '#252a30',
    backlightStops: [
      [0, 'rgba(236, 246, 255, 0)'],
      [0.52, 'rgba(234, 244, 252, 0.32)'],
      [1, 'rgba(176, 196, 212, 0)'],
    ],
    horizonEmberRgb: [228, 136, 78],
    farRidgeColor: '#9fb0be',
    farRidgeAlpha: 0.42,
    midHillColor: '#6d7e8d',
    midHillAlpha: 0.62,
    valleyMistStops: [
      [0, 'rgba(218, 230, 240, 0)'],
      [0.44, 'rgba(222, 234, 242, 0.42)'],
      [0.78, 'rgba(164, 182, 196, 0.2)'],
      [1, 'rgba(54, 66, 76, 0)'],
    ],
    slopeBankColor: '#52606d',
    slopeBankAlpha: 0.5,
    silhouetteColor: '#3f4b56',
    silhouetteAlpha: 0.5,
    cloudBreakRgb: [244, 250, 255],
    mistVeilTopRgba: 'rgba(208, 222, 234, 0)',
    mistVeilBottomRgb: [196, 210, 222],
    mistVeilBottomScale: 0.22,
  },
  precipitation: {
    kind: 'snow',
    villageLeafColor: 'rgba(232, 240, 248, 0.62)',
    emberColor: 'rgba(240, 246, 252, 0.52)',
    streakRgb: [236, 244, 252],
    lightAlpha: 0.58,
    heavyAlpha: 0.78,
    lightCount: 52,
    heavyCount: 112,
    splashColor: 'rgba(226, 236, 246, 0.28)',
  },
  canal: {
    frozen: true,
    topColor: 'rgba(166, 194, 214, 0.94)',
    bottomColor: 'rgba(72, 98, 120, 0.98)',
    waveStroke: 'rgba(232, 244, 252, 0.42)',
    rippleRgb: [224, 238, 248],
  },
  terrain: {
    earthFallbackStops: [
      [0, '#44484d'],
      [0.24, '#292d32'],
      [1, '#14171b'],
    ],
    earthDepthStops: [
      [0, 'rgba(28, 36, 46, 0.34)'],
      [0.5, 'rgba(18, 22, 28, 0.64)'],
      [1, 'rgba(10, 12, 16, 0.92)'],
    ],
    scorchCrustColor: '#232020',
    baseGrassCrustColor: '#d9e3eb',
    mudCrustColor: '#c9d5df',
    rimSheenColor: 'rgba(244, 249, 254, 0.72)',
    grassBladeColor: '#8d9ca8',
    puddleFill: 'rgba(154, 184, 206, 0.62)',
    puddleHighlight: 'rgba(232, 244, 252, 0.56)',
    puddleRippleRgb: [232, 242, 250],
    bloodRgb: [132, 14, 22],
    footprintRgb: [72, 88, 104],
  },
  entities: {
    paleRimColor: 'rgba(218, 230, 240, 0.44)',
    alliesRimColor: 'rgba(232, 244, 236, 0.56)',
    enemiesRimColor: 'rgba(238, 198, 194, 0.5)',
    alliesHelmetGlint: 'rgba(238, 248, 244, 0.62)',
    enemiesHelmetGlint: 'rgba(242, 226, 228, 0.52)',
    breathMistEnabled: true,
    breathMistColor: 'rgba(234, 242, 250, 0.38)',
  },
  postFx: {
    vignetteRgb: [12, 20, 30],
    grainAlpha: 0.72,
    flashRgb: [255, 238, 208],
    foregroundShadeRgb: [14, 20, 28],
  },
};

const THEME_REGISTRY: Partial<Record<MapTheme, MapThemeConfig>> = {
  rain: RAIN_THEME,
  winter: WINTER_THEME,
};

/**
 * Resolves the active map theme config; falls back cleanly to RAIN_THEME until additional
 * themes (such as 'winter') are registered.
 */
export function getMapTheme(theme?: MapTheme): MapThemeConfig {
  return (theme && THEME_REGISTRY[theme]) || RAIN_THEME;
}
