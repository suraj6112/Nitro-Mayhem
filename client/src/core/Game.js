import * as THREE from 'three';
import {
  ABILITIES, COMBAT, DEFAULT_BOT_DIFFICULTY, LOCAL_FORWARD, MS_TO_KMH, MSG, MatchSession, NEON_CIRCUIT, PLAYER_ID, SIM_DT,
  TRACKING, checkAchievements, createInput, createProfile, getArena, getCosmetic, getVehicleConfig, isRoomCode, levelInfo, loadRapier,
  math, normalizeRoomCode, readSnapshot, sanitizeProfile,
} from '@nitro/shared';
import { createArenaView } from '../arenas/index.js';
import { GameAudio } from '../audio/GameAudio.js';
import { ChaseCamera } from '../camera/ChaseCamera.js';
import { DEFAULT_KEY_BINDINGS } from '../config/controls.js';
import { GRAPHICS_PRESETS } from '../config/graphics.js';
import { InputManager } from '../controls/InputManager.js';
import { CombatView } from '../effects/CombatView.js';
import { Confetti } from '../effects/Confetti.js';
import { Effects } from '../effects/Effects.js';
import { SpeedLines } from '../effects/SpeedLines.js';
import { GameRenderer } from '../rendering/GameRenderer.js';
import { GarageView } from '../garage/GarageView.js';
import { Minimap } from '../ui/Minimap.js';
import { WorldLabels } from '../ui/WorldLabels.js';
import { useGameStore } from '../ui/store.js';
import { KartView } from '../vehicles/KartView.js';
import { NetClient, describeNetError } from '../networking/NetClient.js';
import { NetSession } from '../networking/NetSession.js';
import { FixedLoop } from './FixedLoop.js';
import { enterPlayMode } from './screenMode.js';

const HUD_INTERVAL = 1 / 20;
const ONLINE_INTERVAL = 1 / 5;
const FIRST_SNAPSHOT_TIMEOUT = 8000;
const CLOSE_REASON = {
  4001: 'The server removed this connection: it sent too many or broken messages.',
};
const MINIMAP_INTERVAL = 1 / 12;
// Seconds the FINISH banner shows before the results screen.
const RESULTS_DELAY = 2.6;
const TIER_TONES = ['cyan', 'cyan', 'orange', 'magenta'];
const SPEED_LINE_COLORS = { speed: '#d8f6ff', nitro: '#7cf3ff', ram: '#ffb070' };
const STREAK_TEXT = { 2: 'DOUBLE TAKEDOWN', 3: 'TRIPLE TAKEDOWN', 4: 'UNSTOPPABLE', 5: 'MAYHEM MACHINE' };
const DENIED_TEXT = {
  energy: 'NOT ENOUGH ENERGY',
  cooldown: 'RECHARGING',
  phased: 'PHASED: NO ATTACKS',
  locked: null,
  unavailable: null,
};
const STATUS_TOAST = {
  scramble: { text: 'STEERING SCRAMBLED', tone: 'magenta' },
  slow: { text: 'SLOWED', tone: 'lime' },
  launched: { text: 'LAUNCHED!', tone: 'violet' },
};

const randomSeed = () => (Math.floor(Math.random() * 0x7ffffffe) + 1) >>> 0;

/**
 * Wires the match session (simulation, rules, bots), rendering, input, camera,
 * effects and UI together. The title screen runs a Free Drive session in the
 * background; Bot Battle and Free Drive each get a fresh session when they start.
 */
export class Game {
  constructor(container) {
    this.container = container;
    this.store = useGameStore;
    this.input = new InputManager(DEFAULT_KEY_BINDINGS);
    this.driverInput = createInput();
    this.idleInput = createInput();
    this.session = null;
    this.views = new Map(); // id → { vehicle, view, slot, participant }
    this.kartList = [];
    this.pending = null;
    this.hudTimer = 0;
    this.minimapTimer = 0;
    this.fpsFrames = 0;
    this.fpsTime = 0;
    this.helpTimer = 0;
    this.restoreTimer = 0;
    this.resultsTimer = 0;
    this.resultsDue = false;
    this.deniedTimer = 0;
    this.lavaToastTimer = 0;
    this.camDir = new THREE.Vector3();
    this.paintOf = (id) => this.views.get(id)?.participant.paint ?? '#ffffff';
    this.wreckOf = (id) => this.views.get(id)?.view.wreckStyle ?? 'blast';
    this.audio = new GameAudio();
    // How long to wait for the browser to restore a lost WebGL context before giving up.
    this.restoreTimeoutMs = 10_000;
    // Online: the room connection, a snapshot of the next round, and its early events.
    this.net = null;
    this.nextRound = null;
    this.nextEvents = [];
    this.onlineTimer = 0;
    const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    // ?lag=ms adds a simulated round trip to the connection (for testing).
    this.netLag = Math.min(1000, Math.max(0, Number(params.get('lag')) || 0));
    const invite = normalizeRoomCode(params.get('room'));
    this.inviteCode = isRoomCode(invite) ? invite : null;
  }

  /** True while in an online room. */
  get online() {
    return !!this.session?.online;
  }

  get sim() {
    return this.session?.sim ?? null;
  }

  get player() {
    return this.session?.player ?? null;
  }

  get match() {
    return this.session?.match ?? null;
  }

  get kartView() {
    return this.views.get(PLAYER_ID)?.view ?? null;
  }

