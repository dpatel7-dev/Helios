'use strict';
// Helios, against a pretend RunPod (and a pretend website): settings, files, the API, the agent and the commands.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync, execFile } = require('child_process');

// (a program that talks to the pretend RunPod in this process: run it without blocking, so the pretend can answer)
const run = (args, opts) => new Promise((resolve) => {
  execFile(process.execPath, args, { ...opts, encoding: 'utf8' }, (err, stdout, stderr) => resolve({ status: err ? (err.code || 1) : 0, stdout, stderr }));
});

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'helios-'));
process.env.HELIOS_HOME = tmp();
delete process.env.RUNPOD_API_KEY;

const config = require('../src/config');
const files = require('../src/files');
const api = require('../src/api');
const agent = require('../src/agent');
const cli = require('../src/cli');
const M = require('../src/models');

// ── a pretend RunPod: a hyperion endpoint (HYP) and a Phaethon one (PHA) ──
const seen = [];
let chats = 0;
let pending = null;
function pretend() {
  return http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const j = body ? JSON.parse(body) : null;
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: j });
      if (req.headers.authorization !== 'Bearer rp_good') return send(401, { error: 'unauthorized' });
      if (req.url === '/v2/HYP/runsync') {
        const a = j.input;
        if (a.do === 'slow') return send(200, { id: 'job9', status: 'IN_PROGRESS' });
        if (a.do === 'tools') return send(200, { status: 'COMPLETED', output: { system: 'You are Phaethon.', tools: [{ type: 'function', function: { name: 'calc' } }] } });
        if (a.do === 'tool') return send(200, { status: 'COMPLETED', output: { text: a.name + ':' + a.args.program + ':' + Object.keys(a.files || {}).join(',') + ':' + (a.files['sales.csv'] || '').length } });
        if (a.do === 'hermes') return send(200, { status: 'COMPLETED', output: { skill: a.skill, model: 'Hermes-Nyx', fleet: a.fleet, hermes: { score: 1, total: { 'cost $': 10, 'cars ready': 40 } }, rule: { score: 0, total: { 'cost $': 12, 'cars ready': 40 } } } });
        if (a.do === 'bad') return send(200, { status: 'COMPLETED', output: { error: 'that went wrong' } });
        return send(200, { status: 'COMPLETED', output: { echo: a } });
      }
      if (req.url === '/v2/HYP/status/job9') return send(200, { id: 'job9', status: 'COMPLETED', output: { done: true } });
      // Phaethon's vLLM endpoint: asked with jobs (openai_route), and it answers with a list, as RunPod's vLLM worker does.
      // The direct route isn't used any more (it gave up while the model loaded), so it isn't here.
      if (req.url === '/v2/PHA/runsync' && j.input.openai_route === '/v1/models') return send(200, { status: 'COMPLETED', output: [{ data: [{ id: 'Qwen/Qwen3-8B' }, { id: 'phaethon-nyx' }] }] });
      if (req.url === '/v2/PHA/runsync' && j.input.openai_route === '/v1/chat/completions') {
        chats++;
        const o = j.input.openai_input;
        const last = o.messages[o.messages.length - 1];
        const msg = last.role === 'user'
          ? { role: 'assistant', content: '<think>hmm</think>', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'calc', arguments: JSON.stringify({ program: 'sum(amount)', table: 'sales.csv' }) } }] }
          : { role: 'assistant', content: '<think>ok</think>It is 12.5, from ' + o.model + '.' };
        const done = { status: 'COMPLETED', output: [{ choices: [{ message: msg }] }] };
        if (chats === 1) { pending = done; return send(200, { id: 'pjob1', status: 'IN_QUEUE' }); }   // (asleep: Helios comes back for it)
        return send(200, done);
      }
      if (req.url === '/v2/PHA/status/pjob1') return send(200, Object.assign({ id: 'pjob1' }, pending));
      return send(404, { error: 'no' });
    });
  });
}

let server, base;
test.before(async () => {
  server = pretend();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
  api.setApi(base + '/v2/%s');
});
test.after(() => server.close());

test('settings: yours alone, and the environment wins', () => {
  const now = config.save({ key: 'rp_good', endpoints: { hyperion: 'HYP', phaethon: 'PHA' } });
  assert.strictEqual(now.key, 'rp_good');
  assert.strictEqual(now.endpoints.hyperion, 'HYP');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(config.file()).mode & 0o777, 0o600);
  process.env.HELIOS_HYPERION = 'OTHER';
  assert.strictEqual(config.load().endpoints.hyperion, 'OTHER');
  delete process.env.HELIOS_HYPERION;
  assert.strictEqual(config.endpointId('https://api.runpod.ai/v2/abc123xyz/runsync'), 'abc123xyz');
  assert.strictEqual(config.endpointId('abc123xyz'), 'abc123xyz');
  assert.strictEqual(config.endpointId('not an id!'), '');
  assert.strictEqual(config.masked('rp_ABCDEFGHIJKL1234'), 'rp_A…1234');
  assert.strictEqual(config.load().line, 'nyx');
});

