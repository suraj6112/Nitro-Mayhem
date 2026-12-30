// The graphics preset in use, for code that builds materials outside the renderer
// (kart paint). The renderer sets it; materials with `userData.applyQuality` are told
// whenever it changes.

let current = null;

export function setQuality(preset) {
  current = preset;
}

/** The current graphics preset, or null before the renderer starts. */
export function getQuality() {
  return current;
}
