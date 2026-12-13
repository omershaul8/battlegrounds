import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import PlayersPage from './pages/PlayersPage';
import JoinPage from './pages/JoinPage';
import ErrorScreen from './components/ErrorScreen';
import './styles.css';
import { applyLite } from './lib/lite';

applyLite();

// The players screen (split screen) and the join page (remote players) are separate apps: they never load the
// DM's saved data.
const appFor = () => {
  const h = window.location.hash.replace(/^#\/?/, '');
  return h === 'players' ? 'players' : h === 'join' || h.startsWith('join/') ? 'join' : 'dm';
};
const app = appFor();
// The browser tab says which screen it is (the players and join pages set their own).
if (app === 'dm') document.title = 'Battlegrounds – DM';
window.addEventListener('hashchange', () => {
  // Give a pending autosave a moment to finish before swapping apps.
  if (appFor() !== app) setTimeout(() => window.location.reload(), 150);
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorScreen>{app === 'players' ? <PlayersPage /> : app === 'join' ? <JoinPage /> : <App />}</ErrorScreen>
  </StrictMode>,
);
