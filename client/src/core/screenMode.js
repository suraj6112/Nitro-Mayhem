// Phones and tablets play in fullscreen landscape. These helpers ask the browser for
// both, and remember when the device cannot do it (iPhone Safari has no fullscreen for
// pages, and an embedding page may forbid it), so the game never waits on a request
// that cannot succeed: it then only asks the player to turn the device sideways.

const listeners = new Set();
let refused = false;
// A request is on its way: the switch takes a moment, and nothing should nag meanwhile.
let pending = false;

const matches = (query) => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches;
const notify = () => {
  for (const fn of listeners) fn();
};

/** A phone or tablet: touch is the main input and nothing can hover. Laptops with a
 *  touch screen still have a mouse or trackpad, so they do not count. */
export function isHandheld() {
  return matches('(hover: none) and (pointer: coarse)');
}

/** Whether a fullscreen request can work here. */
export function canFullscreen() {
  if (refused || typeof document === 'undefined') return false;
  return !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
}

export function isFullscreen() {
  if (typeof document === 'undefined') return false;
  return !!(document.fullscreenElement || document.webkitFullscreenElement) || matches('(display-mode: fullscreen)');
}

export function isFullscreenPending() {
  return pending;
}

export function isPortrait() {
  return typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
}

function lockLandscape() {
  try {
    const locking = screen.orientation?.lock?.('landscape');
    locking?.catch?.(() => {});
  } catch {
    // Orientation lock is not supported here: the rotate prompt covers it.
  }
}

/**
 * Fullscreen, then landscape. Call it from a tap: browsers only allow it then.
 * Resolves to whether the page is now fullscreen; never throws.
 */
export function enterPlayMode() {
  if (!isHandheld()) return Promise.resolve(false);
  if (isFullscreen() || !canFullscreen()) {
    lockLandscape();
    return Promise.resolve(isFullscreen());
  }
  const el = document.documentElement;
  const request = el.requestFullscreen ?? el.webkitRequestFullscreen;
  const settle = (ok) => {
    pending = false;
    if (!ok) refused = true;
    else lockLandscape();
    notify();
    return ok;
  };
  if (!request) return Promise.resolve(settle(false));
  let result;
  try {
    result = request.call(el, { navigationUI: 'hide' });
  } catch {
    return Promise.resolve(settle(false));
  }
  pending = true;
  notify();
  return Promise.resolve(result).then(() => settle(true), () => settle(false));
}

/** Calls fn whenever size, orientation or fullscreen changes. Returns an unsubscribe. */
export function onScreenModeChange(fn) {
  const events = ['resize', 'orientationchange'];
  const docEvents = ['fullscreenchange', 'webkitfullscreenchange'];
  for (const e of events) window.addEventListener(e, fn);
  for (const e of docEvents) document.addEventListener(e, fn);
  listeners.add(fn);
  return () => {
    for (const e of events) window.removeEventListener(e, fn);
    for (const e of docEvents) document.removeEventListener(e, fn);
    listeners.delete(fn);
  };
}
