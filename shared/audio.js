// Family Arcade kit: synthesized sound (Web Audio API). No audio files.
// The AudioContext is created/resumed only after a user gesture (mobile browsers require it).
// Mute is global across all arcade games (familyArcade:muted) and syncs between open tabs.

import { createMuteStore, MUTED_KEY } from './scores.js';

const NOTE_RE = /^([A-G])(#|b)?(\d)$/;
const SEMI = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };

/** Note name ("A4", "C#5", "Eb3") or number -> frequency in Hz. */
export function noteToFreq(note) {
  if (typeof note === 'number') return note;
  const m = NOTE_RE.exec(String(note));
  if (!m) return 440;
  const semis = SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (Number(m[3]) - 4) * 12;
  return 440 * Math.pow(2, semis / 12);
}

/**
 * @param {{ volume?: number, muteStore?: ReturnType<typeof createMuteStore> }} [opts]
 */
export function createAudio({ volume = 0.35, muteStore = createMuteStore() } = {}) {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = muteStore.isMuted();
  const listeners = new Set();

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
    }
    return ctx;
  }

  // Unlock on the first user gesture.
  if (typeof window !== 'undefined') {
    const unlock = () => {
      ensure();
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      window.removeEventListener('touchend', unlock, true);
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchend', unlock, true);
    // Another arcade tab toggled mute.
    window.addEventListener('storage', (e) => {
      if (e.key === MUTED_KEY) applyMuted(e.newValue === '1', false);
    });
  }

  function applyMuted(m, persist = true) {
    muted = !!m;
    if (persist) muteStore.setMuted(muted);
    if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.02);
    listeners.forEach((fn) => fn(muted));
  }

  function ready() {
    if (muted) return null;
    const c = ensure();
    return c && c.state !== 'closed' ? c : null;
  }

  /**
   * Play one synthesized tone.
   * @param {{ freq?: number|string, to?: number|string, dur?: number, type?: OscillatorType, vol?: number, delay?: number, attack?: number }} o
   */
  function tone({ freq = 440, to, dur = 0.12, type = 'square', vol = 0.5, delay = 0, attack = 0.005 } = {}) {
    const c = ready();
    if (!c) return;
    try {
      const t = c.currentTime + delay;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(noteToFreq(freq), t);
      if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, noteToFreq(to)), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      /* ignore audio errors */
    }
  }

  /** Short burst of filtered noise (impacts, whooshes). */
  function noise({ dur = 0.2, vol = 0.4, filter = 1200, type = 'lowpass', delay = 0 } = {}) {
    const c = ready();
    if (!c) return;
    try {
      if (!noiseBuf) {
        noiseBuf = c.createBuffer(1, c.sampleRate * 0.6, c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const t = c.currentTime + delay;
      const src = c.createBufferSource();
      src.buffer = noiseBuf;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = filter;
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(f).connect(g).connect(master);
      src.start(t);
      src.stop(t + dur + 0.02);
    } catch {
      /* ignore */
    }
  }

  /** Play a melody: [[note, beats], ...] (note null = rest). */
  function melody(notes, { bpm = 180, type = 'triangle', vol = 0.35 } = {}) {
    const beat = 60 / bpm;
    let t = 0;
    for (const [n, beats = 1] of notes) {
      if (n) tone({ freq: n, dur: beat * beats * 0.9, type, vol, delay: t });
      t += beat * beats;
    }
  }

  // Ready-made retro effects every game can use. `pitch` lets games raise pitch for combos.
  const sfx = {
    click: () => tone({ freq: 660, dur: 0.05, type: 'square', vol: 0.2 }),
    jump: () => tone({ freq: 300, to: 720, dur: 0.14, type: 'square', vol: 0.3 }),
    flip: (up = true) => tone({ freq: up ? 260 : 620, to: up ? 620 : 260, dur: 0.16, type: 'triangle', vol: 0.4 }),
    coin: (pitch = 1) => {
      tone({ freq: 880 * pitch, dur: 0.07, type: 'square', vol: 0.25 });
      tone({ freq: 1320 * pitch, dur: 0.12, type: 'square', vol: 0.25, delay: 0.06 });
    },
    match: (pitch = 1) => {
      tone({ freq: 523 * pitch, dur: 0.1, type: 'triangle', vol: 0.4 });
      tone({ freq: 784 * pitch, dur: 0.16, type: 'triangle', vol: 0.4, delay: 0.08 });
    },
    zap: () => tone({ freq: 1400, to: 180, dur: 0.18, type: 'sawtooth', vol: 0.2 }),
    hit: () => {
      noise({ dur: 0.25, vol: 0.5, filter: 900 });
      tone({ freq: 160, to: 60, dur: 0.25, type: 'sawtooth', vol: 0.3 });
    },
    levelUp: () => melody([['C5', 0.5], ['E5', 0.5], ['G5', 0.5], ['C6', 1]], { bpm: 400, type: 'square', vol: 0.25 }),
    gameOver: () => melody([['G4', 1], ['E4', 1], ['C4', 1], ['G3', 2]], { bpm: 240, type: 'triangle', vol: 0.4 }),
    highScore: () => melody([['C5', 0.5], ['E5', 0.5], ['G5', 0.5], ['C6', 0.5], ['G5', 0.5], ['C6', 1.5]], { bpm: 360, type: 'square', vol: 0.25 }),
    start: () => melody([['G4', 0.5], ['C5', 0.5], ['E5', 1]], { bpm: 420, type: 'square', vol: 0.22 })
  };

  return {
    tone,
    noise,
    melody,
    sfx,
    unlock: ensure,
    isMuted: () => muted,
    setMuted: (m) => applyMuted(m),
    toggleMuted: () => applyMuted(!muted),
    onMuteChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}
