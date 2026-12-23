import { distanceGain, engineParams, squealLevel, stereoPan } from './engineModel.js';

// Nearby bots get a simpler engine voice of their own.
const BOT_VOICES = 3;
const BOT_RANGE = 45;
const SMOOTH = 0.035;

function softClipCurve() {
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = (i / 255) * 2 - 1;
    curve[i] = Math.tanh(x * 1.8) / Math.tanh(1.8);
  }
  return curve;
}

/**
 * Continuous driving sounds: the player's engine (three detuned oscillators through a
 * soft clipper and a throttle-controlled filter), tyre squeal, the nitro roar, and the
 * engines of the three nearest bots, panned to where they are.
 */
export class EngineSound {
  constructor(engine) {
    this.a = engine;
    this.built = false;
    this.gear = 0;
    this.shiftDip = 0;
    this.botVoices = [];
    this.params = { freq: 0, rpm: 0, gear: 0, squeal: 0 };
  }

  build() {
    const a = this.a;
    const ctx = a.ctx;
    this.out = a.gain(0);
    this.out.connect(a.sfxBus);

    // --- player engine
    this.o1 = a.osc('sawtooth', 60);
    this.o2 = a.osc('square', 30);
    this.o3 = a.osc('sawtooth', 60);
    this.o3.detune.value = 11;
    const mix = a.gain(0.3);
    for (const o of [this.o1, this.o2, this.o3]) o.connect(mix);
    const shaper = ctx.createWaveShaper();
    shaper.curve = softClipCurve();
    this.lp = a.filter('lowpass', 800, 1.4);
    this.engineGain = a.gain(0);
    mix.connect(shaper).connect(this.lp).connect(this.engineGain).connect(this.out);
    // A slow wobble keeps the idle from sounding like a test tone.
    this.wobble = a.osc('sine', 7);
    const wobbleDepth = a.gain(14);
    this.wobble.connect(wobbleDepth);
    wobbleDepth.connect(this.o1.detune);
    wobbleDepth.connect(this.o3.detune);

    // --- tyre squeal: narrow band of noise with a little warble
    this.squeal = a.noiseSource(true);
    this.squealFilter = a.filter('bandpass', 2300, 9);
    this.squealGain = a.gain(0);
    this.squeal.connect(this.squealFilter).connect(this.squealGain).connect(this.out);
    this.warble = a.osc('sine', 5.5);
    const warbleDepth = a.gain(260);
    this.warble.connect(warbleDepth).connect(this.squealFilter.frequency);

    // --- nitro roar
    this.roar = a.noiseSource(true);
    this.roarFilter = a.filter('bandpass', 520, 0.8);
    this.roarGain = a.gain(0);
    this.roar.connect(this.roarFilter).connect(this.roarGain).connect(this.out);

    const t = ctx.currentTime;
    for (const node of [this.o1, this.o2, this.o3, this.wobble, this.warble]) node.start(t);
    this.squeal.start(t, 0.3);
    this.roar.start(t, 0.9);

    // --- bot engines
    for (let i = 0; i < BOT_VOICES; i++) {
      const osc = a.osc('sawtooth', 60);
      osc.detune.value = (i - 1) * 17;
      const lp = a.filter('lowpass', 700, 1);
      const gain = a.gain(0);
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      osc.connect(lp).connect(gain);
      if (pan) gain.connect(pan).connect(this.out);
      else gain.connect(this.out);
      osc.start(t);
      this.botVoices.push({ osc, lp, gain, pan });
    }
    this.built = true;
  }

  /**
   * `state.active` is false off the track (menus, pause, while wrecked), which fades
   * every voice out. `bots` lists other karts as { x, z, speed }.
   */
  update(state) {
    const a = this.a;
    if (!a.running) return;
    if (!this.built) this.build();
    const t = a.ctx.currentTime;
    const set = (param, value, k = SMOOTH) => param.setTargetAtTime(value, t, k);

    set(this.out.gain, state.active ? 1 : 0, state.active ? 0.08 : 0.12);
    if (!state.active) return;

    const p = engineParams(state);
    // A short dip in volume at each upshift sells the gear change.
    if (p.gear > this.gear) this.shiftDip = 0.09;
    this.gear = p.gear;
    this.shiftDip = Math.max(0, this.shiftDip - state.dt);
    const dip = this.shiftDip > 0 ? 0.45 : 1;
    set(this.o1.frequency, p.freq);
    set(this.o3.frequency, p.freq);
    set(this.o2.frequency, p.freq * 0.5);
    set(this.lp.frequency, p.cutoff);
    set(this.engineGain.gain, p.gain * 0.8 * dip, this.shiftDip > 0 ? 0.015 : SMOOTH);

    const squeal = squealLevel(state);
    set(this.squealGain.gain, squeal * 0.16, 0.05);
    set(this.squealFilter.frequency, 2000 + Math.min(1, Math.abs(state.speed) / 30) * 900, 0.1);
    set(this.roarGain.gain, state.boosting ? 0.2 : 0, 0.08);
    set(this.roarFilter.frequency, 400 + p.rpm * 900, 0.1);
    this.params.freq = p.freq;
    this.params.rpm = p.rpm;
    this.params.gear = p.gear;
    this.params.squeal = squeal;

    // Nearest bots get the bot voices; the rest fall silent.
    const l = a.listener;
    const near = state.bots
      .map((b) => ({ b, d: Math.hypot(b.x - l.x, b.z - l.z) }))
      .filter((n) => n.d < BOT_RANGE)
      .sort((x, y) => x.d - y.d);
    this.botVoices.forEach((voice, i) => {
      const n = near[i];
      if (!n) {
        set(voice.gain.gain, 0, 0.1);
        return;
      }
      const bp = engineParams({ speed: n.b.speed, throttle: 0.8, grounded: n.b.grounded, boosting: n.b.boosting });
      set(voice.osc.frequency, bp.freq * 1.04);
      set(voice.lp.frequency, bp.cutoff * 0.6);
      set(voice.gain.gain, bp.gain * 0.7 * distanceGain(n.d, 10), 0.08);
      if (voice.pan) set(voice.pan.pan, stereoPan(n.b.x - l.x, n.b.z - l.z, l.rightX, l.rightZ), 0.08);
    });
  }
}
