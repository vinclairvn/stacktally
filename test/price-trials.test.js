// C3 price history and "price went up"; C4 trials (trialEndsAt): core, CLI summary text, and the string-rendered Today list, drawer and editor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });

const { S } = await import('../ui/state.js');
const { drawer, priceHistoryList } = await import('../ui/drawer.js');
const { editor } = await import('../ui/editor.js');
const { todoGroups } = await import('../ui/lib/todo.js');
const { setLang } = await import('../ui/lib/i18n.js');
const { setReportCurrency } = await import('../ui/lib/format.js');

const T = (s) => core.parseT(s);
const DAY = core.DAY;
const BASE = [
  { op: 'upsert', c: 'evidence', id: 'ev_t', set: { type: 'manual', capturedAt: '2026-01-01' } },
  { op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Alpha', kind: 'saas' } }
];
const sub = (id, set) => ({ op: 'upsert', c: 'subscriptions', id, set: Object.assign({ providerId: 'prov_a', name: id, status: 'active', cycle: 'monthly' }, set), ev: 'ev_t' });
const price = (amount, currency) => ({ amount, currency: currency || 'USD' });
function dbAt(steps) { // steps: [[nowMs, ops]] applied in order
  let db = core.applyOps(core.emptyDb(), BASE, 'test', T('2026-01-01')).db;
  steps.forEach(([at, ops]) => { db = core.applyOps(db, ops, 'test', at).db; });
  return db;
}

test('priceHistory: read from the audit log, oldest first, an unchanged price adds nothing', () => {
  const db = dbAt([
    [T('2026-01-10'), [sub('sub_p', { price: price(10) })]],
    [T('2026-03-10'), [sub('sub_p', { price: price(10), notes: 'x' })]],
    [T('2026-06-10'), [sub('sub_p', { price: price(12) })]],
    [T('2026-09-10'), [sub('sub_p', { price: price(15) })]]
  ]);
  const h = core.priceHistory(db, 'sub_p');
  assert.deepEqual(h.map((p) => [p.amount, p.currency, p.source]), [[10, 'USD', 'audit'], [12, 'USD', 'audit'], [15, 'USD', 'audit']]);
  assert.deepEqual(h.map((p) => p.at), [T('2026-01-10'), T('2026-06-10'), T('2026-09-10')]);
  assert.deepEqual(core.priceHistory(db, 'sub_none'), []);
});

test('priceHistory: expectedRenewal counts as the price, and the value before the first change in the log is the oldest point', () => {
  // the plan existed before the audit log knew its price: the first logged change carries the old value in `before`
  let db = dbAt([[T('2026-01-10'), [sub('sub_e', {})]]]);
  db.subscriptions[0].price = price(20); // stored without an audit entry
  db = core.applyOps(db, [sub('sub_e', { expectedRenewal: price(25) })], 'test', T('2026-05-01')).db;
  const h = core.priceHistory(db, 'sub_e');
  assert.deepEqual(h.map((p) => p.amount), [20, 25]);
  assert.ok(h[0].at <= h[1].at);
});

test('priceHistory: invoices and bank charges join the timeline, a Paid copy of the price does not', () => {
  const db = dbAt([
    [T('2026-01-10'), [sub('sub_i', { price: price(10) })]],
    [T('2026-12-01'), [
      { op: 'upsert', c: 'invoices', id: 'inv_1', set: { date: '2026-03-01', subscriptionId: 'sub_i', total: price(11), status: 'paid' }, ev: 'ev_t' },
      { op: 'upsert', c: 'invoices', id: 'inv_void', set: { date: '2026-04-01', subscriptionId: 'sub_i', total: price(99), status: 'void' }, ev: 'ev_t' },
      { op: 'upsert', c: 'transactions', id: 'txn_1', set: { type: 'charge', txnAt: '2026-05-01', subscriptionId: 'sub_i', original: price(12) }, ev: 'ev_t' },
      { op: 'upsert', c: 'transactions', id: 'txn_paid', set: { type: 'charge', txnAt: '2026-06-01', subscriptionId: 'sub_i', original: price(500), markedPaid: true }, ev: 'ev_t' }
    ]]
  ]);
  const h = core.priceHistory(db, 'sub_i');
  assert.deepEqual(h.map((p) => [p.amount, p.source]), [[10, 'audit'], [11, 'invoice'], [12, 'charge']]);
});

test('priceRises: a higher newest price in the same currency; a currency change, a drop and an old rise are not listed', () => {
  const db = dbAt([
    [T('2026-09-01'), [sub('sub_up', { price: price(10) }), sub('sub_cur', { price: price(10, 'USD') }), sub('sub_down', { price: price(10) }), sub('sub_old', { price: price(10) }), sub('sub_off', { price: price(10) })]],
    [T('2026-11-20'), [sub('sub_up', { price: price(12.5) }), sub('sub_cur', { price: price(250000, 'VND') }), sub('sub_down', { price: price(8) }), sub('sub_off', { price: price(20) })]],
    [T('2026-12-01'), [sub('sub_off', { status: 'canceled' })]],
    [T('2026-09-15'), [sub('sub_old', { price: price(30) })]]
  ]);
  const r = core.priceRises(db, T('2026-12-08'));
  assert.deepEqual(r.map((x) => x.sub.id), ['sub_up']);
  assert.deepEqual([r[0].old, r[0].new, r[0].percent, r[0].at], [price(10), price(12.5), 25, T('2026-11-20')]);
  assert.deepEqual(core.priceRises(db, T('2026-12-08'), 120).map((x) => x.sub.id).sort(), ['sub_old', 'sub_up']);
  assert.equal(core.priceRises(db, T('2027-03-01')).length, 0, 'a rise is news for 60 days');
});

test('renewals: a trial end is its own event with the price charged after it, never a guess', () => {
  const db = dbAt([[T('2026-12-01'), [
    sub('sub_t', { status: 'trial', trialEndsAt: '2026-12-12', nextRenewalAt: '2026-12-12', price: price(20) }),
    sub('sub_np', { status: 'trial', trialEndsAt: '2026-12-14' }),
    sub('sub_zero', { status: 'trial', trialEndsAt: '2026-12-15', price: price(0) }),
    sub('sub_far', { status: 'trial', trialEndsAt: '2027-03-01', price: price(5) }),
    sub('sub_act', { status: 'active', trialEndsAt: '2026-12-10', price: price(5) }),
    sub('sub_dec', { status: 'trial', trialEndsAt: '2026-12-13', price: price(7), renewDecision: { value: 'keep', for: '2026-12-13' } }),
    sub('sub_can', { status: 'trial', trialEndsAt: '2026-12-16', cancelsAt: '2026-12-15', price: price(7) }),
    sub('sub_late', { status: 'trial', trialEndsAt: '2026-12-05', price: price(9) })
  ]]]);
  const ev = core.renewals(db, T('2026-12-08'), T('2026-12-31')).filter((e) => e.kind === 'trial_ends');
  const by = Object.fromEntries(ev.map((e) => [e.sub.id, e]));
  assert.deepEqual(Object.keys(by).sort(), ['sub_can', 'sub_dec', 'sub_late', 'sub_np', 'sub_t', 'sub_zero'], 'only trials, only inside the window, plus the one that is late');
  assert.deepEqual([by.sub_t.after, by.sub_t.at, by.sub_t.money, by.sub_t.late, by.sub_t.decision], [price(20), T('2026-12-12'), null, false, null]);
  assert.equal(by.sub_np.after, null); assert.equal(by.sub_zero.after, null); assert.equal(by.sub_np.afterAmount, null);
  assert.equal(by.sub_dec.decision, 'keep'); assert.equal(by.sub_can.decision, 'cancel');
  assert.equal(by.sub_late.late, true);
  // money totals do not move: the trial event carries no money and no amount, and the forecast counts only charges
  const without = JSON.parse(JSON.stringify(db)); without.subscriptions.forEach((s) => { delete s.trialEndsAt; });
  assert.deepEqual(core.forecastMonth(db, 2026, 12, T('2026-12-08')).rest, core.forecastMonth(without, 2026, 12, T('2026-12-08')).rest);
  assert.ok(ev.every((e) => e.amount === undefined && e.money === null));
  assert.equal(core.renewals(without, T('2026-12-08'), T('2026-12-31')).filter((e) => e.kind === 'trial_ends').length, 0);
});

test('validate: trialEndsAt must be a real date', () => {
  const ok = dbAt([[T('2026-12-01'), [sub('sub_v', { status: 'trial', trialEndsAt: '2026-12-12' })]]]);
  assert.ok(core.validate(ok).ok);
  const bad = dbAt([[T('2026-12-01'), [sub('sub_v', { status: 'trial', trialEndsAt: '2026-02-30' })]]]);
  const v = core.validate(bad);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.code === 'bad_date' && e.params.field === 'trialEndsAt'));
});

