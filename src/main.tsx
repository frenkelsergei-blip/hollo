import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
// Bundled fonts (offline)
import '@fontsource-variable/rubik';
import '@fontsource-variable/inter';
import '@fontsource-variable/heebo';
import '@fontsource-variable/frank-ruhl-libre';
import '@fontsource-variable/fraunces/full.css';
import './index.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import '@fontsource-variable/dm-sans';
import './styles/studio.css';
import './styles/studio/core.css';
import './styles/studio/shell.css';
import './styles/studio/dashboard.css';
import './styles/studio/discover.css';
import './styles/studio/automations.css';
import './styles/studio/brain.css';
import './styles/studio/settings.css';
import './styles/studio/settings2.css';
import './styles/studio/widget.css';
import './styles/studio/conversations.css';
import './styles/studio/connections.css';
import './styles/studio/needs.css';
import './styles/studio/projects.css';
import './styles/studio/meetings.css';
import './styles/studio/home.css';
import './styles/studio/onboarding.css';
import './styles/studio/subnav.css';
import './styles/companion.css';
import './styles/phone.css';
import './styles/rtl.css';

async function boot() {
  // In a plain browser (design preview) there is no Electron bridge: use sample data instead
  if (import.meta.env.DEV && !(window as unknown as { hollo?: unknown }).hollo) {
    const { installMockBridge } = await import('./dev/mockBridge');
    installMockBridge();
  }
  // iOS Home Screen app: the reported viewport is short by the status bar, which leaves a gap under
  // the tab bar. Size the app to the real screen instead.
  const standalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  if (standalone) {
    const root = document.documentElement;
    root.classList.add('orion-standalone');
    const fit = () => {
      const portrait = window.matchMedia('(orientation: portrait)').matches;
      const h = portrait ? Math.max(window.screen.height, window.screen.width) : Math.min(window.screen.height, window.screen.width);
      root.style.setProperty('--app-h', `${Math.max(h, window.innerHeight)}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', () => setTimeout(fit, 250));
  }
  // Screens and cards of the extensions kept in a folder on the computer (e.g. a family hub), before the
  // first draw so their tabs and cards are there from the start
  try {
    const { loadLocalExtensions } = await import('./extensionHost');
    await loadLocalExtensions();
  } catch (err) {
    console.error('[extensions]', err);
  }
  // Load custom characters/wardrobe before the first frame (bounded at 1.2s) so the saved companion
  // renders immediately with no flash of the default look.
  try {
    await Promise.race([
      import('./components/avatar/companion/library').then((m) => m.reloadCharacterLibrary()),
      new Promise<void>((r) => setTimeout(r, 1200)),
    ]);
  } catch {
    // built-in wardrobe still works
  }
  // Window chrome differs: macOS draws its buttons top-left, Windows top-right over the page (on paired phones window.hollo.platform is a Proxy function, not a string)
  if (typeof window.hollo?.platform === 'string') document.documentElement.dataset.host = window.hollo.platform;
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </React.StrictMode>
  );
}

void boot();
