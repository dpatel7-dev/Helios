'use strict';
// The sky behind Helios: an orrery. Sol sits low in the far corner, a real star with fine corona rays, and the models
// go round it on thin orbits, each a small planet in its own colour, lit on the side that faces Sol: Phaethon
// closest (he drove the sun's chariot), then Kepler, Hermes, Orion and Phaethon Code. The inner ones go round
// faster, as planets do. The model you're talking to wears a ring, and Sol's rays reach further while a model
// works. Behind it all, crisp stars in three depths and the faint band of the galaxy, made of stars, not paint.
// It pauses when the tab is hidden, keeps the middle of the screen dark for reading, and with "reduce motion"
// it's a still picture.

(function () {
  const canvas = document.getElementById('space');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const TINTS = ['255,255,255', '214,226,255', '255,236,205', '255,222,236', '214,255,246'];
  // name, colour, orbit size (as a share of the sky), seconds to go round
  const PLANETS = [
    ['phaethon', '#f2709a', 0.2, 260], ['kepler', '#8c8cff', 0.33, 420], ['hermes', '#ffb36b', 0.47, 610],
    ['orion', '#5fd3c6', 0.62, 830], ['code', '#c3e88d', 0.78, 1100],
  ];
  let w = 0, h = 0, dpr = 1, stars = [], last = 0, raf = 0;
  let mood = 'idle', reach = 1, focus = 'phaethon', streak = null, nextStreak = 0;
  const born = performance.now() - Math.random() * 600000;              // (the planets start somewhere along the way)

  function rand(a, b) { return a + Math.random() * (b - a); }
  function gauss() { return (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 2; }

  function seed() {
    const n = Math.min(1100, Math.round((w * h) / 1900));
    stars = [];
    for (let i = 0; i < n; i++) {
      // a third of them crowd along the galaxy's band, a long diagonal across the sky
      let x = Math.random(), y = Math.random();
      if (i % 3 === 0) { const t = Math.random(); x = t; y = 0.95 - t * 0.85 + gauss() * 0.09; }
      const depth = i % 9 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
      const bright = i % 97 === 0;
      stars.push({ x, y, depth, r: bright ? 1.5 : [0.5, 0.8, 1.15][depth] * rand(0.75, 1.25), a: bright ? 1 : rand(0.25, 0.85),
        tw: rand(0.3, 1.4), ph: rand(0, Math.PI * 2), tint: TINTS[(Math.random() * TINTS.length) | 0], spikes: bright });
    }
  }

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    if (!stars.length) seed();
    if (still.matches) frame(performance.now());
  }

  // Sol's place, and the orbits' (ellipses: the system seen a little from above)
  function sol() {
    const W = canvas.width, H = canvas.height, R = Math.max(W, H);
    return { x: W * 0.992, y: H * 0.985, r: R * 0.034, span: R * 1.2, tilt: 0.4, lean: -0.42 };
  }

  // How much of a star to show: less in the middle column, where the words are
  function quiet(x) {
    const d = Math.abs(x - 0.5);
    return d > 0.32 ? 1 : 0.45 + (d / 0.32) * 0.55;
  }

  function frame(t) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    const W = canvas.width, H = canvas.height, s = t / 1000;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#05060f';
    ctx.fillRect(0, 0, W, H);

    // the stars: each depth drifts at its own speed; the brightest have four fine spikes
    const speed = [0.0018, 0.0036, 0.0072];
    for (const st of stars) {
      if (!still.matches) {
        st.x -= speed[st.depth] * dt;
        if (st.x < -0.01) st.x += 1.02;
      }
      const a = st.a * (0.7 + 0.3 * Math.sin(s * st.tw + st.ph)) * quiet(st.x);
      const x = st.x * W, y = st.y * H, r = st.r * dpr;
      ctx.fillStyle = 'rgba(' + st.tint + ',' + a.toFixed(3) + ')';
      if (r < 1.1) ctx.fillRect(x, y, r * 1.6, r * 1.6);
      else { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
      if (st.spikes) {
        const L = 7 * dpr;
        ctx.strokeStyle = 'rgba(' + st.tint + ',' + (a * 0.55).toFixed(3) + ')';
        ctx.lineWidth = 0.6 * dpr;
        ctx.beginPath(); ctx.moveTo(x - L, y); ctx.lineTo(x + L, y); ctx.moveTo(x, y - L); ctx.lineTo(x, y + L); ctx.stroke();
      }
    }

    // the orbits and the planets
    const S = sol();
    const goal = mood === 'working' ? 1.6 : mood === 'waking' ? 1.3 + Math.sin(t / 900) * 0.1 : 1;
    reach += (goal - reach) * Math.min(1, dt * 1.5 || 1);
    ctx.save();
    ctx.translate(S.x, S.y);
    ctx.rotate(S.lean);
    for (const [name, hue, k, period] of PLANETS) {
      const rx = S.span * k, ry = rx * S.tilt;
      ctx.strokeStyle = name === focus ? hexA(hue, 0.42) : 'rgba(255,255,255,0.075)';
      ctx.lineWidth = (name === focus ? 1.1 : 0.8) * dpr;
      ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      const ang = -((t - born) / 1000 / period) * Math.PI * 2 - k * 7;
      const px = Math.cos(ang) * rx, py = Math.sin(ang) * ry;
      const pr = (2.6 + k * 2.2) * dpr;
      // the planet: its colour on the side facing Sol, darker away from it
      const toward = Math.atan2(-py, -px);
      ctx.fillStyle = hexA(hue, 0.9);
      ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(5,6,15,0.55)';
      ctx.beginPath(); ctx.arc(px, py, pr, toward + Math.PI / 2, toward + Math.PI * 1.5); ctx.fill();
      if (name === focus) {
        ctx.strokeStyle = hexA(hue, 0.85);
        ctx.lineWidth = 1 * dpr;
        ctx.beginPath(); ctx.ellipse(px, py, pr * 2.3, pr * 0.8, -0.35, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();

    // Sol: a star, darker at its edge, with fine corona rays that reach further while a model works
    ctx.save();
    ctx.translate(S.x, S.y);
    const rays = 48;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + (still.matches ? 0 : s * 0.01);
      const len = S.r * (1.25 + 0.9 * (0.5 + 0.5 * Math.sin(i * 2.7 + s * 0.35))) * reach;
      ctx.strokeStyle = 'rgba(255,200,110,' + (0.16 + 0.1 * Math.sin(i * 1.3)).toFixed(3) + ')';
      ctx.lineWidth = (i % 4 === 0 ? 1.2 : 0.7) * dpr;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * S.r * 1.05, Math.sin(a) * S.r * 1.05); ctx.lineTo(Math.cos(a) * (S.r + len), Math.sin(a) * (S.r + len)); ctx.stroke();
    }
    const disc = ctx.createRadialGradient(-S.r * 0.2, -S.r * 0.2, 0, 0, 0, S.r);      // (limb darkening: real suns are dimmer at the edge)
    disc.addColorStop(0, '#fff6dc');
    disc.addColorStop(0.55, '#ffd27a');
    disc.addColorStop(1, '#f39a4a');
    ctx.fillStyle = disc;
    ctx.beginPath(); ctx.arc(0, 0, S.r, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // now and then a meteor, quick and far away
    if (!still.matches) {
      if (!nextStreak) nextStreak = t + rand(12000, 25000);
      if (!streak && t > nextStreak) {
        streak = { x: rand(0.55, 1.0) * W, y: rand(0, 0.4) * H, ang: rand(0.25, 0.5), len: rand(80, 150) * dpr, born: t, life: rand(600, 900) };
        nextStreak = t + rand(20000, 45000);
      }
      if (streak) {
        const k = (t - streak.born) / streak.life;
        if (k >= 1) streak = null;
        else {
          const d = k * streak.len * 2.2, fade = Math.sin(k * Math.PI);
          const hx = streak.x - Math.cos(streak.ang) * d, hy = streak.y + Math.sin(streak.ang) * d;
          ctx.strokeStyle = 'rgba(235,240,255,' + (0.6 * fade).toFixed(3) + ')';
          ctx.lineWidth = 1 * dpr;
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + Math.cos(streak.ang) * streak.len * 0.5, hy - Math.sin(streak.ang) * streak.len * 0.5); ctx.stroke();
        }
      }
    }
    if (!still.matches && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function go() {
    cancelAnimationFrame(raf);
    last = 0;
    if (still.matches) frame(performance.now());
    else raf = requestAnimationFrame(frame);
  }

  window.addEventListener('resize', size);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) go(); });
  if (still.addEventListener) still.addEventListener('change', go);
  size();
  go();

  window.Space = {
    /** 'idle' | 'waking' | 'working': how far Sol's rays reach. */
    mood(m) { mood = m; if (still.matches) { reach = m === 'working' ? 1.6 : m === 'waking' ? 1.3 : 1; frame(performance.now()); } },
    /** Which model's planet wears the ring: 'phaethon', 'kepler', 'hermes', 'orion' or 'code'. */
    focus(name) { focus = name; if (still.matches) frame(performance.now()); },
  };
})();
