'use strict';
// Calling one model directly: Kepler, Hermes, Orion (and the sim) on your hyperion endpoint, for either line; with
// no endpoint, Primal on the website's live demos. Each answer comes back as numbers, and is shown in words.

const api = require('./api');
const { readCsv } = require('./files');
const L = require('./look');

const SKILLS = { primal: ['home', 'battery', 'robot', 'sorting', 'lander'], nyx: ['home', 'battery', 'robot', 'sorting', 'lander', 'ev', 'building'] };
const SITE_CAN = { hermes: true, plan: true, trade: true, sim: true };     // what the website's demos can do (Primal, small)

/** Send one request: to your endpoint if there is one, else (Primal only) to the website. */
async function send(cfg, input, { onWait } = {}) {
  const line = input.line || cfg.line;
  if (cfg.endpoints.hyperion && cfg.key) return api.run(cfg.endpoints.hyperion, cfg.key, { ...input, line }, { onWait });
  if (line === 'primal' && SITE_CAN[input.do]) return viaSite(cfg, input);
  throw new api.HeliosError(line === 'nyx'
    ? 'The Nyx models are on your own RunPod endpoint. Set it up once with: helios setup   (or use --line primal for the website\'s demos)'
    : 'That needs your hyperion endpoint on RunPod. Set it up once with: helios setup');
}

async function viaSite(cfg, a) {
  if (a.do === 'hermes') {
    if (a.fleet || Object.keys(a.like || {}).length) throw new api.HeliosError('Fleets and your own settings need your hyperion endpoint: helios setup');
    const d = await api.site(cfg.site, 'hermes', { skill: a.skill, day: a.seed || 1 });
    return { ...d, model: 'Hermes-Primal', via: 'website' };
  }
  if (a.do === 'plan') {
    const d = await api.site(cfg.site, 'orion', { jobs: a.jobs, people: a.people });
    return { ...d, model: d.by === 'Orion' ? 'Orion-Primal' : null, rule_worth: null, via: 'website' };
  }
  if (a.do === 'trade') {
    const d = await api.site(cfg.site, 'kepler', a.prices ? { prices: a.prices, short: !!a.short } : { market: a.made_up || 1, short: !!a.short });
    return { ...d, model: 'Kepler-Primal', via: 'website' };
  }
  if (a.do === 'sim') return { ...(await api.site(cfg.site, 'sim', { situation: a.situation, line: 'primal', seed: a.seed || 1 })), via: 'website' };
  throw new api.HeliosError('not on the website');
}

// ── showing answers ─────────────────────────────────────────────────────────────────────────────────────
const vs = (what, a, b, f, better) => {
  const win = a == null || b == null || a === b ? 0 : (better === 'low' ? a < b : a > b) ? 1 : 2;
  return [what, (win === 1 ? L.bold : String)(f(a)) + (win === 1 ? L.fg('#8fd16a', ' ✓') : '  '), (win === 2 ? L.bold : String)(f(b)) + (win === 2 ? L.fg('#8fd16a', ' ✓') : '  ')];
};

function showHermes(d) {
  const who = d.model || 'Hermes (not trained here: the rule ran)';
  const out = ['', '  ' + L.name('hermes', L.bold(who)) + L.dim('  ' + d.skill + (d.fleet ? ', ' + d.fleet + ' at once' : '') + ' · against the ordinary rule'), ''];
  const H = d.hermes || {}, R = d.rule || {};
  const better = { 'cost $': 'low', 'bill $': 'low', 'uncomfortable degree-hours': 'low', 'short at leaving kWh': 'low', 'highest draw kW': 'low',
    'damaged sent on': 'low', 'bumped into someone %': 'low', 'handled right %': 'high', 'landed %': 'high', 'reached %': 'high', 'cars ready': 'high' };
  const rows = [['', 'Hermes', 'the ordinary rule']];
  const rep = d.fleet ? 'total' : 'report';
  Object.keys(R[rep] || {}).forEach((k) => {
    const money = /\$/.test(k);
    rows.push(vs(k.replace(' $', ''), H[rep] ? H[rep][k] : null, R[rep][k], money ? L.money : (v) => L.num(v, /cars/.test(k) ? 0 : 1), better[k]));
  });
  if (!d.fleet) rows.push(vs('score (higher is better)', H.score, R.score, (v) => L.num(v, 2), 'high'));
  out.push(L.table(rows));
  if (d.via === 'website') out.push('', L.dim('  (Primal, on the website\'s live demo: a made-up day #' + (d.day || 1) + ')'));
  return out.join('\n');
}

