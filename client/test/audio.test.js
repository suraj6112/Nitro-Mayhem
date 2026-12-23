import { describe, expect, it } from 'vitest';
import {
  GEAR_SPEEDS, distanceGain, engineParams, engineRpm, gearOf, squealLevel, stereoPan,
} from '../src/audio/engineModel.js';
import { SONGS, STINGERS, chordTones, layersFor, midi, mtof } from '../src/audio/songs.js';
import { RECIPE_NAMES } from '../src/audio/recipes.js';

describe('engine sound model', () => {
  it('shifts up through the gears as speed rises', () => {
    let last = -1;
    for (let s = 0; s <= 38; s += 0.5) {
      const g = gearOf(s);
      expect(g).toBeGreaterThanOrEqual(last);
      last = g;
    }
    expect(gearOf(0)).toBe(0);
    expect(gearOf(26)).toBeGreaterThanOrEqual(4);
    expect(gearOf(-20)).toBe(gearOf(20));
  });

  it('revs up within a gear and drops at each upshift', () => {
    for (let g = 1; g < GEAR_SPEEDS.length - 2; g++) {
      const below = engineRpm(GEAR_SPEEDS[g] - 0.05, 1, true);
      const above = engineRpm(GEAR_SPEEDS[g] + 0.05, 1, true);
      expect(above).toBeLessThan(below - 0.3);
      expect(engineRpm(GEAR_SPEEDS[g + 1] - 1, 1, true)).toBeGreaterThan(above);
    }
  });

  it('idles low, revs on the throttle at a standstill, and revs freely in the air', () => {
    const idle = engineRpm(0, 0, true);
    expect(idle).toBeLessThan(0.2);
    expect(engineRpm(0, 1, true)).toBeGreaterThan(idle + 0.25);
    expect(engineRpm(10, 1, false)).toBeGreaterThan(engineRpm(10, 1, true));
    for (const s of [0, 5, 13, 22, 31, 39]) {
      const rpm = engineRpm(s, 1, true);
      expect(rpm).toBeGreaterThan(0);
      expect(rpm).toBeLessThanOrEqual(1);
    }
  });

  it('gives a higher, brighter, louder note with throttle and nitro', () => {
    const coast = engineParams({ speed: 15, throttle: 0 });
    const full = engineParams({ speed: 15, throttle: 1 });
    const nitro = engineParams({ speed: 15, throttle: 1, boosting: true });
    expect(full.cutoff).toBeGreaterThan(coast.cutoff);
    expect(full.gain).toBeGreaterThan(coast.gain);
    expect(nitro.freq).toBeGreaterThan(full.freq);
    expect(nitro.cutoff).toBeGreaterThan(full.cutoff);
    // Pitch stays in a kart-engine range.
    expect(coast.freq).toBeGreaterThan(40);
    expect(nitro.freq).toBeLessThan(230);
  });

  it('squeals only when sliding on the ground at speed', () => {
    expect(squealLevel({ drifting: true, slip: 0.5, speed: 20, grounded: true })).toBeGreaterThan(0.5);
    expect(squealLevel({ drifting: false, slip: 0.05, speed: 20, grounded: true })).toBe(0);
    expect(squealLevel({ drifting: true, slip: 0.5, speed: 2, grounded: true })).toBe(0);
    expect(squealLevel({ drifting: true, slip: 0.5, speed: 20, grounded: false })).toBe(0);
  });

  it('fades with distance and pans to the correct side', () => {
    expect(distanceGain(0)).toBe(1);
    expect(distanceGain(14)).toBeCloseTo(0.5);
    expect(distanceGain(60)).toBeLessThan(0.06);
    // Listener's right is +X: a sound at +X pans right, at -X pans left, straight ahead is centred.
    expect(stereoPan(10, 0, 1, 0)).toBeGreaterThan(0.5);
    expect(stereoPan(-10, 0, 1, 0)).toBeLessThan(-0.5);
    expect(stereoPan(0, -10, 1, 0)).toBeCloseTo(0);
    expect(Math.abs(stereoPan(100, 0, 1, 0))).toBeLessThanOrEqual(0.75);
  });
});

describe('music', () => {
  it('converts note names to pitch', () => {
    expect(midi('A4')).toBe(69);
    expect(midi('C4')).toBe(60);
    expect(midi('Bb1')).toBe(34);
    expect(midi('C#5')).toBe(73);
    expect(mtof(69)).toBeCloseTo(440);
    expect(mtof(81)).toBeCloseTo(880);
    expect(() => midi('H2')).toThrow();
  });

  it('builds minor and major chords', () => {
    expect(chordTones(['A2', 'm']).slice(0, 3)).toEqual([45, 48, 52]);
    expect(chordTones(['C3', 'M']).slice(0, 3)).toEqual([48, 52, 55]);
    expect(chordTones(['C3', 'M'])[3]).toBe(60);
  });

  for (const song of Object.values(SONGS)) {
    it(`"${song.title}" has well-formed bars, patterns and melody`, () => {
      expect(song.bpm).toBeGreaterThan(60);
      expect(song.chords).toHaveLength(8);
      expect(song.lead).toHaveLength(8);
      for (const pattern of Object.values(song.drums)) expect(pattern).toMatch(/^[x.]{16}$/);
      expect(song.bass).toHaveLength(16);
      expect(song.arp).toHaveLength(16);
      for (const i of song.arp) expect(i).toBeLessThan(6);
      for (const bar of song.lead) {
        let end = 0;
        for (const [step, name, len] of bar) {
          // Notes start in order inside the bar, do not overlap, and stay in a singable range.
          expect(step).toBeGreaterThanOrEqual(end);
          end = step + len;
          expect(end).toBeLessThanOrEqual(16);
          expect(midi(name)).toBeGreaterThanOrEqual(midi('G4'));
          expect(midi(name)).toBeLessThanOrEqual(midi('D6'));
        }
      }
      // Every section has a beat or a bass line, and the lead appears somewhere.
      for (let bar = 0; bar < 32; bar += 8) {
        const layers = layersFor(song, bar);
        expect(layers.includes('kick') || layers.includes('bass')).toBe(true);
      }
      expect(song.sections.some((s) => s.includes('lead'))).toBe(true);
      expect(layersFor(song, 0, true)).toContain('hatFast');
    });
  }

  it('has a victory and a defeat tune', () => {
    for (const s of Object.values(STINGERS)) {
      expect(s.lead.length).toBeGreaterThan(2);
      for (const [, name] of s.lead) expect(() => midi(name)).not.toThrow();
    }
  });
});

describe('sound list', () => {
  it('has a sound for every ability and every event the game maps', () => {
    const abilities = ['plasmaOrb', 'shockwave', 'magneticPulse', 'gravityFlip', 'nitroRam', 'electricTrail', 'phaseShift', 'energyShield'];
    const events = [
      'impact', 'ram', 'land', 'boostPad', 'gate', 'nitro', 'driftTier', 'driftBoost', 'comboBroken', 'barrier', 'nearMiss',
      'respawn', 'pickupEnergy', 'pickupAbility', 'abilityDenied', 'hitConfirm', 'takedown', 'damage', 'explosion',
      'shieldHit', 'shieldBreak', 'zap', 'orbBurst', 'orbFizzle', 'countdown', 'go', 'finalTick', 'uiHover', 'uiClick', 'uiBack',
      'crowd',
    ];
    for (const name of [...abilities, ...events]) expect(RECIPE_NAMES).toContain(name);
  });
});
