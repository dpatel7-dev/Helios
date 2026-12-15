'use strict';
// The workspaces (app/workspace.js): what each model did, read from the chat.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'app', 'workspace.js'), 'utf8'), ctx);
const W = ctx.window.Work;
W.setup({ h: () => null, hueOf: () => 'x', owner: (t) => ({ who: /calc/.test(t) ? 'Kepler' : /plan/.test(t) ? 'Orion' : 'Hermes', what: t, hue: 'x' }) });
const T = W._test;
const plain = (x) => JSON.parse(JSON.stringify(x));     // (arrays made inside the page's own context)

const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });

test('a chat is read as turns, and each tool call comes with its answer', () => {
  const history = [
    { role: 'user', content: 'Split $90 three ways' },
    { role: 'assistant', content: '', tool_calls: [call('a', 'calc', { program: '90/3' })], thought: 'A sum. Kepler should do it.' },
    { role: 'tool', tool_call_id: 'a', content: '30' },
    { role: 'assistant', content: '$30 each.' },
    { role: 'user', content: 'And four ways?' },
  ];
  const ts = T.turns(history);
  assert.strictEqual(ts.length, 2);
  assert.strictEqual(ts[0].said.length, 3);
  const cs = T.callsIn(ts[0].said);
  assert.strictEqual(cs.length, 1);
  assert.strictEqual(cs[0].args.program, '90/3');
  assert.strictEqual(cs[0].result, '30');
  assert.strictEqual(cs[0].o.who, 'Kepler');
  assert.deepStrictEqual(plain(T.callsIn(ts[1].said)), []);
});

test('Orion\'s plan becomes a column for each person, with what was left out and the check', () => {
  const plan = [
    'Dev (carpentry, painting), 12:00-17:00:',
    '   12:13-13:13  Hang a door at 60 Maple Ave            (carpentry; 13 min to get there)',
    '   13:33-15:03  Paint the kitchen at 15 Cedar Dr       (painting; 20 min to get there)',
    '   back 15:17',
    '',
    'Left out (move them to another day, or get someone who can):',
    '   Gas boiler service at 5 Holly Rd     priority 3: nobody here can do gas',
    '',
    'Done: 15 of 16 jobs, 94% of their worth.',
    'checked: only jobs people have the skill for',
  ].join('\n');
  const p = T.readPlan(plan);
  assert.deepStrictEqual(plain(p.cols.map((c) => c.title)), ['Dev (carpentry, painting), 12:00-17:00', 'Left out (move them to another day, or get someone who can)']);
  assert.strictEqual(p.cols[0].items.length, 2);
  assert.strictEqual(p.cols[0].items[0].time, '12:13-13:13');
  assert.strictEqual(p.cols[0].foot, 'back 15:17');
  assert.strictEqual(p.cols[1].items[0].time, '');
  assert.strictEqual(p.notes.length, 2);
});

test('Hermes\'s answer is split into what it decided, why, and what happens next', () => {
  const r = T.readDecision('Heat to 20.5°C now.\nBecause power is cheap until 23:00, it warms the house ahead.\n23:00 hold at 19°C\n04:30 start warming again (cheap power)\n06:30 back up to 21°C');
  assert.deepStrictEqual(plain(r.decided), ['Heat to 20.5°C now.']);
  assert.strictEqual(r.why.length, 1);
  assert.deepStrictEqual(plain(r.next), ['23:00 hold at 19°C', '04:30 start warming again (cheap power)', '06:30 back up to 21°C']);   // (a time first: the plan, even if it says why)
});

test('the coder\'s files: named from the code or the line before it, with each new version kept', () => {
  const history = [
    { role: 'user', content: 'a palindrome checker' },
    { role: 'assistant', content: 'Here is `pal.py`:\n```python\ndef is_pal(s):\n    return s == s[::-1]\n```' },
    { role: 'user', content: 'ignore spaces' },
    { role: 'assistant', content: '```python\n# pal.py\ndef is_pal(s):\n    s = s.replace(" ", "")\n    return s == s[::-1]\n```\nAnd a quick one:\n```js\nconsole.log(1)\n```' },
  ];
  const files = T.filesIn(history);
  assert.deepStrictEqual(plain([...files.keys()]), ['pal.py', 'snippet-1.js']);
  assert.strictEqual(files.get('pal.py').length, 2);
  const d = T.diff(files.get('pal.py')[0].text, files.get('pal.py')[1].text);
  assert.deepStrictEqual(plain(d.filter((x) => x.op !== ' ').map((x) => x.op + x.line.trim())), ['+# pal.py', '+s = s.replace(" ", "")']);
});

test('what Phaethon thought becomes a few short notes', () => {
  const notes = T.thoughtsOf('The person wants a winter night planned. Hermes can plan it with home_plan. I should say what I assumed.\nok');
  assert.strictEqual(notes.length, 3);
  assert.ok(notes.every((n) => n.length <= 140));
});

