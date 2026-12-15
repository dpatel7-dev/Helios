'use strict';
// helios: one place for every Hyperion model. Talk to Phaethon-Nyx and it uses the others as it needs them (the
// agent), or call any one model yourself. The same models and the same power for a person or a company.

const readline = require('readline');
const config = require('./config');
const api = require('./api');
const agent = require('./agent');
const M = require('./models');
const L = require('./look');
const { readCsv } = require('./files');
const mcp = require('./mcp');
const links = require('./links');
const VERSION = require('../package.json').version;

const HELP = `
  ${L.bold('helios')}                                talk to Helios (Phaethon-Nyx, using every other model as it needs)
  ${L.bold('helios')} "a question"                   one answer
  ${L.bold('helios app')}                            the Helios app, in your browser (your files and connectors too)
  ${L.bold('helios login')}                          connect to the website: your browser opens, you press Connect (free, no RunPod needed)
  ${L.bold('helios login --paste')}                  or paste a key from the website's /helios/key yourself
  ${L.bold('helios login')} https://NAME.pythonanywhere.com   a key from the backup website (it works there only)
  ${L.bold('helios setup')}                          or: your own RunPod API key and endpoints, once
  ${L.bold('helios models')}                         every model of every line, and what your endpoint has
  ${L.bold('helios wake')} [--line aegis] [--hold 300]  peachytime: wake the models now, so they're ready when you ask

  Call one model yourself:
  ${L.name('kepler', 'helios kepler ask')} "Dinner was $84.50 plus 18%, split 3 ways?"   [--table sales.csv]
  ${L.name('kepler', 'helios kepler calc')} "round(84.50 * 1.18 / 3, 2)"                [--table sales.csv]
  ${L.name('kepler', 'helios kepler trade')} prices.csv                          [--short]  (or --made-up 7)
  ${L.name('kepler', 'helios kepler portfolio')} fund-a.csv fund-b.csv ...
  ${L.name('hermes', 'helios hermes')} home | battery | robot | sorting | lander | ev | building
                       [--fleet 40] [--seed 3] [--like '{"mean_out": -5}'  or  mean_out=-5 ...]
  ${L.name('orion', 'helios orion plan')} jobs.csv people.csv
  ${L.name('orion', 'helios orion replan')} jobs.csv people.csv --at 11:00 [--add urgent.csv] [--late "Fix the boiler=40"]
  ${L.name('helios', 'helios sim')} [storm | heat | crash | company | rush | landing | ordinary | all]   [--seed 2]
  ${L.name('phaethon', 'helios phaethon')} "a question"                    Phaethon on its own, no tools
  ${L.name('code', 'helios code')} "a question"                        Phaethon Code (to change a project: Phaethon Code's coder.py --runpod)
  helios call DO '{"key": "value"}'               any request to your hyperion endpoint

  Aegis (if you were given a key):
  ${L.bold('helios aegis')}                          paste your Aegis key, once; then ${L.bold('helios --line aegis')}
  Connectors (MCP servers: Phaethon uses their tools; anything that changes something asks you first):
  ${L.bold('helios mcp add')} NAME -- COMMAND ARGS...       a server on this computer
  ${L.bold('helios mcp add')} NAME https://... [--header "Authorization: Bearer ..."]   one on the web
  ${L.bold('helios mcp list')}  ·  ${L.bold('helios mcp remove')} NAME
  ${L.bold('helios link alpaca')}                       Kepler Trader's broker (practice money unless the owner turns live on)
  ${L.bold('helios link alpaca')} --per-order 500 --per-day 2000 --loss-stop 200   its limits, in dollars
  ${L.bold('helios link home_assistant')} URL          Hermes Home's house (a long-lived access token)
  ${L.bold('helios links')}  ·  ${L.bold('helios unlink')} NAME     kept on this computer only

  --line nyx | primal | aegis   which line (Nyx unless you change it)     --json   the answer as JSON     --think   let Phaethon think first

  Helios only reads the .csv files you name, in this folder (or below it), and sends them only to your own endpoint.
`;

// ── the command line ────────────────────────────────────────────────────────────────────────────────────
const VALUED = ['hold', 'line', 'seed', 'fleet', 'table', 'at', 'add', 'late', 'like', 'made-up', 'wind', 'header', 'port', 'per-order', 'per-day', 'loss-stop'];

function parse(argv) {
  const o = { _: [], late: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { o._.push(...argv.slice(i + 1)); break; }
    const m = a.match(/^--([a-z-]+)(?:=(.*))?$/);
    if (m && VALUED.includes(m[1])) {
      const v = m[2] !== undefined ? m[2] : argv[++i];
      if (v === undefined) throw new Error('--' + m[1] + ' needs a value');
      if (m[1] === 'late') o.late.push(v);
      else if (m[1] === 'header') (o.headers = o.headers || []).push(v);
      else o[m[1]] = v;
    } else if (m) o[m[1]] = true;
    else if (a === '-h') o.help = true;
    else o._.push(a);
  }
  return o;
}

