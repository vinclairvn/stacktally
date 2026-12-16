// Core logic tests. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
const T = (s) => core.parseT(s);

test('only a charge covers an invoice in either link direction', () => {
  const db = core.emptyDb();
  db.settings.reportCurrency = 'USD';
  const iv = { id: 'inv_a', status: 'paid', date: '2026-12-01', total: { amount: 100, currency: 'USD' } };
  const refund = { id: 'txn_r', type: 'refund', invoiceId: iv.id, txnAt: iv.date, original: { amount: 20, currency: 'USD' } };
  db.invoices.push(iv);
  db.transactions.push(refund);
  const total = () => core.paidItems(db).reduce((sum, p) => sum + p.amount, 0);
  assert.equal(total(), 80);
  delete refund.invoiceId;
  iv.transactionId = refund.id;
  assert.equal(total(), 80);
  iv.status = 'refunded';
  refund.original.amount = 100;
  assert.equal(total(), 0);
  delete iv.transactionId;
  refund.invoiceId = iv.id;
  assert.equal(total(), 0);
  db.transactions.push({ ...refund, id: 'txn_c', type: 'charge' });
  assert.equal(total(), 0);
  db.transactions.length = 0;
  assert.equal(total(), 0);
});

function seed() {
  const db = core.emptyDb();
  const ops = [
    { op: 'setting', key: 'fx', value: [{ date: '2026-12-01', USD_VND: 26000, source: 'test' }] },
    { op: 'upsert', c: 'evidence', id: 'ev_t', set: { type: 'manual', capturedAt: '2026-12-06' } },
    { op: 'upsert', c: 'providers', id: 'prov_anthropic', set: { name: 'Anthropic', kind: 'ai', merchantAliases: ['CLAUDE.AI'] } },
    { op: 'upsert', c: 'projects', id: 'proj_a', set: { name: 'A', status: 'active' } },
    { op: 'upsert', c: 'projects', id: 'proj_b', set: { name: 'B', status: 'paused' } },
    { op: 'upsert', c: 'emails', id: 'em_x', set: { address: 'x@example.com' } },
    { op: 'upsert', c: 'accounts', id: 'acct_claude_x', set: { providerId: 'prov_anthropic', loginEmailId: 'em_x' }, ev: 'ev_t', status: 'verified' },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_visa', set: { label: 'Visa 1111', network: 'visa', last4: '1111', statementCloseDay: 20 } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_max', set: { providerId: 'prov_anthropic', accountId: 'acct_claude_x', name: 'Claude Max', status: 'active', cycle: 'monthly', category: 'ai',
      price: { amount: 100, currency: 'USD' }, nextRenewalAt: '2026-12-17', paymentMethodId: 'pm_visa', projectIds: ['proj_a', 'proj_b'] } },
  ];
  return core.applyOps(db, ops, 'test', T('2026-12-06T09:00:00+07:00')).db;
}

test('seed is valid, revision bumps once per apply, audit written', () => {
  const db = seed();
  const v = core.validate(db);
  assert.equal(v.ok, true, v.errors.map((e) => JSON.stringify(e)).join('\n'));
  assert.equal(db.meta.revision, 1);
  assert.ok(db.audit.length >= 9);
  assert.equal(db.accounts[0]._meta.status, 'verified');
});

test('validate catches broken refs, bad last4 and secrets', () => {
  const db = seed();
  db.subscriptions[0].paymentMethodId = 'pm_missing';
  db.paymentMethods[0].last4 = '12345';
  db.emails[0].password = 'hunter2';
  db.accounts[0].note = 'card 4111 1111 1111 1111';
  const v = core.validate(db);
  assert.equal(v.ok, false);
  const has = (code, test) => v.errors.some((e) => e.code === code && test(e));
  assert.ok(has('dangling_ref', (e) => e.params.value === 'pm_missing'));
  assert.ok(has('bad_last4', (e) => /paymentMethods/.test(e.at)));
  assert.ok(has('secret_key', (e) => /password$/.test(e.at)));
  assert.ok(has('secret_value', (e) => e.params.what === 'card'));
  assert.ok(v.errors.every((e) => core.ERROR_CODES.includes(e.code)), 'every code is listed in ERROR_CODES');
});

test('weekly reset: pending before the reset, likely_reset after, never guessed from billing', () => {
  let db = seed();
  db = core.applyOps(db, [{ op: 'upsert', c: 'usageObs', id: 'uo_1', set: { accountId: 'acct_claude_x', observedAt: '2026-12-06T09:00:00+07:00', weekPct: 85, resetWeekday: 4, resetTime: '10:00' } }], 't', T('2026-12-06T09:00:00+07:00')).db;
  const before = core.claudeStatus(db, 'acct_claude_x', T('2026-12-08T12:00:00+07:00'));
  assert.equal(before.state, 'low');
  assert.equal(core.isoVN(before.resetAt), '2026-12-10T10:00:00+07:00');
  const after = core.claudeStatus(db, 'acct_claude_x', T('2026-12-10T10:05:00+07:00'));
  assert.equal(after.state, 'likely_reset');
  assert.equal(after.pct, null);
  assert.equal(core.isoVN(after.resetAt), '2026-12-17T10:00:00+07:00');
  const at = (pct) => { db.usageObs[0].weekPct = pct; return core.claudeStatus(db, 'acct_claude_x', T('2026-12-06T12:00:00+07:00')).state; };
  db.settings.usageReadyMaxPct = 80;
  assert.deepEqual([at(85), at(99.5), at(100)], ['low', 'low', 'limited'], 'past the reminder threshold there is still some left: out means all of it is used');
});

test('renewals: monthly repeat, overdue not rolled forward, cancel stops charges', () => {
  const db = seed();
  const now = T('2026-12-06T09:00:00+07:00');
  const r = core.renewals(db, now, now + 60 * core.DAY).filter((e) => e.sub);
  assert.equal(JSON.stringify(r.map((e) => core.isoVN(e.at).slice(0, 10))), JSON.stringify(['2026-12-17', '2027-01-17']));
  assert.equal(r[0].amount, 2600000);
  assert.equal(r[0].estimated, true);
  const late = core.renewals(db, T('2026-12-20'), T('2027-01-01')).filter((e) => e.sub);
  assert.equal(late[0].kind, 'overdue');
  db.subscriptions[0].cancelsAt = '2027-01-10';
  const c = core.renewals(db, now, now + 60 * core.DAY).filter((e) => e.sub);
  assert.equal(JSON.stringify(c.map((e) => e.kind)), JSON.stringify(['charge', 'cancels']));
});

