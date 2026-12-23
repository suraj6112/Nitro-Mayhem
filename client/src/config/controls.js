// Keyboard bindings use KeyboardEvent.code, so they follow physical key positions
// on any keyboard layout.
//
// Drift is on Space, not Ctrl: holding Ctrl while pressing W would close the
// browser tab (Ctrl+W), and browsers do not let a page block that shortcut.

export const DEFAULT_KEY_BINDINGS = Object.freeze({
  accelerate: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  drift: ['Space'],
  nitro: ['ShiftLeft', 'ShiftRight'],
  ability: ['KeyE', 'Enter', 'NumpadEnter'],
  cycle: ['KeyQ'],
  slot1: ['Digit1', 'Numpad1'],
  slot2: ['Digit2', 'Numpad2'],
  slot3: ['Digit3', 'Numpad3'],
  recover: ['KeyR'],
  pause: ['KeyP', 'Escape'],
  mute: ['KeyM'],
});

/** Keys that pick an ability slot directly, in slot order. */
export const SLOT_ACTIONS = ['slot1', 'slot2', 'slot3'];

/** Short key labels for the HUD. */
export const KEY_HINTS = Object.freeze({
  ability: 'E',
  cycle: 'Q',
  slots: ['1', '2', '3'],
  padAbility: 'B',
  padCycle: 'LB',
});

/** Labels shown in the controls help. */
export const CONTROL_HELP = [
  { action: 'Drive', keys: 'W A S D / Arrows' },
  { action: 'Drift', keys: 'Space + steer' },
  { action: 'Nitro', keys: 'Shift' },
  { action: 'Use ability', keys: 'E' },
  { action: 'Next ability', keys: 'Q' },
  { action: 'Pick ability', keys: '1 / 2 / 3' },
  { action: 'Recover', keys: 'R' },
  { action: 'Pause', keys: 'P / Esc' },
  { action: 'Mute', keys: 'M' },
];

export const GAMEPAD_HELP = [
  { action: 'Throttle / Brake', keys: 'RT / LT' },
  { action: 'Steer', keys: 'Left stick' },
  { action: 'Drift', keys: 'A' },
  { action: 'Nitro', keys: 'X or RB' },
  { action: 'Use ability', keys: 'B' },
  { action: 'Next ability', keys: 'LB' },
  { action: 'Recover', keys: 'Y' },
  { action: 'Pause', keys: 'Start' },
];