/** --like as JSON, or key=value words: {"mean_out": -5} */
function likeOf(o, words) {
  const like = {};
  if (o.like) {
    let j;
    try { j = JSON.parse(o.like); } catch { throw new Error('--like: JSON, like \'{"mean_out": -5, "leave_hour": [7, 8]}\''); }
    Object.assign(like, j);
  }
  for (const w of words) {
    const m = w.match(/^([a-z_]+)=(.+)$/);
    if (!m) throw new Error('"' + w + '": settings look like mean_out=-5');
    const v = m[2].includes(',') ? m[2].split(',').map(Number) : Number(m[2]);
    like[m[1]] = Array.isArray(v) ? v : (isNaN(v) ? m[2] : v);
  }
  return like;
}

function int(v, name, lo, hi) {
  const n = parseInt(v, 10);
  if (isNaN(n) || n < lo || n > hi) throw new Error('--' + name + ': a whole number from ' + lo + ' to ' + hi);
  return n;
}

function waiting() {
  let shown = false;
  return (status, ms) => {
    if (!process.stderr.isTTY) return;
    process.stderr.write('\r  ' + L.dim((status === 'IN_QUEUE' ? 'waiting for a worker to start' : 'working') + '… ' + Math.round(ms / 1000) + ' s') + '   ');
    shown = true;
  };
}

async function direct(cfg, o) {
  const [fam, what, ...rest] = o._;
  const line = o.line || cfg.line;
  const show = (d, f) => (o.json ? JSON.stringify(d, null, 1) : f(d));
  const send = (input) => M.send(cfg, { line, ...input }, { onWait: waiting() });
  if (fam === 'kepler') {
    if (what === 'ask') {
      const q = rest.join(' ').trim();
      if (!q) throw new Error('helios kepler ask "your question"');
      return show(await send({ do: 'ask', question: q, table: o.table ? readCsv(o.table).text : undefined }), M.showAsk);
    }
    if (what === 'calc') {
      const p = rest.join(' ').trim();
      if (!p) throw new Error('helios kepler calc "round(84.50 * 1.18 / 3, 2)"');
      const files = {};
      let table;
      if (o.table) { const f = readCsv(o.table); files[f.name] = f.text; table = f.name; }
      const d = await send({ do: 'tool', name: 'calc', args: table ? { program: p, table } : { program: p }, files });
      return o.json ? JSON.stringify(d) : '\n  ' + L.bold(d.text);
    }
    if (what === 'trade') {
      const input = { do: 'trade', short: !!o.short };
      if (rest[0]) { const f = readCsv(rest[0]); input.prices = f.text; input.name = f.name; } else input.made_up = o['made-up'] ? int(o['made-up'], 'made-up', 1, 9999) : 1;
      return show(await send(input), M.showTrade);
    }
    if (what === 'portfolio') {
      if (rest.length < 2) throw new Error('helios kepler portfolio a.csv b.csv [more.csv ...]');
      const fs_ = rest.map((r) => readCsv(r));
      return show(await send({ do: 'portfolio', prices: fs_.map((f) => f.text), names: fs_.map((f) => f.name.replace(/\.csv$/i, '')), short: !!o.short }), M.showPortfolio);
    }
    throw new Error('Kepler can: ask, calc, trade, portfolio');
  }
  if (fam === 'hermes') {
    const skills = M.SKILLS[line];
    if (!skills.includes(what)) throw new Error('Hermes-' + (line === 'nyx' ? 'Nyx' : 'Primal') + '\'s skills: ' + skills.join(', '));
    const input = { do: 'hermes', skill: what, like: likeOf(o, rest), seed: o.seed ? int(o.seed, 'seed', 1, 999) : 1 };
    if (o.fleet) input.fleet = int(o.fleet, 'fleet', 1, 5000);
    if (o.wind) input.wind = Number(o.wind);
    return show(await send(input), M.showHermes);
  }
  if (fam === 'orion') {
    if (what !== 'plan' && what !== 'replan') throw new Error('Orion can: plan, replan');
    if (rest.length < 2) throw new Error('helios orion ' + what + ' jobs.csv people.csv');
    const input = { do: what, jobs: readCsv(rest[0]).text, people: readCsv(rest[1]).text };
    if (what === 'replan') {
      if (!o.at) throw new Error('--at: when the day changed, like --at 11:30');
      input.at = o.at;
      if (o.add) input.add = readCsv(o.add).text;
      input.late = {};
      for (const l of o.late) {
        const m = l.match(/^(.*)=\s*(\d+(?:\.\d+)?)\s*$/);
        if (!m) throw new Error('--late "Job name=MINUTES"');
        input.late[m[1].trim()] = Number(m[2]);
      }
    }
    return show(await send(input), M.showPlan);
  }
  if (fam === 'sim') {
    const sit = what || 'ordinary';
    const seed = o.seed ? int(o.seed, 'seed', 1, 999) : 1;
    if (sit === 'all') {
      const list = (await (cfg.endpoints.hyperion ? send({ do: 'list' }) : api.site(cfg.site, 'catalogue'))).situations;
      const ids = Array.isArray(list) ? list.map((s) => s.id) : Object.keys(list);
      const outs = [];
      for (const id of ids) outs.push(await send({ do: 'sim', situation: id, seed }));
      return o.json ? JSON.stringify(outs, null, 1) : outs.map(M.showSim).join('\n');
    }
    return show(await send({ do: 'sim', situation: sit, seed }), M.showSim);
  }
  if (fam === 'phaethon' || fam === 'code') {
    const q = [what, ...rest].filter(Boolean).join(' ').trim();
    if (!q) throw new Error('helios ' + fam + ' "your question"');
    const ep = fam === 'code' ? cfg.endpoints.code : cfg.endpoints.phaethon;
    if (!ep) throw new Error('No ' + (fam === 'code' ? 'Phaethon-Code-Nyx' : 'Phaethon-Nyx') + ' endpoint yet. Run: helios setup');
    const msg = await api.chat(ep, cfg.key, [{ role: 'user', content: q }], { prefer: fam === 'code' ? 'phaethon-code' : 'phaethon', think: !!o.think, most: 4000 });
    return o.json ? JSON.stringify(msg) : '\n' + L.name(fam, '  ' + (fam === 'code' ? 'Phaethon Code' : 'Phaethon') + ':') + '\n' + indent(msg.content);
  }
  if (fam === 'call') {
    let extra = {};
    if (rest[0]) { try { extra = JSON.parse(rest[0]); } catch { throw new Error("helios call DO '{\"key\": \"value\"}'"); } }
    if (!what) throw new Error("helios call DO '{\"key\": \"value\"}'");
    return JSON.stringify(await send({ ...extra, do: what }), null, 1);
  }
  return null;
}

