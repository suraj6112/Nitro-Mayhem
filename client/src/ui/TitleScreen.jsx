import { useState } from 'react';
import { BOT_DIFFICULTY_IDS, MATCH_MODES } from '@nitro/shared';
import { useGameStore } from './store.js';
import ControlsCard from './ControlsCard.jsx';
import SettingsPanel from './SettingsPanel.jsx';

const DIFFICULTY_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const battle = MATCH_MODES.botBattle;

export default function TitleScreen({ game }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const difficulty = useGameStore((s) => s.settings.botDifficulty);
  const update = useGameStore((s) => s.updateSettings);
  const busy = useGameStore((s) => s.busy);
  return (
    <div className="title-screen">
      <div className="title-brand">
        <div className="logo">
          <span className="logo-nitro">NITRO</span>
          <span className="logo-mayhem">MAYHEM</span>
        </div>
        <p className="tagline">Drift hard. Boost harder. Own the arena.</p>
      </div>

      <div className="title-menu">
        <button
          type="button"
          className="btn btn-primary btn-play"
          autoFocus
          disabled={busy}
          onClick={() => game.startBotBattle(difficulty)}
        >
          <span className="btn-label">{busy ? 'Loading…' : 'Play'}</span>
          <span className="btn-sub">
            Bot Battle · {battle.bots} bots · {battle.duration / 60} min · {DIFFICULTY_LABEL[difficulty]}
          </span>
        </button>
        <div className="setting-row difficulty-row">
          <span className="setting-label">Bots</span>
          <div className="segmented" role="radiogroup" aria-label="Bot difficulty">
            {BOT_DIFFICULTY_IDS.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={difficulty === id}
                className={difficulty === id ? 'active' : ''}
                onClick={() => update({ botDifficulty: id })}
              >
                {DIFFICULTY_LABEL[id] ?? id}
              </button>
            ))}
          </div>
        </div>
        <div className="title-row">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => game.startFreeDrive()}>
            <span>Free Drive</span>
          </button>
          <button
            type="button"
            className={`btn btn-ghost ${settingsOpen ? 'active' : ''}`}
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((o) => !o)}
          >
            <span>Settings</span>
          </button>
        </div>
        {settingsOpen && (
          <div className="panel title-settings">
            <SettingsPanel />
          </div>
        )}
      </div>

      <div className="title-footer">
        <ControlsCard />
        <div className="title-side">
          <div className="drag-hint" aria-hidden="true">Drag to look around</div>
          <div className="build-tag">Phase 3 · Visual polish in progress</div>
        </div>
      </div>
    </div>
  );
}
