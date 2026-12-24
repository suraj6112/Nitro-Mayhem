import { PLAYER_ID } from '@nitro/shared';
import { AudioEngine } from './AudioEngine.js';
import { EngineSound } from './EngineSound.js';
import { Music } from './Music.js';

// Seconds the end-of-match tune plays before the menu music comes back.
const STINGER_HOLD = 3.2;
// The last seconds of a match switch the music to its intense layers.
const INTENSE_FROM = 30;
// One impact sound per kart at most this often.
const IMPACT_GAP = 0.12;
// The crowd roars only for moments at least this big, and not more often than this.
const CROWD_MIN = 0.5;
const CROWD_GAP = 1.5;

const ABILITY_SOUNDS = new Set([
  'plasmaOrb', 'shockwave', 'magneticPulse', 'gravityFlip', 'nitroRam', 'electricTrail', 'phaseShift', 'energyShield',
]);

/**
 * Turns the game into sound: simulation events become one-shots, the player's kart
 * drives the engine voice, and the screen and match state choose the music.
 * Exposed to the UI as `game.audio` for button sounds.
 */
export class GameAudio {
  constructor() {
    this.engine = new AudioEngine();
    this.engineSound = new EngineSound(this.engine);
    this.music = new Music(this.engine);
    this.lastImpact = new Map();
    this.lastCrowd = -Infinity;
    this.stingerTimer = 0;
    this.lastResultsKey = null;
    this.time = 0;
    this.right = { x: 1, z: 0 };
  }

  get ready() {
    return this.engine.running;
  }

  unlock() {
    this.engine.unlock();
  }

  applySettings(settings) {
    this.engine.setVolumes({ music: settings.musicVolume, sfx: settings.sfxVolume, muted: settings.muted });
  }

  setHidden(hidden) {
    this.engine.setHidden(hidden);
  }

  /** Interface sounds (hover, click, back). */
  ui(name) {
    this.engine.play(name);
  }

  /** The crowd roars for a big moment (amount 0 to 1); small moments stay quiet. */
  crowd(amount) {
    if (amount < CROWD_MIN || this.time - this.lastCrowd < CROWD_GAP) return;
    this.lastCrowd = this.time;
    this.engine.play('crowd', { amount, volume: 0.7 });
  }

  // ------------------------------------------------------------------ events

  posOf(game, id) {
    const v = id ? game.views.get(id)?.vehicle : null;
    return v ? v.currPos : null;
  }

  onEvent(e, game) {
    if (!this.engine.running) return;
    const a = this.engine;
    const mine = e.vehicleId === PLAYER_ID;
    const at = (id) => this.posOf(game, id);
    switch (e.type) {
      case 'impact': {
        if (e.speed < 2.5) break;
        const last = this.lastImpact.get(e.vehicleId) ?? -1;
        if (this.time - last < IMPACT_GAP) break;
        this.lastImpact.set(e.vehicleId, this.time);
        a.play('impact', { pos: at(e.vehicleId), strength: Math.min(1, e.speed / 18), volume: mine ? 1 : 0.8 });
        break;
      }
      case 'ram':
        a.play('ram', { pos: e.pos });
        break;
      case 'landed':
        if (e.airTime > 0.35) a.play('land', { pos: at(e.vehicleId), strength: Math.min(1, e.airTime / 1.4) });
        break;
      case 'boostPad':
        a.play('boostPad', { pos: at(e.vehicleId), volume: mine ? 1 : 0.6 });
        break;
      case 'gate':
        if (mine) a.play('gate');
        break;
      case 'nitroStart':
        a.play('nitro', { pos: at(e.vehicleId), volume: mine ? 0.9 : 0.5 });
        break;
      case 'driftTier':
        if (mine) a.play('driftTier', { tier: e.tier });
        break;
      case 'driftEnd':
        if (e.tier > 0) a.play('driftBoost', { pos: at(e.vehicleId), tier: e.tier, volume: mine ? 1 : 0.5 });
        break;
      case 'comboBroken':
        if (mine && e.lostPoints > 0) a.play('comboBroken');
        break;
      case 'barrierBroken':
        a.play('barrier', { pos: { x: e.pos[0], z: e.pos[2] } });
        break;
      case 'pickup':
        if (e.kind === 'pod' && e.ability) a.play('pickupAbility', { pos: at(e.vehicleId), volume: mine ? 1 : 0.4 });
        else a.play('pickupEnergy', { pos: at(e.vehicleId), volume: mine ? 1 : 0.4 });
        break;
      case 'nearMiss':
        if (mine) a.play('nearMiss');
        break;
      case 'ability':
        if (ABILITY_SOUNDS.has(e.ability)) a.play(e.ability, { pos: e.pos, volume: mine ? 1 : 0.85 });
        break;
      case 'abilityDenied':
        if (mine && (e.reason === 'energy' || e.reason === 'cooldown' || e.reason === 'phased')) a.play('abilityDenied');
        break;
      case 'abilitySelected':
        if (mine) a.play('uiHover', { volume: 1.6 });
        break;
      case 'orbBurst':
        a.play('orbBurst', { pos: e.pos });
        break;
      case 'orbFizzle':
        a.play('orbFizzle', { pos: e.pos });
        break;
      case 'statusApplied':
        if (e.status === 'slow') a.play('zap', { pos: at(e.vehicleId) });
        break;
      case 'damage':
        // Lava burns in quick ticks: a sizzle, not a hit.
        if (e.targetId === PLAYER_ID && e.amount > 0) a.play(e.cause === 'lava' ? 'lavaBurn' : 'damage');
        else if (e.amount === 0 && e.absorbed > 0) a.play('shieldHit', { pos: e.pos });
        if (e.sourceId === PLAYER_ID && e.targetId !== PLAYER_ID && (e.amount > 0 || e.absorbed > 0)) a.play('hitConfirm');
        break;
      case 'shieldBroken':
        a.play('shieldBreak', { pos: at(e.vehicleId) });
        break;
      case 'destroyed':
        a.play('explosion', { pos: e.pos, volume: e.victimId === PLAYER_ID ? 1.2 : 1 });
        if (e.killerId === PLAYER_ID && e.victimId !== PLAYER_ID) a.play('takedown');
        break;
      case 'respawned':
        a.play('respawn', { pos: e.pos, volume: mine ? 1 : 0.6 });
        break;
      case 'lavaEnter':
        a.play('lavaSplash', { pos: at(e.vehicleId), volume: mine ? 1 : 0.6 });
        break;
      case 'ventWarn':
        a.play('ventRumble', { pos: e.pos });
        break;
      case 'ventErupt':
        a.play('ventBlast', { pos: e.pos });
        break;
      case 'tile':
        if (e.state === 'cracking') a.play('tileCrack', { pos: e.pos });
        else if (e.state === 'falling') a.play('tileFall', { pos: e.pos, volume: 0.8 });
        break;
      case 'countdown':
        a.play('countdown');
        break;
      case 'matchStart':
        a.play('go');
        break;
      case 'finalCountdown':
        a.play('finalTick');
        break;
      default:
        break;
    }
  }

