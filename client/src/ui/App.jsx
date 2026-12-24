import { useEffect, useState } from 'react';
import { getArena } from '@nitro/shared';
import { isHandheld } from '../core/screenMode.js';
import { useGameStore } from './store.js';
import TitleScreen from './TitleScreen.jsx';
import Hud from './Hud.jsx';
import PauseMenu from './PauseMenu.jsx';
import TouchControls from './TouchControls.jsx';
import ResultsScreen from './ResultsScreen.jsx';
import MobileGate from './MobileGate.jsx';
import GarageScreen from './GarageScreen.jsx';
import ChallengesScreen from './ChallengesScreen.jsx';
import { ConnectionOverlay } from './OnlineUI.jsx';

// One tip shows while the game loads, worded for the controls the device has.
const TIPS = {
  keys: [
    <>Hold <b>Space</b> while steering to drift. Longer drifts charge bigger boosts.</>,
    <>Magenta <b>pods</b> unlock new abilities. Switch between them with <b>Q</b>.</>,
    <>Flipped over? Press <b>R</b> to get back on your wheels.</>,
  ],
  touch: [
    <>Hold <b>DRIFT</b> while steering. Longer drifts charge bigger boosts.</>,
    <>Magenta <b>pods</b> unlock new abilities. Tap <b>NEXT</b> to switch between them.</>,
    <>Flipped over? Tap <b>RECOVER</b> to get back on your wheels.</>,
  ],
  both: [
    <>Drifts, big landings, gates and lime <b>capsules</b> all charge your energy.</>,
    <>Takedowns score the most, but <b>assists</b> count too.</>,
  ],
};

function LoadingScreen() {
  const progress = useGameStore((s) => s.loadingProgress);
  const arenaName = useGameStore((s) => getArena(s.settings.arena).name);
  const [tip] = useState(() => {
    const list = [...(isHandheld() ? TIPS.touch : TIPS.keys), ...TIPS.both];
    return list[Math.floor(Math.random() * list.length)];
  });
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="logo logo-sm">
        <span className="logo-nitro">NITRO</span>
        <span className="logo-mayhem">MAYHEM</span>
      </div>
      <div className="loading-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      <div className="loading-label">Building {arenaName}</div>
      <p className="loading-tip">{tip}</p>
    </div>
  );
}

const ERROR_TEXT = {
  startup: {
    title: 'Could not start the game',
    body: 'Something went wrong while loading. Reload to try again. If it keeps happening, try an up-to-date Chrome, Edge, Firefox or Safari.',
  },
  webgl: {
    title: 'Graphics are not available',
    body: 'Nitro Mayhem needs WebGL 2. Check that hardware acceleration is turned on in your browser settings and close other heavy tabs, then reload. If the graphics driver crashed recently, restarting the browser helps.',
  },
  'gpu-lost': {
    title: 'Graphics stopped responding',
    body: 'The graphics driver reset and the game could not get it back. Reload the page to keep playing.',
  },
};

function ErrorScreen() {
  const error = useGameStore((s) => s.loadError);
  const kind = useGameStore((s) => s.errorKind);
  const text = ERROR_TEXT[kind] || ERROR_TEXT.startup;
  return (
    <div className="loading-screen" role="alert">
      <div className="panel error-panel">
        <h2>{text.title}</h2>
        <p>{text.body}</p>
        <code>{error}</code>
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Reload</button>
      </div>
    </div>
  );
}

function GraphicsLostOverlay() {
  return (
    <div className="overlay graphics-lost" role="alert" aria-live="assertive">
      <div className="panel graphics-lost-panel">
        <div className="spinner" aria-hidden="true" />
        <h2>Restoring graphics</h2>
        <p>The graphics driver reset. The game is paused and will be back in a moment.</p>
      </div>
    </div>
  );
}

function FpsCounter() {
  const show = useGameStore((s) => s.settings.showFps);
  const fps = useGameStore((s) => s.fps);
  if (!show) return null;
  return <div className="fps-counter">{fps} FPS</div>;
}

export default function App({ game }) {
  const screen = useGameStore((s) => s.screen);
  const touchMode = useGameStore((s) => s.touchMode);
  const setTouchMode = useGameStore((s) => s.setTouchMode);
  const graphicsLost = useGameStore((s) => s.graphicsLost);

  // Interface sounds for every button: a tick on mouse hover, a click on press.
  useEffect(() => {
    const buttonOf = (e) => (e.target instanceof Element ? e.target.closest('button, [role="radio"], [role="switch"]') : null);
    const onOver = (e) => {
      const b = buttonOf(e);
      if (!b || b.disabled || e.pointerType !== 'mouse') return;
      if (e.relatedTarget instanceof Node && b.contains(e.relatedTarget)) return;
      game.audio.ui('uiHover');
    };
    const onClick = (e) => {
      const b = buttonOf(e);
      if (!b || b.disabled || b.closest('.touch-controls')) return;
      game.audio.ui(b.dataset.sound === 'back' ? 'uiBack' : 'uiClick');
    };
    window.addEventListener('pointerover', onOver);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('pointerover', onOver);
      window.removeEventListener('click', onClick, true);
    };
  }, [game]);

  // Touch controls and the touch HUD size themselves from the screen height:
  // --b is one button unit (1% of the height, capped), --hs scales HUD panels.
  useEffect(() => {
    const apply = () => {
      const h = window.innerHeight;
      const root = document.documentElement.style;
      root.setProperty('--b', `${Math.min(4.6, h / 100).toFixed(2)}px`);
      root.setProperty('--hs', Math.max(0.58, Math.min(1, h / 620)).toFixed(3));
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, []);

  // Switch control hints to whatever the player last touched.
  useEffect(() => {
    const onTouch = () => setTouchMode(true);
    const onKey = () => setTouchMode(false);
    window.addEventListener('touchstart', onTouch, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('touchstart', onTouch);
      window.removeEventListener('keydown', onKey);
    };
  }, [setTouchMode]);

  const inGame = screen === 'playing' || screen === 'paused';
  return (
    <div className={`ui ui-${screen}`}>
      {screen === 'loading' && <LoadingScreen />}
      {screen === 'error' && <ErrorScreen />}
      {(screen === 'title' || screen === 'challenges') && <TitleScreen game={game} />}
      {screen === 'challenges' && <ChallengesScreen game={game} />}
      {screen === 'garage' && <GarageScreen game={game} />}
      {inGame && <Hud game={game} />}
      {screen === 'playing' && touchMode && <TouchControls game={game} />}
      {screen === 'paused' && <PauseMenu game={game} />}
      {screen === 'results' && <ResultsScreen game={game} />}
      {(inGame || screen === 'results') && <ConnectionOverlay game={game} />}
      <FpsCounter />
      {graphicsLost && screen !== 'error' && <GraphicsLostOverlay />}
      <MobileGate game={game} />
    </div>
  );
}
