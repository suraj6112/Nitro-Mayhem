// Progression balance: levels, match rewards, missions and achievements.
//
// Only finished Bot Battles earn anything. Every finished match pays for taking part,
// so a player who never wins still levels up; takedowns, assists, damage, drifting and a
// high finish pay more, and harder bots multiply the lot.

export const LEVELS = Object.freeze({
  max: 50,
  // XP needed to go from level n to n + 1: base + perLevel * (n - 1).
  base: 300,
  perLevel: 60,
});

export const MATCH_REWARDS = Object.freeze({
  xp: {
    finish: 100,
    elimination: 25,
    assist: 10,
    // 1 XP per this much damage, and per this many drift points, each with a cap.
    damagePer: 10,
    damageCap: 60,
    driftPer: 100,
    driftCap: 50,
    // By finishing position: 1st, 2nd, 3rd, 4th, then everyone else.
    placement: [120, 80, 50, 30, 15],
  },
  coins: {
    finish: 20,
    elimination: 5,
    assist: 2,
    placement: [40, 25, 15, 8, 5],
  },
  difficulty: { easy: 0.75, normal: 1, hard: 1.35 },
});

// A drift of this tier counts as a level-3 drift. A landing after this much air is big air,
// the same threshold as the BIG AIR toast (the skyway ramp gives about 1 s).
export const TRACKING = Object.freeze({ topDriftTier: 3, bigAirSeconds: 0.85 });

// Stats a match report carries. Missions add them up; the profile keeps lifetime totals.
export const MATCH_STATS = Object.freeze([
  'matches', 'wins', 'top3', 'eliminations', 'assists', 'deaths', 'damage', 'driftPoints',
  'abilitiesUsed', 'tier3Drifts', 'bigAirs', 'capsules', 'pods', 'nearMisses', 'gates',
  'hardWins', 'flawlessWins', 'tripleStreaks', 'playTime',
]);

// Three daily missions are drawn from this pool each day, and three weekly challenges
// from the weekly pool each week. Progress is the sum of a stat over finished matches.
export const DAILY_MISSIONS = Object.freeze([
  { id: 'd-play', stat: 'matches', target: 3, text: 'Play 3 Bot Battles', xp: 120, coins: 50 },
  { id: 'd-takedowns', stat: 'eliminations', target: 6, text: 'Get 6 takedowns', xp: 150, coins: 60 },
  { id: 'd-drift', stat: 'driftPoints', target: 4000, text: 'Earn 4,000 drift points', xp: 150, coins: 60 },
  { id: 'd-damage', stat: 'damage', target: 800, text: 'Deal 800 damage', xp: 150, coins: 60 },
  { id: 'd-top3', stat: 'top3', target: 1, text: 'Finish in the top 3', xp: 150, coins: 70 },
  { id: 'd-abilities', stat: 'abilitiesUsed', target: 20, text: 'Use 20 abilities', xp: 120, coins: 50 },
  { id: 'd-tier3', stat: 'tier3Drifts', target: 3, text: 'Land 3 level-3 drifts', xp: 150, coins: 60 },
  { id: 'd-capsules', stat: 'capsules', target: 8, text: 'Collect 8 energy capsules', xp: 120, coins: 50 },
  { id: 'd-assists', stat: 'assists', target: 4, text: 'Get 4 assists', xp: 120, coins: 50 },
  { id: 'd-air', stat: 'bigAirs', target: 3, text: 'Catch big air 3 times', xp: 120, coins: 50 },
  { id: 'd-win', stat: 'wins', target: 1, text: 'Win a Bot Battle', xp: 200, coins: 90 },
  { id: 'd-pods', stat: 'pods', target: 4, text: 'Grab 4 ability pods', xp: 120, coins: 50 },
]);

export const WEEKLY_MISSIONS = Object.freeze([
  { id: 'w-wins', stat: 'wins', target: 5, text: 'Win 5 Bot Battles', xp: 600, coins: 350 },
  { id: 'w-takedowns', stat: 'eliminations', target: 40, text: 'Get 40 takedowns', xp: 500, coins: 300 },
  { id: 'w-drift', stat: 'driftPoints', target: 30000, text: 'Earn 30,000 drift points', xp: 500, coins: 300 },
  { id: 'w-play', stat: 'matches', target: 15, text: 'Play 15 Bot Battles', xp: 450, coins: 250 },
  { id: 'w-hard', stat: 'hardWins', target: 1, text: 'Win a Bot Battle on Hard', xp: 600, coins: 350 },
  { id: 'w-damage', stat: 'damage', target: 6000, text: 'Deal 6,000 damage', xp: 500, coins: 300 },
  { id: 'w-top3', stat: 'top3', target: 8, text: 'Finish in the top 3 eight times', xp: 500, coins: 300 },
  { id: 'w-streak', stat: 'tripleStreaks', target: 2, text: 'Get a 3-takedown streak in 2 matches', xp: 550, coins: 320 },
]);

