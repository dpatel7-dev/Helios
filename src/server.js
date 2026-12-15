'use strict';
// `helios app`: the Helios app in your browser, run by this computer. It's the same page as the website's
// (/helios/app), and it answers the same addresses (/helios/v1/...) so the page can't tell the difference, plus a
// few of its own (/helios/local/...) for what only a computer can do: read .csv files from the folder you started
// it in, and use your connectors (MCP servers), asking you before anything that changes something.
//
// Who it talks to, for your own ("personal") use: your own RunPod endpoints if you set them up (helios setup), or
// else the website with your Helios key (helios login). For enterprise use: the website's gateway, with your
// enterprise key. Keys never reach the page: they stay in ~/.helios/config.json and this program.
//
// Only this computer can reach it (127.0.0.1), only by its own address (so another website can't, even by tricks
// with names), and only with the cookie it gives the browser it opened (a one-time link) and the app's own header.

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const api = require('./api');
const mcp = require('./mcp');
const ownLinks = require('./links');            // (what you link yourself: Alpaca, Home Assistant)
const { readCsv, FILE_ARGS } = require('./files');

const APP = path.join(__dirname, '..', 'app');
const HELIOS_KEY = /^hel_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', woff: 'font/woff' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; "
  + "base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const MOST_BODY = 16 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lineName = (l) => String(l).replace(/(^|-)(\w)/g, (_, a, b) => a + b.toUpperCase()).replace('-Lts', '-LTS');

function send(res, code, obj, headers = {}) {
  const data = Buffer.from(JSON.stringify(obj));
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(data);
}

function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (c) => { size += c.length; if (size > MOST_BODY) { reject(new Error('too big')); req.destroy(); } else parts.push(c); });
    req.on('end', () => {
      if (!size) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8')) || {}); } catch { reject(new Error('not JSON')); }
    });
    req.on('error', reject);
  });
}

function cookieOf(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
}

/** Which way a profile's requests go: your own endpoints, or the website's gateway with a key (or nowhere yet). */
function route(cfg, profile) {
  if (profile === 'enterprise') return cfg.aegis ? { kind: 'gateway', base: cfg.site + '/aegis/v1/', key: cfg.aegis } : null;
  if (cfg.key && (cfg.endpoints.phaethon || cfg.endpoints.hyperion)) return { kind: 'own' };
  if (cfg.helios) return { kind: 'gateway', base: (cfg.heliosSite || cfg.site) + '/helios/v1/', key: cfg.helios };   // (the backup's key: the backup)
  return null;
}

/** One request to the website's gateway: {status, data, retry}. */
async function gateway(way, method, rest, data, timeout = 120000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(way.base + rest, { method, signal: ac.signal, headers: { Authorization: 'Bearer ' + way.key, Accept: 'application/json',
      ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}), 'User-Agent': 'helios-app' }, body: data === undefined ? undefined : JSON.stringify(data) });
    let d = {};
    try { d = JSON.parse((await res.text()) || '{}'); } catch { d = { error: 'The website answered oddly (' + res.status + ').' }; }
    return { status: res.status, data: d, retry: res.headers.get('retry-after') };
  } catch (e) {
    return { status: 502, data: { error: e.name === 'AbortError' ? 'The website took too long to answer.' : 'Couldn\'t reach ' + new URL(way.base).host + '.' } };
  } finally { clearTimeout(t); }
}

function ownModels(cfg) {
  const line = cfg.line === 'aegis' ? 'nyx' : cfg.line;
  const L = lineName(line);
  const out = [];
  if (cfg.endpoints.phaethon) out.push({ id: 'phaethon-' + line, name: 'Phaethon-' + L, kind: 'chat', line, about: 'Talks, and uses Kepler, Hermes and Orion as tools.' });
  if (cfg.endpoints.code) out.push({ id: 'phaethon-code-' + line, name: 'Phaethon-Code-' + L, kind: 'chat', line, about: 'The coder.' });
  if (cfg.endpoints.hyperion) out.push({ id: 'hyperion-' + line, name: 'Kepler, Hermes and Orion', kind: 'run', line, about: 'The exact calculator and trader, the pilots, the planner.' });
  return out;
}

