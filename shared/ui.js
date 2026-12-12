// Family Arcade kit: shared page chrome, driven entirely by the per-game config.
// Wires the static skeleton in index.html (header buttons, difficulty toggle, footer) and builds
// the dialogs (How to Play, Pause, Game Over) and the Feedback menu. Game-agnostic: games call
// ui.bind({...}) with their own callbacks and ui.showGameOver({...}) when a run ends.
//
// Skeleton ids/attributes used (see index.template.html in the arcade kit):
//   #btn-help  #btn-mute  #btn-pause  #mode-kid  #mode-pro  #game (canvas)
//   [data-version]  [data-feedback]  #visits  [data-brand]

import { buildIssueUrl, repoUrl } from './feedback.js';

const ICONS = {
  help: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.2 9a3 3 0 1 1 4.3 2.7c-.9.4-1.5 1.1-1.5 2.1v.7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="18.3" r="1.5" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6" y="5" width="4.2" height="14" rx="1.2" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'
};

const THEME_VARS = {
  bg: '--bg',
  bg2: '--bg-2',
  surface: '--surface',
  text: '--text',
  muted: '--muted',
  accent: '--accent',
  accent2: '--accent-2',
  accent3: '--accent-3',
  danger: '--danger'
};

/** Apply config.theme colours as CSS custom properties (+ theme-color meta). */
export function applyTheme(theme = {}, doc = document) {
  const root = doc.documentElement;
  for (const [k, v] of Object.entries(theme)) if (THEME_VARS[k] && v) root.style.setProperty(THEME_VARS[k], v);
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (meta && theme.bg) meta.setAttribute('content', theme.bg);
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

/**
 * @param {{ config: object, scores: object, audio: object, store?: object }} deps
 */
export function createUI({ config, scores, audio, store = null }) {
  const $ = (s) => document.querySelector(s);
  const canvas = $('#game');
  const pauseKeys = config.pauseKeys || ['KeyP', 'Escape'];
  let handlers = {
    canPause: () => false,
    onPause: () => {},
    onResume: () => {},
    onRestart: () => {},
    onModeChange: () => {}
  };
  let paused = false;
  let mode = scores.getMode();
  const versionLabel = `${config.brand} v${config.version}`;

  applyTheme(config.theme);

  // ---- Version + brand text ----
  document.querySelectorAll('[data-version]').forEach((n) => (n.textContent = versionLabel));
  document.querySelectorAll('[data-brand]').forEach((n) => (n.textContent = config.brand));

  // ---- Feedback menus ----
  function feedbackMenu(idSuffix) {
    const menuId = `feedback-menu-${idSuffix}`;
    const btn = el('button', { type: 'button', class: 'link-btn feedback-toggle', 'aria-expanded': 'false', 'aria-controls': menuId, text: 'Feedback' });
    const bug = el('a', { href: buildIssueUrl(config.repo, 'bug', { version: config.version }), target: '_blank', rel: 'noopener', text: 'Report a bug' });
    const feat = el('a', { href: buildIssueUrl(config.repo, 'feature', { version: config.version }), target: '_blank', rel: 'noopener', text: 'Request a feature' });
    const menu = el('div', { id: menuId, class: 'feedback-menu', hidden: true },
      el('ul', {}, el('li', {}, bug), el('li', {}, feat)),
      el('p', { class: 'feedback-note', text: "Opens GitHub — a free GitHub account is required. Don't include personal data." })
    );
    const close = () => {
      menu.hidden = true;
      btn.setAttribute('aria-expanded', 'false');
    };
    btn.addEventListener('click', () => {
      const open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      if (open) bug.focus();
    });
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        btn.focus();
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) close();
    });
    return el('div', { class: 'feedback' }, btn, menu);
  }
  document.querySelectorAll('[data-feedback]').forEach((slot, i) => slot.replaceChildren(feedbackMenu(`f${i}`)));

  // ---- Dialog helpers ----
  function dialog(id, labelText, extraClass = '') {
    const title = el('h2', { id: `${id}-title`, text: labelText });
    const body = el('div', { class: 'dialog-body' });
    const d = el('dialog', { id, class: `arcade-dialog ${extraClass}`, 'aria-labelledby': `${id}-title` }, title, body);
    document.body.append(d);
    return { d, title, body };
  }
  const openDialogs = () => [...document.querySelectorAll('dialog.arcade-dialog[open]')];
  function focusGame() {
    if (openDialogs().length) return;
    try {
      canvas?.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  }
  function show(d) {
    if (!d.open) {
      try {
        d.showModal();
      } catch {
        d.setAttribute('open', '');
      }
    }
    // Start at the top (long How to Play text) but put focus on the main action.
    d.scrollTop = 0;
    d.querySelector('.btn-primary')?.focus({ preventScroll: true });
  }
  function hide(d) {
    if (d.open) d.close();
    setTimeout(focusGame, 0);
  }

  // ---- How to Play ----
  const help = dialog('help-dialog', `How to play ${config.brand}`, 'help');
  (function buildHelp() {
    const h = config.howToPlay || {};
    const list = (rows) => el('dl', { class: 'controls-list' }, rows.map(([k, v]) => [el('dt', {}, el('kbd', { text: k })), el('dd', { text: v })]));
    help.body.append(
      h.goal ? el('p', { class: 'help-goal', text: h.goal }) : null,
      h.keyboard?.length ? el('section', {}, el('h3', { text: 'Keyboard' }), list(h.keyboard)) : null,
      h.touch?.length ? el('section', {}, el('h3', { text: 'Touch & mouse' }), list(h.touch)) : null,
      el('section', { class: 'help-modes' },
        el('h3', { text: 'Kid Mode vs. Pro Mode' }),
        el('p', {}, el('strong', { text: 'Kid Mode: ' }), h.kid || 'Slower and more forgiving.'),
        el('p', {}, el('strong', { text: 'Pro Mode: ' }), h.pro || 'Faster and tougher.'),
        el('p', { class: 'muted', text: 'Kid and Pro best scores are saved separately on this device.' })
      ),
      h.tips?.length ? el('section', {}, el('h3', { text: 'Tips' }), el('ul', {}, h.tips.map((t) => el('li', { text: t })))) : null,
      el('p', { class: 'muted', text: 'Pause any time with P, Esc or the pause button.' }),
      el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'btn btn-primary', text: "Let's play!", onclick: () => closeHelp() }))
    );
  })();
  function showHelp() {
    if (handlers.canPause() && !paused) pause();
    show(help.d);
  }
  function closeHelp() {
    scoresStoreSet('seenHelp', '1');
    hide(help.d);
  }
  help.d.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeHelp();
  });

  // ---- Pause ----
  const pz = dialog('pause-dialog', 'Paused', 'pause');
  pz.body.append(
    el('div', { class: 'dialog-actions stack' },
      el('button', { type: 'button', class: 'btn btn-primary', text: 'Resume', onclick: () => resume() }),
      el('button', { type: 'button', class: 'btn', text: 'Restart', onclick: () => { resume(true); handlers.onRestart(); } }),
      el('button', { type: 'button', class: 'btn', text: 'How to play', onclick: () => show(help.d) })
    ),
    el('div', { class: 'pause-meta' }, el('span', { class: 'pause-version', text: versionLabel }), el('div', { 'data-feedback-pause': '' }, feedbackMenu('pause')))
  );
  pz.d.addEventListener('cancel', (e) => {
    e.preventDefault();
    resume();
  });

  function pause() {
    if (paused || !handlers.canPause()) return false;
    paused = true;
    handlers.onPause();
    setPauseButton();
    show(pz.d);
    return true;
  }
  function resume(silent = false) {
    if (!paused) return;
    paused = false;
    if (help.d.open) help.d.close();
    hide(pz.d);
    setPauseButton();
    if (!silent) handlers.onResume();
  }
  function togglePause() {
    if (paused) resume();
    else pause();
  }

  // ---- Game over ----
  const go = dialog('gameover-dialog', 'Game over', 'gameover');
  let playAgainCb = null;
  go.d.addEventListener('cancel', (e) => e.preventDefault());
  function showGameOver({ score, best, isNew, details = [], title = 'Game over', onPlayAgain }) {
    playAgainCb = onPlayAgain;
    go.title.textContent = isNew ? 'New high score!' : title;
    go.d.classList.toggle('is-new', !!isNew);
    const modeLabel = mode === 'pro' ? 'Pro Mode' : 'Kid Mode';
    // replaceChildren() would print a null child as the text "null", so leave it out.
    const celebrate = isNew ? [el('p', { class: 'celebrate', 'aria-hidden': 'true', text: '★ ★ ★' })] : [];
    go.body.replaceChildren(
      ...celebrate,
      el('dl', { class: 'score-list' },
        el('dt', { text: 'Score' }), el('dd', { class: 'big', text: String(score) }),
        el('dt', { text: `Best (${modeLabel})` }), el('dd', { text: best === null || best === undefined ? '—' : String(best) }),
        details.map(([k, v]) => [el('dt', { text: k }), el('dd', { text: String(v) })])
      ),
      el('div', { class: 'dialog-actions' }, el('button', { type: 'button', class: 'btn btn-primary', text: 'Play again', onclick: () => playAgain() }))
    );
    show(go.d);
  }
  function playAgain() {
    hide(go.d);
    const cb = playAgainCb;
    playAgainCb = null;
    cb?.();
  }

  // ---- Header controls ----
  const btnHelp = $('#btn-help');
  const btnMute = $('#btn-mute');
  const btnPause = $('#btn-pause');
  const btnKid = $('#mode-kid');
  const btnPro = $('#mode-pro');
  if (btnHelp) {
    btnHelp.innerHTML = ICONS.help;
    btnHelp.addEventListener('click', showHelp);
  }
  function setMuteButton() {
    if (!btnMute) return;
    const m = audio.isMuted();
    btnMute.innerHTML = m ? ICONS.soundOff : ICONS.soundOn;
    btnMute.setAttribute('aria-pressed', String(m));
    btnMute.setAttribute('aria-label', m ? 'Sound off (tap to unmute)' : 'Sound on (tap to mute)');
    btnMute.title = m ? 'Unmute (all arcade games)' : 'Mute (all arcade games)';
  }
  if (btnMute) {
    btnMute.addEventListener('click', () => {
      audio.toggleMuted();
      if (!audio.isMuted()) audio.sfx.click();
    });
    audio.onMuteChange(setMuteButton);
    setMuteButton();
  }
  function setPauseButton() {
    if (!btnPause) return;
    btnPause.innerHTML = paused ? ICONS.play : ICONS.pause;
    btnPause.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
    btnPause.title = paused ? 'Resume (P)' : 'Pause (P)';
  }
  if (btnPause) {
    btnPause.addEventListener('click', togglePause);
    setPauseButton();
  }
  function setModeButtons() {
    btnKid?.setAttribute('aria-pressed', String(mode === 'kid'));
    btnPro?.setAttribute('aria-pressed', String(mode === 'pro'));
  }
  function setMode(m) {
    if (m === mode) return;
    mode = m;
    scores.setMode(m);
    setModeButtons();
    audio.sfx.click();
    if (paused) resume(true);
    handlers.onModeChange(m);
  }
  btnKid?.addEventListener('click', () => setMode('kid'));
  btnPro?.addEventListener('click', () => setMode('pro'));
  setModeButtons();
  // Mouse/touch clicks on header buttons shouldn't leave focus there (Space would re-click them).
  // (Delegated, so buttons added later, like "Install app", are covered too.)
  document.querySelector('.arcade-header')?.addEventListener('pointerup', (e) => {
    if (e.target.closest?.('button, a')) setTimeout(() => !openDialogs().length && focusGame(), 0);
  });

  // ---- Global keys: P / Esc pause ----
  window.addEventListener('keydown', (e) => {
    if (!pauseKeys.includes(e.code) || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (help.d.open || go.d.open) return; // dialogs handle their own Esc
    if (paused && e.code === 'Escape') return; // native dialog cancel resumes
    if (paused || handlers.canPause()) {
      e.preventDefault();
      togglePause();
    }
  });

  // ---- Auto-pause when the tab is hidden ----
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });

  function scoresStoreSet(k, v) {
    store?.set(k, v);
  }

  // ---- First visit: show How to Play ----
  if (config.autoHelp !== false && store && store.get('seenHelp') !== '1') show(help.d);

  return {
    ICONS,
    get mode() {
      return mode;
    },
    get paused() {
      return paused;
    },
    /** Register game callbacks: { canPause, onPause, onResume, onRestart, onModeChange }. */
    bind(h) {
      handlers = { ...handlers, ...h };
    },
    isBlocking: () => openDialogs().length > 0,
    pause,
    resume,
    togglePause,
    showHelp,
    closeHelp,
    showGameOver,
    hideGameOver: () => hide(go.d),
    focusGame,
    setVisits(text) {
      const v = $('#visits');
      if (!v || !text) return;
      v.textContent = text;
      v.hidden = false;
      v.previousElementSibling?.classList?.contains('sep') && (v.previousElementSibling.hidden = false);
    },
    repoUrl: repoUrl(config.repo)
  };
}
