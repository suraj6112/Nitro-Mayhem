import { ABILITIES } from '@nitro/shared';
import { useGameStore } from './store.js';
import AbilityIcon from './AbilityIcon.jsx';
import ControlsCard from './ControlsCard.jsx';
import SettingsPanel from './SettingsPanel.jsx';

/** What each ability in the player's loadout does, and how rivals can answer it. */
function LoadoutInfo({ slots }) {
  if (slots.length === 0) return null;
  return (
    <>
      <h3>Your abilities</h3>
      <ul className="loadout-info">
        {slots.map((s) => {
          const a = ABILITIES[s.id];
          return (
            <li key={s.id}>
              <AbilityIcon id={s.id} color={a.color} size={30} />
              <div>
                <div className="li-name" style={{ color: a.color }}>
                  {a.name} <span className="li-meta">{a.cost} energy · {a.cooldown}s</span>
                </div>
                <div className="li-desc">{a.description}</div>
                <div className="li-counter">Counter: {a.counter}</div>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Online the match cannot stop: the menu says so and offers to leave instead of restart. */
function OnlineMenuNote() {
  const code = useGameStore((s) => (s.online?.isPrivate ? s.online.code : ''));
  return (
    <p className="pause-note">
      The match keeps going while this menu is open.
      {code && <> Room code <b className="pause-code">{code}</b></>}
    </p>
  );
}

export default function PauseMenu({ game }) {
  const combat = useGameStore((s) => s.matchInfo.combat);
  const online = useGameStore((s) => s.matchInfo.online);
  const slots = useGameStore((s) => s.hud.slots);
  const busy = useGameStore((s) => s.busy);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="pause-title">
      <div className="panel pause-panel">
        <h2 id="pause-title">{online ? 'Menu' : 'Paused'}</h2>
        {online && <OnlineMenuNote />}
        <div className="pause-actions">
          <button type="button" className="btn btn-primary" autoFocus onClick={() => game.resume()}>Resume</button>
          {!online && (
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => game.restart()}>
              {combat ? 'Restart match' : 'Restart'}
            </button>
          )}
          <button type="button" className="btn btn-ghost" data-sound="back" disabled={busy} onClick={() => game.quitToTitle()}>
            {online ? 'Leave match' : 'Quit to title'}
          </button>
        </div>
        {combat && <LoadoutInfo slots={slots} />}
        <h3>Settings</h3>
        <SettingsPanel />
        <h3>Controls</h3>
        <ControlsCard />
      </div>
    </div>
  );
}