test('files: only .csv files in this folder', () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'sales.csv'), 'amount\n10\n2.5\n');
  fs.mkdirSync(path.join(d, 'sub'));
  fs.writeFileSync(path.join(d, 'sub', 'b.csv'), 'x\n1\n');
  fs.writeFileSync(path.join(d, 'notes.txt'), 'secret');
  const outside = tmp();
  fs.writeFileSync(path.join(outside, 'o.csv'), 'secret\n');
  assert.strictEqual(files.readCsv('sales.csv', d).text, 'amount\n10\n2.5\n');
  assert.strictEqual(files.readCsv('sub/b.csv', d).name, 'sub/b.csv');
  assert.throws(() => files.readCsv('notes.txt', d), /only reads .csv/);
  assert.throws(() => files.readCsv(path.join(outside, 'o.csv'), d), /only reads files in this folder/);
  assert.throws(() => files.readCsv('../' + path.basename(outside) + '/o.csv', d), /only reads files in this folder/);
  if (process.platform !== 'win32') {
    fs.symlinkSync(path.join(outside, 'o.csv'), path.join(d, 'link.csv'));
    assert.throws(() => files.readCsv('link.csv', d), /only reads files in this folder/);
  }
  const f = files.filesFor('portfolio', { prices: ['sales.csv', 'sub/b.csv'] }, d);
  assert.deepStrictEqual(Object.keys(f.files), ['sales.csv', 'sub/b.csv']);
  assert.deepStrictEqual(files.filesFor('calc', { program: '1+1' }, d), { files: {}, args: { program: '1+1' } });
});

test('the API: waits while RunPod works, and says plainly what went wrong', async () => {
  assert.deepStrictEqual(await api.run('HYP', 'rp_good', { do: 'slow' }), { done: true });
  await assert.rejects(api.run('HYP', 'rp_bad', { do: 'x' }), /refused the API key/);
  await assert.rejects(api.run('HYP', 'rp_good', { do: 'bad' }), /that went wrong/);
  await assert.rejects(api.run('', 'rp_good', { do: 'x' }), /helios setup/);
});

