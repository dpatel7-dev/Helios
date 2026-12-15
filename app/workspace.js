/* Helios: each model's workspace, next to the chat. What the model did, drawn the way its kind of work looks:
     Phaethon       a whiteboard: the question, what it worked through, which model it asked for what, and its answer
     Kepler         a notebook, like Jupyter: each sum a cell of code, and what came out
     Hermes         its own app: every decision, the why, and what happens next
     Orion          a planning board: a column for each person or van, the plan in time order, what was left out
     Phaethon Code  an editor, like VS Code: every file it wrote, its versions, and what changed between them
     Euclid         its OpenSCAD workspace: every version of the model, its measurements and its checks
   and each model's own computer (when the server keeps computers): its terminal, its files and its web browser.
   Everything here is drawn from the chat itself (what was asked, said and called), and the computer's last look
   at its files and page: nothing extra is sent anywhere. */
(function () {
  let H = null;                       // (Helios's own little element maker, owner() and hueOf(): given by app.js)

  const KIND = {
    whiteboard: { title: 'Whiteboard', empty: 'Phaethon\'s whiteboard fills in as it works: what it\'s thinking through, which model it asks for what, and what it says.' },
    notebook: { title: 'Notebook', empty: 'Kepler\'s notebook: ask it a sum or a question about a table, and each program it runs shows up here as a cell, with what it printed.' },
    app: { title: 'Hermes', empty: 'Hermes shows every decision it makes here: what it decided, why, and what happens next. Ask it to run the heating, a battery or a car\'s charging.' },
    board: { title: 'Planning board', empty: 'Orion\'s board: ask it to plan a day of jobs or a delivery round, and each person or van gets a column with its day in order.' },
    editor: { title: 'Editor', empty: 'Phaethon Code\'s editor: every file it writes shows up here, with each version and what changed.' },
    openscad: { title: 'OpenSCAD', empty: 'Euclid works in OpenSCAD: every version of the model, what it measures, and whether it passes its check. Euclid comes with Lambda.' },
    computer: { title: 'Computer', empty: 'Its own computer: a private Linux machine with a terminal, files and a web browser. Ask it to do something there (sort some files, look something up, write and run a script) and you\'ll see each step here.' },
  };
  const COMPUTER = ['run', 'list_files', 'read_file', 'search', 'write_file', 'edit_file', 'search_web', 'open_page', 'click', 'fill_form', 'back', 'done'];

  function el(tag, attrs, ...kids) { return H.h(tag, attrs, ...kids); }

  function argsOf(c) {
    try { return typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function.arguments || {}); } catch { return {}; }
  }

  /** The chat's turns: each user message and everything until the next one. */
  function turns(history) {
    const out = [];
    for (const m of history || []) {
      if (m.role === 'user') out.push({ ask: m, said: [] });
      else if (out.length) out[out.length - 1].said.push(m);
    }
    return out;
  }

  /** Every tool call in some messages, with its answer: [{c, args, result, o}]. */
  function callsIn(msgs) {
    const results = {};
    for (const m of msgs) if (m.role === 'tool') results[m.tool_call_id] = m.content;
    const out = [];
    for (const m of msgs) {
      if (m.role !== 'assistant' || !m.tool_calls) continue;
      for (const c of m.tool_calls) out.push({ c, args: argsOf(c), result: results[c.id], o: H.owner(c.function.name) });
    }
    return out;
  }

  const clip = (s, n) => { s = String(s == null ? '' : s).trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
  const human = (name) => String(name || '').replace(/__/g, ' · ').replace(/_/g, ' ');

  function stepper(n, at, go) {
    if (n < 2) return null;
    return el('div', { class: 'ws-step' },
      el('button', { class: 'icon-btn', 'aria-label': 'Earlier turn', disabled: at === 0, onclick: () => go(at - 1), text: '‹' }),
      el('span', { text: 'Turn ' + (at + 1) + ' of ' + n }),
      el('button', { class: 'icon-btn', 'aria-label': 'Later turn', disabled: at === n - 1, onclick: () => go(at + 1), text: '›' }));
  }

  // ── Phaethon: the whiteboard ─────────────────────────────────────────────────────────────────────────────
  function thoughtsOf(text) {
    return String(text || '').split(/\n+|(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter((s) => s.length > 12).slice(0, 6).map((s) => clip(s, 140));
  }

  function whiteboard(chat, state, redraw) {
    const ts = turns(chat.history);
    if (!ts.length) return null;
    const at = Math.min(state.turn == null ? ts.length - 1 : state.turn, ts.length - 1);
    const t = ts[at];
    const calls = callsIn(t.said);
    const thoughts = t.said.filter((m) => m.role === 'assistant' && m.thought).flatMap((m) => thoughtsOf(m.thought));
    const answer = t.said.filter((m) => m.role === 'assistant' && m.content && !(m.tool_calls && m.tool_calls.length)).pop();
    const board = el('div', { class: 'wb' });
    const q = el('div', { class: 'wb-q note', text: clip(t.ask.shown != null ? t.ask.shown : t.ask.content, 220) });
    const notes = el('div', { class: 'wb-lane' }, el('h6', { text: thoughts.length ? 'Working it out' : 'Straight to it' }),
      ...thoughts.map((s, i) => el('div', { class: 'note tilt-' + (i % 3), text: s })));
    const asked = el('div', { class: 'wb-lane' }, el('h6', { text: calls.length ? 'Asked' : 'Asked no one' }),
      ...calls.map((x) => el('div', { class: 'wb-card', style: { '--hue': x.o.hue } },
        el('div', { class: 'wb-who' }, el('i'), el('b', { text: x.o.who }), el('span', { text: human(x.o.what) })),
        el('div', { class: 'wb-ask', text: clip(Object.entries(x.args).map(([k, v]) => k + ': ' + (typeof v === 'string' ? v : JSON.stringify(v))).join(', '), 160) }),
        x.result === undefined ? el('div', { class: 'wb-wait', text: 'waiting for the answer…' })
          : el('div', { class: 'wb-got' + (/^error:/.test(x.result) ? ' bad' : ''), text: clip(x.result, 260) }))));
    const said = el('div', { class: 'wb-lane' }, el('h6', { text: 'Said' }),
      answer ? el('div', { class: 'note said', text: clip(answer.content, 420) }) : el('div', { class: 'note faint', text: 'Still working on it.' }));
    board.append(q, el('div', { class: 'wb-lanes' }, notes, asked, said));
    return el('div', {}, stepper(ts.length, at, (k) => { state.turn = k; redraw(); }), board);
  }

  // ── Kepler: the notebook ─────────────────────────────────────────────────────────────────────────────────
  function notebook(chat) {
    const cells = [];
    for (const t of turns(chat.history)) {
      for (const m of t.said) {
        if (m.role === 'assistant' && /^kepler/.test(m.model || '') && m.content) {   // (Kepler answered it on its own)
          const prog = (m.content.match(/```[^\n]*\n([\s\S]*?)```/) || [])[1];
          const ans = (m.content.match(/\*\*([\s\S]*?)\*\*/) || [])[1];
          if (prog) cells.push({ q: t.ask.shown || t.ask.content, code: prog.trim(), out: ans || '', ok: true });
        }
      }
      for (const x of callsIn(t.said)) {
        if (x.o.who !== 'Kepler') continue;
        const code = x.args.program || x.args.expression || x.args.question
          || (x.c.function.name + '(' + Object.entries(x.args).map(([k, v]) => k + '=' + JSON.stringify(v)).join(', ') + ')');
        cells.push({ q: t.ask.shown || t.ask.content, code: String(code), table: x.args.table, out: x.result, ok: x.result !== undefined && !/^error:/.test(x.result) });
      }
    }
    if (!cells.length) return null;
    return el('div', { class: 'nb' }, ...cells.map((c, i) => el('div', { class: 'nb-cell' },
      el('div', { class: 'nb-q', text: clip(c.q, 160) }),
      el('div', { class: 'nb-row' }, el('span', { class: 'nb-tag', text: 'In [' + (i + 1) + ']' }),
        el('pre', { class: 'nb-in', text: c.code + (c.table ? '\n# on ' + c.table : '') })),
      el('div', { class: 'nb-row' }, el('span', { class: 'nb-tag out', text: 'Out[' + (i + 1) + ']' }),
        el('pre', { class: 'nb-out' + (c.ok ? '' : ' bad'), text: c.out === undefined ? '…' : String(c.out) })))));
  }

  // ── Hermes: its app ──────────────────────────────────────────────────────────────────────────────────────
  const SKILL = [[/ev|charg|car|fleet/, 'Car charging'], [/batter/, 'Home battery'], [/build/, 'Building'], [/home|heat/, 'Home heating'],
    [/robot/, 'Robot'], [/sort/, 'Sorting line'], [/land/, 'Landing']];
  const skillOf = (name, args) => (SKILL.find(([re]) => re.test(name + ' ' + (args.skill || ''))) || [null, 'Decision'])[1];

  function readDecision(text) {
    const lines = String(text || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const next = lines.filter((s) => /^\d{1,2}:\d{2}|^(then|next|after)\b/i.test(s));                 // (a time first: the plan ahead)
    const why = lines.filter((s) => !next.includes(s) && /because|so that|so it|why|to keep|cheap|price|comfort|ready|before/i.test(s));
    const rest = lines.filter((s) => !why.includes(s) && !next.includes(s));
    return { decided: rest.slice(0, 3), why: why.slice(0, 3), next: next.slice(0, 8) };
  }

  function hermesApp(chat) {
    const ds = turns(chat.history).flatMap((t) => callsIn(t.said)).filter((x) => x.o.who === 'Hermes');
    if (!ds.length) return null;
    return el('div', { class: 'ha' }, ...ds.slice().reverse().map((x) => {
      const r = readDecision(x.result);
      return el('article', { class: 'ha-card' },
        el('header', {}, el('b', { text: skillOf(x.c.function.name, x.args) }), el('span', { text: human(x.c.function.name) })),
        el('div', { class: 'ha-chips' }, ...Object.entries(x.args).slice(0, 6).map(([k, v]) => el('span', { class: 'chip', text: k + ' ' + clip(typeof v === 'string' ? v : JSON.stringify(v), 24) }))),
        x.result === undefined ? el('p', { class: 'ha-wait', text: 'Deciding…' }) : null,
        r.decided.length ? el('section', {}, el('h6', { text: 'What it decided' }), ...r.decided.map((s) => el('p', { text: s }))) : null,
        r.why.length ? el('section', {}, el('h6', { text: 'Why' }), ...r.why.map((s) => el('p', { text: s }))) : null,
        r.next.length ? el('section', {}, el('h6', { text: 'What happens next' }), el('ol', { class: 'ha-next' }, ...r.next.map((s) => el('li', { text: s })))) : null);
    }));
  }

  // ── Orion: the planning board ────────────────────────────────────────────────────────────────────────────
  function readPlan(text) {
    const cols = [], notes = [];
    let col = null;
    for (const raw of String(text || '').split('\n')) {
      if (!raw.trim()) continue;
      const indented = /^\s{2,}/.test(raw);
      const line = raw.trim();
      if (!indented && /:$/.test(line)) { col = { title: line.slice(0, -1), items: [], foot: '' }; cols.push(col); continue; }
      if (indented && col) {
        if (/^back\s/i.test(line)) { col.foot = line; continue; }
        const m = line.match(/^(\d{1,2}:\d{2}(?:\s*-\s*\d{1,2}:\d{2})?)\s+(.*)$/);
        col.items.push(m ? { time: m[1], text: m[2] } : { time: '', text: line });
        continue;
      }
      col = null;
      notes.push(line);
    }
    return { cols, notes };
  }

  function orionBoard(chat) {
    const tried = turns(chat.history).flatMap((t) => callsIn(t.said)).filter((x) => x.o.who === 'Orion' && x.result !== undefined);
    if (!tried.length) return null;
    const plans = tried.filter((x) => !/^error:/.test(x.result));
    if (!plans.length) return el('div', { class: 'ob' }, el('p', { class: 'ws-empty', text: 'Orion couldn\'t plan it: ' + tried[tried.length - 1].result.replace(/^error:\s*/, '') }));
    const x = plans[plans.length - 1];
    const p = readPlan(x.result);
    if (!p.cols.length) return el('div', { class: 'ob' }, el('pre', { class: 'ob-raw', text: x.result }));
    return el('div', { class: 'ob' },
      el('div', { class: 'ob-cols' }, ...p.cols.map((c) => el('section', { class: 'ob-col' + (/left out|not done|unassigned/i.test(c.title) ? ' out' : '') },
        el('h6', { text: c.title }),
        ...c.items.map((it) => el('div', { class: 'ob-item' }, it.time ? el('time', { text: it.time }) : null, el('span', { text: it.text }))),
        c.foot ? el('div', { class: 'ob-foot', text: c.foot }) : null))),
      p.notes.length ? el('div', { class: 'ob-notes' }, ...p.notes.map((s) => el('p', { class: /^checked/i.test(s) ? 'ok' : '', text: s }))) : null,
      plans.length > 1 ? el('p', { class: 'ws-fine', text: 'The latest of ' + plans.length + ' plans in this chat.' }) : null);
  }

  // ── Phaethon Code: the editor ────────────────────────────────────────────────────────────────────────────
  const EXT = { python: 'py', py: 'py', javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', html: 'html', css: 'css', json: 'json', bash: 'sh',
    sh: 'sh', shell: 'sh', go: 'go', rust: 'rs', java: 'java', c: 'c', cpp: 'cpp', sql: 'sql', yaml: 'yml', toml: 'toml', scad: 'scad', openscad: 'scad' };
  const FILE = /([\w./-]+\.(py|js|ts|html|css|json|sh|go|rs|java|c|cpp|h|sql|yml|yaml|toml|md|scad|txt))\b/;

  function filesIn(history) {
    const files = new Map();             // name -> [versions: {text, turn}]
    let n = 0, turn = 0;
    for (const m of history) {
      if (m.role === 'user') turn++;
      if (m.role !== 'assistant' || !m.content) continue;
      const re = /```([\w+-]*)[^\n]*\n([\s\S]*?)```/g;
      let mm;
      while ((mm = re.exec(m.content))) {
        const lang = (mm[1] || '').toLowerCase();
        const body = mm[2].replace(/\n$/, '');
        const before = m.content.slice(Math.max(0, mm.index - 160), mm.index).split('\n').filter(Boolean).pop() || '';
        const first = body.split('\n')[0];
        let name = (first.match(/^\s*(?:#|\/\/|--|<!--)\s*(?:file:\s*)?([\w./-]+\.\w+)/) || [])[1] || (before.match(FILE) || [])[1];
        if (!name) name = 'snippet-' + (++n) + '.' + (EXT[lang] || 'txt');
        if (!files.has(name)) files.set(name, []);
        const vs = files.get(name);
        if (!vs.length || vs[vs.length - 1].text !== body) vs.push({ text: body, turn });
      }
    }
    return files;
  }

  /** A line diff (longest common subsequence): [{op: ' '|'+'|'-', line}]. */
  function diff(a, b) {
    const A = a.split('\n'), B = b.split('\n');
    if (A.length * B.length > 250000) return [{ op: '~', line: 'Too long to compare here.' }];
    const L = Array.from({ length: A.length + 1 }, () => new Int32Array(B.length + 1));
    for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    let i = 0, j = 0;
    while (i < A.length && j < B.length) {
      if (A[i] === B[j]) { out.push({ op: ' ', line: A[i] }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ op: '-', line: A[i++] }); else out.push({ op: '+', line: B[j++] });
    }
    while (i < A.length) out.push({ op: '-', line: A[i++] });
    while (j < B.length) out.push({ op: '+', line: B[j++] });
    return out;
  }

  function editor(chat, state, redraw, attached) {
    const files = filesIn(chat.history);
    for (const f of attached || []) if (!files.has(f.name)) files.set(f.name, [{ text: f.text || '', turn: 0, attached: true }]);
    if (!files.size) return null;
    const names = [...files.keys()];
    const cur = names.includes(state.file) ? state.file : names[names.length - 1];
    const vs = files.get(cur);
    const v = Math.min(state.version == null || state.file !== cur ? vs.length - 1 : state.version, vs.length - 1);
    const showDiff = state.diff && v > 0;
    const tree = el('nav', { class: 'ed-tree' }, el('h6', { text: 'Files' }), ...names.map((n) => el('button', {
      class: 'ed-file' + (n === cur ? ' on' : ''), onclick: () => { state.file = n; state.version = null; redraw(); } },
    el('span', { text: n }), files.get(n)[0].attached ? el('small', { text: 'attached' }) : files.get(n).length > 1 ? el('small', { text: files.get(n).length + ' versions' }) : null)));
    const lines = showDiff ? diff(vs[v - 1].text, vs[v].text) : vs[v].text.split('\n').map((line) => ({ op: '', line }));
    const code = el('div', { class: 'ed-code' }, ...lines.map((x, i) => el('div', { class: 'ed-line' + (x.op === '+' ? ' add' : x.op === '-' ? ' del' : '') },
      el('span', { class: 'ed-num', text: showDiff ? x.op : String(i + 1) }), el('span', { class: 'ed-text', text: x.line || ' ' }))));
    const added = showDiff ? lines.filter((x) => x.op === '+').length : 0, gone = showDiff ? lines.filter((x) => x.op === '-').length : 0;
    const bar = el('div', { class: 'ed-bar' },
      el('b', { text: cur }),
      vs.length > 1 ? el('span', { class: 'ed-vers' }, ...vs.map((_, k) => el('button', { class: k === v ? 'on' : '', text: 'v' + (k + 1), onclick: () => { state.file = cur; state.version = k; redraw(); } }))) : null,
      v > 0 ? el('button', { class: 'pill' + (showDiff ? ' on' : ''), text: showDiff ? 'Changes: +' + added + ' −' + gone : 'Show changes', onclick: () => { state.diff = !state.diff; redraw(); } }) : null,
      el('button', { class: 'pill', text: 'Copy', onclick: (e) => { navigator.clipboard.writeText(vs[v].text).then(() => { e.target.textContent = 'Copied'; }); } }));
    return el('div', { class: 'ed' }, tree, el('div', { class: 'ed-main' }, bar, code));
  }

  // ── Euclid: its OpenSCAD workspace ───────────────────────────────────────────────────────────────────────
  function openscad(chat) {
    const steps = turns(chat.history).flatMap((t) => callsIn(t.said)).filter((x) => /scad|render|check|finish/.test(x.c.function.name));
    if (!steps.length) return null;
    const versions = {};
    return el('div', { class: 'os' }, ...steps.map((x) => {
      const name = x.args.name || 'model.scad';
      if (x.c.function.name === 'write_scad') {
        versions[name] = (versions[name] || 0) + 1;
        return el('article', { class: 'os-step write' }, el('header', {}, el('b', { text: name + ' v' + versions[name] }), el('span', { text: x.args.why || 'wrote it' })),
          el('pre', { text: x.args.text || '' }));
      }
      const pass = /passes|passed|\bok\b/i.test(x.result || '') && !/not yet|fails|failed/i.test(x.result || '');
      return el('article', { class: 'os-step ' + x.c.function.name + (x.c.function.name === 'check' ? (pass ? ' pass' : ' fail') : '') },
        el('header', {}, el('b', { text: human(x.c.function.name) }), el('span', { text: name })),
        x.result !== undefined ? el('pre', { text: clip(x.result, 900) }) : el('p', { class: 'ws-fine', text: 'working…' }));
    }));
  }

  // ── each model's own computer: its terminal, its files and its browser ────────────────────────────────────
  const AREA = { run: 'terminal', list_files: 'files', read_file: 'files', search: 'files', write_file: 'files', edit_file: 'files',
    search_web: 'browser', open_page: 'browser', click: 'browser', fill_form: 'browser', back: 'browser' };

  function exitOf(result) {
    const m = /^exit code (-?\d+) \(([\d.]+) s\)\n?/.exec(result || '');
    return m ? { code: +m[1], secs: m[2], out: result.slice(m[0].length) } : { code: null, out: result || '' };
  }

  function pageOf(result, name, args) {
    const r = String(result || '');
    if (/^error:/.test(r)) return { error: r.replace(/^error:\s*/, '') };
    if (name === 'search_web') {                             // (a search: its results, as the model saw them)
      const q = String((args && args.query) || (/^Search: (.*)$/m.exec(r) || [])[1] || '');
      return { title: 'Results for "' + q + '"', url: 'Search: ' + q, body: r.split('\n').slice(2).join('\n').trim() };
    }
    const title = (/^Page: (.*)$/m.exec(r) || [])[1] || '';
    const url = (/^Address: (.*)$/m.exec(r) || [])[1] || '';
    const body = r.split('\n').slice(r.indexOf('\nStatus:') >= 0 ? 4 : 3).join('\n').trim();
    return { title, url, body };
  }

  function computerView(chat, state, redraw, screen, names) {
    const set = new Set(names && names.length ? names : COMPUTER);
    const steps = turns(chat.history).flatMap((t) => callsIn(t.said)).filter((x) => set.has(x.c.function.name));
    if (!steps.length) return null;
    const last = steps.filter((x) => AREA[x.c.function.name]).pop();          // (the latest kind of step it took, not done)
    const tab = state.tab || (last && AREA[last.c.function.name]) || 'terminal';
    const count = (a) => steps.filter((x) => AREA[x.c.function.name] === a).length;
    const tabs = el('div', { class: 'pc-tabs', role: 'tablist' }, ...['terminal', 'files', 'browser'].map((a) => el('button', {
      role: 'tab', 'aria-selected': String(tab === a), class: tab === a ? 'on' : '', onclick: () => { state.tab = a; redraw(); },
      text: { terminal: 'Terminal', files: 'Files', browser: 'Browser' }[a] + (count(a) ? ' ' + count(a) : '') })));
    let body;
    if (tab === 'terminal') {
      const runs = steps.filter((x) => x.c.function.name === 'run' || x.c.function.name === 'done');
      body = el('div', { class: 'pc-term' }, ...(runs.length ? runs.map((x) => {
        if (x.c.function.name === 'done') return el('p', { class: 'pc-done', text: '# done: ' + clip(x.args.summary, 300) });
        const r = exitOf(x.result);
        return el('div', { class: 'pc-cmd' },
          el('p', { class: 'pc-line' }, el('span', { class: 'pc-prompt', text: '~ $' }), el('span', { text: ' ' + (x.args.command || '') })),
          x.result === undefined ? el('p', { class: 'pc-wait', text: 'running…' })
            : el('pre', { text: clip(r.out, 3000) || ' ' }),
          r.code !== null && r.code !== 0 ? el('p', { class: 'pc-exit', text: 'exit ' + r.code + (r.code === 124 ? ' (out of time)' : '') }) : null);
      }) : [el('p', { class: 'pc-wait', text: 'No commands yet.' })]));
    } else if (tab === 'files') {
      const touched = new Set(steps.filter((x) => /write_file|edit_file/.test(x.c.function.name)).map((x) => String(x.args.path || '').replace(/^\.?\//, '')));
      const files = (screen && screen.files) || [];
      body = files.length ? el('ul', { class: 'pc-files' }, ...files.map((f) => {
        const depth = f.path.replace(/\/$/, '').split('/').length - 1;
        const name = f.path.replace(/\/$/, '').split('/').pop() + (f.size === null ? '/' : '');
        return el('li', { class: (f.size === null ? 'dir' : '') + (touched.has(f.path) ? ' new' : ''), style: { '--d': depth } },
          el('span', { text: name }), el('small', { text: f.size === null ? '' : f.size < 1024 ? f.size + ' B' : (f.size / 1024).toFixed(1) + ' KB' }));
      })) : el('p', { class: 'ws-empty', text: 'Its home folder is empty so far.' });
    } else {
      const visits = steps.filter((x) => AREA[x.c.function.name] === 'browser' && x.result !== undefined);
      const at = Math.min(state.page === undefined ? visits.length - 1 : state.page, visits.length - 1);
      const pg = visits.length ? pageOf(visits[at].result, visits[at].c.function.name, visits[at].args) : null;
      body = !pg ? el('p', { class: 'ws-empty', text: 'It hasn\'t opened a page yet.' }) : el('div', { class: 'pc-web' },
        visits.length > 1 ? el('div', { class: 'pc-visits' }, ...visits.map((v, k) => el('button', {
          class: k === at ? 'on' : '', onclick: () => { state.page = k; redraw(); }, title: pageOf(v.result, v.c.function.name, v.args).url || v.c.function.name,
          text: String(k + 1) }))) : null,
        el('div', { class: 'pc-address', text: pg.error ? (visits[at].args.url || human(visits[at].c.function.name)) : pg.url }),
        pg.error ? el('p', { class: 'pc-error', text: pg.error })
          : el('article', { class: 'pc-page' }, el('h6', { text: pg.title || '(no title)' }), el('pre', { text: clip(pg.body, 4000) })));
    }
    const done = steps.filter((x) => x.c.function.name === 'done').pop();
    return el('div', { class: 'pc' }, tabs, body,
      el('p', { class: 'ws-fine', text: steps.length + (steps.length === 1 ? ' step' : ' steps') + ' on its computer' + (done ? ' · finished: ' + clip(done.args.summary, 140) : '') }));
  }

  /** The workspace for a model kind, drawn from the chat. ctx: {chat, state, redraw, attached}. */
  function view(kind, ctx) {
    const k = KIND[kind] ? kind : 'whiteboard';
    const body = !ctx.chat || !ctx.chat.history.length ? null
      : k === 'whiteboard' ? whiteboard(ctx.chat, ctx.state, ctx.redraw)
        : k === 'notebook' ? notebook(ctx.chat)
          : k === 'app' ? hermesApp(ctx.chat)
            : k === 'board' ? orionBoard(ctx.chat)
              : k === 'editor' ? editor(ctx.chat, ctx.state, ctx.redraw, ctx.attached)
                : k === 'computer' ? computerView(ctx.chat, ctx.state, ctx.redraw, ctx.screen, ctx.names)
                  : openscad(ctx.chat);
    return el('div', { class: 'ws ws-' + k }, body || el('p', { class: 'ws-empty', text: KIND[k].empty }));
  }

  window.Work = {
    setup(helpers) { H = helpers; },
    title: (kind) => (KIND[kind] || KIND.whiteboard).title,
    view,
    COMPUTER,
    _test: { turns, callsIn, readPlan, readDecision, filesIn, diff, thoughtsOf, exitOf, pageOf },
  };
}());
