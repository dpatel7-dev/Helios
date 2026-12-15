'use strict';
// What you link yourself, kept on this computer only (never on the website, Hugging Face or in a chat):
//
//   alpaca          Kepler Trader's broker (alpaca.markets): your API key ID and secret. Practice money (paper trading)
//                   unless the account's owner turns live trading on (helios link alpaca --live), with limits: the
//                   most for one order, the most a day, and a day's loss that stops it.
//   home_assistant  Hermes Home's house: your Home Assistant's address and a long-lived access token.
//
// The model sees them as connector tools (alpaca__account, alpaca__quote, alpaca__order, home_assistant__states,
// home_assistant__service). Reading runs straight away; anything that changes something (an order, switching a
// light) asks you first, every time: an order can never be "always allowed".

const fs = require('fs');
const path = require('path');
const config = require('./config');

const file = () => path.join(config.home(), 'links.json');
const LIMITS = { per_order: 500, per_day: 2000, loss_stop: 200 };      // (dollars; the defaults until you change them)
const PAPER = 'https://paper-api.alpaca.markets';
const LIVE = 'https://api.alpaca.markets';
const DATA = 'https://data.alpaca.markets';
const SYMBOL = /^[A-Z][A-Z0-9.]{0,9}$/;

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

function link(name, spec) {
  const d = read();
  if (name === 'alpaca') {
    if (!/^[A-Z0-9]{16,32}$/.test(String(spec.key || ''))) throw new Error('That doesn\'t look like an Alpaca API key ID.');
    if (String(spec.secret || '').length < 20) throw new Error('That doesn\'t look like an Alpaca secret key.');
    d.alpaca = { key: spec.key, secret: spec.secret, live: false, limits: Object.assign({}, LIMITS, (d.alpaca && d.alpaca.limits) || {}), spent: {} };
  } else if (name === 'home_assistant') {
    let u;
    try { u = new URL(String(spec.url || '')); } catch { throw new Error('The address should look like http://homeassistant.local:8123'); }
    if (!/^https?:$/.test(u.protocol)) throw new Error('The address should start with http:// or https://');
    if (String(spec.token || '').length < 20) throw new Error('That doesn\'t look like a Home Assistant access token.');
    d.home_assistant = { url: u.origin, token: spec.token };
  } else throw new Error('You can link: alpaca, home_assistant.');
  write(d);
}

function unlink(name) {
  const d = read();
  if (!d[name]) return false;
  delete d[name];
  write(d);
  return true;
}

/** Live trading, only by the account's owner, and limits (dollars). */
function setAlpaca(change) {
  const d = read();
  if (!d.alpaca) throw new Error('Alpaca isn\'t linked: helios link alpaca');
  if (change.live !== undefined) d.alpaca.live = !!change.live;
  for (const k of Object.keys(LIMITS)) {
    if (change[k] !== undefined) {
      const v = Number(change[k]);
      if (!(v > 0 && v <= 100000)) throw new Error(k + ': a number of dollars, more than 0');
      d.alpaca.limits[k] = v;
    }
  }
  write(d);
  return d.alpaca;
}

/** What's linked, for people (never the keys). */
function view() {
  const d = read();
  const out = {};
  if (d.alpaca) out.alpaca = { money: d.alpaca.live ? 'real money' : 'practice money', limits: d.alpaca.limits };
  if (d.home_assistant) out.home_assistant = { at: d.home_assistant.url };
  return out;
}

const fn = (name, description, properties = {}, required = []) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } });
const S = { type: 'string' };
const N = { type: 'number' };
const SPECS = {
  alpaca__account: { readOnly: true, spec: fn('alpaca__account', 'The linked broker account (Alpaca): cash, buying power, value, and each position held. Says whether it is practice money or real.') },
  alpaca__quote: { readOnly: true, spec: fn('alpaca__quote', 'The latest price for a US stock or fund symbol, from Alpaca.', { symbol: S }, ['symbol']) },
  alpaca__order: { readOnly: false, noAlways: true, spec: fn('alpaca__order', 'Buy or sell at the market price, within the person\'s limits. Give the symbol, buy or sell, and either dollars (notional) or a number of shares (qty). The person is asked first, every time.', { symbol: S, side: { type: 'string', enum: ['buy', 'sell'] }, notional: N, qty: N }, ['symbol', 'side']) },
  home_assistant__states: { readOnly: true, spec: fn('home_assistant__states', 'The home\'s devices and their states (lights, heating, sensors) from Home Assistant. Optionally only one kind, like "light" or "climate".', { domain: S }) },
  home_assistant__service: { readOnly: false, spec: fn('home_assistant__service', 'Do something in the home through Home Assistant, like {"domain": "light", "service": "turn_off", "entity_id": "light.kitchen"} or set a thermostat (climate, set_temperature, with temperature). The person is asked first.', { domain: S, service: S, entity_id: S, temperature: N, brightness_pct: N }, ['domain', 'service', 'entity_id']) },
};

