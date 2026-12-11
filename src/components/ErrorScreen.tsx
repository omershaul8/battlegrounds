import { Component, type ReactNode } from 'react';
import { APP_VERSION } from '../version';

interface State {
  error: Error | null;
}

/** Instead of a blank page when something breaks: what went wrong, and ways out. */
export default class ErrorScreen extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    const perfOff = () => {
      try {
        localStorage.removeItem('battlegrounds:perf');
      } catch {
        /* storage unavailable */
      }
      location.replace(location.pathname);
    };
    const toCampaigns = () => {
      try {
        localStorage.removeItem('battlegrounds:active');
      } catch {
        /* storage unavailable */
      }
      location.replace(`${location.pathname}#campaigns`);
    };
    return (
      <div className="error-screen" role="alert">
        <h1>Something went wrong</h1>
        <p>The page hit an error. Your campaigns are still saved. Please send this to the developer:</p>
        <pre>{`v${APP_VERSION} · ${navigator.userAgent}\n${location.href}\n\n${e.name}: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 8).join('\n')}`}</pre>
        <div className="row">
          <button type="button" className="primary" onClick={() => location.reload()}>Reload</button>
          <button type="button" onClick={toCampaigns}>Back to campaigns</button>
          <button type="button" onClick={perfOff}>Turn off the performance readout</button>
        </div>
      </div>
    );
  }
}
