import { useEffect, useRef, useState } from 'react';
import { useGameStore } from './store.js';
import {
  canFullscreen, enterPlayMode, isFullscreen, isFullscreenPending, isHandheld, isPortrait, onScreenModeChange,
} from '../core/screenMode.js';

const read = () => ({
  handheld: isHandheld(),
  portrait: isPortrait(),
  fullscreen: isFullscreen() || isFullscreenPending(),
  canFullscreen: canFullscreen(),
});

function PhoneIcon() {
  return (
    <svg className="gate-phone" viewBox="0 0 64 64" aria-hidden="true">
      <rect x="20" y="6" width="24" height="52" rx="5" fill="none" stroke="currentColor" strokeWidth="3.5" />
      <circle cx="32" cy="51" r="2.4" fill="currentColor" />
    </svg>
  );
}

function FullscreenIcon() {
  return (
    <svg className="gate-phone" viewBox="0 0 64 64" aria-hidden="true">
      <path d="M8 24V8h16M40 8h16v16M56 40v16H40M24 56H8V40" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="square" />
      <rect x="22" y="24" width="20" height="16" rx="2" fill="currentColor" opacity="0.35" />
    </svg>
  );
}

/**
 * Phones and tablets play in landscape, fullscreen where the browser allows it.
 * In portrait this covers the game and asks for a turn; if fullscreen is left during
 * a match (back gesture, notification), the match pauses until the player taps back in.
 */
export default function MobileGate({ game }) {
  const [mode, setMode] = useState(read);
  const screen = useGameStore((s) => s.screen);
  const pausedByGate = useRef(false);

  useEffect(() => onScreenModeChange(() => setMode(read())), []);

  const inMatch = screen === 'playing' || screen === 'paused';
  const rotate = mode.handheld && mode.portrait && screen !== 'loading' && screen !== 'error';
  const fullscreen = mode.handheld && !rotate && inMatch && mode.canFullscreen && !mode.fullscreen;
  const blocked = rotate || fullscreen;

  useEffect(() => {
    if (blocked && screen === 'playing') {
      pausedByGate.current = true;
      game.pause();
    }
    if (!inMatch) pausedByGate.current = false;
  }, [blocked, screen, inMatch, game]);

  if (!blocked) return null;

  const enter = () => {
    enterPlayMode().then(() => {
      // Back into the race only if the gate stopped it and the device is the right way round.
      if (pausedByGate.current && !isPortrait() && useGameStore.getState().screen === 'paused') {
        pausedByGate.current = false;
        game.resume();
      }
    });
  };

  return (
    <div className="overlay mobile-gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
      <div className="gate-panel">
        {rotate ? (
          <>
            <div className="gate-icon rotate"><PhoneIcon /></div>
            <h2 id="gate-title">Turn your phone sideways</h2>
            <p>Nitro Mayhem plays in landscape.</p>
            {mode.canFullscreen && (
              <button type="button" className="btn btn-primary" onClick={enter}>
                <span>Play fullscreen</span>
              </button>
            )}
          </>
        ) : (
          <>
            <div className="gate-icon"><FullscreenIcon /></div>
            <h2 id="gate-title">Match paused</h2>
            <p>On phones Nitro Mayhem plays in fullscreen.</p>
            <button type="button" className="btn btn-primary" autoFocus onClick={enter}>
              <span>Back to fullscreen</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