/** A job on Kepler, Hermes and Orion, whichever way: its output (waiting here while it works). */
async function runJob(cfg, way, input) {
  if (way.kind === 'own') return api.run(cfg.endpoints.hyperion, cfg.key, { ...input, line: input.line || cfg.line });
  const start = Date.now();
  let r = await gateway(way, 'POST', 'run', { input });
  for (;;) {
    if (r.status === 503 && r.data.warming && Date.now() - start < 1200000) { await sleep(1000 * Math.min(60, Number(r.retry) || 30)); r = await gateway(way, 'POST', 'run', { input }); continue; }
    if ((r.status === 200 || r.status === 202) && ['IN_QUEUE', 'IN_PROGRESS'].includes(r.data.status) && r.data.id && Date.now() - start < 1200000) {
      await sleep(Math.min(5000, 800 + (Date.now() - start) / 10));
      r = await gateway(way, 'GET', 'status/' + encodeURIComponent(r.data.id));
      continue;
    }
    break;
  }
  if (r.status !== 200) throw new api.HeliosError(r.data.error || 'it didn\'t run (' + r.status + ')');
  const out = r.data.output !== undefined ? r.data.output : r.data;
  if (out && out.error) throw new api.HeliosError(out.error);
  return out;
}

/** The files a tool names: the ones attached in the app first, then .csv files in the folder. */
function toolFiles(name, args, root, attached) {
  const files = {};
  const out = { ...args };
  const byName = {};
  for (const [n, text] of Object.entries(attached || {})) if (typeof text === 'string') byName[n.toLowerCase()] = [n, text];
  for (const k of FILE_ARGS[name] || []) {
    if (out[k] === undefined || out[k] === null || out[k] === '') continue;
    const many = Array.isArray(out[k]);
    const got = (many ? out[k] : [out[k]]).map((rel) => {
      const want = String(rel).trim().toLowerCase();
      const hit = byName[want] || byName[want.split('/').pop()];
      return hit ? { name: hit[0], text: hit[1] } : readCsv(rel, root);
    });
    got.forEach((f) => { files[f.name] = f.text; });
    out[k] = many ? got.map((f) => f.name) : got[0].name;
  }
  return { files, args: out };
}

function listCsv(root, most = 300) {
  const out = [];
  const walk = (dir, depth) => {
    if (out.length >= most || depth > 3) return;
    let names = [];
    try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      if (out.length >= most) return;
      if (d.name.startsWith('.') || d.name === 'node_modules') continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) walk(p, depth + 1);
      else if (d.isFile() && /\.csv$/i.test(d.name)) {
        try { out.push({ name: path.relative(root, p).split(path.sep).join('/'), size: fs.statSync(p).size }); } catch { /* gone */ }
      }
    }
  };
  walk(root, 0);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function chatsFile(profile) { return path.join(config.home(), 'chats-' + (profile === 'enterprise' ? 'enterprise' : 'personal') + '.json'); }

function writePrivate(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch { /* Windows */ }
  fs.renameSync(tmp, file);
}

/**
 * The server. Returns {server, listen(port) -> Promise<port>, link(): the one-time address to open}.
 * root: the folder whose .csv files the models may read.
 */