function showPlan(d) {
  const out = [''];
  if (d.replan) {
    out.push('  ' + L.name('orion', L.bold('Re-planned at ' + d.replan.at)) + L.dim('  · ' + (d.model || 'the plain rule')));
    d.replan.late.forEach((l) => out.push('  ' + L.dim('running over: ') + l.job + ' (+' + l.minutes + ' min)'));
    d.replan['new'].forEach((n) => out.push('  ' + L.dim('came in:      ') + n));
    if (d.replan.started.length) {
      out.push('', '  ' + L.dim('Under way or done (they carry on):'));
      d.replan.started.forEach((s) => out.push('    ' + s.person.padEnd(10) + ' ' + (s.from + '-' + s.to).padEnd(12) + s.job + (s.late ? L.dim('  (running over)') : '')));
    }
    out.push('', '  ' + L.dim('The rest of the day:'));
  } else {
    out.push('  ' + L.name('orion', L.bold(d.title || 'The plan')) + L.dim('  · planned by ' + (d.by === 'Orion' && d.model ? d.model : d.by || 'the plain rule')));
  }
  d.people.forEach((p) => {
    out.push('', '  ' + L.bold(p.name) + L.dim(' (' + (p.skills.join(', ') || 'anything') + ')'));
    if (!p.jobs.length) out.push('    ' + L.dim('nothing that fits'));
    p.jobs.forEach((j) => out.push('    ' + (j.from + '-' + j.to).padEnd(12) + j.job + L.dim('  priority ' + j.priority + (j.travel ? ', ' + j.travel + ' min to get there' : ''))));
  });
  if (d.left && d.left.length) {
    out.push('', '  ' + L.dim('Left out, and why:'));
    d.left.forEach((l) => out.push('    ' + l.job + L.dim(' (priority ' + l.priority + '): ' + l.why)));
  }
  out.push('', '  ' + d.done + ' of ' + d.jobs + ' jobs done' + (d.worth != null ? ', ' + L.num(d.worth) + '% of their worth' : '')
    + L.dim(' (the plain rule: ' + d.rule_done + (d.rule_worth != null ? ', ' + L.num(d.rule_worth) + '%' : '') + ')'));
  return out.join('\n');
}

const HOLD = { 1: 'all in', 0.5: 'half in', 0: 'out (in cash)', '-0.5': 'betting half on a fall', '-1': 'betting all on a fall' };

function showTrade(d) {
  const a = d.mine || {}, b = d.buy_and_hold || {};
  const out = ['', '  ' + L.name('kepler', L.bold(d.model || 'Kepler')) + L.dim('  · ' + d.name + (d.short ? ', able to bet on falls' : '')), ''];
  out.push(L.table([['', 'Kepler', 'buy and hold'], vs('total', a.total, b.total, L.pct, 'high'), vs('a year', a.yearly, b.yearly, L.pct, 'high'),
    vs('worst drop', a.worst_drop, b.worst_drop, (v) => L.pct(-v, false), 'low'), vs('Sharpe', a.sharpe, b.sharpe, (v) => L.num(v, 2), 'high')]));
  if (d.today) {
    out.push('', '  After the last close (' + d.today.date + ', ' + L.num(d.today.close, 2) + '): Kepler would be ' + L.bold(d.today.words));
    d.today.why.forEach((w) => out.push('    ' + L.dim(w.what + ' (' + (w.value > 0 ? '+' : '') + L.num(w.value, 2) + ')')));
  }
  out.push('', L.dim('  Not financial advice.'));
  return out.join('\n');
}

