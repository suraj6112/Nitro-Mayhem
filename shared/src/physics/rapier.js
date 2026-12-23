import RAPIER from '@dimforge/rapier3d-compat';

let ready = null;

/** Loads the Rapier WebAssembly module once and returns the Rapier namespace. */
export function loadRapier() {
  if (!ready) {
    ready = RAPIER.init().then(() => RAPIER);
  }
  return ready;
}
