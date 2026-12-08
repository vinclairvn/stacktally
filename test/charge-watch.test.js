// C5 "never charged by surprise": charged after you canceled, bank charges that repeat like a subscription, the dismissal setting, the CLI and the pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { core } from '../src/core/index.js';
import { ensureWorkspace, applyAndWrite } from '../src/server/store.js';

globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });

const { S } = await import('../ui/state.js');
const { todoGroups } = await import('../ui/lib/todo.js');
const { vLedger } = await import('../ui/views/ledger.js');
const { editor } = await import('../ui/editor.js');
const { setLang } = await import('../ui/lib/i18n.js');
const { setReportCurrency } = await import('../ui/lib/format.js');

const T = (s) => core.parseT(s), DAY = core.DAY, NOW = T('2026-12-08'), CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
const usd = (amount) => ({ amount, currency: 'USD' });
const BASE = [
  { op: 'upsert', c: 'evidence', id: 'ev_t', set: { type: 'manual', capturedAt: '2026-01-01' } },
  { op: 'upsert', c: 'providers', id: 'prov_stream', set: { name: 'Streamora', kind: 'saas' } },
  { op: 'upsert', c: 'providers', id: 'prov_cloud', set: { name: 'Cloudbox', kind: 'saas' } },
  { op: 'upsert', c: 'paymentMethods', id: 'pm_a', set: { label: 'Card A' } }
];
const plan = (id, providerId, set) => ({ op: 'upsert', c: 'subscriptions', id, set: Object.assign({ providerId, name: id, status: 'active', cycle: 'monthly' }, set), ev: 'ev_t' });
const txn = (id, set) => ({ op: 'upsert', c: 'transactions', id, set: Object.assign({ type: 'charge', recon: 'unmatched', original: usd(10), paymentMethodId: 'pm_a' }, set), ev: 'ev_t' });
function mk(ops, extraAt) { let db = core.applyOps(core.emptyDb(), BASE, 'test', T('2026-01-01')).db; db = core.applyOps(db, ops, 'test', extraAt || T('2026-06-01')).db; return db; }
const ids = (list) => list.map((x) => x.txn.id).sort();

// ---------- charged after cancel ----------
test('chargedAfterCancel: a charge linked to a canceled plan, more than 2 days after the cancel date, is flagged', () => {
  const db = mk([
    plan('sub_gone', 'prov_stream', { status: 'canceled', cancelsAt: '2026-10-01' }),
    txn('txn_before', { txnAt: '2026-09-30', subscriptionId: 'sub_gone', recon: 'matched' }),
    txn('txn_grace', { txnAt: '2026-10-03', subscriptionId: 'sub_gone', recon: 'matched' }),
    txn('txn_after', { txnAt: '2026-11-01', subscriptionId: 'sub_gone', recon: 'matched', original: usd(12) }),
    txn('txn_after2', { txnAt: '2026-12-01', subscriptionId: 'sub_gone', recon: 'matched' }),
    txn('txn_refunded', { txnAt: '2026-11-05', subscriptionId: 'sub_gone', recon: 'refunded' }),
    txn('txn_disputed', { txnAt: '2026-11-06', subscriptionId: 'sub_gone', recon: 'disputed' }),
    txn('txn_paid', { txnAt: '2026-11-07', subscriptionId: 'sub_gone', recon: 'matched', markedPaid: true }),
    txn('txn_fee', { txnAt: '2026-11-08', subscriptionId: 'sub_gone', recon: 'matched', type: 'fee' }),
    plan('sub_older', 'prov_cloud', { status: 'canceled', cancelsAt: '2026-05-01' }),
    txn('txn_old', { txnAt: '2026-07-20', subscriptionId: 'sub_older', recon: 'matched' }),
    txn('txn_back', { txnAt: '2026-11-09', subscriptionId: 'sub_gone', recon: 'matched' }),
    txn('txn_back_refund', { type: 'refund', txnAt: '2026-11-12', refundOf: 'txn_back', recon: 'matched' }),
    plan('sub_live', 'prov_cloud', {}),
    txn('txn_live', { txnAt: '2026-11-10', subscriptionId: 'sub_live', recon: 'matched' })
  ]);
  const r = core.chargedAfterCancel(db, NOW);
  assert.deepEqual(r.map((x) => x.txn.id), ['txn_after2', 'txn_after']);
  assert.deepEqual([r[1].sub.id, r[1].money, r[1].cancelAt, r[1].matched, r[1].score], ['sub_gone', usd(12), T('2026-10-01'), true, null]);
  assert.deepEqual(ids(core.chargedAfterCancel(db, NOW, 400)), ['txn_after', 'txn_after2', 'txn_old'], 'a longer look-back adds the older charge');
});

