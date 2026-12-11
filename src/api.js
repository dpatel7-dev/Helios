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

/** An OpenAI-style request to a vLLM endpoint, sent as a job (RunPod's vLLM worker takes {openai_route, openai_input}).
 *  A job waits through a wake-up; the direct route (/openai/v1/...) gives up after about 100 seconds while the
 *  model is still loading, which is how a first question after a quiet spell used to fail. */
async function openai(endpoint, key, route, input, { onWait } = {}) {
  const out = await run(endpoint, key, input === undefined ? { openai_route: route } : { openai_route: route, openai_input: input }, { timeout: 1500000, onWait });
  const d = Array.isArray(out) ? (out.find((x) => x && typeof x === 'object' && (x.choices || x.data || x.error)) || out[0] || {}) : (out || {});
  if (d && d.error) throw new HeliosError(typeof d.error === 'string' ? d.error : (d.error.message || 'the model said no'));
  return d;
}

const _models = {};
/** The model to ask on a vLLM endpoint: the one whose name starts with `prefer` (phaethon-nyx, phaethon-code), else the first. */
async function modelOf(endpoint, key, prefer) {
  const k = endpoint + '|' + prefer;
  if (!_models[k]) {
    let d;
    try { d = await openai(endpoint, key, '/v1/models'); } catch (e) { d = await request(openaiUrl(endpoint) + '/models', { key, timeout: 300000 }); }
    const ids = (d.data || []).map((m) => m.id);
    _models[k] = ids.find((i) => String(i).startsWith(prefer)) || ids[0];
    if (!_models[k]) throw new HeliosError('that endpoint has no model on it yet');
  }
  return _models[k];
}

/** Phaethon (or Phaethon Code): the reply message {role, content, tool_calls?}. */
async function chat(endpoint, key, messages, { tools, prefer = 'phaethon', think = false, most } = {}) {
  if (!endpoint) throw new HeliosError('No Phaethon endpoint yet. Run: helios setup');
  if (!key) throw new HeliosError('No RunPod API key yet. Run: helios setup');
  const model = await modelOf(endpoint, key, prefer);
  // thinking takes room: with 1,500 words it could think the whole time and never answer
  const body = { model, messages, max_tokens: most || (think ? 6144 : 1500), chat_template_kwargs: { enable_thinking: !!think } };
  if (tools && tools.length) Object.assign(body, { tools, tool_choice: 'auto' });
  const d = await openai(endpoint, key, '/v1/chat/completions', body);
  const choice = (d.choices && d.choices[0]) || {};
  const msg = choice.message || {};
  const thought = String(msg.reasoning || msg.reasoning_content || '').trim();
  msg.content = String(msg.content || '').replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
  if (!msg.content && !(msg.tool_calls && msg.tool_calls.length)) {
    if (think) return Object.assign(await chat(endpoint, key, messages, { tools, prefer, think: false }), { thought, retried: true });
    msg.empty = choice.finish_reason === 'length' ? 'it ran out of room before it wrote an answer' : 'it didn\'t write anything back';
  }
  if (thought) msg.thought = thought;
  return msg;
}

// ── Aegis: through the website's gateway, with your Aegis key ───────────────────────────────────────────────────
/** One request to the Aegis gateway. On demand: while a model wakes (503 + Retry-After) it waits and asks again. */
async function aegis(cfg, method, rest, body, { onWait, wait = 1500000, job = false } = {}) {
  if (!cfg.aegis) throw new HeliosError('No Aegis key yet. If you were given one: helios aegis');
  const url = cfg.site + (cfg.gatewayPath || '/aegis/v1/') + rest;
  const start = Date.now();
  for (;;) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 300000);
    let res;
    try {
      res = await fetch(url, { method, headers: { Authorization: 'Bearer ' + cfg.aegis, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body), signal: ac.signal });
    } catch (e) {
      throw new HeliosError(e.name === 'AbortError' ? 'no answer in time from Aegis' : "couldn't reach " + new URL(url).host);
    } finally { clearTimeout(t); }
    let data = {};
    try { data = JSON.parse(await res.text() || '{}'); } catch { /* below */ }
    if (res.status === 503 && data.warming && Date.now() - start < wait) {
      if (onWait) onWait('waking', Date.now() - start);
      await sleep(1000 * Math.min(60, Number(res.headers.get('retry-after')) || 30));
      continue;
    }
    if (res.status === 404 && job) throw Object.assign(new HeliosError('Aegis lost that answer'), { status: 404 });
    if (res.status === 404 && !cfg.gatewayPath) throw new HeliosError('Aegis doesn\'t know that key (or it was changed). Ask for a new one, then: helios aegis');
    if (res.status === 401 && cfg.gatewayPath) throw Object.assign(new HeliosError((data.error || 'The website didn\'t accept your Helios key.') + ' Then: helios login'), { status: 401 });
    if (!res.ok) throw Object.assign(new HeliosError(data.error || 'Aegis said ' + res.status), { status: res.status });
    return data;
  }
}

