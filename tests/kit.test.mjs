// Family Arcade kit tests: shared modules + per-game wiring (config, sw.js, index.html, manifest).
// Game-agnostic: copy unchanged into every arcade game. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fakeStorage, brokenStorage, fakeFetch } from './helpers.mjs';
import config from '../arcade.config.js';
import { VERSION } from '../version.js';
import { validateConfig } from '../shared/arcade.js';
import { createStore, createScores, createMuteStore, gamePrefix, bestKey, isBetter, MUTED_KEY } from '../shared/scores.js';
import { buildIssueUrl, trimUserAgent } from '../shared/feedback.js';
import { fetchVisits, formatVisits, prefersNoTracking, counterKey } from '../shared/visits.js';
import { advance, fitView, STEP } from '../shared/engine.js';
import { classifyGesture } from '../shared/input.js';
import { noteToFreq } from '../shared/audio.js';
import { ease } from '../shared/fx.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

// ---------------------------------------------------------------- config

test('config is valid and uses version.js', () => {
  assert.deepEqual(validateConfig(config), []);
  assert.equal(config.version, VERSION);
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.ok(config.repo.endsWith(`/${config.id}`), 'repo name should match the game id');
});

// ---------------------------------------------------------------- storage + scores

test('storage keys are prefixed familyArcade:<id>:', () => {
  const ls = fakeStorage();
  const store = createStore(config.id, ls);
  store.set('x', 1);
  assert.deepEqual(Object.keys(ls.dump()), [`familyArcade:${config.id}:x`]);
  assert.equal(gamePrefix('abc'), 'familyArcade:abc:');
  assert.throws(() => gamePrefix('Bad Id'));
});

test('global mute uses the shared key', () => {
  const ls = fakeStorage();
  const m = createMuteStore(ls);
  assert.equal(m.isMuted(), false);
  m.setMuted(true);
  assert.equal(ls.getItem(MUTED_KEY), '1');
  assert.equal(MUTED_KEY, 'familyArcade:muted');
  assert.equal(createMuteStore(ls).isMuted(), true);
});

test('best scores are separate for Kid and Pro and persist', () => {
  const ls = fakeStorage();
  const scores = createScores(createStore(config.id, ls));
  assert.equal(scores.getBest('kid'), null);
  assert.deepEqual(scores.submit(50, 'kid'), { best: 50, isNew: true, previous: null });
  assert.equal(scores.submit(30, 'kid').isNew, false);
  assert.equal(scores.submit(80, 'kid').isNew, true);
  assert.equal(scores.getBest('pro'), null);
  scores.submit(0, 'pro');
  assert.equal(scores.getBest('pro'), 0, 'a zero score is still recorded');
  const again = createScores(createStore(config.id, ls));
  assert.equal(again.getBest('kid'), 80);
  assert.equal(ls.getItem(`familyArcade:${config.id}:best:kid`), '80');
  assert.equal(bestKey('pro', 'time'), 'best:time:pro');
  assert.equal(bestKey('weird'), 'best:kid');
});

test('lower-is-better games and difficulty setting', () => {
  const ls = fakeStorage();
  const scores = createScores(createStore(config.id, ls), { lowerIsBetter: true });
  scores.submit(30, 'kid');
  assert.equal(scores.submit(20, 'kid').isNew, true);
  assert.equal(scores.getBest('kid'), 20);
  assert.ok(isBetter(5, null) && !isBetter(NaN, 3));
  assert.equal(scores.getMode(), 'kid');
  scores.setMode('pro');
  assert.equal(scores.getMode(), 'pro');
  assert.equal(ls.getItem(`familyArcade:${config.id}:difficulty`), 'pro');
});

test('storage failures fall back to memory without throwing', () => {
  const store = createStore(config.id, brokenStorage());
  assert.equal(store.set('a', 1), false);
  assert.equal(store.get('a'), '1');
  assert.equal(store.getJSON('missing', 7), 7);
  const scores = createScores(store);
  scores.submit(10, 'kid');
  assert.equal(scores.getBest('kid'), 10);
  const m = createMuteStore(brokenStorage());
  m.setMuted(true);
  assert.equal(m.isMuted(), true);
});

// ---------------------------------------------------------------- feedback

