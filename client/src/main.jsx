import { createRoot } from 'react-dom/client';
import { Game } from './core/Game.js';
import App from './ui/App.jsx';
import { useGameStore } from './ui/store.js';
import './ui/styles.css';

const game = new Game(document.getElementById('game-root'));

createRoot(document.getElementById('ui-root')).render(<App game={game} />);

game.init().catch((err) => {
  console.error(err);
  const message = err?.message || String(err);
  useGameStore.getState().setError(message, /webgl/i.test(message) ? 'webgl' : 'startup');
});

// Test hook: read-only telemetry for automated browser tests (dev builds, or ?debug).
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  window.__nitro = { game, telemetry: () => game.telemetry() };
}