function tools() {
  const d = read();
  const out = [];
  for (const [name, t] of Object.entries(SPECS)) if (d[name.split('__')[0]]) out.push(t.spec);
  return out;
}

function info() {
  const out = {};
  for (const t of tools()) {
    const s = SPECS[t.function.name];
    out[t.function.name] = { readOnly: s.readOnly, allowed: false, noAlways: !s.readOnly };
  }
  return out;
}

const has = (name) => !!SPECS[name] && !!read()[name.split('__')[0]];
const needsYes = (name) => !!SPECS[name] && !SPECS[name].readOnly;

async function getJson(fetchImpl, url, opts) {
  const r = await fetchImpl(url, opts);
  const text = await r.text();
  let j = null;
  try { j = JSON.parse(text); } catch { /* not JSON */ }
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new Error('it turned the key down (link it again: helios link …)');
    throw new Error('it answered ' + r.status + (j && j.message ? ': ' + j.message : ''));
  }
  return j;
}

const today = () => new Date().toISOString().slice(0, 10);
const money = (x) => '$' + Number(x || 0).toFixed(2);

async function alpaca(name, args, d, fetchImpl) {
  const a = d.alpaca;
  const base = a.live ? LIVE : PAPER;
  const headers = { 'APCA-API-KEY-ID': a.key, 'APCA-API-SECRET-KEY': a.secret, 'Content-Type': 'application/json' };
  const kind = a.live ? 'REAL money' : 'practice money (paper trading)';
  if (name === 'alpaca__account') {
    const acct = await getJson(fetchImpl, base + '/v2/account', { headers });
    const pos = await getJson(fetchImpl, base + '/v2/positions', { headers });
    const lines = ['Account: ' + kind, 'Cash ' + money(acct.cash) + ', buying power ' + money(acct.buying_power) + ', value ' + money(acct.portfolio_value),
      'Today: ' + money(Number(acct.equity) - Number(acct.last_equity)) + ' (limits: ' + money(a.limits.per_order) + ' an order, ' + money(a.limits.per_day) + ' a day, stop after losing ' + money(a.limits.loss_stop) + ' in a day)'];
    lines.push((pos || []).length ? 'Positions:' : 'No positions.');
    for (const p of pos || []) lines.push('  ' + p.symbol + ': ' + p.qty + ' shares, worth ' + money(p.market_value) + ' (' + money(p.unrealized_pl) + ')');
    return lines.join('\n');
  }
  const symbol = String(args.symbol || '').trim().toUpperCase();
  if (!SYMBOL.test(symbol)) throw new Error('symbol: a stock or fund symbol, like AAPL or SPY');
  const quote = async () => {
    const q = await getJson(fetchImpl, DATA + '/v2/stocks/' + encodeURIComponent(symbol) + '/quotes/latest', { headers });
    const x = (q && q.quote) || {};
    const price = Number(x.ap) > 0 && Number(x.bp) > 0 ? (Number(x.ap) + Number(x.bp)) / 2 : Number(x.ap || x.bp || 0);
    if (!(price > 0)) throw new Error('no price for ' + symbol + ' right now');
    return { price, at: x.t };
  };
  if (name === 'alpaca__quote') {
    const q = await quote();
    return symbol + ': about ' + money(q.price) + ' a share' + (q.at ? ' (at ' + q.at + ')' : '');
  }
  // an order: within the limits, counted per day
  const side = args.side === 'sell' ? 'sell' : args.side === 'buy' ? 'buy' : null;
  if (!side) throw new Error('side: buy or sell');
  const notional = args.notional != null ? Number(args.notional) : null;
  const qty = args.qty != null ? Number(args.qty) : null;
  if (!((notional > 0) !== (qty > 0))) throw new Error('give either notional (dollars) or qty (shares), more than 0');
  const acct = await getJson(fetchImpl, base + '/v2/account', { headers });
  const lost = Number(acct.last_equity) - Number(acct.equity);
  if (lost >= a.limits.loss_stop) return 'Not done: the account is down ' + money(lost) + ' today, past the stop of ' + money(a.limits.loss_stop) + '. No more orders today.';
  const cost = notional || qty * (await quote()).price;
  if (cost > a.limits.per_order) return 'Not done: about ' + money(cost) + ' is more than the limit of ' + money(a.limits.per_order) + ' an order.';
  const spent = (a.spent && a.spent[today()]) || 0;
  if (spent + cost > a.limits.per_day) return 'Not done: that would make ' + money(spent + cost) + ' today, more than the limit of ' + money(a.limits.per_day) + ' a day.';
  const body = { symbol, side, type: 'market', time_in_force: 'day' };
  if (notional) body.notional = String(Math.round(notional * 100) / 100); else body.qty = String(qty);
  const o = await getJson(fetchImpl, base + '/v2/orders', { method: 'POST', headers, body: JSON.stringify(body) });
  const fresh = read();
  if (fresh.alpaca) {
    fresh.alpaca.spent = { [today()]: spent + cost };                  // (only today's is kept)
    write(fresh);
  }
  return 'Sent with ' + kind + ': ' + side + ' ' + (notional ? money(notional) + ' of ' : qty + ' shares of ') + symbol + ' at the market price. Order ' + o.id + ', ' + o.status + '.';
}