test('addCycle clamps month end', () => {
  assert.equal(core.isoVN(core.addCycle(T('2026-01-31'), 'monthly')).slice(0, 10), '2026-02-28');
  assert.equal(core.isoVN(core.addCycle(T('2026-12-17'), 'monthly', -1)).slice(0, 10), '2026-11-17');
});

test('actual spend, forecast and annualized stay separate', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'transactions', id: 'txn_1', set: { type: 'charge', postedAt: '2026-12-02', merchant: 'CLAUDE.AI SUBSCRIPTION', original: { amount: 100, currency: 'USD' }, chargedVND: 2700000, paymentMethodId: 'pm_visa', recon: 'unmatched' } },
    { op: 'upsert', c: 'transactions', id: 'txn_2', set: { type: 'refund', postedAt: '2026-12-03', merchant: 'X', chargedVND: 200000, recon: 'unmatched' } },
  ], 't', T('2026-12-06')).db;
  const m = core.monthRange(2026, 12);
  assert.equal(core.spend(db, m.from, m.to).total, 2500000);
  const f = core.forecastMonth(db, 2026, 12, T('2026-12-06T09:00:00+07:00'));
  assert.equal(f.actual, 2500000);
  assert.equal(f.rest, 2600000);
  assert.equal(f.total, 5100000);
  const r = core.recurring(db);
  assert.equal(r.monthly, 2600000);
  assert.equal(r.annual, 31200000);
});

test('project costs split equally', () => {
  const pc = core.projectCosts(seed());
  assert.equal(pc.proj_a.monthly, 1300000);
  assert.equal(pc.proj_b.monthly, 1300000);
});

test('match candidates rank by merchant, card, amount, date — never auto-confirm', () => {
  let db = seed();
  db = core.applyOps(db, [{ op: 'upsert', c: 'transactions', id: 'txn_1', set: { type: 'charge', postedAt: '2026-11-17', merchant: 'CLAUDE.AI SUBSCRIPTION', original: { amount: 100, currency: 'USD' }, chargedVND: 2650000, paymentMethodId: 'pm_visa', recon: 'unmatched' } }], 't', T('2026-12-06')).db;
  const c = core.matchCandidates(db, db.transactions[0]);
  assert.equal(c[0].sub.id, 'sub_max');
  assert.ok(c[0].score >= 90, JSON.stringify(c[0]));
  assert.equal(db.transactions[0].recon, 'unmatched');
});

test('rebase flags a field both sides changed, passes untouched fields', () => {
  const base = seed();
  const theirs = core.applyOps(base, [{ op: 'upsert', c: 'subscriptions', id: 'sub_max', set: { nextRenewalAt: '2026-12-18' } }], 'claude').db;
  const mine = [
    { op: 'upsert', c: 'subscriptions', id: 'sub_max', set: { nextRenewalAt: '2026-12-19' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_max', set: { note: 'ok' } },
  ];
  const r = core.rebase(base, theirs, mine);
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].field, 'nextRenewalAt');
});

test('CSV import is idempotent and maps debit/credit', () => {
  let db = seed();
  const profile = { id: 'csv_test', delimiter: ',', decimal: '.', dateFormat: 'DD/MM/YYYY', skipRows: 1, cols: { date: 0, merchant: 1, debit: 2, credit: 3 }, paymentMethodId: 'pm_visa' };
  const csv = 'Ngay,Mo ta,No,Co\n02/12/2026,"CLAUDE.AI, SUB",2700000,\n03/12/2026,HOAN TIEN,,200000\n';
  const r1 = core.csvToOps(db, csv, profile, null);
  assert.equal(r1.ops.length, 2);
  assert.equal(r1.ops[0].set.merchant, 'CLAUDE.AI, SUB');
  assert.equal(r1.ops[1].set.type, 'refund');
  db = core.applyOps(db, r1.ops, 't').db;
  assert.equal(core.csvToOps(db, csv, profile, null).ops.length, 0);
});

test('serialize is stable and round-trips', () => {
  const db = seed();
  const s = core.serialize(db);
  assert.equal(core.serialize(JSON.parse(s)), s);
  assert.ok(s.indexOf('"id": "sub_max"') < s.indexOf('"_meta"', s.indexOf('"id": "sub_max"')));
});

test('paid invoice without a bank transaction counts as spend, once', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'invoices', id: 'inv_1', set: { date: '2026-12-02', total: { amount: 100, currency: 'USD' }, status: 'paid', subscriptionId: 'sub_max' } },
  ], 't').db;
  const m = core.monthRange(2026, 12);
  let s = core.spend(db, m.from, m.to);
  assert.equal(s.total, 2600000);
  assert.equal(s.fromInvoice, 1);
  db = core.applyOps(db, [{ op: 'upsert', c: 'transactions', id: 'txn_b', set: { type: 'charge', postedAt: '2026-12-03', chargedVND: 2710000, invoiceId: 'inv_1', recon: 'matched' } }], 't').db;
  s = core.spend(db, m.from, m.to);
  assert.equal(s.total, 2710000);
  assert.equal(s.fromInvoice, 0);
});

test('unknown weekly % is not reported as usable', () => {
  let db = seed();
  db = core.applyOps(db, [{ op: 'upsert', c: 'usageObs', id: 'uo_2', set: { accountId: 'acct_claude_x', observedAt: '2026-12-06', weekPct: null, resetWeekday: 1, resetTime: '05:00' } }], 't').db;
  assert.equal(core.claudeStatus(db, 'acct_claude_x', T('2026-12-06T12:00:00+07:00')).state, 'no_pct');
});

test('renewal due earlier today is a charge today, not overdue', () => {
  const db = seed();
  db.subscriptions[0].nextRenewalAt = '2026-12-06';
  const r = core.renewals(db, T('2026-12-06T20:00:00+07:00'), T('2026-12-10')).filter((e) => e.sub);
  assert.equal(r[0].kind, 'charge');
});

test('verification queue skips transactions, canceled plans and fields that never change a charge', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'subscriptions', id: 'sub_old', set: { providerId: 'prov_anthropic', name: 'old', status: 'canceled' }, status: 'unverified' },
    { op: 'upsert', c: 'subscriptions', id: 'sub_max', set: {}, status: 'verified', fieldStatus: { accountId: 'unverified', paymentMethodId: 'unverified' } },
    { op: 'upsert', c: 'transactions', id: 'txn_q', set: { type: 'charge', postedAt: '2026-12-01', recon: 'unmatched' }, status: 'unverified' },
  ], 't').db;
  const q = core.verificationQueue(db, T('2026-12-06'));
  assert.ok(!q.some((x) => x.rec.id === 'sub_old' || x.c === 'transactions'));
  const max = q.find((x) => x.rec.id === 'sub_max');
  assert.equal(JSON.stringify(max.reasons.map((r) => r.field)), JSON.stringify(['paymentMethodId']));
});

