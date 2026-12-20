'use strict';
// Connectors: MCP servers you add to Helios, whose tools Phaethon can use (on the Aegis line, and on any line whose
// Phaethon takes tools). A server is a program on this computer (it talks over stdin and stdout) or an address on
// the web (MCP's "Streamable HTTP"). They're kept in ~/.helios/mcp.json, readable by you only.
//
//   helios mcp add files -- npx -y @modelcontextprotocol/server-filesystem ~/Documents
//   helios mcp add github https://api.githubcopilot.com/mcp/ --header "Authorization: Bearer ghp_..."
//   helios mcp list · helios mcp remove files
//
// Phaethon sees each tool as server__tool. A tool that only reads (it says so: readOnlyHint) runs straight away; any
// other asks you first: yes, no, or always (for that tool). With no one to ask (no terminal), it isn't run.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('./config');

const PROTOCOL = '2025-06-18';
const NAME_OK = /^[a-z0-9][a-z0-9_-]{0,30}$/;
const file = () => path.join(config.home(), 'mcp.json');

function read() {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')) || {}; } catch { return {}; }
}

function write(d) {
  fs.mkdirSync(config.home(), { recursive: true, mode: 0o700 });
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 1) + '\n', { mode: 0o600 });
  try { fs.chmodSync(tmp, 0o600); } catch { /* Windows */ }
  fs.renameSync(tmp, file());
}

/** Add a server: {command, args, env} or {url, headers}. */
function add(name, spec) {
  if (!NAME_OK.test(name)) throw new Error('A short name: small letters, numbers, - and _ (like files or github).');
  if (!spec.command && !/^https?:\/\//.test(spec.url || '')) throw new Error('Give a command (after --) or an https:// address.');
  if (spec.url && !/^https:\/\//.test(spec.url) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(spec.url)) {
    throw new Error('An address on the web has to be https:// (http:// only on this computer).');
  }
  const d = read();
  d.servers = { ...(d.servers || {}), [name]: spec };
  write(d);
}

function remove(name) {
  const d = read();
  if (!d.servers || !d.servers[name]) return false;
  delete d.servers[name];
  d.allow = (d.allow || []).filter((t) => !t.startsWith(name + '__'));
  write(d);
  return true;
}

function allowAlways(tool) {
  const d = read();
  d.allow = [...new Set([...(d.allow || []), tool])];
  write(d);
}

/**
 * How to start a connector's command. On Windows, a program given by its full
 * path (node.exe, python.exe) starts directly, so a space in the path (C:\Program
 * Files) is fine. A plain name (npx, uvx) or a .cmd goes through cmd.exe, which
 * is what finds npx.cmd, with every part quoted. → [command, args, shell]
 */
function launchable(command, args, platform = process.platform) {
  if (platform !== 'win32') return [command, args, false];
  const direct = /[\\/]/.test(command) && !/\.(cmd|bat)$/i.test(command);
  if (direct) return [command, args, false];
  const q = (x) => { const v = String(x); return v && !/[\s"&|<>^%()]/.test(v) ? v : '"' + v.replace(/"/g, '""') + '"'; };
  return [[command, ...args].map(q).join(' '), [], true];
}

// ── talking to a server (JSON-RPC 2.0) ──────────────────────────────────────────────────────────────────────────
class StdioServer {
  constructor(name, spec) {
    this.name = name;
    const [cmd, args, shell] = launchable(spec.command, spec.args || []);
    this.proc = spawn(cmd, args, { env: { ...process.env, ...(spec.env || {}) }, stdio: ['pipe', 'pipe', 'pipe'], shell, windowsHide: true });
    this.waiting = new Map();
    this.buf = '';
    this.err = '';
    this.proc.stdout.on('data', (b) => this._data(b));
    this.proc.stderr.on('data', (b) => { this.err = (this.err + b).slice(-2000); });
    this.proc.on('error', (e) => this._fail(new Error(name + ': ' + e.message)));
    this.proc.on('exit', (code) => this._fail(new Error(name + ' stopped (' + code + ')' + (this.err ? ': ' + this.err.trim().split('\n').pop() : ''))));
  }

  _data(b) {
    this.buf += b.toString('utf8');
    let i;
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const ln = this.buf.slice(0, i).trim();
      this.buf = this.buf.slice(i + 1);
      if (!ln) continue;
      let m;
      try { m = JSON.parse(ln); } catch { continue; }               // (a server that also prints other things)
      const w = m.id !== undefined && this.waiting.get(m.id);
      if (w) { this.waiting.delete(m.id); m.error ? w.reject(new Error(this.name + ': ' + (m.error.message || 'error'))) : w.resolve(m.result); }
    }
  }

  _fail(e) { for (const w of this.waiting.values()) w.reject(e); this.waiting.clear(); this.dead = e; }

  send(msg) {
    if (this.dead) return Promise.reject(this.dead);
    this.proc.stdin.write(JSON.stringify(msg) + '\n');
    if (msg.id === undefined) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { if (this.waiting.delete(msg.id)) reject(new Error(this.name + ': no answer in time')); }, 120000);
      t.unref();                                             // (a finished request never keeps Helios open)
      this.waiting.set(msg.id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
    });
  }

  close() { try { this.proc.kill(); } catch { /* gone */ } }
}

