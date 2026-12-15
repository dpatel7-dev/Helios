'use strict';
// Helios, the app. The same page runs in two places:
//   - on the website (/helios/app): you sign in with GitHub; files are the .csv files you attach.
//   - on your computer (`helios app`): your own settings; files come from the folder you started it in, and your
//     connectors (MCP servers) are tools too, asking you before anything that changes something.
// Either way it talks to /helios/v1/ (the website's gateway, or Helios on your computer standing in for it), and the
// agent loop is the one the terminal Helios uses: Phaethon answers, calling Kepler, Hermes and Orion as tools.

(function () {
  const $ = (id) => document.getElementById(id);
  const HOST = document.documentElement.dataset.host === 'desktop' ? 'desktop' : 'web';
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const MOD = MAC ? '⌘' : 'Ctrl';
  const ALT = MAC ? '⌥' : 'Alt';
  const FILE_ARGS = { look: ['table'], calc: ['table'], plan_deliveries: ['stops'], plan_jobs: ['jobs', 'people', 'add'], portfolio: ['prices'] };
  const FOCUS = {
    Kepler: { hue: 'var(--m-kepler)', about: 'Exact sums, questions about tables of numbers, and trading.' },
    Hermes: { hue: 'var(--m-hermes)', about: 'Heating, batteries, charging cars, robots, buildings: it runs them.' },
    Orion: { hue: 'var(--m-orion)', about: 'Plans a crew\'s day of jobs, and delivery routes.' },
  };
  const STARTERS = [
    { focus: 'Orion', text: 'Plan tomorrow for a crew of four: twelve repair jobs across town, the urgent ones first.' },
    { focus: 'Kepler', text: 'Dinner was $184.50 plus an 18% tip, split five ways. How much each?' },
    { focus: 'Hermes', text: 'Keep a house warm through a winter night as cheaply as it can.' },
    { code: true, text: 'Write a Python function that checks whether a sentence is a palindrome, ignoring spaces.' },
    { text: 'Explain how a heat pump works in three sentences.' },
  ];
  const SYSTEM_CODE = 'You are Phaethon Code, a careful programmer. Answer with working code and a short explanation.';
  const SYSTEM_PLAIN = 'You are Phaethon. Keep answers short unless asked for more.';
  const MOST_FILE = 4 * 1024 * 1024;

  const S = {
    me: null, profile: 'personal', models: [], planet: null, chats: [], cur: null, think: false,
    busy: null, waiting: null, kit: {}, conn: null, open: new Map(), asking: new Map(), states: {}, files: {}, pal: { items: [], sel: 0 },
  };

  // ── little helpers ─────────────────────────────────────────────────────────────────────────────────────
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;                       // (only ever Markdown from md.js, which escapes first)
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const svg = (d, extra = '') => { const s = h('span'); s.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true">' + d + extra + '</svg>'; return s.firstChild; };
  const ICON = {
    chev: '<path d="M8 5l5 5-5 5"/>', ok: '<path d="M4.5 10.5l3.5 3.5 7.5-8"/>', bad: '<circle cx="10" cy="10" r="7"/><path d="M10 6.5v4.5M10 13.6v.1"/>',
    ask: '<circle cx="10" cy="10" r="7"/><path d="M10 9.5v4M10 6.6v.1"/>', x: '<path d="M6 6l8 8M14 6l-8 8"/>', stop: '<rect x="6" y="6" width="8" height="8" rx="1.5" fill="currentColor" stroke="none"/>',
    send: '<path d="M10 15V5M5.5 9.5L10 5l4.5 4.5"/>', file: '<path d="M6 3h5l4 4v10H6z"/><path d="M11 3v4h4"/>', paused: '<path d="M8 6v8M12 6v8"/>',
  };
  const sleep = (ms, signal) => new Promise((res, rej) => {
    if (signal && signal.aborted) return rej(abortError());
    const t = setTimeout(res, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(abortError()); }, { once: true });
  });
  const abortError = () => Object.assign(new Error('Stopped.'), { name: 'AbortError' });
  class Oops extends Error { constructor(m, more) { super(m); Object.assign(this, more || {}); } }
  const kb = (n) => n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  const prefs = (() => { try { return JSON.parse(localStorage.getItem('helios.prefs') || '{}'); } catch { return {}; } })();
  const savePrefs = () => { try { localStorage.setItem('helios.prefs', JSON.stringify(prefs)); } catch { /* private mode */ } };

  function hueOf(id) {
    id = String(id || '');
    if (/code/.test(id)) return 'var(--m-code)';
    if (/phaethon/.test(id)) return 'var(--m-phaethon)';
    if (/^kepler/.test(id)) return 'var(--m-kepler)';
    if (/hyperion|kepler|hermes|orion/.test(id)) return 'var(--m-hyperion)';
    return 'var(--ink-3)';
  }
  const lineName = (line) => String(line || '').replace(/(^|-)(\w)/g, (_, a, b) => a + b.toUpperCase()).replace('-Lts', '-LTS');

  function owner(tool) {
    const t = String(tool || '');
    if (t.includes('__')) { const [srv, ...rest] = t.split('__'); return { who: srv, what: rest.join('__'), hue: 'var(--m-tool)', conn: true }; }
    if ((S.computerNames || (window.Work && window.Work.COMPUTER) || []).includes(t)) return { who: 'its computer', what: t, hue: 'var(--ink-2)', computer: true };
    // (Hermes first: home_plan, charge_plan and building_plan are Hermes's, though they say "plan")
    if (/heat|home|batter|robot|sort|land|ev\b|ev_|charg|build|fly|pilot|hermes|control|fleet/.test(t)) return { who: 'Hermes', what: t, hue: 'var(--m-hermes)' };
    if (/plan|route|deliver|crew|schedul|replan/.test(t)) return { who: 'Orion', what: t, hue: 'var(--m-orion)' };
    if (/calc|ask|look|trade|portfolio|market|price|sum|money/.test(t)) return { who: 'Kepler', what: t, hue: 'var(--m-kepler)' };
    if (/sim/.test(t)) return { who: 'Helios', what: t, hue: 'var(--sol)' };
    return { who: 'Hyperion', what: t, hue: 'var(--m-hyperion)' };
  }

  // ── talking to /helios/v1 ──────────────────────────────────────────────────────────────────────────────────
  const entKey = () => { try { return sessionStorage.getItem('helios.enterprise') || localStorage.getItem('helios.enterprise') || ''; } catch { return ''; } };

  // What Helios does, in the browser's DevTools console (F12, or right-click > Inspect > Console): every request, its
  // answer and how long it took, the waits and the tries again. Nothing secret is written there: no keys, no
  // cookies, no messages' words.
  let reqs = 0;
  const say = (how, ...a) => { try { console[how]('%cHelios', 'color:#e04e7f;font-weight:700', ...a); } catch { /* no console */ } };
  const log = (...a) => say('info', ...a);
  const warn = (...a) => say('warn', ...a);
  function brief(d) {                    // (what's worth seeing of an answer, for the console)
    const out = {};
    for (const k of ['error', 'status', 'warming', 'retry', 'id', 'note', 'limit', 'left', 'cost', 'object']) if (d && d[k] != null && d[k] !== '') out[k] = d[k];
    if (d && d.choices) out.answered = true;
    return Object.keys(out).length ? out : '';
  }

  /** One request to the gateway. A dropped connection (the website restarting, a Wi-Fi blip) is tried again by
   *  itself for anything that's safe to send twice: reading, and waking a model. */
  async function call(method, path, body, signal, { tries } = {}) {
    const headers = { 'X-Helios': 'app', Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (HOST === 'web' && S.profile === 'enterprise' && path.startsWith('/helios/v1/') && entKey()) headers.Authorization = 'Bearer ' + entKey();
    if (HOST === 'desktop') headers['X-Helios-Profile'] = S.profile;
    const n = ++reqs;
    const t0 = performance.now();
    const again = tries != null ? tries : method === 'GET' || /\/peachytime$/.test(path) ? 3 : 0;
    let res;
    for (let k = 0; ; k++) {
      try {
        res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin', signal, cache: 'no-store' });
        break;
      } catch (e) {
        const ms = Math.round(performance.now() - t0);
        if (e.name === 'AbortError') { log('#' + n, method, path, 'stopped after', ms, 'ms'); throw e; }
        const wait = [1, 3, 6][k] || 6;
        warn('#' + n, method, path, 'couldn\'t reach the website after', ms, 'ms:', e.name + ': ' + e.message,
          navigator.onLine === false ? '(the browser says it\'s offline)' : '', k < again ? '- trying again in ' + wait + ' s' : '- giving up');
        if (k >= again) {
          throw new Oops(HOST === 'web' ? 'Couldn\'t reach the website. Check your connection, then try again.' : 'Helios on this computer stopped. Start it again with: helios app', { net: true });
        }
        await sleep(wait * 1000, signal);
      }
    }
    let data = {};
    let raw = '';
    try { raw = await res.text(); data = JSON.parse(raw || '{}'); } catch { data = {}; }
    const ms = Math.round(performance.now() - t0);
    const what = brief(data);
    if (res.ok || res.status === 202) log('#' + n, method, path, '->', res.status, 'in', ms, 'ms', what);
    else warn('#' + n, method, path, '->', res.status, 'in', ms, 'ms', what || '(not JSON: ' + raw.slice(0, 120).replace(/\s+/g, ' ') + ')');
    return { status: res.status, data: data || {}, retry: Number(res.headers.get('retry-after')) || 0 };
  }

  function failure(r) {
    const d = r.data || {};
    if (r.status === 401 && d.signin && HOST === 'web') { showGate(); return new Oops('Sign in again to carry on.'); }
    if (r.status === 404 && S.profile === 'enterprise' && HOST === 'web' && d.error === 'Not here.') return new Oops('That enterprise key wasn\'t accepted. Check it in Details.');
    return new Oops(d.error || ({ 429: 'That\'s the limit for now.', 502: 'The model didn\'t answer. Try again.', 503: 'That model isn\'t available right now.' })[r.status]
      || 'Something went wrong (' + r.status + ').');
  }

  /** One answer from a chat model, waiting while it wakes or works (and asking again once if it fails). */
  async function ask(model, messages, tools, { signal, onWait, think = S.think }) {
    // Thinking takes room: with only 1,500 words a model could think the whole time and never answer (a blank reply).
    const body = { model, messages, max_tokens: think ? (S.profile === 'enterprise' ? 8192 : 6144) : (S.profile === 'enterprise' ? 4096 : 1500) };
    if (tools.length) Object.assign(body, { tools, tool_choice: 'auto' });
    body.chat_template_kwargs = { enable_thinking: !!think };       // (said both ways: Qwen models think first unless told not to)
    const start = Date.now();
    let again = 1;
    log('asking', model, '-', messages.length, 'messages,', tools.length, 'tools' + (body.chat_template_kwargs.enable_thinking ? ', thinking' : ''));
    for (;;) {
      let r;
      try { r = await call('POST', '/helios/v1/chat/completions', body, signal); } catch (e) {
        if (e.net && again-- > 0) { warn('the question didn\'t get through: sending it again'); onWait('again'); await sleep(3000, signal); continue; }
        throw e;
      }
      for (;;) {
        if (r.status === 503 && r.data.warming && Date.now() - start < 25 * 60000) {
          onWait('waking');
          await sleep(1000 * Math.min(60, r.retry || r.data.retry || 30), signal);
          r = await call('POST', '/helios/v1/chat/completions', body, signal);
          continue;
        }
        if (r.status === 202 && r.data.id) {
          onWait(r.data.warming ? 'waking' : 'working');
          log('job', r.data.id, r.data.warming ? 'waiting for ' + model + ' to wake up' : 'being answered', '-', Math.round((Date.now() - start) / 1000), 's so far');
          if (Date.now() - start > 25 * 60000) throw new Oops('The model still hadn\'t answered after 25 minutes. Try again later.');
          await sleep(1000 * Math.min(30, Math.max(2, Number(r.data.retry) || 5)), signal);
          r = await call('GET', '/helios/v1/chat/jobs/' + encodeURIComponent(r.data.id), undefined, signal);
          continue;
        }
        break;
      }
      if (r.status === 200) {
        log(model, 'answered in', Math.round((Date.now() - start) / 1000), 's');
        const choice = (r.data.choices && r.data.choices[0]) || {};
        const msg = choice.message || {};
        const thought = String(msg.reasoning || msg.reasoning_content || '').trim();
        msg.content = String(msg.content || '').replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
        if (!msg.content && !(msg.tool_calls && msg.tool_calls.length)) {
          if (think) {                    // it thought until it ran out of room: ask once more, straight to the answer
            warn(model, 'thought', choice.finish_reason === 'length' ? 'until it ran out of room' : 'and wrote nothing', '- asking again without thinking');
            onWait('again');
            const again = await ask(model, messages, tools, { signal, onWait, think: false });
            return Object.assign(again, { thought: again.thought || thought, retried: true });
          }
          warn(model, 'wrote nothing back (finish:', choice.finish_reason || '?', ')');
        }
        return { msg, servedBy: r.data.served_by || '', thought, finish: choice.finish_reason || '' };
      }
      if ((r.status === 502 || (r.status === 404 && !(S.profile === 'enterprise' && r.data.error === 'Not here.'))) && again-- > 0) { warn('that didn\'t work (' + r.status + '): asking again'); onWait('again'); continue; }
      warn('giving up on this question:', r.status, r.data.error || '');
      throw failure(r);
    }
  }

  /** A job on Kepler, Hermes and Orion ({do: ...}): its output, once it's done. */
  async function run(input, { signal, onWait }) {
    const start = Date.now();
    log('running', input.do + (input.name ? ' ' + input.name : ''));
    let r;
    try { r = await call('POST', '/helios/v1/run', { input }, signal); } catch (e) {
      if (!e.net) throw e;
      warn('that didn\'t get through: sending it again');
      await sleep(3000, signal);
      r = await call('POST', '/helios/v1/run', { input }, signal);
    }
    for (;;) {
      if (r.status === 503 && r.data.warming && Date.now() - start < 20 * 60000) {
        onWait('waking');
        await sleep(1000 * Math.min(60, r.retry || 30), signal);
        r = await call('POST', '/helios/v1/run', { input }, signal);
        continue;
      }
      if ((r.status === 200 || r.status === 202) && ['IN_QUEUE', 'IN_PROGRESS'].includes(r.data.status) && r.data.id) {
        onWait(r.data.status === 'IN_QUEUE' ? 'waking' : 'working');
        if (Date.now() - start > 20 * 60000) throw new Oops('It took too long (over 20 minutes).');
        await sleep(Math.min(5000, 800 + (Date.now() - start) / 10), signal);
        r = await call('GET', '/helios/v1/status/' + encodeURIComponent(r.data.id), undefined, signal);
        continue;
      }
      break;
    }
    if (r.status !== 200) throw failure(r);
    if (r.data.status && r.data.status !== 'COMPLETED') throw new Oops('It stopped: ' + String(r.data.status).toLowerCase().replace('_', ' ') + (r.data.error ? ' (' + String(r.data.error).slice(0, 200) + ')' : ''));
    const out = r.data.output !== undefined ? r.data.output : r.data;
    if (out && out.error) throw new Oops(out.error);
    return out;
  }

  async function kitFor(runModel, signal, onWait) {
    const k = S.profile + '|' + runModel.line;
    if (!S.kit[k]) S.kit[k] = await run({ do: 'tools', line: runModel.line }, { signal, onWait });
    return S.kit[k];
  }

  async function connectors() {
    if (HOST !== 'desktop') return null;
    if (!S.conn) {
      const r = await call('GET', '/helios/local/connectors');
      S.conn = r.status === 200 ? r.data : { tools: [], info: {}, servers: [], problems: [r.data.error || 'couldn\'t start them'] };
    }
    return S.conn;
  }

  // ── the agent: Phaethon answers, and calls the other models (and your connectors) as it needs them ──────────
  function attachedFor(chat) { return S.files[chat.id] || []; }

  function findFile(chat, name) {
    const want = String(name || '').trim().toLowerCase();
    const base = want.split('/').pop();
    return attachedFor(chat).find((f) => f.name.toLowerCase() === want) || attachedFor(chat).find((f) => f.name.toLowerCase() === base);
  }

  async function useTool(chat, call_, args, line, signal, onWait) {
    const name = call_.function.name;
    if (S.conn && S.conn.info && S.conn.info[name]) return connectorTool(call_, args, signal);
    if (HOST === 'desktop') {
      const attached = {};
      for (const f of attachedFor(chat)) attached[f.name] = f.text;
      const r = await call('POST', '/helios/local/tool', { name, args, line, attached }, signal);
      if (r.status !== 200) return 'error: ' + (r.data.error || 'it didn\'t run');
      return String(r.data.text);
    }
    const files = {};
    const a = { ...args };
    for (const k of FILE_ARGS[name] || []) {
      if (a[k] === undefined || a[k] === null || a[k] === '') continue;
      const many = Array.isArray(a[k]);
      const got = [];
      for (const n of many ? a[k] : [a[k]]) {
        const f = findFile(chat, n);
        if (!f) {
          const have = attachedFor(chat).map((x) => x.name);
          return 'error: there\'s no file called ' + n + ' attached' + (have.length ? ' (attached: ' + have.join(', ') + ')' : '; ask the person to attach it');
        }
        files[f.name] = f.text;
        got.push(f.name);
      }
      a[k] = many ? got : got[0];
    }
    try {
      const out = await run({ do: 'tool', line, name, args: a, files }, { signal, onWait });
      return out && out.text !== undefined ? String(out.text) : JSON.stringify(out);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return 'error: ' + e.message;
    }
  }

  // ── each model's own computer (on the server: computer/host.py), one step a request ───────────────────────────
  function computerId(chat, model) {
    chat.computers = chat.computers || {};
    if (!chat.computers[model.id]) {
      const b = crypto.getRandomValues(new Uint8Array(16));
      chat.computers[model.id] = 'c' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    }
    return chat.computers[model.id];
  }

  async function computerTool(chat, model, name, args, line, signal, onWait) {
    const id = computerId(chat, model);
    try {
      const out = await run({ do: 'computer', line, computer: id, model: model.id, name, args }, { signal, onWait });
      chat.screens = chat.screens || {};
      chat.screens[id] = { files: out.files || [], page: out.page || null, done: out.done || null };
      drawWork();
      return String(out.text);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return 'error: ' + e.message;
    }
  }

  function noteComputer(kit) {
    const ready = !!(kit && kit.computer);
    if (ready !== S.computerReady) {
      S.computerReady = ready;
      S.computerNames = ready ? kit.computer.tools.map((t) => t.function.name) : null;
      $('computer').hidden = !ready;
    }
  }

  function setComputer(v) { S.useComputer = v; prefs.computer = v; savePrefs(); $('computer').setAttribute('aria-checked', String(v)); drawWork(); }

  // ── the web, without a computer: searching and reading pages (on the server: {do: 'web'}, with its search key) ──
  function noteWeb(kit) {
    const ready = !!(kit && kit.web);
    if (ready !== S.webReady) { S.webReady = ready; $('web').hidden = !ready; }
  }
  function setWeb(v) { S.useWeb = v; prefs.web = v; savePrefs(); $('web').setAttribute('aria-checked', String(v)); }

  async function webTool(name, args, line, signal, onWait) {
    try {
      const out = await run({ do: 'web', line, name, args }, { signal, onWait });
      return String(out.text);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return 'error: ' + e.message;
    }
  }

  // ── sub-models (Lambda): each model's three, the same model with its own instructions ("moons" under it) ─────
  const familyOf = (p) => !p ? null : p.code ? 'code' : p.focus ? p.focus.toLowerCase() : 'phaethon';
  function subsFor(p) {
    const fam = familyOf(p);
    return Object.entries(S.subs || {}).filter(([, v]) => v.family === fam).map(([id, v]) => Object.assign({ id }, v));
  }
  const subKey = (p) => 'sub.' + S.profile + '.' + (curLine() || '') + '.' + (p ? p.key : '');
  const subOf = (p) => subsFor(p).find((x) => x.id === prefs[subKey(p)]) || null;
  function noteSubs(kit) {
    const subs = (kit && kit.submodels) || null;
    if (JSON.stringify(Object.keys(subs || {})) !== JSON.stringify(Object.keys(S.subs || {}))) { S.subs = subs; drawMoons(); }
  }
  function chooseSub(id) {
    const p = planet();
    if (!p) return;
    if (id) prefs[subKey(p)] = id; else delete prefs[subKey(p)];
    savePrefs();
    drawMoons();
  }
  function drawMoons() {
    const p = planet();
    const subs = subsFor(p);
    const box = $('moons');
    box.hidden = !subs.length;
    if (!subs.length) { box.replaceChildren(); return; }
    const on = subOf(p);
    const moon = (id, label, about) => h('button', { class: 'moon', role: 'radio', 'aria-checked': String((on ? on.id : null) === id), title: about,
      style: { '--hue': p.hue }, onclick: () => chooseSub(id) }, h('i'), h('span', { text: label }));
    box.replaceChildren(moon(null, p.name, 'The whole model, for anything'), ...subs.map((x) => moon(x.id, x.name, x.about + (x.connect ? ' (link it in Details)' : ''))));
    $('input').placeholder = 'Ask ' + p.name + (on ? ' ' + on.name : '');
  }
  async function loadSubs() {                 // (a line with sub-models: fetch its kit now, so its moons show before you ask)
    const runModel = runFor();
    if (!runModel || !runModel.submodels) { noteSubs(null); return; }
    try { noteSubs(await kitFor(runModel, undefined, () => {})); } catch { /* shown on the next question instead */ }
  }

  async function connectorTool(call_, args, signal) {
    const name = call_.function.name;
    const info = S.conn.info[name];
    let approved = false, always = false;
    if (!info.readOnly && !info.allowed) {
      const said = await new Promise((resolve) => { S.asking.set(call_.id, resolve); draw(); });
      S.asking.delete(call_.id);
      draw();
      if (said === 'no') return 'the person said no: not done';
      approved = true;
      always = said === 'always' && !info.noAlways;
      if (always) info.allowed = true;
    }
    const r = await call('POST', '/helios/local/connectors/call', { name, args, approved, always }, signal);
    return r.status === 200 ? String(r.data.text) : 'error: ' + (r.data.error || 'it didn\'t run');
  }

  const apiMessages = (hist) => hist.filter((m) => m.role !== 'x-note').map((m) => {
    const o = { role: m.role, content: m.content == null ? '' : m.content };
    if (m.tool_calls) o.tool_calls = m.tool_calls;
    if (m.tool_call_id) Object.assign(o, { tool_call_id: m.tool_call_id, name: m.name });
    return o;
  });

  async function turn(text) {
    const chat = current(true);
    const p = planet();
    if (!p) { toast('No model to talk to yet: see Details.'); openPanel(true); return; }
    const files = attachedFor(chat).filter((f) => f.fresh);
    files.forEach((f) => { f.fresh = false; });
    const content = text + (files.length ? '\n\n(Files attached: ' + files.map((f) => f.name).join(', ') + ')' : '');
    chat.history.push({ role: 'user', content, shown: text, files: files.map((f) => f.name), at: Date.now() });
    if (!chat.title || chat.title === 'New chat') chat.title = text.replace(/\s+/g, ' ').slice(0, 60);
    chat.model = p.model; chat.at = Date.now();
    drawChips();
    const ctrl = new AbortController();
    S.busy = ctrl;
    setBusy(true);
    const model = S.models.find((m) => m.id === p.model) || { id: p.model, name: p.name };
    const runModel = runFor();
    const onWait = (state) => {
      const waking = state === 'waking' || state === 'kepler-waking';
      const who = state === 'kit' ? 'Kepler, Hermes and Orion' : /^kepler/.test(state) ? 'Kepler' : model.name;
      S.waiting = Object.assign(S.waiting || { since: Date.now() }, {
        text: waking ? who + ' is waking up. After a quiet spell that takes a minute or two.'
          : state === 'again' ? 'That didn\'t work. Asking ' + model.name + ' again.' : who + ' is working on it.', hue: hueOf(model.id) });
      window.Space && Space.mood(waking ? 'waking' : 'working');
      drawWait();
    };
    S.waiting = { since: Date.now(), text: model.name + ' is reading.', hue: hueOf(model.id) };
    draw(true);
    save();
    try {
      if (p.focus === 'Kepler' && runModel && text.length <= 400) {      // Kepler itself answers: its program, worked out exactly
        const k = await keplerAnswer(chat, text, runModel, ctrl.signal, onWait);
        if (k.answered) { chat.history.push(k.message); return; }
        chat.history.push({ role: 'x-note', kind: 'note', content: 'Kepler couldn\'t turn that into an exact calculation' + (k.why ? ' (' + k.why + ')' : '') +
          ', so ' + model.name + ' is answering, with Kepler\'s tools.' });
        draw(true);
      }
      let kit = null;
      if (runModel && (!p.code || S.useComputer || subOf(p))) {   // (Phaethon Code: only for its own computer, or a sub-model)
        try { kit = await kitFor(runModel, ctrl.signal, (s) => onWait(s === 'waking' ? 'waking' : 'kit')); } catch (e) { if (e.name === 'AbortError') throw e; kit = null; }
      }
      noteComputer(kit);
      noteWeb(kit);
      noteSubs(kit);
      const conn = await connectors();
      let tools = [...((kit && !p.code && kit.tools) || []), ...((conn && conn.tools) || [])];
      let system = kit && !p.code ? kit.system : p.code ? SYSTEM_CODE : SYSTEM_PLAIN;
      if (p.focus && kit) {
        tools = tools.filter((t) => owner(t.function.name).who === p.focus || owner(t.function.name).conn);
        system += '\n\nThe person chose ' + p.focus + ' for this: use ' + p.focus + '\'s tools to answer.';
      }
      const comp = S.useComputer && kit && kit.computer ? kit.computer : null;   // (its own computer: a terminal, files, a browser)
      if (comp) {
        tools = tools.filter((t) => !comp.tools.some((c) => c.function.name === t.function.name)).concat(comp.tools);
        system += '\n\n' + comp.system;
      }
      const sub = subOf(p);
      const subInfo = sub && kit && kit.submodels && kit.submodels[sub.id];
      const webKit = !comp && kit && kit.web && (S.useWeb || (subInfo && (subInfo.tools || []).includes('search_web'))) ? kit.web : null;
      if (webKit) {
        tools = tools.filter((t) => !webKit.tools.some((w) => w.function.name === t.function.name)).concat(webKit.tools);
        system += '\n\n' + webKit.system;
      }
      if (subInfo) system += '\n\n' + subInfo.system;   // (the sub-model's own instructions, after its parent's: as it learned them)
      const rounds = S.profile === 'enterprise' ? 24 : 8;
      let done = false;
      for (let round = 0; round < rounds && !done; round++) {
        S.waiting = { since: S.waiting ? S.waiting.since : Date.now(), text: model.name + ' is thinking.', hue: hueOf(model.id) };
        window.Space && Space.mood('working');
        drawWait();
        const { msg, servedBy, thought, retried, finish } = await ask(model.id, [{ role: 'system', content: system }, ...apiMessages(chat.history)], tools, { signal: ctrl.signal, onWait });
        const calls = msg.tool_calls || [];
        if (!calls.length && !msg.content) {           // never a blank reply: say what happened, and offer to ask again
          chat.history.push({ role: 'x-note', kind: 'error', again: true, content: model.name + (finish === 'length'
            ? ' ran out of room before it wrote an answer.' : ' didn\'t write anything back.') + ' Try again, or ask more simply.' });
          done = true;
          break;
        }
        const said = calls.length ? { role: 'assistant', content: msg.content || '', tool_calls: calls, model: model.id }
          : { role: 'assistant', content: msg.content, model: model.id, served: servedBy };
        if (thought) said.thought = thought;
        if (retried) said.retried = true;
        chat.history.push(said);
        draw(true);
        if (!calls.length) { done = true; break; }
        for (const c of calls) {
          let args = {};
          let bad = false;
          try { args = typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function.arguments || {}); } catch { bad = true; }
          S.running = c.id;
          S.waiting = null;
          draw(true);
          const line = (runModel && runModel.line) || 'nyx';
          const onToolWait = (s) => onWait(s === 'waking' ? 'waking' : 'kit');
          const answer = bad ? 'error: the arguments weren\'t valid JSON; try again'
            : comp && comp.tools.some((t) => t.function.name === c.function.name) ? await computerTool(chat, model, c.function.name, args, line, ctrl.signal, onToolWait)
              : webKit && webKit.tools.some((t) => t.function.name === c.function.name) ? await webTool(c.function.name, args, line, ctrl.signal, onToolWait)
                : await useTool(chat, c, args, line, ctrl.signal, onToolWait);
          chat.history.push({ role: 'tool', tool_call_id: c.id, name: c.function.name, content: answer });
          S.running = null;
          draw(true);
          save();
        }
      }
      if (!done) chat.history.push({ role: 'x-note', kind: 'error', content: model.name + ' kept using tools without answering. Try asking more simply.' });
    } catch (e) {
      chat.history.push(e.name === 'AbortError' ? { role: 'x-note', kind: 'stopped', content: 'Stopped.' } : { role: 'x-note', kind: 'error', content: e.message, again: true });
    } finally {
      S.busy = null; S.waiting = null; S.running = null;
      for (const resolve of S.asking.values()) resolve('no');
      S.asking.clear();
      window.Space && Space.mood('idle');
      setBusy(false);
      chat.at = Date.now();
      save();
      draw(true);
      refreshUsage();
    }
  }

  /** Kepler answers on its own: it turns the question into a program and works it out exactly (with the attached
   *  table, if there's one). {answered, message} or {answered: false, why}. */
  async function keplerAnswer(chat, text, runModel, signal, onWait) {
    const line = runModel.line || 'nyx';
    const input = { do: 'ask', question: text };
    const csv = attachedFor(chat).filter((f) => /\.csv$/i.test(f.name)).pop();
    if (csv) Object.assign(input, { table: csv.text, table_name: csv.name.replace(/\.csv$/i, '').replace(/[^A-Za-z0-9]+/g, '_') || 'table' });
    let out;
    try {
      out = await run(input, { signal, onWait: (s) => onWait(s === 'waking' ? 'kepler-waking' : 'kepler') });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      warn('Kepler couldn\'t answer:', e.message);
      return { answered: false, why: e.message };
    }
    if (!out || out.answer == null || out.answer === '') { warn('Kepler couldn\'t answer:', (out && out.why) || 'no answer'); return { answered: false, why: out && out.why }; }
    log('Kepler answered', out.answer, 'with', out.program);
    return { answered: true, message: { role: 'assistant', model: 'kepler-' + line, by: out.model || 'Kepler-' + lineName(line),
      content: '**' + String(out.answer) + '**\n\nWorked out exactly, with this program:\n\n```\n' + out.program + '\n```' } };
  }

  function stop() { if (S.busy) S.busy.abort(); }

  // ── chats ──────────────────────────────────────────────────────────────────────────────────────────────────
  const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  function current(make) {
    let c = S.chats.find((x) => x.id === S.cur);
    if (!c && make) {
      c = { id: newId(), title: 'New chat', at: Date.now(), model: S.planet && planet() ? planet().model : null, history: [] };
      S.chats.unshift(c);
      S.cur = c.id;
    }
    return c;
  }

  async function loadChats() {
    let list = [];
    if (HOST === 'desktop') {
      const r = await call('GET', '/helios/local/chats?profile=' + S.profile);
      list = r.status === 200 ? r.data.chats || [] : [];
    } else {
      try { list = JSON.parse(localStorage.getItem('helios.chats.' + S.profile) || '[]'); } catch { list = []; }
    }
    S.chats = Array.isArray(list) ? list.filter((c) => c && c.id && Array.isArray(c.history)) : [];
    S.cur = null;
  }

  let saving = null;
  function save() {
    clearTimeout(saving);
    saving = setTimeout(async () => {
      const keep = S.chats.filter((c) => c.history.length).slice(0, 150);
      if (HOST === 'desktop') { await call('PUT', '/helios/local/chats?profile=' + S.profile, { chats: keep }); return; }
      let text = JSON.stringify(keep);
      while (text.length > 3500000 && keep.length > 1) { keep.pop(); text = JSON.stringify(keep); }
      try { localStorage.setItem('helios.chats.' + S.profile, text); } catch { /* full: the newest stay in memory */ }
    }, 250);
    drawRail();
  }

  function openChat(id) {
    if (S.busy) stop();
    S.cur = id;
    const c = current();
    if (c && c.model) {
      const p = planets().find((x) => x.model === c.model && !x.focus);
      if (p) S.planet = p.key;
    }
    S.open.clear();
    draw(true);
    drawOrbit();
    closeRailIfOverlay();
    $('input').focus();
  }

  function newChat() {
    if (S.busy) stop();
    S.cur = null;
    draw(true);
    closeRailIfOverlay();
    $('input').focus();
  }

  function deleteChat(id) {
    S.chats = S.chats.filter((c) => c.id !== id);
    delete S.files[id];
    if (S.cur === id) S.cur = null;
    save();
    draw(true);
  }

  // ── models: the orbit ──────────────────────────────────────────────────────────────────────────────────────
  function planets() {
    const out = [];
    const runModel = runFor();
    const line = runModel ? lineName(runModel.line) : '';
    const cl = curLine();
    const chats = S.models.filter((m) => m.kind === 'chat' && (!m.line || !cl || m.line === cl));
    for (const m of chats.filter((x) => !/code/.test(x.id))) {
      out.push({ key: m.id, model: m.id, name: m.name, hue: hueOf(m.id), about: m.about || 'Talks, and uses the other models as tools.' });
      if (runModel) for (const f of Object.keys(FOCUS)) out.push({ key: m.id + '@' + f.toLowerCase(), model: m.id, focus: f, name: f + (line ? '-' + line : ''), hue: FOCUS[f].hue, about: FOCUS[f].about });
    }
    for (const m of chats.filter((x) => /code/.test(x.id))) out.push({ key: m.id, model: m.id, code: true, name: m.name, hue: hueOf(m.id), about: m.about || 'The coder.' });
    return out;
  }
  const planet = () => planets().find((p) => p.key === S.planet) || planets()[0] || null;

  // ── lines: Aether, Nyx… (the website lists the newest first). You talk to one line's models at a time ─────────
  function linesHere() {
    const out = [];
    for (const m of S.models) if (m.line && m.kind === 'chat' && !out.includes(m.line)) out.push(m.line);
    return out;
  }
  function curLine() {
    const ls = linesHere();
    return ls.includes(S.line) ? S.line : ls[0] || null;
  }
  function runFor() {
    const line = curLine();
    return S.models.find((m) => m.kind === 'run' && m.line === line) || S.models.find((m) => m.kind === 'run') || null;
  }
  function chooseLine(line) {
    S.line = line;
    prefs['line.' + S.profile] = line;
    savePrefs();
    if (!planets().some((p) => p.key === S.planet)) S.planet = (planets()[0] || {}).key || null;
    S.subs = null;                             // (another line: its own sub-models, if it has any)
    drawAll();
    choose(S.planet);
    loadSubs();
  }

  function choose(key) {
    if (!planets().some((p) => p.key === key)) return;
    S.planet = key;
    prefs['planet.' + S.profile] = key;
    savePrefs();
    drawOrbit();
    if (!current() || !current().history.length) drawEmpty();
    $('input').placeholder = 'Ask ' + planet().name + (planet().focus && planet().focus !== 'Kepler' ? ' (through ' + (S.models.find((m) => m.id === planet().model) || {}).name + ')' : '');
    keepWarm();
    drawUsage();
    drawWork();
    drawMoons();
  }

  /** The planet in the sky that wears the ring: the model you're talking to. */
  function skyFocus() {
    const p = planet();
    if (window.Space && p) Space.focus(p.code ? 'code' : p.focus ? p.focus.toLowerCase() : 'phaethon');
  }

  function drawOrbit() {
    const ps = planets();
    const box = h('div', { class: 'orbit-in' });
    $('orbit').replaceChildren(box);
    if (!ps.some((p) => p.key === S.planet)) S.planet = ps[0] ? ps[0].key : null;
    ps.forEach((p, i) => {
      const t = ps.length > 1 ? i / (ps.length - 1) : 0.5;
      const cost = costWords(p.model);
      const b = h('button', { class: 'planet', role: 'radio', 'aria-checked': String(p.key === S.planet), title: p.name + ': ' + p.about + (cost ? ' Uses ' + cost + '.' : '') + (i < 9 ? '  (' + ALT + ' ' + (i + 1) + ')' : ''),
        style: { '--hue': p.hue, '--y': (-Math.sin(t * Math.PI) * 14).toFixed(1) + 'px' }, onclick: () => choose(p.key) }, h('i'), h('span', { text: p.name }));
      box.append(b);
    });
    if (planet()) $('input').placeholder = 'Ask ' + planet().name;
    skyFocus();
  }

  // ── drawing the chat ───────────────────────────────────────────────────────────────────────────────────────
  function nearBottom() { const s = $('scroll'); return s.scrollHeight - s.scrollTop - s.clientHeight < 140; }
  function toBottom() { const s = $('scroll'); s.scrollTop = s.scrollHeight; }

  function draw(stick) {
    const keep = stick || nearBottom();
    const chat = current();
    $('chat-title').textContent = chat && chat.history.length ? chat.title : 'New chat';
    const box = $('transcript');
    box.replaceChildren();
    if (!chat || !chat.history.length) { drawEmpty(); drawRail(); return; }
    $('empty').replaceChildren();
    const results = {};
    for (const m of chat.history) if (m.role === 'tool') results[m.tool_call_id] = m.content;
    let trail = null, spoke = false, lastUser = -1, read = [];
    chat.history.forEach((m, i) => { if (m.role === 'user') lastUser = i; });
    chat.history.forEach((m, i) => {
      if (m.role === 'user') {
        trail = null; spoke = false; read = [];
        box.append(h('div', { class: 'msg user' }, h('div', { class: 'say', text: m.shown != null ? m.shown : m.content }),
          m.files && m.files.length ? h('div', { class: 'files' }, m.files.map((f) => h('span', { class: 'chip' }, svg(ICON.file), f))) : null));
        return;
      }
      if (m.role === 'assistant') {
        const live = S.busy && i > lastUser;
        if (!spoke) {
          const mm = S.models.find((x) => x.id === m.model);
          box.append(h('div', { class: 'speaker', style: { '--hue': hueOf(m.model) } }, h('i'), h('b', { text: m.by || (mm ? mm.name : m.model || 'Phaethon') })));
          spoke = true;
        }
        if (m.thought) box.append(thoughtBlock(m.thought, i, m.retried));
        if (m.content) { trail = null; box.append(prose(m.content)); }
        if (m.tool_calls && m.tool_calls.length) {
          if (!trail) { trail = makeTrail(i, live); box.append(trail.el); }
          for (const c of m.tool_calls) trail.add(c, results[c.id], live);
          trail.finish(live);
          for (const c of m.tool_calls) {
            const u = c.function && c.function.name === 'open_page' ? pageOf(c.function.arguments) : null;
            if (u && !read.includes(u) && !/^error/.test(String(results[c.id] || ''))) read.push(u);
          }
        } else {
          trail = null;
          if (read.length && m.content) box.append(sourcesRow(read));
          if (m.served && /quick/.test(m.served)) box.append(h('div', { class: 'note', text: 'Answered by ' + m.served + '.' }));
        }
        return;
      }
      if (m.role === 'x-note') {
        trail = null;
        const el = h('div', { class: m.kind === 'error' ? 'msg oops' : 'msg note', text: m.content });
        if (m.again && i === chat.history.length - 1 && !S.busy) el.append(h('button', { class: 'btn-text', text: 'Try again', onclick: tryAgain }));
        box.append(el);
      }
    });
    if (S.waiting) box.append(waitRow());
    if (keep) requestAnimationFrame(toBottom);
    drawRail();
    drawWork();
  }

  /** The address an open_page call read (only http(s) ones are shown as links). */
  function pageOf(args) {
    let a = args;
    try { if (typeof a === 'string') a = JSON.parse(a || '{}'); } catch { return null; }
    let u = String((a && a.url) || '').trim();
    if (!u) return null;
    if (!/^[a-z]+:\/\//i.test(u)) u = 'https://' + u;
    try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; }
  }

  /** Under an answer: the pages the model read to write it. */
  function sourcesRow(urls) {
    return h('div', { class: 'sources' }, h('span', { class: 'sources-label', text: 'Read' }),
      urls.slice(0, 8).map((u) => {
        const x = new URL(u);
        return h('a', { class: 'source', href: u, target: '_blank', rel: 'noopener noreferrer', title: u, text: x.host.replace(/^www\./, '') + (x.pathname.length > 1 ? x.pathname.slice(0, 28) + (x.pathname.length > 28 ? '…' : '') : '') });
      }));
  }

  /** What the model thought before it answered: folded away, open it to see. */
  function thoughtBlock(text, i, retried) {
    const key = 'th' + i;
    const open = S.open.has(key) ? S.open.get(key) : false;
    const head = h('button', { class: 'thought-head', 'aria-expanded': String(open), text: retried ? 'How it thought (it ran out of room, so it answered again without thinking)' : 'How it thought' });
    const el = h('div', { class: 'thought' + (open ? ' open' : '') }, head, h('div', { class: 'fold' }, h('div', {}, h('div', { class: 'thought-text', text }))));
    head.addEventListener('click', () => { const o = !el.classList.contains('open'); S.open.set(key, o); el.classList.toggle('open', o); head.setAttribute('aria-expanded', String(o)); });
    return el;
  }

  function prose(text) {
    const el = h('div', { class: 'prose', html: window.MD.render(text) });
    el.querySelectorAll('pre').forEach((pre) => {
      const lang = pre.dataset.lang || 'code';
      const copy = h('button', { text: 'Copy', onclick: () => { navigator.clipboard.writeText(pre.textContent).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy'; }, 1400); }); } });
      const wrap = h('div', { class: 'code' }, h('div', { class: 'code-top' }, h('span', { text: lang }), copy));
      pre.replaceWith(wrap);
      wrap.append(pre);
    });
    return el;
  }

  function gist(args) {
    const parts = [];
    for (const [k, v] of Object.entries(args || {})) {
      const s = typeof v === 'string' ? v : JSON.stringify(v);
      parts.push(k + ' ' + (s.length > 40 ? s.slice(0, 38) + '…' : s));
      if (parts.join(', ').length > 70) break;
    }
    return parts.join(', ');
  }

  function makeTrail(id, live) {
    const key = 't' + id;
    const steps = h('div', { class: 'steps' });
    const head = h('button', { class: 'trail-head', 'aria-expanded': 'false' });
    const el = h('div', { class: 'trail' }, head, h('div', { class: 'fold' }, h('div', {}, steps)));
    const owners = [];
    let count = 0, failed = 0;
    head.addEventListener('click', () => { const o = !el.classList.contains('open'); S.open.set(key, o); el.classList.toggle('open', o); head.setAttribute('aria-expanded', String(o)); });
    return {
      el,
      add(c, result, liveNow) {
        count++;
        let args = {};
        try { args = typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : c.function.arguments || {}; } catch { args = { arguments: c.function.arguments }; }
        const o = owner(c.function.name);
        if (!owners.some((x) => x.who === o.who)) owners.push(o);
        const asking = S.asking.has(c.id);
        const running = result === undefined && liveNow && !asking;
        const bad = result !== undefined && /^error:|^the person said no/.test(result);
        if (bad) failed++;
        const glyph = asking ? h('span', { class: 'glyph ask' }, svg(ICON.ask)) : running ? h('span', { class: 'glyph' }, h('span', { class: 'spin' }))
          : result === undefined ? h('span', { class: 'glyph' }, svg(ICON.paused)) : h('span', { class: 'glyph ' + (bad ? 'bad' : 'ok') }, svg(bad ? ICON.bad : ICON.ok));
        const sk = 's' + c.id;
        const isOpen = S.open.has(sk) ? S.open.get(sk) : asking;
        const sh = h('button', { class: 'step-head', 'aria-expanded': String(isOpen) }, glyph, h('span', { class: 'who', text: o.who }), h('span', { class: 'what', text: o.what }),
          h('span', { class: 'gist', text: gist(args) }), svg(ICON.chev).cloneNode(true));
        sh.lastChild.classList.add('chev');
        const body = h('div', { class: 'step-body' });
        if (asking) {
          const resolve = S.asking.get(c.id);
          const once = h('button', { class: 'btn btn-sol', text: 'Allow once', onclick: () => resolve('yes') });
          body.append(h('div', { class: 'ask-line', text: (S.models.find((m) => m.id === planet().model) || {}).name + ' wants to use ' + o.who + ': ' + o.what + '. It can change things, so it\'s asking you first.' }),
            h('h6', { text: 'What it would send' }), h('pre', { text: JSON.stringify(args, null, 2) }),
            h('div', { class: 'ask-btns' }, once, (S.conn && S.conn.info[c.function.name] || {}).noAlways ? null   // (an order: asked every time)
              : h('button', { class: 'btn btn-ghost', text: 'Always allow ' + o.what, onclick: () => resolve('always') }),
              h('button', { class: 'btn btn-ghost', text: 'Don\'t allow', onclick: () => resolve('no') })));
          requestAnimationFrame(() => once.focus());
        } else {
          body.append(h('h6', { text: 'Asked' }), h('pre', { text: JSON.stringify(args, null, 2) }));
          if (result !== undefined) body.append(h('h6', { text: 'Answer' }), h('pre', { text: result }));
        }
        const step = h('div', { class: 'step' + (isOpen ? ' open' : '') + (asking ? ' asking' : ''), style: { '--hue': o.hue } }, sh, h('div', { class: 'fold' }, h('div', {}, body)));
        sh.addEventListener('click', () => { const v = !step.classList.contains('open'); S.open.set(sk, v); step.classList.toggle('open', v); sh.setAttribute('aria-expanded', String(v)); });
        steps.append(step);
        if (asking) { S.open.set(key, true); }
      },
      finish(liveNow) {
        const names = owners.map((x) => x.who);
        const who = names.length <= 1 ? names[0] || 'a tool' : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
        const label = liveNow ? 'Working with ' + who : 'Used ' + who + (count > 1 ? ', ' + count + ' steps' : '') + (failed ? ' (' + failed + ' didn\'t work)' : '');
        head.replaceChildren(h('span', { class: 'hues' }, owners.map((x) => h('i', { style: { '--hue': x.hue } }))), h('span', { text: label }), svg(ICON.chev));
        head.lastChild.classList.add('chev');
        const o = S.open.has(key) ? S.open.get(key) : !!liveNow;
        el.classList.toggle('open', o);
        head.setAttribute('aria-expanded', String(o));
      },
    };
  }

  function waitRow() {
    const w = S.waiting;
    return h('div', { class: 'wait', id: 'wait', style: { '--hue': w.hue || 'var(--sol)' } }, h('span', { class: 'orbiter' }), h('span', { id: 'wait-text', text: w.text }),
      h('span', { class: 'time', id: 'wait-time', text: clock(Date.now() - w.since) }));
  }
  function drawWait() {
    const el = $('wait');
    if (!S.waiting) { if (el) el.remove(); return; }
    if (!el) { $('transcript').append(waitRow()); if (nearBottom()) toBottom(); return; }
    el.style.setProperty('--hue', S.waiting.hue || 'var(--sol)');
    $('wait-text').textContent = S.waiting.text;
  }
  const clock = (ms) => { const s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  setInterval(() => { const t = $('wait-time'); if (t && S.waiting) t.textContent = clock(Date.now() - S.waiting.since); }, 1000);

  function drawEmpty() {
    const box = $('empty');
    box.replaceChildren();
    const p = planet();
    if (!p) {
      box.append(h('div', { class: 'empty-in' }, h('h1', { class: 'empty-name', text: S.profile === 'enterprise' ? 'Enterprise' : 'Helios' }),
        h('p', { class: 'empty-about', text: setupNote() })));
      return;
    }
    const list = STARTERS.filter((s) => (s.code ? planets().some((x) => x.code) : s.focus ? planets().some((x) => x.focus === s.focus) : true)).slice(0, 4);
    const holder = h('div', { class: 'starters' });
    list.forEach((s) => {
      const target = s.code ? planets().find((x) => x.code) : s.focus ? planets().find((x) => x.focus === s.focus) : planets().find((x) => !x.focus && !x.code);
      holder.append(h('button', { class: 'starter', style: { '--hue': target.hue },
        onclick: () => { choose(target.key); $('input').value = s.text; autosize(); $('input').focus(); } },
      h('i'), h('span', { text: s.text }), h('small', { text: 'Asks ' + target.name })));
    });
    box.append(h('div', { class: 'empty-in' }, h('h1', { class: 'empty-name', text: p.name }), h('p', { class: 'empty-about', text: p.about }), holder));
  }

  function setupNote() {
    if (HOST === 'desktop' && S.profile === 'personal') return 'Give Helios a key from the website (Details, then Use a Helios key), or set up your own RunPod endpoints with: helios setup';
    if (S.profile === 'enterprise') return 'Add your enterprise key in Details to use your company\'s models.';
    if (S.me && S.me.open === false) return 'The models aren\'t switched on for this website yet. (Your website? In a PythonAnywhere Bash console: python3 site_helios.py setup, then Reload on the Web tab.)';
    return 'No models yet.';
  }

  function drawRail() {
    const nav = $('chats');
    nav.replaceChildren();
    const list = S.chats.filter((c) => c.history.length).sort((a, b) => b.at - a.at);
    if (!list.length) { nav.append(h('p', { class: 'path-none', text: 'Your chats appear here, each marked with the model it used.' })); return; }
    const day = 86400000, now = new Date(), start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const groups = [['Today', (c) => c.at >= start], ['Yesterday', (c) => c.at >= start - day], ['This week', (c) => c.at >= start - 6 * day], ['Earlier', () => true]];
    const seen = new Set();
    for (const [name, test] of groups) {
      const these = list.filter((c) => !seen.has(c.id) && test(c));
      if (!these.length) continue;
      these.forEach((c) => seen.add(c.id));
      nav.append(h('div', { class: 'path-group' }, h('div', { class: 'path-when', text: name }), these.map((c) =>
        h('div', { class: 'trip' + (c.id === S.cur ? ' on' : ''), style: { '--hue': hueOf(c.model) } },
          h('button', { class: 'trip-open', 'aria-current': c.id === S.cur ? 'page' : null, 'aria-label': c.title || 'New chat', onclick: () => openChat(c.id) }),
          h('span', { class: 'dot' }, h('i')), h('span', { class: 't', text: c.title || 'New chat' }),
          h('button', { class: 'x', title: 'Delete this chat', 'aria-label': 'Delete ' + (c.title || 'chat'), onclick: (e) => { e.stopPropagation(); deleteChat(c.id); } }, svg(ICON.x))))));
    }
  }

  function tryAgain() {
    const chat = current();
    if (!chat || S.busy) return;
    let i = chat.history.length - 1;
    while (i >= 0 && chat.history[i].role !== 'user') i--;
    if (i < 0) return;
    const text = chat.history[i].shown != null ? chat.history[i].shown : chat.history[i].content;
    chat.history.splice(i);
    turn(text);
  }

  function editLast() {
    const chat = current();
    if (!chat || S.busy) return false;
    let i = chat.history.length - 1;
    while (i >= 0 && chat.history[i].role !== 'user') i--;
    if (i < 0) return false;
    $('input').value = chat.history[i].shown != null ? chat.history[i].shown : chat.history[i].content;
    chat.history.splice(i);
    save();
    draw(true);
    autosize();
    return true;
  }

  // ── the composer ───────────────────────────────────────────────────────────────────────────────────────────
  function autosize() { const t = $('input'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, window.innerHeight * 0.4) + 'px'; syncSend(); }
  function syncSend() {
    const b = $('send');
    if (S.busy) { b.classList.add('stop'); b.replaceChildren(svg(ICON.stop)); b.title = 'Stop (Esc)'; b.setAttribute('aria-label', 'Stop'); b.disabled = false; return; }
    b.classList.remove('stop'); b.replaceChildren(svg(ICON.send)); b.title = 'Send (Enter)'; b.setAttribute('aria-label', 'Send');
    b.disabled = !$('input').value.trim();
  }
  function setBusy() { syncSend(); $('status').textContent = S.busy ? (MAC ? 'Esc stops' : 'Esc stops') : remaining(); }
  function send() {
    if (S.busy) { stop(); return; }
    const text = $('input').value.trim();
    if (!text) return;
    $('input').value = '';
    autosize();
    turn(text);
  }

  function drawChips() {
    const chat = current();
    const box = $('chips');
    box.replaceChildren();
    for (const f of chat ? attachedFor(chat).filter((x) => x.fresh) : []) {
      box.append(h('span', { class: 'chip' }, svg(ICON.file), f.name, h('small', { text: kb(f.size) }),
        h('button', { 'aria-label': 'Remove ' + f.name, onclick: () => { S.files[chat.id] = attachedFor(chat).filter((x) => x !== f); drawChips(); } }, svg(ICON.x))));
    }
  }

  async function attach(fileList) {
    const chat = current(true);
    const list = S.files[chat.id] = attachedFor(chat);
    for (const f of fileList) {
      if (!/\.csv$/i.test(f.name)) { toast(f.name + ' isn\'t a .csv file: the models read tables as .csv.'); continue; }
      if (f.size > MOST_FILE) { toast(f.name + ' is too big (at most 4 MB).'); continue; }
      const text = await f.text();
      const old = list.findIndex((x) => x.name === f.name);
      if (old >= 0) list.splice(old, 1);
      list.push({ name: f.name, text, size: f.size, fresh: true });
    }
    drawChips();
    $('input').focus();
  }

  async function attachFromFolder(name) {
    const r = await call('GET', '/helios/local/files/read?name=' + encodeURIComponent(name));
    if (r.status !== 200) { toast(r.data.error || 'Couldn\'t read ' + name); return; }
    const chat = current(true);
    const list = S.files[chat.id] = attachedFor(chat).filter((x) => x.name !== r.data.name);
    list.push({ name: r.data.name, text: r.data.text, size: r.data.text.length, fresh: true });
    drawChips();
  }

  // ── who you are, use, and the details panel ────────────────────────────────────────────────────────────────
  function remaining() {
    const me = S.me || {};
    if (me.per_day == null || me.today == null) return '';
    const unit = S.profile === 'personal' && me.unit === 'credits' ? ' credits' : '';
    return Math.max(0, me.per_day - me.today) + ' of ' + me.per_day + unit + ' left today';
  }

  /** The free credits a model uses for each request ('' when there's no such thing here). */
  function costOf(id) {
    const m = S.models.find((x) => x.id === id);
    return S.profile === 'personal' && m && m.cost != null ? m.cost : null;
  }
  function costWords(id) {
    const c = costOf(id);
    return c == null ? '' : c === 0 ? 'free' : c === 1 ? '1 credit a request' : c + ' credits a request';
  }

  async function refreshUsage() {
    if (S.profile === 'enterprise') {
      const r = await call('GET', '/helios/v1/models');
      if (r.status === 200 && r.data.you) Object.assign(S.me, { today: r.data.you.today, per_day: r.data.you.per_day, companyToday: r.data.you.enterprise_today });
    } else {
      const r = await call('GET', '/helios/v1/me');
      if (r.status === 200) Object.assign(S.me, { today: r.data.today, per_day: r.data.per_day, key: r.data.key });
    }
    drawUsage();
  }

  function drawUsage() {
    const me = S.me || {};
    const u = $('usage');
    if (me.per_day == null || me.today == null) { u.hidden = true; } else {
      u.hidden = false;
      $('usage-fill').style.width = Math.min(100, (100 * me.today) / Math.max(1, me.per_day)).toFixed(1) + '%';
      $('usage-text').textContent = remaining();
      const p = planet(), c = p ? costWords(p.model) : '', run = runFor();
      const tools = run && p && !p.code && costOf(run.id) ? ' (and ' + costOf(run.id) + ' for each step by Kepler, Hermes, Orion or its computer)' : '';
      $('usage-cost').textContent = c ? (S.models.find((m) => m.id === p.model) || p).name + ' uses ' + c + tools + '.' : '';
    }
    if (!S.busy) $('status').textContent = remaining();
    const who = $('who');
    who.replaceChildren();
    if (S.profile === 'enterprise') who.append(h('b', { text: me.enterpriseName || 'Enterprise' }));
    else if (HOST === 'web' && me.who) who.append(h('b', { text: me.who.shown || 'Signed in' }));
    else if (HOST === 'desktop') who.append(h('b', { text: me.via === 'own' ? 'Your own RunPod endpoints' : me.via === 'key' ? (me.keyFrom ? 'Helios key from ' + me.keyFrom : 'Helios key') : 'Not set up yet' }));
    for (const b of document.querySelectorAll('.profile button')) b.setAttribute('aria-checked', String(b.dataset.profile === S.profile));
  }

  async function loadProfile() {
    S.kit = {};
    S.states = {};
    let models = [];
    if (S.profile === 'enterprise') {
      if (HOST === 'web' && !entKey()) { S.models = []; S.me = Object.assign(S.me || {}, { today: null, per_day: null }); return; }
      const r = await call('GET', '/helios/v1/models');
      if (r.status !== 200) { S.models = []; toast(failure(r).message); return; }
      models = (r.data.data || []).map((m) => ({ id: m.id, name: m.name || m.id, about: m.about, kind: m.kind || (/^hyperion/.test(m.id) ? 'run' : 'chat'),
        line: m.line || String(m.id).split('-').pop() }));
      const you = r.data.you || {};
      S.me = Object.assign(S.me || {}, { today: you.today != null ? you.today : null, per_day: you.per_day != null ? you.per_day : null,
        enterpriseName: you.enterprise || you.name || '', keyName: you.name || '', company: you.enterprise || '', companyToday: you.enterprise_today,
        companyPerDay: you.enterprise_per_day, keyUntil: you.until || null });
    } else {
      const r = await call('GET', '/helios/v1/me');
      if (r.status === 401 && HOST === 'web') { S.models = []; S.noGithub = r.data && r.data.github === false; return 'signin'; }
      if (r.status !== 200) { S.models = []; toast(failure(r).message); return; }
      S.me = Object.assign(S.me || {}, r.data);
      models = r.data.models || [];
    }
    S.models = models;
    S.line = prefs['line.' + S.profile] || null;
    S.planet = prefs['planet.' + S.profile] || null;
    await loadChats();
    if (models.length) keepWarm(true);
  }

  /** Wake the model you're about to ask (and Kepler, Hermes and Orion, which it uses as tools): when Helios opens,
   *  when you pick a model, and again every minute while you type, so it's up by the time you press send. Only that
   *  one: waking all of them each time would keep big GPUs running for nothing. */
  const warmAt = {};
  function keepWarm(now) {
    const p = planet();
    if (!p) return;
    const run = runFor();
    for (const id of [p.model].concat(run && !p.code ? [run.id] : [])) {
      if (!now && Date.now() - (warmAt[id] || 0) < 60000) continue;
      warmAt[id] = Date.now();
      wakeAll(id);
    }
  }

  async function wakeAll(model = 'all') {
    const r = await call('POST', '/helios/v1/peachytime', { model, hold: 180 });
    if (r.status === 200 && r.data.models) for (const [m, v] of Object.entries(r.data.models)) S.states[m] = v.state;
    if (!$('panel').hidden) drawPanel();
  }

  async function switchProfile(p) {
    if (p === S.profile) return;
    if (S.busy) stop();
    if (p === 'enterprise' && HOST === 'web' && !entKey()) { enterpriseSheet(); return; }
    if (p === 'enterprise' && HOST === 'desktop' && S.me && S.me.profiles && !S.me.profiles.enterprise) { enterpriseSheet(); return; }
    S.profile = p;
    prefs.profile = p;
    savePrefs();
    S.conn = null;
    if (await loadProfile() === 'signin' && HOST === 'web') { showGate(); return; }
    drawAll();
  }

  function drawAll() { drawUsage(); drawOrbit(); drawMoons(); draw(true); drawRail(); if (!$('panel').hidden) drawPanel(); }

  function openPanel(v) {
    const show = v === undefined ? $('panel').hidden : v;
    if (show) openWork(false);
    $('panel').hidden = !show;
    $('app').classList.toggle('with-panel', show);
    if (show) drawPanel();
  }

  // ── the workspace: what the model did, the way its kind of work looks (workspace.js) ──────────────────────────
  function workKind(p) {
    p = p || planet();
    if (!p) return 'whiteboard';
    if (p.euclid) return 'openscad';
    if (p.code) return 'editor';
    return { Kepler: 'notebook', Hermes: 'app', Orion: 'board' }[p.focus] || 'whiteboard';
  }
  function openWork(v) {
    const show = v === undefined ? $('work').hidden : v;
    if (show && !$('panel').hidden) { $('panel').hidden = true; $('app').classList.remove('with-panel'); }
    $('work').hidden = !show;
    $('app').classList.toggle('with-work', show);
    $('toggle-work').setAttribute('aria-pressed', String(show));
    prefs.work = show;
    savePrefs();
    if (show) drawWork();
  }
  function usedComputer(chat) {
    const names = new Set(S.computerNames || window.Work.COMPUTER);
    return !!chat && chat.history.some((m) => m.role === 'assistant' && (m.tool_calls || []).some((c) => names.has(c.function.name)) && chat.computers);
  }

  function drawWork() {
    if (!window.Work || $('work').hidden) return;
    const own = workKind();
    const chat = current();
    const p = planet();
    const offer = (S.computerReady && S.useComputer) || usedComputer(chat);
    if (!offer) S.workTab = 'own';
    const kind = S.workTab === 'computer' ? 'computer' : own;
    $('work-title').textContent = window.Work.title(kind);
    $('work-who').textContent = p ? p.name : '';
    $('work').style.setProperty('--hue', p ? p.hue : 'var(--sol)');
    $('work-tabs').hidden = !offer;
    $('work-tabs').replaceChildren(...(offer ? [['own', window.Work.title(own)], ['computer', 'Computer']].map(([k, t]) => h('button', {
      role: 'tab', 'aria-selected': String(kind === (k === 'own' ? own : 'computer')), text: t,
      onclick: () => { S.workTab = k; drawWork(); } })) : []));
    const key = (chat ? chat.id : '-') + '|' + kind;
    if (S.wsKey !== key) { S.wsKey = key; S.ws = {}; }
    const id = chat && p && chat.computers ? chat.computers[p.model] : null;
    $('work-body').replaceChildren(window.Work.view(kind, { chat, state: S.ws, redraw: drawWork, attached: chat ? attachedFor(chat) : [],
      screen: id && chat.screens ? chat.screens[id] : null, names: S.computerNames }));
  }

  function sec(title, ...kids) { return h('section', { class: 'sec' }, h('h3', { text: title }), ...kids); }

  async function drawPanel() {
    const body = $('panel-body');
    body.replaceChildren();
    const me = S.me || {};
    const rows = S.models.filter((m) => !m.line || !curLine() || m.line === curLine()).map((m) => {
      const st = S.states[m.id];
      return h('div', { class: 'row', style: { '--hue': hueOf(m.id) } }, h('i'), h('span', { class: 'grow', text: m.name }, costOf(m.id) != null ? h('small', { class: 'cost', text: costWords(m.id) }) : null),
        h('small', { class: st === 'awake' ? 'state-awake' : st === 'waking' || st === 'woken' ? 'state-waking' : '', text: st === 'awake' ? 'awake' : st === 'waking' || st === 'woken' ? 'waking up' : st ? st : '' }),
        h('button', { class: 'mini', text: 'Wake', title: 'Start it now, so it\'s ready when you ask', onclick: () => wakeAll(m.id) }));
    });
    const ls = linesHere();
    if (ls.length > 1) {
      body.append(sec('Line', h('div', { class: 'profile lines', role: 'radiogroup', 'aria-label': 'Line' }, ls.map((l) => h('button', {
        role: 'radio', 'aria-checked': String(l === curLine()), text: lineName(l), onclick: () => chooseLine(l) }))),
      h('p', { text: 'You talk to one line\'s models at a time. ' + lineName(ls[0]) + ' is the newest.' })));
    }
    body.append(sec('Models', rows.length ? rows : h('p', { text: setupNote() }),
      rows.length ? h('p', { text: 'They only run while they\'re answering. After a quiet spell the first answer takes a minute or two; Helios wakes the one you pick as you open it and while you type.' }) : null,
      rows.length && S.profile === 'personal' && me.unit === 'credits' ? h('p', { text: 'Free use is ' + me.per_day + ' credits a day. A bigger model uses more of them for each request. They come back at midnight UTC.' }) : null));
    if (S.profile === 'enterprise' && me.keyName) {
      const lines = [(me.company ? 'This key is ' + me.keyName + '\'s, at ' + me.company + '.' : 'This key is ' + me.keyName + '\'s.') +
                     ' It opens ' + (S.models.length ? S.models.map((m) => m.name).join(', ') : 'no models right now') + '.',
                     'Today: ' + me.today + ' of ' + me.per_day + ' requests' + (me.company && me.companyPerDay ? ', and ' + me.company + ' together ' + me.companyToday + ' of ' + me.companyPerDay : '') + '.'];
      if (me.keyUntil) lines.push('It works until ' + new Date(me.keyUntil * 1000).toLocaleDateString() + '.');
      body.append(sec('Your company', lines.map((t) => h('p', { text: t }))));
    }
    if (HOST === 'web' && S.profile === 'personal' && me.manage) {
      body.append(sec('Enterprises', h('p', { text: 'You run this website: make enterprise keys, and choose which models each company\'s keys open.' }),
        h('a', { class: 'btn btn-ghost', href: me.manage, target: '_blank', rel: 'noopener noreferrer', text: 'Manage enterprises' })));
    }

    if (HOST === 'web' && S.profile === 'personal' && me.who) {
      body.append(sec('Your key', h('p', { text: me.key ? 'Your key starts ' + me.key.start + '. Making a new one stops the old one.' : 'A key lets the Helios app on your computer use your account: ' + (me.login || 'helios login') + ', then paste it.' + (me.copy === 'backup' ? ' A key made here works with this backup website only.' : '') }),
        h('button', { class: 'btn btn-ghost', text: me.key ? 'Make a new key' : 'Make a key', onclick: makeKey })));
    }
    if (HOST === 'desktop' && S.profile === 'personal') {
      body.append(sec('Your models', h('p', { text: me.via === 'own' ? 'Helios uses your own RunPod endpoints (helios setup).' : me.via === 'key' ? 'Helios uses your Helios key from ' + (me.keyFrom || 'the website') + '.' : 'Not set up yet.' }),
        h('button', { class: 'btn btn-ghost', text: me.via === 'key' ? 'Use another Helios key' : 'Use a Helios key', onclick: heliosKeySheet })));
    }
    const ent = HOST === 'web' ? entKey() : me.profiles && me.profiles.enterprise;
    body.append(sec('Enterprise', h('p', { text: ent ? 'An enterprise key is set' + (HOST === 'web' ? ' on this browser.' : ' on this computer.') : 'If your company gave you an enterprise key, add it here to use its models.' }),
      h('div', { class: 'ask-btns' }, h('button', { class: 'btn btn-ghost', text: ent ? 'Change it' : 'Add an enterprise key', onclick: enterpriseSheet }),
        ent ? h('button', { class: 'btn btn-ghost', text: 'Remove it', onclick: removeEnterprise }) : null)));

    if (HOST === 'desktop') {
      const c = await connectors();
      const servers = (c && c.servers) || [];
      body.append(sec('Connectors', servers.length ? servers.map((s) => h('div', { class: 'row', style: { '--hue': 'var(--m-tool)' } }, h('i'), h('span', { class: 'grow', text: s.name }), h('small', { text: s.tools + ' tools' })))
        : h('p', { text: 'Connectors give the models more tools (your files, GitHub, and so on). Add one in Terminal: helios mcp add NAME -- COMMAND' }),
      c && c.problems && c.problems.length ? h('p', { class: 'oops', text: c.problems.join('; ') }) : null,
      h('p', { text: 'Tools that only read run straight away. Anything that could change something asks you first.' })));
      const r = await call('GET', '/helios/local/files');
      if (r.status === 200) {
        body.append(sec('This folder', h('p', { text: r.data.folder }), (r.data.files || []).slice(0, 40).map((f) => h('div', { class: 'row', style: { '--hue': 'var(--m-orion)' } }, h('i'),
          h('span', { class: 'grow', text: f.name }), h('button', { class: 'mini', text: 'Attach', onclick: () => attachFromFolder(f.name) }))),
        !(r.data.files || []).length ? h('p', { text: 'No .csv files here. The models can read any .csv in this folder when you name it.' }) : null));
      }
    }
    const acct = [h('button', { class: 'btn btn-ghost', text: 'Keyboard shortcuts', onclick: shortcutsSheet })];
    if (HOST === 'web' && me.who) acct.push(h('button', { class: 'btn btn-ghost', text: 'Sign out', onclick: signOut }), h('button', { class: 'btn btn-ghost', text: 'Delete my account', onclick: forgetSheet }));
    body.append(sec('You', h('div', { class: 'ask-btns' }, acct)));
  }

  // ── sheets ─────────────────────────────────────────────────────────────────────────────────────────────────
  function sheet(...kids) {
    const s = $('sheet');
    s.replaceChildren(...kids.filter((k) => k != null && k !== false));
    $('sheet-veil').hidden = false;
    const f = s.querySelector('input, button.btn-sol, button');
    if (f) setTimeout(() => f.focus(), 30);
  }
  function closeSheet() {
    $('sheet-veil').hidden = true;
    const then = S.afterSheet;
    S.afterSheet = null;
    if (then) then(); else $('input').focus();
  }

  function enterpriseSheet(fromGate) {
    const input = h('input', { type: 'password', placeholder: 'aeg_…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Enterprise key' });
    const remember = h('input', { type: 'checkbox' });
    const err = h('p', { class: 'err' });
    const go = async () => {
      const k = input.value.trim();
      if (!/^aeg_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/.test(k)) { err.textContent = 'An enterprise key looks like aeg_ then 8 letters, then 43 more.'; return; }
      if (HOST === 'web') {
        try { sessionStorage.setItem('helios.enterprise', k); if (remember.checked) localStorage.setItem('helios.enterprise', k); else localStorage.removeItem('helios.enterprise'); } catch { /* private mode */ }
      } else {
        const r = await call('POST', '/helios/local/settings', { enterprise: k });
        if (r.status !== 200) { err.textContent = r.data.error || 'Couldn\'t save it.'; return; }
        S.me.profiles = Object.assign(S.me.profiles || {}, { enterprise: true });
      }
      S.afterSheet = null;                                                    // (a key: into the app, not back to the sign-in)
      closeSheet();
      S.profile = 'personal';
      await switchProfile('enterprise');
      if (!S.models.length) toast('That key didn\'t open any models. Check it and try again.');
    };
    sheet(h('h2', { text: 'Use an enterprise key' }), h('p', { text: 'Your company gives you this key. It opens your company\'s models here, with its own limits.' }),
      input, HOST === 'web' ? h('label', { class: 'check' }, remember, 'Keep it on this browser (otherwise it\'s forgotten when you close the tab)') : null, err,
      h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-ghost', text: 'Cancel', onclick: closeSheet }), h('button', { class: 'btn btn-sol', text: 'Use this key', onclick: go })));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    S.afterSheet = fromGate === true ? showGate : null;                       // no key after all: back to signing in
  }

  async function removeEnterprise() {
    if (HOST === 'web') { try { sessionStorage.removeItem('helios.enterprise'); localStorage.removeItem('helios.enterprise'); } catch { /* fine */ } }
    else { await call('POST', '/helios/local/settings', { enterprise: '' }); if (S.me.profiles) S.me.profiles.enterprise = false; }
    if (S.profile === 'enterprise') { S.profile = 'enterprise-'; await switchProfile('personal'); } else drawPanel();
  }

  function heliosKeySheet() {
    const input = h('input', { type: 'password', placeholder: 'hel_…', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Helios key' });
    // A key made on the backup website works there only: its address comes with it.
    const where = h('input', { type: 'text', placeholder: 'https://NAME.pythonanywhere.com', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'The backup website\'s address' });
    const whereBox = h('div', { class: 'where', hidden: true }, h('p', { text: 'The address of the website the key is from:' }), where);
    const more = h('button', { class: 'linkish', type: 'button', text: 'Made on the backup website?', onclick: () => { whereBox.hidden = false; more.hidden = true; where.focus(); } });
    const err = h('p', { class: 'err' });
    const go = async () => {
      const ask = { helios: input.value.trim() };
      if (!whereBox.hidden && where.value.trim()) ask.site = where.value.trim();
      const r = await call('POST', '/helios/local/settings', ask);
      if (r.status !== 200) { err.textContent = r.data.error || 'Couldn\'t save it.'; if (/backup/.test(err.textContent)) more.click(); return; }
      closeSheet();
      await loadProfile();
      drawAll();
    };
    sheet(h('h2', { text: 'Use a Helios key' }), h('p', {}, 'Get one free at ', h('a', { href: ((S.me && S.me.site) || 'https://djp7.pythonanywhere.com') + '/helios/key', target: '_blank', rel: 'noopener', text: 'the Helios key page' }),
      ': sign in with GitHub, press Make a key, and paste it here. (Easier: in Terminal, type helios login and press Connect in your browser.)'), input, more, whereBox, err,
    h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-ghost', text: 'Cancel', onclick: closeSheet }), h('button', { class: 'btn btn-sol', text: 'Save', onclick: go })));
    for (const el of [input, where]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }

  async function makeKey() {
    const r = await call('POST', '/helios/api/key', {});
    if (r.status !== 200) { toast(failure(r).message); return; }
    const box = h('div', { class: 'keybox', text: r.data.key });
    const copy = h('button', { class: 'btn btn-sol', text: 'Copy the key', onclick: () => navigator.clipboard.writeText(r.data.key).then(() => { copy.textContent = 'Copied'; }) });
    const line = r.data.login || 'helios login';
    const lineCopy = h('button', { class: 'mini', type: 'button', text: 'Copy', onclick: () => navigator.clipboard.writeText(line).then(() => { lineCopy.textContent = 'Copied'; }) });
    const cmd = h('div', { class: 'cmdline' }, h('code', { text: line }), lineCopy);
    const backup = r.data.copy === 'backup';
    sheet(h('h2', { text: backup ? 'Your Helios key, from the backup website' : 'Your Helios key' }),
      h('p', { text: 'Copy it now: it\'s only shown this once. On your computer, open Terminal and type this, then paste the key:' }),
      cmd,
      backup ? h('p', { text: 'It works with this backup website only (the main website has its own keys), so the line above tells Helios where it\'s from. In the Helios app, Use a Helios key, then Made on the backup website.' }) : null,
      h('p', { text: 'Anyone with this key can use your account, so keep it to yourself.' }),
      box, h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-ghost', text: 'Done', onclick: () => { closeSheet(); refreshUsage().then(() => { if (!$('panel').hidden) drawPanel(); }); } }), copy));
  }

  function shortcutsSheet() {
    const k = (...keys) => h('span', {}, keys.map((x) => h('kbd', { text: x })));
    sheet(h('h2', { text: 'Keyboard shortcuts' }), h('div', { class: 'keys' },
      k(MOD, 'K'), 'Commands, models and chats',
      k(ALT, '1–9'), 'Pick a model in the orbit',
      k(MOD, '.'), 'Next model',
      k(MOD, 'Shift', 'O'), 'New chat',
      k(MOD, 'B'), 'Show or hide your chats',
      k(MOD, 'I'), 'Show or hide details',
      k(MOD, 'J'), 'Show or hide the workspace',
      k('Enter'), 'Send (Shift Enter for a new line)',
      k('↑'), 'Edit your last message (in an empty box)',
      k('Esc'), 'Stop, or close what\'s open',
      k('/'), 'Jump to the message box'),
    h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-sol', text: 'Done', onclick: closeSheet })));
  }

  function forgetSheet() {
    sheet(h('h2', { text: 'Delete your Helios account?' }), h('p', { text: 'Your key stops working and the website forgets your account. Chats saved in this browser stay until you delete them.' }),
      h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-ghost', text: 'Keep it', onclick: closeSheet }),
        h('button', { class: 'btn btn-sol', text: 'Delete my account', onclick: async () => { await call('POST', '/helios/api/forget', {}); closeSheet(); showGate(); } })));
  }

  async function signOut() { await call('POST', '/helios/api/signout', {}); showGate(); }

  let toastT = null;
  function toast(text) {
    const s = $('status');
    s.textContent = text;
    clearTimeout(toastT);
    toastT = setTimeout(() => { s.textContent = S.busy ? 'Esc stops' : remaining(); }, 6000);
  }

  // ── the palette ────────────────────────────────────────────────────────────────────────────────────────────
  function paletteItems(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const fits = (s) => words.every((w) => s.toLowerCase().includes(w));
    const out = [];
    planets().forEach((p, i) => { const label = p.name; if (fits(label + ' model ' + (p.focus || ''))) out.push({ sec: 'Models', label, hue: p.hue, keys: i < 9 ? [ALT, String(i + 1)] : null, note: p.key === S.planet ? 'now' : '', run: () => choose(p.key) }); });
    if (words.length) S.chats.filter((c) => c.history.length && fits(c.title || '')).slice(0, 8).forEach((c) => out.push({ sec: 'Chats', label: c.title, hue: hueOf(c.model), run: () => openChat(c.id) }));
    const acts = [
      ['New chat', [MOD, 'Shift', 'O'], newChat],
      [(S.think ? 'Stop thinking first' : 'Think first'), null, () => setThink(!S.think)],
      ...(S.computerReady ? [[(S.useComputer ? 'Stop using its computer' : 'Let it use its own computer'), null, () => setComputer(!S.useComputer)]] : []),
      [S.profile === 'personal' ? 'Switch to Enterprise' : 'Switch to Personal', null, () => switchProfile(S.profile === 'personal' ? 'enterprise' : 'personal')],
      ['Show or hide chats', [MOD, 'B'], toggleRail],
      ['Show or hide details', [MOD, 'I'], () => openPanel()],
      ['Show or hide the workspace', [MOD, 'J'], () => openWork()],
      ['Attach a .csv file', null, () => $('file').click()],
      ['Wake the models', null, () => wakeAll()],
      ['Use an enterprise key', null, enterpriseSheet],
      ['Keyboard shortcuts', [MOD, '/'], shortcutsSheet],
    ];
    if (HOST === 'web' && S.me && S.me.who && S.profile === 'personal') acts.push(['Make a key for the Helios app', null, makeKey], ['Sign out', null, signOut]);
    if (HOST === 'desktop') acts.push(['Use a Helios key', null, heliosKeySheet]);
    if (current() && current().history.length) acts.push(['Delete this chat', null, () => deleteChat(S.cur)]);
    for (const [label, keys, run] of acts) if (fits(label)) out.push({ sec: 'Actions', label, keys, run });
    return out;
  }

  function openPalette() {
    $('veil').hidden = false;
    const inp = $('palette-input');
    inp.value = '';
    drawPalette();
    inp.focus();
  }
  function closePalette() { $('veil').hidden = true; $('input').focus(); }
  function drawPalette() {
    const items = S.pal.items = paletteItems($('palette-input').value);
    S.pal.sel = Math.min(S.pal.sel, Math.max(0, items.length - 1));
    const list = $('palette-list');
    list.replaceChildren();
    if (!items.length) { list.append(h('div', { class: 'pal-empty', text: 'Nothing like that. Try a model\'s name, a word from a chat, or "new".' })); return; }
    let sec_ = '';
    items.forEach((it, i) => {
      if (it.sec !== sec_) { sec_ = it.sec; list.append(h('div', { class: 'pal-sec', text: sec_ })); }
      list.append(h('button', { class: 'pal-item' + (i === S.pal.sel ? ' sel' : ''), role: 'option', 'aria-selected': String(i === S.pal.sel), style: it.hue ? { '--hue': it.hue } : null,
        onmousemove: () => { if (S.pal.sel !== i) { S.pal.sel = i; drawPalette(); } }, onclick: () => { closePalette(); it.run(); } },
      h('i'), h('span', { class: 'lbl', text: it.label }),
      it.note ? h('small', { text: it.note }) : null, it.keys ? h('span', {}, it.keys.map((x) => h('kbd', { text: x }))) : null));
    });
    const sel = list.querySelector('.sel');
    if (sel) sel.scrollIntoView({ block: 'nearest' });
  }

  // ── layout bits ────────────────────────────────────────────────────────────────────────────────────────────
  const overlay = () => window.matchMedia('(max-width: 900px)').matches;
  function toggleRail() {
    if (overlay()) { $('app').classList.toggle('rail-open'); return; }
    const off = !$('app').classList.contains('no-rail');
    $('app').classList.toggle('no-rail', off);
    prefs.rail = !off;
    savePrefs();
  }
  function closeRailIfOverlay() { if (overlay()) $('app').classList.remove('rail-open'); }
  function setThink(v) { S.think = v; prefs.think = v; savePrefs(); $('think').setAttribute('aria-checked', String(v)); }

  // ── signing in (website): GitHub, there and back ───────────────────────────────────────────────────────────
  const SIGNIN_WHY = {
    cancelled: 'You pressed Cancel on GitHub, so you\'re not signed in. Press the button to try again.',
    expired: 'That sign-in took too long, or came back to another browser. Try again.',
    failed: 'GitHub didn\'t answer as it should. Try again in a minute.',
    unset: 'Sign in with GitHub isn\'t set up on this website yet.',
    busy: 'Lots of sign-ins just now. Try again in a few minutes.',
    off: 'This Helios account has been turned off.',
  };
  function showGate() {
    $('app').hidden = true;
    $('gate').hidden = false;
    const why = new URLSearchParams(location.search).get('signin');
    $('gate-error').textContent = why ? SIGNIN_WHY[why] || 'That sign-in didn\'t work. Try again.' : S.noGithub ? SIGNIN_WHY.unset : '';
    $('gate-github').href = '/helios/github' + (location.hash === '#key' ? '?next=key' : '');      // (back to the key, after)
    setTimeout(() => $('gate-github').focus(), 30);
  }

  /** helios login on a computer sends you here with its code (/helios/key?link=CODE): check it matches, and connect.
   *  The code waits in this tab while you sign in with GitHub, and is asked about once you're in. */
  const LINK = /^#link=([A-Z2-9]{8})$/;
  function pendingLink() {
    const m = LINK.exec(location.hash);
    if (m && HOST === 'web') {
      try { sessionStorage.setItem('helios.link', m[1]); } catch { /* private mode: asked about straight away below */ }
      history.replaceState(null, '', location.pathname);
      S.link = m[1];
    }
    if (!S.link) { try { S.link = sessionStorage.getItem('helios.link') || null; } catch { S.link = null; } }
  }
  function linkLanding() {
    if (!S.link || HOST !== 'web' || !S.me || !S.me.who) return;
    const code = S.link;
    S.link = null;
    try { sessionStorage.removeItem('helios.link'); } catch { /* fine */ }
    const shown = code.slice(0, 4) + '-' + code.slice(4);
    const err = h('p', { class: 'err' });
    const answer = async (ok) => {
      const r = await call('POST', '/helios/api/link', { code, ok });
      if (r.status !== 200) { err.textContent = (r.data && r.data.error) || 'That didn\'t work. Run helios login again.'; return; }
      S.afterSheet = null;
      if (!ok) { closeSheet(); toast('Not connected.'); return; }
      sheet(h('h2', { text: 'Connected' }), h('p', { text: 'Go back to Terminal: Helios on your computer has its key now. Your old key, if you had one, has stopped working.' }),
        h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-sol', text: 'Done', onclick: () => { closeSheet(); refreshUsage().then(() => { if (!$('panel').hidden) drawPanel(); }); } })));
    };
    sheet(h('h2', { text: 'Connect Helios on your computer?' }),
      h('p', { text: 'Your computer is showing a code. Only connect if it\'s this one:' }),
      h('div', { class: 'linkcode', text: shown }),
      h('p', { text: 'Connecting makes you a new key and sends it straight to Helios on that computer, signed in as ' + (S.me.who.shown || 'you') + '. A key you had before stops working.' }),
      err,
      h('div', { class: 'sheet-btns' }, h('button', { class: 'btn btn-ghost', text: 'It doesn\'t match', onclick: () => answer(false) }),
        h('button', { class: 'btn btn-sol', text: 'Connect', onclick: () => answer(true) })));
  }

  /** /helios/key brings you here: the key part of Details (and a key straight away, if you don't have one yet). */
  function keyLanding() {
    if (location.hash !== '#key' || HOST !== 'web') return;
    history.replaceState(null, '', location.pathname);
    if (S.profile !== 'personal' || !S.me || !S.me.who) return;
    openPanel(true);
    if (!S.me.key) makeKey();
  }

  // ── keys ───────────────────────────────────────────────────────────────────────────────────────────────────
  function keys(e) {
    const mod = MAC ? e.metaKey : e.ctrlKey;
    const typing = /INPUT|TEXTAREA/.test(document.activeElement && document.activeElement.tagName);
    if (!$('veil').hidden) {
      if (e.key === 'Escape') { e.preventDefault(); closePalette(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); S.pal.sel = Math.min(S.pal.items.length - 1, S.pal.sel + 1); drawPalette(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); S.pal.sel = Math.max(0, S.pal.sel - 1); drawPalette(); }
      else if (e.key === 'Enter') { e.preventDefault(); const it = S.pal.items[S.pal.sel]; closePalette(); if (it) it.run(); }
      else if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); closePalette(); }
      return;
    }
    if (!$('sheet-veil').hidden) { if (e.key === 'Escape') { e.preventDefault(); closeSheet(); } return; }
    if ($('app').hidden) return;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); newChat(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') { e.preventDefault(); toggleRail(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'i') { e.preventDefault(); openPanel(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'j') { e.preventDefault(); openWork(); return; }
    if (mod && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); shortcutsSheet(); return; }
    if (mod && e.key === '.') {
      e.preventDefault();
      const ps = planets(), i = ps.findIndex((p) => p.key === S.planet);
      if (ps.length) choose(ps[(i + (e.shiftKey ? ps.length - 1 : 1)) % ps.length].key);
      return;
    }
    if (e.altKey && !mod && /^Digit[1-9]$/.test(e.code)) {
      const p = planets()[Number(e.code.slice(5)) - 1];
      if (p) { e.preventDefault(); choose(p.key); }
      return;
    }
    if (e.key === 'Escape') {
      if (S.asking.size) { e.preventDefault(); for (const r of S.asking.values()) r('no'); return; }
      if (S.busy) { e.preventDefault(); stop(); return; }
      if ($('app').classList.contains('rail-open')) { $('app').classList.remove('rail-open'); return; }
      if (!$('panel').hidden && overlay()) { openPanel(false); return; }
      if (!$('work').hidden && overlay()) { openWork(false); return; }
    }
    if (e.key === '/' && !typing) { e.preventDefault(); $('input').focus(); }
  }

  // ── starting ───────────────────────────────────────────────────────────────────────────────────────────────
  async function start() {
    $('kbd-k').textContent = MOD + ' K';
    S.think = !!prefs.think;
    $('think').setAttribute('aria-checked', String(S.think));
    S.useComputer = prefs.computer !== false;
    $('computer').setAttribute('aria-checked', String(S.useComputer));
    S.useWeb = !!prefs.web;
    $('web').setAttribute('aria-checked', String(S.useWeb));
    if (prefs.rail === false && !overlay()) $('app').classList.add('no-rail');
    S.profile = prefs.profile === 'enterprise' && (HOST !== 'web' || entKey()) ? 'enterprise' : 'personal';   // (no key here any more: Personal)
    let got = await loadProfile();
    if (got === 'signin') {
      if (entKey()) { S.profile = 'enterprise'; got = await loadProfile(); } else { showGate(); return; }
    }
    $('gate').hidden = true;
    $('app').hidden = false;
    if (location.search) history.replaceState(null, '', location.pathname + location.hash);    // (?signin=... from before)
    if (window.Work) window.Work.setup({ h, owner, hueOf });
    if (prefs.work && !overlay()) openWork(true);
    drawAll();
    loadSubs();
    $('input').focus();
    keyLanding();
    linkLanding();
  }

  function wire() {
    $('gate-enterprise').addEventListener('click', () => {
      // An enterprise key is the only way past the sign-in here: without one, it comes back (and the website itself
      // answers nothing to someone signed out anyway)
      $('gate').hidden = true; $('app').hidden = false; S.profile = 'personal'; S.me = S.me || {};
      if (entKey()) { switchProfile('enterprise'); return; }
      S.models = [];
      drawAll();
      enterpriseSheet(true);
    });
    $('new-chat').addEventListener('click', newChat);
    $('toggle-rail').addEventListener('click', toggleRail);
    $('toggle-panel').addEventListener('click', () => openPanel());
    $('toggle-work').addEventListener('click', () => openWork());
    $('close-work').addEventListener('click', () => openWork(false));
    $('close-panel').addEventListener('click', () => openPanel(false));
    $('open-palette').addEventListener('click', openPalette);
    $('send').addEventListener('click', send);
    $('think').addEventListener('click', () => setThink(!S.think));
    $('computer').addEventListener('click', () => setComputer(!S.useComputer));
    $('web').addEventListener('click', () => setWeb(!S.useWeb));
    $('attach').addEventListener('click', () => $('file').click());
    $('file').addEventListener('change', (e) => { attach([...e.target.files]); e.target.value = ''; });
    for (const b of document.querySelectorAll('.profile button')) b.addEventListener('click', () => switchProfile(b.dataset.profile));
    const input = $('input');
    input.addEventListener('input', () => { autosize(); if (input.value.trim()) keepWarm(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
      else if (e.key === 'ArrowUp' && !input.value && editLast()) e.preventDefault();
    });
    $('palette-input').addEventListener('input', () => { S.pal.sel = 0; drawPalette(); });
    $('veil').addEventListener('mousedown', (e) => { if (e.target === $('veil')) closePalette(); });
    $('sheet-veil').addEventListener('mousedown', (e) => { if (e.target === $('sheet-veil')) closeSheet(); });
    document.addEventListener('keydown', keys);
    const comp = $('composer');
    let depth = 0;
    window.addEventListener('dragenter', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { depth++; comp.classList.add('drop'); } });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) comp.classList.remove('drop'); });
    window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    window.addEventListener('drop', (e) => {
      depth = 0; comp.classList.remove('drop');
      if (e.dataTransfer && e.dataTransfer.files.length && !$('app').hidden) { e.preventDefault(); attach([...e.dataTransfer.files]); }
    });
  }

  wire();
  pendingLink();
  start();
})();