test('prepaid term plans repeat every termMonths and spread cost per month', () => {
  let db = seed();
  db = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_vps', set: { providerId: 'prov_anthropic', name: 'VPS 24m', status: 'active', cycle: 'term', termMonths: 24, price: { amount: 600, currency: 'USD' }, nextRenewalAt: '2027-01-16' } }], 't').db;
  const r = core.renewals(db, T('2026-12-06'), T('2029-12-31')).filter((e) => e.sub && e.sub.id === 'sub_vps');
  assert.equal(JSON.stringify(r.map((e) => core.isoVN(e.at).slice(0, 10))), JSON.stringify(['2027-01-16', '2029-01-16']));
  assert.equal(core.monthlyCost(db, db.subscriptions.find((s) => s.id === 'sub_vps')).amount, 600 * 26000 / 24);
});

test('a domain with its own priced plan is charged once, through the plan', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'subscriptions', id: 'sub_dom', set: { providerId: 'prov_anthropic', name: 'dom plan', status: 'active', cycle: 'yearly', price: { amount: 26, currency: 'USD' }, nextRenewalAt: '2027-01-03' } },
    { op: 'upsert', c: 'domains', id: 'dom_x', set: { name: 'x.cloud', subscriptionId: 'sub_dom', expiresAt: '2027-01-30', autoRenew: true, autoRenewAt: '2027-01-03', renewalPrice: { amount: 26, currency: 'USD' } } },
    { op: 'upsert', c: 'domains', id: 'dom_y', set: { name: 'y.com', expiresAt: '2027-01-02', autoRenew: null } },
  ], 't').db;
  const r = core.renewals(db, T('2026-12-06'), T('2027-02-28'));
  assert.equal(r.filter((e) => e.domain && e.domain.id === 'dom_x').length, 0);
  assert.equal(r.filter((e) => e.sub && e.sub.id === 'sub_dom').length, 1);
  assert.equal(r.filter((e) => e.domain && e.domain.id === 'dom_y')[0].kind, 'domain_expires');
});

test('ledger carries provider, category and card; card falls back to the plan; totals match spend', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'invoices', id: 'inv_1', set: { date: '2026-11-17', total: { amount: 100, currency: 'USD' }, status: 'paid', subscriptionId: 'sub_max' } },
    { op: 'upsert', c: 'transactions', id: 'txn_1', set: { type: 'charge', postedAt: '2026-11-20', merchant: 'CLAUDE.AI', chargedVND: 2600000, paymentMethodId: 'pm_visa', recon: 'unmatched' } },
  ], 't').db;
  const r = core.monthRange(2026, 11), L = core.ledger(db, r.from, r.to);
  assert.equal(L.length, 2);
  assert.equal(L[0].src.id, 'txn_1'); // newest first
  const inv = L.find((p) => p.fromInvoice);
  assert.equal(inv.providerId, 'prov_anthropic'); assert.equal(inv.category, 'ai'); assert.equal(inv.paymentMethodId, 'pm_visa'); assert.equal(inv.pmFromPlan, true);
  assert.equal(L.reduce((s, p) => s + p.amount, 0), core.spend(db, r.from, r.to).total);
});

test('toCSV writes a BOM, quotes commas and quotes, and neutralises formulas', () => {
  const csv = core.toCSV([{ a: 'x, "y"', b: 12.5 }, { a: '=SUM(A1)', b: -3 }], [{ h: 'Tên', v: (r) => r.a }, { h: 'Số', v: (r) => r.b }]);
  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.equal(csv.slice(1), 'Tên,Số\r\n"x, ""y""",12.5\r\n\'=SUM(A1),-3\r\n');
});

test('a renewal decision holds for one renewal date only; drop on an auto-renewing item becomes a to-do', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'subscriptions', id: 'sub_y', set: { providerId: 'prov_anthropic', name: 'Yearly', status: 'active', cycle: 'yearly', autoRenew: true, price: { amount: 300, currency: 'USD' }, nextRenewalAt: '2026-12-20' } },
  ], 't').db;
  const now = T('2026-12-06T09:00:00+07:00');
  let d = core.renewalDecisions(db, now);
  assert.equal(JSON.stringify(d.pending.map((x) => x.rec.id)), JSON.stringify(['sub_y'])); // monthly sub_max is not asked
  db = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_y', set: { renewDecision: { value: 'drop', for: '2026-12-20' } } }], 't').db;
  d = core.renewalDecisions(db, now);
  assert.equal(d.pending.length, 0); assert.equal(d.todos[0].todo, 'turn_off');
  db = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_y', set: { nextRenewalAt: '2027-12-20', renewDecision: { value: 'drop', for: '2026-12-20' } } }], 't').db;
  assert.equal(core.renewalDecisions(db, T('2027-12-01')).pending.length, 1); // next year asks again
  db.subscriptions.find((s) => s.id === 'sub_y').renewDecision = { value: 'maybe', for: '2026-12-20' };
  assert.equal(core.validate(db).ok, false);
});

test('card risks: a renewal after the card expires is flagged, grouped by provider', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'paymentMethods', id: 'pm_visa', set: { expMonth: 3, expYear: 2028 } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_3y', set: { providerId: 'prov_anthropic', name: 'Domain 3y', status: 'active', cycle: 'term', termMonths: 36, price: { amount: 60, currency: 'USD' }, nextRenewalAt: '2029-01-10', paymentMethodId: 'pm_visa' } },
  ], 't').db;
  const r = core.cardRisks(db, T('2026-12-06'));
  assert.equal(r.length, 1); assert.equal(r[0].soon, false);
  assert.equal(JSON.stringify(r[0].providers[0].items.map((i) => i.rec.id)), JSON.stringify(['sub_3y'])); // sub_max renews 2026-12-17, before expiry
  assert.equal(core.cardRisks(db, T('2028-01-15'))[0].soon, true);
});

