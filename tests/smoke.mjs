// Family Arcade headless smoke test (plain Node 22+, no npm dependencies).
// Drives headless Chrome/Edge through the DevTools protocol.
//
//   node tests/smoke.mjs <url> [--profile <dir>] [--shots <dir>] [--browser <path>]
//
// Checks: zero console errors/exceptions, How to Play shows on first visit and dismisses,
// keyboard + touch + mouse input, Kid/Pro toggle persists, pause/resume (P, Esc, button,
// tab hidden), forced game over + high score saved under familyArcade:<id>:, reload keeps it,
// no page scroll at 375px and 1100px, service worker installs, page reloads offline, and the
// only cross-origin request is the visit counter.
// Windows: keep --profile short (Chrome's Cache Storage breaks past MAX_PATH); the OS temp dir default is fine.
// Requires the game to call kit.expose({ getState, forceGameOver }) (see KIT.md).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const URL_ = args.find((a) => /^https?:/.test(a));
if (!URL_) {
  console.error('usage: node tests/smoke.mjs <url> [--profile dir] [--shots dir] [--browser path]');
  process.exit(2);
}
const SHOTS = opt('shots', null);
const BROWSERS = [
  opt('browser', null),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
].filter(Boolean);
const BROWSER = BROWSERS.find((b) => existsSync(b));
if (!BROWSER) {
  console.error('No Chrome/Edge found; pass --browser <path>');
  process.exit(2);
}
const base = opt('profile', null);
if (base) mkdirSync(base, { recursive: true });
const PROFILE = mkdtempSync(join(base || tmpdir(), 's-'));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// Port 0 = let the browser pick a free port (read back from DevToolsActivePort), so parallel runs never collide.
const chrome = spawn(BROWSER, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${PROFILE}`, '--no-first-run', '--disable-extensions', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PORT = 0;
for (let i = 0; i < 100 && !PORT; i++) {
  try {
    PORT = Number(readFileSync(join(PROFILE, 'DevToolsActivePort'), 'utf8').trim().split(/\s+/)[0]) || 0;
  } catch {
    /* not written yet */
  }
  if (!PORT) await sleep(150);
}
if (!PORT) {
  console.error('browser did not start (no DevToolsActivePort)');
  chrome.kill();
  process.exit(2);
}
for (let i = 0; i < 60; i++) {
  try {
    await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    break;
  } catch {
    await sleep(200);
  }
}
const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let msgId = 0;
const pending = new Map();
const events = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else events.push(msg);
};
const send = (method, params = {}) => new Promise((res) => {
  const i = ++msgId;
  pending.set(i, res);
  ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expr, timeoutMs = 10000) => {
  const r = await Promise.race([
    send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }),
    sleep(timeoutMs).then(() => {
      throw new Error('eval timed out: ' + expr.slice(0, 80));
    })
  ]);
  if (r.result?.exceptionDetails) throw new Error('eval: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text).slice(0, 300));
  return r.result?.result?.value;
};
async function waitFor(expr, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      if (await ev(expr)) return true;
    } catch {
      /* not ready */
    }
    await sleep(150);
  }
  throw new Error('timeout waiting for: ' + expr);
}
async function key(code, keyName = code, text) {
  const vk = { Space: 32, Enter: 13, Escape: 27, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, KeyP: 80, KeyW: 87, KeyS: 83, KeyA: 65, KeyD: 68 }[code] || 0;
  const k = { Space: ' ', Escape: 'Escape', Enter: 'Enter', KeyP: 'p', KeyW: 'w', KeyS: 's', KeyA: 'a', KeyD: 'd' }[code] || keyName;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: k, windowsVirtualKeyCode: vk, text: text ?? (k.length === 1 ? k : undefined) });
  await sleep(30);
  await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk });
}
async function canvasCenter() {
  return ev(`(() => { const r = document.getElementById('game').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
}
async function tap() {
  const c = await canvasCenter();
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y }] });
  await sleep(40);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function click() {
  const c = await canvasCenter();
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c.x, y: c.y, button: 'left', clickCount: 1 });
  await sleep(30);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c.x, y: c.y, button: 'left', clickCount: 1 });
}
async function shot(name) {
  if (!SHOTS) return;
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(r.result.data, 'base64'));
}
async function viewport(width, height, mobile) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
}
async function load(url = URL_) {
  await send('Page.navigate', { url });
  await waitFor('document.readyState === "complete" && !!window.__arcade');
  await sleep(500);
}
const state = () => ev('window.__arcade.hooks.getState ? window.__arcade.hooks.getState() : null');

await send('Runtime.enable');
await send('Network.enable');
await send('Log.enable');
await send('Page.enable');
await viewport(1100, 800, false);

