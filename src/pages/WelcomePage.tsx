import { useEffect, useState } from 'react';
import picture from '../assets/loading.webp';
import { APP_VERSION } from '../version';
import { GoogleG } from '../components/CloudBits';
import { preloadSignIn } from '../storage/googleAuth';

interface Props {
  /** Why Google sign-in can't work here (not set up, or inside the preview), or null. */
  blocked: string | null;
  /** Sign in with Google; rejects with a message to show. */
  onGoogle: () => Promise<void>;
  /** Continue without signing in: campaigns stay in this browser. */
  onLocal: () => void;
}

/** First screen: sign in with Google (campaigns in Drive) or continue with campaigns kept in this browser. */
export default function WelcomePage({ blocked, onGoogle, onLocal }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(preloadSignIn, []);
  const google = async () => {
    setBusy(true);
    setError('');
    try {
      await onGoogle();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
      setBusy(false);
    }
  };
  return (
    <div className="welcome" data-testid="welcome">
      <img className="welcome-art" src={picture} alt="" />
      <div className="welcome-shade" aria-hidden="true" />
      <div className="welcome-box">
        <h1 className="welcome-title">Battlegrounds <span className="loading-version">v{APP_VERSION}</span></h1>
        <p className="welcome-tag">Run D&amp;D battles on your own maps: tokens, fog, light, elevation and a players screen.</p>
        <button type="button" className="google-btn" id="google-sign-in" disabled={!!blocked || busy} title={blocked ?? undefined} onClick={google}>
          <GoogleG size={20} />
          {busy ? 'Signing in…' : 'Sign in with Google'}
        </button>
        {error && <p className="welcome-error" role="alert">{error}</p>}
        <button type="button" className="primary welcome-local" id="continue-local" onClick={onLocal}>Continue without signing in</button>
        <p className="welcome-note">
          {blocked ? <>{blocked} </> : null}
          Signed in, your campaigns are kept in a “Battlegrounds” folder in your own Google Drive, on any device (the site
          can only see the files it made). Without signing in, they are saved in this browser only.
        </p>
      </div>
    </div>
  );
}