  async init() {
    const store = this.store.getState();
    store.setLoading(0.1);
    this.renderer = new GameRenderer(this.container, store.settings.graphics);
    this.renderer.onContextLost = () => this.onGraphicsLost();
    this.renderer.onContextRestored = () => this.onGraphicsRestored();
    store.setLoading(0.25);
    await nextFrame();
    this.setArena(getArena(store.settings.arena));
    store.setLoading(0.5);
    await nextFrame();
    this.effects = new Effects(this.renderer.scene, this.renderer.preset);
    this.combatView = new CombatView(this.renderer.scene, this.effects);
    this.speedLines = new SpeedLines(this.renderer.scene);
    this.confetti = new Confetti(this.renderer.scene);
    this.labels = new WorldLabels(this.container);
    this.camera = new ChaseCamera(this.renderer.camera, null);
    this.camera.shakeEnabled = store.settings.cameraShake;
    this.garage = new GarageView(this.renderer);
    this.garage.onSound = (name) => this.audio.engine.running && this.audio.engine.play(name, { volume: 0.55 });
    await this.loadSession('freeDrive');
    store.setLoading(0.85);
    this.camera.setMode('orbit');

    this.unsubscribe = this.store.subscribe((state, prev) => {
      if (state.settings !== prev.settings) this.applySettings(state.settings, prev.settings);
      if (state.profile.equipped !== prev.profile.equipped || state.profile.vehicle !== prev.profile.vehicle) this.refreshPlayerLook();
      if (state.screen !== prev.screen) {
        this.renderer.renderer.domElement.classList.toggle('orbit-drag', state.screen === 'title' || state.screen === 'garage');
      }
    });
    this.listenOrbitDrag();
    this.audio.applySettings(store.settings);
    // Browsers allow audio only after the player interacts with the page.
    this.onGesture = () => this.audio.unlock();
    for (const type of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(type, this.onGesture, { capture: true, passive: true });
    this.onVisibility = () => {
      if (document.hidden && this.store.getState().screen === 'playing') this.pause();
      this.audio.setHidden(document.hidden);
    };
    document.addEventListener('visibilitychange', this.onVisibility);

    this.loop = new FixedLoop({ step: () => this.step(), render: (a, dt) => this.render(a, dt), dt: SIM_DT });
    this.loop.start();
    store.setLoading(1);
    store.setScreen('title');
    // A friend's invite link opens the private room dialog with the code filled in.
    if (this.inviteCode) store.setInviteCode(this.inviteCode);
  }

  /** The GPU dropped the WebGL context: stop drawing, pause, and wait for the browser to restore it. */
  onGraphicsLost() {
    const ui = this.store.getState();
    if (ui.screen === 'playing') this.pause();
    ui.setGraphicsLost(true);
    clearTimeout(this.restoreTimer);
    this.restoreTimer = setTimeout(() => {
      if (this.renderer.contextLost) {
        this.store.getState().setError('The WebGL context was lost and not restored.', 'gpu-lost');
      }
    }, this.restoreTimeoutMs);
  }

  onGraphicsRestored() {
    clearTimeout(this.restoreTimer);
    this.store.getState().setGraphicsLost(false);
  }

  applySettings(settings, prev) {
    if (settings.graphics !== prev.graphics) {
      this.renderer.setPreset(settings.graphics);
      this.effects.setPreset(GRAPHICS_PRESETS[settings.graphics]);
      this.garage.setPreset(GRAPHICS_PRESETS[settings.graphics]);
      this.arenaView.setPreset(GRAPHICS_PRESETS[settings.graphics]);
    }
    this.camera.shakeEnabled = settings.cameraShake;
    // A new arena picked on the title shows behind it straight away.
    if (settings.arena !== prev.arena && this.store.getState().screen === 'title' && !this.online) this.previewArena();
    if (settings.musicVolume !== prev.musicVolume || settings.sfxVolume !== prev.sfxVolume || settings.muted !== prev.muted) {
      this.audio.applySettings(settings);
    }
  }

  // --------------------------------------------------------------- sessions

  /** The arena picked on the title, for offline matches. */
  get selectedArena() {
    return getArena(this.store.getState().settings.arena);
  }

  /**
   * Shows an arena: builds its view (and minimap) in place of the current one. Called
   * on every session swap; does nothing when the arena is already the one shown.
   */
  setArena(arena) {
    if (this.arenaView?.arena.id === arena.id) return;
    this.arenaView?.dispose(this.renderer);
    this.arenaView = createArenaView(arena, this.renderer);
    this.arenaView.setPreset(this.renderer.preset);
    const canvas = this.minimap?.canvas;
    this.minimap = new Minimap(arena);
    if (canvas) this.minimap.attach(canvas);
  }

  /** Swaps the title's background drive to the selected arena. */
  previewArena() {
    if (this.pending || this.session?.sim.arena.id === this.selectedArena.id) return;
    // If the pick changed again while this one loaded, follow it.
    this.runPending(() => this.loadSession('freeDrive')).then(() => {
      if (this.store.getState().screen === 'title') this.previewArena();
    });
  }

  /** Builds a new session and swaps it in whole: the old one keeps running until the new one is ready. */
  async loadSession(mode, difficulty = DEFAULT_BOT_DIFFICULTY) {
    const { equipped: look, vehicle } = this.store.getState().profile;
    const session = await MatchSession.create({
      arena: this.selectedArena, mode, seed: randomSeed(), difficulty, playerName: 'You',
      playerLook: look, playerPaint: getCosmetic(look.paint).color, playerVehicle: vehicle,
    });
    this.swapSession(session);
    return session;
  }

  swapSession(session) {
    const old = this.session;
    for (const { view } of this.views.values()) view.dispose();
    this.views.clear();
    this.kartList = [];
    this.session = session;
    this.setArena(session.sim.arena);
    session.participants.forEach((participant, slot) => {
      const vehicle = session.sim.vehicleById(participant.id);
      const entry = { vehicle, view: this.createKartView(vehicle, participant), slot, participant };
      this.views.set(participant.id, entry);
      this.kartList.push(entry);
    });
    old?.dispose();
    const combat = session.mode.bots > 0;
    this.camera.setSim(session.sim);
    this.combatView.setSim(session.sim);
    this.labels.setParticipants(session.participants, PLAYER_ID);
    this.labels.clearDamage();
    this.labelsWanted = combat;
    this.arenaView.invalidateBarriers();
    this.effects.clear();
    this.confetti.clear();
    this.resultsTimer = 0;
    this.resultsDue = false;
    this.store.getState().setMatchInfo({
      mode: session.mode.id,
      name: session.mode.name,
      difficulty: session.difficulty,
      combat,
      online: !!session.online,
      sub: session.online ? (this.net?.state?.isPrivate ? 'Private room' : 'Quick Play') : session.difficulty,
      vehicle: session.player?.cfg.id,
      arena: session.sim.arena.name,
    });
  }

  createKartView(vehicle, participant) {
    return new KartView(vehicle, this.renderer.scene, {
      paint: participant.paint,
      finish: getCosmetic(participant.look?.paint)?.finish ?? 'gloss',
      look: participant.look,
      envMap: this.renderer.envMap,
    });
  }

  /**
   * The player changed their look or class in the garage: rebuild their kart in the
   * background Free Drive. A match in progress keeps what it started with.
   */
  refreshPlayerLook() {
    const entry = this.views.get(PLAYER_ID);
    if (!entry || this.session.mode.bots > 0) return;
    const { equipped: look, vehicle } = this.store.getState().profile;
    entry.participant.look = { ...look };
    entry.participant.paint = getCosmetic(look.paint).color;
    const kart = entry.vehicle;
    if (kart.cfg.id !== vehicle) {
      // A new class has a different chassis: lift it a little so it lands on its wheels.
      kart.setConfig(getVehicleConfig(vehicle));
      const fwd = math.rotate(kart.currRot, LOCAL_FORWARD, { x: 0, y: 0, z: 0 });
      const p = kart.currPos;
      kart.teleport({ x: p.x, y: p.y + 0.6, z: p.z }, math.yawFromDirection(fwd.x, fwd.z));
      entry.participant.vehicle = vehicle;
      this.store.getState().setMatchInfo({ ...this.store.getState().matchInfo, vehicle });
    }
    entry.view.dispose();
    entry.view = this.createKartView(entry.vehicle, entry.participant);
    this.labels.setParticipants(this.session.participants, PLAYER_ID);
  }

  /** Runs one session change at a time; extra clicks while one is loading are ignored. */
  runPending(task) {
    if (this.pending) return this.pending;
    const ui = this.store.getState();
    ui.setBusy(true);
    this.pending = (async () => {
      try {
        await nextFrame();
        await task();
      } catch (err) {
        console.error(err);
        this.store.getState().setError(err?.message || String(err), 'startup');
      }
    })().finally(() => {
      this.pending = null;
      this.store.getState().setBusy(false);
    });
    return this.pending;
  }

  /** One click from the title (or results) straight into a Bot Battle. */
  startBotBattle(difficulty = this.store.getState().settings.botDifficulty) {
    // Phones go fullscreen landscape here, while the tap that started the match still counts.
    enterPlayMode();
    return this.runPending(async () => {
      await this.loadSession('botBattle', difficulty);
      this.enterPlay();
    });
  }

  /** True when the running session is the title's background drive in the selected arena (it can be reused). */
  get freeDriveReady() {
    return this.session?.mode.id === 'freeDrive' && !this.pending && this.session.sim.arena.id === this.selectedArena.id;
  }

  startFreeDrive() {
    enterPlayMode();
    if (this.freeDriveReady) {
      this.player.reset();
      this.effects.clear();
      this.confetti.clear();
      this.enterPlay();
      return Promise.resolve();
    }
    return this.runPending(async () => {
      await this.loadSession('freeDrive');
      this.enterPlay();
    });
  }

  enterPlay() {
    const ui = this.store.getState();
    this.camera.setMode('chase');
    this.camera.snap(this.kartView, this.player);
    this.input.clear();
    this.input.setCapturing(true);
    this.helpTimer = 0;
    ui.setShowHelp(true);
    ui.setHud(this.hudState());
    ui.setScreen('playing');
    this.drawMinimap();
  }

  pause() {
    if (this.store.getState().screen !== 'playing') return;
    this.input.clear();
    this.input.setCapturing(false);
    this.store.getState().setScreen('paused');
  }

  resume() {
    if (this.store.getState().screen !== 'paused') return;
    enterPlayMode();
    this.input.clear();
    this.input.setCapturing(true);
    this.store.getState().setScreen('playing');
  }

  restart() {
    if (this.online) return Promise.resolve();
    if (this.session?.mode.id === 'botBattle') return this.startBotBattle(this.session.difficulty);
    return this.startFreeDrive();
  }

  playAgain() {
    if (this.online) return Promise.resolve();
    return this.startBotBattle(this.session?.difficulty ?? this.store.getState().settings.botDifficulty);
  }

  quitToTitle() {
    this.input.clear();
    this.input.setCapturing(false);
    const toTitle = () => {
      this.camera.setMode('orbit');
      this.store.getState().setHud(this.hudState());
      this.store.getState().setScreen('title');
    };
    if (this.freeDriveReady) {
      this.player.reset();
      this.effects.clear();
      this.confetti.clear();
      toTitle();
      return Promise.resolve();
    }
    return this.runPending(async () => {
      await this.leaveRoom();
      await this.loadSession('freeDrive');
      toTitle();
    });
  }

  // ---------------------------------------------------------------- online

  /**
   * Into an online room in one click: Quick Play (`kind` 'quick'), a new private room
   * ('create', with or without bots) or a friend's private room ('join', by code).
   * A failure leaves the player on the title screen with the reason.
   */
  startOnline(kind = 'quick', { code = '', bots = true } = {}) {
    enterPlayMode();
    this.store.getState().setOnlineError(null);
    return this.runPending(async () => {
      await this.leaveRoom();
      const ui = this.store.getState();
      const profile = { name: ui.settings.playerName, look: ui.profile.equipped, vehicle: ui.profile.vehicle };
      const net = new NetClient({ lag: this.netLag });
      this.net = net;
      ui.setOnline({ status: 'connecting', kind });
      try {
        this.rapier = await loadRapier();
        if (kind === 'create') await net.createPrivate(profile, bots);
        else if (kind === 'join') await net.joinPrivate(normalizeRoomCode(code), profile);
        else await net.quickPlay(profile);
        const snap = await this.firstSnapshot(net);
        this.wireNet(net);
        this.swapSession(new NetSession({ R: this.rapier, arena: NEON_CIRCUIT, net, snap }));
      } catch (err) {
        // Expected often enough (a wrong code, a full room): the title shows the reason.
        console.info('Could not join the online room:', err?.message ?? err);
        if (this.net === net) this.net = null;
        await net.leave();
        this.store.getState().setOnline(null);
        this.store.getState().setOnlineError(describeNetError(err));
        return;
      }
      this.store.getState().setInviteCode(null);
      this.updateOnline();
      this.enterPlay();
    });
  }

  /** The first snapshot after joining: it says which seat is ours. */
  firstSnapshot(net) {
    return new Promise((resolve, reject) => {
      const read = (bytes) => readSnapshot(bytes, NEON_CIRCUIT);
      if (net.lastSnapshot) {
        const snap = read(net.lastSnapshot);
        if (snap) return resolve(snap);
      }
      const timer = setTimeout(() => reject(new Error('The game server did not answer.')), FIRST_SNAPSHOT_TIMEOUT);
      net.on('snapshot', (bytes) => {
        const snap = read(bytes);
        if (!snap) return;
        clearTimeout(timer);
        net.on('snapshot', null);
        resolve(snap);
      });
    });
  }

  wireNet(net) {
    net.on('snapshot', (bytes) => {
      if (this.net !== net) return;
      const snap = readSnapshot(bytes, NEON_CIRCUIT);
      if (!snap) return;
      const s = this.session;
      if (s?.online && !this.nextRound && snap.round === s.round && snap.ownSlot === s.slot) s.receive(snap);
      else this.nextRound = snap;
    });
    net.on('events', (list) => {
      if (this.net !== net) return;
      if (this.nextRound) this.nextEvents.push(...list);
      else if (this.session?.online) this.session.receiveEvents(list);
    });
    net.on('report', (msg) => {
      if (this.net === net && this.session?.online) this.session.receiveReport(msg);
    });
    net.on('notice', (msg) => {
      if (this.net === net && msg?.text) this.store.getState().pushToast({ text: String(msg.text).slice(0, 120), tone: 'orange', size: 'sm', duration: 3200 });
    });
    net.on('status', () => {
      if (this.net === net) this.updateOnline();
    });
  }

  /** The room moved on to its next match (or our seat changed): a fresh session for it. */
  beginNextRound() {
    const snap = this.nextRound;
    this.nextRound = null;
    const old = this.session;
    const session = new NetSession({ R: this.rapier, arena: NEON_CIRCUIT, net: this.net, snap, seq: old?.online ? old.seq : 0 });
    if (this.nextEvents.length) session.receiveEvents(this.nextEvents);
    this.nextEvents = [];
    this.swapSession(session);
    const screen = this.store.getState().screen;
    if (screen === 'results' || screen === 'playing') this.enterPlay();
    else this.camera.snap(this.kartView, this.player);
  }

  /** Seats that changed hands get a kart in the new occupant's colours and nameplates. */
  syncSeatViews() {
    const changed = this.session.takeSeatChanges();
    if (changed.length === 0) return;
    for (const i of changed) {
      const entry = this.kartList[i];
      if (!entry) continue;
      entry.view.dispose();
      entry.view = this.createKartView(entry.vehicle, entry.participant);
    }
    this.labels.setParticipants(this.session.participants, PLAYER_ID);
  }

  async leaveRoom() {
    const net = this.net;
    this.net = null;
    this.nextRound = null;
    this.nextEvents = [];
    this.store.getState().setOnline(null);
    if (net) await net.leave();
  }

  /** The host of a private room starts the match. */
  startRoomMatch() {
    this.net?.send(MSG.start);
  }

  /** Online results: back to the arena while the room gets the next match ready. */
  dismissResults() {
    if (!this.online || this.store.getState().screen !== 'results') return;
    this.enterPlay();
  }

  /** The invite link for a private room. */
  inviteLink() {
    const code = this.net?.roomCode;
    if (!code) return '';
    return `${location.origin}${location.pathname}?room=${code}`;
  }

  onlineState() {
    const net = this.net;
    const s = this.session;
    const st = net?.state;
    const seats = s?.online ? s.participants.filter((p) => p.kind !== 'empty') : [];
    return {
      status: net?.status ?? 'closed',
      closeReason: CLOSE_REASON[net?.closeCode] ?? null,
      code: st?.code || '',
      isPrivate: !!st?.isPrivate,
      botsEnabled: st ? !!st.botsEnabled : true,
      autoStart: !!st?.autoStart,
      isHost: s?.online ? st?.hostSeat === s.slot : false,
      phase: s?.online ? s.phase : 'waiting',
      timeLeft: s?.online ? Math.round(s.timeLeftInPhase * 10) / 10 : -1,
      round: s?.online ? s.round : 0,
      ping: Math.round(net?.rtt ?? 0),
      humans: seats.filter((p) => p.kind === 'human').length,
      players: seats.map((p) => ({ id: p.id, name: p.name, isBot: p.isBot, connected: p.connected, me: p.id === PLAYER_ID, paint: p.paint })),
    };
  }

  updateOnline() {
    if (!this.net) return;
    this.store.getState().setOnline(this.onlineState());
  }

  // ------------------------------------------------------------ menus

  /** The garage: a showroom of its own, opened from the title screen. */
  openGarage() {
    const ui = this.store.getState();
    if (ui.screen !== 'title' || this.pending) return;
    this.garage.show(ui.profile.equipped, ui.profile.vehicle);
    ui.setScreen('garage');
  }

  closeGarage() {
    if (this.store.getState().screen !== 'garage') return;
    this.garage.hide();
    this.store.getState().setScreen('title');
  }

  openChallenges() {
    const ui = this.store.getState();
    if (ui.screen !== 'title' || this.pending) return;
    ui.refreshProfile();
    ui.setScreen('challenges');
  }

  closeChallenges() {
    if (this.store.getState().screen === 'challenges') this.store.getState().setScreen('title');
  }

  showResults() {
    this.input.clear();
    this.input.setCapturing(false);
    this.camera.setMode('orbit');
    this.store.getState().setScreen('results');
    // The winner shows off with their victory animation while the camera circles them.
    const winner = this.match?.results?.[0];
    const entry = winner ? this.views.get(winner.id) : null;
    if (entry?.vehicle.alive) entry.view.playVictory();
  }

  // ------------------------------------------------------------ simulation

  step() {
    if (this.nextRound && this.session?.online) this.beginNextRound();
    const session = this.session;
    if (!session) return;
    const screen = this.store.getState().screen;
    // An online match does not stop for the menu: the kart just lets go of the controls.
    if (screen === 'paused' && !session.online) return;
    const input = screen === 'playing' ? this.input.sample(this.driverInput) : this.idleInput;
    session.step(input);
    if (session.online) this.syncSeatViews();
    const events = session.sim.events;
    for (let i = 0; i < events.length; i++) this.handleEvent(events[i]);
  }

  participantInfo(id) {
    const p = id ? this.views.get(id)?.participant : null;
    return p ? { id: p.id, name: p.name, isBot: p.isBot, paint: p.paint, isPlayer: p.id === PLAYER_ID } : null;
  }

  toast(toast) {
    if (this.store.getState().screen === 'playing') this.store.getState().pushToast(toast);
  }

  handleEvent(e) {
    const ui = this.store.getState();
    const entry = e.vehicleId ? this.views.get(e.vehicleId) : null;
    const vehicle = entry && entry.vehicle.alive ? entry.vehicle : null;
    this.effects.onEvent(e, vehicle, entry?.slot ?? 0);
    this.combatView.onEvent(e, this.sim, this.paintOf, this.wreckOf);
    this.audio.onEvent(e, this);
    const mine = e.vehicleId === PLAYER_ID;
    switch (e.type) {
      case 'impact':
        if (mine && e.speed > 3) this.camera.addTrauma(Math.min(0.7, e.speed / 22));
        break;
      case 'landed':
        if (!mine) break;
        this.camera.addTrauma(Math.min(0.35, e.airTime * 0.25));
        if (e.airTime >= TRACKING.bigAirSeconds) this.toast({ text: `BIG AIR  ${e.airTime.toFixed(1)}s`, tone: 'lime' });
        if (e.airTime > 1.2) this.cheer(0.45);
        break;
      case 'driftStart':
        entry?.view.driftHop();
        break;
      case 'driftEnd':
        if (mine && e.tier > 0) {
          const combo = e.combo > 1 ? `  x${e.multiplier.toFixed(2).replace(/0$/, '')}` : '';
          this.toast({ text: `DRIFT LV${e.tier}${combo}  +${e.points}`, tone: TIER_TONES[e.tier], size: e.tier >= 3 ? 'lg' : 'md' });
          if (e.tier >= 3) this.cheer(0.5);
        }
        break;
      case 'comboBroken':
        if (mine && e.lostPoints > 0) this.toast({ text: 'COMBO BROKEN', tone: 'red' });
        break;
      case 'boostPad':
        if (mine) this.toast({ text: 'BOOST', tone: 'cyan', size: 'sm', duration: 700 });
        break;
      case 'gate':
        this.arenaView.flashGate(e.id);
        if (mine) {
          const energy = this.session.mode.bots > 0 ? `  ENERGY +${COMBAT.energy.gate}` : '';
          this.toast({ text: `ENERGY GATE  NITRO +${Math.round(e.nitro * 100)}%${energy}`, tone: 'lime' });
        }
        break;
      case 'barrierBroken':
        if (this.playerNear(e.pos, 9)) this.toast({ text: 'SMASH!', tone: 'orange', size: 'sm', duration: 800 });
        break;
      case 'barrierReset':
        this.arenaView.invalidateBarriers();
        break;
      case 'damage':
        this.onDamage(e);
        break;
      case 'damageBlocked':
        if (e.sourceId === PLAYER_ID && e.targetId !== PLAYER_ID) {
          const target = this.views.get(e.targetId);
          if (target?.vehicle.alive) this.labels.showDamage(target.vehicle.currPos, e.reason === 'phase' ? 'PHASED' : 'IMMUNE', { shield: true });
        }
        break;
      case 'destroyed':
        this.onDestroyed(e);
        break;
      case 'respawned':
        if (mine) {
          this.camera.setMode('chase');
          this.camera.snap(this.kartView, this.player);
          ui.setDeath(null);
        }
        break;
      case 'recovered':
        if (mine) this.camera.snap(this.kartView, this.player);
        break;
      case 'lavaEnter':
        if (mine) {
          this.camera.addTrauma(0.3);
          if (this.lavaToastTimer <= 0) this.toast({ text: 'LAVA! GET OUT', tone: 'red', size: 'sm', duration: 900 });
          this.lavaToastTimer = 3;
        }
        break;
      case 'ventLaunch':
        if (mine) {
          this.camera.addTrauma(0.45);
          this.toast({ text: 'ERUPTION!', tone: 'orange', size: 'sm', duration: 900 });
        }
        break;
      case 'ability':
        if (mine && (e.ability === 'shockwave' || e.ability === 'gravityFlip')) this.camera.addTrauma(0.3);
        break;
      case 'abilityDenied':
        if (mine && DENIED_TEXT[e.reason] && this.deniedTimer <= 0) {
          this.deniedTimer = 0.7;
          this.toast({ text: DENIED_TEXT[e.reason], tone: 'red', size: 'sm', duration: 800 });
          ui.denyAbility();
        }
        break;
      case 'abilityGained':
        if (mine) this.toast({ text: `NEW ABILITY  ${ABILITIES[e.ability].name.toUpperCase()}`, tone: 'magenta' });
        break;
      case 'pickup':
        if (mine && e.kind === 'capsule') this.toast({ text: `ENERGY +${COMBAT.energy.capsule}`, tone: 'lime', size: 'sm', duration: 700 });
        else if (mine && e.kind === 'pod' && !e.ability) this.toast({ text: `SLOTS FULL  ENERGY +${COMBAT.energy.duplicateAbility}`, tone: 'lime', size: 'sm' });
        break;
      case 'nearMiss':
        if (mine) this.toast({ text: 'NEAR MISS', tone: 'cyan', size: 'sm', duration: 800 });
        break;
      case 'statusApplied':
        if (mine && STATUS_TOAST[e.status]) {
          this.toast({ ...STATUS_TOAST[e.status], size: 'sm', duration: 900 });
          this.camera.addTrauma(0.25);
        }
        break;
      case 'shieldBroken':
        if (mine) this.toast({ text: 'SHIELD DOWN', tone: 'red', size: 'sm' });
        break;
      case 'matchStart':
        ui.showBanner({ text: 'GO!', tone: 'lime', duration: 900 });
        this.cheer(0.9);
        break;
      case 'finalCountdown':
        if (e.value <= 3) ui.showBanner({ text: String(e.value), tone: 'orange', size: 'md', duration: 800 });
        break;
      case 'matchEnd':
        this.onMatchEnd(e);
        break;
      default:
        break;
    }
  }

  playerNear(pos, radius) {
    const v = this.player;
    if (!v?.alive) return false;
    const p = v.currPos;
    return Math.hypot(p.x - pos[0], p.z - pos[2]) < radius;
  }

  /** Screen angle of a world point around the player: 0 is ahead, clockwise positive. */
  screenAngleTo(pos) {
    const p = this.player.currPos;
    this.renderer.camera.getWorldDirection(this.camDir);
    const fx = this.camDir.x;
    const fz = this.camDir.z;
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    return Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);
  }

