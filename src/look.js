'use strict';
// How Helios looks in a terminal: colours (only when it's a terminal that wants them), Sol the sun, and tables.

const tty = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const fg = (hex, s) => (tty ? `\x1b[38;2;${rgb(hex).join(';')}m${s}\x1b[0m` : String(s));
const bold = (s) => (tty ? `\x1b[1m${s}\x1b[0m` : String(s));
const dim = (s) => (tty ? `\x1b[2m${s}\x1b[0m` : String(s));

const SUN = '#ffc845';
const FAMILY = { kepler: '#8c8cff', hermes: '#ffb36b', orion: '#5fd3c6', phaethon: '#f2709a', code: '#c3e88d', helios: SUN };
const name = (family, s) => fg(FAMILY[family] || SUN, s);

// Sol, small (whole cells): drawn with half blocks where the terminal shows colour, plain words otherwise
const MINI = ['....RR....', '.R.yyyy.R.', '..yYYYYy..', 'RyYEYYEYyR', 'RyCYMMYCyR', '..yYYYYy..', '.R.yyyy.R.', '....RR....'];
const INK = { Y: '#ffd23f', y: '#f0a92e', H: '#fff6c2', R: '#ffb347', E: '#3b2410', C: '#ff8f7a', M: '#7a3b10' };

function sol() {
  if (!tty) return [];
  const out = [];
  for (let r = 0; r < MINI.length; r += 2) {
    let line = '';
    for (let c = 0; c < MINI[r].length; c++) {
      const top = INK[MINI[r][c]], low = MINI[r + 1] ? INK[MINI[r + 1][c]] : null;
      if (!top && !low) line += ' ';
      else if (top && low) line += `\x1b[38;2;${rgb(top).join(';')};48;2;${rgb(low).join(';')}m▀\x1b[0m`;
      else if (top) line += `\x1b[38;2;${rgb(top).join(';')}m▀\x1b[0m`;
      else line += `\x1b[38;2;${rgb(low).join(';')}m▄\x1b[0m`;
    }
    out.push(line);
  }
  return out;
}

function header(sub) {
  const pic = sol();
  const words = [bold(fg(SUN, 'helios')) + dim('  every Hyperion model, one place'), sub ? dim(sub) : ''];
  if (!pic.length) return '\n  ' + words.filter(Boolean).join('\n  ') + '\n';
  return '\n' + pic.map((l, i) => '  ' + l + '   ' + (words[i - 1] || '')).join('\n') + '\n';
}

/** A small table: rows of cells, the first row as the heading. */
function table(rows, indent = '  ') {
  const w = [];
  const plain = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
  rows.forEach((r) => r.forEach((c, i) => { w[i] = Math.max(w[i] || 0, plain(c).length); }));
  return rows.map((r, j) => indent + r.map((c, i) => {
    const pad = ' '.repeat(w[i] - plain(c).length);
    return i === 0 ? c + pad : pad + c;
  }).map((c) => (j === 0 ? dim(c) : c)).join('   ')).join('\n');
}

const money = (v) => (v == null ? '–' : (v < 0 ? '-$' : '$') + Math.abs(v).toFixed(2));
const pct = (v, plus = true) => (v == null ? '–' : (plus && v > 0 ? '+' : '') + (100 * v).toFixed(1) + '%');
const num = (v, d = 1) => (v == null ? '–' : Number(v).toFixed(d));

module.exports = { tty, fg, bold, dim, name, header, table, money, pct, num, SUN, FAMILY, MINI, INK };
