import { useEffect, useRef, useState } from 'react';
import { NET, isRoomCode, normalizeRoomCode, randomGuestName } from '@nitro/shared';
import { useGameStore } from './store.js';

/** Copies text; falls back to a hidden text area where the clipboard API is blocked (iframes). */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** A room code from whatever was typed or pasted: the code itself, or an invite link. */
function codeFromText(text) {
  const link = /[?&]room=([^&#\s]+)/i.exec(text);
  return normalizeRoomCode(link ? link[1] : text).slice(0, NET.codeLength);
}

/** The player's online name, with a button for a new random one. */
export function NameRow() {
  const name = useGameStore((s) => s.settings.playerName);
  const update = useGameStore((s) => s.updateSettings);
  return (
    <div className="name-row">
      <span className="setting-label">Your name</span>
      <span className="name-value" data-testid="player-name">{name}</span>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => update({ playerName: randomGuestName() })}>
        <span>New name</span>
      </button>
    </div>
  );
}

/** Private rooms: make one (with or without bots) or join a friend's by code. */
export function PrivateRoomDialog({ game, onClose }) {
  const invite = useGameStore((s) => s.inviteCode);
  const busy = useGameStore((s) => s.busy);
  const error = useGameStore((s) => s.onlineError);
  const [bots, setBots] = useState(true);
  const [code, setCode] = useState(invite ?? '');
  const panel = useRef(null);
  const codeInput = useRef(null);
  useEffect(() => {
    if (invite) codeInput.current?.focus();
    else panel.current?.focus({ preventScroll: true });
  }, [invite]);
  const normalized = normalizeRoomCode(code);
  const valid = isRoomCode(normalized);
  const join = (e) => {
    e.preventDefault();
    if (valid && !busy) game.startOnline('join', { code: normalized });
  };
  return (
    <div
      className="overlay private-room-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="private-room-heading"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <div className="panel pause-panel private-room" ref={panel} tabIndex={-1}>
        <h2 id="private-room-heading">Private room</h2>
        <NameRow />
        <div className="pr-columns">
          <section className="pr-section">
            <h3>Create a room</h3>
            <p className="pr-help">Share the code with friends. Up to {NET.maxPlayers} players.</p>
            <div className="setting-row">
              <span className="setting-label">Bots</span>
              <div className="segmented" role="radiogroup" aria-label="Bots in the room">
                <button type="button" role="radio" aria-checked={bots} className={bots ? 'active' : ''} onClick={() => setBots(true)}>On</button>
                <button type="button" role="radio" aria-checked={!bots} className={!bots ? 'active' : ''} onClick={() => setBots(false)}>Off</button>
              </div>
            </div>
            <p className="pr-help">{bots ? 'Bots fill the empty seats when you start.' : 'Only real players. You need at least one friend to start.'}</p>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => game.startOnline('create', { bots })}>
              <span>{busy ? 'Connecting…' : 'Create room'}</span>
            </button>
          </section>
          <form className="pr-section" onSubmit={join}>
            <h3>Join a friend</h3>
            <label className="pr-help" htmlFor="room-code">Room code</label>
            <input
              id="room-code"
              ref={codeInput}
              className="code-input"
              value={code}
              onChange={(e) => setCode(codeFromText(e.target.value))}
              placeholder="ABCDE"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              aria-invalid={code.length > 0 && !valid}
            />
            <button type="submit" className="btn btn-secondary" disabled={!valid || busy}>
              <span>{busy ? 'Connecting…' : 'Join room'}</span>
            </button>
          </form>
        </div>
        {error && <p className="online-error" role="alert">{error}</p>}
        <div className="pause-actions title-settings-actions">
          <button type="button" className="btn btn-ghost" data-sound="back" onClick={onClose}><span>Close</span></button>
        </div>
      </div>
    </div>
  );
}

