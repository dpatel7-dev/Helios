'use strict';
// Helios's settings: your RunPod API key and your three endpoints, kept in ~/.helios/config.json, readable by you
// only. Environment variables win over the file (RUNPOD_API_KEY, HELIOS_HYPERION, HELIOS_PHAETHON, HELIOS_CODE,
// HELIOS_SITE, HELIOS_LINE, AEGIS_KEY, HELIOS_KEY, HELIOS_KEY_SITE), so a script or a company's server can use Helios
// without the file.
// An Aegis key (helios aegis) adds the Aegis line: it goes through the website's Aegis gateway, not your RunPod.
// A Helios key (helios login; free from the website's /helios/key) uses the website's Nyx models, with no RunPod of
// your own: Helios uses it whenever your own endpoints aren't set up. A key from the backup website works on the
// backup website only, so Helios keeps where the key came from (helios login ADDRESS) apart from the main website.

const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_SITE = 'https://djp7.pythonanywhere.com';
const LINES = ['primal', 'nyx', 'aether', 'aether-lts', 'aegis'];   // (aegis: only with an Aegis key; aether once it's trained)
const AEGIS_KEY = /^aeg_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/;
const HELIOS_KEY = /^hel_[a-z0-9]{8}_[A-Za-z0-9_-]{43}$/;
const home = () => process.env.HELIOS_HOME || path.join(os.homedir(), '.helios');
const file = () => path.join(home(), 'config.json');

/** The website Helios came from (the installer remembers it), if it did. */
function hub() {
  try {
    const s = fs.readFileSync(path.join(home(), 'hub'), 'utf8').trim();
    return /^https?:\/\//.test(s) ? s : '';
  } catch { return ''; }
}

function readFile() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { return {}; }
}

/** A website's address from what was pasted: "name.pythonanywhere.com", "https://name.pythonanywhere.com/helios/key"...
 *  gives "https://name.pythonanywhere.com". HTTPS only (a key mustn't go over plain HTTP), except on this computer. */
function siteOf(text) {
  let t = String(text || '').trim();
  if (!t) return '';
  if (!/^[a-z]+:\/\//i.test(t)) t = 'https://' + t;
  let u;
  try { u = new URL(t); } catch { return ''; }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.username || u.password || !u.hostname.includes('.') && !local) return '';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return '';
  return u.origin;
}

/** What Helios uses: {key, endpoints: {hyperion, phaethon, code}, site, heliosSite, line}. heliosSite is the website
 *  your Helios key is from: the main website, unless you logged in with a key from another one (the backup). */
function load() {
  const f = readFile();
  const ep = f.endpoints || {};
  const env = process.env;
  const line = String(env.HELIOS_LINE || f.line || 'nyx').toLowerCase();
  const aegis = env.AEGIS_KEY || f.aegis || '';
  const helios = env.HELIOS_KEY || f.helios || '';
  const site = (env.HELIOS_SITE || f.site || hub() || DEFAULT_SITE).replace(/\/+$/, '');
  return {
    aegis: AEGIS_KEY.test(aegis) ? aegis : '',
    helios: HELIOS_KEY.test(helios) ? helios : '',
    key: env.RUNPOD_API_KEY || f.key || '',
    endpoints: {
      hyperion: env.HELIOS_HYPERION || ep.hyperion || '',
      phaethon: env.HELIOS_PHAETHON || ep.phaethon || '',
      code: env.HELIOS_CODE || ep.code || '',
    },
    site,
    heliosSite: siteOf(env.HELIOS_KEY_SITE || f.helios_site) || site,
    line: LINES.includes(line) && (line !== 'aegis' || AEGIS_KEY.test(aegis)) ? line : 'nyx',
  };
}

/** Save settings (only the ones given change). The file is yours alone (0600), in a folder that's yours alone. */
function save(changes) {
  const f = readFile();
  const out = { ...f, ...changes, endpoints: { ...(f.endpoints || {}), ...((changes && changes.endpoints) || {}) } };
  for (const k of Object.keys(out.endpoints)) if (!out.endpoints[k]) delete out.endpoints[k];
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  try { fs.chmodSync(home(), 0o700); } catch { /* Windows */ }
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + '\n', { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch { /* Windows */ }
  fs.renameSync(tmp, file());
  return load();
}

/** An endpoint ID from what was pasted: the ID itself, or a RunPod address that has it in. */
function endpointId(text) {
  const t = String(text || '').trim();
  const m = t.match(/api\.runpod\.ai\/v2\/([A-Za-z0-9_-]+)/) || t.match(/endpoints?\/([A-Za-z0-9_-]+)/);
  const id = m ? m[1] : t;
  return /^[A-Za-z0-9_-]{4,64}$/.test(id) ? id : '';
}

/** The key, shown safely: the start and the last 4. */
function masked(key) {
  if (!key) return '(none)';
  return key.length <= 10 ? '•'.repeat(key.length) : key.slice(0, 4) + '…' + key.slice(-4);
}

module.exports = { load, save, endpointId, siteOf, masked, file, home, LINES, DEFAULT_SITE, AEGIS_KEY, HELIOS_KEY };
