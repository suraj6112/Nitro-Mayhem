import {
  BOT_DIFFICULTY_IDS, DEFAULT_ARENA_ID, DEFAULT_BOT_DIFFICULTY, isGuestName, randomGuestName, sanitizeArenaId,
} from '@nitro/shared';
import { GRAPHICS_PRESETS, detectDefaultPreset } from '../config/graphics.js';

const STORAGE_KEY = 'nitro-mayhem:settings:v1';

export function defaultSettings() {
  return {
    graphics: detectDefaultPreset(),
    cameraShake: true,
    showFps: false,
    botDifficulty: DEFAULT_BOT_DIFFICULTY,
    // The arena for Bot Battle and Free Drive.
    arena: DEFAULT_ARENA_ID,
    musicVolume: 0.6,
    sfxVolume: 0.8,
    muted: false,
    // The name other players see online: generated, never typed (see names.js).
    playerName: randomGuestName(),
  };
}

const volume = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback);

/** Reads settings from LocalStorage, dropping anything unknown or invalid. */
export function loadSettings() {
  const defaults = defaultSettings();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    const settings = {
      graphics: GRAPHICS_PRESETS[raw.graphics] ? raw.graphics : defaults.graphics,
      cameraShake: typeof raw.cameraShake === 'boolean' ? raw.cameraShake : defaults.cameraShake,
      showFps: typeof raw.showFps === 'boolean' ? raw.showFps : defaults.showFps,
      botDifficulty: BOT_DIFFICULTY_IDS.includes(raw.botDifficulty) ? raw.botDifficulty : defaults.botDifficulty,
      arena: sanitizeArenaId(raw.arena),
      musicVolume: volume(raw.musicVolume, defaults.musicVolume),
      sfxVolume: volume(raw.sfxVolume, defaults.sfxVolume),
      muted: typeof raw.muted === 'boolean' ? raw.muted : defaults.muted,
      playerName: isGuestName(raw.playerName) ? raw.playerName : defaults.playerName,
    };
    // A new player keeps the name they were given.
    if (settings.playerName !== raw.playerName) saveSettings(settings);
    return settings;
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