function create({ root = process.cwd() } = {}) {
  root = fs.realpathSync(root);
  const sessions = new Set();
  const links = new Map();                  // one-time links -> when they run out
  let port = 0;
  let conn = null;

  const hostOk = (req) => [`127.0.0.1:${port}`, `localhost:${port}`].includes(String(req.headers.host || '').toLowerCase());
  const signedIn = (req) => sessions.has(cookieOf(req, 'helios_local')) && req.headers['x-helios'] === 'app';

  async function connectors() {
    if (!conn) conn = await new mcp.Connectors().start();
    return conn;
  }
  function connView(c) {
    const allow = new Set(mcp.read().allow || []);
    const info = {};
    for (const [name, t] of Object.entries(c.byName)) info[name] = { readOnly: t.readOnly, allowed: allow.has(name) };
    const servers = Object.keys(c.servers).map((name) => ({ name, tools: Object.values(c.byName).filter((t) => t.server === name).length }));
    const linked = ownLinks.tools();                       // (what you linked yourself: Alpaca, Home Assistant)
    Object.assign(info, ownLinks.info());
    for (const n of Object.keys(ownLinks.view())) servers.push({ name: n, tools: linked.filter((t) => t.function.name.startsWith(n + '__')).length, linked: true });
    return { tools: c.tools.concat(linked), info, servers, problems: c.problems };
  }

  async function v1(req, res, rest, profile) {
    const cfg = config.load();
    const way = route(cfg, profile);
    if (rest === 'me' && req.method === 'GET') {
      const mine = route(cfg, 'personal');
      const out = { host: 'desktop', via: mine ? (mine.kind === 'own' ? 'own' : 'key') : null, profiles: { personal: !!mine, enterprise: !!cfg.aegis },
        who: { shown: 'this computer' }, folder: root, site: cfg.site, keyFrom: cfg.heliosSite !== cfg.site ? new URL(cfg.heliosSite).host : null, capabilities: { files: 'folder', connectors: true }, models: [], today: null, per_day: null };
      if (mine && mine.kind === 'own') out.models = ownModels(cfg);
      else if (mine) {
        const r = await gateway(mine, 'GET', 'me');
        if (r.status === 200) Object.assign(out, { models: r.data.models || [], today: r.data.today, per_day: r.data.per_day, open: r.data.open, key: r.data.key });
        else out.problem = r.data.error || 'the website said ' + r.status;
      }
      return send(res, 200, out);
    }
    if (!way) {
      return send(res, 401, { error: profile === 'enterprise' ? 'No enterprise key on this computer yet: add it in Details.'
        : 'Helios isn\'t set up on this computer yet: use a Helios key (Details), or your own RunPod endpoints (helios setup).', setup: true });
    }
    if (way.kind === 'gateway') {                                       // the website does the work: pass it along
      const data = req.method === 'POST' ? await body(req) : undefined;
      const r = await gateway(way, req.method, rest, data);
      return send(res, r.status, r.data, r.retry ? { 'Retry-After': r.retry } : {});
    }
    // your own endpoints
    if (rest === 'models' && req.method === 'GET') return send(res, 200, { object: 'list', data: ownModels(cfg) });
    if (rest === 'chat/completions' && req.method === 'POST') {
      const b = await body(req);
      const code = /code/.test(String(b.model || ''));
      const ep = code ? cfg.endpoints.code : cfg.endpoints.phaethon;
      if (!ep) return send(res, 404, { error: 'That model isn\'t set up on this computer (helios setup).' });
      try {
        const msg = await api.chat(ep, cfg.key, b.messages || [], { tools: b.tools, prefer: code ? 'phaethon-code' : 'phaethon',
          think: !!(b.chat_template_kwargs && b.chat_template_kwargs.enable_thinking), most: Math.min(Number(b.max_tokens) || 1500, 8192) });
        return send(res, 200, { object: 'chat.completion', model: b.model, choices: [{ index: 0, message: msg, finish_reason: msg.tool_calls && msg.tool_calls.length ? 'tool_calls' : 'stop' }] });
      } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if (rest === 'run' && req.method === 'POST') {
      const b = await body(req);
      try { return send(res, 200, { status: 'COMPLETED', output: await runJob(cfg, way, b.input || {}) }); } catch (e) { return send(res, 200, { status: 'COMPLETED', output: { error: e.message } }); }
    }
    if (rest === 'peachytime' && req.method === 'POST') {
      const b = await body(req);
      const woke = await api.wake(cfg, ['hyperion', 'phaethon', 'code'].filter((w) => cfg.endpoints[w]), Math.min(Number(b.hold) || 180, 900));
      const models = {};
      for (const m of ownModels(cfg)) {
        const w = /^hyperion/.test(m.id) ? 'hyperion' : /code/.test(m.id) ? 'code' : 'phaethon';
        models[m.id] = { state: woke[w] === 'waking' ? 'waking' : 'skipped', note: woke[w] };
      }
      return send(res, 200, { models });
    }
    return send(res, 404, { error: 'Not here.' });
  }

  async function local(req, res, rest, profile, query) {
    const cfg = config.load();
    if (rest === 'files' && req.method === 'GET') return send(res, 200, { folder: root, files: listCsv(root) });
    if (rest === 'files/read' && req.method === 'GET') {
      try { return send(res, 200, readCsv(query.get('name'), root)); } catch (e) { return send(res, 400, { error: e.message }); }
    }
    if (rest === 'chats') {
      const file = chatsFile(query.get('profile') || profile);
      if (req.method === 'GET') {
        try { return send(res, 200, { chats: JSON.parse(fs.readFileSync(file, 'utf8')).chats || [] }); } catch { return send(res, 200, { chats: [] }); }
      }
      if (req.method === 'PUT') {
        const b = await body(req);
        writePrivate(file, JSON.stringify({ chats: Array.isArray(b.chats) ? b.chats.slice(0, 300) : [] }));
        return send(res, 200, { ok: true });
      }
    }
    if (rest === 'settings' && req.method === 'POST') {
      const b = await body(req);
      const change = {};
      if (b.helios !== undefined) {
        if (b.helios && !HELIOS_KEY.test(b.helios)) return send(res, 400, { error: 'A Helios key looks like hel_ then 8 letters and 43 more.' });
        // A key from the backup website comes with its address; otherwise it's the main website's.
        const site = b.site ? config.siteOf(b.site) : cfg.site;
        if (!site) return send(res, 400, { error: 'That isn\'t a website address. Like: https://NAME.pythonanywhere.com' });
        if (b.helios) {
          const r = await gateway({ base: site + '/helios/v1/', key: b.helios }, 'GET', 'me');
          if (r.status !== 200) {
            return send(res, 400, { error: (r.data.error || 'The website didn\'t accept that key.') +
              (b.site || r.status !== 401 ? '' : ' Made on the backup website? Put its address in too.') });
          }
        }
        change.helios = b.helios;
        change.helios_site = b.helios && site !== cfg.site ? site : '';
      }
      if (b.enterprise !== undefined) {
        if (b.enterprise && !config.AEGIS_KEY.test(b.enterprise)) return send(res, 400, { error: 'An enterprise key looks like aeg_ then 8 letters and 43 more.' });
        if (b.enterprise) {
          const r = await gateway({ base: cfg.site + '/aegis/v1/', key: b.enterprise }, 'GET', 'models');
          if (r.status !== 200) return send(res, 400, { error: 'The website didn\'t accept that enterprise key.' });
        }
        change.aegis = b.enterprise;
      }
      config.save(change);
      return send(res, 200, { ok: true });
    }
    if (rest === 'connectors' && req.method === 'GET') return send(res, 200, connView(await connectors()));
    if (rest === 'connectors/call' && req.method === 'POST') {
      const b = await body(req);
      if (ownLinks.has(String(b.name || ''))) {             // (Alpaca, Home Assistant: an order or a change needs a yes, every time)
        if (ownLinks.needsYes(b.name) && b.approved !== true) return send(res, 409, { error: 'That tool can change things: it needs your yes first.', needs: 'approval' });
        return send(res, 200, { text: await ownLinks.call(b.name, b.args || {}, { approved: b.approved === true }) });
      }
      const c = await connectors();
      const t = c.byName[b.name];
      if (!t) return send(res, 404, { error: 'No connector tool called ' + b.name + '.' });
      const allowed = t.readOnly || (mcp.read().allow || []).includes(b.name);
      if (!allowed && b.approved !== true) return send(res, 409, { error: 'That tool can change things: it needs your yes first.', needs: 'approval' });
      const text = await c.call(b.name, b.args || {}, async () => (b.always ? 'always' : 'yes'));
      return send(res, 200, { text });
    }
    if (rest === 'tool' && req.method === 'POST') {
      const b = await body(req);
      const way = route(cfg, profile);
      if (!way) return send(res, 401, { error: 'Not set up yet.', setup: true });
      let input;
      try {
        const f = toolFiles(String(b.name || ''), b.args || {}, root, b.attached);
        input = { do: 'tool', line: b.line || cfg.line, name: b.name, args: f.args, files: f.files };
      } catch (e) { return send(res, 200, { text: 'error: ' + e.message }); }
      try {
        const out = await runJob(cfg, way, input);
        return send(res, 200, { text: out && out.text !== undefined ? String(out.text) : JSON.stringify(out) });
      } catch (e) { return send(res, 200, { text: 'error: ' + e.message }); }
    }
    return send(res, 404, { error: 'Not here.' });
  }

  function file(req, res, name) {
    if (!name) name = 'index.html';
    if (!/^[a-z0-9][a-z0-9.-]{0,40}\.(html|js|css|svg|png|woff)$/.test(name)) return send(res, 404, { error: 'Not here.' });
    let data;
    try { data = fs.readFileSync(path.join(APP, name)); } catch { return send(res, 404, { error: 'Not here.' }); }
    const ext = name.split('.').pop();
    if (ext === 'html') data = Buffer.from(data.toString('utf8').replace('<html lang="en">', '<html lang="en" data-host="desktop">'));
    res.writeHead(200, { 'Content-Type': TYPES[ext], 'Content-Length': data.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff',
      ...(ext === 'html' ? { 'Content-Security-Policy': CSP, 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!hostOk(req)) return send(res, 421, { error: 'Helios only answers at its own address.' });
      const u = new URL(req.url, 'http://127.0.0.1');
      const p = u.pathname;
      if (p === '/open') {
        const t = u.searchParams.get('t') || '';
        const until = links.get(t);
        if (!until || until < Date.now()) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('That link was used or ran out. Start Helios again: helios app\n'); }
        links.delete(t);
        const sid = crypto.randomBytes(32).toString('base64url');
        sessions.add(sid);
        res.writeHead(302, { Location: '/helios/app/', 'Set-Cookie': 'helios_local=' + sid + '; Path=/; HttpOnly; SameSite=Strict', 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (p === '/' || p === '/helios/app') { res.writeHead(302, { Location: '/helios/app/' }); return res.end(); }
      if (p.startsWith('/helios/app/') && (req.method === 'GET' || req.method === 'HEAD')) return file(req, res, p.slice('/helios/app/'.length));
      if (p.startsWith('/helios/v1/') || p.startsWith('/helios/local/')) {
        if (!signedIn(req)) return send(res, 403, { error: 'Open Helios from the link `helios app` printed (or start it again).' });
        const origin = req.headers.origin;
        if (origin && origin !== 'http://127.0.0.1:' + port && origin !== 'http://localhost:' + port) return send(res, 403, { error: 'Not from here.' });
        const profile = req.headers['x-helios-profile'] === 'enterprise' ? 'enterprise' : 'personal';
        if (p.startsWith('/helios/v1/')) return await v1(req, res, p.slice('/helios/v1/'.length), profile);
        return await local(req, res, p.slice('/helios/local/'.length), profile, u.searchParams);
      }
      return send(res, 404, { error: 'Not here.' });
    } catch (e) {
      if (!res.headersSent) send(res, e.message === 'too big' ? 413 : e.message === 'not JSON' ? 400 : 500, { error: e.message === 'too big' ? 'That\'s too big.' : e.message });
    }
  });

  return {
    server,
    /** Listen on the first free port from `want` (to want+20). */
    listen(want = 4747) {
      return new Promise((resolve, reject) => {
        let tryPort = want;
        const attempt = () => {
          server.once('error', (e) => { if (e.code === 'EADDRINUSE' && tryPort < want + 20) { tryPort++; attempt(); } else reject(e); });
          server.listen(tryPort, '127.0.0.1', () => { port = server.address().port; resolve(port); });
        };
        attempt();
      });
    },
    /** A one-time link that signs the browser in (it works for 10 minutes, once). */
    link() {
      const t = crypto.randomBytes(24).toString('base64url');
      links.set(t, Date.now() + 600000);
      return 'http://127.0.0.1:' + port + '/open?t=' + t;
    },
    close() { server.close(); if (conn) conn.close(); },
  };
}

module.exports = { create, route, ownModels, toolFiles, listCsv };
