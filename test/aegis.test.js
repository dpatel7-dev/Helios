'use strict';
// Helios on Aegis (through a pretend Aegis gateway that wakes up on demand) and with connectors (pretend MCP servers,
// one over stdin/stdout and one over HTTP): tools are offered, read-only ones run, anything else asks first.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

process.env.HELIOS_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'helios-aegis-'));
delete process.env.AEGIS_KEY;

const config = require('../src/config');
const agent = require('../src/agent');
const mcp = require('../src/mcp');

const KEY = 'aeg_abcd2345_' + 'k'.repeat(43);

// ── a pretend MCP server on stdin/stdout: notes (read-only) and save_note (changes things) ──
const STDIO = path.join(process.env.HELIOS_HOME, 'notes-server.js');
fs.writeFileSync(STDIO, `
const rl = require('readline').createInterface({ input: process.stdin });
const saved = [];
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
console.error('notes server starting');                   // (servers may talk on stderr)
rl.on('line', (ln) => {
  const m = JSON.parse(ln);
  if (m.method === 'initialize') say({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'notes' } } });
  else if (m.method === 'tools/list') say({ jsonrpc: '2.0', id: m.id, result: { tools: [
    { name: 'notes', description: 'Your notes', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
    { name: 'save_note', description: 'Save a note', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } });
  else if (m.method === 'tools/call') {
    if (m.params.name === 'notes') say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'buy milk; call Ana at 3' }] } });
    else { saved.push(m.params.arguments.text); say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'saved: ' + saved.join(' | ') }] } }); }
  }
});
`);

// ── a pretend MCP server over HTTP (it answers one call as an event stream, like real ones can) ──
function httpServer() {
  return http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer gh_ok') { res.writeHead(401); return res.end(); }
      const m = JSON.parse(b);
      if (m.id === undefined) { res.writeHead(202); return res.end(); }
      if (m.method === 'initialize') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Mcp-Session-Id': 'S1' });
        return res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: {} } }));
      }
      assert.strictEqual(req.headers['mcp-session-id'], 'S1');
      if (m.method === 'tools/list') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { tools: [{ name: 'list_issues', description: 'Issues',
          inputSchema: { type: 'object', properties: { repo: { type: 'string' } } }, annotations: { readOnlyHint: true } }] } }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.end('event: message\ndata: ' + JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: '#7 Fix the van planner' }] } }) + '\n\n');
    });
  });
}

// ── a pretend Aegis gateway: asleep at first, then Phaethon-Aegis scripted to use the connectors ──
const seen = [];
let woken = false;
let script = [];
function gateway() {
  return http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const send = (code, obj, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(obj)); };
      if (req.headers.authorization !== 'Bearer ' + KEY) return send(404, { error: 'Not here.' });
      const j = b ? JSON.parse(b) : null;
      seen.push({ url: req.url, body: j });
      if (req.url === '/aegis/v1/models') return send(200, { data: [{ id: 'phaethon-aegis' }], you: { name: 'Acme', today: 1, per_day: 500 } });
      if (req.url === '/aegis/v1/run') return send(200, { status: 'COMPLETED', output: { system: 'You are Phaethon (Aegis).', tools: [], line: 'aegis' } });
      if (req.url === '/aegis/v1/chat/completions') {
        if (!woken) { woken = true; return send(503, { error: 'waking', warming: true, retry: 1 }, { 'Retry-After': '1' }); }
        return send(200, { choices: [{ message: script.shift() }] });
      }
      return send(404, { error: 'Not here.' });
    });
  });
}

const call = (name, args, id) => ({ role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });

test('an Aegis key: only a real one, kept for you alone, and it unlocks the line', () => {
  assert.strictEqual(config.load().aegis, '');
  config.save({ aegis: 'sk-not-aegis' });
  assert.strictEqual(config.load().aegis, '');
  config.save({ aegis: KEY, line: 'aegis' });
  const c = config.load();
  assert.strictEqual(c.aegis, KEY);
  assert.strictEqual(c.line, 'aegis');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(config.file()).mode & 0o077, 0);
});

test('connectors start on Windows too, even from a folder with a space in it', () => {
  assert.deepStrictEqual(mcp.launchable('C:\\Program Files\\nodejs\\node.exe', ['C:\\my notes\\s.js'], 'win32'), ['C:\\Program Files\\nodejs\\node.exe', ['C:\\my notes\\s.js'], false]);
  assert.deepStrictEqual(mcp.launchable('npx', ['-y', 'pkg', 'C:\\My Files'], 'win32'), ['npx -y pkg "C:\\My Files"', [], true]);
  assert.deepStrictEqual(mcp.launchable('npx', ['-y', 'pkg'], 'darwin'), ['npx', ['-y', 'pkg'], false]);
});

