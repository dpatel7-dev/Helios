'use strict';
// `helios app`: the server the app talks to on your computer. Who may talk to it, your own endpoints (a pretend
// RunPod), the website's gateway with a Helios key (a pretend website), files from the folder, and saved chats.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'helios-app-'));
process.env.HELIOS_HOME = tmp();
for (const k of ['RUNPOD_API_KEY', 'HELIOS_KEY', 'AEGIS_KEY', 'HELIOS_PHAETHON', 'HELIOS_HYPERION', 'HELIOS_CODE', 'HELIOS_SITE']) delete process.env[k];

const config = require('../src/config');
const api = require('../src/api');
const server = require('../src/server');

const KEY = 'hel_abcdefgh_' + 'k'.repeat(43);
const seen = [];

// a pretend RunPod (own endpoints HYP and PHA) and a pretend website (/helios/v1 for Helios keys)
const fake = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => {
    const j = b ? JSON.parse(b) : null;
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: j });
    const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url.startsWith('/helios/v1/')) {
      if (req.headers.authorization !== 'Bearer ' + KEY) return send(401, { error: 'That key isn\'t right.' });
      if (req.url === '/helios/v1/me') return send(200, { today: 3, per_day: 100, models: [{ id: 'phaethon-nyx', kind: 'chat' }], key: { start: 'hel_abcdefgh_…' } });
      if (req.url === '/helios/v1/run') return send(202, { id: 'job-1', status: 'IN_QUEUE' });
      if (req.url === '/helios/v1/status/job-1') return send(200, { id: 'job-1', status: 'COMPLETED', output: { text: 'from the website' } });
      if (req.url === '/helios/v1/chat/completions') return send(202, { id: 'c-1', object: 'chat.completion.job', retry: 1 });
      return send(404, { error: 'Not here.' });
    }
    if (req.headers.authorization !== 'Bearer rp_good') return send(401, { error: 'unauthorized' });
    if (req.url === '/v2/HYP/runsync') {
      const i = j.input;
      if (i.do === 'tool') return send(200, { status: 'COMPLETED', output: { text: 'planned: ' + Object.keys(i.files).join(',') + ' line ' + i.line } });
      return send(200, { status: 'COMPLETED', output: { echo: i } });
    }
    if (req.url.endsWith('/runsync') && j.input.openai_route === '/v1/models') return send(200, { status: 'COMPLETED', output: [{ data: [{ id: 'phaethon-nyx' }] }] });
    if (req.url.endsWith('/runsync') && j.input.openai_route === '/v1/chat/completions') return send(200, { status: 'COMPLETED', output: [{ choices: [{ message: { role: 'assistant', content: '<think>hm</think>Hello there.' } }] }] });
    if (req.url.endsWith('/run')) return send(200, { id: 'w', status: 'IN_QUEUE' });
    send(404, { error: 'no' });
  });
});

let base, app, port, cookie, root;

test.before(async () => {
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + fake.address().port;
  api.setApi(base + '/v2/%s');
  root = tmp();
  fs.writeFileSync(path.join(root, 'jobs.csv'), 'job,minutes\nFix,40\n');
  fs.mkdirSync(path.join(root, 'team'));
  fs.writeFileSync(path.join(root, 'team', 'people.csv'), 'name\nAna\n');
  fs.writeFileSync(path.join(root, 'notes.txt'), 'not a table');
  app = server.create({ root });
  port = await app.listen(0);
});
test.after(() => { app.close(); fake.close(); });

async function req(p, { method = 'GET', body, headers = {}, host } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: host || '127.0.0.1:' + port, ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}), ...headers } }, (res) => {
      let t = '';
      res.on('data', (c) => { t += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(t); } catch { /* html */ } resolve({ status: res.statusCode, headers: res.headers, json: j, text: t }); });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}
const appReq = (p, o = {}) => req(p, { ...o, headers: { Cookie: 'helios_local=' + cookie, 'X-Helios': 'app', ...(o.headers || {}) } });