const indent = (t) => String(t || '').split('\n').map((l) => '  ' + l).join('\n');

// ── setup ───────────────────────────────────────────────────────────────────────────────────────────────
function ask(rl, q, { hidden = false } = {}) {
  return new Promise((resolve) => {
    if (!hidden || !process.stdin.isTTY) return rl.question(q, (a) => resolve(a.trim()));
    process.stdout.write(q);
    const stdin = process.stdin;
    let got = '';
    const onData = (buf) => {
      for (const ch of buf.toString('utf8')) {
        if (ch === '\r' || ch === '\n') { stdin.removeListener('data', onData); stdin.setRawMode(false); process.stdout.write('\n'); resolve(got.trim()); return; }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') got = got.slice(0, -1); else got += ch;
      }
    };
    rl.pause();
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function setup() {
  const cfg = config.load();
  console.log(L.header('setup: once, then everything just works'));
  console.log(L.dim('  Your RunPod API key and your endpoints (hyperion-model-training\'s serve/README.md says how to make them).'));
  console.log(L.dim('  Press Enter to keep what\'s there. They\'re kept in ' + config.file() + ', readable by you only.\n'));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const key = await ask(rl, '  RunPod API key ' + L.dim('[' + config.masked(cfg.key) + ']') + ': ', { hidden: true });
    rl.resume();
    const eps = {};
    for (const [k, label] of [['hyperion', 'hyperion endpoint (Kepler, Hermes, Orion, the sim)'], ['phaethon', 'phaethon-nyx endpoint'], ['code', 'phaethon-code-nyx endpoint']]) {
      const a = await ask(rl, '  ' + label + ' ' + L.dim('[' + (cfg.endpoints[k] || 'none') + ']') + ': ');
      if (!a) continue;
      const id = config.endpointId(a);
      if (!id) { console.log(L.fg('#ff7a7a', '    That doesn\'t look like an endpoint ID (like abc123xyz): skipped.')); continue; }
      eps[k] = id;
    }
    const now = config.save({ ...(key ? { key } : {}), endpoints: eps });
    console.log('\n  Saved. Checking…');
    if (now.endpoints.hyperion && now.key) {
      try {
        const d = await api.run(now.endpoints.hyperion, now.key, { do: 'list' }, { onWait: waiting() });
        const lines = Object.entries(d.here || {}).map(([l, h]) => l + (h.error ? ' (not there yet)' : ' ✓'));
        console.log('\r  hyperion: ' + L.fg('#8fd16a', 'answers') + L.dim('  lines: ' + lines.join(', ')) + '          ');
      } catch (e) { console.log('\r  hyperion: ' + L.fg('#ff7a7a', e.message) + '          '); }
    }
    for (const k of ['phaethon', 'code']) {
      if (!now.endpoints[k] || !now.key) continue;
      try {
        const d = await api.request(api.openaiUrl(now.endpoints[k]) + '/models', { key: now.key, timeout: 300000 });
        console.log('  ' + k + ': ' + L.fg('#8fd16a', 'answers') + L.dim('  ' + (d.data || []).map((m) => m.id).join(', ')));
      } catch (e) { console.log('  ' + k + ': ' + L.fg('#ff7a7a', e.message)); }
    }
    console.log('\n  Now just type ' + L.bold('helios') + '.\n');
  } finally { rl.close(); }
  return 0;
}

// ── a Helios key, and the app ───────────────────────────────────────────────────────────────────────────
async function login(o = { _: [] }) {
  const cfg = config.load();
  const given = o._[1];
  let site = cfg.heliosSite;
  if (given) {
    site = config.siteOf(given);
    if (!site) { console.log(L.fg('#ff7a7a', '  That isn\'t a website address. Like: helios login https://NAME.pythonanywhere.com')); return 2; }
  }
  const host = (s) => new URL(s).host;
  // the easy way: connect in the browser, nothing to copy (an older website, or --paste: paste a key instead)
  if (!o.paste) {
    const got = await connect(site);
    if (got) {
      config.save({ helios: got.key, helios_site: site === cfg.site ? '' : site });
      const from = site === cfg.site ? '' : L.dim('  (a key from ' + host(site) + ')');
      console.log('\n  ' + L.fg('#8fd16a', 'Connected' + (got.who ? ' as ' + got.who : '') + '.') + from);
      console.log('  Now: ' + L.bold('helios') + L.dim(' to talk here, or ') + L.bold('helios app') + L.dim(' for the app.') + '\n');
      return 0;
    }
    if (got === false) return 1;
  }
  console.log(L.header('a Helios key: the website\'s models, free, with no RunPod of your own'));
  console.log(L.dim('  Get one at ' + site + '/helios/key (sign in with GitHub, then Make a key).'));
  if (!given) console.log(L.dim('  A key from the backup website? Then: helios login ITS-ADDRESS (the key page shows the whole line).'));
  console.log(L.dim('  It\'s kept in ' + config.file() + ', readable by you only. Nothing shows while you paste.\n'));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const key = (await ask(rl, '  Helios key ' + L.dim('[' + config.masked(cfg.helios) + ']') + ': ', { hidden: true })) || cfg.helios;
    rl.resume();
    if (!config.HELIOS_KEY.test(key || '')) { console.log(L.fg('#ff7a7a', '  That isn\'t a Helios key (hel_…, 56 characters).')); return 1; }
    const me = (where) => api.aegis(api.viaKey({ ...cfg, helios: key, heliosSite: where }), 'GET', 'me', undefined, { wait: 0 });
    let d;
    try {
      d = await me(site);
    } catch (e) {
      if (given || e.status !== 401) throw e;
      // Not this website's key: maybe it was made on the backup website.
      console.log(L.fg('#ff7a7a', '  ' + host(site) + ' doesn\'t know that key.'));
      const other = await ask(rl, '  Was it made on another website, like the backup? Paste that website\'s address ' + L.dim('(Enter to stop)') + ': ');
      if (!other) return 1;
      site = config.siteOf(other);
      if (!site) { console.log(L.fg('#ff7a7a', '  That isn\'t a website address. Like: https://NAME.pythonanywhere.com')); return 2; }
      d = await me(site);
    }
    config.save({ helios: key, helios_site: site === cfg.site ? '' : site });
    const from = site === cfg.site ? '' : L.dim('  (a key from ' + host(site) + ')');
    console.log('\n  ' + L.fg('#8fd16a', 'You\'re in' + (d.who && d.who.shown ? ', ' + d.who.shown : '') + '.') + L.dim('  ' + d.today + ' of ' + d.per_day + ' requests used today.') + from);
    console.log('  Now: ' + L.bold('helios') + L.dim(' to talk here, or ') + L.bold('helios app') + L.dim(' for the app.') + '\n');
    return 0;
  } finally { rl.close(); }
}

/** Connect this computer to the website, through the browser: it shows a code, the browser opens the key page,
 *  you sign in with GitHub, check the code and press Connect, and the key comes here by itself.
 *  {key, who}; false if it was cancelled or ran out; null if the website can't do this (then: paste a key). */
async function connect(site, { wait = 2000, quiet = false } = {}) {
  const say = (t) => { if (!quiet) console.log(t); };
  let start;
  try {
    const r = await fetch(site + '/helios/v1/link', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: '{}' });
    if (r.status === 404 || r.status === 405) return null;                           // (a website from before this)
    start = await r.json().catch(() => ({}));
    if (!r.ok) { say(L.fg('#ff7a7a', '  ' + (start.error || 'The website said ' + r.status + '.'))); return false; }
  } catch (e) {
    say(L.fg('#ff7a7a', '  Couldn\'t reach ' + new URL(site).host + '. Is the internet working?'));
    return false;
  }
  say(L.header('connect this computer to ' + new URL(site).host));
  say('  1. Your browser opens the Helios key page. If it doesn\'t, open:\n     ' + L.bold(start.url));
  say('  2. Sign in with GitHub, and check the code there is   ' + L.bold(L.fg(L.SUN, start.code)));
  say('  3. Press ' + L.bold('Connect') + '.');
  say(L.dim('\n  Waiting for you (it works for ' + (start.minutes || 10) + ' minutes; Ctrl+C stops it. Or: helios login --paste)'));
  if (!process.env.HELIOS_NO_OPEN) openBrowser(start.url);
  const until = Date.now() + (start.minutes || 10) * 60000;
  let misses = 0;
  while (Date.now() < until) {
    await new Promise((res) => setTimeout(res, wait));
    let r, d;
    try {
      r = await fetch(site + '/helios/v1/link/' + encodeURIComponent(start.ticket), { headers: { Accept: 'application/json' } });
      d = await r.json().catch(() => ({}));
      misses = 0;
    } catch {
      if (++misses > 10) { say(L.fg('#ff7a7a', '  Lost the website. Run helios login again.')); return false; }
      continue;
    }
    if (r.status === 202) continue;
    if (r.status === 200 && config.HELIOS_KEY.test(d.key || '')) return { key: d.key, who: d.who };
    say(L.fg('#ff7a7a', '  ' + (d.error || 'That didn\'t work. Run helios login again.')));
    return false;
  }
  say(L.fg('#ff7a7a', '  That ran out. Run helios login again.'));
  return false;
}

