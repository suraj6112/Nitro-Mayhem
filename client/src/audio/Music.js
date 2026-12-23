import { STINGERS, SONGS, chordTones, layersFor, midi, mtof } from './songs.js';

// Notes are scheduled this far ahead of the audio clock, from a timer every 25 ms,
// so timing stays tight even when a frame runs long.
const LOOKAHEAD = 0.14;
const TICK_MS = 25;

/**
 * A small synthesizer and step sequencer that plays the songs in songs.js:
 * drums, bass, a chord pad (ducked by the kick), an arpeggio and a lead with an echo.
 */
export class Music {
  constructor(engine) {
    this.a = engine;
    this.song = null;
    this.wanted = null;
    this.intense = false;
    this.timer = null;
    this.trackGain = null;
  }

  get playing() {
    return this.song?.id ?? null;
  }

  build() {
    const a = this.a;
    const ctx = a.ctx;
    // The synth voices are written quiet; this brings the music up to sit with the effects.
    this.out = a.gain(2.6);
    this.out.connect(a.musicBus);
    // Echo for the arpeggio and lead.
    this.delay = ctx.createDelay(1.5);
    this.feedback = a.gain(0.32);
    const tone = a.filter('lowpass', 2600);
    this.send = a.gain(1);
    this.send.connect(this.delay);
    this.delay.connect(tone);
    tone.connect(this.feedback).connect(this.delay);
    const wet = a.gain(0.55);
    tone.connect(wet).connect(this.out);
  }

  /** Switches to a song by id (or null for silence). Safe to call every frame. */
  play(id) {
    this.wanted = id;
    if (!this.a.running) return;
    if (!this.out) this.build();
    if (this.song?.id === id) return;
    const t = this.a.ctx.currentTime;
    if (this.trackGain) {
      const old = this.trackGain;
      old.gain.setTargetAtTime(0, t, 0.25);
      setTimeout(() => old.disconnect(), 2000);
      this.trackGain = null;
    }
    this.song = id ? SONGS[id] : null;
    if (!this.song) {
      this.stopTimer();
      return;
    }
    this.trackGain = this.a.gain(0);
    this.trackGain.gain.setTargetAtTime(1, t, 0.4);
    this.trackGain.connect(this.out);
    // Bass and pad go through a bus the kick ducks, for that pumping feel.
    this.groove = this.a.gain(1);
    this.groove.connect(this.trackGain);
    this.delay.delayTime.setValueAtTime((60 / this.song.bpm) * 0.75, t);
    this.step = 0;
    this.bar = 0;
    this.nextTime = t + 0.12;
    if (!this.timer) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stopTimer() {
    clearInterval(this.timer);
    this.timer = null;
  }

  setIntense(on) {
    this.intense = on;
  }

  tick() {
    const ctx = this.a.ctx;
    if (!this.song || ctx.state !== 'running') return;
    const stepLength = 60 / this.song.bpm / 4;
    // After a long stall (a hidden tab resumed), skip ahead instead of bursting notes.
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.schedule(this.step, this.bar, this.nextTime, stepLength);
      this.nextTime += stepLength;
      this.step++;
      if (this.step === 16) {
        this.step = 0;
        this.bar++;
      }
    }
  }

  schedule(step, bar, t, stepLength) {
    const song = this.song;
    const layers = layersFor(song, bar, this.intense);
    const has = (name) => layers.includes(name);
    const chord = song.chords[bar % song.chords.length];
    const tones = chordTones(chord);
    const d = song.drums;
    if (has('kick') && d.kick[step] === 'x') this.kick(t);
    if (has('snare') && d.snare[step] === 'x') this.snare(t);
    if (has('hat') && d.hat[step] === 'x') this.hat(t, 0.075, step % 8 === 6 ? 0.16 : 0.04);
    if (has('hatFast') && d.hatFast[step] === 'x') this.hat(t, 0.035, 0.03);
    const b = song.bass[step];
    if (has('bass') && b !== null) this.bass(t, tones[0] + b, stepLength * 1.7);
    if (has('pad') && step === 0) this.pad(t, tones.slice(0, 3).map((n) => n + 12), stepLength * 16);
    if (has('arp')) this.arp(t, tones[song.arp[step]] + song.arpOctave - 12);
    if (has('lead')) {
      for (const [s, name, len] of song.lead[bar % song.lead.length]) {
        if (s === step) this.lead(t, midi(name), len * stepLength);
      }
    }
  }

  // ------------------------------------------------------------------ voices

