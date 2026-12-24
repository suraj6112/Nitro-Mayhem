import { useEffect, useState } from 'react';
import { COSMETIC_CATEGORIES, levelInfo } from '@nitro/shared';
import { useGameStore } from './store.js';
import { Coin, fmt } from './progression.jsx';

const CATEGORY_SINGLE = { vehicle: 'Vehicle', ...Object.fromEntries(COSMETIC_CATEGORIES.map((c) => [c.id, c.single])) };

const ORDINAL = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

// The podium shows second, first, third from left to right.
const PODIUM_ORDER = [1, 0, 2];

/** Counts up from 0 to `value` over `ms`, starting after `delay`. */
function useCountUp(value, ms = 900, delay = 0) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now() + delay;
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      setShown(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, ms, delay]);
  return shown;
}

function Score({ value, delay }) {
  return <>{useCountUp(value, 900, delay).toLocaleString()}</>;
}

/** XP bar that fills from where the player was to where they are now. */
function LevelBar({ before, after }) {
  const from = levelInfo(before);
  const to = levelInfo(after);
  const pct = (i) => (i.max ? 100 : (i.into / i.needed) * 100);
  const [shown, setShown] = useState({ level: from.level, pct: pct(from) });
  useEffect(() => {
    // Fill to the end of the old level first when the player levelled up.
    const steps = to.level > from.level
      ? [[650, { level: from.level, pct: 100 }], [1250, { level: to.level, pct: 0, jump: true }], [1350, { level: to.level, pct: pct(to) }]]
      : [[650, { level: to.level, pct: pct(to) }]];
    const timers = steps.map(([ms, s]) => setTimeout(() => setShown(s), ms));
    return () => timers.forEach(clearTimeout);
  }, [before, after]);
  return (
    <div className="rw-level">
      <div className="level-badge"><span>LV</span>{shown.level}</div>
      <div className="rw-bar"><div className={shown.jump ? 'jump' : ''} style={{ width: `${shown.pct}%` }} /></div>
    </div>
  );
}

/** What this match earned: XP, coins, mission progress, achievements, records and unlocks. */
function Rewards({ rewards }) {
  const xp = useCountUp(rewards.xp.total, 1000, 500);
  const coins = useCountUp(rewards.coins.total, 1000, 650);
  const levelUp = rewards.levelAfter > rewards.levelBefore;
  const rows = [];
  for (const u of rewards.unlocks) rows.push({ key: `u-${u.id}`, tone: 'unlock', tag: 'Unlocked', text: `${u.name} (${CATEGORY_SINGLE[u.category] ?? u.category})`, value: u.reason });
  for (const a of rewards.achievements) rows.push({ key: `a-${a.id}`, tone: 'achievement', tag: 'Achievement', text: a.name, value: <><Coin />+{a.coins}</> });
  for (const r of rewards.records) {
    const v = r.id === 'longestAir' ? `${r.value.toFixed(1)}s` : fmt(r.value);
    rows.push({ key: `r-${r.id}`, tone: 'record', tag: 'New record', text: r.label, value: v });
  }
  for (const m of rewards.missions) {
    if (m.justDone) rows.push({ key: `m-${m.id}`, tone: 'done', tag: m.kind === 'daily' ? 'Daily done' : 'Weekly done', text: m.text, value: `+${m.xp} XP` });
    else if (!m.done && m.progress > m.before) rows.push({ key: `m-${m.id}`, tone: 'mission', tag: m.kind === 'daily' ? 'Daily' : 'Weekly', text: m.text, value: `${fmt(m.progress)} / ${fmt(m.target)}` });
  }
  return (
    <section className="rewards" aria-label="Rewards" data-testid="rewards">
      <div className="rw-top">
        <LevelBar before={rewards.xp.before} after={rewards.xp.after} />
        <div className="rw-gain">
          <span className="rw-xp">+{fmt(xp)} XP</span>
          <span className="rw-coins"><Coin />+{fmt(coins)}</span>
        </div>
        {levelUp && <span className="rw-levelup">Level up!</span>}
      </div>
      {rows.length > 0 && (
        <ul className="rw-list">
          {rows.map((r, i) => (
            <li key={r.key} className={`rw-row tone-${r.tone}`} style={{ '--delay': `${1000 + i * 90}ms` }}>
              <span className="rw-tag">{r.tag}</span>
              <span className="rw-text">{r.text}</span>
              <span className="rw-value">{r.value}</span>
            </li>
          ))}
        </ul>
      )}
      <details className="rw-breakdown">
        <summary>Breakdown</summary>
        <div className="rw-parts">
          <ul>{rewards.xp.parts.map((p) => <li key={p.label}><span>{p.label}</span><b>+{fmt(p.amount)} XP</b></li>)}</ul>
          <ul>{rewards.coins.parts.map((p) => <li key={p.label}><span>{p.label}</span><b><Coin />+{fmt(p.amount)}</b></li>)}</ul>
        </div>
      </details>
    </section>
  );
}

