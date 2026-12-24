import { useEffect, useRef, useState } from 'react';
import { ACHIEVEMENTS, RECORDS, achievementValue, getCosmetic, missionDef, periodEnds } from '@nitro/shared';
import { useGameStore } from './store.js';
import { Coin, ProfileChip, fmt } from './progression.jsx';

const TABS = [
  { id: 'missions', label: 'Missions' },
  { id: 'achievements', label: 'Achievements' },
  { id: 'stats', label: 'Stats' },
];

const STAT_ROWS = [
  ['matches', 'Matches played'],
  ['wins', 'Wins'],
  ['top3', 'Top 3 finishes'],
  ['eliminations', 'Takedowns'],
  ['assists', 'Assists'],
  ['deaths', 'Times wrecked'],
  ['damage', 'Damage dealt'],
  ['driftPoints', 'Drift points'],
  ['abilitiesUsed', 'Abilities used'],
  ['tier3Drifts', 'Level-3 drifts'],
  ['bigAirs', 'Big airs'],
  ['capsules', 'Energy capsules'],
  ['pods', 'Ability pods'],
  ['nearMisses', 'Near misses'],
  ['dailyDone', 'Daily missions done'],
  ['weeklyDone', 'Weekly challenges done'],
];

function timeLeft(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${d}d ${h}h`;
  return `${h}h ${m % 60}m`;
}

function Bar({ value, target }) {
  const pct = Math.min(100, Math.round((value / Math.max(1, target)) * 100));
  return (
    <div className="ch-bar" role="progressbar" aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(value, target)}>
      <div style={{ width: `${pct}%` }} />
    </div>
  );
}

function MissionList({ title, period, endsAt, now }) {
  return (
    <section className="ch-missions" aria-label={title}>
      <div className="ch-missions-head">
        <h3>{title}</h3>
        <span className="ch-reset">New in {timeLeft(endsAt - now)}</span>
      </div>
      <ul>
        {period.missions.map((m) => {
          const def = missionDef(m.id);
          if (!def) return null;
          return (
            <li key={m.id} className={`ch-mission ${m.done ? 'done' : ''}`} data-mission={m.id}>
              <div className="ch-mission-text">
                <span>{def.text}</span>
                <span className="ch-mission-count">{m.done ? 'Done' : `${fmt(m.progress)} / ${fmt(def.target)}`}</span>
              </div>
              <Bar value={m.progress} target={def.target} />
              <div className="ch-reward">+{def.xp} XP · <Coin />{def.coins}</div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Daily missions, weekly challenges, achievements and lifetime stats. */
export default function ChallengesScreen({ game }) {
  const profile = useGameStore((s) => s.profile);
  const [tab, setTab] = useState('missions');
  const [now, setNow] = useState(() => new Date());
  const panel = useRef(null);

  // Tick the reset timers, and roll the missions over if a day passes while open.
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
      useGameStore.getState().refreshProfile();
    }, 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);

  const ends = periodEnds(now);
  const unlocked = new Set(profile.achievements);
  const achievements = [...ACHIEVEMENTS].sort((a, b) => Number(unlocked.has(b.id)) - Number(unlocked.has(a.id)));
  return (
    <div
      className="overlay challenges"
      role="dialog"
      aria-modal="true"
      aria-labelledby="challenges-title"
      onKeyDown={(e) => e.key === 'Escape' && game.closeChallenges()}
      data-testid="challenges"
    >
      <div className="panel challenges-panel" ref={panel} tabIndex={-1}>
        <header className="ch-head">
          <h2 id="challenges-title">Challenges</h2>
          <ProfileChip compact />
        </header>
        <div className="segmented ch-tabs" role="tablist" aria-label="Challenges">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        <div className="ch-body">
          {tab === 'missions' && (
            <div className="ch-missions-wrap">
              <MissionList title="Daily missions" period={profile.daily} endsAt={ends.daily} now={now} />
              <MissionList title="Weekly challenges" period={profile.weekly} endsAt={ends.weekly} now={now} />
            </div>
          )}

          {tab === 'achievements' && (
            <>
              <p className="ch-summary">{unlocked.size} of {ACHIEVEMENTS.length} unlocked</p>
              <ul className="ch-achievements">
                {achievements.map((a) => {
                  const done = unlocked.has(a.id);
                  const value = achievementValue(profile, a);
                  const item = a.item ? getCosmetic(a.item) : null;
                  return (
                    <li key={a.id} className={`ch-achievement ${done ? 'done' : ''}`} data-achievement={a.id}>
                      <div className="ch-ach-name">{a.name}</div>
                      <div className="ch-ach-desc">{a.description}</div>
                      {!done && <Bar value={value} target={a.target} />}
                      <div className="ch-reward">
                        {done ? 'Unlocked' : `${fmt(Math.min(value, a.target))} / ${fmt(a.target)}`}
                        {' · '}<Coin />{a.coins}
                        {item && <span className="ch-ach-item"> + {item.name}</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {tab === 'stats' && (
            <div className="ch-stats">
              <section>
                <h3>Career</h3>
                <dl>
                  {STAT_ROWS.map(([key, label]) => (
                    <div key={key}><dt>{label}</dt><dd>{fmt(profile.stats[key] ?? 0)}</dd></div>
                  ))}
                  <div><dt>Time in matches</dt><dd>{timeLeft((profile.stats.playTime ?? 0) * 1000)}</dd></div>
                </dl>
              </section>
              <section>
                <h3>Personal records</h3>
                <dl>
                  {RECORDS.map((r) => (
                    <div key={r.id}>
                      <dt>{r.label}</dt>
                      <dd>{r.id === 'longestAir' ? (profile.records[r.id] ?? 0).toFixed(1) : fmt(profile.records[r.id] ?? 0)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
          )}
        </div>

        <div className="pause-actions ch-actions">
          <button type="button" className="btn btn-primary" data-sound="back" onClick={() => game.closeChallenges()}>
            <span>Back</span>
          </button>
        </div>
      </div>
    </div>
  );
}