test('feedback URLs point at the repo issue forms and carry only version + browser', () => {
  const bug = new URL(buildIssueUrl(config.repo, 'bug', { version: VERSION, userAgent: 'Test UA  1.0' }));
  assert.equal(bug.origin + bug.pathname, `https://github.com/${config.repo}/issues/new`);
  assert.equal(bug.searchParams.get('template'), 'bug_report.yml');
  assert.equal(bug.searchParams.get('title'), '[Bug]: ');
  assert.equal(bug.searchParams.get('version'), VERSION);
  assert.equal(bug.searchParams.get('environment'), 'Test UA 1.0');
  const feat = new URL(buildIssueUrl(config.repo, 'feature', { version: VERSION }));
  assert.equal(feat.searchParams.get('template'), 'feature_request.yml');
  assert.equal(feat.searchParams.get('environment'), null);
  assert.throws(() => buildIssueUrl(config.repo, 'nope'));
  assert.equal(trimUserAgent('x'.repeat(300)).length, 160);
});

test('issue templates exist with the expected field ids', () => {
  const bug = read('.github/ISSUE_TEMPLATE/bug_report.yml');
  const feat = read('.github/ISSUE_TEMPLATE/feature_request.yml');
  assert.match(bug, /id: version/);
  assert.match(bug, /id: environment/);
  assert.match(feat, /id: version/);
  assert.match(read('.github/ISSUE_TEMPLATE/config.yml'), /blank_issues_enabled: false/);
});

// ---------------------------------------------------------------- visit counter

const KEY = counterKey('lance6x5', config.id);
const FLAG = `familyArcade:${config.id}:visit-counted`;

test('visits: first load hits, later loads get, nothing else is sent', async () => {
  const ss = fakeStorage();
  const f = fakeFetch({ value: 1234 });
  assert.equal(await fetchVisits({ key: KEY, sessionFlag: FLAG, fetchImpl: f, storage: ss, nav: {}, hostname: 'lance6x5.github.io' }), 1234);
  assert.equal(f.calls[0].url, `https://abacus.jasoncameron.dev/hit/lance6x5.github.io/${config.id}`);
  assert.equal(f.calls[0].opts.credentials, 'omit');
  assert.equal(f.calls[0].opts.cache, 'no-store');
  await fetchVisits({ key: KEY, sessionFlag: FLAG, fetchImpl: f, storage: ss, nav: {}, hostname: 'lance6x5.github.io' });
  assert.equal(f.calls[1].url, `https://abacus.jasoncameron.dev/get/lance6x5.github.io/${config.id}`);
  assert.equal(formatVisits(12345, 'en-US'), '12,345');
});