  onDamage(e) {
    const ui = this.store.getState();
    const target = this.views.get(e.targetId);
    if (!target) return;
    const total = e.amount + e.absorbed;
    if (total <= 0) return;
    if (e.amount > 0) target.view.flashHit();
    if (e.targetId === PLAYER_ID) {
      // Lava burns in quick ticks: a light shake each, not a hit's.
      this.camera.addTrauma(e.cause === 'lava' ? 0.05 : Math.min(0.6, 0.15 + total / 50));
      const source = e.sourceId && e.sourceId !== PLAYER_ID ? this.views.get(e.sourceId)?.vehicle : null;
      ui.flashDamage(source ? this.screenAngleTo(source.currPos) : null, e.amount === 0);
    } else if (e.sourceId === PLAYER_ID) {
      this.labels.showDamage(e.pos, e.amount > 0 ? e.amount : e.absorbed, { mine: true, shield: e.amount === 0 });
      ui.markHit(false);
    }
  }

  /** On the title screen, dragging the scene turns the camera round the kart. */
  listenOrbitDrag() {
    const canvas = this.renderer.renderer.domElement;
    let drag = null;
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      this.camera.dragging = false;
      canvas.classList.remove('grabbing');
    };
    canvas.addEventListener('pointerdown', (e) => {
      const screen = this.store.getState().screen;
      if (e.button > 0 || !(screen === 'garage' || (screen === 'title' && this.camera.mode === 'orbit'))) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
      canvas.setPointerCapture(e.pointerId);
      this.camera.dragging = true;
      canvas.classList.add('grabbing');
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dt = Math.max(0.001, (e.timeStamp - drag.t) / 1000);
      if (this.store.getState().screen === 'garage') this.garage.drag(e.clientX - drag.x, dt);
      else this.camera.orbitDrag(e.clientX - drag.x, e.clientY - drag.y, dt);
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.t = e.timeStamp;
    });
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  /** The stadium crowd jumps up, and roars for the bigger moments (amount 0 to 1). */
  cheer(amount) {
    this.arenaView.cheer(amount);
    this.audio.crowd(amount);
  }

