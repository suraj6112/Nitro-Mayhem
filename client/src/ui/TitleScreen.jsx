import { useEffect, useRef, useState } from 'react';
import { ARENA_LIST, BOT_DIFFICULTY_IDS, MATCH_MODES } from '@nitro/shared';
import { useGameStore } from './store.js';
import ControlsCard from './ControlsCard.jsx';
import SettingsPanel from './SettingsPanel.jsx';
import { ProfileChip } from './progression.jsx';
import { PrivateRoomDialog } from './OnlineUI.jsx';

const DIFFICULTY_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const battle = MATCH_MODES.botBattle;

/** Settings over the title: a dialog, so it fits any screen and scrolls when it must. */
function TitleSettings({ onClose }) {
  const panel = useRef(null);
  // Focus the panel, not a button, so Escape works and a short screen opens at the top.
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  return (
    <div
      className="overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="title-settings-heading"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="panel pause-panel title-settings" ref={panel} tabIndex={-1}>
        <h2 id="title-settings-heading">Settings</h2>
        <SettingsPanel />
        <div className="pause-actions title-settings-actions">
          <button type="button" className="btn btn-primary" data-sound="back" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

export default function TitleScreen({ game }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsButton = useRef(null);
  const closeSettings = () => {
    setSettingsOpen(false);
    settingsButton.current?.focus();
  };
  // An invite link (?room=CODE) opens the private room dialog with the code filled in.
  const invite = useGameStore((s) => s.inviteCode);
  const [roomOpen, setRoomOpen] = useState(false);
  const roomButton = useRef(null);
  const showRoom = roomOpen || !!invite;
  const closeRoom = () => {
    setRoomOpen(false);
    useGameStore.getState().setInviteCode(null);
    useGameStore.getState().setOnlineError(null);
    roomButton.current?.focus();
  };
  const playerName = useGameStore((s) => s.settings.playerName);
  const onlineError = useGameStore((s) => s.onlineError);
  const difficulty = useGameStore((s) => s.settings.botDifficulty);
  const arenaId = useGameStore((s) => s.settings.arena);
  const arena = ARENA_LIST.find((a) => a.id === arenaId) ?? ARENA_LIST[0];
  const update = useGameStore((s) => s.updateSettings);
  const busy = useGameStore((s) => s.busy);
  const daily = useGameStore((s) => s.profile.daily);
  const openMissions = daily ? daily.missions.filter((m) => !m.done).length : 0;
  return (
    <div className="title-screen">
      <div className="title-profile"><ProfileChip /></div>
      <div className="title-brand">
        <div className="logo">
          <span className="logo-nitro">NITRO</span>
          <span className="logo-mayhem">MAYHEM</span>
        </div>
        <p className="tagline">Drift hard. Boost harder. Own the arena.</p>
      </div>

      <div className="title-menu">
        {/* Two modes side by side, each with its option underneath. */}
        <div className="mode-grid">
          <button
            type="button"
            className="btn btn-primary btn-play"
            autoFocus
            disabled={busy}
            onClick={() => game.startBotBattle(difficulty)}
          >
            <span className="btn-label">{busy ? 'Loading…' : 'Play'}</span>
            <span className="btn-sub">
              Bot Battle · {arena.name}
              <span className="sub-detail"> · {battle.bots} bots · {battle.duration / 60} min</span>
              {' · '}{DIFFICULTY_LABEL[difficulty]}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-play btn-online"
            disabled={busy}
            onClick={() => game.startOnline('quick')}
          >
            <span className="btn-label">Online</span>
            <span className="btn-sub">Quick Play · as {playerName}</span>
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
          <div className="online-row">
            <button
              type="button"
              className={`btn btn-ghost btn-small ${showRoom ? 'active' : ''}`}
              ref={roomButton}
              disabled={busy}
              aria-expanded={showRoom}
              onClick={() => setRoomOpen(true)}
            >
              <span>Private room</span>
            </button>
            {onlineError && !showRoom && <span className="online-error title-online-error" role="alert">{onlineError}</span>}
          </div>
          <div className="setting-row difficulty-row arena-row">
            <span className="setting-label">Arena</span>
            <div className="segmented" role="radiogroup" aria-label="Arena">
              {ARENA_LIST.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={arena.id === a.id}
                  className={arena.id === a.id ? 'active' : ''}
                  disabled={busy}
                  title={a.blurb}
                  data-arena={a.id}
                  onClick={() => update({ arena: a.id })}
                >
                  {a.name}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="title-row">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => game.openGarage()}>
            <span>Garage</span>
          </button>
          <button type="button" className="btn btn-secondary btn-challenges" disabled={busy} onClick={() => game.openChallenges()}>
            <span>Challenges{openMissions > 0 && <i className="menu-badge" aria-label={`${openMissions} daily missions open`}>{openMissions}</i>}</span>
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => game.startFreeDrive()}>
            <span>Free Drive</span>
          </button>
          <button
            type="button"
            className={`btn btn-ghost ${settingsOpen ? 'active' : ''}`}
            ref={settingsButton}
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((o) => !o)}
          >
            <span>Settings</span>
          </button>
        </div>
      </div>

      <div className="title-footer">
        <ControlsCard />
        <div className="title-side">
          <div className="drag-hint" aria-hidden="true">Drag to look around</div>
          <div className="build-tag">Phase 6 · Arenas</div>
        </div>
      </div>

      {/* Last, so it paints over the animated footer. */}
      {settingsOpen && <TitleSettings onClose={closeSettings} />}
      {showRoom && !settingsOpen && <PrivateRoomDialog game={game} onClose={closeRoom} />}
    </div>
  );
}