export const MISSIONS_PER_PERIOD = 3;

// Achievements are permanent. Each reads one number from the profile:
//   stats.<key>    a lifetime total
//   records.<key>  a best in one match
//   level          the player's level
//   owned          how many cosmetics the player owns
//   abilityKinds   how many different abilities the player has ever used
export const ACHIEVEMENTS = Object.freeze([
  { id: 'first-blood', name: 'First Blood', description: 'Get your first takedown.', source: 'stats.eliminations', target: 1, coins: 50 },
  { id: 'champion', name: 'Champion', description: 'Win a Bot Battle.', source: 'stats.wins', target: 1, coins: 150 },
  { id: 'hat-trick', name: 'Hat Trick', description: 'Get 3 takedowns in one match.', source: 'records.eliminations', target: 3, coins: 100 },
  { id: 'untouchable', name: 'Untouchable', description: 'Win a match without being wrecked.', source: 'stats.flawlessWins', target: 1, coins: 300 },
  { id: 'hard-boiled', name: 'Hard Boiled', description: 'Win a Bot Battle on Hard.', source: 'stats.hardWins', target: 1, coins: 300, item: 'liquid-chrome' },
  { id: 'mayhem-machine', name: 'Mayhem Machine', description: 'Get a 5-takedown streak in one match.', source: 'records.bestStreak', target: 5, coins: 300, item: 'monarch' },
  { id: 'drift-king', name: 'Drift King', description: 'Earn 8,000 drift points in one match.', source: 'records.driftPoints', target: 8000, coins: 300, item: 'spectrum' },
  { id: 'heavy-hitter', name: 'Heavy Hitter', description: 'Deal 1,000 damage in one match.', source: 'records.damage', target: 1000, coins: 200 },
  { id: 'full-arsenal', name: 'Full Arsenal', description: 'Use every one of the 8 abilities.', source: 'abilityKinds', target: 8, coins: 200 },
  { id: 'frequent-flyer', name: 'Frequent Flyer', description: 'Catch big air 25 times.', source: 'stats.bigAirs', target: 25, coins: 150 },
  { id: 'ten-wins', name: 'Ten-Time Champ', description: 'Win 10 Bot Battles.', source: 'stats.wins', target: 10, coins: 400, item: 'gold-rush' },
  { id: 'podium-regular', name: 'Podium Regular', description: 'Finish in the top 3 twenty times.', source: 'stats.top3', target: 20, coins: 300 },
  { id: 'veteran', name: 'Veteran', description: 'Play 25 Bot Battles.', source: 'stats.matches', target: 25, coins: 250 },
  { id: 'arena-legend', name: 'Arena Legend', description: 'Play 100 Bot Battles.', source: 'stats.matches', target: 100, coins: 800, item: 'backflip' },
  { id: 'wrecking-crew', name: 'Wrecking Crew', description: 'Get 100 takedowns.', source: 'stats.eliminations', target: 100, coins: 400 },
  { id: 'rising-star', name: 'Rising Star', description: 'Reach level 10.', source: 'level', target: 10, coins: 300 },
  { id: 'superstar', name: 'Superstar', description: 'Reach level 25.', source: 'level', target: 25, coins: 1000 },
  { id: 'collector', name: 'Collector', description: 'Own 20 cosmetics.', source: 'owned', target: 20, coins: 300 },
  { id: 'daily-driver', name: 'Daily Driver', description: 'Complete 10 daily missions.', source: 'stats.dailyDone', target: 10, coins: 300 },
  { id: 'weekly-warrior', name: 'Weekly Warrior', description: 'Complete 3 weekly challenges.', source: 'stats.weeklyDone', target: 3, coins: 400 },
]);

// Personal records: the best in one match.
export const RECORDS = Object.freeze([
  { id: 'score', label: 'Best score' },
  { id: 'eliminations', label: 'Most takedowns' },
  { id: 'damage', label: 'Most damage' },
  { id: 'driftPoints', label: 'Most drift points' },
  { id: 'bestStreak', label: 'Longest streak' },
  { id: 'bestDrift', label: 'Biggest single drift' },
  { id: 'longestAir', label: 'Longest air (s)' },
]);
