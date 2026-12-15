'use strict';
// What you link yourself (Kepler Trader's broker, Hermes Home's house): kept on this computer, practice money
// unless the owner turns live on, orders inside the limits and asked for every time.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.HELIOS_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'helios-links-'));
const links = require('../src/links');

const KEY = 'PKTESTKEY1234567890A', SECRET = 'secretsecretsecretsecret123';

function fakeFetch(answers) {
  const sent = [];
  const f = async (url, opts = {}) => {
    sent.push({ url, method: opts.method || 'GET', headers: opts.headers || {}, body: opts.body ? JSON.parse(opts.body) : null });
    const key = Object.keys(answers).find((k) => url.includes(k));
    const [status, body] = key ? answers[key] : [404, { message: 'not found' }];
    return { ok: status < 300, status, text: async () => JSON.stringify(body) };
  };
  f.sent = sent;
  return f;
}

const ACCOUNT = ['/v2/account', [200, { cash: '1000', buying_power: '1000', portfolio_value: '1000', equity: '1000', last_equity: '1000' }]];
const QUOTE = ['/quotes/latest', [200, { quote: { ap: 101, bp: 99, t: '2026-12-15T15:00:00Z' } }]];

test('linking keeps the keys on this computer, readable only by you, and shows nobody the keys', () => {
  assert.throws(() => links.link('alpaca', { key: 'short', secret: SECRET }), /API key ID/);
  links.link('alpaca', { key: KEY, secret: SECRET });
  const st = fs.statSync(links.file());
  if (process.platform !== 'win32') assert.strictEqual(st.mode & 0o777, 0o600);
  const v = JSON.stringify(links.view());
  assert.doesNotMatch(v, new RegExp(KEY + '|' + SECRET));
  assert.match(v, /practice money/);
  assert.deepStrictEqual(links.tools().map((t) => t.function.name), ['alpaca__account', 'alpaca__quote', 'alpaca__order']);
  assert.strictEqual(links.info().alpaca__order.noAlways, true);
  assert.strictEqual(links.info().alpaca__quote.readOnly, true);
});

test('practice money unless turned on, and orders only with a yes and inside the limits', async () => {
  links.link('alpaca', { key: KEY, secret: SECRET });
  const f = fakeFetch(Object.fromEntries([ACCOUNT, QUOTE, ['/v2/orders', [200, { id: 'o1', status: 'accepted' }]]]));
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'buy', notional: 50 }, { fetchImpl: f }), /hasn't said yes/);
  assert.strictEqual(f.sent.length, 0);
  const said = await links.call('alpaca__order', { symbol: 'spy', side: 'buy', notional: 50 }, { approved: true, fetchImpl: f });
  assert.match(said, /practice money/);
  const order = f.sent.find((x) => x.url.endsWith('/v2/orders'));
  assert.ok(order.url.startsWith('https://paper-api.alpaca.markets'));
  assert.deepStrictEqual(order.body, { symbol: 'SPY', side: 'buy', type: 'market', time_in_force: 'day', notional: '50' });
  assert.strictEqual(order.headers['APCA-API-KEY-ID'], KEY);
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'buy', notional: 900 }, { approved: true, fetchImpl: f }), /more than the limit of \$500\.00 an order/);
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'buy', qty: 10 }, { approved: true, fetchImpl: f }), /more than the limit/);   // (10 × ~$100)
  links.setAlpaca({ per_day: 60 });
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'buy', notional: 20 }, { approved: true, fetchImpl: f }), /a day/);
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'hold', notional: 5 }, { approved: true, fetchImpl: f }), /buy or sell/);
  assert.match(await links.call('alpaca__order', { symbol: '../x', side: 'buy', notional: 5 }, { approved: true, fetchImpl: f }), /symbol/);
  links.setAlpaca({ live: true, per_day: 2000 });
  const g = fakeFetch(Object.fromEntries([ACCOUNT, QUOTE, ['/v2/orders', [200, { id: 'o2', status: 'accepted' }]]]));
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'sell', qty: 1 }, { approved: true, fetchImpl: g }), /REAL money/);
  assert.ok(g.sent.find((x) => x.url.endsWith('/v2/orders')).url.startsWith('https://api.alpaca.markets'));
  links.setAlpaca({ live: false });
});

test('a bad day stops it, and a turned-down key says so', async () => {
  links.link('alpaca', { key: KEY, secret: SECRET });
  const down = fakeFetch({ '/v2/account': [200, { equity: '700', last_equity: '1000' }] });
  assert.match(await links.call('alpaca__order', { symbol: 'SPY', side: 'buy', notional: 10 }, { approved: true, fetchImpl: down }), /past the stop/);
  const bad = fakeFetch({ '/v2/account': [401, { message: 'unauthorized' }] });
  assert.match(await links.call('alpaca__account', {}, { fetchImpl: bad }), /error: Alpaca: it turned the key down/);
  const quote = await links.call('alpaca__quote', { symbol: 'AAPL' }, { fetchImpl: fakeFetch(Object.fromEntries([QUOTE])) });
  assert.match(quote, /AAPL: about \$100\.00/);
});

test('Home Assistant: reading straight away, changing only with a yes', async () => {
  assert.throws(() => links.link('home_assistant', { url: 'ftp://x', token: 'x'.repeat(30) }), /http/);
  links.link('home_assistant', { url: 'http://homeassistant.local:8123/lovelace', token: 'tok'.repeat(10) });
  const f = fakeFetch({ '/api/states': [200, [{ entity_id: 'light.kitchen', state: 'on', attributes: { friendly_name: 'Kitchen' } },
    { entity_id: 'climate.hall', state: 'heat', attributes: { temperature: 20 } }]], '/api/services/light/turn_off': [200, []] });
  assert.match(await links.call('home_assistant__states', { domain: 'light' }, { fetchImpl: f }), /^light\.kitchen: on \(Kitchen\)$/);
  assert.strictEqual(f.sent[0].url, 'http://homeassistant.local:8123/api/states');
  assert.match(await links.call('home_assistant__service', { domain: 'light', service: 'turn_off', entity_id: 'light.kitchen' }, { fetchImpl: f }), /hasn't said yes/);
  assert.match(await links.call('home_assistant__service', { domain: 'light', service: 'turn_off', entity_id: 'light.kitchen' }, { approved: true, fetchImpl: f }), /^Done/);
  assert.deepStrictEqual(f.sent.pop().body, { entity_id: 'light.kitchen' });
  assert.match(await links.call('home_assistant__service', { domain: 'light/../x', service: 'on', entity_id: 'light.k' }, { approved: true, fetchImpl: f }), /domain and service/);
  assert.ok(links.unlink('home_assistant'));
  assert.match(await links.call('home_assistant__states', {}, { fetchImpl: f }), /isn't linked/);
});

test('the app never offers "always allow" for an order', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.match(app, /noAlways \? null/);
  assert.match(app, /said === 'always' && !info\.noAlways/);
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
  assert.match(server, /ownLinks\.needsYes\(b\.name\) && b\.approved !== true/);
});
