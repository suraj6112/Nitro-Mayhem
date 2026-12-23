// Match modes. Phase 2 ships the offline Bot Battle (free for all against seven bots)
// and the no-rules Free Drive practice mode.

export const MATCH_MODES = Object.freeze({
  botBattle: {
    id: 'botBattle',
    name: 'Bot Battle',
    duration: 180,
    countdown: 3,
    bots: 7,
    // The final seconds are announced on the HUD.
    finalCountdown: 10,
  },
  freeDrive: {
    id: 'freeDrive',
    name: 'Free Drive',
    duration: 0,
    countdown: 0,
    bots: 0,
    finalCountdown: 0,
  },
});
