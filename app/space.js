'use strict';
// The page behind Helios: the website's paper and grid, with an orrery drawn on it in square pixels, like the
// website's pixel art. Sol sits low in the far corner, a pixel sun whose rays reach further while a model works,
// and the models go round it on dotted orbits, each a small pixel planet in its own colour, lit on the side that
// faces Sol: Phaethon closest (he drove the sun's chariot), then Kepler, Hermes, Orion and Phaethon Code. The inner
// ones go round faster, as planets do. The model you're talking to wears a ring. A few star marks, as on a star
// chart, stay out of the middle where the words are. Dark mode is the same drawing at night. It pauses when the
// tab is hidden, and with "reduce motion" it's a still picture.

(function () {
  const canvas = document.getElementById('space');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const night = window.matchMedia('(prefers-color-scheme: dark)');
  const CELL = 4;                                   // CSS pixels in one of the drawing's squares
  // name, colour by day, colour at night, orbit size (as a share of the page), seconds to go round
  const PLANETS = [
    ['phaethon', '#e04e7f', '#f2709a', 0.2, 260], ['kepler', '#6b6bf0', '#8c8cff', 0.33, 420], ['hermes', '#2f9be0', '#6ec3ff', 0.47, 610],
    ['orion', '#8f5ee6', '#b58cff', 0.62, 830], ['code', '#55a632', '#9fd86b', 0.78, 1100],
  ];
  const SUN = { core: '#fff3b8', body: '#ffd24a', edge: '#f5ab27', rim: '#d9821a' };
  const lo = document.createElement('canvas');       // the drawing, one pixel a square; scaled up without smoothing
  const g = lo.getContext('2d');
  const sky = document.createElement('canvas');      // the still part (orbits and star marks), drawn again only when it changes
  const sg = sky.getContext('2d');
  let w = 0, h = 0, dpr = 1, lw = 0, lh = 0, last = 0, raf = 0, skyKey = '';
  let mood = 'idle', reach = 1, focus = 'phaethon';
  const born = performance.now() - Math.random() * 600000;              // (the planets start somewhere along the way)

  const dark = () => night.matches;
  const inkRGB = () => (dark() ? '232,232,240' : '17,17,19');
  const hueOf = (p) => (dark() ? p[2] : p[1]);

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    lw = Math.ceil(w / CELL); lh = Math.ceil(h / CELL);
    lo.width = sky.width = lw; lo.height = sky.height = lh;
    skyKey = '';
    if (still.matches) frame(performance.now());
  }

  // Sol's place, and the orbits' (ellipses: the system seen a little from above, leaning across the page)
  function sol() {
    const R = Math.max(lw, lh);
    return { x: lw * 0.985, y: lh * 0.975, r: Math.max(9, Math.round(R * 0.045)), span: R * 1.15, tilt: 0.4, lean: -0.42 };
  }
  function place(S, rx, ry, a) {
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry, c = Math.cos(S.lean), s = Math.sin(S.lean);
    return [S.x + x * c - y * s, S.y + x * s + y * c];
  }
  // a seeded number, so the star marks stay put
  function seeded(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  // the still part: dotted orbits, and star marks (little crosses by day, dots and crosses at night)
  function drawSky() {
    sg.clearRect(0, 0, lw, lh);
    const S = sol(), ink = inkRGB();
    for (const p of PLANETS) {
      const rx = S.span * p[3], ry = rx * S.tilt, on = p[0] === focus;
      sg.fillStyle = on ? hueOf(p) : 'rgba(' + ink + ',' + (dark() ? 0.2 : 0.16) + ')';
      const steps = Math.ceil(Math.PI * 2 * rx * 1.2);
      let px = -1, py = -1, n = 0;
      for (let i = 0; i < steps; i++) {
        const [x, y] = place(S, rx, ry, (i / steps) * Math.PI * 2);
        const X = Math.round(x), Y = Math.round(y);
        if (X === px && Y === py) continue;
        px = X; py = Y; n++;
        if (X < 0 || Y < 0 || X >= lw || Y >= lh) continue;
        if (n % 3 !== 2) sg.fillRect(X, Y, 1, 1);                  // dotted: two on, one off
      }
    }
    const count = Math.round((lw * lh) / (dark() ? 380 : 1500));
    for (let i = 0; i < count; i++) {
      const x = Math.floor(seeded(i) * lw), y = Math.floor(seeded(i + 9999) * lh);
      const mid = Math.abs(x / lw - 0.5);
      if (mid < 0.24 && seeded(i + 777) > 0.25) continue;               // the middle, where the words are, stays quiet
      const big = seeded(i + 4242) > (dark() ? 0.9 : 0.7);
      const a = dark() ? 0.25 + seeded(i + 31) * 0.55 : 0.08 + seeded(i + 31) * 0.1;
      sg.fillStyle = 'rgba(' + ink + ',' + a.toFixed(3) + ')';
      if (big) { sg.fillRect(x - 1, y, 3, 1); sg.fillRect(x, y - 1, 1, 3); }
      else sg.fillRect(x, y, 1, 1);
    }
  }

  // a pixel disc: lit side, shaded side, and an outline
  function planet(x, y, r, hue, toward) {
    const ink = inkRGB(), R = r + 1;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > R + 0.2) continue;
      if (d > r + 0.2) { g.fillStyle = 'rgba(' + ink + ',0.8)'; }
      else {
        const lit = (dx * Math.cos(toward) + dy * Math.sin(toward)) / Math.max(1, r);
        g.fillStyle = lit < -0.25 ? mix(hue, dark() ? '#111113' : '#111113', 0.38) : hue;
      }
      g.fillRect(Math.round(x + dx), Math.round(y + dy), 1, 1);
    }
  }

  /** Sol in pixels, onto any 2D context drawn one unit a square: a disc in bands, rays that reach as far as `reach`. */
  function paintSun(c, cx, cy, r, t, rch, quiet) {
    const rays = 16;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + (quiet ? 0 : t * 0.02);
      const len = r * (i % 2 ? 0.32 : 0.62) * rch * (1 + (quiet ? 0 : 0.08 * Math.sin(t * 0.9 + i)));
      c.fillStyle = i % 2 ? SUN.body : SUN.edge;
      for (let k = 0; k <= len; k++) {
        const d = r + 2 + k;
        const x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d);
        c.fillRect(x, y, 1, 1);
        if (i % 2 === 0 && k < len * 0.6) c.fillRect(x + (Math.abs(Math.cos(a)) < 0.7 ? 1 : 0), y + (Math.abs(Math.cos(a)) < 0.7 ? 0 : 1), 1, 1);
      }
    }
    for (let dy = -r - 1; dy <= r + 1; dy++) for (let dx = -r - 1; dx <= r + 1; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > r + 1.2) continue;
      c.fillStyle = d > r + 0.2 ? SUN.rim : d < r * 0.45 ? SUN.core : d < r * 0.8 ? SUN.body : SUN.edge;
      c.fillRect(Math.round(cx + dx), Math.round(cy + dy), 1, 1);
    }
  }

  function frame(t) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    const key = [lw, lh, focus, dark()].join('|');
    if (key !== skyKey) { skyKey = key; drawSky(); }
    const S = sol(), s = t / 1000, quiet = still.matches;
    const goal = mood === 'working' ? 1.7 : mood === 'waking' ? 1.35 + Math.sin(t / 900) * 0.1 : 1;
    reach += (goal - reach) * Math.min(1, dt * 1.5 || 1);
    g.clearRect(0, 0, lw, lh);
    g.drawImage(sky, 0, 0);
    for (const p of PLANETS) {
      const rx = S.span * p[3], ry = rx * S.tilt;
      const ang = -((t - born) / 1000 / p[4]) * Math.PI * 2 - p[3] * 7;
      const [x, y] = place(S, rx, ry, ang);
      const r = Math.round(1.5 + p[3] * 3);
      if (x < -8 || y < -8 || x > lw + 8 || y > lh + 8) continue;
      planet(x, y, r, hueOf(p), Math.atan2(S.y - y, S.x - x));
      if (p[0] === focus) {                                               // the one you're talking to wears a ring
        g.fillStyle = hueOf(p);
        const steps = 60;
        for (let i = 0; i < steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          g.fillRect(Math.round(x + Math.cos(a) * (r + 4) * 1.6), Math.round(y + Math.sin(a) * (r + 4) * 0.55 - Math.cos(a) * 1.2), 1, 1);
        }
      }
    }
    paintSun(g, S.x, S.y, S.r, s, reach, quiet);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(lo, 0, 0, lw * CELL * dpr, lh * CELL * dpr);
    if (!quiet && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function mix(a, b, k) {
    const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
    const ch = (sh) => Math.round(((A >> sh) & 255) * (1 - k) + ((B >> sh) & 255) * k);
    return 'rgb(' + ch(16) + ',' + ch(8) + ',' + ch(0) + ')';
  }

  function go() {
    cancelAnimationFrame(raf);
    last = 0;
    if (still.matches) frame(performance.now());
    else raf = requestAnimationFrame(frame);
  }

  window.addEventListener('resize', size);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  for (const m of [still, night]) if (m.addEventListener) m.addEventListener('change', () => { skyKey = ''; go(); });
  size();
  go();

  window.Space = {
    /** 'idle' | 'waking' | 'working': how far Sol's rays reach. */
    mood(m) { mood = m; if (still.matches) { reach = m === 'working' ? 1.7 : m === 'waking' ? 1.35 : 1; frame(performance.now()); } },
    /** Which model's planet wears the ring: 'phaethon', 'kepler', 'hermes', 'orion' or 'code'. */
    focus(name) { focus = name; if (still.matches) frame(performance.now()); },
    paintSun,
    SUN,
  };
})();