// ---------- the pages ----------
const NOW = Date.now(), iso = (ms) => core.isoVN(ms).slice(0, 10);
function load(extra) {
  const db = dbAt([[NOW - 30 * DAY, [sub('sub_up', { price: price(10) }), sub('sub_tr', { status: 'trial', trialEndsAt: iso(NOW + 2 * DAY), price: price(20), nextRenewalAt: iso(NOW + 2 * DAY) }), sub('sub_np', { status: 'trial', trialEndsAt: iso(NOW + 9 * DAY) })].concat(extra || [])],
    [NOW - 3 * DAY, [sub('sub_up', { price: price(12) })]]]);
  S.db = db; S.base = db; S.mode = 'ro'; S.pending = []; S._ix = null; S.todoAll = {}; setReportCurrency('USD');
}
const group = (k) => todoGroups().find((g) => g.k === k);

test('Today to-do: one "Trials ending" group and one "Price went up" group', () => {
  setLang('en'); load();
  const tr = group('trials'), up = group('priceup');
  assert.equal(tr.items.length, 2); assert.equal(tr.tone, 'red', 'two days left is act-now');
  assert.match(tr.items[0], /trial ends/); assert.match(tr.items[0], /then you pay \$20\.00/); assert.match(tr.items[0], /data-act="decide"[^>]*data-for="/);
  assert.match(tr.items[1], /price after the trial is not set/);
  assert.equal(up.items.length, 1); assert.match(up.items[0], /\$10\.00 → \$12\.00 \(\+20%\)/);
  setLang('vi');
  assert.match(group('trials').items[0], /hết dùng thử bạn trả/); assert.match(group('priceup').items[0], /tăng 20%/);
  setLang('en');
});

test('Today to-do: a trial you decided to keep or already cancel is not asked again', () => {
  setLang('en'); load([sub('sub_tr', { renewDecision: { value: 'keep', for: iso(NOW + 2 * DAY) } })]);
  assert.equal(group('trials').items.length, 1);
  load([sub('sub_tr', { cancelsAt: iso(NOW + 1 * DAY) })]);
  assert.equal(group('trials').items.length, 1);
});

test('drawer: the Price history list appears from two prices on, newest first, with the percent', () => {
  setLang('en'); load();
  S.drawer = { c: 'subscriptions', id: 'sub_up' };
  const html = drawer();
  assert.match(html, /Price history/); assert.match(html, /\+20%/);
  assert.ok(html.indexOf('$12.00') < html.indexOf('$10.00'), 'newest first');
  assert.equal(priceHistoryList({ id: 'sub_np' }), '', 'one price or none: no list');
});

test('editor: the trial end date is there only while the status is trial', () => {
  setLang('en'); load();
  S.modal = { c: 'subscriptions', id: 'sub_tr' };
  const field = (html) => html.match(/<label[^>]*data-trial-box="1"[^>]*>/)[0];
  assert.doesNotMatch(field(editor()), /display:none/);
  assert.match(editor(), /name="status"[^>]*data-trialsel="1"/);
  S.modal = { c: 'subscriptions', id: 'sub_up' };
  assert.match(field(editor()), /display:none/);
  S.modal = null;
});

// ---------- C3 follow-ups: domain price rises, "Got it", trial calendar event ----------
const dom = (id, set) => ({ op: 'upsert', c: 'domains', id, set: Object.assign({ name: id.replace('dom_', '') + '.example', status: 'active', registrarId: 'prov_a' }, set), ev: 'ev_t' });

test('priceRises: a domain renewalPrice that went up counts; a domain paid through a plan, or not active, does not', () => {
  const db = dbAt([
    [T('2026-09-01'), [dom('dom_up', { renewalPrice: price(10) }), dom('dom_flat', { renewalPrice: price(10) }), dom('dom_old', { status: 'expired', renewalPrice: price(10) }),
      sub('sub_fee', { price: price(5) }), dom('dom_plan', { renewalPrice: price(10), subscriptionId: 'sub_fee' })]],
    [T('2026-11-20'), [dom('dom_up', { renewalPrice: price(14) }), dom('dom_old', { status: 'expired', renewalPrice: price(30) }), dom('dom_plan', { renewalPrice: price(20) }), dom('dom_flat', { notes: 'x' })]]
  ]);
  const r = core.priceRises(db, T('2026-12-08'));
  assert.deepEqual(r.map((x) => [x.c, x.rec.id]), [['domains', 'dom_up']]);
  assert.equal(r[0].domain.id, 'dom_up'); assert.equal(r[0].sub, undefined);
  assert.deepEqual([r[0].old, r[0].new, r[0].percent, r[0].at], [price(10), price(14), 40, T('2026-11-20')]);
  assert.deepEqual(core.priceHistory(db, 'dom_up').map((p) => p.amount), [10, 14]);
  assert.deepEqual(core.priceHistory(db, 'dom_flat').map((p) => p.amount), [10]);
});

test('priceRiseSeenOps: "Got it" hides that rise on a plan and on a domain, a newer rise shows again, undo brings it back, validate stays ok', () => {
  let db = dbAt([
    [T('2026-09-01'), [sub('sub_up', { price: price(10) }), dom('dom_up', { renewalPrice: price(10) })]],
    [T('2026-11-20'), [sub('sub_up', { price: price(12) }), dom('dom_up', { renewalPrice: price(11) })]]
  ]);
  const NOW8 = T('2026-12-08');
  assert.equal(core.priceRises(db, NOW8).length, 2);
  const g = core.priceRiseSeenOps(db, 'subscriptions', 'sub_up', { nowMs: NOW8, ev: 'ev_t' });
  assert.ok(g.ok); assert.equal(g.rise.rec.id, 'sub_up'); assert.equal(g.ops[0].set.priceRiseSeenAt, core.isoVN(T('2026-11-20')));
  const after = core.applyOps(db, g.ops, 'test', NOW8).db;
  assert.deepEqual(core.priceRises(after, NOW8).map((x) => x.rec.id), ['dom_up']);
  assert.equal(core.priceRises(after, NOW8, 60, true).length, 2, 'all = true still lists it');
  assert.ok(core.validate(after).ok);
  assert.deepEqual(core.priceHistory(after, 'sub_up').map((p) => p.amount), [10, 12], 'the mark is not a price change');
  // a newer rise on the same plan is a new alert
  const later = core.applyOps(after, [sub('sub_up', { price: price(15) })], 'test', T('2026-12-02')).db;
  assert.deepEqual(core.priceRises(later, NOW8).map((x) => [x.rec.id, x.new.amount]), [['sub_up', 15], ['dom_up', 11]]);
  // a domain too, then undo
  const gd = core.priceRiseSeenOps(after, 'domains', 'dom_up', { nowMs: NOW8 });
  const both = core.applyOps(after, gd.ops, 'test', NOW8).db;
  assert.equal(core.priceRises(both, NOW8).length, 0);
  const undone = core.applyOps(both, core.invertOps(after, gd.ops), 'undo', NOW8).db;
  assert.deepEqual(core.priceRises(undone, NOW8).map((x) => x.rec.id), ['dom_up']);
  assert.deepEqual(core.priceRiseSeenOps(db, 'subscriptions', 'sub_none', {}), { ok: false, error: 'no_rise' });
});

test('validate: priceRiseSeenAt must be a real date', () => {
  const bad = dbAt([[T('2026-12-01'), [sub('sub_s', { priceRiseSeenAt: '2026-02-30' })]]]);
  assert.ok(core.validate(bad).errors.some((e) => e.code === 'bad_date' && e.params.field === 'priceRiseSeenAt'));
});

test('Today to-do: a domain price rise is in "Price went up" with "Got it"; the button hides it', () => {
  setLang('en');
  const db = dbAt([[NOW - 30 * DAY, [dom('dom_up', { renewalPrice: price(10) })]], [NOW - 3 * DAY, [dom('dom_up', { renewalPrice: price(13) })]]]);
  S.db = db; S.base = db; S.mode = 'ro'; S.pending = []; S._ix = null; S.todoAll = {}; setReportCurrency('USD');
  const up = group('priceup');
  assert.equal(up.items.length, 1); assert.match(up.items[0], /\$10\.00 → \$13\.00 \(\+30%\)/);
  assert.match(up.items[0], /data-act="rise-seen" data-ref="domains:dom_up">Got it</); assert.match(up.items[0], /data-open="domains:dom_up"/);
  const g = core.priceRiseSeenOps(db, 'domains', 'dom_up', { nowMs: NOW });
  S.db = core.applyOps(db, g.ops, 'test', NOW).db;
  assert.equal(group('priceup').items.length, 0);
  setLang('vi'); S.db = db; assert.match(group('priceup').items[0], />Đã biết</); setLang('en');
});

test('toICS: a trial is one event on the day it ends, with the price after it when it is known', () => {
  const db = dbAt([[T('2026-12-01'), [
    sub('sub_t', { name: 'Trial Plan', status: 'trial', trialEndsAt: '2026-12-12', nextRenewalAt: '2026-12-20', price: price(20) }),
    sub('sub_y', { name: 'Yearly Trial', status: 'trial', trialEndsAt: '2026-12-13', cycle: 'yearly', nextRenewalAt: '2027-12-13', expectedRenewal: price(99) }),
    sub('sub_n', { name: 'Free Trial', status: 'trial', trialEndsAt: '2026-12-14', nextRenewalAt: '2026-12-14' }),
    sub('sub_o', { name: 'Old Trial', status: 'trial', nextRenewalAt: '2026-12-20', price: price(5) })
  ]]]);
  const txt = core.toICS(db, { nowMs: T('2026-12-08') }), ev = (id) => txt.split('BEGIN:VEVENT').find((b) => b.includes('UID:' + core.calendarUid(id)));
  assert.match(ev('sub_t'), /DTSTART;VALUE=DATE:20261212/); assert.match(ev('sub_t'), /SUMMARY:Trial Plan trial ends · then \$20\.00\/mo/); assert.doesNotMatch(ev('sub_t'), /RRULE/);
  assert.match(ev('sub_y'), /DTSTART;VALUE=DATE:20261213/); assert.match(ev('sub_y'), /SUMMARY:Yearly Trial trial ends · then \$99\.00\/yr/);
  assert.match(ev('sub_n'), /SUMMARY:Free Trial trial ends\r?\n/); assert.match(ev('sub_n'), /DTSTART;VALUE=DATE:20261214/);
  assert.match(ev('sub_o'), /DTSTART;VALUE=DATE:20261220/, 'a trial with no end date keeps the old event on the next charge');
  const t = (k, p) => ({ 'ics.trial_then': '{name} hết dùng thử · sau đó {amount}', 'ics.per_monthly': '/tháng' }[k] || k).replace('{name}', p.name).replace('{amount}', p.amount || '');
  assert.match(core.toICS(db, { nowMs: T('2026-12-08'), t }), /SUMMARY:Trial Plan hết dùng thử · sau đó \$20\.00\/tháng/);
});
