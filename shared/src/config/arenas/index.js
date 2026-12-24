import { NEON_CIRCUIT } from './neonCircuit.js';
import { VOLCANO_CORE } from './volcanoCore.js';

// Every arena, in the order the title screen offers them.
export const ARENA_LIST = Object.freeze([NEON_CIRCUIT, VOLCANO_CORE]);
export const ARENAS = Object.freeze(Object.fromEntries(ARENA_LIST.map((a) => [a.id, a])));
export const ARENA_IDS = Object.freeze(ARENA_LIST.map((a) => a.id));
export const DEFAULT_ARENA_ID = NEON_CIRCUIT.id;

/** A known arena id, or the default for anything else (saved settings, room options). */
export function sanitizeArenaId(id) {
  return typeof id === 'string' && Object.hasOwn(ARENAS, id) ? id : DEFAULT_ARENA_ID;
}

export function getArena(id) {
  return ARENAS[sanitizeArenaId(id)];
}
