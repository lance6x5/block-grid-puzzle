// Family Arcade kit: particles, screen shake, easing and tweens.
// Respects prefers-reduced-motion: shake is reduced to 20% and particle counts are halved.

export function prefersReducedMotion() {
  try {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export const ease = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => t * (2 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  outBack: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  outElastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1)
};

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (lo, hi) => lo + Math.random() * (hi - lo);

/** Create an effects system. Call update(dt) every tick and draw(ctx) every frame. */
export function createFx({ reducedMotion = prefersReducedMotion(), maxParticles = 600 } = {}) {
  const particles = [];
  const tweens = [];
  const texts = [];
  let shakeTime = 0;
  let shakeDur = 0;
  let shakeMag = 0;

  function burst(x, y, { count = 16, color = '#fff', colors, speed = 220, life = 0.7, size = 4, gravity = 300, spread = Math.PI * 2, angle = 0, shape = 'circle' } = {}) {
    const n = reducedMotion ? Math.ceil(count / 2) : count;
    for (let i = 0; i < n && particles.length < maxParticles; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const s = speed * (0.35 + Math.random() * 0.65);
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.4),
        max: life,
        size: size * (0.6 + Math.random() * 0.6),
        color: colors ? colors[(Math.random() * colors.length) | 0] : color,
        gravity,
        shape
      });
    }
  }

  /** Floating text, e.g. "+10". */
  function floatText(x, y, text, { color = '#fff', size = 22, life = 0.9, vy = -60 } = {}) {
    texts.push({ x, y, text, color, size, life, max: life, vy });
  }

  function shake(magnitude = 8, duration = 0.3) {
    const m = reducedMotion ? magnitude * 0.2 : magnitude;
    if (m >= shakeMag || shakeTime <= 0) {
      shakeMag = m;
      shakeDur = duration;
      shakeTime = duration;
    }
  }

  /** Tween any numeric props of obj: tween(obj, { x: 100 }, 0.4, ease.outBack). */
  function tween(obj, to, duration, easing = ease.outQuad, onDone) {
    const from = {};
    for (const k of Object.keys(to)) from[k] = obj[k];
    tweens.push({ obj, from, to, duration, t: 0, easing, onDone });
  }

  function update(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = texts.length - 1; i >= 0; i--) {
      const t = texts[i];
      t.life -= dt;
      t.y += t.vy * dt;
      if (t.life <= 0) texts.splice(i, 1);
    }
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t += dt;
      const k = tw.easing(clamp(tw.t / tw.duration, 0, 1));
      for (const key of Object.keys(tw.to)) tw.obj[key] = lerp(tw.from[key], tw.to[key], k);
      if (tw.t >= tw.duration) {
        tweens.splice(i, 1);
        tw.onDone?.();
      }
    }
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);
  }

  /** Current shake offset; apply with ctx.translate(o.x, o.y) before drawing the world. */
  function shakeOffset() {
    if (shakeTime <= 0) return { x: 0, y: 0 };
    const k = shakeTime / shakeDur;
    const m = shakeMag * k;
    return { x: (Math.random() * 2 - 1) * m, y: (Math.random() * 2 - 1) * m };
  }

  function draw(ctx) {
    for (const p of particles) {
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      if (p.shape === 'square') ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const t of texts) {
      ctx.globalAlpha = clamp(t.life / t.max, 0, 1);
      ctx.fillStyle = t.color;
      ctx.font = `800 ${t.size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  function clear() {
    particles.length = 0;
    texts.length = 0;
    tweens.length = 0;
    shakeTime = 0;
  }

  return { burst, floatText, shake, shakeOffset, tween, update, draw, clear, reducedMotion, get particleCount() { return particles.length; } };
}