// ── each model's own computer ────────────────────────────────────────────────────────────────────────────────
const ctx2 = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'app', 'workspace.js'), 'utf8'), ctx2);
const W2 = ctx2.window.Work;
const tree = (tag, attrs, ...kids) => ({ tag, attrs: attrs || {}, kids: kids.flat().filter((k) => k != null) });
W2.setup({ h: tree, hueOf: () => 'x', owner: (t) => ({ who: 'Phaethon', what: t, hue: 'x' }) });
const words = (n) => (n == null ? '' : typeof n === 'string' ? n : [n.attrs.text || '', ...n.kids.map(words)].join(' '));

test('the computer\'s answers are read: a command\'s exit code, and a page\'s title, address and words', () => {
  const T2 = W2._test;
  assert.deepStrictEqual(plain(T2.exitOf('exit code 1 (0.2 s)\nno such file')), { code: 1, secs: '0.2', out: 'no such file' });
  const pg = plain(T2.pageOf('Page: Pinecone Shop\nAddress: https://shop.test\n\nUmbrellas [1]\nMugs [2]'));
  assert.deepStrictEqual(pg, { title: 'Pinecone Shop', url: 'https://shop.test', body: 'Umbrellas [1]\nMugs [2]' });
  assert.deepStrictEqual(plain(T2.pageOf('error: couldn\'t find nope.test')), { error: 'couldn\'t find nope.test' });
});

test('the computer view shows its terminal, its files and its browser, and starts on the latest kind of step', () => {
  const history = [
    { role: 'user', content: 'Sort my photos, then find the shop' },
    { role: 'assistant', content: '', tool_calls: [call('a', 'run', { command: 'mkdir Photos && mv *.jpg Photos/' }), call('b', 'write_file', { path: 'notes.txt', content: 'x' })] },
    { role: 'tool', tool_call_id: 'a', content: 'exit code 0 (0.0 s)\n' },
    { role: 'tool', tool_call_id: 'b', content: 'wrote notes.txt' },
    { role: 'assistant', content: '', tool_calls: [call('c', 'open_page', { url: 'shop.test' })] },
    { role: 'tool', tool_call_id: 'c', content: 'Page: Pinecone Shop\nAddress: https://shop.test\n\nUmbrellas [1]' },
    { role: 'assistant', content: '', tool_calls: [call('d', 'done', { summary: 'sorted 3 photos' })] },
    { role: 'tool', tool_call_id: 'd', content: 'Noted.' },
  ];
  const screen = { files: [{ path: 'Photos/', size: null }, { path: 'Photos/a.jpg', size: 2048 }, { path: 'notes.txt', size: 1 }] };
  const state = {};
  const draw = () => words(W2.view('computer', { chat: { history }, state, redraw: () => {}, screen }));
  let shown = draw();
  assert.match(shown, /Page: Pinecone Shop|Pinecone Shop/);                    // (its last steps were in the browser)
  assert.match(shown, /https:\/\/shop\.test/);
  assert.match(shown, /finished: sorted 3 photos/);
  state.tab = 'terminal';
  shown = draw();
  assert.match(shown, /~ \$/);
  assert.match(shown, /mkdir Photos && mv \*\.jpg Photos\//);
  assert.match(shown, /# done: sorted 3 photos/);
  state.tab = 'files';
  shown = draw();
  assert.match(shown, /a\.jpg/);
  assert.match(shown, /2\.0 KB/);
  assert.match(words(W2.view('computer', { chat: { history: [{ role: 'user', content: 'hi' }] }, state: {}, redraw: () => {} })), /Its own computer/);
  assert.ok(W2.COMPUTER.includes('open_page'));
});

test('a web search on its computer shows in the browser tab: what it searched for and what it found', () => {
  const T2 = W2._test;
  const said = 'Search: harbor bridge\n\n1. Harbor Bridge\n   https://wiki.example/harbor\n   It opened in 1931.\n\n(Open one with open_page and its address.)';
  const pg = plain(T2.pageOf(said, 'search_web', { query: 'harbor bridge' }));
  assert.strictEqual(pg.url, 'Search: harbor bridge');
  assert.match(pg.title, /harbor bridge/);
  assert.match(pg.body, /^1\. Harbor Bridge/);
  const history = [
    { role: 'user', content: 'When did the Harbor Bridge open?' },
    { role: 'assistant', content: '', tool_calls: [call('s', 'search_web', { query: 'harbor bridge' })] },
    { role: 'tool', tool_call_id: 's', content: said },
  ];
  const shown = words(W2.view('computer', { chat: { history }, state: {}, redraw: () => {} }));
  assert.match(shown, /Browser 1/);
  assert.match(shown, /Search: harbor bridge/);
  assert.match(shown, /It opened in 1931/);
});