test('visits: DNT/GPC only reads, localhost skips, failures return null', async () => {
  const f = fakeFetch();
  await fetchVisits({ key: KEY, sessionFlag: FLAG, fetchImpl: f, storage: fakeStorage(), nav: { doNotTrack: '1' }, hostname: 'lance6x5.github.io' });
  assert.match(f.calls[0].url, /\/get\//);
  assert.ok(prefersNoTracking({ globalPrivacyControl: true }));
  const f2 = fakeFetch();
  assert.equal(await fetchVisits({ key: KEY, sessionFlag: FLAG, fetchImpl: f2, storage: fakeStorage(), nav: {}, hostname: 'localhost' }), null);
  assert.equal(f2.calls.length, 0);
  assert.equal(await fetchVisits({ key: KEY, sessionFlag: FLAG, fetchImpl: fakeFetch({ fail: true }), storage: fakeStorage(), nav: {}, hostname: 'x.io' }), null);
  assert.equal(await fetchVisits({ key: KEY, sessionFlag: FLAG, fetchImpl: fakeFetch({ ok: false }), storage: brokenStorage(), nav: {}, hostname: 'x.io' }), null);
});

// ---------------------------------------------------------------- engine / input / audio / fx

test('fixed timestep is frame-rate independent', () => {
  const run = (hz, seconds) => {
    let acc = 0;
    let steps = 0;
    for (let i = 0; i < hz * seconds; i++) {
      const r = advance(acc, 1 / hz);
      acc = r.acc;
      steps += r.steps;
    }
    return steps;
  };
  const s60 = run(60, 10);
  const s120 = run(120, 10);
  const s144 = run(144, 10);
  assert.ok(Math.abs(s60 - 600) <= 1 && Math.abs(s120 - 600) <= 1 && Math.abs(s144 - 600) <= 1);
  assert.equal(advance(0, 5).steps, 8, 'long stalls are capped');
  assert.equal(STEP, 1 / 60);
});

test('fitView keeps the logical height and clamps the aspect ratio', () => {
  const v = fitView(1000, 500, 480, 1, 2);
  assert.equal(v.height, 480);
  assert.equal(v.width, 960);
  assert.ok(v.cssW <= 1000 && v.cssH <= 500);
  const narrow = fitView(300, 800, 480, 1, 2);
  assert.equal(narrow.width, 480);
  assert.ok(narrow.cssW <= 300);
});

test('gesture classification', () => {
  assert.equal(classifyGesture(2, 3, 100).type, 'tap');
  assert.deepEqual(classifyGesture(0, -80, 200), { type: 'swipe', dir: 'up' });
  assert.deepEqual(classifyGesture(90, 10, 200), { type: 'swipe', dir: 'right' });
  assert.equal(classifyGesture(5, 5, 2000).type, 'none');
});

test('audio note math and easing', () => {
  assert.equal(Math.round(noteToFreq('A4')), 440);
  assert.equal(Math.round(noteToFreq('C5')), 523);
  assert.equal(noteToFreq(300), 300);
  assert.equal(ease.outQuad(1), 1);
  assert.equal(ease.inOutQuad(0), 0);
});

// ---------------------------------------------------------------- service worker

const sw = read('sw.js');
const swAssets = [...(/const ASSETS = \[([\s\S]*?)\];/.exec(sw)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('service worker cache name uses the game id and version', () => {
  assert.match(sw, new RegExp(`const GAME_ID = '${config.id}';`));
  assert.match(sw, new RegExp(`const CACHE_VERSION = '${VERSION.replace(/\./g, '\\.')}';`));
  assert.match(sw, /k\.startsWith\(CACHE_PREFIX\)/, 'only this game\'s caches are deleted');
  assert.match(sw, /url\.origin !== self\.location\.origin\) return/, 'cross-origin requests are not intercepted');
});

test('service worker precaches every runtime file, and only files that exist', () => {
  for (const a of swAssets) {
    assert.ok(a.startsWith('./'), `relative path: ${a}`);
    if (a === './') continue;
    assert.ok(existsSync(join(ROOT, a)), `missing precached file ${a}`);
  }
  const runtime = [
    ...readdirSync(join(ROOT, 'shared')).filter((f) => /\.(js|css)$/.test(f)).map((f) => `./shared/${f}`),
    ...readdirSync(ROOT).filter((f) => /\.(js|css|html|json)$/.test(f) && !['sw.js', 'package.json', '404.html'].includes(f)).map((f) => `./${f}`),
    ...readdirSync(join(ROOT, 'icons')).map((f) => `./icons/${f}`)
  ];
  for (const f of runtime) assert.ok(swAssets.includes(f), `sw.js ASSETS is missing ${f}`);
});

// ---------------------------------------------------------------- page skeleton

const html = read('index.html');

test('index.html uses only relative paths and has the arcade skeleton', () => {
  assert.doesNotMatch(html, /(src|href)="\/(?!\/)/, 'no root-absolute paths');
  for (const id of ['game', 'stage', 'btn-help', 'btn-mute', 'btn-pause', 'mode-kid', 'mode-pro', 'visits']) {
    assert.match(html, new RegExp(`id="${id}"`), `#${id}`);
  }
  assert.match(html, /data-version/);
  assert.match(html, /data-feedback/);
  assert.match(html, /href="https:\/\/lance6x5\.github\.io\/"/, 'More games / More apps link');
  assert.match(html, new RegExp(`https://github.com/${config.repo}/blob/main/LICENSE.md`), 'license link');
  assert.match(html, /silverlight-mark\.svg/);
  assert.match(html, /href="\.\/shared\/install\.css"/, 'install button styles linked');
  assert.match(html, /<meta name="author" content="Silverlight DevTech">/);
  assert.match(html, new RegExp(`<title>[^<]*${config.brand}`));
  assert.doesNotMatch(html, /\{\{[A-Z_]+\}\}/, 'all template placeholders replaced');
  const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(scripts.every((s) => s.startsWith('./')), 'no external scripts');
});

test('manifest is relative and its icons exist', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.name.includes(config.brand), true);
  for (const i of m.icons) assert.ok(existsSync(join(ROOT, i.src)), i.src);
});

test('only shared/scores.js touches localStorage directly', () => {
  const files = [...readdirSync(ROOT).filter((f) => f.endsWith('.js') && f !== 'sw.js'), ...readdirSync(join(ROOT, 'shared')).map((f) => `shared/${f}`)];
  for (const f of files) {
    if (f === 'shared/scores.js') continue;
    assert.doesNotMatch(read(f), /localStorage/, `${f} should use the kit store`);
  }
});

test('LICENSE has the required notice', () => {
  assert.match(read('LICENSE.md'), /Required Notice: Copyright 2026 Silverlight DevTech/);
});
