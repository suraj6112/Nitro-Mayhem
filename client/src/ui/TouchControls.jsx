import { useEffect, useRef, useState } from 'react';
import { useGameStore } from './store.js';
import AbilityIcon from './AbilityIcon.jsx';

const PAD_RANGE = 64; // pixels of drag for full steering lock

/** Pointer capture keeps a held control working when the finger slides off it. Some
 *  browsers throw for synthetic or already-released pointers; the control still works
 *  without capture, so a failure is ignored. */
function capture(e) {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    /* capture is an enhancement only */
  }
}

function HoldButton({ className, label, sub, onChange, style, children }) {
  const [down, setDown] = useState(false);
  const set = (v) => {
    setDown(v);
    onChange(v);
  };
  return (
    <button
      type="button"
      className={`touch-btn ${className} ${down ? 'down' : ''}`}
      style={style}
      onPointerDown={(e) => {
        e.preventDefault();
        capture(e);
        set(true);
      }}
      onPointerUp={() => set(false)}
      onPointerCancel={() => set(false)}
      onLostPointerCapture={() => set(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
      <span className="touch-label">{label}</span>
      {sub && <span className="touch-sub">{sub}</span>}
    </button>
  );
}

/** Nitro: the ring around the button is the tank. */
function NitroButton({ touch }) {
  const nitro = useGameStore((s) => s.hud.nitro);
  const active = useGameStore((s) => s.hud.nitroActive);
  return (
    <HoldButton
      className={`btn-nitro ${active ? 'active' : ''} ${nitro < 0.05 ? 'empty' : ''}`}
      label="NITRO"
      style={{ '--fill': nitro.toFixed(3) }}
      onChange={(v) => { touch.nitro = v; }}
    >
      <i className="nitro-ring" aria-hidden="true" />
    </HoldButton>
  );
}

function SteerPad({ touch }) {
  const zone = useRef(null);
  const origin = useRef(null);
  const [knob, setKnob] = useState(null);

  const release = (e) => {
    // A second finger lifting inside the pad must not cancel the steering finger.
    if (e && origin.current && e.pointerId !== origin.current.id) return;
    origin.current = null;
    touch.steer = 0;
    setKnob(null);
  };

  return (
    <div
      ref={zone}
      className="steer-zone"
      aria-label="Steering pad"
      onPointerDown={(e) => {
        if (origin.current) return;
        e.preventDefault();
        capture(e);
        const rect = zone.current.getBoundingClientRect();
        origin.current = { id: e.pointerId, x: e.clientX };
        setKnob({ left: e.clientX - rect.left, top: e.clientY - rect.top, dx: 0 });
      }}
      onPointerMove={(e) => {
        const o = origin.current;
        if (!o || e.pointerId !== o.id) return;
        const dx = Math.max(-PAD_RANGE, Math.min(PAD_RANGE, e.clientX - o.x));
        touch.steer = dx / PAD_RANGE;
        setKnob((k) => (k ? { ...k, dx } : k));
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      {knob ? (
        <div className="steer-base" style={{ left: knob.left, top: knob.top }}>
          <div className="steer-knob" style={{ transform: `translate(${knob.dx}px, 0)` }} />
        </div>
      ) : (
        <div className="steer-hint">
          <span>◀</span> STEER <span>▶</span>
        </div>
      )}
    </div>
  );
}

/** Fires the selected ability; shows its icon, cooldown sweep and energy cost. */
function AbilityButton({ input }) {
  const slots = useGameStore((s) => s.hud.slots);
  const energy = useGameStore((s) => s.hud.energy);
  const alive = useGameStore((s) => s.hud.alive);
  const denied = useGameStore((s) => s.abilityDenied);
  const [down, setDown] = useState(false);
  const [shake, setShake] = useState(false);
  // Not enough energy, or cooling down: a short shake, like the keyboard ability bar.
  useEffect(() => {
    if (!denied) return undefined;
    setShake(true);
    const t = setTimeout(() => setShake(false), 320);
    return () => clearTimeout(t);
  }, [denied]);
  const selected = slots.find((s) => s.selected);
  const shown = !!selected && alive;
  // A finger still on the button when it disappears must not leave the ability held.
  useEffect(() => {
    if (!shown) {
      input.touch.ability = false;
      setDown(false);
    }
  }, [shown, input]);
  useEffect(() => () => { input.touch.ability = false; }, [input]);
  if (!shown) return null;
  const cooling = selected.cooldown > 0;
  const short = energy < selected.cost;
  const release = () => {
    setDown(false);
    input.touch.ability = false;
  };
  return (
    <button
      type="button"
      className={`touch-btn btn-ability ${down ? 'down' : ''} ${!cooling && !short ? 'ready' : ''} ${short ? 'short' : ''} ${shake ? 'denied' : ''}`}
      style={{ '--ability': selected.color, '--cd': cooling ? selected.cooldown / selected.cooldownMax : 0 }}
      aria-label={`Use ${selected.name}`}
      onPointerDown={(e) => {
        e.preventDefault();
        capture(e);
        setDown(true);
        input.touch.ability = true;
        input.tap('ability');
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      <AbilityIcon id={selected.id} color={selected.color} />
      <span className="touch-sub">{cooling ? `${Math.ceil(selected.cooldown)}s` : `${selected.cost} EN`}</span>
    </button>
  );
}

/** Switches to the next ability in the loadout, and shows which one that is. */
function CycleButton({ input }) {
  const slots = useGameStore((s) => s.hud.slots);
  const alive = useGameStore((s) => s.hud.alive);
  if (slots.length < 2 || !alive) return null;
  const at = Math.max(0, slots.findIndex((s) => s.selected));
  const next = slots[(at + 1) % slots.length];
  return (
    <button
      type="button"
      className="touch-btn btn-cycle"
      style={{ '--ability': next.color }}
      aria-label={`Switch to ${next.name}`}
      onPointerDown={(e) => {
        e.preventDefault();
        input.tap('cycle');
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <AbilityIcon id={next.id} color={next.color} />
      <span className="touch-sub">NEXT</span>
    </button>
  );
}

export default function TouchControls({ game }) {
  const touch = game.input.touch;
  const flipped = useGameStore((s) => s.hud.flipped);
  const combat = useGameStore((s) => s.matchInfo.combat);

  useEffect(() => () => game.input.clear(), [game]);

  return (
    <div className={`touch-controls ${combat ? 'combat' : ''}`}>
      <SteerPad touch={touch} />
      <div className={`touch-cluster ${combat ? 'combat' : ''}`}>
        <NitroButton touch={touch} />
        <HoldButton className="btn-drift" label="DRIFT" onChange={(v) => { touch.drift = v; }} />
        <HoldButton className="btn-brake" label="BRAKE" sub="REV" onChange={(v) => { touch.brake = v ? 1 : 0; }} />
        <HoldButton className="btn-gas" label="GAS" onChange={(v) => { touch.throttle = v ? 1 : 0; }} />
        {combat && <AbilityButton input={game.input} />}
        {combat && <CycleButton input={game.input} />}
      </div>
      {flipped && (
        <button type="button" className="touch-recover" onClick={() => game.input.tap('recover')}>
          RECOVER
        </button>
      )}
    </div>
  );
}
