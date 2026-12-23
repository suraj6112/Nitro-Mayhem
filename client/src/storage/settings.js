import { BOT_DIFFICULTY_IDS, DEFAULT_BOT_DIFFICULTY } from '@nitro/shared';
import { GRAPHICS_PRESETS, detectDefaultPreset } from '../config/graphics.js';

const STORAGE_KEY = 'nitro-mayhem:settings:v1';

export function defaultSettings() {
  return {
    graphics: detectDefaultPreset(),
    cameraShake: true,
    showFps: false,
    botDifficulty: DEFAULT_BOT_DIFFICULTY,
    musicVolume: 0.6,
    sfxVolume: 0.8,
    muted: false,
  };
}

const volume = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/** Reads settings from LocalStorage, dropping anything unknown or invalid. */
export function loadSettings() {
  const defaults = defaultSettings();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      graphics: GRAPHICS_PRESETS[raw.graphics] ? raw.graphics : defaults.graphics,
      cameraShake: typeof raw.cameraShake === 'boolean' ? raw.cameraShake : defaults.cameraShake,
      showFps: typeof raw.showFps === 'boolean' ? raw.showFps : defaults.showFps,
      botDifficulty: BOT_DIFFICULTY_IDS.includes(raw.botDifficulty) ? raw.botDifficulty : defaults.botDifficulty,
      musicVolume: volume(raw.musicVolume, defaults.musicVolume),
      sfxVolume: volume(raw.sfxVolume, defaults.sfxVolume),
      muted: typeof raw.muted === 'boolean' ? raw.muted : defaults.muted,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be unavailable (private mode, blocked iframe storage). Settings still apply this session.
  }
}