  onDestroyed(e) {
    const ui = this.store.getState();
    // The crowd goes wild for takedowns, and loudest when the player is involved.
    const involved = e.victimId === PLAYER_ID || e.killerId === PLAYER_ID;
    this.cheer(e.killerId ? (involved ? 1 : 0.75) : 0.5);
    const victim = this.participantInfo(e.victimId);
    const killer = this.participantInfo(e.killerId);
    ui.pushFeed({ killer, victim, cause: e.cause });
    if (e.victimId === PLAYER_ID) {
      const killerView = e.killerId ? this.views.get(e.killerId)?.view : null;
      this.camera.startDeath(e.pos, killerView);
      this.camera.addTrauma(0.6);
      ui.setDeath({ killer, cause: e.cause });
    } else if (e.killerId === PLAYER_ID) {
      ui.markHit(true);
      const stats = this.match.stats.get(PLAYER_ID);
      this.toast({ text: `TAKEDOWN  ${victim.name.toUpperCase()}  +${COMBAT.score.elimination}`, tone: 'orange', size: 'lg', duration: 1600 });
      const streak = STREAK_TEXT[Math.min(5, stats.streak)];
      if (streak) this.toast({ text: streak, tone: 'magenta', size: 'md', duration: 1600 });
    } else if (e.assists.includes(PLAYER_ID)) {
      this.toast({ text: `ASSIST  +${COMBAT.score.assist}`, tone: 'cyan', size: 'sm' });
    }
  }