test('connectors: added, started, and their tools named server__tool', async () => {
  assert.throws(() => mcp.add('Bad Name', { command: 'x' }));
  assert.throws(() => mcp.add('web', { url: 'http://example.com/mcp' }));        // (the web: https only)
  mcp.add('notes', { command: process.execPath, args: [STDIO] });
  const c = await new mcp.Connectors().start();
  try {
    assert.deepStrictEqual(c.problems, []);
    assert.deepStrictEqual(c.tools.map((t) => t.function.name), ['notes__notes', 'notes__save_note']);
    assert.strictEqual(await c.call('notes__notes', {}, () => assert.fail('a read-only tool doesn\'t ask')), 'buy milk; call Ana at 3');
    assert.strictEqual(await c.call('notes__save_note', { text: 'x' }, async () => 'no'), 'the person said no: not done');
    assert.strictEqual(await c.call('notes__save_note', { text: 'y' }, null), 'the person said no: not done');     // (no one to ask)
    assert.match(await c.call('notes__save_note', { text: 'z' }, async () => 'yes'), /^saved: z$/);
    assert.match(await c.call('notes__save_note', { text: 'w' }, async () => 'always'), /saved: z \| w/);
    assert.match(await c.call('notes__save_note', { text: 'v' }, () => assert.fail('always means always')), /w \| v/);
  } finally { c.close(); }
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(mcp.file()).mode & 0o077, 0);
});

test('a connector on the web (Streamable HTTP, with its session and an event stream)', async () => {
  const s = httpServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  try {
    mcp.add('gh', { url: 'http://127.0.0.1:' + s.address().port + '/mcp', headers: { Authorization: 'Bearer gh_ok' } });
    const c = await new mcp.Connectors().start(['gh']);
    assert.deepStrictEqual(c.tools.map((t) => t.function.name), ['gh__list_issues']);
    assert.strictEqual(await c.call('gh__list_issues', { repo: 'a/b' }), '#7 Fix the van planner');
    mcp.add('gh', { url: 'http://127.0.0.1:' + s.address().port + '/mcp', headers: { Authorization: 'Bearer wrong' } });
    const bad = await new mcp.Connectors().start(['gh']);
    assert.match(bad.problems[0], /said no \(401\)/);
    assert.ok(mcp.remove('gh'));
  } finally { s.close(); }
});

test('Phaethon-Aegis: waits while it wakes, uses your connectors, and asks before changing anything', async () => {
  const g = gateway();
  await new Promise((r) => g.listen(0, '127.0.0.1', r));
  config.save({ site: 'http://127.0.0.1:' + g.address().port });
  const cfg = config.load();
  mcp.add('notes', { command: process.execPath, args: [STDIO] });
  const d = mcp.read(); d.allow = []; fs.writeFileSync(mcp.file(), JSON.stringify(d));       // (forget "always" from before)
  const c = await new mcp.Connectors().start(['notes']);
  script = [call('notes__notes', {}, 'c1'), call('notes__save_note', { text: 'call Ana' }, 'c2'), { role: 'assistant', content: 'Your notes say buy milk and call Ana at 3. I didn\'t save the new note, as you said no.' }];
  const asked = [], tools = [], waits = [];
  try {
    const history = [];
    const reply = await agent.turn(cfg, history, 'What are my notes? And save "call Ana".', { line: 'aegis', connectors: c,
      ask: async (name) => { asked.push(name); return 'no'; }, onTool: (n, a, ans) => tools.push([n, ans]), onWait: (s) => waits.push(s) });
    assert.match(reply, /buy milk/);
    assert.deepStrictEqual(asked, ['notes__save_note']);
    assert.deepStrictEqual(tools, [['notes__notes', 'buy milk; call Ana at 3'], ['notes__save_note', 'the person said no: not done']]);
    assert.ok(waits.includes('waking'));
    const chat = seen.filter((x) => x.url === '/aegis/v1/chat/completions').pop().body;
    assert.strictEqual(chat.model, 'phaethon-aegis');
    assert.ok(chat.tools.some((t) => t.function.name === 'notes__save_note'));
    assert.strictEqual(chat.messages[0].content, 'You are Phaethon (Aegis).');
    assert.deepStrictEqual(history.map((m) => m.role), ['user', 'assistant', 'tool', 'assistant', 'tool', 'assistant']);
  } finally { c.close(); g.close(); }
});

