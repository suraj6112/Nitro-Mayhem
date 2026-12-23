import { CONTROL_HELP, GAMEPAD_HELP } from '../config/controls.js';
import { useGameStore } from './store.js';

const TOUCH_HELP = [
  { action: 'Steer', keys: 'Drag the left pad' },
  { action: 'Gas / Brake', keys: 'Right buttons' },
  { action: 'Drift', keys: 'Hold DRIFT + steer' },
  { action: 'Nitro', keys: 'NITRO button' },
  { action: 'Ability', keys: 'Big ability button' },
  { action: 'Next ability', keys: 'Cycle button or tap a slot' },
];

export default function ControlsCard({ compact = false }) {
  const touchMode = useGameStore((s) => s.touchMode);
  const rows = touchMode ? TOUCH_HELP : CONTROL_HELP;
  return (
    <div className={`controls-card ${compact ? 'compact' : ''}`}>
      <ul>
        {rows.map((r) => (
          <li key={r.action}>
            <span className="keys">{r.keys}</span>
            <span className="action">{r.action}</span>
          </li>
        ))}
      </ul>
      {!touchMode && !compact && (
        <details className="gamepad-help">
          <summary>Gamepad</summary>
          <ul>
            {GAMEPAD_HELP.map((r) => (
              <li key={r.action}>
                <span className="keys">{r.keys}</span>
                <span className="action">{r.action}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
