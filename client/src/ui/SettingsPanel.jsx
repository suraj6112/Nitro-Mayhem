import { GRAPHICS_PRESETS, PRESET_ORDER } from '../config/graphics.js';
import { useGameStore } from './store.js';

function Toggle({ label, value, onChange }) {
  return (
    <div className="setting-row">
      <span className="setting-label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        className={`toggle ${value ? 'on' : ''}`}
        onClick={() => onChange(!value)}
      >
        <span>{value ? 'ON' : 'OFF'}</span>
      </button>
    </div>
  );
}

function Slider({ label, value, onChange, disabled }) {
  const percent = Math.round(value * 100);
  return (
    <div className={`setting-row ${disabled ? 'dimmed' : ''}`}>
      <span className="setting-label">{label}</span>
      <div className="slider">
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={percent}
          aria-label={`${label} volume`}
          style={{ '--fill': `${percent}%` }}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
        />
        <span className="slider-value">{percent}%</span>
      </div>
    </div>
  );
}

export default function SettingsPanel() {
  const settings = useGameStore((s) => s.settings);
  const update = useGameStore((s) => s.updateSettings);
  return (
    <div className="settings">
      <div className="setting-row">
        <span className="setting-label">Graphics</span>
        <div className="segmented" role="radiogroup" aria-label="Graphics quality">
          {PRESET_ORDER.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={settings.graphics === id}
              className={settings.graphics === id ? 'active' : ''}
              onClick={() => update({ graphics: id })}
            >
              {GRAPHICS_PRESETS[id].label}
            </button>
          ))}
        </div>
      </div>
      <Toggle label="Camera shake" value={settings.cameraShake} onChange={(v) => update({ cameraShake: v })} />
      <Toggle label="Show FPS" value={settings.showFps} onChange={(v) => update({ showFps: v })} />
      <div className="settings-divider" role="presentation" />
      <Slider label="Music" value={settings.musicVolume} disabled={settings.muted} onChange={(v) => update({ musicVolume: v })} />
      <Slider label="Effects" value={settings.sfxVolume} disabled={settings.muted} onChange={(v) => update({ sfxVolume: v })} />
      <Toggle label="Mute all (M)" value={settings.muted} onChange={(v) => update({ muted: v })} />
    </div>
  );
}
