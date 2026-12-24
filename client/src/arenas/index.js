import { ArenaView } from './ArenaView.js';
import { VolcanoView } from './VolcanoView.js';

// The view class for each arena; any other arena is drawn by the Neon Circuit view.
const VIEWS = { 'volcano-core': VolcanoView };

export function createArenaView(arena, gameRenderer) {
  const View = VIEWS[arena.id] || ArenaView;
  return new View(arena, gameRenderer);
}