  onMatchEnd(e) {
    const ui = this.store.getState();
    this.cheer(1);
    const results = e.results.map((r) => ({ ...r, isPlayer: r.id === PLAYER_ID }));
    // XP, coins, missions and achievements: the profile is saved as soon as the match ends.
    const report = this.session.report();
    const rewards = report ? ui.recordMatch(report) : null;
    ui.setResults({
      standings: results, difficulty: this.session.difficulty, mode: this.session.mode.name, rewards, online: this.online,
    });
    ui.setDeath(null);
    ui.showBanner({ text: 'FINISH', tone: 'orange', size: 'xl', duration: RESULTS_DELAY * 1000 });
    this.resultsTimer = RESULTS_DELAY;
    this.celebrateWinner();
  }

  /** Confetti bursts over the winner's kart (the results camera circles it). */
  celebrateWinner() {
    const winner = this.match?.results?.[0];
    const entry = winner ? this.views.get(winner.id) : null;
    if (entry?.vehicle.alive) this.confetti.burst(entry.view.root.position);
  }

  // ---------------------------------------------------------------- render

  /** The kart the camera follows: the player, or the winner on the results screen. */
  focusEntry(screen) {
    if (screen === 'results') {
      const winner = this.match?.results?.[0];
      const w = winner ? this.views.get(winner.id) : null;
      if (w?.vehicle.alive) return w;
    }
    return this.views.get(PLAYER_ID);
  }

