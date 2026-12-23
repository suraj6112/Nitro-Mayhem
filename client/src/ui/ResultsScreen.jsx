import { useEffect, useState } from 'react';
import { useGameStore } from './store.js';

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

export default function ResultsScreen({ game }) {
  const results = useGameStore((s) => s.results);
  const busy = useGameStore((s) => s.busy);
  if (!results) return null;
  const { standings, difficulty } = results;
  const me = standings.find((r) => r.isPlayer);
  const won = me?.rank === 1;
  const podium = PODIUM_ORDER.map((i) => standings[i]).filter(Boolean);
  const awards = awardsFor(standings);
  return (
    <div className="overlay results" role="dialog" aria-modal="true" aria-labelledby="results-title">
      <div className="panel results-panel">
        <div className="results-head">
          <h2 id="results-title" className={won ? 'won' : ''}>{won ? 'Victory!' : 'Match over'}</h2>
          {me && (
            <div className={`results-place ${won ? 'won' : ''}`}>
              <span className="place-big">{ORDINAL(me.rank)}</span>
              <span className="place-sub">of {standings.length} · Bot Battle · {difficulty}</span>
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
                    <div className="podium-block"><span>{r.rank}</span></div>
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
                    <td className="col-rank">{r.rank}</td>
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
        <div className="results-actions">
          <button type="button" className="btn btn-primary" autoFocus disabled={busy} onClick={() => game.playAgain()}>
            <span>{busy ? 'Loading…' : 'Play again'}</span>
          </button>
          <button type="button" className="btn btn-secondary" data-sound="back" disabled={busy} onClick={() => game.quitToTitle()}>
            <span>Main menu</span>
          </button>
        </div>
      </div>
    </div>
  );
}