class HttpServer {
  constructor(name, spec) { this.name = name; this.url = spec.url; this.headers = spec.headers || {}; this.session = null; }

  async send(msg) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': PROTOCOL,
      ...this.headers };
    if (this.session) headers['Mcp-Session-Id'] = this.session;
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 120000);
    let res;
    try {
      res = await fetch(this.url, { method: 'POST', headers, body: JSON.stringify(msg), signal: ac.signal });
    } catch (e) {
      throw new Error(this.name + ': couldn\'t reach ' + new URL(this.url).host + ' (' + (e.cause && e.cause.code || e.message) + ')');
    } finally { clearTimeout(t); }
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.session = sid;
    if (res.status === 401 || res.status === 403) throw new Error(this.name + ' said no (' + res.status + '): its key or sign-in');
    if (msg.id === undefined) return undefined;
    if (!res.ok) throw new Error(this.name + ' said ' + res.status);
    const text = await res.text();
    const type = res.headers.get('content-type') || '';
    const msgs = type.includes('text/event-stream')
      ? text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return null; } })
      : [JSON.parse(text || '{}')];
    const m = msgs.find((x) => x && x.id === msg.id);
    if (!m) throw new Error(this.name + ': no answer to that');
    if (m.error) throw new Error(this.name + ': ' + (m.error.message || 'error'));
    return m.result;
  }

  close() {}
}

// ── the connectors, ready to use ────────────────────────────────────────────────────────────────────────────────
class Connectors {
  constructor() { this.servers = {}; this.tools = []; this.byName = {}; this.problems = []; this._id = 1; }

  async start(only) {
    const d = read();
    for (const [name, spec] of Object.entries(d.servers || {})) {
      if (only && !only.includes(name)) continue;
      const s = spec.url ? new HttpServer(name, spec) : new StdioServer(name, spec);
      try {
        await s.send({ jsonrpc: '2.0', id: this._id++, method: 'initialize',
          params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'helios', version: require('../package.json').version } } });
        await s.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
        let cursor, n = 0;
        do {
          const r = await s.send({ jsonrpc: '2.0', id: this._id++, method: 'tools/list', params: cursor ? { cursor } : {} });
          for (const t of r.tools || []) {
            const full = (name + '__' + String(t.name).replace(/[^A-Za-z0-9_-]/g, '_')).slice(0, 64);
            this.byName[full] = { server: name, tool: t.name, readOnly: !!(t.annotations && t.annotations.readOnlyHint) };
            this.tools.push({ type: 'function', function: { name: full, description: String(t.description || t.title || t.name).slice(0, 1024),
              parameters: t.inputSchema && t.inputSchema.type === 'object' ? t.inputSchema : { type: 'object', properties: {} } } });
          }
          cursor = r.nextCursor;
        } while (cursor && ++n < 20);
        this.servers[name] = s;
      } catch (e) {
        this.problems.push(e.message);
        s.close();
      }
    }
    return this;
  }

  has(name) { return !!this.byName[name]; }

  /** Run a tool. ask(question) -> 'yes' | 'no' | 'always' decides any tool that might change something. */
  async call(name, args, ask) {
    const t = this.byName[name];
    if (!t) return 'error: no tool called ' + name;
    const allowed = t.readOnly || (read().allow || []).includes(name);
    if (!allowed) {
      const said = ask ? await ask(name, args) : 'no';
      if (said === 'always') allowAlways(name);
      else if (said !== 'yes') return 'the person said no: not done';
    }
    try {
      const r = await this.servers[t.server].send({ jsonrpc: '2.0', id: this._id++, method: 'tools/call', params: { name: t.tool, arguments: args || {} } });
      const parts = (r && r.content) || [];
      let text = parts.map((p) => p.type === 'text' ? p.text : p.type === 'resource' && p.resource && p.resource.text ? p.resource.text
        : '[' + p.type + ']').join('\n');
      if (!text && r && r.structuredContent) text = JSON.stringify(r.structuredContent);
      text = text.length > 60000 ? text.slice(0, 60000) + '\n… (cut: ' + text.length + ' characters in all)' : text;
      return (r && r.isError ? 'error: ' : '') + (text || '(nothing)');
    } catch (e) {
      return 'error: ' + e.message;
    }
  }

  close() { for (const s of Object.values(this.servers)) s.close(); }
}

module.exports = { launchable, Connectors, add, remove, read, allowAlways, file, PROTOCOL };