test('chargedAfterCancel: a canceling plan only after its end date; a canceled plan with no date uses the audit log, else nothing', () => {
  const db = mk([
    plan('sub_end', 'prov_stream', { status: 'canceling', cancelsAt: '2026-11-01' }),
    txn('txn_e1', { txnAt: '2026-10-25', subscriptionId: 'sub_end', recon: 'matched' }),
    txn('txn_e2', { txnAt: '2026-11-20', subscriptionId: 'sub_end', recon: 'matched' }),
    plan('sub_future', 'prov_cloud', { status: 'canceling', cancelsAt: '2027-01-10' }),
    txn('txn_f1', { txnAt: '2026-12-01', subscriptionId: 'sub_future', recon: 'matched' })
  ]);
  assert.deepEqual(ids(core.chargedAfterCancel(db, NOW)), ['txn_e2']);
  // canceled with no cancelsAt: the day it was recorded as canceled
  let d2 = mk([plan('sub_c', 'prov_stream', {}), txn('txn_c1', { txnAt: '2026-08-10', subscriptionId: 'sub_c', recon: 'matched' }), txn('txn_c2', { txnAt: '2026-11-10', subscriptionId: 'sub_c', recon: 'matched' })], T('2026-06-01'));
  d2 = core.applyOps(d2, [plan('sub_c', 'prov_stream', { status: 'canceled' })], 'test', T('2026-10-01')).db;
  assert.deepEqual(ids(core.chargedAfterCancel(d2, NOW)), ['txn_c2']);
  const d3 = mk([plan('sub_u', 'prov_stream', { status: 'canceled' }), txn('txn_u1', { txnAt: '2026-11-10', subscriptionId: 'sub_u', recon: 'matched' })]);
  d3.audit = []; // data that came in another way: no date known, so nothing is guessed
  assert.deepEqual(core.chargedAfterCancel(d3, NOW), []);
});

test('chargedAfterCancel: an unlinked bank line is flagged only when the canceled plan is a strong match (merchant, card, amount)', () => {
  const db = mk([
    plan('sub_gone', 'prov_stream', { status: 'canceled', cancelsAt: '2026-10-01', price: usd(10), paymentMethodId: 'pm_a', nextRenewalAt: '2026-10-01' }),
    txn('txn_s1', { txnAt: '2026-11-01', merchant: 'STREAMORA PLUS' }),
    txn('txn_s2', { txnAt: '2026-11-01', merchant: 'STREAMORA PLUS', paymentMethodId: null, original: usd(99) }),
    txn('txn_s3', { txnAt: '2026-11-02', merchant: 'CORNER BAKERY' }),
    txn('txn_s4', { txnAt: '2026-09-01', merchant: 'STREAMORA PLUS' })
  ]);
  const r = core.chargedAfterCancel(db, NOW);
  assert.deepEqual(r.map((x) => [x.txn.id, x.matched, x.score >= 70]), [['txn_s1', false, true]]);
});

// ---------- forgotten recurring charges ----------
const monthly = (prefix, merchant, dates, amounts, set) => dates.map((d, i) => txn(prefix + i, Object.assign({ txnAt: d, merchant, original: usd(amounts[i % amounts.length]) }, set)));
test('recurringSuspects: same merchant, 3 or more, regular, similar amounts, recent, unlinked', () => {
  const db = mk([].concat(
    monthly('txn_m', 'ZETAFLIX.COM 4455 CA', ['2026-09-12', '2026-10-13', '2026-11-12'], [9.99, 9.99, 10.49]),
    monthly('txn_w', 'Gym Pass', ['2026-11-10', '2026-11-17', '2026-11-24', '2026-12-01'], [5]),
    monthly('txn_y', 'Domainly', ['2024-12-01', '2025-12-02', '2026-12-01'], [14]),
    monthly('txn_two', 'Only Twice', ['2026-10-01', '2026-11-01'], [5]),
    monthly('txn_irr', 'Random Shop', ['2026-09-01', '2026-09-20', '2026-11-30'], [5]),
    monthly('txn_amt', 'Varies Store', ['2026-09-12', '2026-10-12', '2026-11-12'], [5, 9, 20]),
    monthly('txn_stop', 'Gone Long Ago', ['2026-01-05', '2026-02-05', '2026-03-05'], [5]),
    monthly('txn_lnk', 'Linked Thing', ['2026-09-12', '2026-10-12', '2026-11-12'], [5], { recon: 'matched' })
  ));
  const r = core.recurringSuspects(db, NOW);
  assert.deepEqual(r.map((x) => x.key), ['gym pass', 'domainly', 'zetaflix'], 'newest charge first');
  const z = r.find((x) => x.key === 'zetaflix');
  assert.deepEqual([z.n, z.cycle, z.money, z.merchant, z.paymentMethodId, z.providerId, z.last, z.next], [3, 'monthly', usd(10.49), 'Zetaflix.com 4455 Ca', 'pm_a', null, T('2026-11-12'), core.addCycle(T('2026-11-12'), 'monthly', 1)]);
  assert.deepEqual(r.map((x) => x.cycle), ['weekly', 'yearly', 'monthly']);
  assert.deepEqual(z.txnIds, ['txn_m0', 'txn_m1', 'txn_m2']);
});