test('savings hints: domain without a website, price going up, plan of unknown status', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'domains', id: 'dom_idle', set: { name: 'idle.com', status: 'active', autoRenew: true, renewalPrice: { amount: 10.46, currency: 'USD' } } },
    { op: 'upsert', c: 'domains', id: 'dom_used', set: { name: 'used.com', status: 'active', autoRenew: true } },
    { op: 'upsert', c: 'websites', id: 'web_used', set: { name: 'used.com', domainId: 'dom_used', status: 'active' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_promo', set: { providerId: 'prov_anthropic', name: 'Promo', status: 'active', cycle: 'yearly', price: { amount: 40, currency: 'USD' }, nextRenewalAt: '2027-01-03' } },
    { op: 'upsert', c: 'invoices', id: 'inv_promo', set: { date: '2026-01-03', total: { amount: 25, currency: 'USD' }, status: 'paid', subscriptionId: 'sub_promo' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_q', set: { providerId: 'prov_anthropic', name: 'CDN', status: 'unknown', cycle: 'yearly', price: { amount: 80, currency: 'USD' } } },
  ], 't').db;
  const h = core.savingsHints(db), kinds = (id) => h.filter((x) => (x.sub || x.domain).id === id).map((x) => x.kind);
  assert.equal(JSON.stringify(kinds('dom_idle')), JSON.stringify(['no_website']));
  assert.equal(JSON.stringify(kinds('dom_used')), JSON.stringify([]));
  assert.equal(JSON.stringify(kinds('sub_promo')), JSON.stringify(['price_up']));
  assert.equal(JSON.stringify(kinds('sub_q')), JSON.stringify(['unknown_status']));
});

test('domains on a shared registrar fee plan (no price) still count in recurring and project cost', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'subscriptions', id: 'sub_cf', set: { providerId: 'prov_anthropic', name: 'Phí domain', status: 'active', category: 'domain' } },
    { op: 'upsert', c: 'domains', id: 'dom_cf', set: { name: 'a.com', status: 'active', autoRenew: true, subscriptionId: 'sub_cf', projectId: 'proj_a', renewalPrice: { amount: 12, currency: 'USD' } } },
  ], 't').db;
  const before = core.recurring(seed()).monthly;
  assert.equal(core.recurring(db).monthly - before, 12 * 26000 / 12);
  assert.ok(core.projectCosts(db).proj_a.items.some((i) => i.domain && i.domain.id === 'dom_cf'));
});

test('verification queue skips domains the owner dropped', () => {
  let db = seed();
  db = core.applyOps(db, [{ op: 'upsert', c: 'domains', id: 'dom_gone', set: { name: 'gone.com', status: 'closed' }, status: 'unverified' }], 't').db;
  assert.ok(!core.verificationQueue(db, T('2026-12-06')).some((x) => x.rec.id === 'dom_gone'));
});

test('spendByMonth: each month equals spend for that month, groups add up to the month total', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'invoices', id: 'inv_a', set: { date: '2026-10-17', total: { amount: 100, currency: 'USD' }, status: 'paid', subscriptionId: 'sub_max' } },
    { op: 'upsert', c: 'invoices', id: 'inv_b', set: { date: '2026-11-17', total: { amount: 100, currency: 'USD' }, status: 'paid', subscriptionId: 'sub_max' } },
    { op: 'upsert', c: 'transactions', id: 'txn_x', set: { type: 'charge', postedAt: '2026-11-03', merchant: 'X', chargedVND: 500000 } },
  ], 't').db;
  const from = core.monthRange(2026, 9).from, to = core.monthRange(2026, 11).to, r = core.spendByMonth(db, from, to, 'category');
  assert.equal(JSON.stringify(r.map((b) => b.ym)), JSON.stringify(['2026-09', '2026-10', '2026-11']));
  r.forEach((b) => { const mr = core.monthRange(+b.ym.slice(0, 4), +b.ym.slice(5)); assert.equal(b.total, core.spend(db, mr.from, mr.to).total); assert.equal(Object.values(b.by).reduce((s, v) => s + v, 0), b.total); });
  assert.equal(r[2].by.ai, 2600000); assert.equal(r[2].by.none, 500000);
});

test('spendByMonth filter keeps only matching ledger rows', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'invoices', id: 'inv_a', set: { date: '2026-11-17', total: { amount: 100, currency: 'USD' }, status: 'paid', subscriptionId: 'sub_max' } },
    { op: 'upsert', c: 'transactions', id: 'txn_x', set: { type: 'charge', postedAt: '2026-11-03', merchant: 'X', chargedVND: 500000 } },
  ], 't').db;
  const r = core.spendByMonth(db, core.monthRange(2026, 11).from, core.monthRange(2026, 11).to, 'category', (p) => p.category === 'ai');
  assert.equal(r[0].total, 2600000);
});

test('addCycle goes back across a year boundary correctly (January minus one month is December of the year before)', () => {
  const d = (ms) => core.isoVN(ms).slice(0, 10);
  assert.equal(d(core.addCycle(T('2026-01-15'), 'monthly', -1)), '2025-12-15');
  assert.equal(d(core.addCycle(T('2026-03-31'), 'monthly', -13)), '2025-02-28');
  const p = core.statementPeriod({ statementCloseDay: 20 }, T('2026-01-05T10:00:00+07:00'));
  assert.equal(d(p.from), '2025-12-21'); // previous close 20/12/2025 23:59 + 1 minute (was 2024 before the fix)
});

