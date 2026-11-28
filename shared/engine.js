// Family Arcade kit: fixed-timestep game loop + crisp high-DPI canvas that fits its container.
// Games draw in LOGICAL coordinates (view.width x view.height). The logical height is fixed;
// the logical width follows the container's aspect ratio, clamped to [minAspect, maxAspect]
// (set both equal for a fixed-size board). Simulation speed is identical at 60/120/144 Hz.

export const STEP = 1 / 60;

/**
 * Advance a fixed-timestep accumulator. Pure, so it can be unit-tested.
 * @returns {{ steps: number, acc: number, alpha: number }}
 */
export function advance(acc, frameDt, step = STEP, maxSteps = 8) {
  let a = acc + Math.min(Math.max(frameDt, 0), 0.25);
  let steps = 0;
  while (a >= step && steps < maxSteps) {
    a -= step;
    steps++;
  }
  if (steps === maxSteps) a = 0; // drop the backlog instead of spiralling
  return { steps, acc: a, alpha: a / step };
}

/**
 * Compute the logical view and CSS size for a container. Pure.
 * @returns {{ width: number, height: number, cssW: number, cssH: number, scale: number }}
 */
export function fitView(containerW, containerH, height, minAspect, maxAspect) {
  const cw = Math.max(1, containerW);
  const ch = Math.max(1, containerH);
  const aspect = Math.min(maxAspect, Math.max(minAspect, cw / ch));
  const width = Math.round(height * aspect);
  const scale = Math.min(cw / width, ch / height);
  return { width, height, cssW: Math.floor(width * scale), cssH: Math.floor(height * scale), scale };
}

/**
 * @param {{
 *   canvas: HTMLCanvasElement,
 *   container?: HTMLElement,
 *   height?: number, minAspect?: number, maxAspect?: number,
 *   update: (dt: number) => void,
 *   render: (ctx: CanvasRenderingContext2D, view: { width: number, height: number }, alpha: number) => void,
 *   onResize?: (view: { width: number, height: number }) => void
 * }} opts
 */
export function createEngine({ canvas, container = canvas.parentElement, height = 480, minAspect = 16 / 9, maxAspect = 16 / 9, update, render, onResize }) {
  const ctx = canvas.getContext('2d');
  const view = { width: Math.round(height * minAspect), height, scale: 1, dpr: 1 };
  let running = false;
  let paused = false;
  let acc = 0;
  let last = 0;
  let raf = 0;

  function resize() {
    const rect = container.getBoundingClientRect();
    const f = fitView(rect.width, rect.height, height, minAspect, maxAspect);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const changed = f.width !== view.width;
    view.width = f.width;
    view.height = f.height;
    view.scale = f.scale;
    view.dpr = dpr;
    canvas.style.width = `${f.cssW}px`;
    canvas.style.height = `${f.cssH}px`;
    canvas.width = Math.max(1, Math.round(f.cssW * dpr));
    canvas.height = Math.max(1, Math.round(f.cssH * dpr));
    if (changed) onResize?.(view);
    draw(0);
  }

  function draw(alpha) {
    ctx.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
    render(ctx, view, alpha);
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = last ? (now - last) / 1000 : 0;
    last = now;
    if (!paused) {
      const r = advance(acc, dt);
      acc = r.acc;
      for (let i = 0; i < r.steps; i++) update(STEP);
      draw(r.alpha);
    } else {
      draw(0);
    }
  }

  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => resize());
    ro.observe(container);
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    ctx,
    view,
    start() {
      if (running) return;
      running = true;
      last = 0;
      acc = 0;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    pause() {
      paused = true;
    },
    resume() {
      paused = false;
      last = 0;
      acc = 0;
    },
    get paused() {
      return paused;
    },
    resize,
    /** Convert a pointer event's client coordinates to logical game coordinates. */
    toLogical(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      return { x: ((clientX - r.left) / r.width) * view.width, y: ((clientY - r.top) / r.height) * view.height };
    },
    destroy() {
      this.stop();
      ro?.disconnect();
      window.removeEventListener('resize', resize);
    }
  };
}
