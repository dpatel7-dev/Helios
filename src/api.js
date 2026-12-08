'use strict';
// Talking to the models: RunPod's API (your hyperion endpoint for Kepler, Hermes, Orion and the sim; vLLM endpoints
// for Phaethon-Nyx and Phaethon-Code-Nyx), and, with no setup at all, the website's live demos (Primal only).

let API = process.env.HELIOS_API || 'https://api.runpod.ai/v2/%s';     // (HELIOS_API: somewhere else that answers like RunPod)
const setApi = (url) => { API = url; };            // (the tests point it at a pretend RunPod)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class HeliosError extends Error {}

async function request(url, { method = 'GET', key, body, timeout = 120000 } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  const headers = { Accept: 'application/json' };
  if (key) headers.Authorization = 'Bearer ' + key;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ac.signal });
  } catch (e) {
    throw new HeliosError(e.name === 'AbortError' ? 'no answer in time from ' + new URL(url).host : "couldn't reach " + new URL(url).host + ' (' + (e.cause && e.cause.code || e.message) + ')');
  } finally { clearTimeout(t); }
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text.slice(0, 200) }; }
  if (res.status === 401 || res.status === 403) throw new HeliosError('RunPod refused the API key (' + res.status + '). Check it with: helios setup');
  if (res.status === 404 && /runpod/.test(url)) throw new HeliosError("RunPod doesn't know that endpoint. Check its ID with: helios setup");
  if (!res.ok) throw new HeliosError((data && (data.error || data.message)) || 'the server said ' + res.status);
  return data;
}

/** One request to a RunPod endpoint ({do: ...}): waits for the answer, asking again while it's still working. */
async function run(endpoint, key, input, { timeout = 600000, onWait } = {}) {
  if (!endpoint) throw new HeliosError('No hyperion endpoint yet. Run: helios setup');
  if (!key) throw new HeliosError('No RunPod API key yet. Run: helios setup');
  const base = API.replace('%s', endpoint);
  const start = Date.now();
  let r = await request(base + '/runsync', { method: 'POST', key, body: { input }, timeout: 120000 });
  while (['IN_QUEUE', 'IN_PROGRESS'].includes(r.status)) {
    if (Date.now() - start > timeout) throw new HeliosError('it took too long (over ' + Math.round(timeout / 60000) + ' minutes)');
    if (onWait) onWait(r.status, Date.now() - start);
    await sleep(Math.min(5000, 500 + (Date.now() - start) / 10));
    r = await request(base + '/status/' + r.id, { key });
  }
  if (r.status && r.status !== 'COMPLETED') throw new HeliosError('RunPod: ' + r.status + (r.error ? ' (' + String(r.error).slice(0, 300) + ')' : ''));
  const out = r.output !== undefined ? r.output : r;
  if (out && out.error) throw new HeliosError(out.error);
  return out;
}

/** A vLLM endpoint's OpenAI-style address. */
const openaiUrl = (endpoint) => API.replace('%s', endpoint) + '/openai/v1';

const _models = {};
/** The model to ask on a vLLM endpoint: the one whose name starts with `prefer` (phaethon-nyx, phaethon-code), else the first. */
async function modelOf(endpoint, key, prefer) {
  const k = endpoint + '|' + prefer;
  if (!_models[k]) {
    const d = await request(openaiUrl(endpoint) + '/models', { key, timeout: 300000 });
    const ids = (d.data || []).map((m) => m.id);
    _models[k] = ids.find((i) => String(i).startsWith(prefer)) || ids[0];
    if (!_models[k]) throw new HeliosError('that endpoint has no model on it yet');
  }
  return _models[k];
}

/** Phaethon (or Phaethon Code): the reply message {role, content, tool_calls?}. */
async function chat(endpoint, key, messages, { tools, prefer = 'phaethon', think = false, most = 1500 } = {}) {
  if (!endpoint) throw new HeliosError('No Phaethon endpoint yet. Run: helios setup');
  if (!key) throw new HeliosError('No RunPod API key yet. Run: helios setup');
  const model = await modelOf(endpoint, key, prefer);
  const body = { model, messages, max_tokens: most, chat_template_kwargs: { enable_thinking: !!think } };
  if (tools && tools.length) Object.assign(body, { tools, tool_choice: 'auto' });
  const d = await request(openaiUrl(endpoint) + '/chat/completions', { method: 'POST', key, body, timeout: 600000 });
  const msg = (d.choices && d.choices[0] && d.choices[0].message) || {};
  msg.content = String(msg.content || '').replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
  return msg;
}

/** The website's live demos (Primal, no key needed, a few an hour): hermes, orion, kepler, sim. */
async function site(base, kind, body) {
  return request(base + '/hyperion/models/api/' + kind, { method: kind === 'catalogue' ? 'GET' : 'POST', body: kind === 'catalogue' ? undefined : body, timeout: 120000 });
}

module.exports = { run, chat, site, request, openaiUrl, setApi, HeliosError };
