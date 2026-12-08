'use strict';
// Helios, the agent: you talk to Phaethon-Nyx, and when it needs another model it calls one of its tools (Kepler's
// exact calculator, Orion's planner, Hermes's pilots, Kepler's portfolio...). Helios runs each call on your hyperion
// endpoint, with the files it names from this folder, and hands back the answer. Every call is shown to you.

const api = require('./api');
const { filesFor } = require('./files');

const ROUNDS = 8;
const _kit = {};

/** Phaethon's system message and tools, as the line's API serves them (the same ones Phaethon learned with). */
async function kit(cfg, line) {
  if (!_kit[line]) _kit[line] = await api.run(cfg.endpoints.hyperion, cfg.key, { do: 'tools', line });
  return _kit[line];
}

/** One turn: `history` is the conversation so far ({role, content} and tool turns), changed in place. Returns the
 * reply's text. onTool(name, args, answer) is told about each tool call as it happens. */
async function turn(cfg, history, text, { line = cfg.line, think = false, onTool = () => {}, root = process.cwd() } = {}) {
  if (!cfg.endpoints.phaethon) throw new api.HeliosError('Talking to Helios needs Phaethon-Nyx on RunPod. Set it up once with: helios setup');
  const tools = cfg.endpoints.hyperion ? await kit(cfg, line) : null;
  history.push({ role: 'user', content: text });
  const system = { role: 'system', content: tools ? tools.system : 'You are Phaethon. Keep answers short unless asked for more.' };
  for (let round = 0; round < ROUNDS; round++) {
    const msg = await api.chat(cfg.endpoints.phaethon, cfg.key, [system, ...history], { tools: tools && tools.tools, think });
    const calls = msg.tool_calls || [];
    history.push(calls.length ? { role: 'assistant', content: msg.content || '', tool_calls: calls } : { role: 'assistant', content: msg.content });
    if (!calls.length) return msg.content;
    for (const c of calls) {
      const name = c.function && c.function.name;
      let args = {};
      try { args = typeof c.function.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function.arguments || {}); } catch { /* answered below */ }
      let answer;
      try {
        const f = filesFor(name, args, root);
        const r = await api.run(cfg.endpoints.hyperion, cfg.key, { do: 'tool', line, name, args: f.args, files: f.files });
        answer = r.text;
      } catch (e) {
        answer = 'error: ' + e.message;
      }
      onTool(name, args, answer);
      history.push({ role: 'tool', tool_call_id: c.id, name, content: answer });
    }
  }
  return '(Phaethon kept calling tools without answering. Try asking more simply.)';
}

module.exports = { turn, kit, ROUNDS };