  render(alpha, frameDt) {
    const ui = this.store.getState();
    if (!this.session) return;
    if (this.input.consumePressed('pause')) {
      if (ui.screen === 'playing') this.pause();
      else if (ui.screen === 'paused') this.resume();
    }
    if (this.input.consumePressed('mute')) ui.updateSettings({ muted: !ui.settings.muted });
    // Offline the menu freezes the world; online it keeps moving underneath.
    const paused = ui.screen === 'paused' && !this.online;
    const dt = paused ? 0 : frameDt;
    this.deniedTimer -= dt;
    this.lavaToastTimer -= dt;
    if (ui.screen === 'garage') {
      this.renderGarage(frameDt);
      return;
    }

    for (const k of this.kartList) k.view.update(paused ? 1 : alpha, dt);
    const simTime = this.sim.time - (1 - alpha) * SIM_DT;
    // A stadium wave on the title, during the countdown and after the final whistle.
    const matchState = this.match?.state;
    this.arenaView.setWave(ui.screen === 'title' || ui.screen === 'challenges' || ui.screen === 'results' || matchState === 'countdown' || matchState === 'ended');
    this.arenaView.update(dt, simTime, this.sim, this.player);
    const focus = this.focusEntry(ui.screen);
    const fp = this.camera.mode === 'death' ? this.camera.deathFocus : focus.view.root.position;
    this.arenaView.focusShadows(fp.x, fp.z);
    this.effects.update(dt, this.kartList, this.renderer.camera, this.renderer.height * this.renderer.pixelRatio);
    this.combatView.update(dt, paused ? 1 : alpha, this.renderer.camera);
    // The results screen keeps the confetti coming.
    if (ui.screen === 'results' && !this.confetti.active) this.celebrateWinner();
    this.confetti.update(dt);
    this.updateSpeedLines(dt, ui.screen);
    // On wide screens the title menu covers the left side: show the kart to its right.
    this.camera.orbitShift = (ui.screen === 'title' || ui.screen === 'challenges') && this.renderer.width > this.renderer.height * 1.2 ? 2.6 : 0;
    this.camera.update(paused ? 0 : frameDt, focus.view, focus.vehicle);
    this.labels.setVisible(this.labelsWanted && (ui.screen === 'playing' || ui.screen === 'paused'));
    this.labels.update(dt, this.renderer.camera, this.renderer.width, this.renderer.height, this.views);
    if (!this.renderer.contextLost) {
      this.renderer.adaptResolution(frameDt);
      this.renderer.render();
    }
    this.audio.update(frameDt, this, ui.screen);

    if (this.resultsTimer > 0 && !paused) {
      this.resultsTimer -= frameDt;
      // Online the timer also runs behind the menu; the results wait until it closes.
      if (this.resultsTimer <= 0) this.resultsDue = true;
    }
    if (this.resultsDue && ui.screen === 'playing') {
      this.resultsDue = false;
      this.showResults();
    }

    this.countFps(frameDt);
    if (this.net) {
      this.onlineTimer += frameDt;
      if (this.onlineTimer >= ONLINE_INTERVAL) {
        this.onlineTimer = 0;
        this.updateOnline();
      }
    }
    if (ui.screen !== 'playing') return;
    this.hudTimer += frameDt;
    if (this.hudTimer >= HUD_INTERVAL) {
      this.hudTimer = 0;
      ui.setHud(this.hudState());
      this.helpTimer += HUD_INTERVAL;
      if (this.helpTimer > 9 && ui.showHelp) ui.setShowHelp(false);
    }
    this.minimapTimer += frameDt;
    if (this.minimapTimer >= MINIMAP_INTERVAL) {
      this.minimapTimer = 0;
      this.drawMinimap();
    }
  }

