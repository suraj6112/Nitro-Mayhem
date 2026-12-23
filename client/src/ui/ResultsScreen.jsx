import { useGameStore } from './store.js';

const ORDINAL = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

export default function ResultsScreen({ game }) {
  const results = useGameStore((s) => s.results);
  const busy = useGameStore((s) => s.busy);
  if (!results) return null;
  const { standings, difficulty } = results;
  const me = standings.find((r) => r.isPlayer);
  const won = me?.rank === 1;
  return (
    <div className="overlay results" role="dialog" aria-modal="true" aria-labelledby="results-title">
      <div className="panel results-panel">
        <div className="results-head">
          <h2 id="results-title">{won ? 'Victory!' : 'Match over'}</h2>
          {me && (
            <div className={`results-place ${won ? 'won' : ''}`}>
              <span className="place-big">{ORDINAL(me.rank)}</span>
              <span className="place-sub">of {standings.length} · Bot Battle · {difficulty}</span>
            </div>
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
              {standings.map((r) => (
                <tr key={r.id} className={r.isPlayer ? 'me' : ''}>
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
