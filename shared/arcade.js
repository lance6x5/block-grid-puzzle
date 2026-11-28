// Family Arcade kit: one-call bootstrap. A game does:
//
//   import config from './arcade.config.js';
//   import { bootArcade } from './shared/arcade.js';
//   const kit = bootArcade(config);
//   // kit.store, kit.scores, kit.audio, kit.fx, kit.ui, kit.createEngine, kit.createInput
//   kit.ui.bind({ canPause, onPause, onResume, onRestart, onModeChange });
//   kit.expose({ forceGameOver, getState });   // test hooks used by the smoke test
//
// It applies the theme, wires the page chrome, adds the "Install app" button, registers the
// service worker, and loads the anonymous visit counter. No game logic lives here.

import { createStore, createScores } from './scores.js';
import { createAudio } from './audio.js';
import { createFx } from './fx.js';
import { createUI } from './ui.js';
import { createEngine } from './engine.js';
import { createInput } from './input.js';
import { fetchVisits, formatVisits, counterKey } from './visits.js';
import { initInstallButton } from './install.js';

/** Validate the per-game config early so mistakes show up in the console during development. */
export function validateConfig(config) {
  const errors = [];
  if (!config || typeof config !== 'object') return ['config missing'];
  if (!/^[a-z0-9][a-z0-9-]*$/.test(config.id || '')) errors.push('id must be the repo/folder name (lowercase, dashes)');
  if (!config.brand) errors.push('brand is required');
  if (!/^\d+\.\d+\.\d+$/.test(config.version || '')) errors.push('version must be MAJOR.MINOR.PATCH (import it from ./version.js)');
  if (!/^[\w.-]+\/[\w.-]+$/.test(config.repo || '')) errors.push('repo must be "owner/name"');
  if (!config.howToPlay) errors.push('howToPlay is required');
  return errors;
}

export function registerServiceWorker(path = './sw.js') {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  const go = () => navigator.serviceWorker.register(path, { scope: './' }).catch((e) => console.info('[arcade] service worker not registered:', e?.message));
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
}

export function bootArcade(config) {
  const problems = validateConfig(config);
  if (problems.length) console.warn('[arcade] config problems:', problems.join('; '));

  // "Install app" button (only when the browser says the game is installable, or iOS instructions).
  // Called first because beforeinstallprompt can fire right after load. Disable with install: false.
  if (config.install !== false) {
    try {
      initInstallButton({ appName: config.brand, selector: config.install?.selector || '.arcade-header .controls' });
    } catch {
      /* never block the game */
    }
  }

  const store = createStore(config.id);
  const scores = createScores(store, { lowerIsBetter: !!config.lowerIsBetter });
  const audio = createAudio({ volume: config.volume ?? 0.35 });
  const fx = createFx();
  const ui = createUI({ config, scores, audio, store });

  if (config.serviceWorker !== false) registerServiceWorker(config.serviceWorker || './sw.js');

  if (config.counter !== false) {
    const owner = config.counter?.owner || config.repo.split('/')[0];
    fetchVisits({ key: counterKey(owner, config.id), sessionFlag: `familyArcade:${config.id}:visit-counted` }).then((n) => {
      if (n !== null) ui.setVisits(`${formatVisits(n)} visits`);
    });
  }

  const hooks = {};
  const kit = {
    config,
    store,
    scores,
    audio,
    fx,
    ui,
    createEngine,
    createInput,
    /** Expose test hooks (forceGameOver, getState, ...) on window.__arcade for the smoke test. */
    expose(h) {
      Object.assign(hooks, h);
    }
  };
  if (typeof window !== 'undefined') window.__arcade = { config, hooks, storagePrefix: store.prefix, kit };
  return kit;
}
