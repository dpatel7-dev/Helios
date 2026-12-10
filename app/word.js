'use strict';
// The sign-in page's HELIOS, as on the website's own pages: the word in 3D, made of the same square pixels as the
// website's D, with a little pixel world inside it: Sol over the dunes (by day), or at sunset in dark mode. It turns
// gently, follows the pointer a little, and with "reduce motion" it stands still. No WebGL: the same, flat.

(function () {
  const cv = document.getElementById('gate-word');
  if (!cv) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const night = window.matchMedia('(prefers-color-scheme: dark)');
  const L = {
    H: ['###.....###', '###.....###', '###.....###', '###.....###', '###.....###', '###.....###', '###########', '###########',
      '###########', '###.....###', '###.....###', '###.....###', '###.....###', '###.....###', '###.....###'],
    E: ['###########', '###########', '###########', '###........', '###........', '###........', '########...', '########...',
      '########...', '###........', '###........', '###........', '###########', '###########', '###########'],
    L: ['###........', '###........', '###........', '###........', '###........', '###........', '###........', '###........',
      '###........', '###........', '###........', '###........', '###########', '###########', '###########'],
    I: ['#########', '#########', '#########', '...###...', '...###...', '...###...', '...###...', '...###...',
      '...###...', '...###...', '...###...', '...###...', '#########', '#########', '#########'],
    O: ['..#######..', '.#########.', '###########', '####...####', '###.....###', '###.....###', '###.....###', '###.....###',
      '###.....###', '###.....###', '###.....###', '####...####', '###########', '.#########.', '..#######..'],
    S: ['..#########', '.##########', '###########', '###........', '###........', '###........', '##########.', '###########',
      '.##########', '........###', '........###', '........###', '###########', '##########.', '#########..'],
  };
  const rows = Array.from({ length: 15 }, () => '');
  for (const ch of 'HELIOS') for (let r = 0; r < 15; r++) rows[r] += (rows[r] ? '..' : '') + L[ch][r];
  const GW = rows[0].length, GH = 15, PX = 8, DEPTH = 2.6;
  const full = (x, r) => r >= 0 && r < GH && x >= 0 && x < GW && rows[r][x] === '#';

  // ---- the world inside: sky in bands, Sol, and dunes that drift ----
  const land = document.createElement('canvas');
  land.width = GW * PX; land.height = GH * PX;
  const lg = land.getContext('2d');
  const W = land.width, H = land.height;
  function paint(t) {
    const dark = night.matches;
    const skyBands = dark ? ['#2c2a5e', '#4b3a74', '#7a4c7c', '#b5607a', '#e88a6a', '#f6b26b'] : ['#6fb3f5', '#86c1f7', '#9fcdf8', '#b8daf9', '#cfe6fa', '#e4f1fb'];
    const horizon = Math.round(H * 0.62);
    lg.fillStyle = skyBands[skyBands.length - 1];
    lg.fillRect(0, 0, W, H);                                              // (under the dunes, no gaps)
    for (let i = 0; i < skyBands.length; i++) {
      lg.fillStyle = skyBands[i];
      lg.fillRect(0, Math.floor((i / skyBands.length) * horizon), W, Math.ceil(horizon / skyBands.length) + 1);
    }
    if (window.Space && Space.paintSun) Space.paintSun(lg, Math.round(W * 0.6), Math.round(H * (dark ? 0.56 : 0.36)), 13, t, 1, still);
    const dunes = dark ? [['#7a4a63', 0.6, 9, 0.011], ['#5e3a55', 0.72, 7, 0.017], ['#3f2a44', 0.84, 6, 0.023]]
      : [['#f3d389', 0.6, 9, 0.011], ['#e9b964', 0.72, 7, 0.017], ['#d49643', 0.84, 6, 0.023]];
    dunes.forEach(([c, y0, amp, f], i) => {
      lg.fillStyle = c;
      const drift = still ? 0 : t * (2 + i * 2);
      for (let x = 0; x < W; x++) {
        const y = Math.round(H * y0 + Math.sin((x + drift) * f + i * 2) * amp + Math.sin((x + drift) * f * 2.7 + i) * amp * 0.35);
        lg.fillRect(x, y, 1, H - y);
      }
    });
    const ink = dark ? 'rgb(232,232,240)' : 'rgb(17,17,19)';
    lg.fillStyle = ink;                                                   // the letters' own edge, in ink
    for (let r = 0; r < GH; r++) for (let x = 0; x < GW; x++) {
      if (!full(x, r)) continue;
      const X = x * PX, Y = r * PX;
      if (!full(x - 1, r)) lg.fillRect(X, Y, 1, PX);
      if (!full(x + 1, r)) lg.fillRect(X + PX - 1, Y, 1, PX);
      if (!full(x, r - 1)) lg.fillRect(X, Y, PX, 1);
      if (!full(x, r + 1)) lg.fillRect(X, Y + PX - 1, PX, 1);
    }
  }

  const gl = cv.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
  const flat = !gl;
  let tex, count = 0, U = {};
  if (gl) {
    const v = [];
    const quad = (a, b, c, d, n, uv, f) => { for (const i of [0, 1, 2, 0, 2, 3]) { const p = [a, b, c, d][i]; v.push(p[0], p[1], p[2], n[0], n[1], n[2], uv ? uv[i][0] : 0, uv ? uv[i][1] : 0, f); } };
    const z1 = DEPTH / 2, z0 = -DEPTH / 2;
    for (let r = 0; r < GH; r++) for (let x = 0; x < GW; x++) {
      if (!full(x, r)) continue;
      const X0 = x - GW / 2, X1 = X0 + 1, Y1 = GH / 2 - r, Y0 = Y1 - 1;
      const u0 = x / GW, u1 = (x + 1) / GW, v0 = r / GH, v1 = (r + 1) / GH;
      quad([X0, Y0, z1], [X1, Y0, z1], [X1, Y1, z1], [X0, Y1, z1], [0, 0, 1], [[u0, v1], [u1, v1], [u1, v0], [u0, v0]], 1);
      quad([X1, Y0, z0], [X0, Y0, z0], [X0, Y1, z0], [X1, Y1, z0], [0, 0, -1], null, 0);
      if (!full(x - 1, r)) quad([X0, Y0, z0], [X0, Y0, z1], [X0, Y1, z1], [X0, Y1, z0], [-1, 0, 0], null, 0);
      if (!full(x + 1, r)) quad([X1, Y0, z1], [X1, Y0, z0], [X1, Y1, z0], [X1, Y1, z1], [1, 0, 0], null, 0);
      if (!full(x, r - 1)) quad([X0, Y1, z1], [X1, Y1, z1], [X1, Y1, z0], [X0, Y1, z0], [0, 1, 0], null, 0);
      if (!full(x, r + 1)) quad([X0, Y0, z0], [X1, Y0, z0], [X1, Y0, z1], [X0, Y0, z1], [0, -1, 0], null, 0);
    }
    const data = new Float32Array(v);
    count = data.length / 9;
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec3 aP; attribute vec3 aN; attribute vec2 aU; attribute float aF;' +
      'uniform mat4 uM; uniform mat4 uV; varying vec3 vN; varying vec2 vU; varying float vF;' +
      'void main() { vN = mat3(uM) * aN; vU = aU; vF = aF; gl_Position = uV * uM * vec4(aP, 1.0); }'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D uT; uniform vec3 uInk; uniform vec3 uL; uniform float uNight;' +
      'varying vec3 vN; varying vec2 vU; varying float vF;' +
      'void main() { vec3 n = normalize(vN); float l = max(dot(n, normalize(uL)), 0.0);' +
      '  if (vF > 0.5) { gl_FragColor = vec4(texture2D(uT, vU).rgb, 1.0); return; }' +
      '  float k = 0.55 + 0.75 * l + 0.18 * n.y; vec3 c = uInk * k; gl_FragColor = vec4(mix(c, uInk * 1.6, uNight * 0.15), 1.0); }'));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    [['aP', 3, 0], ['aN', 3, 3], ['aU', 2, 6], ['aF', 1, 8]].forEach(([name, n, off]) => {
      const loc = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 36, off * 4);
    });
    for (const n of ['uM', 'uV', 'uT', 'uInk', 'uL', 'uNight']) U[n] = gl.getUniformLocation(prog, n);
    tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
  }
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
  const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); };
  const trans = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  const rotY = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
  const rotX = (a) => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
  const scale = (k) => new Float32Array([k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1]);

  let px = 0, py = 0, tx = 0, ty = 0, last = 0;
  addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  const t0 = performance.now();
  function frame(now) {
    if (!cv.isConnected || cv.closest('[hidden]')) { setTimeout(() => requestAnimationFrame(frame), 800); return; }   // (only while the sign-in shows)
    if (!still) requestAnimationFrame(frame);
    const t = (now - t0) / 1000;
    if (now - last > 40 || still) { last = now; paint(t); if (gl) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, land); } }
    const dpr = Math.min(2, devicePixelRatio || 1), CW = Math.round(cv.clientWidth * dpr), CH = Math.round(cv.clientHeight * dpr);
    if (cv.width !== CW || cv.height !== CH) { cv.width = CW; cv.height = CH; }
    if (flat) {
      const c = cv.getContext('2d'), u = Math.max(1, Math.floor(Math.min(CW / GW, CH / GH) * 0.86)), ox = Math.floor((CW - u * GW) / 2), oy = Math.floor((CH - u * GH) / 2);
      c.clearRect(0, 0, CW, CH);
      c.imageSmoothingEnabled = false;
      for (let r = 0; r < GH; r++) for (let x = 0; x < GW; x++) if (full(x, r)) c.drawImage(land, x * PX, r * PX, PX, PX, ox + x * u, oy + r * u, u, u);
      return;
    }
    px += (tx - px) * 0.05; py += (ty - py) * 0.05;
    gl.viewport(0, 0, CW, CH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const asp = CW / CH, fov = 0.5, dist = 46, viewH = 2 * dist * Math.tan(fov / 2), viewW = viewH * asp;
    const k = Math.min((viewW * 0.86) / GW, (viewH * 0.8) / GH);
    const ry = (still ? 0 : Math.sin(t * 0.45) * 0.16) + px * 0.2, rx = -0.1 + (still ? 0 : Math.sin(t * 0.33) * 0.05) + py * 0.12;
    gl.uniformMatrix4fv(U.uM, false, mul(trans(0, 0, -dist), mul(rotY(ry), mul(rotX(rx), scale(k)))));
    gl.uniformMatrix4fv(U.uV, false, persp(fov, asp, 1, 200));
    gl.uniform1i(U.uT, 0);
    const dark = night.matches;
    gl.uniform3fv(U.uInk, dark ? [0.2, 0.2, 0.25] : [0.11, 0.11, 0.13]);
    gl.uniform3fv(U.uL, [-0.5, 0.8, 0.6]);
    gl.uniform1f(U.uNight, dark ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
  requestAnimationFrame(frame);
})();