test('recurringSuspects: a merchant an existing plan already explains, a plan-linked line and a dismissed merchant are left out', () => {
  const ops = [].concat(
    [plan('sub_stream', 'prov_stream', { price: usd(10) })],
    monthly('txn_a', 'STREAMORA', ['2026-09-12', '2026-10-12', '2026-11-12'], [10]),
    monthly('txn_b', 'Newmart Club', ['2026-09-12', '2026-10-12', '2026-11-12'], [10]),
    monthly('txn_c', 'Skipme Inc', ['2026-09-12', '2026-10-12', '2026-11-12'], [10]),
    monthly('txn_d', 'Planlinked', ['2026-09-12', '2026-10-12', '2026-11-12'], [10], { subscriptionId: 'sub_stream' }),
    monthly('txn_e', 'Cloudbox Drive', ['2026-09-12', '2026-10-12', '2026-11-12'], [10]));
  const db = mk(ops);
  assert.deepEqual(core.recurringSuspects(db, NOW).map((x) => x.key).sort(), ['cloudbox drive', 'newmart club', 'skipme']);
  // dismissed: stored in settings, validates, comes back with undo
  const no = core.notSubscriptionOps(db, 'skipme', { note: 'n' });
  assert.deepEqual(no, [{ op: 'setting', key: 'notSubscriptions', value: ['skipme'], note: 'n' }]);
  const db2 = core.applyOps(db, no, 'test', NOW).db;
  assert.ok(core.validate(db2).ok);
  assert.ok(!core.recurringSuspects(db2, NOW).some((x) => x.key === 'skipme'));
  assert.deepEqual(core.notSubscriptionOps(db2, 'skipme'), [], 'already listed: no ops');
  const db3 = core.applyOps(db2, core.invertOps(db, no), 'undo', NOW).db;
  assert.ok(core.recurringSuspects(db3, NOW).some((x) => x.key === 'skipme'));
  assert.ok(core.validate(db3).ok);
  // a provider whose name starts with the merchant word is offered for the plan
  const withProv = mk(monthly('txn_p', 'CLOUDBOX', ['2026-09-12', '2026-10-12', '2026-11-12'], [10]));
  assert.equal(core.recurringSuspects(withProv, NOW)[0].providerId, 'prov_cloud');
});

test('validate: settings.notSubscriptions must be a list of plain keys', () => {
  const db = mk([]);
  const bad = (v) => core.validate(Object.assign({}, db, { settings: Object.assign({}, db.settings, { notSubscriptions: v }) }));
  assert.ok(bad(['ok key', 'x2']).ok);
  assert.ok(bad('nope').errors.some((e) => e.code === 'bad_setting'));
  assert.ok(bad(['Has Capital']).errors.some((e) => e.code === 'bad_setting'));
  assert.ok(bad([5]).errors.some((e) => e.code === 'bad_setting'));
});

test('invertOps: a setting change is undone too', () => {
  const db = mk([]), ops = [{ op: 'setting', key: 'alertDays', value: [3] }, { op: 'setting', key: 'brandNew', value: 1 }];
  const back = core.applyOps(core.applyOps(db, ops, 'test', NOW).db, core.invertOps(db, ops), 'undo', NOW).db;
  assert.deepEqual(back.settings.alertDays, [7, 14, 30]); assert.equal(Object.hasOwn(back.settings, 'brandNew'), false);
});