async function home(name, args, d, fetchImpl) {
  const h = d.home_assistant;
  const headers = { Authorization: 'Bearer ' + h.token, 'Content-Type': 'application/json' };
  if (name === 'home_assistant__states') {
    const all = await getJson(fetchImpl, h.url + '/api/states', { headers });
    const dom = String(args.domain || '').trim();
    const pick = (all || []).filter((s) => !dom || String(s.entity_id).startsWith(dom + '.')).slice(0, 200);
    if (!pick.length) return dom ? 'Nothing called ' + dom + '.* here.' : 'No devices.';
    return pick.map((s) => s.entity_id + ': ' + s.state + (s.attributes && s.attributes.friendly_name ? ' (' + s.attributes.friendly_name + ')' : '')
      + (s.attributes && s.attributes.temperature != null ? ', set to ' + s.attributes.temperature : '')).join('\n');
  }
  const domain = String(args.domain || ''), service = String(args.service || ''), entity = String(args.entity_id || '');
  if (!/^[a-z_]+$/.test(domain) || !/^[a-z_]+$/.test(service)) throw new Error('domain and service: like light and turn_off');
  if (!/^[a-z_]+\.[a-z0-9_]+$/.test(entity)) throw new Error('entity_id: like light.kitchen');
  const body = { entity_id: entity };
  for (const k of ['temperature', 'brightness_pct']) if (args[k] != null) body[k] = Number(args[k]);
  await getJson(fetchImpl, h.url + '/api/services/' + domain + '/' + service, { method: 'POST', headers, body: JSON.stringify(body) });
  return 'Done: ' + domain + '.' + service + ' on ' + entity + '.';
}

/** Run one. approved: the person said yes to this one (needed for anything that changes something). */
async function call(name, args, { approved = false, fetchImpl = globalThis.fetch } = {}) {
  if (!SPECS[name]) return 'error: no tool called ' + name;
  const d = read();
  const which = name.split('__')[0];
  if (!d[which]) return 'error: ' + which + ' isn\'t linked on this computer (helios link ' + which + ')';
  if (needsYes(name) && !approved) return 'the person hasn\'t said yes: not done';
  try {
    return which === 'alpaca' ? await alpaca(name, args || {}, d, fetchImpl) : await home(name, args || {}, d, fetchImpl);
  } catch (e) {
    return 'error: ' + (which === 'alpaca' ? 'Alpaca: ' : 'Home Assistant: ') + e.message;
  }
}

module.exports = { read, link, unlink, setAlpaca, view, tools, info, has, needsYes, call, LIMITS, file };
