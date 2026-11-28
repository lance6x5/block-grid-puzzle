// Family Arcade kit: anonymous page-load counter via the open-source Abacus service
// (https://github.com/JasonLovesDoggo/abacus). One /hit per browser session, /get afterwards.
// No cookies, no keys, no game or player data: the URL is always the same fixed counter key.
// Skipped on localhost and when Do Not Track / Global Privacy Control is on. Fails silently (null).
// The service workers in this kit never cache or intercept this cross-origin request.

export const COUNTER_ORIGIN = 'https://abacus.jasoncameron.dev';
const TIMEOUT_MS = 4000;
const DEV_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** True when the browser asks not to be tracked (DNT or Global Privacy Control). */
export function prefersNoTracking(nav) {
  if (!nav) return false;
  return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
}

/** Counter key for a game, e.g. "lance6x5.github.io/my-game". */
export function counterKey(owner, id) {
  return `${owner}.github.io/${id}`;
}

async function request(fetchImpl, path, key) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : null;
  try {
    const res = await fetchImpl(`${COUNTER_ORIGIN}/${path}/${key}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: controller?.signal
    });
    if (!res || !res.ok) return null;
    const data = await res.json();
    const n = Number(data?.value);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Format a count for display, e.g. 12345 -> "12,345". */
export function formatVisits(n, locale) {
  try {
    return new Intl.NumberFormat(locale).format(n);
  } catch {
    return String(n);
  }
}

function safeSessionStorage() {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Count this page load (once per session) and return the total, or null on failure / when skipped.
 * @param {{ key: string, sessionFlag: string, fetchImpl?: typeof fetch, storage?: Storage, nav?: Navigator, hostname?: string }} opts
 * @returns {Promise<number|null>}
 */
export async function fetchVisits({
  key,
  sessionFlag,
  fetchImpl = typeof fetch !== 'undefined' ? fetch : undefined,
  storage = safeSessionStorage(),
  nav = typeof navigator !== 'undefined' ? navigator : undefined,
  hostname = typeof location !== 'undefined' ? location.hostname : ''
}) {
  try {
    if (!key || typeof fetchImpl !== 'function') return null;
    if (DEV_HOSTS.has(hostname)) return null;
    if (nav && nav.onLine === false) return null;
    let counted = false;
    try {
      counted = storage?.getItem(sessionFlag) === '1';
    } catch {
      counted = false;
    }
    if (prefersNoTracking(nav) || counted) return await request(fetchImpl, 'get', key);
    const value = await request(fetchImpl, 'hit', key);
    if (value !== null) {
      try {
        storage?.setItem(sessionFlag, '1');
      } catch {
        /* ignore */
      }
    }
    return value;
  } catch {
    return null;
  }
}
