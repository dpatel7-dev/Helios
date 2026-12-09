'use strict';
// The sky behind Helios: three depths of stars drifting at their own speeds, a nebula of several colours moving
// slowly, and Sol's glow in the corner, which brightens while a model is working. Quiet on purpose: it pauses when
// the tab is hidden, and with "reduce motion" it's a still picture.

(function () {
  const canvas = document.getElementById('space');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fog = document.createElement('canvas');
  const fctx = fog.getContext('2d');
  const FOG_SCALE = 8;                                       // the nebula is drawn small and stretched: soft for free
  const HUES = ['#5a4cff', '#22c9b4', '#ff5f8f', '#1f3dff', '#b45cff'];
  const TINTS = ['255,255,255', '206,222,255', '255,231,196', '255,214,236', '200,255,245'];
  let w = 0, h = 0, dpr = 1, stars = [], blobs = [], last = 0, fogAt = 0, raf = 0;
  let glow = 0.32, glowTo = 0.32, mood = 'idle', streak = null, nextStreak = 0;

  function rand(a, b) { return a + Math.random() * (b - a); }

  function seed() {
    const n = Math.min(900, Math.round((w * h) / 2600));
    stars = [];
    for (let i = 0; i < n; i++) {
      const depth = i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0;   // most far away, a few close
      stars.push({ x: Math.random(), y: Math.random(), depth, r: [0.45, 0.8, 1.25][depth] * rand(0.7, 1.3),
        a: rand(0.35, 0.95), tw: rand(0.4, 1.6), ph: rand(0, Math.PI * 2), tint: TINTS[(Math.random() * TINTS.length) | 0] });
    }
    // each hue keeps to its own part of the sky (so it's never one colour), drifting slowly around it
    const SPOTS = [[0.52, 0.3, 0.4, 0.15], [0.88, 0.78, 0.38, 0.16], [0.14, 0.58, 0.32, 0.13], [0.12, 0.1, 0.42, 0.2], [0.84, 0.16, 0.28, 0.13]];
    blobs = HUES.map((c, i) => ({ c, ax: SPOTS[i][0], ay: SPOTS[i][1], rx: rand(0.05, 0.1), ry: rand(0.04, 0.08),
      sx: rand(0.006, 0.014) * (i % 2 ? 1 : -1), sy: rand(0.005, 0.011), ph: rand(0, 6), r: SPOTS[i][2], a: SPOTS[i][3] }));
  }

  function size() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    fog.width = Math.max(1, Math.round(w / FOG_SCALE)); fog.height = Math.max(1, Math.round(h / FOG_SCALE));
    if (!stars.length) seed();
    fogAt = 0;
    if (still.matches) frame(performance.now());
  }

  function drawFog(t) {
    const fw = fog.width, fh = fog.height, s = t / 1000;
    fctx.globalCompositeOperation = 'source-over';
    fctx.fillStyle = '#05060f';
    fctx.fillRect(0, 0, fw, fh);
    fctx.globalCompositeOperation = 'lighter';
    for (const b of blobs) {
      const x = (b.ax + Math.sin(s * b.sx + b.ph) * b.rx) * fw;
      const y = (b.ay + Math.cos(s * b.sy + b.ph) * b.ry) * fh;
      const r = b.r * Math.max(fw, fh);
      const g = fctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, hexA(b.c, b.a));
      g.addColorStop(0.55, hexA(b.c, b.a * 0.35));
      g.addColorStop(1, hexA(b.c, 0));
      fctx.fillStyle = g;
      fctx.fillRect(0, 0, fw, fh);
    }
  }

  function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a.toFixed(3) + ')';
  }

  function frame(t) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
    last = t;
    if (!fogAt || t - fogAt > 90 || still.matches) { drawFog(t); fogAt = t; }   // the nebula moves slowly: ~11 times a second is plenty
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fog, 0, 0, canvas.width, canvas.height);

    // Sol, low in the corner: brighter while a model works, breathing slowly while one wakes
    glowTo = mood === 'working' ? 0.62 : mood === 'waking' ? 0.46 + Math.sin(t / 900) * 0.08 : 0.32;
    glow += (glowTo - glow) * Math.min(1, dt * 1.6 || 1);
    const sx = canvas.width * 0.04, sy = canvas.height * 1.02, sr = Math.max(canvas.width, canvas.height) * 0.62;
    const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr);
    sg.addColorStop(0, 'rgba(255,214,140,' + (glow * 0.55).toFixed(3) + ')');
    sg.addColorStop(0.18, 'rgba(255,150,90,' + (glow * 0.28).toFixed(3) + ')');
    sg.addColorStop(0.45, 'rgba(255,90,140,' + (glow * 0.09).toFixed(3) + ')');
    sg.addColorStop(1, 'rgba(255,90,140,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // the stars: each depth drifts at its own speed (the near ones fastest)
    const speed = [0.0022, 0.0045, 0.009];
    const s = t / 1000;
    for (const st of stars) {
      if (!still.matches) {
        st.x -= speed[st.depth] * dt;
        st.y -= speed[st.depth] * dt * 0.18;
        if (st.x < -0.01) st.x += 1.02;
        if (st.y < -0.01) st.y += 1.02;
      }
      const a = st.a * (0.72 + 0.28 * Math.sin(s * st.tw + st.ph));
      const x = st.x * canvas.width, y = st.y * canvas.height, r = st.r * dpr;
      ctx.fillStyle = 'rgba(' + st.tint + ',' + a.toFixed(3) + ')';
      if (r < 1.1) ctx.fillRect(x, y, r * 1.6, r * 1.6);
      else { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
    }

    // now and then a meteor, quick and far away
    if (!still.matches) {
      if (!nextStreak) nextStreak = t + rand(9000, 20000);
      if (!streak && t > nextStreak) {
        const ang = rand(0.25, 0.55);
        streak = { x: rand(0.3, 1.0) * canvas.width, y: rand(0, 0.45) * canvas.height, ang, len: rand(90, 180) * dpr, born: t, life: rand(650, 950) };
        nextStreak = t + rand(18000, 40000);
      }
      if (streak) {
        const k = (t - streak.born) / streak.life;
        if (k >= 1) streak = null;
        else {
          const d = k * streak.len * 2.2;
          const hx = streak.x - Math.cos(streak.ang) * d, hy = streak.y + Math.sin(streak.ang) * d;
          const tx = hx + Math.cos(streak.ang) * streak.len, ty = hy - Math.sin(streak.ang) * streak.len;
          const lg = ctx.createLinearGradient(hx, hy, tx, ty);
          const fade = Math.sin(k * Math.PI);
          lg.addColorStop(0, 'rgba(255,255,255,' + (0.85 * fade).toFixed(3) + ')');
          lg.addColorStop(0.3, 'rgba(190,210,255,' + (0.35 * fade).toFixed(3) + ')');
          lg.addColorStop(1, 'rgba(190,210,255,0)');
          ctx.strokeStyle = lg;
          ctx.lineWidth = 1.2 * dpr;
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
        }
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    if (!still.matches && !document.hidden) raf = requestAnimationFrame(frame);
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
    /** 'idle' | 'waking' | 'working': how bright Sol's corner is. */
    mood(m) { mood = m; if (still.matches) { glow = glowTo = m === 'working' ? 0.62 : m === 'waking' ? 0.46 : 0.32; frame(performance.now()); } },
  };
})();