  /** The garage replaces the arena on screen; the background session keeps running unseen. */
  renderGarage(frameDt) {
    this.garage.update(frameDt);
    if (!this.renderer.contextLost) {
      this.renderer.adaptResolution(frameDt);
      this.garage.render();
    }
    this.audio.update(frameDt, this, 'garage');
    this.countFps(frameDt);
  }

  countFps(frameDt) {
    this.fpsFrames += 1;
    this.fpsTime += frameDt;
    if (this.fpsTime >= 0.5) {
      this.store.getState().setFps(Math.round(this.fpsFrames / this.fpsTime));
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }
  }

  /** Streaks rush past at top speed and while boosting (nitro tints them cyan, a ram orange). */
  updateSpeedLines(dt, screen) {
    const v = this.player;
    let target = 0;
    let color = SPEED_LINE_COLORS.speed;
    if (screen === 'playing' && this.camera.mode === 'chase' && v?.alive) {
      const top = v.cfg.engine.maxSpeed;
      const fast = math.clamp((v.forwardSpeed - top * 0.8) / (top * 0.25), 0, 1);
      target = fast * 0.55 + (v.boosting ? 0.45 : 0);
      if (v.fx.ram > 0) color = SPEED_LINE_COLORS.ram;
      else if (v.nitroActive) color = SPEED_LINE_COLORS.nitro;
    }
    this.speedLines.update(dt, Math.min(1, target), this.renderer.width / Math.max(1, this.renderer.height), color);
  }

  /** The HUD hands its canvas over when it mounts (and null when it unmounts). */
  attachMinimap(canvas) {
    this.minimap.attach(canvas);
    if (canvas) this.drawMinimap();
  }

  drawMinimap() {
    if (!this.minimap?.canvas || !this.session) return;
    const karts = this.kartList.map(({ vehicle, view, participant }) => ({
      x: view.root.position.x,
      z: view.root.position.z,
      yaw: view.root.rotation.y,
      paint: participant.paint,
      isPlayer: participant.id === PLAYER_ID,
      alive: vehicle.alive,
    }));
    const pods = this.sim.pickups.items
      .filter((i) => i.kind === 'pod')
      .map((i) => ({ x: i.pos[0], z: i.pos[2], available: i.available }));
    this.minimap.draw(karts, pods);
  }