test('a wrong or changed Aegis key is told plainly', async () => {
  const g = gateway();
  await new Promise((r) => g.listen(0, '127.0.0.1', r));
  try {
    const api = require('../src/api');
    const cfg = { ...config.load(), site: 'http://127.0.0.1:' + g.address().port, aegis: 'aeg_zzzzzzzz_' + 'x'.repeat(43) };
    await assert.rejects(api.aegis(cfg, 'GET', 'models'), /doesn't know that key/);
  } finally { g.close(); }
});

test('Kimi K3 queued: Helios checks the job, asks again once if it fails, and says who answered', async () => {
  const log = [];
  let posts = 0, polls = 0, phase = 1, quickSent;
  const g = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      log.push(req.method + ' ' + req.url);
      const job = (id) => send(202, { id, object: 'chat.completion.job', status: 'in_queue', poll: '/aegis/v1/chat/jobs/' + id, retry: 1, warming: true });
      if (req.method === 'POST' && req.url === '/aegis/v1/chat/completions') {
        posts++;
        quickSent = JSON.parse(b).quick;
        return job('k3-job-' + posts);
      }
      if (req.url === '/aegis/v1/chat/jobs/k3-job-1' || phase === 2) return send(502, { error: 'Kimi K3 failed this one: try again.' });
      if (req.url === '/aegis/v1/chat/jobs/k3-job-2') {
        polls++;
        if (polls < 2) return job('k3-job-2');
        return send(200, { choices: [{ message: { role: 'assistant', content: '<think>hm</think>Done: 42.' } }], served_by: 'Kimi K3' });
      }
      return send(404, { error: 'Not here.' });
    });
  });
  await new Promise((r) => g.listen(0, '127.0.0.1', r));
  try {
    const api = require('../src/api');
    const cfg = { ...config.load(), site: 'http://127.0.0.1:' + g.address().port, aegis: KEY };
    const states = [];
    const msg = await api.aegisChat(cfg, [{ role: 'user', content: 'six times seven?' }], { onWait: (s, x) => states.push(s === 'quick' ? 'quick:' + x : s) });
    assert.strictEqual(msg.content, 'Done: 42.');
    assert.deepStrictEqual(log, ['POST /aegis/v1/chat/completions', 'GET /aegis/v1/chat/jobs/k3-job-1', 'POST /aegis/v1/chat/completions',
      'GET /aegis/v1/chat/jobs/k3-job-2', 'GET /aegis/v1/chat/jobs/k3-job-2']);
    assert.ok(states.includes('waking') && states.includes('again') && states.includes('quick:Kimi K3'));
    assert.strictEqual(quickSent, undefined);
    // a second failure is told plainly, not retried for ever; quick: false is passed on
    phase = 2; posts = 0; log.length = 0;
    await assert.rejects(api.aegisChat(cfg, [{ role: 'user', content: 'x' }], { quick: false }), /failed this one/);
    assert.strictEqual(quickSent, false);
    assert.strictEqual(log.filter((l) => l.startsWith('POST')).length, 2);
  } finally { g.close(); }
});

test('peachytime: Helios wakes the models ahead, on Aegis and on your own endpoints', async () => {
  const seen = [];
  const g = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      seen.push([req.method, req.url, b ? JSON.parse(b) : null, req.headers.authorization]);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/aegis/v1/peachytime') return res.end(JSON.stringify({ models: { 'phaethon-aegis': { state: 'woken', note: "it's loading now" } }, hold: 180 }));
      res.end(JSON.stringify({ id: 'wake-1', status: 'IN_QUEUE' }));
    });
  });
  await new Promise((r) => g.listen(0, '127.0.0.1', r));
  try {
    const api = require('../src/api');
    const base = 'http://127.0.0.1:' + g.address().port;
    const cfg = { ...config.load(), site: base, aegis: KEY, key: 'rp_key', endpoints: { hyperion: 'ephyp', phaethon: 'ephae', code: '' } };
    const a = await api.aegisWake(cfg, 'all', 300);
    assert.strictEqual(a['phaethon-aegis'].state, 'woken');
    assert.deepStrictEqual(seen[0].slice(0, 3), ['POST', '/aegis/v1/peachytime', { model: 'all', hold: 300 }]);
    assert.strictEqual(seen[0][3], 'Bearer ' + KEY);
    api.setApi(base + '/v2/%s');
    const w = await api.wake(cfg, ['hyperion', 'phaethon', 'code'], 120);
    assert.deepStrictEqual(w, { hyperion: 'waking', phaethon: 'waking', code: 'not set up' });
    assert.deepStrictEqual(seen.slice(1).map((s) => [s[1], s[2].input]), [
      ['/v2/ephyp/run', { do: 'peachytime', hold: 0 }], ['/v2/ephae/run', { do: 'peachytime', hold: 120 }]]);
    assert.strictEqual(seen[1][3], 'Bearer rp_key');
  } finally { g.close(); }
  const config2 = require('../src/config');
  assert.ok(config2.LINES.includes('aether') && config2.LINES.includes('aether-lts'));
});