test('the agent: Phaethon calls a tool, Helios runs it with your file, Phaethon answers', async () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, 'sales.csv'), 'amount\n10\n2.5\n');
  const cfg = { key: 'rp_good', endpoints: { hyperion: 'HYP', phaethon: 'PHA' }, line: 'nyx' };
  const history = [], calls = [];
  const reply = await agent.turn(cfg, history, 'Total of sales.csv?', { root: d, onTool: (n, a, t) => calls.push([n, a, t]) });
  assert.strictEqual(reply, 'It is 12.5, from phaethon-nyx.');                         // the trained one, not the plain base; no <think>
  assert.deepStrictEqual(calls, [['calc', { program: 'sum(amount)', table: 'sales.csv' }, 'calc:sum(amount):sales.csv:14']]);
  assert.deepStrictEqual(history.map((m) => m.role), ['user', 'assistant', 'tool', 'assistant']);
  assert.strictEqual(history[2].tool_call_id, 'c1');
  const tool = seen.filter((s) => s.body && s.body.input && s.body.input.do === 'tool').pop();
  assert.strictEqual(tool.body.input.line, 'nyx');
  const chat = seen.filter((s) => s.body && s.body.input && s.body.input.openai_route === '/v1/chat/completions').pop().body.input.openai_input;
  assert.strictEqual(chat.messages[0].content, 'You are Phaethon.');                      // the system message it learned with
  assert.ok(!seen.some((s) => /\/openai\/v1\//.test(s.url)));                           // (always as jobs: never the route that gives up)
  assert.strictEqual(chat.chat_template_kwargs.enable_thinking, false);
  // a file outside the folder: the tool answers with an error, and nothing is sent
  const before = seen.length;
  const h2 = [];
  const outsideCalls = [];
  const d2 = tmp();
  await agent.turn(cfg, h2, 'Total?', { root: d2, onTool: (n, a, t) => outsideCalls.push(t) });
  assert.match(outsideCalls[0], /^error: there's no sales.csv here/);
  assert.ok(!seen.slice(before).some((s) => s.body && s.body.input && s.body.input.do === 'tool'));
  await assert.rejects(agent.turn({ ...cfg, endpoints: { hyperion: 'HYP' } }, [], 'hi'), /helios setup/);
});

test('the command line', async () => {
  const o = cli.parse(['hermes', 'ev', '--fleet', '40', '--late', 'A=1', '--late=B=2', 'mean_out=-5', '--json']);
  assert.deepStrictEqual(o._, ['hermes', 'ev', 'mean_out=-5']);
  assert.deepStrictEqual(o.late, ['A=1', 'B=2']);
  assert.strictEqual(o.json, true);
  assert.deepStrictEqual(cli.likeOf({ like: '{"cap": 77}' }, ['mean_out=-5', 'leave=6,8']), { cap: 77, mean_out: -5, leave: [6, 8] });
  assert.throws(() => cli.likeOf({}, ['oops']), /settings look like/);
  const cfg = { key: 'rp_good', endpoints: { hyperion: 'HYP' }, line: 'nyx', site: base };
  const out = await cli.direct(cfg, cli.parse(['hermes', 'ev', '--fleet', '40']));
  assert.match(out, /Hermes-Nyx/);
  assert.match(out, /\$10\.00/);
  const sent = seen.filter((s) => s.body && s.body.input && s.body.input.do === 'hermes').pop().body.input;
  assert.deepStrictEqual([sent.skill, sent.fleet, sent.line], ['ev', 40, 'nyx']);
  await assert.rejects(cli.direct(cfg, cli.parse(['hermes', 'ev', '--line', 'primal'])), /skills: home, battery, robot, sorting, lander$/);
  await assert.rejects(cli.direct(cfg, cli.parse(['hermes', 'home', '--fleet', '0'])), /--fleet/);
  // no endpoint: Nyx says how to set it up
  await assert.rejects(M.send({ key: '', endpoints: {}, line: 'nyx', site: base }, { do: 'hermes' }), /helios setup/);
});

test('helios --help and a whole run, as a program', async () => {
  const env = { ...process.env, HELIOS_API: base + '/v2/%s', RUNPOD_API_KEY: 'rp_good', HELIOS_HYPERION: 'HYP', HELIOS_PHAETHON: 'PHA', NO_COLOR: '1' };
  const bin = path.join(__dirname, '..', 'bin', 'helios.js');
  const help = spawnSync(process.execPath, [bin, '--help'], { env, encoding: 'utf8' });
  assert.strictEqual(help.status, 0);
  assert.match(help.stdout, /helios orion replan/);
  const d = tmp();
  fs.writeFileSync(path.join(d, 'sales.csv'), 'amount\n10\n2.5\n');
  const r = await run([bin, 'What', 'is', 'the', 'total?'], { env, cwd: d, timeout: 30000 });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /→ calc/);
  assert.match(r.stdout, /It is 12\.5/);
  const bad = await run([bin, 'kepler', 'trade', '../nope.csv'], { env, cwd: d });
  assert.strictEqual(bad.status, 1);
});

test('helios login: connecting through the browser, with nothing to copy', async () => {
  const cli = require('../src/cli');
  const KEY = 'hel_conn1234_' + 'c'.repeat(43);
  let asks = 0, answer = 'waiting';
  const site = http.createServer((q, r) => {
    const send = (code, o) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (q.method === 'POST' && q.url === '/helios/v1/link') return send(200, { code: 'ABCD-2345', ticket: 't'.repeat(43), minutes: 1, url: 'http://x/helios/key?link=ABCD2345' });
    if (q.url === '/helios/v1/link/' + 't'.repeat(43)) {
      asks++;
      if (asks < 3) return send(202, { status: 'waiting' });
      return answer === 'no' ? send(403, { error: 'Cancelled in the browser.' }) : send(200, { key: KEY, who: '@Dhruv' });
    }
    send(404, { error: 'Not here.' });
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + site.address().port;
  process.env.HELIOS_NO_OPEN = '1';
  try {
    assert.deepStrictEqual(await cli.connect(base, { wait: 10, quiet: true }), { key: KEY, who: '@Dhruv' });     // (asked three times)
    asks = 0; answer = 'no';
    assert.strictEqual(await cli.connect(base, { wait: 10, quiet: true }), false);
    const old = http.createServer((q, r) => { r.writeHead(404, { 'Content-Type': 'application/json' }); r.end('{"error":"Not here."}'); });
    await new Promise((r) => old.listen(0, '127.0.0.1', r));
    assert.strictEqual(await cli.connect('http://127.0.0.1:' + old.address().port, { wait: 10, quiet: true }), null);   // an older website: paste instead
    old.close();
  } finally { site.close(); delete process.env.HELIOS_NO_OPEN; }
});
