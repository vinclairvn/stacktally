// Core logic tests. Run: node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
const T = (s) => core.parseT(s);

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
  db.settings.usageReadyMaxPct = 80;
  assert.equal(core.claudeStatus(db, 'acct_claude_x', T('2026-12-08T12:00:00+07:00')).state, 'limited');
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
