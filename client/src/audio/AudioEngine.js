import { distanceGain, stereoPan } from './engineModel.js';
import { RECIPES } from './recipes.js';

// Most one-shots that may play at once. Further ones are dropped, quietest first in practice,
// because far-away sounds are skipped before they ever reach this limit.
const MAX_VOICES = 28;
// Positional sounds quieter than this are not worth the nodes.
const MIN_GAIN = 0.03;

/**
 * The Web Audio graph: one AudioContext, a music bus and an effects bus into a
 * master gain, a gentle compressor and the speakers. Everything is synthesized in
 * code (see recipes.js and Music.js), so there are no audio files to load.
 *
 * Browsers only allow audio after a user gesture, so the context is created on the
 * first click, tap or key press (unlock). Until then every call is a no-op.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.volumes = { music: 0.6, sfx: 0.8, muted: false };
    this.paused = false;
    this.voices = 0;
    this.counts = Object.create(null);
    this.listener = { x: 0, z: 0, rightX: 1, rightZ: 0 };
    this.levelBuffer = null;
    this.onReady = null;
  }

  get running() {
    return this.ctx?.state === 'running';
  }

  /** Creates or resumes the context. Call from a user gesture. */
  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor({ latencyHint: 'interactive' });
      } catch {
        return;
      }
      this.build();
      this.onReady?.();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {});
  }

  build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 10;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.2;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.levelBuffer = new Float32Array(this.analyser.fftSize);
    this.master.connect(this.compressor);
    this.compressor.connect(ctx.destination);
    this.compressor.connect(this.analyser);

    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);

    // Two seconds of white noise, shared by every noisy sound. One-shots start at a random
    // point in the first half, so the longest (about 1.2 s) never runs off the end.
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      data[i] = (seed / 0xffffffff) * 2 - 1;
    }
    this.applyVolumes(true);
  }

  setVolumes({ music, sfx, muted }) {
    this.volumes = { music, sfx, muted };
    this.applyVolumes();
  }

  setPaused(paused) {
    this.paused = paused;
    this.applyVolumes();
  }

  /** Stops all audio processing while the tab is hidden; resumes when it comes back. */
  setHidden(hidden) {
    if (!this.ctx) return;
    if (hidden) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  applyVolumes(immediate = false) {
    if (!this.ctx) return;
    const v = this.volumes;
    const t = this.ctx.currentTime;
    const set = (param, value) => {
      if (immediate) param.value = value;
      else param.setTargetAtTime(value, t, 0.05);
    };
    set(this.master.gain, v.muted ? 0 : 1);
    // Squared so the sliders feel even to the ear.
    set(this.musicBus.gain, v.music * v.music * (this.paused ? 0.45 : 1));
    set(this.sfxBus.gain, v.sfx * v.sfx * (this.paused ? 0.35 : 1));
  }

  /** Where the camera is and which way is its right, for panning and distance. */
  setListener(x, z, rightX, rightZ) {
    const l = this.listener;
    l.x = x;
    l.z = z;
    l.rightX = rightX;
    l.rightZ = rightZ;
  }

  /**
   * Plays a synthesized one-shot. `pos` makes it positional (quieter with distance,
   * panned left or right); without it the sound is centred, as for the HUD.
   */
  play(name, { pos = null, volume = 1, ...params } = {}) {
    if (!this.running) return false;
    const recipe = RECIPES[name];
    if (!recipe) return false;
    let gain = volume;
    let pan = 0;
    if (pos) {
      const dx = pos.x - this.listener.x;
      const dz = pos.z - this.listener.z;
      gain *= distanceGain(Math.hypot(dx, dz));
      pan = stereoPan(dx, dz, this.listener.rightX, this.listener.rightZ);
    }
    if (gain < MIN_GAIN || this.voices >= MAX_VOICES) return false;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = gain;
    let tail = out;
    if (pan !== 0 && ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      out.connect(panner);
      tail = panner;
    }
    tail.connect(this.sfxBus);
    const duration = recipe(this, out, ctx.currentTime + 0.005, params);
    this.voices++;
    this.counts[name] = (this.counts[name] || 0) + 1;
    setTimeout(() => {
      this.voices--;
      out.disconnect();
      if (tail !== out) tail.disconnect();
    }, (duration + 0.2) * 1000);
    return true;
  }

  // ------------------------------------------------------------ building blocks

  osc(type, freq) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    return o;
  }

  noiseSource(loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    return s;
  }

  filter(type, freq, q = 1) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  gain(value = 0) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    return g;
  }

  /** Attack-decay envelope on a gain parameter. */
  envelope(param, t, attack, peak, decay, floor = 0.0001) {
    param.setValueAtTime(floor, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(floor, t + attack + decay);
  }

  /** RMS level of everything leaving the speakers right now (0 = silence). */
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuffer);
    let sum = 0;
    for (let i = 0; i < this.levelBuffer.length; i++) sum += this.levelBuffer[i] * this.levelBuffer[i];
    return Math.sqrt(sum / this.levelBuffer.length);
  }
}
