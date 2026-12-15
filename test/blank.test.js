'use strict';
// A model that thinks until it runs out of room writes no answer at all (December 11: Phaethon Code came back
// blank). Helios gives thinking more room, asks again without thinking if it still runs out, and never shows a
// blank reply.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

process.env.HELIOS_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'helios-blank-'));
const api = require('../src/api');

const asked = [];
let thinkingAnswers = false;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (obj) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const j = JSON.parse(body || '{}');
    if (j.input.openai_route === '/v1/models') return send({ status: 'COMPLETED', output: [{ data: [{ id: 'phaethon-code-nyx' }] }] });
    const o = j.input.openai_input;
    asked.push({ think: o.chat_template_kwargs.enable_thinking, most: o.max_tokens });
    const thinking = o.chat_template_kwargs.enable_thinking;
    const message = thinking && !thinkingAnswers
      ? { role: 'assistant', content: null, reasoning: 'Let me think about thread safety, then TTLs, then... (and on, until the room ran out)' }
      : thinking ? { role: 'assistant', content: 'Here it is.', reasoning: 'Short thought.' } : { role: 'assistant', content: 'def lru(): ...' };
    send({ status: 'COMPLETED', output: [{ choices: [{ message, finish_reason: thinking && !thinkingAnswers ? 'length' : 'stop' }] }] });
  });
});

test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  api.setApi('http://127.0.0.1:' + server.address().port + '/v2/%s');
});
test.after(() => server.close());

test('thinking gets room, and a model that runs out is asked again without thinking', async () => {
  asked.length = 0;
  const msg = await api.chat('CODE', 'rp_good', [{ role: 'user', content: 'An LRU cache, please.' }], { prefer: 'phaethon-code', think: true });
  assert.strictEqual(msg.content, 'def lru(): ...');
  assert.ok(msg.retried);
  assert.match(msg.thought, /thread safety/);
  assert.deepStrictEqual(asked.map((a) => a.think), [true, false]);
  assert.ok(asked[0].most >= 6000, 'thinking asks for room: ' + asked[0].most);
});

test('a thought that finishes comes back with the answer', async () => {
  thinkingAnswers = true;
  try {
    const msg = await api.chat('CODE', 'rp_good', [{ role: 'user', content: 'Hi' }], { prefer: 'phaethon-code', think: true });
    assert.strictEqual(msg.content, 'Here it is.');
    assert.strictEqual(msg.thought, 'Short thought.');
    assert.ok(!msg.retried);
  } finally {
    thinkingAnswers = false;
  }
});

test('the web app never draws a blank reply', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.match(app, /never a blank reply/);
  assert.match(app, /ran out of room before it wrote an answer/);
  assert.match(app, /think: false/);
  assert.match(app, /function thoughtBlock/);
});

test('sub-models are the same model with their own instructions after its own, and the web is used through the server', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
  assert.match(html, /id="moons"/);
  assert.match(html, /id="web" role="switch"/);
  assert.match(app, /if \(subInfo\) system \+= '\\n\\n' \+ subInfo\.system/);         // (after the parent's, as it learned them)
  assert.match(app, /do: 'web'/);
  assert.match(app, /function sourcesRow/);
  assert.match(app, /rel: 'noopener noreferrer'/);
  assert.doesNotMatch(app, /aegis[^\n]*submodel|submodel[^\n]*aegis/i);
});
