// Family Arcade kit: unified keyboard / mouse / touch / pen input.
// - Named actions bound to keys:   input.on('flip', fn)   with keys: { flip: ['Space', 'ArrowUp'] }
// - Held keys:                     input.isDown('left')
// - Pointer gestures on `element`: 'tap' ({x,y}), 'swipe' ({dir:'up'|'down'|'left'|'right'}),
//                                  'dragstart' / 'drag' / 'dragend' ({x,y,dx,dy,startX,startY})
// Coordinates are converted to logical game coordinates via `toLogical` (engine.toLogical).
// Keys are ignored while typing in form fields, while a button/link has keyboard focus, and
// while `isBlocked()` returns true (e.g. a modal is open). The element gets touch-action:none
// so swipes never scroll or zoom the page.

export const SWIPE_MIN = 30; // CSS px
export const TAP_MAX_MOVE = 12; // CSS px
export const TAP_MAX_MS = 350;

/** Classify a pointer gesture. Pure, for tests. */
export function classifyGesture(dx, dy, ms) {
  const dist = Math.hypot(dx, dy);
  if (dist <= TAP_MAX_MOVE && ms <= TAP_MAX_MS) return { type: 'tap' };
  if (dist >= SWIPE_MIN && ms <= 600) {
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
    return { type: 'swipe', dir };
  }
  return { type: 'none' };
}

function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

function isControlTarget(t) {
  if (!t || !t.tagName) return false;
  return t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SUMMARY' || !!t.closest?.('dialog[open]');
}

/**
 * @param {{ element: HTMLElement, keys?: Record<string, string[]>, toLogical?: (x:number,y:number)=>{x:number,y:number}, isBlocked?: () => boolean, preventKeys?: string[] }} opts
 */
export function createInput({ element, keys = {}, toLogical = (x, y) => ({ x, y }), isBlocked = () => false }) {
  const handlers = new Map();
  const held = new Set();
  const codeToActions = new Map();
  for (const [action, codes] of Object.entries(keys)) {
    for (const c of codes) {
      if (!codeToActions.has(c)) codeToActions.set(c, []);
      codeToActions.get(c).push(action);
    }
  }

  function emit(name, payload) {
    const list = handlers.get(name);
    if (list) for (const fn of [...list]) fn(payload);
  }

  function onKeyDown(e) {
    const actions = codeToActions.get(e.code);
    if (!actions) return;
    if (isTypingTarget(e.target) || isControlTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isBlocked()) return;
    e.preventDefault();
    for (const a of actions) {
      if (!e.repeat) emit(a, { source: 'key', code: e.code });
      held.add(a);
    }
  }

  function onKeyUp(e) {
    const actions = codeToActions.get(e.code);
    if (actions) for (const a of actions) held.delete(a);
  }

  const pointers = new Map();
  function onPointerDown(e) {
    if (isBlocked()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      element.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const p = toLogical(e.clientX, e.clientY);
    pointers.set(e.pointerId, { sx: e.clientX, sy: e.clientY, lx: p.x, ly: p.y, t: performance.now(), dragging: false });
    emit('pointerdown', { x: p.x, y: p.y, pointerType: e.pointerType });
  }
  function onPointerMove(e) {
    const s = pointers.get(e.pointerId);
    if (!s) return;
    const p = toLogical(e.clientX, e.clientY);
    const moved = Math.hypot(e.clientX - s.sx, e.clientY - s.sy);
    const data = { x: p.x, y: p.y, dx: p.x - s.lx, dy: p.y - s.ly, startX: s.lx, startY: s.ly, pointerType: e.pointerType };
    if (!s.dragging && moved > TAP_MAX_MOVE) {
      s.dragging = true;
      emit('dragstart', data);
    }
    if (s.dragging) emit('drag', data);
  }
  function onPointerUp(e) {
    const s = pointers.get(e.pointerId);
    if (!s) return;
    pointers.delete(e.pointerId);
    const p = toLogical(e.clientX, e.clientY);
    const g = classifyGesture(e.clientX - s.sx, e.clientY - s.sy, performance.now() - s.t);
    const data = { x: p.x, y: p.y, dx: p.x - s.lx, dy: p.y - s.ly, startX: s.lx, startY: s.ly, pointerType: e.pointerType };
    if (s.dragging) emit('dragend', data);
    if (e.type === 'pointercancel' || isBlocked()) return;
    if (g.type === 'tap') emit('tap', data);
    else if (g.type === 'swipe') emit('swipe', { ...data, dir: g.dir });
  }

  element.style.touchAction = 'none';
  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerUp);
  element.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', () => held.clear());

  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(fn);
      return () => handlers.get(name).delete(fn);
    },
    isDown: (action) => held.has(action),
    clear: () => held.clear(),
    /** Fire an action programmatically (on-screen buttons). */
    trigger: (action, payload = { source: 'button' }) => emit(action, payload)
  };
}
