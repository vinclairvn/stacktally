// "Paid" on a renewal, confirming a bank line, undo, and the plan ranking for a bank line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import { reviewRows } from '../ui/lib/csvmap.js';
globalThis.core = core; // ui/lib reads the browser global
const T = (s) => core.parseT(s);
const NOW = T('2026-12-06T09:00:00+07:00');

function seed() {
  const ops = [
    { op: 'upsert', c: 'evidence', id: 'ev_t', set: { type: 'manual', capturedAt: '2026-12-06' } },
    { op: 'upsert', c: 'providers', id: 'prov_openai', set: { name: 'OpenAI', kind: 'ai' } },
    { op: 'upsert', c: 'providers', id: 'prov_netflix', set: { name: 'Netflix, Inc.', kind: 'saas' } },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_visa', set: { label: 'Visa 1111', network: 'visa', last4: '1111' } },
    // the API plan comes first on purpose: the ranking must not depend on the order of the plans
    { op: 'upsert', c: 'subscriptions', id: 'sub_api', set: { providerId: 'prov_openai', name: 'OpenAI API', status: 'active', cycle: 'monthly', price: { amount: 20, currency: 'USD' }, nextRenewalAt: '2026-12-20', paymentMethodId: 'pm_visa' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_plus', set: { providerId: 'prov_openai', name: 'ChatGPT Plus', status: 'active', cycle: 'monthly', price: { amount: 20, currency: 'USD' }, nextRenewalAt: '2026-12-17', paymentMethodId: 'pm_visa' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_nf', set: { providerId: 'prov_netflix', name: 'Netflix Premium', status: 'active', cycle: 'monthly', price: { amount: 260000, currency: 'VND' }, nextRenewalAt: '2026-12-10', paymentMethodId: 'pm_visa' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_free', set: { providerId: 'prov_openai', name: 'Credits', status: 'active', cycle: 'usage', nextRenewalAt: '2026-12-12' } },
  ];
  return core.applyOps(core.emptyDb(), ops, 'test', NOW).db;
}
const sub = (db, id) => db.subscriptions.find((s) => s.id === id);
const apply = (db, ops) => core.applyOps(db, ops, 'test', NOW).db;
const bank = (db, id, set) => apply(db, [{ op: 'upsert', c: 'transactions', id, set: Object.assign({ type: 'charge', recon: 'unmatched', paymentMethodId: 'pm_visa' }, set) }]);

test('paid: one ledger entry and the plan moves one cycle', () => {
  const db = seed(), r = core.payOps(db, 'sub_plus', { nowMs: NOW, ev: 'ev_t' });
  assert.equal(r.ok, true);
  const after = apply(db, r.ops);
  assert.equal(sub(after, 'sub_plus').nextRenewalAt, '2027-01-17');
  assert.equal(after.transactions.length, 1);
  const t = after.transactions[0];
  assert.equal(t.cycleKey, 'sub_plus@2026-12-17');
  assert.equal(t.recon, 'matched');
  assert.deepEqual(t.original, { amount: 20, currency: 'USD' });
  assert.equal(t.txnAt, '2026-12-06'); // paid early: dated today, not the due date
  assert.equal(core.validate(after).ok, true);
  assert.equal(core.ledger(after, null, null).length, 1);
});

test('paid: the same bill is never counted twice', () => {
  const db = seed(), r = core.payOps(db, 'sub_plus', { nowMs: NOW });
  const once = apply(db, r.ops), twice = core.applyOps(once, r.ops, 'test', NOW); // the same ops sent again (two tabs)
  assert.equal(twice.changes.length, 0);
  assert.equal(twice.db.transactions.length, 1);
  // the date is edited back by hand: the bill is still recorded, so "Paid" refuses
  const back = apply(once, [{ op: 'upsert', c: 'subscriptions', id: 'sub_plus', set: { nextRenewalAt: '2026-12-17' } }]);
  assert.equal(core.payOps(back, 'sub_plus', {}).error, 'already_paid');
});

test('paid: a plan without a price or a repeating cycle has no Paid', () => {
  const db = seed();
  assert.equal(core.payOps(db, 'sub_free', {}).error, 'no_cycle');
  assert.equal(core.payOps(apply(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_plus', set: { price: null } }]), 'sub_plus', {}).error, 'no_price');
  assert.equal(core.payOps(db, 'sub_missing', {}).error, 'no_plan');
});

test('overdue plans stay overdue until the owner acts; Paid moves them one cycle', () => {
  let db = seed();
  const late = T('2027-01-05T09:00:00+07:00');
  assert.equal(core.renewals(db, late, late + 30 * core.DAY).filter((e) => e.sub.id === 'sub_nf')[0].kind, 'overdue');
  assert.equal(sub(db, 'sub_nf').nextRenewalAt, '2026-12-10'); // nothing moved it
  const r = core.payOps(db, 'sub_nf', { nowMs: late });
  db = apply(db, r.ops);
  assert.equal(sub(db, 'sub_nf').nextRenewalAt, '2027-01-10');
  assert.equal(db.transactions[0].txnAt, '2026-12-10'); // an overdue bill is dated on its due day
  assert.equal(db.transactions[0].chargedVND, 260000);
  assert.equal(core.renewals(db, late, late + 30 * core.DAY).filter((e) => e.sub.id === 'sub_nf')[0].kind, 'charge');
});

test('match: a bank line for the next bill moves the plan once; Paid before it is replaced, not doubled', () => {
  const db0 = bank(seed(), 'txn_b1', { postedAt: '2026-12-17', merchant: 'OPENAI *CHATGPT', original: { amount: 20, currency: 'USD' } });
  // bank line first
  const m = core.matchOps(db0, 'txn_b1', 'sub_plus', { ev: 'ev_t' });
  assert.deepEqual(m.advance && [core.isoVN(m.advance.from).slice(0, 10), core.isoVN(m.advance.to).slice(0, 10)], ['2026-12-17', '2027-01-17']);
  const matched = apply(db0, m.ops);
  assert.equal(sub(matched, 'sub_plus').nextRenewalAt, '2027-01-17');
  assert.equal(matched.transactions[0].cycleKey, 'sub_plus@2026-12-17');
  // Paid first, bank line later
  const paid = apply(db0, core.payOps(db0, 'sub_plus', { nowMs: NOW }).ops);
  assert.equal(paid.transactions.length, 2);
  const m2 = core.matchOps(paid, 'txn_b1', 'sub_plus', {});
  assert.equal(m2.advance, null);
  assert.equal(m2.replaced, 'txn_paid_plus_20261217');
  const merged = apply(paid, m2.ops);
  assert.equal(sub(merged, 'sub_plus').nextRenewalAt, '2027-01-17'); // moved once, by Paid
  assert.equal(merged.transactions.length, 1); // the money is counted once
  assert.equal(merged.transactions[0].id, 'txn_b1');
  assert.equal(merged.transactions[0].cycleKey, 'sub_plus@2026-12-17');
  assert.equal(core.validate(merged).ok, true);
  // a second bank line in the same bill is only linked
  const dup = bank(merged, 'txn_b2', { postedAt: '2026-12-18', merchant: 'OPENAI *CHATGPT', original: { amount: 20, currency: 'USD' } });
  const m3 = core.matchOps(dup, 'txn_b2', 'sub_plus', {});
  assert.equal(m3.advance, null); assert.equal(m3.key, null);
  assert.equal(sub(apply(dup, m3.ops), 'sub_plus').nextRenewalAt, '2027-01-17');
});

test('match: a line from an older month is linked, the plan does not move', () => {
  const db = bank(seed(), 'txn_old', { postedAt: '2026-10-17', merchant: 'OPENAI *CHATGPT', original: { amount: 20, currency: 'USD' } });
  const m = core.matchOps(db, 'txn_old', 'sub_plus', {});
  assert.equal(m.advance, null);
  const after = apply(db, m.ops);
  assert.equal(sub(after, 'sub_plus').nextRenewalAt, '2026-12-17');
  assert.equal(after.transactions[0].subscriptionId, 'sub_plus');
  assert.equal(after.transactions[0].cycleKey, 'sub_plus@2026-10-17');
});

test('undo: invertOps puts the plan and the transactions back', () => {
  const db = seed(), r = core.payOps(db, 'sub_plus', { nowMs: NOW });
  const back = core.invertOps(db, r.ops), undone = apply(apply(db, r.ops), back);
  assert.equal(sub(undone, 'sub_plus').nextRenewalAt, '2026-12-17');
  assert.equal(undone.transactions.length, 0);
  // undo of a match that replaced a Paid entry brings the entry and the open bank line back
  const d0 = bank(seed(), 'txn_b1', { postedAt: '2026-12-17', merchant: 'OPENAI *CHATGPT', original: { amount: 20, currency: 'USD' } });
  const paid = apply(d0, core.payOps(d0, 'sub_plus', { nowMs: NOW }).ops), m = core.matchOps(paid, 'txn_b1', 'sub_plus', {});
  const un = apply(apply(paid, m.ops), core.invertOps(paid, m.ops));
  assert.deepEqual(un.transactions.map((x) => x.id).sort(), ['txn_b1', 'txn_paid_plus_20261217']);
  const b1 = un.transactions.find((x) => x.id === 'txn_b1');
  assert.equal(b1.recon, 'unmatched'); assert.equal(b1.subscriptionId, undefined); assert.equal(b1.cycleKey, undefined);
  assert.equal(sub(un, 'sub_plus').nextRenewalAt, '2027-01-17');
  assert.equal(core.validate(un).ok, true);
});

test('ranking: "OPENAI *CHATGPT" puts the plan named ChatGPT first, in any plan order', () => {
  const db = bank(seed(), 'txn_b1', { postedAt: '2026-12-17', merchant: 'OPENAI *CHATGPT', original: { amount: 20, currency: 'USD' } });
  const c = core.matchCandidates(db, db.transactions[0]);
  assert.equal(c[0].sub.id, 'sub_plus');
  assert.ok(c[0].why.includes('plan_name') && c[0].why.includes('merchant'));
  assert.equal(c[1].sub.id, 'sub_api'); // both reach the cap of 100; the order is what counts
  const flipped = Object.assign({}, db, { subscriptions: db.subscriptions.slice().reverse() });
  assert.equal(core.matchCandidates(flipped, flipped.transactions[0])[0].sub.id, 'sub_plus');
});

test('ranking: other merchants work by the same words, amount and date; a prepared index gives the same answer', () => {
  let db = bank(seed(), 'txn_nf', { postedAt: '2026-12-11', merchant: 'NETFLIX.COM 866-579', original: { amount: 260000, currency: 'VND' }, chargedVND: 260000 });
  db = bank(db, 'txn_x', { postedAt: '2026-12-02', merchant: 'GROCERY MART', paymentMethodId: null, original: { amount: 5, currency: 'USD' } });
  const nf = db.transactions.find((x) => x.id === 'txn_nf'), prep = core.matchPrep(db);
  assert.equal(core.matchCandidates(db, nf)[0].sub.id, 'sub_nf');
  assert.deepEqual(core.matchCandidates(db, nf, prep), core.matchCandidates(db, nf));
  assert.equal(core.matchCandidates(db, db.transactions.find((x) => x.id === 'txn_x'), prep).length, 0);
});

test('the match button names the plan, in both languages', async () => {
  const [en, vi] = await Promise.all([import('../ui/i18n/en.js'), import('../ui/i18n/vi.js')]);
  const E = en.default || en.en || Object.values(en)[0], V = vi.default || vi.vi || Object.values(vi)[0];
  assert.match(E['match.match_to'], /\{name\}/); assert.match(V['match.match_to'], /\{name\}/);
  assert.equal(E['match.match_to'].replace('{name}', 'ChatGPT Plus'), 'Match to ChatGPT Plus');
  assert.equal(V['match.match_to'].replace('{name}', 'ChatGPT Plus'), 'Khớp với ChatGPT Plus');
});

// ---------- cancel renewal, renew again, reactivate ----------
test('cancel until the end of the period: plan keeps running, nothing is charged after it, drop is decided', () => {
  const db = seed(), r = core.cancelOps(db, 'sub_plus', 'end', { nowMs: NOW, ev: 'ev_t' });
  assert.equal(r.ok, true);
  const after = apply(db, r.ops), s = sub(after, 'sub_plus');
  assert.equal(s.status, 'canceling'); assert.equal(s.autoRenew, false);
  assert.equal(s.cancelsAt, '2026-12-17'); assert.deepEqual(s.renewDecision, { value: 'drop', for: '2026-12-17' });
  assert.equal(core.validate(after).ok, true);
  const ev = core.renewals(after, NOW, NOW + 60 * core.DAY).filter((e) => e.sub.id === 'sub_plus');
  assert.deepEqual(ev.map((e) => e.kind), ['cancels']); // no charge after the end date
});

test('cancel today: status canceled, autoRenew off; no end-of-period choice without a date', () => {
  const db = seed(), after = apply(db, core.cancelOps(db, 'sub_plus', 'now', { nowMs: NOW }).ops), s = sub(after, 'sub_plus');
  assert.equal(s.status, 'canceled'); assert.equal(s.autoRenew, false); assert.equal(s.cancelsAt, '2026-12-06');
  assert.equal(core.renewals(after, NOW, NOW + 60 * core.DAY).filter((e) => e.sub.id === 'sub_plus').length, 0);
  const nodate = apply(db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_plus', unset: ['nextRenewalAt'] }]);
  assert.equal(core.cancelOps(nodate, 'sub_plus', 'end', {}).error, 'no_date');
  assert.equal(core.cancelOps(after, 'sub_plus', 'now', {}).error, 'bad_status');
  assert.equal(core.cancelOps(db, 'sub_missing', 'now', {}).error, 'no_plan');
});

test('renew again and reactivate clear the end date and the drop decision; undo restores the cancel', () => {
  const db = seed(), canceled = apply(db, core.cancelOps(db, 'sub_plus', 'end', { nowMs: NOW }).ops);
  const back = sub(apply(canceled, core.resumeOps(canceled, 'sub_plus', {}).ops), 'sub_plus');
  assert.equal(back.status, 'active'); assert.equal(back.autoRenew, true); assert.equal(back.cancelsAt, null); assert.equal(back.renewDecision, null);
  assert.equal(back.nextRenewalAt, '2026-12-17');
  const stopped = apply(db, core.cancelOps(db, 'sub_plus', 'now', { nowMs: NOW }).ops), re = sub(apply(stopped, core.resumeOps(stopped, 'sub_plus', {}).ops), 'sub_plus');
  assert.equal(re.status, 'active'); assert.equal(re.cancelsAt, null);
  assert.equal(core.resumeOps(db, 'sub_plus', {}).error, 'bad_status');
  const c = core.cancelOps(db, 'sub_plus', 'end', { nowMs: NOW }), undone = sub(apply(apply(db, c.ops), core.invertOps(db, c.ops)), 'sub_plus');
  assert.equal(undone.status, 'active'); assert.equal(undone.cancelsAt, undefined); assert.equal(undone.renewDecision, undefined); assert.equal(undone.autoRenew, undefined);
});

test('validate: cycleKey shape, markedPaid type, one transaction per bill', () => {
  const db = seed();
  const codes = (d) => core.validate(d).errors.map((e) => e.code);
  const ok = bank(db, 'txn_a', { cycleKey: 'sub_plus@2026-12-17', markedPaid: true });
  assert.deepEqual(codes(ok), []);
  // two charges on one bill
  const dup = bank(ok, 'txn_b', { cycleKey: 'sub_plus@2026-12-17' });
  assert.deepEqual(codes(dup), ['duplicate_cycle_key']);
  const e = core.validate(dup).errors[0];
  assert.deepEqual(e.params, { key: 'sub_plus@2026-12-17', other: 'txn_a' });
  // a refund on the same bill does not count
  assert.deepEqual(codes(bank(ok, 'txn_r', { type: 'refund', cycleKey: 'sub_plus@2026-12-17' })), []);
  // wrong shapes
  assert.deepEqual(codes(bank(db, 'txn_c', { cycleKey: 'plus 2026-12-17' })), ['bad_pattern']);
  assert.deepEqual(codes(bank(db, 'txn_d', { markedPaid: 'yes' })), ['bad_boolean']);
});

test('January 31 Paid and bank match count once and February advances to March 31', () => {
  let db = seed();
  const id = 'sub_plus';
  sub(db, id).nextRenewalAt = '2027-01-31';
  db = apply(db, core.payOps(db, id).ops);
  assert.equal(sub(db, id).nextRenewalAt, '2027-02-28');
  db = bank(db, 'txn_bank', { txnAt: '2027-01-31' });
  const legacy = structuredClone(db);
  delete sub(legacy, id).billingAnchorDay;
  for (const snapshot of [db, legacy]) {
    const matched = apply(snapshot, core.matchOps(snapshot, 'txn_bank', id).ops);
    assert.equal(sub(apply(matched, core.payOps(matched, id).ops), id).nextRenewalAt, '2027-03-31');
    assert.deepEqual(matched.transactions.map(t => [t.id, t.cycleKey]), [['txn_bank', 'sub_plus@2027-01-31']]);
  }
  db = apply(db, core.matchOps(db, 'txn_bank', id).ops);
  assert.equal(sub(apply(db, core.payOps(db, id).ops), id).nextRenewalAt, '2027-03-31');
});

test('undo checks written fields, whole created and deleted records, and settings', () => {
  const db = seed(), ops = core.payOps(db, 'sub_plus').ops.concat({ op: 'setting', key: 'custom', value: [1] });
  const after = apply(db, ops), inverse = core.invertOps(db, ops);
  const edited = structuredClone(after);
  sub(edited, 'sub_plus').name = 'Unrelated';
  assert.ok(core.canUndo(after, edited, inverse));
  sub(edited, 'sub_plus').nextRenewalAt = '2028-01-01';
  assert.equal(core.canUndo(after, edited, inverse), false);
  for (const change of [d => d.settings.custom.push(2), d => d.transactions[0].note = 'Edited']) {
    const current = structuredClone(after); change(current);
    assert.equal(core.canUndo(after, current, inverse), false);
  }
  assert.equal(Object.hasOwn(apply(after, inverse).settings, 'custom'), false);
  const remove = [{ op: 'delete', c: 'transactions', id: after.transactions[0].id }];
  assert.equal(core.canUndo(apply(after, remove), after, core.invertOps(after, remove)), false);
});

test('ranking: a merchant confirmed for one plan before is proposed for that plan again, whatever the order number', () => {
  const line = (id, n, amount) => ({ postedAt: '2026-12-1' + n, merchant: 'PADDLE.NET* TOOLBOX ' + id + '8842' + n, paymentMethodId: null, original: { amount, currency: 'USD' } });
  let db = bank(seed(), 'txn_old', line('A', 1, 20));
  const fresh = bank(db, 'txn_new', line('B', 2, 20)).transactions.find((x) => x.id === 'txn_new');
  assert.equal(core.matchCandidates(db, fresh).some((c) => c.why.includes('matched_before')), false);
  db = apply(db, core.matchOps(db, 'txn_old', 'sub_plus', {}).ops);
  const best = core.matchCandidates(db, fresh)[0];
  assert.equal(best.sub.id, 'sub_plus');
  assert.ok(best.why.includes('matched_before'));
  const row = (set) => reviewRows(db, [{ set: { ...fresh, ...set } }], new Map())[0];
  assert.equal(row({}).plan.id, 'sub_plus');
  assert.equal(row({ original: { amount: 95, currency: 'USD' } }).plan, null, 'another amount is asked about');
  // the same text matched to a second plan says nothing any more
  db = bank(db, 'txn_other', line('C', 3, 20));
  db = apply(db, core.matchOps(db, 'txn_other', 'sub_api', {}).ops);
  assert.equal(core.matchCandidates(db, fresh).some((c) => c.why.includes('matched_before')), false);
});

test('ranking: merchants that share their first two words are two merchants', () => {
  const line = (merchant) => ({ postedAt: '2026-12-11', merchant, paymentMethodId: null, original: { amount: 20, currency: 'USD' } });
  let db = bank(seed(), 'txn_old', line('EXAMPLE CLOUD STORAGE 8841'));
  db = apply(db, core.matchOps(db, 'txn_old', 'sub_plus', {}).ops);
  const before = (merchant) => core.matchCandidates(db, { id: 'txn_x', type: 'charge', ...line(merchant) }).some((c) => c.why.includes('matched_before'));
  assert.equal(before('EXAMPLE CLOUD STORAGE 9953'), true);
  assert.equal(before('EXAMPLE CLOUD HOSTING 9953'), false);
});
