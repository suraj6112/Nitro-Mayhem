import { useEffect } from 'react';
import { useGameStore } from './store.js';
import TitleScreen from './TitleScreen.jsx';
import Hud from './Hud.jsx';
import PauseMenu from './PauseMenu.jsx';
import TouchControls from './TouchControls.jsx';
import ResultsScreen from './ResultsScreen.jsx';

function LoadingScreen() {
  const progress = useGameStore((s) => s.loadingProgress);
  return (
    <div className="loading-screen" role="status" aria-live="polite">
      <div className="logo logo-sm">
        <span className="logo-nitro">NITRO</span>
        <span className="logo-mayhem">MAYHEM</span>
      </div>
      <div className="loading-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      <div className="loading-label">Building Neon Circuit</div>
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
      {screen === 'title' && <TitleScreen game={game} />}
      {inGame && <Hud game={game} />}
      {screen === 'playing' && touchMode && <TouchControls game={game} />}
      {screen === 'paused' && <PauseMenu game={game} />}
      {screen === 'results' && <ResultsScreen game={game} />}
      <FpsCounter />
      {graphicsLost && screen !== 'error' && <GraphicsLostOverlay />}
    </div>
  );
}