const results = [];
async function step(name, fn) {
  let ok = true;
  let detail = '';
  try {
    detail = (await fn()) ?? '';
  } catch (e) {
    ok = false;
    detail = e.message;
  }
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

let cfg;
let prefix;
await step('load page', async () => {
  await load();
  cfg = await ev('({ id: window.__arcade.config.id, version: window.__arcade.config.version, brand: window.__arcade.config.brand, keys: window.__arcade.config.smoke?.keys })');
  prefix = await ev('window.__arcade.storagePrefix');
  assert(prefix === `familyArcade:${cfg.id}:`, `storage prefix ${prefix}`);
  const v = await ev(`document.querySelector('[data-version]')?.textContent`);
  assert(v === `${cfg.brand} v${cfg.version}`, `version label "${v}"`);
  assert(await ev(`!!document.querySelector('.studio-credit a[href$="LICENSE.md"]')`), 'footer credit');
  return `${cfg.brand} v${cfg.version}`;
});

await step('How to Play shows on first visit and dismisses', async () => {
  await waitFor(`document.getElementById('help-dialog')?.open`, 5000);
  await shot('help-1100');
  await ev(`document.querySelector('#help-dialog .btn-primary').click()`);
  await waitFor(`!document.getElementById('help-dialog').open`);
  assert((await ev(`localStorage.getItem('${prefix}seenHelp')`)) === '1', 'seenHelp flag');
});

await step('keyboard input', async () => {
  const keys = cfg.keys || ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'];
  const before = await state();
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    for (const k of keys) {
      await key(k);
      await sleep(120);
    }
  }
  const after = await state();
  await shot('play-1100');
  return { before: before?.state, after: after?.state, score: after?.score };
});

await step('touch + mouse input', async () => {
  await viewport(375, 812, true);
  await sleep(300);
  const t0 = Date.now();
  while (Date.now() - t0 < 2500) {
    await tap();
    await sleep(250);
  }
  await shot('play-375');
  await viewport(1100, 800, false);
  await sleep(300);
  for (let i = 0; i < 5; i++) {
    await click();
    await sleep(200);
  }
  return await state();
});

await step('Kid/Pro toggle persists', async () => {
  await ev(`document.getElementById('mode-pro').click()`);
  assert((await ev(`localStorage.getItem('${prefix}difficulty')`)) === 'pro', 'pro saved');
  assert((await ev(`document.getElementById('mode-pro').getAttribute('aria-pressed')`)) === 'true', 'aria-pressed');
  await ev(`document.getElementById('mode-kid').click()`);
  assert((await ev(`localStorage.getItem('${prefix}difficulty')`)) === 'kid', 'kid saved');
  return 'kid -> pro -> kid';
});