  kick(t, dest = this.trackGain) {
    const a = this.a;
    const o = a.osc('sine', 150);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.11);
    const g = a.gain();
    a.envelope(g.gain, t, 0.002, 0.55, 0.3);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + 0.35);
    if (this.groove && dest === this.trackGain) {
      this.groove.gain.setValueAtTime(0.45, t);
      this.groove.gain.setTargetAtTime(1, t + 0.02, 0.08);
    }
  }

  snare(t, dest = this.trackGain) {
    const a = this.a;
    const n = a.noiseSource();
    const f = a.filter('bandpass', 1900, 0.8);
    const g = a.gain();
    a.envelope(g.gain, t, 0.002, 0.22, 0.16);
    n.connect(f).connect(g).connect(dest);
    n.start(t, Math.random() * 0.5);
    n.stop(t + 0.2);
    const o = a.osc('triangle', 190);
    const og = a.gain();
    a.envelope(og.gain, t, 0.002, 0.14, 0.08);
    o.connect(og).connect(dest);
    o.start(t);
    o.stop(t + 0.12);
  }

  hat(t, peak, decay) {
    const a = this.a;
    const n = a.noiseSource();
    const f = a.filter('highpass', 7500);
    const g = a.gain();
    a.envelope(g.gain, t, 0.001, peak, decay);
    n.connect(f).connect(g).connect(this.trackGain);
    n.start(t, Math.random() * 0.5);
    n.stop(t + decay + 0.02);
  }

  bass(t, note, length) {
    const a = this.a;
    const o = a.osc('sawtooth', mtof(note));
    const f = a.filter('lowpass', 260, 4);
    f.frequency.setValueAtTime(260, t);
    f.frequency.linearRampToValueAtTime(1100, t + 0.02);
    f.frequency.exponentialRampToValueAtTime(320, t + length);
    const g = a.gain();
    a.envelope(g.gain, t, 0.005, 0.13, length);
    o.connect(f).connect(g).connect(this.groove);
    o.start(t);
    o.stop(t + length + 0.05);
  }

  pad(t, notes, length, dest = this.groove, peak = 0.022) {
    const a = this.a;
    const f = a.filter('lowpass', 1300, 0.7);
    const g = a.gain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.45);
    g.gain.setValueAtTime(peak, t + length - 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + length);
    f.connect(g).connect(dest);
    for (const note of notes) {
      for (const detune of [-9, 9]) {
        const o = a.osc('sawtooth', mtof(note));
        o.detune.value = detune;
        o.connect(f);
        o.start(t);
        o.stop(t + length + 0.05);
      }
    }
  }

  arp(t, note) {
    const a = this.a;
    const o = a.osc('square', mtof(note));
    const f = a.filter('lowpass', 2400);
    const g = a.gain();
    a.envelope(g.gain, t, 0.003, 0.028, 0.11);
    o.connect(f).connect(g);
    g.connect(this.trackGain);
    g.connect(this.send);
    o.start(t);
    o.stop(t + 0.15);
  }

  lead(t, note, length, dest = this.trackGain, peak = 0.05) {
    const a = this.a;
    const o = a.osc('triangle', mtof(note));
    const o2 = a.osc('square', mtof(note));
    o2.detune.value = 6;
    const vib = a.osc('sine', 5.5);
    const depth = a.gain(7);
    vib.connect(depth);
    depth.connect(o.detune);
    depth.connect(o2.detune);
    const f = a.filter('lowpass', 3000);
    const mix = a.gain(0.35);
    o2.connect(mix).connect(f);
    o.connect(f);
    const g = a.gain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.015);
    g.gain.setValueAtTime(peak * 0.8, t + Math.max(0.03, length - 0.04));
    g.gain.exponentialRampToValueAtTime(0.0001, t + length + 0.12);
    f.connect(g);
    g.connect(dest);
    g.connect(this.send);
    for (const node of [o, o2, vib]) {
      node.start(t);
      node.stop(t + length + 0.15);
    }
  }

  /** Plays a short end-of-match tune over a faded-out track. */
  stinger(id) {
    if (!this.a.running) return false;
    if (!this.out) this.build();
    this.play(null);
    const s = STINGERS[id];
    const t = this.a.ctx.currentTime + 0.05;
    const dest = this.a.gain(1);
    dest.connect(this.out);
    for (const [at, name, len] of s.lead) this.lead(t + at, midi(name), len, dest, 0.08);
    this.pad(t + s.chord.at, s.chord.notes.map(midi), s.chord.length, dest, 0.03);
    for (const [at, kind] of s.drums) this[kind](t + at, dest);
    setTimeout(() => dest.disconnect(), 4000);
    this.a.counts[`stinger:${id}`] = (this.a.counts[`stinger:${id}`] || 0) + 1;
    return true;
  }
}