  // ------------------------------------------------------------------ per frame

  /** Which song fits the current screen, or null while an end-of-match tune plays. */
  musicFor(screen, game) {
    if (screen === 'results') return this.stingerTimer > 0 ? null : 'menu';
    if (screen === 'playing' || screen === 'paused') return game.session?.mode.id === 'botBattle' ? 'battle' : 'menu';
    if (screen === 'title' || screen === 'garage' || screen === 'challenges') return 'menu';
    return null;
  }

  update(dt, game, screen) {
    this.time += dt;
    if (!this.engine.running) return;
    const camera = game.renderer.camera;
    const e = camera.matrixWorld.elements;
    this.engine.setListener(camera.position.x, camera.position.z, e[0], e[2]);
    this.engine.setPaused(screen === 'paused');

    // End-of-match tune, once per result.
    const results = screen === 'results' ? game.store.getState().results : null;
    if (results && results !== this.lastResultsKey) {
      this.lastResultsKey = results;
      const me = results.standings.find((s) => s.isPlayer);
      this.music.stinger(me?.rank === 1 ? 'victory' : 'defeat');
      this.stingerTimer = STINGER_HOLD;
    }
    if (screen !== 'results') this.lastResultsKey = null;
    this.stingerTimer = Math.max(0, this.stingerTimer - dt);
    if (screen !== 'results' || this.stingerTimer <= 0) this.music.play(this.musicFor(screen, game));
    const m = game.match;
    this.music.setIntense(screen === 'playing' && !!m?.timed && m.state === 'playing' && m.timeLeft <= INTENSE_FROM);

    const v = game.player;
    const active = screen === 'playing' && !!v?.alive;
    const bots = [];
    if (active) {
      for (const k of game.kartList) {
        const o = k.vehicle;
        if (o === v || !o.alive) continue;
        bots.push({ x: o.currPos.x, z: o.currPos.z, speed: o.forwardSpeed, grounded: o.groundedWheels > 0, boosting: o.boosting });
      }
    }
    this.engineSound.update({
      active,
      dt,
      speed: v?.forwardSpeed ?? 0,
      throttle: v?.input.throttle ?? 0,
      grounded: (v?.groundedWheels ?? 4) > 0,
      boosting: !!v?.boosting,
      drifting: !!v?.drifting,
      slip: v ? Math.atan2(Math.abs(v.lateralSpeed), Math.max(1, Math.abs(v.forwardSpeed))) : 0,
      bots,
    });
  }

  telemetry() {
    const a = this.engine;
    return {
      state: a.ctx?.state ?? 'locked',
      music: this.music.playing,
      intense: this.music.intense,
      volumes: { ...a.volumes },
      level: a.running ? a.level() : 0,
      voices: a.voices,
      engineHz: this.engineSound.params.freq,
      rpm: this.engineSound.params.rpm,
      gear: this.engineSound.params.gear,
      squeal: this.engineSound.params.squeal,
      counts: { ...a.counts },
    };
  }
}
