import { createProfile, refreshMissions, sanitizeProfile } from '@nitro/shared';

// The player's progression (XP, coins, cosmetics, missions, stats) lives in LocalStorage
// on this device. Everything read back goes through sanitizeProfile, so a damaged or
// hand-edited save can never unlock what was not earned.

export const PROFILE_KEY = 'nitro-mayhem:profile:v1';

export function loadProfile(now = new Date()) {
  let profile;
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    profile = raw ? sanitizeProfile(JSON.parse(raw)) : createProfile();
  } catch {
    profile = createProfile();
  }
  return refreshMissions(profile, now);
}

export function saveProfile(profile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    // Storage can be unavailable (private mode, blocked iframe storage): progress still counts this session.
    return false;
  }
}