// ---------- the CLI ----------
test('CLI: `risks` and `summary` list a charge after cancel', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-c5-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ensureWorkspace(dir);
  const day = (n) => core.dayKey(Date.now() - n * DAY);
  applyAndWrite(dir, BASE.concat([plan('sub_gone', 'prov_stream', { status: 'canceled', cancelsAt: day(40) }), txn('txn_late', { txnAt: day(10), subscriptionId: 'sub_gone', recon: 'matched', original: usd(12) })]), 'test', 0);
  const run = (args, lang) => spawnSync(process.execPath, [CLI].concat(args, ['--data', dir]), { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: lang || 'en' } });
  let r = run(['risks', '--json']); assert.equal(r.status, 0, r.stderr);
  const row = JSON.parse(r.stdout).find((x) => x.kind === 'charged_after_cancel');
  assert.deepEqual([row.level, row.plan, row.txn, row.money], ['red', 'sub_gone', 'txn_late', usd(12)]);
  r = run(['risks']); assert.match(r.stdout, /RED +charged_after_cancel: sub_gone was charged 12 USD on \d{4}-\d\d-\d\d after you canceled it \(txn_late\)/);
  r = run(['summary', '--json']); assert.equal(JSON.parse(r.stdout).chargedAfterCancel[0].txn, 'txn_late');
  r = run(['summary']); assert.match(r.stdout, /CHARGED AFTER YOU CANCELED/);
  r = run(['summary'], 'vi'); assert.match(r.stdout, /BỊ TRỪ TIỀN SAU KHI BẠN HỦY/);
});

// ---------- the pages ----------
function load(db) { S.db = db; S.base = db; S.mode = 'ro'; S.pending = []; S._ix = null; S.todoAll = {}; S.lf = null; S.tbls = {}; S.picked = {}; S.lfAll = {}; setReportCurrency('USD'); }
test('Today to-do: a red "Charged after you canceled" group with the plan, the date, the amount and an open-transaction button', () => {
  setLang('en');
  const day = (n) => core.dayKey(Date.now() - n * DAY);
  load(mk([plan('sub_gone', 'prov_stream', { status: 'canceled', cancelsAt: day(40) }), txn('txn_late', { txnAt: day(10), subscriptionId: 'sub_gone', recon: 'matched', original: usd(12) })], Date.now() - 50 * DAY));
  const g = todoGroups().find((x) => x.k === 'aftercancel');
  assert.equal(g.tone, 'red'); assert.equal(g.title, 'Charged after you canceled'); assert.equal(g.items.length, 1);
  assert.match(g.items[0], /sub_gone/); assert.match(g.items[0], /\$12\.00/); assert.match(g.items[0], /after you canceled on/);
  assert.match(g.items[0], /data-open="transactions:txn_late">Open transaction</);
  assert.equal(todoGroups()[0].k, 'aftercancel', 'red groups come first');
  setLang('vi'); assert.match(todoGroups().find((x) => x.k === 'aftercancel').items[0], /Mở giao dịch/); setLang('en');
});

test('Ledger: "Looks like a subscription" lists the suspects with Add as plan and Not a subscription; the plan form is prefilled', () => {
  setLang('en');
  const day = (n) => core.dayKey(Date.now() - n * DAY);
  load(mk(monthly('txn_z', 'ZETAFLIX.COM', [day(62), day(31), day(1)], [9.99]), Date.now() - 80 * DAY));
  const html = vLedger();
  assert.match(html, /Looks like a subscription/); assert.match(html, /<b title="Zetaflix\.com">/); assert.match(html, /3 charges every month/);
  assert.match(html, /data-act="suspect-add" data-v="zetaflix">Add as plan</); assert.match(html, /data-act="notsub" data-v="zetaflix">Not a subscription</);
  const s = core.recurringSuspects(S.db, Date.now())[0];
  S.modal = { c: 'subscriptions', preset: { name: s.merchant, providerId: '+new', newProvName: s.merchant, status: 'active', cycle: s.cycle, price: s.money, paymentMethodId: s.paymentMethodId, nextRenewalAt: core.dayKey(s.next) } };
  const form = editor();
  assert.match(form, /name="name"[^>]*value="Zetaflix\.com"/); assert.match(form, /name="providerId\.newname"[^>]*value="Zetaflix\.com"/);
  assert.match(form, /<option value="\+new" selected>/); assert.match(form, /<option value="monthly" selected>/);
  assert.match(form, /name="price\.amount"[^>]*value="9\.99"/); assert.match(form, /<option value="pm_a" selected>/);
  S.modal = null;
  load(mk(monthly('txn_z', 'ZETAFLIX.COM', [day(62), day(31), day(1)], [9.99]).concat([{ op: 'setting', key: 'notSubscriptions', value: ['zetaflix'] }]), Date.now() - 80 * DAY));
  assert.doesNotMatch(vLedger(), /Looks like a subscription/);
  setLang('vi'); load(mk(monthly('txn_z', 'ZETAFLIX.COM', [day(62), day(31), day(1)], [9.99]), Date.now() - 80 * DAY));
  assert.match(vLedger(), /Trông giống khoản đăng ký/); setLang('en');
});
