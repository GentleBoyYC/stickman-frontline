export type GameMode = 'campaign' | 'training_range' | 'tutorial';

export type RenderScalePreset = 'native' | 'balanced' | 'performance';

export type RendererBackend = 'auto' | 'webgl2' | 'canvas2d';

export interface GameSettings {
  volume: number; // 0..1
  muted: boolean;
  marchingMusic: boolean;
  shakeScale: number; // 0..1.5
  showKeyHints: boolean;
  goreEnabled: boolean;
  quality: 'high' | 'smooth';
  renderScale: RenderScalePreset;
  renderer: RendererBackend;
}

export const DEFAULT_SETTINGS: GameSettings = {
  volume: 0.65,
  muted: false,
  marchingMusic: true,
  shakeScale: 1.0,
  showKeyHints: true,
  goreEnabled: true,
  quality: 'high',
  renderScale: 'native',
  renderer: 'auto',
};

const STORAGE_KEY = 'stickman_frontline_settings_v1';

export function loadSettings(): GameSettings {
  const isTouchDevice =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;
  const fallbackScale: RenderScalePreset = isTouchDevice ? 'balanced' : 'native';
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_SETTINGS, renderScale: fallbackScale };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS, renderScale: fallbackScale };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      volume: typeof parsed.volume === 'number' && Number.isFinite(parsed.volume) ? Math.min(1, Math.max(0, parsed.volume)) : DEFAULT_SETTINGS.volume,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      marchingMusic: typeof parsed.marchingMusic === 'boolean' ? parsed.marchingMusic : DEFAULT_SETTINGS.marchingMusic,
      shakeScale: typeof parsed.shakeScale === 'number' && Number.isFinite(parsed.shakeScale) ? Math.min(1.5, Math.max(0, parsed.shakeScale)) : DEFAULT_SETTINGS.shakeScale,
      showKeyHints: typeof parsed.showKeyHints === 'boolean' ? parsed.showKeyHints : !isTouchDevice,
      goreEnabled: typeof parsed.goreEnabled === 'boolean' ? parsed.goreEnabled : DEFAULT_SETTINGS.goreEnabled,
      quality: parsed.quality === 'smooth' ? 'smooth' : 'high',
      renderScale:
        parsed.renderScale === 'balanced' || parsed.renderScale === 'performance' || parsed.renderScale === 'native'
          ? parsed.renderScale
          : fallbackScale,
      renderer:
        parsed.renderer === 'webgl2' || parsed.renderer === 'canvas2d' || parsed.renderer === 'auto'
          ? parsed.renderer
          : DEFAULT_SETTINGS.renderer,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, renderScale: fallbackScale };
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    }
  } catch {
    // ignore storage errors in restricted contexts
  }
}