/** Open a link in the computer's browser (nothing needs installing, and nothing needs a password). */
function openBrowser(url) {
  const { spawn } = require('child_process');
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]] : ['xdg-open', [url]];
  try { const p = spawn(cmd, args, { stdio: 'ignore', detached: true }); p.on('error', () => {}); p.unref(); return true; } catch { return false; }
}

async function app(o) {
  const server = require('./server').create({ root: process.cwd() });
  const port = await server.listen(Number(o.port) || 4747);
  const link = server.link();
  console.log(L.header('the Helios app'));
  console.log('  ' + (o['no-open'] ? 'Open this in your browser:' : 'Opening it in your browser. If it doesn\'t open, use this link (it works once):'));
  console.log('  ' + L.bold(link));
  console.log(L.dim('\n  It reads .csv files in ' + process.cwd() + ' (and below) when you or the model name them.'));
  console.log(L.dim('  Keep this window open while you use it. Ctrl+C stops it. Port ' + port + ', this computer only.\n'));
  if (!o['no-open']) openBrowser(link);
  await new Promise((resolve) => {
    const stop = () => { server.close(); resolve(); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
  return 0;
}

// ── Aegis and connectors ────────────────────────────────────────────────────────────────────────────────
async function aegisSetup() {
  const cfg = config.load();
  console.log(L.header('Aegis: paste the key you were given (it starts aeg_)'));
  console.log(L.dim('  It\'s kept in ' + config.file() + ', readable by you only. Nothing shows while you paste.\n'));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const key = (await ask(rl, '  Aegis key ' + L.dim('[' + config.masked(cfg.aegis) + ']') + ': ', { hidden: true })) || cfg.aegis;
    if (!config.AEGIS_KEY.test(key || '')) { console.log(L.fg('#ff7a7a', '  That isn\'t an Aegis key (aeg_…, 56 characters).')); return 1; }
    const d = await api.aegis({ ...cfg, aegis: key }, 'GET', 'models');
    config.save({ aegis: key });
    console.log('\n  ' + L.fg('#8fd16a', 'Welcome, ' + ((d.you && d.you.name) || 'in') + '.') + L.dim('  Yours: ' + (d.data || []).map((m) => m.id).join(', ')
      + (d.you ? ' · ' + d.you.today + ' of ' + d.you.per_day + ' today' : '')));
    console.log('  Now: ' + L.bold('helios --line aegis') + L.dim(' (the first answer after a quiet spell waits while the model wakes up)') + '\n');
    return 0;
  } finally { rl.close(); }
}

/** helios link alpaca | home_assistant URL, helios links, helios unlink NAME: kept on this computer only. */
async function linkCommand(o) {
  const [first, name, url] = o._;
  if (first === 'links') {
    const v = links.view();
    if (!Object.keys(v).length) { console.log(L.dim('  Nothing linked. helios link alpaca  or  helios link home_assistant http://homeassistant.local:8123')); return 0; }
    if (v.alpaca) console.log('  alpaca          ' + v.alpaca.money + L.dim(', at most $' + v.alpaca.limits.per_order + ' an order, $' + v.alpaca.limits.per_day + ' a day, stops after losing $' + v.alpaca.limits.loss_stop + ' in a day'));
    if (v.home_assistant) console.log('  home_assistant  ' + v.home_assistant.at);
    return 0;
  }
  if (first === 'unlink') { console.log(links.unlink(name || '') ? '  Unlinked ' + name + ': its keys are gone from this computer.' : '  Nothing called ' + name + ' is linked.'); return 0; }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (name === 'alpaca') {
      const have = links.read().alpaca;
      const limits = { per_order: o['per-order'], per_day: o['per-day'], loss_stop: o['loss-stop'] };
      if (have && (o.live || o.paper || Object.values(limits).some((x) => x !== undefined))) {
        if (o.live) {
          console.log(L.fg('#ff7a7a', '  Live trading uses real money in the account.') + ' Only the account\'s owner should turn it on.');
          const a = await ask(rl, '  If you are the account\'s owner and want real orders, type ' + L.bold('live') + ': ');
          if (a !== 'live') { console.log('  Left on practice money.'); return 1; }
        }
        const change = {};
        for (const [k, v] of Object.entries(limits)) if (v !== undefined) change[k] = v;
        if (o.live) change.live = true;
        if (o.paper) change.live = false;
        const now = links.setAlpaca(change);
        console.log('  ' + L.fg('#8fd16a', 'Alpaca: ' + (now.live ? 'real money' : 'practice money')) + L.dim(', at most $' + now.limits.per_order + ' an order, $' + now.limits.per_day + ' a day, stops after losing $' + now.limits.loss_stop + ' in a day'));
        return 0;
      }
      console.log(L.dim('  From alpaca.markets: make a paper-trading account, then Your API Keys. Kepler Trader starts with practice money.'));
      const key = await ask(rl, '  API key ID: ');
      const secret = await ask(rl, '  Secret key: ', { hidden: true });
      links.link('alpaca', { key, secret });
      console.log('  ' + L.fg('#8fd16a', 'Linked Alpaca, with practice money.') + L.dim(' Limits: $' + links.LIMITS.per_order + ' an order, $' + links.LIMITS.per_day + ' a day (helios link alpaca --per-order N to change).'));
      return 0;
    }
    if (name === 'home_assistant') {
      if (!url) { console.log('  helios link home_assistant http://homeassistant.local:8123'); return 2; }
      console.log(L.dim('  In Home Assistant: your profile, Security, Long-lived access tokens, Create token.'));
      const token = await ask(rl, '  Access token: ', { hidden: true });
      links.link('home_assistant', { url, token });
      console.log('  ' + L.fg('#8fd16a', 'Linked Home Assistant at ' + new URL(url).origin + '.') + L.dim(' Hermes asks you before it changes anything.'));
      return 0;
    }
    console.log('  You can link: alpaca, home_assistant.');
    return 2;
  } catch (e) {
    console.error('  ' + e.message);
    return 1;
  } finally { rl.close(); }
}

async function mcpCommand(o) {
  const [, what, name] = o._;
  if (what === 'add') {
    const rest = o._.slice(3);
    const url = rest[0] && /^https?:\/\//.test(rest[0]) ? rest[0] : null;
    const headers = {};
    for (const h of o.headers || []) { const i = h.indexOf(':'); if (i > 0) headers[h.slice(0, i).trim()] = h.slice(i + 1).trim(); }
    mcp.add(name || '', url ? { url, headers } : { command: rest[0], args: rest.slice(1) });
    const c = await new mcp.Connectors().start([name]);
    try {
      if (c.problems.length) { console.log(L.fg('#ff7a7a', '  Added, but it didn\'t start: ' + c.problems[0])); return 1; }
      console.log('  ' + L.fg('#8fd16a', 'Added ' + name) + L.dim(': ' + c.tools.length + ' tools (' + c.tools.map((t) => t.function.name.split('__')[1]).slice(0, 8).join(', ')
        + (c.tools.length > 8 ? ', …' : '') + ')'));
      return 0;
    } finally { c.close(); }
  }
  if (what === 'remove') { console.log(mcp.remove(name) ? '  Removed ' + name + '.' : '  There\'s no connector called ' + name + '.'); return 0; }
  const d = mcp.read();
  const names = Object.keys(d.servers || {});
  if (!names.length) { console.log(L.dim('  No connectors yet. helios mcp add NAME -- COMMAND ...  or  helios mcp add NAME https://...')); return 0; }
  for (const n of names) {
    const sp = d.servers[n];
    console.log('  ' + L.bold(n.padEnd(14)) + L.dim(sp.url ? sp.url + (Object.keys(sp.headers || {}).length ? ' (with a header)' : '') : [sp.command, ...(sp.args || [])].join(' ')));
  }
  if ((d.allow || []).length) console.log(L.dim('  Always allowed: ' + d.allow.join(', ')));
  return 0;
}

/** The person decides a tool that would change something: yes, no, or always (for that tool). */
function asker(rl) {
  return async (name, args) => {
    if (!process.stdin.isTTY) return 'no';
    const short = JSON.stringify(args);
    console.log('  ' + L.fg(L.SUN, '? ') + L.bold(name) + L.dim(' ' + (short.length > 200 ? short.slice(0, 197) + '…' : short)));
    const a = (await new Promise((resolve) => rl.question('    Allow it? ' + L.dim('[y]es / [n]o / [a]lways for this tool') + ' ', resolve))).trim().toLowerCase();
    return a.startsWith('a') ? 'always' : a.startsWith('y') ? 'yes' : 'no';
  };
}

async function connectorsFor(line, quiet) {
  if (!Object.keys(mcp.read().servers || {}).length) return null;
  const c = await new mcp.Connectors().start();
  if (!quiet && c.problems.length) c.problems.forEach((p) => console.log(L.fg('#ff7a7a', '  connector: ' + p)));
  if (!quiet && c.tools.length) console.log(L.dim('  Connectors: ' + Object.keys(c.servers).join(', ') + ' (' + c.tools.length + ' tools)'));
  return c;
}

function wakeNote() {
  const said = new Set();
  const once = (k, text) => { if (!said.has(k)) { said.add(k); console.log(L.dim(text)); } };
  return (state, extra) => {
    if (state === 'waking') once('waking', '  The model is waking up (it only runs while it\'s answering): the first answer after a quiet spell takes a few minutes…');
    if (state === 'working') once('working', '  Still working on it (a long answer)…');
    if (state === 'again') once('again', '  That try failed: asking again…');
    if (state === 'quick') once('quick:' + extra, '  (answered by ' + extra + ')');
  };
}

// ── talking ─────────────────────────────────────────────────────────────────────────────────────────────
const TOOL_FAMILY = { look: 'kepler', calc: 'kepler', portfolio: 'kepler', plan_deliveries: 'orion', plan_jobs: 'orion',
  home_decision: 'hermes', home_plan: 'hermes', charge_plan: 'hermes', building_plan: 'hermes' };

function onTool(name, args, answer) {
  const fam = TOOL_FAMILY[name] || 'helios';
  const first = String(answer).split('\n').find((l) => l.trim()) || '';
  const short = JSON.stringify(args);
  console.log('  ' + L.name(fam, '→ ' + name) + L.dim(' ' + (short.length > 90 ? short.slice(0, 87) + '…' : short)));
  console.log('    ' + L.dim(first.length > 110 ? first.slice(0, 107) + '…' : first));
}

async function once(cfg, o, text) {
  const history = [];
  const connectors = await connectorsFor(o.line || cfg.line, o.json);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let reply;
  try {
    reply = await agent.turn(cfg, history, text, { line: o.line || cfg.line, think: !!o.think, onTool: o.json ? () => {} : onTool,
      connectors, ask: asker(rl), onWait: o.json ? null : wakeNote() });
  } finally { rl.close(); if (connectors) connectors.close(); }
  if (o.json) return JSON.stringify({ reply, history }, null, 1);
  return '\n' + L.name('phaethon', '  Helios:') + '\n' + indent(reply);
}

/** peachytime as a session opens: wake the models it'll use, and say so once. Never holds anything up. */
function peachy(cfg, line, hold = 180) {
  const byKey = line === 'nyx' && !cfg.endpoints.phaethon && cfg.helios;
  const done = line === 'aegis' ? api.aegisWake(cfg, 'all', hold) : byKey ? api.aegisWake(api.viaKey(cfg), 'all', hold) : api.wake(cfg, ['hyperion', 'phaethon'], hold);
  return done.then((r) => {
    const waking = Object.values(r).some((v) => v === 'waking' || v === 'woken' || (v && (v.state === 'woken' || v.state === 'waking')));
    if (waking) console.log(L.dim('  (peachytime: ' + (line === 'aegis' ? 'Kimi K3' : 'the models') + ' are waking up while you type)'));
    return r;
  }).catch(() => ({}));
}

async function talk(cfg, o) {
  let line = o.line || cfg.line, think = !!o.think;
  let ready = line === 'aegis' ? !!cfg.aegis : !!cfg.endpoints.phaethon || (line === 'nyx' && !!cfg.helios);
  if (!ready && line !== 'aegis' && process.stdin.isTTY && process.stdout.isTTY) {
    // nothing set up yet (the first time, say from pca): offer to connect to the website now
    console.log(L.header('not connected yet'));
    const yes = await new Promise((res) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      rl.question('  Connect Helios to ' + new URL(cfg.heliosSite).host + ' now, with your GitHub account? ' + L.dim('[Y/n]') + ' ', (a) => { rl.close(); res(!/^n/i.test(a.trim())); });
    });
    if (yes && await login({ _: ['login'] }) === 0) {
      cfg = config.load();
      ready = line === 'nyx' && !!cfg.helios || !!cfg.endpoints.phaethon;
    }
  }
  console.log(L.header(ready ? 'Ask anything. /help for the commands, /quit to leave.' + (line === 'aegis' ? '  (Aegis)' : '')
    : 'Not set up yet: helios login (a free key from the website), or helios setup (your own RunPod)'));
  if (!ready) return 1;
  peachy(cfg, line);                                    // (no waiting: the models load while you type)
  const connectors = await connectorsFor(line);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: L.fg(L.SUN, '  › ') });
  const ask_ = asker(rl);
  const onWait = wakeNote();
  let history = [];
  rl.prompt();
  for await (const raw of rl) {
    const text = raw.trim();
    if (!text) { rl.prompt(); continue; }
    if (text.startsWith('/')) {
      const [cmd, ...rest] = text.slice(1).split(/\s+/);
      if (cmd === 'quit' || cmd === 'exit' || cmd === 'q') break;
      else if (cmd === 'new') { history = []; console.log(L.dim('  A fresh start.')); }
      else if (cmd === 'line' && config.LINES.includes(rest[0]) && (rest[0] !== 'aegis' || cfg.aegis)) { line = rest[0]; history = []; console.log(L.dim('  Now: the ' + line + ' line.')); }
      else if (cmd === 'mcp') console.log(L.dim('  ' + (connectors ? Object.keys(connectors.servers).join(', ') + ': ' + connectors.tools.map((t) => t.function.name).join(', ') : 'No connectors (helios mcp add …).')));
      else if (cmd === 'think') { think = rest[0] !== 'off'; console.log(L.dim('  Thinking first: ' + (think ? 'on' : 'off'))); }
      else if (['kepler', 'hermes', 'orion', 'sim', 'phaethon', 'code'].includes(cmd)) {
        try { console.log(await direct(cfg, { ...parse(rest), line, _: [cmd, ...parse(rest)._] })); } catch (e) { console.log(L.fg('#ff7a7a', '  ' + e.message)); }
      } else console.log(L.dim('  /new  start again · /line nyx|primal|aegis · /think on|off · /mcp  your connectors · /kepler … /hermes … /orion … /sim …  call one model · /quit'));
      rl.prompt();
      continue;
    }
    try {
      const reply = await agent.turn(cfg, history, text, { line, think, onTool, connectors, ask: ask_, onWait });
      console.log('\n' + indent(reply) + '\n');
    } catch (e) {
      console.log(L.fg('#ff7a7a', '  ' + e.message));
      if (history.length && history[history.length - 1].role === 'user') history.pop();
    }
    rl.prompt();
  }
  rl.close();
  if (connectors) connectors.close();
  return 0;
}

