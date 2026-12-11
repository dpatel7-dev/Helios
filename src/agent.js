'use strict';
// Helios, the agent: you talk to Phaethon, and when it needs another model it calls one of its tools (Kepler's
// exact calculator, Orion's planner, Hermes's pilots, Kepler's portfolio...). Helios runs each call on your hyperion
// endpoint (or, on the Aegis line, through the Aegis gateway), with the files it names from this folder, and hands
// back the answer. Your connectors (MCP servers: helios mcp add) are its tools too, and anything that would change
// something asks you first. Every call is shown to you.

const api = require('./api');
const { filesFor } = require('./files');

const ROUNDS = 8;
const AEGIS_ROUNDS = 24;                 // (an agent with connectors does longer jobs)
const _kit = {};

/** Phaethon's system message and tools, as the line's API serves them (the same ones Phaethon learned with). */
async function kit(cfg, line, onWait, key = false) {
  const k = (key ? 'key:' : '') + line;
  if (!_kit[k]) {
    _kit[k] = line === 'aegis' || key
      ? await api.aegisRun(cfg, { do: 'tools', line }, { onWait })
      : await api.run(cfg.endpoints.hyperion, cfg.key, { do: 'tools', line });
  }
  return _kit[k];
}

/** One turn: `history` is the conversation so far ({role, content} and tool turns), changed in place. Returns the
 * reply's text. onTool(name, args, answer) is told about each tool call as it happens; connectors (a Connectors
 * from mcp.js) adds the person's own tools; ask(name, args) -> 'yes' | 'no' | 'always' decides any that change things. */
async function turn(cfg, history, text, { line = cfg.line, think = false, onTool = () => {}, root = process.cwd(), connectors = null,
  ask = null, onWait = null, model = 'phaethon-aegis' } = {}) {
  let aegis = line === 'aegis';
  if (aegis && !cfg.aegis) throw new api.HeliosError('The Aegis line needs an Aegis key. If you were given one: helios aegis');
  const key = !aegis && !cfg.endpoints.phaethon && cfg.helios && line === 'nyx';    // (no RunPod of your own: the website's, with your Helios key)
  if (!aegis && !cfg.endpoints.phaethon && !key) {
    throw new api.HeliosError('Talking to Helios needs Phaethon-Nyx. Get a free key at the website\'s /helios/key, then: helios login  (or your own RunPod: helios setup)');
  }
  if (key) { cfg = api.viaKey(cfg); aegis = true; line = 'nyx'; if (model === 'phaethon-aegis') model = 'phaethon-nyx'; }
  const hyperion = aegis || cfg.endpoints.hyperion ? await kit(cfg, key ? 'nyx' : line, onWait, key) : null;
  const tools = [...((hyperion && hyperion.tools) || []), ...((connectors && connectors.tools) || [])];
  history.push({ role: 'user', content: text });
  const system = { role: 'system', content: hyperion ? hyperion.system : 'You are Phaethon. Keep answers short unless asked for more.' };
  const rounds = aegis && !key ? AEGIS_ROUNDS : ROUNDS;
  for (let round = 0; round < rounds; round++) {
    const msg = aegis
      ? await api.aegisChat(cfg, [system, ...history], { tools, model, onWait })
      : await api.chat(cfg.endpoints.phaethon, cfg.key, [system, ...history], { tools, think });
    const calls = msg.tool_calls || [];
    if (!calls.length && !msg.content) {        // never a blank reply
      history.pop();
      throw new api.HeliosError('Phaethon ' + (msg.empty || 'didn\'t write anything back') + '. Ask again, or more simply.');
    }
    history.push(calls.length ? { role: 'assistant', content: msg.content || '', tool_calls: calls } : { role: 'assistant', content: msg.content });
    if (!calls.length) return msg.content;
    for (const c of calls) {
      const name = c.function && c.function.name;
      let args = {};
      let bad = false;
      try { args = typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function.arguments || {}); } catch { bad = true; }
      let answer;
      if (bad) answer = 'error: the arguments weren\'t valid JSON; try again';
      else if (connectors && connectors.has(name)) answer = await connectors.call(name, args, ask);
      else {
        try {
          const f = filesFor(name, args, root);
          const input = { do: 'tool', line, name, args: f.args, files: f.files };
          const r = aegis ? await api.aegisRun(cfg, input, { onWait }) : await api.run(cfg.endpoints.hyperion, cfg.key, input);
          answer = r.text;
        } catch (e) {
          answer = 'error: ' + e.message;
        }
      }
      onTool(name, args, answer);
      history.push({ role: 'tool', tool_call_id: c.id, name, content: answer });
    }
  }
  return '(Phaethon kept calling tools without answering. Try asking more simply.)';
}

module.exports = { turn, kit, ROUNDS };
