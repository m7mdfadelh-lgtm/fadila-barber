const test = require('node:test');
const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Appointment = require('../models/Appointment');
const {Ledger, record, balance} = require('../services/ledger');
const {protect} = require('../middleware/authMiddleware');
const router = require('../routes/authRoutes');
const handler = require('../routes/customerBalance');
const customer = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const actor = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const booking = {id: 'cccccccccccccccccccccccc', label: 'Private text'};
const date = new Date('2026-12-24T22:45:00Z');
const visit = {_id: booking.id, date, service: 'حلاقة شعر', customerName: 'Private text'};
const account = () => new Ledger({_id: customer, name: 'Private text', phone: '0500000000'});
function post(a, action, cents, extra = {}, linked) {
  record(a, {action, cents, version: 0, requestId: randomUUID(), note: 'Private text', ...extra}, actor,
    new Date(+date + 86400000 + a.entries.length), linked);
}
function fixture(t, a, visits = [visit]) {
  t.mock.method(Ledger, 'findById', key => {
    assert.equal(key, customer);
    return {select(fields) {
      assert.doesNotMatch(fields, /note|actor|phone|name/);
      return {lean: async () => a};
    }};
  });
  t.mock.method(Appointment, 'find', query => {
    assert.equal(query.customer, customer);
    assert.deepEqual(query._id.$in, [booking.id]);
    return {select: fields => {
      assert.equal(fields, 'service date');
      return {lean: async () => visits};
    }};
  });
  return async () => {
    const res = {
      set(key, value) { assert.equal(key, 'Cache-Control'); assert.match(value, /no-store/); this.private = true; },
      json(data) { this.body = data; }
    };
    await handler({user: {_id: customer, role: 'customer'}, query: {id: actor, account: actor}}, res);
    assert.ok(res.private);
    assert.doesNotMatch(JSON.stringify(res.body), /Private text|0500000000|actor|note|appointment|requests/);
    return res.body;
  };
}
test('only authenticated customers can read the dedicated summary', async () => {
  const route = router.stack.find(r => r.route?.path === '/me/balance').route;
  assert.ok(route.methods.get);
  assert.deepEqual(route.stack.map(item => item.handle), [protect, handler]);
  const res = {set() {}, status(code) {this.code = code; return this;}, json() {}};
  await protect({headers: {}}, res, () => assert.fail());
  assert.equal(res.code, 401);
  await handler({user: {role: 'owner'}}, res);
  assert.equal(res.code, 403);
});
test('no ledger returns only a zero balance', async t => {
  assert.deepEqual(await fixture(t, null)(), {balanceCents: 0});
});
test('partial, complete, reversed payment and old history use the same owner balance', async t => {
  const a = account();
  const read = fixture(t, a);
  post(a, 'charge', 7500);
  post(a, 'pay', 7500);
  post(a, 'charge', 10000, {paid: 3000}, booking);
  const initial = {customerId: customer, balanceCents: 7000, totalCents: 10000, paidCents: 3000,
    charges: [{service: visit.service, day: '2026-12-25', cents: 10000}]};
  assert.deepEqual(await read(), initial);
  post(a, 'pay', 500);
  assert.deepEqual(await read(), {...initial, balanceCents: 6500, paidCents: 3500});
  post(a, 'pay', 6500);
  assert.deepEqual(await read(), {balanceCents: 0});
  assert.equal(a.entries.length, 6);
  post(a, 'reverse', 0, {paymentId: a.entries.at(-1).id});
  assert.equal((await read()).balanceCents, balance(a));
  assert.equal(balance(a), 6500);
});
test('cash sales during open debt are omitted unless reversed, manual charges stay private', async t => {
  const a = account(), read = fixture(t, a);
  post(a, 'charge', 1345);
  post(a, 'charge', 6000, {sale: true, paid: 6000}, booking);
  const receipt = a.entries.at(-1).id;
  const first = await read();
  assert.deepEqual(first.charges, [{service: null, day: '2026-12-26', cents: 1345}]);
  assert.equal(first.totalCents, 1345);
  assert.equal(first.paidCents, 0);
  post(a, 'reverse', 0, {paymentId: receipt});
  post(a, 'pay', 1345);
  const result = await read();
  assert.equal(result.charges.length, 2);
  assert.equal(result.paidCents, 1345);
  assert.equal(result.balanceCents, 6000);
});
test('a missing or reassigned visit never falls back to a note', async t => {
  const a = account();
  post(a, 'charge', 5000, {}, booking);
  const data = await fixture(t, a, [])();
  assert.deepEqual(data.charges, [{service: null, day: '2026-12-26', cents: 5000}]);
});
const frontend = path.resolve(__dirname, '../../frontend');
test('card refreshes without a reload and clears on settlement, account switch and logout',
  {skip: !require('node:fs').existsSync(frontend)}, async () => {
  const events = {}, timers = new Map();
  let id = 0, token = 'first', cents = 7000;
  const card = {
    classList: {add() {card.hidden = true;}, remove() {card.hidden = false;}},
    replaceChildren() {this.innerHTML = '';}, querySelector() {return null;}
  };
  const on = (key, fn) => {events[key] = fn;};
  const context = {
    document: {getElementById: () => card, addEventListener: on}, window: {addEventListener: on},
    token: () => token, API_URL: '/api', escapeHtml: String, AbortController,
    setTimeout(fn, ms) {timers.set(++id, {fn, ms}); return id;}, clearTimeout(key) {timers.delete(key);},
    fetch: async (url, opts) => {
      assert.equal(url, '/api/auth/me/balance');
      assert.equal(opts.cache, 'no-store');
      assert.equal(opts.headers.Authorization, 'Bearer first');
      return {ok: true, json: async () => ({customerId: customer, balanceCents: cents, totalCents: 10000,
        paidCents: 10000 - cents, charges: [{day: '2026-12-25', service: visit.service, cents: 10000}]})};
    }
  };
  vm.runInNewContext(readFileSync(path.join(frontend, 'balance.js'), 'utf8'), context);
  const ui = context.window.CustomerBalance;
  const user = {id: customer, role: 'customer'};
  ui.start(user);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(card.hidden, false);
  assert.match(card.innerHTML, /70 ₪/);
  assert.match(card.innerHTML, /25\/12\/2026/);
  assert.match(card.innerHTML, /30 ₪/);
  const next = () => timers.values().next().value;
  assert.equal(next().ms, 15000);
  cents = 4525;
  await next().fn();
  assert.match(card.innerHTML, /45.25 ₪/);
  cents = 0;
  await next().fn();
  assert.equal(card.innerHTML, '');
  assert.equal(card.hidden, true);
  cents = 5000;
  await next().fn();
  assert.equal(card.hidden, false);
  events.storage({key: 'token'});
  assert.equal(card.innerHTML, '');
  assert.equal(timers.size, 0);
  ui.start(user);
  ui.stop();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(card.innerHTML, '');
  assert.equal(timers.size, 0);
  ui.start(user);
  token = 'second';
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(card.hidden, true);
});