/** Awards for the standout drivers of the match; each needs a real achievement to show. */
function awardsFor(standings) {
  const best = (key) => standings.reduce((a, b) => (b[key] > a[key] ? b : a), standings[0]);
  const out = [];
  const elims = best('eliminations');
  if (elims.eliminations > 0) out.push({ id: 'takedowns', title: 'Most takedowns', who: elims, value: `${elims.eliminations}` });
  const drift = best('driftPoints');
  if (drift.driftPoints > 0) out.push({ id: 'drift', title: 'Drift king', who: drift, value: `${drift.driftPoints.toLocaleString()} pts` });
  const dmg = best('damage');
  if (dmg.damage > 0) out.push({ id: 'damage', title: 'Most damage', who: dmg, value: `${Math.round(dmg.damage)}` });
  const streak = best('bestStreak');
  if (streak.bestStreak >= 2) out.push({ id: 'streak', title: 'Best streak', who: streak, value: `${streak.bestStreak} in a row` });
  return out;
}

/** Online the room moves on by itself: say when. */
function NextLobby() {
  const left = useGameStore((s) => (s.online?.phase === 'ended' ? s.online.timeLeft : -1));
  if (left < 0) return null;
  return <span className="results-next" role="status">Next lobby in {Math.max(0, Math.ceil(left))}s</span>;
}

export default function ResultsScreen({ game }) {
  const results = useGameStore((s) => s.results);
  const busy = useGameStore((s) => s.busy);
  if (!results) return null;
  const { standings, difficulty, rewards, online } = results;
  const me = standings.find((r) => r.isPlayer);
  // Final places are shared on a dead heat, and a win needs points.
  const placeOf = (r) => r.place ?? r.rank;
  const won = me ? placeOf(me) === 1 && me.score > 0 : false;
  const podium = PODIUM_ORDER.map((i) => standings[i]).filter(Boolean);
  const awards = awardsFor(standings);
  return (
    <div className="overlay results" role="dialog" aria-modal="true" aria-labelledby="results-title">
      <div className="panel results-panel">
        <div className="results-head">
          <h2 id="results-title" className={won ? 'won' : ''}>{won ? 'Victory!' : 'Match over'}</h2>
          {me && (
            <div className={`results-place ${won ? 'won' : ''}`}>
              <span className="place-big">{ORDINAL(placeOf(me))}</span>
              <span className="place-sub">of {standings.length} · {online ? 'Online Battle' : `Bot Battle · ${difficulty}`}</span>
            </div>
          )}
        </div>

        <div className="results-body">
          <div className="results-side">
            <div className="podium" aria-label="Top three">
              {podium.map((r) => {
                const delay = (3 - r.rank) * 140 + 150;
                return (
                  <div key={r.id} className={`podium-step p${r.rank} ${r.isPlayer ? 'me' : ''}`} style={{ '--paint': r.paint, '--delay': `${delay}ms` }}>
                    <div className="podium-driver">
                      <span className="podium-name">{r.name}</span>
                      <span className="podium-score"><Score value={r.score} delay={delay + 250} /></span>
                    </div>
                    <div className="podium-block"><span>{placeOf(r)}</span></div>
                  </div>
                );
              })}
            </div>

            {awards.length > 0 && (
              <ul className="awards" aria-label="Awards">
                {awards.map((a, i) => (
                  <li key={a.id} className={`award ${a.who.isPlayer ? 'me' : ''}`} style={{ '--delay': `${700 + i * 110}ms`, '--paint': a.who.paint }}>
                    <span className="award-title">{a.title}</span>
                    <span className="award-who"><i className="sb-dot" />{a.who.name}</span>
                    <span className="award-value">{a.value}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="results-main">
          {rewards && <Rewards rewards={rewards} />}
          <div className="results-table-wrap">
            <table className="results-table">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col" className="col-name">Driver</th>
                  <th scope="col">Score</th>
                  <th scope="col">Elims</th>
                  <th scope="col">Deaths</th>
                  <th scope="col">Assists</th>
                  <th scope="col">Damage</th>
                  <th scope="col">Drift pts</th>
                </tr>
              </thead>
              <tbody>
                {standings.map((r, i) => (
                  <tr key={r.id} className={r.isPlayer ? 'me' : ''} style={{ '--delay': `${900 + i * 45}ms` }}>
                    <td className="col-rank">{placeOf(r)}</td>
                    <td className="col-name">
                      <i className="sb-dot" style={{ background: r.paint }} />
                      {r.isBot && <span className="bot-tag">BOT</span>}
                      {r.name}
                    </td>
                    <td className="col-score">{r.score}</td>
                    <td>{r.eliminations}</td>
                    <td>{r.deaths}</td>
                    <td>{r.assists}</td>
                    <td>{Math.round(r.damage)}</td>
                    <td>{r.driftPoints.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </div>
        </div>
        {online ? (
          <div className="results-actions">
            <button type="button" className="btn btn-primary" autoFocus disabled={busy} onClick={() => game.dismissResults()}>
              <span>Back to the arena</span>
            </button>
            <button type="button" className="btn btn-secondary" data-sound="back" disabled={busy} onClick={() => game.quitToTitle()}>
              <span>Leave room</span>
            </button>
            <NextLobby />
          </div>
        ) : (
          <div className="results-actions">
            <button type="button" className="btn btn-primary" autoFocus disabled={busy} onClick={() => game.playAgain()}>
              <span>{busy ? 'Loading…' : 'Play again'}</span>
            </button>
            <button type="button" className="btn btn-secondary" data-sound="back" disabled={busy} onClick={() => game.quitToTitle()}>
              <span>Main menu</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
