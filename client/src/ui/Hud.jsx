import { useEffect, useRef } from 'react';
import { DEFAULT_VEHICLE_ID, LOADOUT, MS_TO_KMH, VEHICLE_LIST, getVehicleConfig } from '@nitro/shared';
import { KEY_HINTS } from '../config/controls.js';
import { useGameStore } from './store.js';
import { LobbyPanel, PingChip } from './OnlineUI.jsx';
import AbilityIcon from './AbilityIcon.jsx';
import ControlsCard from './ControlsCard.jsx';

// One scale for every class (the fastest boosted speed), so classes compare at a glance.
const GAUGE_MAX_KMH = Math.round(Math.max(...VEHICLE_LIST.map((c) => c.engine.maxSpeed * c.boost.speedMultiplier)) * MS_TO_KMH);
const NITRO_SEGMENTS = 12;
const TIER_CLASS = ['t0', 't1', 't2', 't3'];

export const CAUSE_LABEL = {
  ram: 'Ram',
  nitroRam: 'Nitro Ram',
  plasmaOrb: 'Plasma Orb',
  shockwave: 'Shockwave',
  magneticPulse: 'Magnetic Pulse',
  gravityFlip: 'Gravity Flip',
  electricTrail: 'Electric Trail',
  hazard: 'Hazard',
  lava: 'Lava',
  vent: 'Magma vent',
  fall: 'Fell out',
  debug: 'Test',
};

