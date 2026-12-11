import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PlayersPage from './pages/PlayersPage';
import ErrorScreen from './components/ErrorScreen';
import './styles.css';
import { applyLite } from './lib/lite';

applyLite();

// The players screen is a separate app: it never loads the DM's saved scenario.
const isPlayers = () => window.location.hash.replace(/^#\/?/, '') === 'players';
const players = isPlayers();
window.addEventListener('hashchange', () => {
  // Give a pending autosave a moment to finish before swapping apps.
  if (isPlayers() !== players) setTimeout(() => window.location.reload(), 150);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorScreen>{players ? <PlayersPage /> : <App />}</ErrorScreen>
  </StrictMode>,
);