function RoomCode({ game, code }) {
  const [copied, setCopied] = useState('');
  const copy = async (what) => {
    const ok = await copyText(what === 'link' ? game.inviteLink() : code);
    setCopied(ok ? what : 'failed');
    setTimeout(() => setCopied(''), 1800);
  };
  return (
    <div className="room-code">
      <span className="room-code-label">Room code</span>
      <span className="room-code-value" data-testid="room-code">{code}</span>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => copy('code')}>
        <span>{copied === 'code' ? 'Copied' : 'Copy code'}</span>
      </button>
      <button type="button" className="btn btn-ghost btn-small" onClick={() => copy('link')}>
        <span>{copied === 'link' ? 'Copied' : 'Copy link'}</span>
      </button>
      {copied === 'failed' && <span className="room-code-note">Copy blocked here: tell your friends the code.</span>}
    </div>
  );
}

const secs = (t) => Math.max(0, Math.ceil(t));

/** Before a match and after it: who is here, when it starts, and the room code to share. */
export function LobbyPanel({ game }) {
  const online = useGameStore((s) => s.online);
  if (!online || online.status === 'connecting') return null;
  const { phase, isPrivate, autoStart, isHost, humans, botsEnabled, timeLeft, code, players } = online;
  if (phase !== 'waiting' && phase !== 'ended') return null;
  let status;
  if (phase === 'ended') status = 'Match over. Back to the lobby in a moment.';
  else if (autoStart) status = timeLeft >= 0 ? `Match starts in ${secs(timeLeft)}s · bots fill the empty seats` : 'Starting…';
  else if (isHost) status = botsEnabled ? 'Start when your friends are in. Bots fill the empty seats.' : 'Start when your friends are in. Bots are off.';
  else status = 'Waiting for the host to start the match.';
  const canStart = isHost && phase === 'waiting' && (botsEnabled || humans >= 2);
  return (
    <div className="lobby-panel" role="status" aria-live="polite">
      <div className="lobby-title">
        <span>{isPrivate ? 'Private room' : 'Quick Play'}</span>
        <span className="lobby-count">{humans}/{NET.maxPlayers} players</span>
      </div>
      <div className="lobby-status">{status}</div>
      {isPrivate && phase === 'waiting' && <RoomCode game={game} code={code} />}
      <ul className="lobby-players" aria-label="Players in the room">
        {players.filter((p) => !p.isBot).map((p) => (
          <li key={p.id} className={`${p.me ? 'me' : ''} ${p.connected ? '' : 'away'}`} style={{ '--paint': p.paint }}>
            <i className="sb-dot" />{p.name}{p.me ? ' (you)' : ''}{p.connected ? '' : ' · reconnecting'}
          </li>
        ))}
      </ul>
      {isHost && phase === 'waiting' && !autoStart && (
        <button type="button" className="btn btn-primary btn-small lobby-start" disabled={!canStart} onClick={() => game.startRoomMatch()}>
          <span>{canStart ? 'Start match' : 'Need one more player'}</span>
        </button>
      )}
    </div>
  );
}

/** Round-trip time to the server, coloured by how it will feel. */
export function PingChip() {
  const ping = useGameStore((s) => s.online?.ping ?? 0);
  const status = useGameStore((s) => s.online?.status);
  if (!status || status === 'connecting') return null;
  const tone = ping < 90 ? 'good' : ping < 180 ? 'ok' : 'bad';
  return <span className={`ping-chip ${tone}`} aria-label={`Ping ${ping} milliseconds`}>{ping} ms</span>;
}

/** Connection trouble during an online match: reconnecting, or gone for good. */
export function ConnectionOverlay({ game }) {
  const online = useGameStore((s) => s.online);
  const busy = useGameStore((s) => s.busy);
  if (!online) return null;
  if (online.status === 'reconnecting') {
    return (
      <div className="net-banner" role="alert">
        <div className="spinner" aria-hidden="true" />
        <span>Connection lost. Reconnecting…</span>
      </div>
    );
  }
  if (online.status !== 'closed') return null;
  return (
    <div className="overlay net-closed" role="alertdialog" aria-modal="true" aria-labelledby="net-closed-title">
      <div className="panel graphics-lost-panel">
        <h2 id="net-closed-title">Disconnected</h2>
        <p>{online.closeReason ?? 'The connection to the game server ended. Your progress from finished matches is saved.'}</p>
        <button type="button" className="btn btn-primary" autoFocus disabled={busy} onClick={() => game.quitToTitle()}>
          <span>Main menu</span>
        </button>
      </div>
    </div>
  );
}
