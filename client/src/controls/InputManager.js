import { math } from '@nitro/shared';
import { SLOT_ACTIONS } from '../config/controls.js';

const DEADZONE = 0.15;

// Standard gamepad layout button indices.
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, START: 9 };

/**
 * Merges keyboard, gamepad and touch into one driver input.
 * Only bound keys are captured, and only while driving, so browser shortcuts keep working.
 *
 * Button-like actions (ability, cycle) are reported as "held" plus a latched press,
 * so a tap shorter than one simulation step still reaches the simulation, which
 * reacts on the press edge.
 */
export class InputManager {
  constructor(bindings) {
    this.setBindings(bindings);
    this.downCodes = new Set();
    this.pressed = new Set();
    this.capturing = false;
    this.touch = { throttle: 0, brake: 0, steer: 0, drift: false, nitro: false, ability: false };
    this.pendingSlot = -1;
    this.gamepadButtons = [];
    this.lastDevice = 'keyboard';

    this.onKeyDown = this.onKeyDown.bind(this);
    this.onKeyUp = this.onKeyUp.bind(this);
    this.clear = this.clear.bind(this);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.clear);
  }

  setBindings(bindings) {
    this.bindings = bindings;
    this.codeToAction = new Map();
    for (const [action, codes] of Object.entries(bindings)) {
      for (const code of codes) this.codeToAction.set(code, action);
    }
  }

  /** While capturing, bound keys stop scrolling the page or pressing focused buttons. */
  setCapturing(on) {
    this.capturing = on;
  }

  onKeyDown(e) {
    const action = this.codeToAction.get(e.code);
    if (!action) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return; // leave browser and OS shortcuts alone
    if (this.capturing || action === 'pause') e.preventDefault();
    if (!e.repeat) {
      this.pressed.add(action);
      const slot = SLOT_ACTIONS.indexOf(action);
      if (slot >= 0) this.pendingSlot = slot;
    }
    this.downCodes.add(e.code);
    this.lastDevice = 'keyboard';
  }

  onKeyUp(e) {
    this.downCodes.delete(e.code);
  }

  /** A one-shot press from an on-screen button (touch or mouse). */
  tap(action) {
    this.pressed.add(action);
    this.lastDevice = 'touch';
  }

  /** Selects an ability slot from an on-screen button. */
  selectSlot(index) {
    this.pendingSlot = index;
  }

  /** Releases everything, so no key stays stuck after the window loses focus. */
  clear() {
    this.downCodes.clear();
    this.pressed.clear();
    this.pendingSlot = -1;
    const t = this.touch;
    t.throttle = 0;
    t.brake = 0;
    t.steer = 0;
    t.drift = false;
    t.nitro = false;
    t.ability = false;
  }

  isDown(action) {
    for (const code of this.bindings[action] || []) if (this.downCodes.has(code)) return true;
    return false;
  }

  /** True once per key press. */
  consumePressed(action) {
    if (this.pressed.has(action)) {
      this.pressed.delete(action);
      return true;
    }
    return false;
  }

  readGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const btn = (i) => pad.buttons[i]?.value ?? 0;
      const was = this.gamepadButtons;
      const edge = (i) => btn(i) > 0.5 && !(was[i] > 0.5);
      if (edge(PAD.START)) this.pressed.add('pause');
      if (edge(PAD.Y)) this.pressed.add('recover');
      if (edge(PAD.B)) this.pressed.add('ability');
      if (edge(PAD.LB)) this.pressed.add('cycle');
      this.gamepadButtons = pad.buttons.map((b) => b.value);
      let steer = pad.axes[0] ?? 0;
      steer = Math.abs(steer) < DEADZONE ? 0 : Math.sign(steer) * ((Math.abs(steer) - DEADZONE) / (1 - DEADZONE));
      const state = {
        throttle: btn(PAD.RT) - btn(PAD.LT),
        steer,
        drift: btn(PAD.A) > 0.5,
        nitro: btn(PAD.X) > 0.5 || btn(PAD.RB) > 0.5,
        ability: btn(PAD.B) > 0.5,
        cycle: btn(PAD.LB) > 0.5,
      };
      if (state.throttle !== 0 || state.steer !== 0 || state.drift || state.nitro || state.ability || state.cycle) {
        this.lastDevice = 'gamepad';
      }
      return state;
    }
    return null;
  }

  /** Fills a simulation input from every device. Call once per simulation step. */
  sample(out) {
    const kbThrottle = (this.isDown('accelerate') ? 1 : 0) - (this.isDown('brake') ? 1 : 0);
    const kbSteer = (this.isDown('right') ? 1 : 0) - (this.isDown('left') ? 1 : 0);
    const pad = this.readGamepad();
    const t = this.touch;
    out.throttle = math.clamp(kbThrottle + (pad?.throttle ?? 0) + t.throttle - t.brake, -1, 1);
    out.steer = math.clamp(kbSteer + (pad?.steer ?? 0) + t.steer, -1, 1);
    out.handbrake = this.isDown('drift') || !!pad?.drift || t.drift;
    out.nitro = this.isDown('nitro') || !!pad?.nitro || t.nitro;
    out.recover = this.consumePressed('recover');
    // A latched press counts even when the button was already released again.
    const abilityTap = this.consumePressed('ability');
    const cycleTap = this.consumePressed('cycle');
    out.ability = abilityTap || this.isDown('ability') || !!pad?.ability || t.ability;
    out.cycle = cycleTap || this.isDown('cycle') || !!pad?.cycle;
    out.slot = this.pendingSlot;
    this.pendingSlot = -1;
    for (const a of SLOT_ACTIONS) this.pressed.delete(a);
    return out;
  }

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('visibilitychange', this.clear);
  }
}
