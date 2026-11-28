// Family Arcade kit: namespaced storage, settings and high scores.
// Every game on lance6x5.github.io shares one browser origin, so ALL keys are prefixed:
//   familyArcade:<gameId>:<key>   per-game data (settings, scores, saves)
//   familyArcade:muted            global mute shared by every arcade game
// All storage access is wrapped in try/catch and falls back to an in-memory map
// (private browsing, disabled storage, quota errors).

export const ARCADE_PREFIX = 'familyArcade:';
export const MUTED_KEY = 'familyArcade:muted';
export const MODES = ['kid', 'pro'];

function safeLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Build the storage key prefix for a game id, e.g. "familyArcade:my-game:". */
export function gamePrefix(id) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(String(id))) throw new Error(`Invalid game id: ${id}`);
  return `${ARCADE_PREFIX}${id}:`;
}

/**
 * Raw key/value store with a fixed prefix. Never throws.
 * @param {string} prefix full prefix (use gamePrefix(id)) or '' for absolute keys
 * @param {Storage|null} [storage]
 */
export function createRawStore(prefix, storage = safeLocalStorage()) {
  const memory = new Map();
  const k = (key) => prefix + key;
  return {
    prefix,
    get(key, fallback = null) {
      try {
        if (storage) {
          const v = storage.getItem(k(key));
          return v === null ? fallback : v;
        }
      } catch {
        /* fall through to memory */
      }
      return memory.has(k(key)) ? memory.get(k(key)) : fallback;
    },
    set(key, value) {
      const v = String(value);
      memory.set(k(key), v);
      try {
        storage?.setItem(k(key), v);
        return true;
      } catch {
        return false;
      }
    },
    remove(key) {
      memory.delete(k(key));
      try {
        storage?.removeItem(k(key));
      } catch {
        /* ignore */
      }
    },
    getJSON(key, fallback = null) {
      const raw = this.get(key, null);
      if (raw === null) return fallback;
      try {
        return JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    setJSON(key, value) {
      try {
        return this.set(key, JSON.stringify(value));
      } catch {
        return false;
      }
    }
  };
}

/** Per-game store: keys become familyArcade:<id>:<key>. */
export function createStore(id, storage) {
  return createRawStore(gamePrefix(id), storage);
}

/** Global mute flag shared by every arcade game. */
export function createMuteStore(storage = safeLocalStorage()) {
  const raw = createRawStore('', storage);
  return {
    isMuted: () => raw.get(MUTED_KEY, '0') === '1',
    setMuted: (m) => raw.set(MUTED_KEY, m ? '1' : '0')
  };
}

/** Normalise a difficulty mode. */
export function normalizeMode(mode) {
  return MODES.includes(mode) ? mode : 'kid';
}

/** Key for a best score, e.g. "best:kid" or "best:time:pro" (variant for games with sub-modes). */
export function bestKey(mode, variant) {
  const m = normalizeMode(mode);
  return variant ? `best:${variant}:${m}` : `best:${m}`;
}

/** Is `score` better than `best`? Supports lower-is-better games (e.g. fastest time). */
export function isBetter(score, best, lowerIsBetter = false) {
  if (!Number.isFinite(score)) return false;
  if (best === null || best === undefined || !Number.isFinite(best)) return true;
  return lowerIsBetter ? score < best : score > best;
}

/**
 * High scores + settings for one game.
 * @param {ReturnType<typeof createStore>} store
 */
export function createScores(store, { lowerIsBetter = false } = {}) {
  return {
    getBest(mode, variant) {
      const v = Number(store.get(bestKey(mode, variant), ''));
      return store.get(bestKey(mode, variant), null) === null || !Number.isFinite(v) ? null : v;
    },
    /** Record a finished game. Returns { best, isNew } (isNew only when an existing best was beaten or the first non-zero score). */
    submit(score, mode, variant) {
      const s = Math.round(Number(score) || 0);
      const prev = this.getBest(mode, variant);
      if (isBetter(s, prev, lowerIsBetter)) {
        store.set(bestKey(mode, variant), s);
        return { best: s, isNew: prev !== null || s > 0, previous: prev };
      }
      return { best: prev, isNew: false, previous: prev };
    },
    getMode() {
      return normalizeMode(store.get('difficulty', 'kid'));
    },
    setMode(mode) {
      store.set('difficulty', normalizeMode(mode));
    }
  };
}
