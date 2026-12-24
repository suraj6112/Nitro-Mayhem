import { create } from 'zustand';
import { applyMatch, equip, purchase, refreshMissions, selectVehicle } from '@nitro/shared';
import { loadProfile, saveProfile } from '../storage/profile.js';
import { loadSettings, saveSettings } from '../storage/settings.js';
import { isTouchDevice } from '../config/graphics.js';

let toastId = 0;
let feedId = 0;
let flashId = 0;
const FEED_SIZE = 5;
const FEED_LIFE = 6000;

export const EMPTY_HUD = Object.freeze({
  speed: 0,
  nitro: 0,
  nitroActive: false,
  boosting: false,
  drifting: false,
  driftDir: 0,
  driftCharge: 0,
  driftTier: 0,
  comboCount: 0,
  comboPoints: 0,
  comboTimer: 0,
  flipped: false,
  airborne: false,
  combat: false,
  alive: true,
  health: 100,
  maxHealth: 100,
  energy: 0,
  maxEnergy: 100,
  respawnIn: 0,
  slots: [],
  status: { shield: 0, shieldHp: 0, protect: 0, phase: 0, ram: 0, trail: 0, slow: 0, scramble: 0 },
  matchState: 'playing',
  timed: false,
  timeLeft: 0,
  countdown: 0,
  standings: [],
  rank: 0,
  score: 0,
  eliminations: 0,
  players: 0,
});

/** Online room as the UI sees it (null when not in a room). */
export const NO_ONLINE = null;

const FRESH_MATCH = {
  feed: [],
  results: null,
  banner: null,
  hitMarker: null,
  damageFlash: null,
  abilityDenied: 0,
  death: null,
};

/** UI state. The game pushes HUD values here a few times a second. */
export const useGameStore = create((set, get) => ({
  screen: 'loading', // loading | title | garage | challenges | playing | paused | results | error
  loadingProgress: 0,
  loadError: null,
  errorKind: 'startup', // startup | webgl | gpu-lost
  graphicsLost: false,
  busy: false,
  settings: loadSettings(),
  // Progression saved on this device: XP, coins, cosmetics, missions, stats.
  profile: loadProfile(),
  hud: EMPTY_HUD,
  matchInfo: { mode: 'freeDrive', name: 'Free Drive', difficulty: 'normal', combat: false },
  toasts: [],
  fps: 0,
  touchMode: isTouchDevice(),
  showHelp: true,
  // The online room: status, code, seats, phase and timer, ping. Null offline.
  online: NO_ONLINE,
  // Why the last attempt to join or create a room failed (shown on the title screen).
  onlineError: null,
  // A room code from a shared link (?room=CODE), waiting for the player to join.
  inviteCode: null,
  ...FRESH_MATCH,

  setScreen: (screen) => set({ screen }),
  setLoading: (loadingProgress) => set({ loadingProgress }),
  setError: (loadError, errorKind = 'startup') => set({ loadError, errorKind, screen: 'error', graphicsLost: false }),
  setGraphicsLost: (graphicsLost) => set({ graphicsLost }),
  setBusy: (busy) => set({ busy }),
  setHud: (hud) => set({ hud }),
  setFps: (fps) => set({ fps }),
  setTouchMode: (touchMode) => set({ touchMode }),
  setShowHelp: (showHelp) => set({ showHelp }),
  setOnline: (online) => set({ online }),
  setOnlineError: (onlineError) => set({ onlineError }),
  setInviteCode: (inviteCode) => set({ inviteCode }),

  /** A new session started: forget everything about the last match. */
  setMatchInfo: (matchInfo) => set({ matchInfo, toasts: [], ...FRESH_MATCH }),
  setResults: (results) => set({ results }),
  setDeath: (death) => set({ death }),

  /** Replaces the profile and saves it (no-op when unchanged). */
  setProfile: (profile) => {
    if (profile === get().profile) return;
    saveProfile(profile);
    set({ profile });
  },

  /** Starts new daily or weekly missions when a period has rolled over. */
  refreshProfile: (now = new Date()) => get().setProfile(refreshMissions(get().profile, now)),

  /** Buys a cosmetic with coins. Returns { ok, reason }. */
  buyItem: (id) => {
    const result = purchase(get().profile, id);
    if (result.ok) get().setProfile(result.profile);
    return result;
  },

  /** Equips an owned cosmetic. Returns { ok, reason }. */
  equipItem: (id) => {
    const result = equip(get().profile, id);
    if (result.ok) get().setProfile(result.profile);
    return result;
  },

  /** Picks the vehicle class the player drives. Returns { ok, reason }. */
  chooseVehicle: (id) => {
    const result = selectVehicle(get().profile, id);
    if (result.ok) get().setProfile(result.profile);
    return result;
  },

  /** Adds a finished match to the profile; returns the reward summary for the results screen. */
  recordMatch: (report, now = new Date()) => {
    const { profile, summary } = applyMatch(get().profile, report, now);
    get().setProfile(profile);
    return summary;
  },

  updateSettings: (patch) => {
    const settings = { ...get().settings, ...patch };
    saveSettings(settings);
    set({ settings });
  },

  pushToast: (toast) => {
    const id = ++toastId;
    const entry = { id, tone: 'cyan', size: 'md', duration: 1400, ...toast };
    set((s) => ({ toasts: [...s.toasts.slice(-3), entry] }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), entry.duration);
  },

  /** Kill feed line: { killer, victim, cause }; killer is null for self-inflicted or hazard wrecks. */
  pushFeed: (line) => {
    const id = ++feedId;
    set((s) => ({ feed: [...s.feed.slice(-(FEED_SIZE - 1)), { id, ...line }] }));
    setTimeout(() => set((s) => ({ feed: s.feed.filter((f) => f.id !== id) })), FEED_LIFE);
  },

  /** Big centre text (GO!, FINISH, final seconds). */
  showBanner: ({ duration = 1000, ...banner }) => {
    const id = ++flashId;
    set({ banner: { id, tone: 'cyan', size: 'lg', duration, ...banner } });
    setTimeout(() => set((s) => (s.banner?.id === id ? { banner: null } : {})), duration);
  },

  /** Hit confirmation for the player's own hits; kill marks a takedown. */
  markHit: (kill) => set({ hitMarker: { id: ++flashId, kill } }),

  /** The player took damage; angle points at the attacker on screen (null when unknown). */
  flashDamage: (angle, shielded = false) => set({ damageFlash: { id: ++flashId, angle, shielded } }),

  denyAbility: () => set({ abilityDenied: ++flashId }),
}));
