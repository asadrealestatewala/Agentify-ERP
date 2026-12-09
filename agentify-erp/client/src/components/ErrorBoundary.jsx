import { Component } from 'react';

// A screen that fails to draw no longer blanks the whole app: the person sees a short message and can reload or go home.
// A new app version that changed a page's file name (lazy-loaded chunk missing after a deploy) is fixed by one reload.
// One automatic reload per update (not one per tab for ever): see shared/staleChunk.js.
import { clearReloadMark, isStaleChunk, reloadForNewVersion } from '../staleChunk.js';

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

export default class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }

  static getDerivedStateFromError(error) { return { error }; }

  componentDidCatch(error, info) {
    console.error('[screen error]', error, info?.componentStack);
    // a missing page file after an update: reload by itself; if it fails again within seconds the message shows.
    // Offline, the file is simply not saved on this device yet: say so and try again when the signal returns.
    if (isStaleChunk(error) && !offline()) reloadForNewVersion();
  }

  componentDidMount() { this.onOnline = () => { const e = this.state.error; if (!e) return; if (isStaleChunk(e)) window.location.reload(); else this.setState({ error: null }); }; window.addEventListener('online', this.onOnline); } // a failed page file stays failed until the page reloads

  componentWillUnmount() { window.removeEventListener('online', this.onOnline); }

  componentDidUpdate(prev) {
    // moving to another screen clears the message
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (offline()) {
      return (
        <div role="alert" style={{ maxWidth: 460, margin: '12vh auto', padding: '0 16px', textAlign: 'center' }}>
          <h2 style={{ marginBottom: 8 }}>This screen is not saved on this device yet</h2>
          <p className="muted" style={{ marginBottom: 20 }}>You are offline. Screens you have opened before still work, and anything you save is kept on this device. This one opens by itself when you are back online.</p>
          <a className="btn" href="/">Go to home</a>
        </div>
      );
    }
    return (
      <div role="alert" style={{ maxWidth: 460, margin: '12vh auto', padding: '0 16px', textAlign: 'center' }}>
        <h2 style={{ marginBottom: 8 }}>This screen could not be shown</h2>
        <p className="muted" style={{ marginBottom: 20 }}>Something went wrong while drawing this page. Your data is safe. Reload to try again, or go back to the home screen.</p>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn primary" onClick={() => { clearReloadMark(); window.location.reload(); }}>Reload the page</button>
          <a className="btn" href="/">Go to home</a>
        </div>
      </div>
    );
  }
}
