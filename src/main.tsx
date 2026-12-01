import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PlayersPage from './pages/PlayersPage';
import './styles.css';

// The players screen is a separate app: it never loads the DM's saved scenario.
const isPlayers = () => window.location.hash.replace(/^#\/?/, '') === 'players';
const players = isPlayers();
window.addEventListener('hashchange', () => {
  if (isPlayers() !== players) window.location.reload();
});

createRoot(document.getElementById('root')!).render(<StrictMode>{players ? <PlayersPage /> : <App />}</StrictMode>);
