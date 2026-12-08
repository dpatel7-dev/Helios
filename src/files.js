'use strict';
// Your files: Helios only ever reads .csv files inside the folder you started it in (or below it), and only the
// ones a request names. They go to your own endpoint with the request, and nowhere else.

const fs = require('fs');
const path = require('path');

const MOST = 8 * 1024 * 1024;

/** The tool arguments that name files, for each of Phaethon's tools. */
const FILE_ARGS = { look: ['table'], calc: ['table'], plan_deliveries: ['stops'], plan_jobs: ['jobs', 'people', 'add'], portfolio: ['prices'] };

/** A .csv file inside root: its path as given (with / between folders) and its text. Throws with a plain reason. */
function readCsv(rel, root = process.cwd()) {
  const r = fs.realpathSync(root);
  const given = String(rel || '').trim();
  if (!given) throw new Error('which file?');
  const full = path.resolve(r, given);
  let real;
  try { real = fs.realpathSync(full); } catch { throw new Error("there's no " + given + ' here'); }
  if (real !== r && !real.startsWith(r + path.sep)) throw new Error('Helios only reads files in this folder (' + r + ')');
  if (!real.toLowerCase().endsWith('.csv')) throw new Error('Helios only reads .csv files (' + given + " isn't one)");
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Error(given + " isn't a file");
  if (st.size > MOST) throw new Error(given + ' is too big (at most 8 MB)');
  return { name: path.relative(r, real).split(path.sep).join('/'), text: fs.readFileSync(real, 'utf8') };
}

/** The files a tool call names, read from root: ({name: text}, args with the names as Helios sent them). */
function filesFor(tool, args, root = process.cwd()) {
  const files = {};
  const out = { ...args };
  for (const k of FILE_ARGS[tool] || []) {
    if (out[k] === undefined || out[k] === null || out[k] === '') continue;
    const many = Array.isArray(out[k]);
    const got = (many ? out[k] : [out[k]]).map((rel) => readCsv(rel, root));
    got.forEach((f) => { files[f.name] = f.text; });
    out[k] = many ? got.map((f) => f.name) : got[0].name;
  }
  return { files, args: out };
}

module.exports = { readCsv, filesFor, FILE_ARGS };