test('only this computer\'s own address, and only the browser it opened', async () => {
  assert.strictEqual((await req('/helios/app/', { host: 'evil.example:' + port })).status, 421);
  const page = await req('/helios/app/');
  assert.strictEqual(page.status, 200);
  assert.match(page.text, /<html lang="en" data-host="desktop">/);
  assert.match(page.headers['content-security-policy'], /script-src 'self'/);
  assert.strictEqual((await req('/helios/v1/me')).status, 403);                          // no cookie yet
  const link = new URL(app.link());
  const opened = await req(link.pathname + link.search);
  assert.strictEqual(opened.status, 302);
  cookie = /helios_local=([^;]+)/.exec(opened.headers['set-cookie'][0])[1];
  assert.match(opened.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  assert.strictEqual((await req(link.pathname + link.search)).status, 403);               // the link works once
  assert.strictEqual((await req('/helios/v1/me', { headers: { Cookie: 'helios_local=' + cookie } })).status, 403);   // and the app's header too
  assert.strictEqual((await appReq('/helios/v1/me', { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.strictEqual((await appReq('/helios/v1/me')).status, 200);
  assert.strictEqual((await req('/helios/app/..%2f..%2fsrc%2fserver.js')).status, 404);
  const font = await req('/helios/app/pixelify.woff');                                   // the website's pixel type, with the app
  assert.deepStrictEqual([font.status, font.headers['content-type']], [200, 'font/woff']);
  for (const f of ['word.js', 'space.js', 'sol.svg']) assert.strictEqual((await req('/helios/app/' + f)).status, 200, f);
});

test('not set up yet: it says how', async () => {
  const me = await appReq('/helios/v1/me');
  assert.deepStrictEqual([me.json.via, me.json.profiles.enterprise, me.json.host], [null, false, 'desktop']);
  const chat = await appReq('/helios/v1/chat/completions', { method: 'POST', body: { messages: [] } });
  assert.strictEqual(chat.status, 401);
  assert.match(chat.json.error, /Helios key/);
});

test('a Helios key: checked with the website, then everything goes through it', async () => {
  config.save({ site: base });
  const bad = await appReq('/helios/local/settings', { method: 'POST', body: { helios: 'hel_short' } });
  assert.strictEqual(bad.status, 400);
  const wrong = await appReq('/helios/local/settings', { method: 'POST', body: { helios: 'hel_abcdefgh_' + 'x'.repeat(43) } });
  assert.strictEqual(wrong.status, 400);
  assert.strictEqual((await appReq('/helios/local/settings', { method: 'POST', body: { helios: KEY } })).status, 200);
  assert.strictEqual(config.load().helios, KEY);
  const me = await appReq('/helios/v1/me');
  assert.deepStrictEqual([me.json.via, me.json.today, me.json.per_day], ['key', 3, 100]);
  assert.ok(!JSON.stringify(me.json).includes(KEY.slice(14)));                           // the key never reaches the page
  const chat = await appReq('/helios/v1/chat/completions', { method: 'POST', body: { model: 'phaethon-nyx', messages: [{ role: 'user', content: 'hi' }] } });
  assert.strictEqual(chat.status, 202);                                                   // (passed along as the website said it)
  const tool = await appReq('/helios/local/tool', { method: 'POST', body: { name: 'plan_jobs', args: { jobs: 'jobs.csv' }, line: 'nyx' } });
  assert.strictEqual(tool.json.text, 'from the website');                                 // (it waited for the job here)
  const sent = seen.filter((s) => s.url === '/helios/v1/run').pop();
  assert.deepStrictEqual(sent.body.input.files, { 'jobs.csv': 'job,minutes\nFix,40\n' });
});

test('your own endpoints come first: chat, tools with files from the folder or attached, and peachytime', async () => {
  config.save({ key: 'rp_good', endpoints: { hyperion: 'HYP', phaethon: 'PHA' }, line: 'nyx' });
  const me = await appReq('/helios/v1/me');
  assert.strictEqual(me.json.via, 'own');
  assert.deepStrictEqual(me.json.models.map((m) => m.id), ['phaethon-nyx', 'hyperion-nyx']);
  const chat = await appReq('/helios/v1/chat/completions', { method: 'POST', body: { model: 'phaethon-nyx', messages: [{ role: 'user', content: 'hi' }] } });
  assert.strictEqual(chat.json.choices[0].message.content, 'Hello there.');
  const t1 = await appReq('/helios/local/tool', { method: 'POST', body: { name: 'plan_jobs', args: { jobs: 'jobs.csv', people: 'team/people.csv' }, line: 'nyx' } });
  assert.strictEqual(t1.json.text, 'planned: jobs.csv,team/people.csv line nyx');
  const t2 = await appReq('/helios/local/tool', { method: 'POST', body: { name: 'plan_jobs', args: { jobs: 'mine.csv' }, line: 'nyx', attached: { 'mine.csv': 'job\nA\n' } } });
  assert.strictEqual(t2.json.text, 'planned: mine.csv line nyx');
  const t3 = await appReq('/helios/local/tool', { method: 'POST', body: { name: 'plan_jobs', args: { jobs: '../../etc/passwd' }, line: 'nyx' } });
  assert.match(t3.json.text, /^error: /);
  const t4 = await appReq('/helios/local/tool', { method: 'POST', body: { name: 'plan_jobs', args: { jobs: 'notes.txt' }, line: 'nyx' } });
  assert.match(t4.json.text, /only reads .csv/);
  const run = await appReq('/helios/v1/run', { method: 'POST', body: { input: { do: 'tools' } } });
  assert.deepStrictEqual(run.json.output.echo, { do: 'tools', line: 'nyx' });
  const wake = await appReq('/helios/v1/peachytime', { method: 'POST', body: { model: 'all' } });
  assert.strictEqual(wake.json.models['phaethon-nyx'].state, 'waking');
});

test('the folder\'s .csv files, and reading one', async () => {
  const list = await appReq('/helios/local/files');
  assert.deepStrictEqual(list.json.files.map((f) => f.name), ['jobs.csv', 'team/people.csv']);
  const one = await appReq('/helios/local/files/read?name=team%2Fpeople.csv');
  assert.strictEqual(one.json.text, 'name\nAna\n');
  assert.strictEqual((await appReq('/helios/local/files/read?name=..%2Fx.csv')).status, 400);
});

test('chats are saved for each profile, readable by you only', async () => {
  const chats = [{ id: 'a1', title: 'Hi', at: 1, history: [{ role: 'user', content: 'hi' }] }];
  assert.strictEqual((await appReq('/helios/local/chats?profile=personal', { method: 'PUT', body: { chats } })).status, 200);
  assert.deepStrictEqual((await appReq('/helios/local/chats?profile=personal')).json.chats, chats);
  assert.deepStrictEqual((await appReq('/helios/local/chats?profile=enterprise')).json.chats, []);
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(path.join(config.home(), 'chats-personal.json')).mode & 0o777, 0o600);
});

test('an enterprise key is checked and kept like the Aegis one', async () => {
  const bad = await appReq('/helios/local/settings', { method: 'POST', body: { enterprise: 'aeg_nope' } });
  assert.strictEqual(bad.status, 400);
  const none = await appReq('/helios/v1/models', { headers: { 'X-Helios-Profile': 'enterprise' } });
  assert.strictEqual(none.status, 401);
});

test('connector tools that change things wait for a yes', async () => {
  const srv = path.join(process.env.HELIOS_HOME, 'notes-server.js');
  fs.writeFileSync(srv, `
const rl = require('readline').createInterface({ input: process.stdin });
const saved = [];
const say = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
rl.on('line', (ln) => {
  const m = JSON.parse(ln);
  if (m.method === 'initialize') say({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'notes' } } });
  else if (m.method === 'tools/list') say({ jsonrpc: '2.0', id: m.id, result: { tools: [
    { name: 'notes', description: 'Your notes', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
    { name: 'save_note', description: 'Save a note', inputSchema: { type: 'object', properties: { text: { type: 'string' } } } }] } });
  else if (m.method === 'tools/call') {
    if (m.params.name === 'notes') say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'buy milk' }] } });
    else { saved.push(m.params.arguments.text); say({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'saved: ' + saved.join(' | ') }] } }); }
  }
});
`);
  require('../src/mcp').add('notes', { command: process.execPath, args: [srv] });
  const list = await appReq('/helios/local/connectors');
  assert.deepStrictEqual(list.json.tools.map((t) => t.function.name), ['notes__notes', 'notes__save_note']);
  assert.deepStrictEqual(list.json.info['notes__save_note'], { readOnly: false, allowed: false });
  assert.deepStrictEqual(list.json.servers, [{ name: 'notes', tools: 2 }]);
  const read = await appReq('/helios/local/connectors/call', { method: 'POST', body: { name: 'notes__notes', args: {} } });
  assert.strictEqual(read.json.text, 'buy milk');                                        // (only reads: straight away)
  const asked = await appReq('/helios/local/connectors/call', { method: 'POST', body: { name: 'notes__save_note', args: { text: 'x' } } });
  assert.strictEqual(asked.status, 409);                                                  // changes things: not without a yes
  const yes = await appReq('/helios/local/connectors/call', { method: 'POST', body: { name: 'notes__save_note', args: { text: 'x' }, approved: true, always: true } });
  assert.strictEqual(yes.json.text, 'saved: x');
  const again = await appReq('/helios/local/connectors/call', { method: 'POST', body: { name: 'notes__save_note', args: { text: 'y' } } });
  assert.strictEqual(again.json.text, 'saved: x | y');                                     // "always" was remembered
  assert.strictEqual((await appReq('/helios/local/connectors/call', { method: 'POST', body: { name: 'files__write', args: {} } })).status, 404);
});

test('a key from the backup website: it goes to the backup, and only a key from there', async () => {
  const BKEY = 'hel_backup12_' + 'b'.repeat(43);
  const hits = [];
  const backup = http.createServer((q, r) => {
    hits.push({ url: q.url, auth: q.headers.authorization });
    const send = (code, o) => { r.writeHead(code, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (q.headers.authorization !== 'Bearer ' + BKEY) return send(401, { error: 'That key isn\'t right.' });
    if (q.url === '/helios/v1/me') return send(200, { today: 1, per_day: 100, models: [{ id: 'phaethon-nyx', kind: 'chat' }] });
    send(404, { error: 'Not here.' });
  });
  await new Promise((r) => backup.listen(0, '127.0.0.1', r));
  const there = 'http://127.0.0.1:' + backup.address().port;
  try {
    config.save({ site: base, key: '', endpoints: { hyperion: '', phaethon: '', code: '' } });
    // the backup's key without its address: the main website doesn't know it, and the app says where to look
    const lost = await appReq('/helios/local/settings', { method: 'POST', body: { helios: BKEY } });
    assert.strictEqual(lost.status, 400);
    assert.match(lost.json.error, /backup website/);
    assert.strictEqual((await appReq('/helios/local/settings', { method: 'POST', body: { helios: BKEY, site: 'not a website' } })).status, 400);
    assert.strictEqual((await appReq('/helios/local/settings', { method: 'POST', body: { helios: BKEY, site: there + '/helios/key' } })).status, 200);
    assert.deepStrictEqual([config.load().helios, config.load().heliosSite, config.load().site], [BKEY, there, base]);   // (Aegis stays on the main one)
    const me = await appReq('/helios/v1/me');
    assert.deepStrictEqual([me.json.via, me.json.today, me.json.keyFrom], ['key', 1, new URL(there).host]);
    assert.ok(hits.some((x) => x.url === '/helios/v1/me' && x.auth === 'Bearer ' + BKEY));
    assert.strictEqual(api.viaKey(config.load()).site, there);
    // a main-website key again: back to the main website
    assert.strictEqual((await appReq('/helios/local/settings', { method: 'POST', body: { helios: KEY } })).status, 200);
    assert.deepStrictEqual([config.load().helios, config.load().heliosSite], [KEY, base]);
  } finally { backup.close(); }
});

test('a website\'s address from what was pasted: HTTPS, or this computer', () => {
  assert.strictEqual(config.siteOf('dhruvbackup.pythonanywhere.com'), 'https://dhruvbackup.pythonanywhere.com');
  assert.strictEqual(config.siteOf(' https://dhruvbackup.pythonanywhere.com/helios/key#key '), 'https://dhruvbackup.pythonanywhere.com');
  assert.strictEqual(config.siteOf('http://127.0.0.1:8080/x'), 'http://127.0.0.1:8080');
  for (const no of ['', 'hello', 'http://dhruvbackup.pythonanywhere.com', 'ftp://a.b', 'https://me:pw@a.b', 'javascript:alert(1)']) assert.strictEqual(config.siteOf(no), '', no);
});