const formatTime = (t) => {
  const s = Math.ceil(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function Speedometer({ speed, boosting }) {
  // 240 degree arc gauge
  const r = 54;
  const circumference = 2 * Math.PI * r;
  const arc = circumference * (240 / 360);
  const fill = Math.min(1, speed / GAUGE_MAX_KMH);
  return (
    <div className={`speedo ${boosting ? 'boosting' : ''}`}>
      <svg viewBox="0 0 140 140" aria-hidden="true">
        <circle className="speedo-track" cx="70" cy="70" r={r} strokeDasharray={`${arc} ${circumference}`} transform="rotate(150 70 70)" />
        <circle
          className="speedo-fill"
          cx="70" cy="70" r={r}
          strokeDasharray={`${arc * fill} ${circumference}`}
          transform="rotate(150 70 70)"
        />
      </svg>
      <div className="speedo-value">
        <span className="speedo-number">{speed}</span>
        <span className="speedo-unit">KM/H</span>
      </div>
    </div>
  );
}

function NitroMeter({ nitro, active }) {
  const lit = Math.round(nitro * NITRO_SEGMENTS);
  return (
    <div className={`nitro ${active ? 'active' : ''}`} aria-label={`Nitro ${Math.round(nitro * 100)} percent`}>
      <div className="nitro-head">
        <span>NITRO</span>
        <span className="nitro-pct">{Math.round(nitro * 100)}%</span>
      </div>
      <div className="nitro-bar">
        {Array.from({ length: NITRO_SEGMENTS }, (_, i) => (
          <i key={i} className={i < lit ? 'on' : ''} />
        ))}
      </div>
    </div>
  );
}

function DriftMeter({ hud, cfg }) {
  const { drifting, driftTier, driftCharge, comboCount, comboPoints, comboTimer } = hud;
  if (!drifting && comboCount === 0) return null;
  const tiers = cfg.drift.tierCharge;
  const prev = driftTier > 0 ? tiers[driftTier - 1] : 0;
  const next = tiers[driftTier] ?? tiers[tiers.length - 1];
  const progress = driftTier >= tiers.length ? 1 : (driftCharge - prev) / (next - prev);
  return (
    <div className={`drift-meter ${TIER_CLASS[driftTier]} ${drifting ? 'live' : ''}`}>
      <div className="drift-title">
        <span>{drifting ? 'DRIFT' : 'COMBO'}</span>
        <span className="drift-pips">
          {tiers.map((_, i) => <i key={i} className={i < driftTier ? 'on' : ''} />)}
        </span>
      </div>
      {drifting ? (
        <div className="drift-bar"><div style={{ width: `${Math.max(0, Math.min(1, progress)) * 100}%` }} /></div>
      ) : (
        <div className="drift-bar combo"><div style={{ width: `${(comboTimer / cfg.drift.comboWindow) * 100}%` }} /></div>
      )}
      {comboCount > 0 && (
        <div className="combo-line">
          <span className="combo-count">x{comboCount}</span>
          <span className="combo-points">{comboPoints.toLocaleString()}</span>
        </div>
      )}
    </div>
  );
}

function Toasts() {
  const toasts = useGameStore((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast tone-${t.tone} size-${t.size}`} style={{ animationDuration: `${t.duration}ms` }}>{t.text}</div>
      ))}
    </div>
  );
}

function BotTag() {
  return <span className="bot-tag">BOT</span>;
}

function MatchTimer({ hud, online }) {
  if (!hud.timed) return null;
  const final = hud.matchState === 'playing' && hud.timeLeft <= 10;
  const lobby = online && (hud.matchState === 'waiting' || hud.matchState === 'ended');
  return (
    <div className="match-top">
      {lobby ? (
        <div className="match-timer lobby" aria-label="Lobby">{hud.matchState === 'ended' ? 'OVER' : 'LOBBY'}</div>
      ) : (
        <div className={`match-timer ${final ? 'final' : ''}`} aria-label="Time left">{formatTime(hud.timeLeft)}</div>
      )}
      <div className="match-place">
        <span className="place-rank">#{hud.rank}<small>/{hud.players}</small></span>
        <span className="place-score">{hud.score} PTS</span>
        {online && <PingChip />}
      </div>
    </div>
  );
}

/** Full table on desktop; on touch screens only the top three and the player. */
function Scoreboard({ standings, compact }) {
  const rows = compact ? standings.filter((s) => s.rank <= 3 || s.id === 'player') : standings;
  return (
    <ol className={`scoreboard ${compact ? 'compact' : ''}`} aria-label="Scoreboard">
      {rows.map((s) => (
        <li key={s.id} className={s.id === 'player' ? 'me' : ''}>
          <span className="sb-rank">{s.rank}</span>
          <i className="sb-dot" style={{ background: s.paint }} />
          <span className="sb-name">{s.isBot && <BotTag />}{s.name}</span>
          <span className="sb-elims" title="Eliminations">{s.eliminations}</span>
          <span className="sb-score">{s.score}</span>
        </li>
      ))}
    </ol>
  );
}

function FeedName({ who }) {
  if (!who) return null;
  return (
    <span className={`feed-name ${who.isPlayer ? 'me' : ''}`} style={{ '--paint': who.paint }}>
      {who.isBot && <BotTag />}{who.name}
    </span>
  );
}

function KillFeed() {
  const feed = useGameStore((s) => s.feed);
  return (
    <ul className="kill-feed" aria-live="polite">
      {feed.map((f) => (
        <li key={f.id} className={f.killer?.isPlayer || f.victim?.isPlayer ? 'involved' : ''}>
          <FeedName who={f.killer} />
          <span className="feed-cause">{CAUSE_LABEL[f.cause] ?? f.cause}</span>
          <FeedName who={f.victim} />
        </li>
      ))}
    </ul>
  );
}

function Minimap({ game }) {
  const ref = useRef(null);
  useEffect(() => {
    game.attachMinimap(ref.current);
    return () => game.attachMinimap(null);
  }, [game]);
  return <canvas ref={ref} className="minimap" width="168" height="168" aria-label="Minimap" />;
}

function Vitals({ hud }) {
  const { health, maxHealth, energy, maxEnergy, status, slots } = hud;
  const hp = Math.max(0, health / maxHealth);
  const en = Math.max(0, energy / maxEnergy);
  const selected = slots.find((s) => s.selected);
  const chips = [];
  if (status.protect > 0) chips.push({ k: 'protect', text: 'PROTECTED', t: status.protect });
  if (status.shield > 0) chips.push({ k: 'shield', text: `SHIELD ${Math.ceil(status.shieldHp)}`, t: status.shield });
  if (status.phase > 0) chips.push({ k: 'phase', text: 'PHASED', t: status.phase });
  if (status.ram > 0) chips.push({ k: 'ram', text: 'NITRO RAM', t: status.ram });
  if (status.trail > 0) chips.push({ k: 'trail', text: 'TRAIL', t: status.trail });
  if (status.slow > 0) chips.push({ k: 'slow', text: 'SLOWED', t: status.slow });
  if (status.scramble > 0) chips.push({ k: 'scramble', text: 'SCRAMBLED', t: status.scramble });
  return (
    <div className="vitals">
      {chips.length > 0 && (
        <div className="status-chips">
          {chips.map((c) => <span key={c.k} className={`chip chip-${c.k}`}>{c.text} <b>{c.t.toFixed(1)}</b></span>)}
        </div>
      )}
      <div className={`vital health ${hp <= 0.35 ? 'low' : ''}`} aria-label={`Health ${health}`}>
        <span className="vital-label">HP</span>
        <div className="vital-bar">
          {/* The trail lingers where the health was, then drains: big hits read at a glance. */}
          <div className="vital-trail" style={{ transform: `scaleX(${hp})` }} />
          <div className="vital-fill" style={{ transform: `scaleX(${hp})` }} />
        </div>
        <span className="vital-value">{health}</span>
      </div>
      <div className="vital energy" aria-label={`Energy ${Math.floor(energy)}`}>
        <span className="vital-label">EN</span>
        <div className="vital-bar">
          <div style={{ transform: `scaleX(${en})` }} />
          {selected && <i className="cost-mark" style={{ left: `${(selected.cost / maxEnergy) * 100}%` }} />}
        </div>
        <span className="vital-value">{Math.floor(energy)}</span>
      </div>
    </div>
  );
}

function AbilityBar({ hud, game, touchMode }) {
  const denied = useGameStore((s) => s.abilityDenied);
  const slots = [];
  for (let i = 0; i < LOADOUT.slots; i++) slots.push(hud.slots[i] ?? null);
  return (
    <div className={`ability-bar ${denied ? 'denied' : ''}`} key={denied}>
      {slots.map((s, i) => {
        if (!s) {
          return (
            <div key={`empty-${i}`} className="ability-slot empty">
              <span className="slot-key">{KEY_HINTS.slots[i]}</span>
              <span className="slot-empty">POD</span>
            </div>
          );
        }
        const cooling = s.cooldown > 0;
        const short = hud.energy < s.cost;
        const ready = !cooling && !short;
        return (
          <button
            key={s.id}
            type="button"
            tabIndex={-1}
            className={`ability-slot ${s.selected ? 'selected' : ''} ${ready ? 'ready' : ''} ${short ? 'short' : ''} ${cooling ? 'cooling' : ''}`}
            style={{ '--ability': s.color, '--cd': cooling ? s.cooldown / s.cooldownMax : 0 }}
            onPointerDown={(e) => {
              e.preventDefault();
              game.input.selectSlot(i);
            }}
            aria-label={`${s.name}${s.selected ? ', selected' : ''}`}
          >
            <AbilityIcon id={s.id} color={s.color} size={s.selected ? 34 : 28} />
            {cooling && <span className="slot-cd">{Math.ceil(s.cooldown)}</span>}
            {!touchMode && <span className="slot-key">{KEY_HINTS.slots[i]}</span>}
            <span className="slot-cost">{s.cost}</span>
            {s.selected && <span className="slot-name">{s.name}</span>}
          </button>
        );
      })}
      {!touchMode && hud.slots.length > 0 && (
        <div className="ability-keys">
          <span><kbd>{KEY_HINTS.ability}</kbd> USE</span>
          {hud.slots.length > 1 && <span><kbd>{KEY_HINTS.cycle}</kbd> NEXT</span>}
        </div>
      )}
    </div>
  );
}

function Countdown({ hud }) {
  if (hud.matchState !== 'countdown') return null;
  const n = Math.max(1, Math.ceil(hud.countdown));
  return <div className="countdown" key={n}>{n}</div>;
}

function Banner() {
  const banner = useGameStore((s) => s.banner);
  if (!banner) return null;
  return (
    <div key={banner.id} className={`banner tone-${banner.tone} size-${banner.size}`} style={{ animationDuration: `${banner.duration}ms` }}>
      {banner.text}
    </div>
  );
}

function HitMarker() {
  const hit = useGameStore((s) => s.hitMarker);
  if (!hit) return null;
  return <div key={hit.id} className={`hit-marker ${hit.kill ? 'kill' : ''}`} aria-hidden="true"><i /><i /><i /><i /></div>;
}

function DamageIndicator() {
  const flash = useGameStore((s) => s.damageFlash);
  if (!flash) return null;
  return (
    <div key={flash.id} className={`damage-flash ${flash.shielded ? 'shielded' : ''}`} aria-hidden="true">
      {flash.angle !== null && (
        <div className="damage-arrow" style={{ transform: `rotate(${flash.angle}rad)` }}><i /></div>
      )}
    </div>
  );
}

function DeathOverlay({ hud }) {
  const death = useGameStore((s) => s.death);
  if (hud.alive || !death) return null;
  return (
    <div className="death-overlay" role="status">
      <div className="death-title">WRECKED</div>
      <div className="death-by">
        {death.killer ? (
          <>by <FeedName who={death.killer} /> · {CAUSE_LABEL[death.cause] ?? death.cause}</>
        ) : (
          CAUSE_LABEL[death.cause] ?? death.cause
        )}
      </div>
      {hud.respawnIn > 0 && <div className="death-timer">Respawning in <b>{hud.respawnIn.toFixed(1)}</b></div>}
    </div>
  );
}

export default function Hud({ game }) {
  const hud = useGameStore((s) => s.hud);
  const showHelp = useGameStore((s) => s.showHelp);
  const touchMode = useGameStore((s) => s.touchMode);
  const screen = useGameStore((s) => s.screen);
  const info = useGameStore((s) => s.matchInfo);
  const combat = hud.combat;
  const lowHealth = combat && hud.alive && hud.health <= hud.maxHealth * 0.35;
  const cfg = getVehicleConfig(info.vehicle ?? DEFAULT_VEHICLE_ID);
  return (
    <div className={`hud ${touchMode ? 'touch' : ''} ${combat ? 'combat' : ''}`}>
      {lowHealth && <div className="vignette" aria-hidden="true" />}
      {combat && <DamageIndicator />}
      <div className="hud-top-left">
        <div className="mode-chip">
          <span className="mode-name">{info.name.toUpperCase()}{combat ? ` · ${(info.sub ?? info.difficulty).toUpperCase()}` : ''}</span>
          <span className="mode-arena">{(info.arena ?? 'Neon Circuit').toUpperCase()}</span>
        </div>
        {combat && <Scoreboard standings={hud.standings} compact={touchMode} />}
        {combat && touchMode && <KillFeed />}
      </div>
      {combat && <MatchTimer hud={hud} online={info.online} />}
      {info.online && <LobbyPanel game={game} />}
      {screen === 'playing' && (
        <button type="button" className="hud-pause" aria-label="Pause" onClick={() => game.pause()}>
          <span /><span />
        </button>
      )}
      {combat && (
        <div className="hud-top-right">
          <Minimap game={game} />
          {!touchMode && <KillFeed />}
        </div>
      )}
      <Toasts />
      {combat && <Countdown hud={hud} />}
      <Banner />
      {combat && <HitMarker />}
      {combat && <DeathOverlay hud={hud} />}
      {hud.flipped && !touchMode && <div className="hint-recover">Press <kbd>R</kbd> to recover</div>}
      {combat && hud.alive && (
        <div className="hud-bottom-left">
          <Vitals hud={hud} />
        </div>
      )}
      <div className="hud-bottom-center">
        <DriftMeter hud={hud} cfg={cfg} />
        {/* On touch screens the ability buttons carry the loadout instead. */}
        {combat && hud.alive && !touchMode && <AbilityBar hud={hud} game={game} touchMode={touchMode} />}
      </div>
      {/* On touch screens the NITRO button shows the tank, and speed stays off the screen. */}
      {!touchMode && (
        <div className="hud-bottom-right">
          <Speedometer speed={hud.speed} boosting={hud.boosting} />
          <NitroMeter nitro={hud.nitro} active={hud.nitroActive} />
        </div>
      )}
      {showHelp && !touchMode && (
        <div className="hud-help">
          <ControlsCard compact />
        </div>
      )}
    </div>
  );
}