test('renewals are counted from the stored date, so a month-end plan does not drift', () => {
  let db = seed();
  db = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_eom', set: { providerId: 'prov_anthropic', name: 'EOM', status: 'active', cycle: 'monthly', price: { amount: 10, currency: 'USD' }, nextRenewalAt: '2027-01-31' } }], 't').db;
  const r = core.renewals(db, T('2027-01-01'), T('2027-05-01')).filter((e) => e.sub && e.sub.id === 'sub_eom').map((e) => core.isoVN(e.at).slice(0, 10));
  assert.equal(JSON.stringify(r), JSON.stringify(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']));
});

test('fx: a rate dated after the charge is used only as a flagged stand-in; an earlier rate wins when present', () => {
  let db = seed(); // seed has USD_VND 26000 dated 2026-12-01
  let v = core.toVND(db, { amount: 10, currency: 'USD' }, T('2026-06-01'));
  assert.equal(v.vnd, 260000); assert.equal(v.fxAfter, true); assert.equal(v.fxDate, '2026-12-01');
  db = core.applyOps(db, [{ op: 'setting', key: 'fx', value: [{ date: '2026-05-01', USD_VND: 25000 }, { date: '2026-12-01', USD_VND: 26000 }] }], 't').db;
  v = core.toVND(db, { amount: 10, currency: 'USD' }, T('2026-06-01'));
  assert.equal(v.vnd, 250000); assert.equal(v.fxAfter, false);
  assert.equal(core.toVND(db, { amount: 10, currency: 'EUR' }, T('2026-06-01')).missingFx, true);
});

test('totals report items with no known amount instead of counting them as zero', () => {
  let db = seed();
  db = core.applyOps(db, [
    { op: 'upsert', c: 'subscriptions', id: 'sub_nocycle', set: { providerId: 'prov_anthropic', name: 'No cycle', status: 'active', price: { amount: 5, currency: 'USD' } } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_usage', set: { providerId: 'prov_anthropic', name: 'Usage', status: 'active', cycle: 'usage' } },
    { op: 'upsert', c: 'domains', id: 'dom_noprice', set: { name: 'np.com', status: 'active', autoRenew: true } },
    { op: 'upsert', c: 'invoices', id: 'inv_eur', set: { date: '2026-11-10', total: { amount: 9, currency: 'EUR' }, status: 'paid', subscriptionId: 'sub_max' } },
  ], 't').db;
  assert.equal(core.recurring(db).unknown, 2); // no-cycle plan + domain without price; the usage plan is not "unknown"
  const mr = core.monthRange(2026, 11); assert.equal(core.spend(db, mr.from, mr.to).unknown, 1);
});

test('CSV export neutralises text that a spreadsheet could run, but keeps real numbers', () => {
  const csv = core.toCSV([{ a: '-1+2' }, { a: ' =cmd' }, { a: '@SUM(1)' }, { a: -5 }], [{ h: 'x', v: (r) => r.a }]);
  assert.equal(csv.slice(1), "x\r\n'-1+2\r\n' =cmd\r\n'@SUM(1)\r\n-5\r\n");
});

test('safeUrl only lets web pages and our own evidence files through', () => {
  assert.equal(core.safeUrl('https://a.com/x?y=1'), 'https://a.com/x?y=1');
  assert.equal(core.safeUrl('imports/2026/inv.png'), 'imports/2026/inv.png');
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///c:/x', 'imports/../.env', '//evil.com', null]) assert.equal(core.safeUrl(bad), null, String(bad));
});

test('validate rejects a bad money currency; formatMoney never throws on one', () => {
  const db = seed();
  db.subscriptions[0].price.currency = 'US';
  const v = core.validate(db);
  assert.ok(v.errors.some((e) => e.code === 'bad_currency' && e.params.field === 'price' && /subscriptions/.test(e.at)));
  for (const cur of ['US', 'dollars', '', 'ZZZZ']) {
    assert.doesNotThrow(() => core.formatMoney(1234.5, cur));
    assert.doesNotThrow(() => core.formatMoney(5e7, cur, { compact: true }));
  }
  assert.equal(core.formatMoney(1234.5, 'US'), '1,234.50 US');
  assert.equal(core.formatMoney(1234.5, 'USD'), '$1,234.50');
});

test('validate checks statementCloseDay, dueDay, expMonth and expYear on a payment method', () => {
  const bad = (patch) => {
    const db = seed(); Object.assign(db.paymentMethods[0], patch);
    return core.validate(db).errors.filter((e) => /paymentMethods/.test(e.at)).map((e) => e.code + ':' + (e.params.field || ''));
  };
  assert.deepEqual(bad({ statementCloseDay: '20' }), ['bad_day_of_month:statementCloseDay']);
  assert.deepEqual(bad({ dueDay: 32 }), ['bad_day_of_month:dueDay']);
  assert.deepEqual(bad({ dueDay: 0 }), ['bad_day_of_month:dueDay']);
  assert.deepEqual(bad({ dueDay: 1.5 }), ['bad_day_of_month:dueDay']);
  assert.deepEqual(bad({ expMonth: 13 }), ['bad_exp_month:']);
  assert.deepEqual(bad({ expMonth: '12' }), ['bad_exp_month:']);
  assert.deepEqual(bad({ expYear: 28 }), ['bad_exp_year:']);
  assert.deepEqual(bad({ expYear: '2028' }), ['bad_exp_year:']);
  assert.deepEqual(bad({ statementCloseDay: null, dueDay: 31, expMonth: 12, expYear: 2028 }), []);
});

// ---- 0.2.0 data safety ----
const luhnOk = (s) => { let sum = 0, dbl = false; for (let i = s.length - 1; i >= 0; i--) { let n = +s[i]; if (dbl) { n *= 2; if (n > 9) n -= 9; } sum += n; dbl = !dbl; } return sum % 10 === 0; };
// the audit log holds a copy of every edit, so one bad value shows up twice: look at the record itself
const secretsOf = (db) => core.validate(db).errors.filter((e) => (e.code === 'secret_value' || e.code === 'secret_key') && !e.at.startsWith('$.audit'));

test('card numbers: a 16-digit bank reference that fails Luhn passes, a Luhn-valid number in a note is still blocked', () => {
  assert.equal(luhnOk('2026120112345678'), false, 'the test value must not be Luhn-valid');
  assert.equal(luhnOk('4111111111111111'), true);
  const db = seed();
  const ok = core.applyOps(db, [{ op: 'upsert', c: 'transactions', id: 'txn_ref', set: { type: 'charge', bankRef: '2026120112345678', importKey: 'p|2026-12-01|SHOP|10|2026120112345678', note: 'ref 2026120112345678' } }], 'test', T('2026-12-07')).db;
  assert.deepEqual(secretsOf(ok), []);
  const bad = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_note', set: { providerId: 'prov_anthropic', name: 'N', status: 'active', note: 'paid with 4111 1111 1111 1111 today' } }], 'test', T('2026-12-07')).db;
  assert.deepEqual(secretsOf(bad).map((e) => e.params.what), ['card']);
  const dashed = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_note', set: { providerId: 'prov_anthropic', name: 'N', status: 'active', note: '4111-1111-1111-1111' } }], 'test', T('2026-12-07')).db;
  assert.equal(secretsOf(dashed).length, 1);
  assert.ok(core.validate(bad).errors.some((e) => e.at.startsWith('$.audit')), 'the audit copy is scanned too');
});

test('card numbers: a Luhn-valid number inside a reference or id field is not a card, but the same value in a note is', () => {
  const db = seed(), card = '4111111111111111';
  const inRef = core.applyOps(db, [{ op: 'upsert', c: 'transactions', id: 'txn_ref', set: { type: 'charge', bankRef: card, importKey: card } }], 'test', T('2026-12-07')).db;
  assert.deepEqual(secretsOf(inRef), []);
  const inNote = core.applyOps(db, [{ op: 'upsert', c: 'transactions', id: 'txn_ref', set: { type: 'charge', note: card } }], 'test', T('2026-12-07')).db;
  assert.equal(secretsOf(inNote).length >= 1, true);
});

test('card numbers: the field-name rules (CVV, PIN, full PAN) and the other secret shapes are unchanged', () => {
  const db = seed();
  for (const key of ['cvv', 'pin', 'cardNumber', 'pan', 'password', 'apiKey']) {
    const d = core.applyOps(db, [{ op: 'upsert', c: 'paymentMethods', id: 'pm_x', set: { label: 'X', [key]: 'x' } }], 'test', T('2026-12-07')).db;
    assert.ok(core.validate(d).errors.some((e) => e.code === 'secret_key'), key);
  }
  const k = core.applyOps(db, [{ op: 'upsert', c: 'providers', id: 'prov_k', set: { name: 'K', kind: 'saas', note: 'key ' + ['sk', 'abcdefghijklmnopqrstuvwxyz0123'].join('-') } }], 'test', T('2026-12-07')).db;
  assert.deepEqual(secretsOf(k).map((e) => e.params.what), ['api_key']);
});

test('card numbers: a phone number and an epoch timestamp are not cards', () => {
  const epoch = '1733580000000';
  assert.equal(luhnOk(epoch), false, 'the test value must not be Luhn-valid');
  const db = seed();
  const d = core.applyOps(db, [{ op: 'upsert', c: 'providers', id: 'prov_p', set: { name: 'P', kind: 'saas', note: 'call +84 912 345 678 or +1 (415) 555-0132, ts ' + epoch } }], 'test', T('2026-12-07')).db;
  assert.deepEqual(secretsOf(d), []);
});

test('a CSV file with a 16-digit reference imports into a workspace that still validates', () => {
  const db = seed(), profile = { id: 'csv_ref', delimiter: ',', decimal: '.', dateFormat: 'DD/MM/YYYY', skipRows: 1, cols: { date: 0, merchant: 1, amount: 2, ref: 3 }, paymentMethodId: 'pm_visa' };
  const csv = 'Date,Desc,Amount,Ref\n02/12/2026,SHOP,10.5,2026120112345678\n';
  const r = core.csvToOps(db, csv, profile, null);
  const out = core.applyOps(db, r.ops, 'test', T('2026-12-07'));
  assert.equal(core.validate(out.db).ok, true, JSON.stringify(core.validate(out.db).errors));
});

test('migrate refuses a newer file and a bad format number, and keeps a file without a number as version 1', () => {
  const mk = (v) => { const d = core.emptyDb(); d.meta.schemaVersion = v; return d; };
  assert.throws(() => core.migrate(mk(core.SCHEMA_VERSION + 1)), (e) => e.code === 'newer_schema' && e.params.supported === core.SCHEMA_VERSION);
  for (const v of [0, -1, 2.5, '2', NaN, Infinity, true, {}]) assert.throws(() => core.migrate(mk(v)), (e) => e.code === 'bad_schema_version', String(v));
  const none = core.emptyDb(); delete none.meta.schemaVersion;
  assert.equal(core.migrate(none).meta.schemaVersion, core.SCHEMA_VERSION);
  assert.equal(core.migrate(mk(core.SCHEMA_VERSION)).meta.schemaVersion, core.SCHEMA_VERSION);
});

test('serialize keeps top-level keys this version does not know, and they survive an edit', () => {
  const db = seed(); db.futureThings = [{ id: 'f1', n: 1 }]; db.futureNote = 'kept';
  const after = core.applyOps(db, [{ op: 'upsert', c: 'providers', id: 'prov_z', set: { name: 'Z', kind: 'saas' } }], 'test', T('2026-12-07')).db;
  const back = JSON.parse(core.serialize(after));
  assert.deepEqual(back.futureThings, [{ id: 'f1', n: 1 }]); assert.equal(back.futureNote, 'kept');
  assert.equal(back.providers.some((p) => p.id === 'prov_z'), true);
  assert.deepEqual(Object.keys(back).slice(0, 2), ['meta', 'settings']);
});

test('dates that do not exist are rejected: 2026-13-45, 2026-02-30, month 00', () => {
  for (const d of ['2026-13-45', '2026-02-30', '2026-00-10', '2026-04-31', '2026-01-00']) {
    assert.equal(core.parseT(d), null, d);
    const db = seed(); db.subscriptions[0].nextRenewalAt = d;
    assert.ok(core.validate(db).errors.some((e) => e.code === 'bad_date' && e.params.field === 'nextRenewalAt'), d);
  }
  assert.notEqual(core.parseT('2028-02-29'), null);
  assert.equal(core.parseT('2027-02-29'), null);
  assert.notEqual(core.parseT('2026-12-31'), null);
});

test('money amounts must be finite numbers', () => {
  for (const amount of ['abc', '12.5', NaN, Infinity, {}, [1], true]) {
    const db = seed(); db.subscriptions[0].price = { amount, currency: 'USD' };
    const errs = core.validate(db).errors.filter((e) => e.code === 'bad_amount');
    // NaN and Infinity do not survive JSON; the check also guards a database held in memory
    assert.equal(errs.length, 1, String(amount));
  }
  const ok = seed(); ok.subscriptions[0].price = { amount: 0, currency: 'USD' }; ok.subscriptions[0].price2 = { amount: null, currency: 'USD' };
  assert.equal(core.validate(ok).errors.filter((e) => e.code === 'bad_amount').length, 0);
});

test('tzOffsetMin must be a whole number of minutes from -720 to 840', () => {
  const bad = (v) => { const db = seed(); db.settings.tzOffsetMin = v; return core.validate(db).errors.filter((e) => e.code === 'bad_tz_offset').length; };
  for (const v of [99999, -721, 841, 420.5, '420', NaN]) assert.equal(bad(v), 1, String(v));
  for (const v of [-720, 0, 420, 840, 345]) assert.equal(bad(v), 0, String(v));
  core.configure({ tzOffsetMin: 99999 }); assert.equal(core.configure({}).tzOffsetMin, 420); // a bad value never reaches the clock
});

test('new validation codes have sentences in both languages (CLI and UI)', async () => {
  const { MESSAGES } = await import('../src/i18n/cli.js');
  const ui = { en: (await import('../ui/i18n/en.js')), vi: (await import('../ui/i18n/vi.js')) };
  for (const code of ['bad_amount', 'bad_tz_offset', 'bad_date']) {
    assert.ok(core.ERROR_CODES.includes(code), code);
    for (const l of ['en', 'vi']) assert.ok(MESSAGES[l]['err.' + code], 'cli ' + l + ' ' + code);
    for (const l of ['en', 'vi']) assert.ok(JSON.stringify(ui[l]).includes('err.' + code), 'ui ' + l + ' ' + code);
  }
});

const csvProfile = (extra) => Object.assign({ id: 'csv_dup', delimiter: ',', decimal: '.', dateFormat: 'DD/MM/YYYY', skipRows: 1, cols: { date: 0, merchant: 1, amount: 2 }, paymentMethodId: 'pm_visa' }, extra);

test('CSV import: two identical rows on one day both import, and importing the file again adds nothing', () => {
  const db = seed(), profile = csvProfile();
  const csv = 'Date,Desc,Amount\n02/12/2026,COFFEE,4.5\n02/12/2026,COFFEE,4.5\n02/12/2026,COFFEE,4.5\n03/12/2026,BOOK,12\n';
  const r1 = core.csvToOps(db, csv, profile, null);
  assert.equal(r1.ops.length, 4);
  assert.equal(new Set(r1.ops.map((o) => o.id)).size, 4, 'distinct ids');
  assert.equal(new Set(r1.ops.map((o) => o.set.importKey)).size, 4, 'distinct import keys');
  const db2 = core.applyOps(db, r1.ops, 'test', T('2026-12-07')).db;
  assert.equal(core.validate(db2).ok, true);
  assert.equal(core.csvToOps(db2, csv, profile, null).ops.length, 0, 'the same file again adds nothing');
  // a later statement that shows the same charge twice, when one was imported before: only the second is new
  const db3 = core.applyOps(db, core.csvToOps(db, 'Date,Desc,Amount\n02/12/2026,COFFEE,4.5\n', profile, null).ops, 'test', T('2026-12-07')).db;
  assert.equal(core.csvToOps(db3, 'Date,Desc,Amount\n02/12/2026,COFFEE,4.5\n02/12/2026,COFFEE,4.5\n', profile, null).ops.length, 1);
});

test('CSV import: skipRows 0 keeps the first row, no skipRows still skips one header row', () => {
  const db = seed(), body = '02/12/2026,COFFEE,4.5\n03/12/2026,BOOK,12\n03/12/2026,PEN,1\n';
  assert.equal(core.csvToOps(db, body, csvProfile({ skipRows: 0 }), null).ops.length, 3);
  const noKey = csvProfile(); delete noKey.skipRows;
  assert.equal(core.csvToOps(db, 'Date,Desc,Amount\n' + body, noKey, null).ops.length, 3);
  assert.equal(core.csvToOps(db, 'Date,Desc,Amount\n' + body, csvProfile({ skipRows: 1 }), null).ops.length, 3);
  // a row that cannot be read is reported with its line number, counted from the first line of the file
  const r = core.csvToOps(db, 'x,y,z\n02/12/2026,COFFEE,4.5\nbad,row,\n', csvProfile({ skipRows: 0 }), null);
  assert.deepEqual(r.skipped, [1, 3]);
});

test('forecastWindow counts every renewal in a window that starts in the future (a monthly $10 plan over 3 months is $30)', () => {
  const now = T('2026-12-06T09:00:00+07:00');
  let db = core.applyOps(core.emptyDb(), [
    { op: 'setting', key: 'reportCurrency', value: 'USD' },
    { op: 'upsert', c: 'providers', id: 'prov_x', set: { name: 'X', kind: 'saas' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_x', set: { providerId: 'prov_x', name: 'X plan', status: 'active', cycle: 'monthly', price: { amount: 10, currency: 'USD' }, nextRenewalAt: '2026-12-17' } },
  ], 'test', now).db;
  const win = (i) => { const p = core.vn(now), y = p.y + Math.floor((p.m - 1 + i) / 12), m = (p.m - 1 + i) % 12 + 1; return core.monthRange(y, m); };
  const total = (from, to) => core.forecastWindow(db, from, to, now).reduce((s, e) => s + (e.amount || 0), 0);
  assert.equal(total(win(1).from, win(3).to), 30, 'Jan, Feb and Mar: one charge each');
  assert.equal(total(win(1).from, win(1).to), 10);
  // the old call counted nothing here: a plan that renews before the window was read as overdue
  assert.equal(core.renewals(db, win(1).from, win(1).to).filter((e) => e.kind === 'charge').length, 0);
  // a plan whose date is already past stays overdue (not rolled forward), as in renewals()
  db = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_x', set: { nextRenewalAt: '2026-12-01' } }], 'test', now).db;
  assert.equal(total(win(1).from, win(3).to), 0);
  // a plan that cancels stops charging
  db = core.applyOps(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_x', set: { nextRenewalAt: '2026-12-17', cancelsAt: '2027-03-10' } }], 'test', now).db;
  assert.equal(total(win(1).from, win(3).to), 20);
});

const usProfile = (extra) => Object.assign({ id: 'csv_us', delimiter: ',', decimal: '.', dateFormat: 'MM/DD/YYYY', skipRows: 1, currency: 'USD', cols: { date: 0, merchant: 1, amount: 2 }, paymentMethodId: 'pm_visa' }, extra);
const US_CSV = 'Date,Description,Amount\n12/01/2026,NETFLIX,-15.49\n12/02/2026,SPOTIFY,-10.99\n12/03/2026,PAYROLL ACME,2400.00\n12/04/2026,KROGER,-83.20\n12/05/2026,REFUND AMAZON,12.00\n';

test('CSV import, US bank (debits negative): auto detects the sign, charges import, payroll is skipped as income', () => {
  const db = seed(), r = core.csvToOps(db, US_CSV, usProfile(), null);
  assert.equal(r.sign, 'debit-negative');
  assert.equal(r.ops.length, 3);
  assert.deepEqual(r.ops.map((o) => [o.set.type, o.set.merchant, o.set.original.amount]), [['charge', 'NETFLIX', 15.49], ['charge', 'SPOTIFY', 10.99], ['charge', 'KROGER', 83.2]]);
  assert.deepEqual(r.skipped, [4, 6]);
  assert.deepEqual(r.skippedReasons, [{ line: 4, reason: 'income' }, { line: 6, reason: 'income' }]);
  const out = core.applyOps(db, r.ops, 'test', T('2026-12-07')).db;
  assert.equal(core.validate(out).ok, true);
  assert.equal(core.csvToOps(out, US_CSV, usProfile(), null).ops.length, 0, 'the same file again adds nothing');
  // explicit settings override detection
  assert.equal(core.csvToOps(db, US_CSV, usProfile({ sign: 'debit-negative' }), null).ops.length, 3);
  const flipped = core.csvToOps(db, US_CSV, usProfile({ sign: 'debit-positive' }), null);
  assert.equal(flipped.ops.length, 5);
  assert.equal(flipped.ops.filter((o) => o.set.type === 'refund').length, 3);
});

test('CSV import, VN bank (debits positive): auto keeps the old behaviour, a negative row is a refund', () => {
  const db = seed(), csv = 'Ngay,Mo ta,So tien\n02/12/2026,CLAUDE.AI,2700000\n03/12/2026,GRAB,85000\n04/12/2026,HOAN TIEN,-200000\n05/12/2026,SHOPEE,150000\n';
  const p = { id: 'csv_vn', delimiter: ',', decimal: '.', dateFormat: 'DD/MM/YYYY', skipRows: 1, cols: { date: 0, merchant: 1, amount: 2 }, paymentMethodId: 'pm_visa' };
  const r = core.csvToOps(db, csv, p, null);
  assert.equal(r.sign, 'debit-positive');
  assert.equal(r.ops.length, 4);
  assert.deepEqual(r.ops.map((o) => o.set.type), ['charge', 'charge', 'refund', 'charge']);
  assert.deepEqual(r.skipped, []);
  // a lone negative row is not enough to flip the sign
  assert.equal(core.csvToOps(db, 'x,y,z\n02/12/2026,A,-5\n', Object.assign({}, p, { skipRows: 1 }), null).sign, 'debit-positive');
  // debit and credit columns do not use the sign
  const dc = core.csvToOps(db, 'a,b,c,d\n02/12/2026,X,5,\n', { id: 'dc', delimiter: ',', decimal: '.', dateFormat: 'DD/MM/YYYY', skipRows: 1, cols: { date: 0, merchant: 1, debit: 2, credit: 3 } }, null);
  assert.equal(dc.sign, null);
});

test('F9 refunds linking the charge and invoice count once', () => {
  const db = core.emptyDb(), date = '2026-12-01';
  db.settings.reportCurrency = 'USD';
  const total = { amount: 100, currency: 'USD' };
  const invoice = { id: 'inv_a', date, total, status: 'refunded' };
  const refund = { id: 'txn_r', type: 'refund', txnAt: date, refundOf: 'txn_c', invoiceId: invoice.id, original: { ...total } };
  db.invoices.push(invoice);
  db.transactions.push(refund, { id: 'txn_c', type: 'charge', txnAt: date, original: total });
  for (const status of ['refunded', 'paid']) {
    invoice.status = status;
    for (const amount of [100, 20]) {
      refund.original.amount = amount;
      assert.equal(core.validate(db).ok, true);
      assert.deepEqual(core.paidItems(db).map(x => x.amount), [-amount, 100]);
    }
  }
  delete refund.invoiceId;
  invoice.transactionId = refund.id;
  assert.deepEqual(core.paidItems(db).map(x => x.amount), [-20, 100]);
});

test('F1 mask bank references and keys before audit and warn on old values', () => {
  const profile = { id: 'demo', cols: { date: 0, merchant: 1, amount: 2, ref: 3 } };
  const card = '4' + '1'.repeat(15);
  for (const value of [card, card.match(/..../g).join('-'), card.match(/..../g).join(' ')]) {
    const text = 'Date,Shop,Amount,Ref\n2026-12-01,Demo,10,order-' + value + '-end';
    const db = core.emptyDb(), { ops } = core.csvToOps(db, text, profile);
    assert.equal(ops[0].set.bankRef, 'order-1111-end');
    const saved = core.applyOps(db, ops, 'test').db;
    assert.equal(core.exportJson(saved).includes(value), false);
    assert.deepEqual(core.csvToOps(saved, text, profile).ops, []);
    const tx = saved.transactions[0];
    tx.importKey = tx.importKey.replace('order-1111', 'order-' + value);
    tx.bankRef = value;
    const check = core.validate(saved);
    assert.equal(check.ok, true);
    for (const key of ['bankRef', 'importKey']) assert.ok(check.warnings.some(w => w.at.endsWith('.' + key)));
    assert.deepEqual(core.csvToOps(saved, text, profile).ops, []);
  }
});

test('F10 selected cards distinguish charges and retain legacy keys', () => {
  const text = 'Date,Shop,Amount\n2026-12-01,Demo,10\n2026-12-01,Demo,10';
  const rows = (db, paymentMethodId) => core.csvToOps(db, text,
    { id: 'same', paymentMethodId, cols: { date: 0, merchant: 1, amount: 2 } }).ops;
  for (const legacy of [false, true]) {
    let db = core.emptyDb();
    const first = rows(db, 'pm_a');
    if (legacy) first.forEach(op => { op.set.importKey = op.set.importKey.replace('|pm:pm_a', ''); });
    db = core.applyOps(db, first, 'test').db;
    assert.equal(rows(db, 'pm_a').length, 0);
    const second = rows(db, 'pm_b');
    assert.equal(second.length, 2);
    db = core.applyOps(db, second, 'test').db;
    assert.equal(db.transactions.length, 4);
    assert.equal(rows(db, 'pm_b').length, 0);
    assert.equal(rows(db, 'pm_a').length, 0);
  }
});

test('a card number is masked whatever stands beside it and however its groups are apart', () => {
  const card = ['4242', '4242', '4242', '4242'];
  const profile = { id: 'p', cols: { date: 0, merchant: 1, amount: 2, ref: 3 }, dateFormat: 'YYYY-MM-DD' };
  for (const ref of ['100000007 ' + card.join(' '), card.join('  '), card.join('\u00a0'), card.join('\u2011'), 'ref ' + card.join(' ') + ' 100000007', card.join('')]) {
    const { ops } = core.csvToOps(core.emptyDb(), 'd,m,a,r\n2026-12-02,SHOP,10,' + ref + '\n', profile, null);
    const left = ops[0].set.bankRef.replace(/\D/g, '');
    assert.ok(!left.includes('42424242'), ref + ' -> ' + ops[0].set.bankRef);
    assert.ok(!JSON.stringify(ops).replace(/[^\d"]/g, '').includes('42424242'));
  }
});
test('the same statement again adds nothing when two stored keys differ only in card digits that are masked now', () => {
  const profile = { id: 'p', cols: { date: 0, merchant: 1, amount: 2, ref: 3 }, dateFormat: 'YYYY-MM-DD' };
  const same = ['4012888800084242', '4242424242424242'];
  const csv = 'd,m,a,r\n' + same.map(r => '2026-12-02,SHOP,10,' + r).join('\n') + '\n';
  const db = core.applyOps(core.emptyDb(), core.csvToOps(core.emptyDb(), csv, profile, null).ops, 'test').db;
  db.transactions.forEach((t, i) => { t.bankRef = same[i]; t.importKey = 'p|2026-12-02|SHOP|10|' + same[i]; }); // as an older version stored them
  assert.equal(db.transactions.length, 2);
  assert.equal(core.csvToOps(db, csv, profile, null).ops.length, 0);
  assert.equal(core.csvToOps(db, csv + '2026-12-02,SHOP,10,' + same[0] + '\n', profile, null).ops.length, 1, 'a third one is new');
});