/** A Hyperion job on Aegis (Kepler-, Hermes- and Orion-Aegis): like run(), through the gateway. */
async function aegisRun(cfg, input, { onWait, timeout = 600000 } = {}) {
  const start = Date.now();
  let r = await aegis(cfg, 'POST', 'run', { input }, { onWait });
  while (['IN_QUEUE', 'IN_PROGRESS'].includes(r.status)) {
    if (Date.now() - start > timeout) throw new HeliosError('it took too long');
    if (onWait) onWait(r.status, Date.now() - start);
    await sleep(Math.min(5000, 500 + (Date.now() - start) / 10));
    r = await aegis(cfg, 'GET', 'status/' + r.id);
  }
  const out = r.output !== undefined ? r.output : r;
  if (out && out.error) throw new HeliosError(out.error);
  return out;
}

/**
 * Phaethon-Aegis (or Phaethon-Code-Aegis): the reply message.
 * Kimi K3 only runs while it's answering, so the gateway may hand back a job (202) instead of the answer: this checks
 * it until it's done. A job that failed or got lost is asked again from the start, once. quick: false asks for Kimi K3
 * itself, never the quick stand-in.
 */
async function aegisChat(cfg, messages, { tools, model = 'phaethon-aegis', most = 4096, onWait, quick, timeout = 1500000 } = {}) {
  const body = { model, messages, max_tokens: most };
  if (tools && tools.length) Object.assign(body, { tools, tool_choice: 'auto' });
  if (quick === false) body.quick = false;
  const start = Date.now();
  let again = 1, d;
  for (;;) {
    try {
      d = await aegis(cfg, 'POST', 'chat/completions', body, { onWait });
      while (d && d.object === 'chat.completion.job' && d.poll) {
        if (Date.now() - start > timeout) {
          throw new HeliosError('Kimi K3 still hasn\'t answered after ' + Math.round((Date.now() - start) / 60000) + ' minutes. Try again later.');
        }
        if (onWait) onWait(d.warming ? 'waking' : 'working', Date.now() - start);
        await sleep(1000 * Math.min(30, Math.max(1, Number(d.retry) || 10)));
        d = await aegis(cfg, 'GET', String(d.poll).replace(/^.*\/(aegis|helios)\/v1\//, ''), undefined, { onWait, job: true });
      }
      break;
    } catch (e) {
      if (again > 0 && (e.status === 502 || e.status === 404) && Date.now() - start < timeout) {
        again--;
        if (onWait) onWait('again', Date.now() - start);
        continue;
      }
      throw e;
    }
  }
  if (d.served_by && onWait) onWait('quick', d.served_by);
  const choice = (d.choices && d.choices[0]) || {};
  const msg = choice.message || {};
  const thought = String(msg.reasoning || msg.reasoning_content || '').trim();
  msg.content = String(msg.content || '').replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
  if (thought) msg.thought = thought;
  if (!msg.content && !(msg.tool_calls && msg.tool_calls.length)) {
    msg.empty = choice.finish_reason === 'length' ? 'it ran out of room before it wrote an answer' : 'it didn\'t write anything back';
  }
  return msg;
}

/** The website's live demos (Primal, no key needed, a few an hour): hermes, orion, kepler, sim. */
async function site(base, kind, body) {
  return request(base + '/hyperion/models/api/' + kind, { method: kind === 'catalogue' ? 'GET' : 'POST', body: kind === 'catalogue' ? undefined : body, timeout: 120000 });
}

/**
 * peachytime: wake your own endpoints before you need them (a session opens, so they load while you type). Each gets a
 * small job, {do: "peachytime", hold}: Hyperion's workers load at once and stay awake up to `hold` seconds, or until
 * they've answered you. (RunPod's own vLLM worker doesn't know it, but the job still starts a worker.) Doesn't wait.
 */
async function wake(cfg, which = ['hyperion', 'phaethon'], hold = 180) {
  const out = {};
  for (const w of which) {
    const ep = cfg.endpoints[w];
    if (!ep || !cfg.key) { out[w] = 'not set up'; continue; }
    try {
      const r = await request(API.replace('%s', ep) + '/run', { method: 'POST', key: cfg.key, timeout: 20000,
        body: { input: { do: 'peachytime', hold: w === 'hyperion' ? 0 : hold } } });
      out[w] = r.id ? 'waking' : 'not taken';
    } catch (e) { out[w] = e.message; }
  }
  return out;
}

/** peachytime on Aegis: the gateway wakes Kimi K3 (and the coder) ahead, once, minding the month's budget. */
async function aegisWake(cfg, model = 'all', hold = 180) {
  const d = await aegis(cfg, 'POST', 'peachytime', { model, hold }, { wait: 0 });
  return d.models || {};
}

/** The website's Helios gateway, with your Helios key: it answers the way the Aegis gateway does. */
/** The same gateway calls with a Helios key: to /helios/v1/ on the website the key is from (the main one, or the backup). */
const viaKey = (cfg) => ({ ...cfg, site: cfg.heliosSite || cfg.site, aegis: cfg.helios, gatewayPath: '/helios/v1/' });

module.exports = { run, chat, openai, site, request, openaiUrl, setApi, aegis, aegisRun, aegisChat, wake, aegisWake, viaKey, HeliosError };
