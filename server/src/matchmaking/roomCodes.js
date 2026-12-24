import { randomRoomCode } from '@nitro/shared';

/**
 * A private room code no open room uses. `findRoom(code)` resolves to the room with
 * that id, or a falsy value. With 32^5 codes a clash is rare; a few tries settle it.
 */
export async function uniqueRoomCode(findRoom, rng = Math.random, tries = 8) {
  for (let i = 0; i < tries; i++) {
    const code = randomRoomCode(rng);
    if (!(await findRoom(code))) return code;
  }
  throw new Error('Could not find a free room code.');
}
