// Family Arcade kit test helpers (plain Node, no dependencies).

/** Minimal in-memory Storage (localStorage/sessionStorage stand-in). */
export function fakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
    dump: () => Object.fromEntries(m)
  };
}

/** Storage that throws on every call (private mode / disabled storage). */
export function brokenStorage() {
  const boom = () => {
    throw new Error('SecurityError');
  };
  return { getItem: boom, setItem: boom, removeItem: boom };
}

/** Fake fetch that records calls and replies with a JSON value (or fails). */
export function fakeFetch({ value = 42, ok = true, fail = false } = {}) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    if (fail) throw new Error('offline');
    return { ok, json: async () => ({ value }) };
  };
  fn.calls = calls;
  return fn;
}