function showPortfolio(d) {
  const a = d.mine, b = d.even;
  const out = ['', '  ' + L.name('kepler', L.bold(d.model)) + L.dim('  · ' + d.markets.length + ' markets, one account'), ''];
  out.push(L.table([['', 'Kepler', 'split evenly, held'], vs('a year', a.yearly, b.yearly, L.pct, 'high'),
    vs('worst drop', a.worst_drop, b.worst_drop, (v) => L.pct(-v, false), 'low'), vs('total', a.total, b.total, L.pct, 'high')]));
  out.push('', '  ' + L.dim('Now (after the last close):'));
  d.each.forEach((e) => out.push('    ' + String(e.name).padEnd(16) + L.num(100 * e.share_now, 0).padStart(4) + '% of the account, ' + (HOLD[String(Math.round(e.holds_now * 2) / 2)] || 'in')));
  out.push('', L.dim('  Calmer markets get more of the money; inside each share, Kepler decides in or out. Not financial advice.'));
  return out.join('\n');
}

function showAsk(d) {
  return ['', '  ' + L.name('kepler', L.bold(d.model)) + L.dim('  wrote:'), '    ' + L.dim(d.program || '(nothing)'), '',
    '  ' + (d.answer != null ? L.bold(String(d.answer)) : L.dim(d.why || "it couldn't work that out"))].join('\n');
}

function showSim(r) {
  const out = ['', '  ' + L.bold(r.name) + L.dim('  (' + r.line + ', day ' + r.seed + ')'), '  ' + L.dim(r.story), ''];
  r.parts.forEach((p) => {
    out.push('  ' + L.name(p.family, p.title));
    p.score.forEach((s) => {
      const mark = s.won === true ? L.fg('#8fd16a', '✓ better') : s.won === false ? L.fg('#ff7a7a', '✗ worse') : L.dim('=');
      if (s.model == null && !s.text) out.push('     ' + s.what.padEnd(26) + L.dim('the rule: ' + (s.rule_text || s.rule) + '  (no trained model here)'));
      else out.push('     ' + s.what.padEnd(26) + String(s.text || '').padEnd(30) + mark);
    });
    out.push('');
  });
  out.push('  The models did better than the ordinary rules on ' + L.bold(r.tally.won + ' of ' + r.tally.of) + ' counts.');
  if (r.missing && r.missing.length) out.push('  ' + L.dim('Not here (the rule ran instead): ' + r.missing.join(', ')));
  return out.join('\n');
}

function showList(d) {
  const out = [''];
  const here = d.here || {};
  (d.catalogue ? d.catalogue.lines : []).forEach((line) => {
    const h = here[line.id] || {};
    out.push('  ' + L.bold(line.name) + L.dim('  (' + line.when + ', ' + line.gpu + ')') + (h.error ? L.dim('  · not on your endpoint: ' + h.error.slice(0, 80)) : ''));
    d.catalogue.models.filter((m) => m.line === line.id).forEach((m) => {
      const n = h[m.family] ? h[m.family].length : null;
      out.push('    ' + L.name(m.family, m.name.padEnd(22)) + L.dim(m.size) + (n != null ? L.dim('  · ' + n + ' file' + (n === 1 ? '' : 's') + ' here') : ''));
    });
    out.push('');
  });
  if (d.situations) out.push('  ' + L.dim('Situations for the sim: ' + Object.keys(d.situations).join(', ')));
  return out.join('\n');
}

module.exports = { send, SKILLS, showHermes, showPlan, showTrade, showPortfolio, showAsk, showSim, showList, readCsv };