async function main(argv) {
  let o;
  try { o = parse(argv); } catch (e) { console.error('  ' + e.message); return 2; }
  if (o.version) { console.log(VERSION); return 0; }
  if (o.help || o._[0] === 'help') { console.log(L.header('version ' + VERSION) + HELP); return 0; }
  if (o.line && !config.LINES.includes(o.line)) { console.error('  --line: ' + config.LINES.join(' or ')); return 2; }
  const cfg = config.load();
  if (o.line === 'aegis' && !cfg.aegis) { console.error('  The Aegis line needs an Aegis key: helios aegis'); return 2; }
  const first = o._[0];
  try {
    if (first === 'setup') return await setup();
    if (first === 'aegis') return await aegisSetup();
    if (first === 'login') return await login(o);
    if (first === 'app') return await app(o);
    if (first === 'mcp') return await mcpCommand(o);
    if (first === 'link' || first === 'links' || first === 'unlink') return await linkCommand(o);
    if (first === 'wake') {
      const line = o.line || cfg.line, hold = Math.max(0, Math.min(Number(o.hold || 180), 900));
      const r = line === 'aegis' ? await api.aegisWake(cfg, o._[1] || 'all', hold) : await api.wake(cfg, ['hyperion', 'phaethon', 'code'], hold);
      if (o.json) { console.log(JSON.stringify(r, null, 1)); return 0; }
      Object.entries(r).forEach(([k, v]) => console.log('  ' + k.padEnd(20) + L.dim(typeof v === 'string' ? v : v.state + ': ' + v.note)));
      return 0;
    }
    if (first === 'models' || first === 'list') {
      const d = cfg.endpoints.hyperion && cfg.key ? await api.run(cfg.endpoints.hyperion, cfg.key, { do: 'list' }, { onWait: waiting() }) : null;
      if (o.json) { console.log(JSON.stringify(d || await api.site(cfg.site, 'catalogue'), null, 1)); return 0; }
      if (d) { console.log(L.header('your endpoint') + M.showList(d)); return 0; }
      const c = await api.site(cfg.site, 'catalogue');
      console.log(L.header('not set up: the website\'s list (helios setup for your own endpoint)'));
      c.families.forEach((f) => console.log('  ' + L.name(f.id, f.name.padEnd(15)) + L.dim(f['for']) + '\n' + Object.values(f.lines).map((m) => '    ' + m.name.padEnd(22) + L.dim(m.size)).join('\n')));
      return 0;
    }
    if (['kepler', 'hermes', 'orion', 'sim', 'phaethon', 'code', 'call'].includes(first)) {
      const out = await direct(cfg, o);
      if (process.stderr.isTTY) process.stderr.write('\r' + ' '.repeat(60) + '\r');
      console.log(out + (o.json ? '' : '\n'));
      return 0;
    }
    if (o._.length) { console.log(await once(cfg, o, o._.join(' ')) + '\n'); return 0; }
    return await talk(cfg, o);
  } catch (e) {
    if (process.stderr.isTTY) process.stderr.write('\r' + ' '.repeat(60) + '\r');
    console.error('\n  ' + L.fg('#ff7a7a', e.message) + '\n');
    return 1;
  }
}

module.exports = { main, parse, likeOf, direct, connect, HELP };
