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