await step('pause / resume (P, Esc, button, hidden tab)', async () => {
  const startKey = (cfg.keys || ['Space'])[0];
  if ((await state())?.state !== 'playing') await key(startKey);
  await sleep(300);
  const open = () => ev(`document.getElementById('pause-dialog').open`);
  await key('KeyP');
  await waitFor(`document.getElementById('pause-dialog').open`, 3000);
  await shot('pause-1100');
  await key('Escape');
  await waitFor(`!document.getElementById('pause-dialog').open`, 3000);
  await ev(`document.getElementById('btn-pause').click()`);
  assert(await open(), 'button pauses');
  await ev(`document.querySelector('#pause-dialog .btn-primary').click()`);
  assert(!(await open()), 'resume button');
  await ev(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); true`);
  assert(await open(), 'auto-pause when hidden');
  await ev(`delete document.hidden; true`);
  await ev(`document.querySelector('#pause-dialog .btn-primary').click()`);
  return 'ok';
});

let best;
await step('forced game over saves a high score under the prefix', async () => {
  const forced = await ev('window.__arcade.hooks.forceGameOver()');
  assert(forced !== false, 'forceGameOver returned false');
  await waitFor(`document.getElementById('gameover-dialog').open`, 5000);
  await shot('gameover-1100');
  const mode = await ev(`localStorage.getItem('${prefix}difficulty') || 'kid'`);
  best = await ev(`localStorage.getItem('${prefix}best:${mode}')`);
  assert(best !== null, `no ${prefix}best:${mode}`);
  await ev(`document.querySelector('#gameover-dialog .btn-primary').click()`);
  assert(!(await ev(`document.getElementById('gameover-dialog').open`)), 'play again closes dialog');
  return `${prefix}best:${mode} = ${best}`;
});

await step('reload keeps the high score and skips How to Play', async () => {
  await load();
  const mode = await ev(`localStorage.getItem('${prefix}difficulty') || 'kid'`);
  assert((await ev(`localStorage.getItem('${prefix}best:${mode}')`)) === best, 'best persisted');
  assert(!(await ev(`document.getElementById('help-dialog').open`)), 'help not shown again');
  assert((await ev(`Object.keys(localStorage).filter(k => !k.startsWith('familyArcade:')).length`)) === 0, 'all keys prefixed familyArcade:');
});

for (const [w, h, mobile] of [[375, 812, true], [1100, 800, false]]) {
  await step(`no page scroll at ${w}px`, async () => {
    await viewport(w, h, mobile);
    await sleep(500);
    const m = await ev(`({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight, cw: Math.round(document.getElementById('game').getBoundingClientRect().width), ch: Math.round(document.getElementById('game').getBoundingClientRect().height) })`);
    await shot(`layout-${w}`);
    assert(m.sw <= m.iw && m.sh <= m.ih, `scroll ${m.sw}x${m.sh} > ${m.iw}x${m.ih}`);
    return `canvas ${m.cw}x${m.ch}`;
  });
}

await step('service worker installs and the page reloads offline', async () => {
  await viewport(1100, 800, false);
  const swState = `navigator.serviceWorker.getRegistration().then((r) => (r && r.active ? r.active.state : 'none'))`;
  try {
    await waitFor(`${swState}.then((s) => s === 'activated')`, 20000);
  } catch {
    const why = await ev(`navigator.serviceWorker.register('./sw.js', { scope: './' }).then(() => 'manual register ok', (e) => 'register error: ' + e.message)`, 15000).catch((e) => e.message);
    throw new Error(`service worker not active (state: ${await ev(swState).catch((e) => e.message)}; ${why})`);
  }
  await load();
  await waitFor(`!!navigator.serviceWorker.controller`, 10000);
  const cacheName = `familyArcade-${cfg.id}-v${cfg.version}`;
  const keys = await ev(`caches.keys()`);
  assert(keys.includes(cacheName), `cache ${cacheName} missing (have ${keys})`);
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await load();
  const ok = await ev(`!!document.getElementById('game') && document.querySelector('[data-version]').textContent`);
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  return `cache ${cacheName}; offline page: ${ok}`;
});

await step('installable PWA + Install app button', async () => {
  await load();
  await sleep(2500);
  const inst = await send('Page.getInstallabilityErrors');
  const errs = (inst.result?.installabilityErrors || []).map((e) => e.errorId);
  const btn = await ev(`(() => { const b = document.querySelector('.pwa-install-btn'); return b ? (b.hidden ? 'hidden' : 'visible') : 'none'; })()`);
  assert(!errs.length, `installability errors: ${errs.join(', ')}`);
  if (btn === 'visible') {
    const overlap = await ev(`(() => { const a = document.querySelector('.pwa-install-btn').getBoundingClientRect(); const c = document.getElementById('game').getBoundingClientRect(); return !(a.bottom <= c.top || a.top >= c.bottom || a.right <= c.left || a.left >= c.right); })()`);
    assert(!overlap, 'Install button overlaps the game canvas');
  }
  return `no installability errors; button ${btn}`;
});

const origin = new URL(URL_).origin;
const exceptions = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description?.slice(0, 300) || e.params.exceptionDetails.text);
const consoleErr = events.filter((e) => e.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(e.params.type)).map((e) => e.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
const logErr = events.filter((e) => e.method === 'Log.entryAdded' && e.params.entry.level === 'error').map((e) => `${e.params.entry.text} ${e.params.entry.url || ''}`.slice(0, 300)).filter((t) => !/ERR_INTERNET_DISCONNECTED/.test(t));
const outside = [...new Set(events.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url).filter((u) => /^https?:/.test(u) && !u.startsWith(origin)))];
const disallowed = outside.filter((u) => !u.startsWith('https://abacus.jasoncameron.dev/'));
results.push({ name: 'no console errors / exceptions', ok: !exceptions.length && !consoleErr.length && !logErr.length, detail: [...exceptions, ...consoleErr, ...logErr].join(' | ') });
results.push({ name: 'only allowed outside requests', ok: !disallowed.length, detail: outside.join(', ') || 'none' });
for (const r of results.slice(-2)) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '  — ' + r.detail : ''}`);

ws.close();
chrome.kill();
await sleep(500);
try {
  rmSync(PROFILE, { recursive: true, force: true });
} catch {
  /* profile may still be locked briefly */
}
const failed = results.filter((r) => !r.ok);
console.log(`\nSMOKE ${failed.length ? 'FAILED' : 'PASSED'}: ${results.length - failed.length}/${results.length} checks`);
process.exit(failed.length ? 1 : 0);