  hudState() {
    const v = this.player;
    const session = this.session;
    const m = session.match;
    const lo = v.loadout;
    const fx = v.fx;
    const combat = session.mode.bots > 0;
    const standings = combat ? m.standings() : [];
    const me = standings.find((s) => s.id === PLAYER_ID);
    const rec = session.sim.combat.record(v);
    return {
      speed: Math.round(Math.abs(v.forwardSpeed) * MS_TO_KMH),
      nitro: v.nitro,
      nitroActive: v.nitroActive,
      boosting: v.boosting,
      drifting: v.drifting,
      driftDir: v.driftDir,
      driftCharge: v.driftCharge,
      driftTier: v.driftTier,
      comboCount: v.comboCount,
      comboPoints: v.comboPoints,
      comboTimer: v.comboTimer,
      flipped: v.alive && (v.upDot < 0.5 || v.flipTimer > 0.4),
      airborne: v.groundedWheels === 0,

      combat,
      alive: v.alive,
      health: Math.ceil(v.health),
      maxHealth: v.maxHealth,
      energy: v.energy,
      maxEnergy: COMBAT.energy.max,
      respawnIn: v.alive ? 0 : Math.max(0, rec.respawnAt - session.sim.time),
      slots: lo.slots.map((id, i) => {
        const a = ABILITIES[id];
        return {
          id, name: a.name, color: a.color, cost: a.cost,
          cooldown: lo.cooldowns[id] || 0, cooldownMax: a.cooldown, selected: i === lo.selected,
        };
      }),
      status: {
        shield: fx.shield, shieldHp: fx.shieldHp, protect: fx.protect, phase: fx.phase,
        ram: fx.ram, trail: fx.trail, slow: fx.slow, scramble: fx.scramble,
      },
      matchState: m.state,
      timed: m.timed,
      timeLeft: m.timeLeft,
      countdown: m.countdown,
      standings: standings.map((s) => ({
        id: s.id, name: s.name, isBot: s.isBot, paint: s.paint, score: s.score, eliminations: s.eliminations, rank: s.rank,
      })),
      rank: me?.rank ?? 0,
      score: me?.score ?? 0,
      eliminations: me?.eliminations ?? 0,
      players: standings.length,
    };
  }

  // ----------------------------------------------------------------- tests

  /** Read-only numbers for automated browser tests. */
  telemetry() {
    const screen = this.store.getState().screen;
    if (!this.player) return { screen };
    const v = this.player;
    const p = v.currPos;
    const info = this.renderer.renderer.info;
    const fwd = math.rotate(v.currRot, LOCAL_FORWARD);
    const m = this.match;
    return {
      screen,
      busy: this.store.getState().busy,
      mode: this.session.mode.id,
      arena: this.session.sim.arena.id,
      arenaView: this.arenaView.arena.id,
      inLava: !!v.inLava,
      difficulty: this.session.difficulty,
      speedKmh: Math.abs(v.forwardSpeed) * MS_TO_KMH,
      forwardSpeed: v.forwardSpeed,
      position: { x: p.x, y: p.y, z: p.z },
      yaw: math.yawFromDirection(fwd.x, fwd.z),
      drifting: v.drifting,
      driftTier: v.driftTier,
      totalDriftPoints: v.totalDriftPoints,
      nitro: v.nitro,
      boosting: v.boosting,
      groundedWheels: v.groundedWheels,
      upDot: v.upDot,
      alive: v.alive,
      vehicle: v.cfg.id,
      health: v.health,
      maxHealth: v.maxHealth,
      energy: v.energy,
      loadout: { slots: [...v.loadout.slots], selected: v.loadout.selected, cooldowns: { ...v.loadout.cooldowns } },
      fx: { ...v.fx },
      match: {
        state: m.state,
        timeLeft: m.timeLeft,
        countdown: m.countdown,
        standings: this.session.mode.bots > 0 ? m.standings() : [],
      },
      karts: this.kartList.length,
      kartClasses: this.kartList.map((k) => ({
        id: k.vehicle.id, vehicle: k.vehicle.cfg.id, hover: k.view.model.hover, scale: k.view.model.scale,
      })),
      aliveKarts: this.kartList.filter((k) => k.vehicle.alive).length,
      orbs: this.sim.abilities.orbs.length,
      trails: this.sim.abilities.trails.length,
      fps: this.store.getState().fps,
      renderScale: this.renderer.renderScale,
      pixelRatio: this.renderer.pixelRatio,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      preset: this.renderer.preset.id,
      canvas: { width: this.renderer.renderer.domElement.width, height: this.renderer.renderer.domElement.height },
      audio: this.audio.telemetry(),
      profile: this.profileTelemetry(),
      garage: this.garage.telemetry(),
      playerLook: this.views.get(PLAYER_ID)?.view.model.look ?? null,
      online: this.online ? { ...this.session.netTelemetry(), room: this.onlineState(), roomId: this.net?.room?.roomId ?? null } : null,
      onlineError: this.store.getState().onlineError,
      victory: this.kartList.filter((k) => k.view.victory).map((k) => ({ id: k.vehicle.id, style: k.view.victory.style })),
    };
  }

  profileTelemetry() {
    const p = this.store.getState().profile;
    const info = levelInfo(p.xp);
    return {
      xp: p.xp, level: info.level, coins: p.coins, vehicle: p.vehicle, equipped: { ...p.equipped }, owned: [...p.owned],
      achievements: [...p.achievements], stats: { ...p.stats }, records: { ...p.records },
      daily: p.daily, weekly: p.weekly,
    };
  }

  /** Test helpers, reachable only through the debug hook. */
  get debug() {
    const game = this;
    // Runs an action between steps and handles the events it adds, like a step would.
    const act = (fn) => {
      const events = game.sim.events;
      const from = events.length;
      fn();
      for (let i = from; i < events.length; i++) game.handleEvent(events[i]);
    };
    return {
      setTimeLeft(seconds) {
        game.match.timeLeft = seconds;
      },
      endMatch() {
        act(() => game.match.end());
      },
      setEnergy(value) {
        game.player.energy = value;
      },
      damagePlayer(amount, sourceId = null) {
        const source = sourceId ? game.sim.vehicleById(sourceId) : null;
        act(() => game.sim.combat.applyDamage(game.player, amount, source, 'debug'));
      },
      give(ability, slot = game.player.loadout.slots.length) {
        game.player.loadout.slots[slot] = ability;
        game.player.loadout.selected = slot;
      },
      clearCooldowns() {
        game.player.loadout.cooldowns = {};
        game.player.loadout.lockout = 0;
      },
      /** Adds coins and XP to the saved profile (tests and debugging). */
      grant({ coins = 0, xp = 0 } = {}) {
        const ui = game.store.getState();
        const p = ui.profile;
        ui.setProfile(checkAchievements(sanitizeProfile({ ...p, coins: p.coins + coins, xp: p.xp + xp })).profile);
      },
      resetProfile() {
        game.store.getState().setProfile(createProfile());
      },
      /** No bots are sent after the player (the match director stands down). */
      calmBots() {
        if (game.online) return;
        game.session.pressure = 0;
        for (const b of game.session.brains) b.focus = null;
      },
    };
  }
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
