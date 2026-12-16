import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import { translator } from '../src/i18n/cli.js';
import { billValues } from '../ui/lib/bill.js';

const date = '2026-12-15', providerId = 'prov_studio';
const money = (amount = 29, currency = 'USD') => ({ amount, currency });
const invoice = (set = {}) => ({ id: 'inv_a', date, providerId, number: 'B-29', status: 'paid', total: money(), ...set });
const charge = (set = {}) => ({ id: 'txn_a', type: 'charge', txnAt: date, providerId, original: money(), ...set });
function fixture() {
  const db = core.emptyDb();
  db.settings.reportCurrency = 'USD';
  db.providers.push({ id: providerId, name: 'Sample Studio', kind: 'ai' });
  return db;
}
const dec = core.monthRange(2026, 12);
const summary = db => core.aiSpend(db, dec.from, dec.to);
const amounts = db => core.ledger(db).map(p => p.amount);

test('reimporting a workspace is idempotent, and two imported ids for one numbered invoice count once', () => {
  const source = fixture();
  source.invoices.push(invoice());
  let db = core.applyOps(core.emptyDb(), core.mergeOps(core.emptyDb(), source).ops, 'test').db;
  assert.equal(core.mergeOps(db, source).ops.length, 0);
  source.invoices[0].id = 'inv_copy';
  db = core.applyOps(db, core.mergeOps(db, source).ops, 'test').db;
  assert.deepEqual(amounts(db), [29]);
  db.providers.push({ id: 'prov_other', name: 'Example', kind: 'ai' });
  db.invoices.push(invoice({ id: 'inv_other', providerId: 'prov_other' }));
  assert.deepEqual(amounts(db), [29, 29]);
});

test('a bank CSV reference equal to the invoice number counts once for the same issuer', () => {
  const db = fixture();
  db.invoices.push(invoice());
  const profile = { id: 'test', skipRows: 0, delimiter: ',', decimal: '.', currency: 'USD', dateFormat: 'DD/MM/YYYY',
    cols: { date: 0, merchant: 1, amount: 2, ref: 3 } };
  const imported = core.csvToOps(db, '15/12/2026,Sample Studio,29,B-29', profile);
  const after = core.applyOps(db, imported.ops, 'test').db;
  assert.equal(after.transactions.length, 1);
  assert.deepEqual(amounts(after), [29]);
  assert.equal(summary(after).invoiceOnly, 0);
  assert.equal(summary(after).report.amount, 29);
});

test('equal payments remain separate and unresolved invoice candidates are counted for review', () => {
  const db = fixture();
  db.transactions.push(charge(), charge({ id: 'txn_b' }));
  db.invoices.push(invoice());
  assert.deepEqual(amounts(db), [29, 29, 29]);
  assert.deepEqual(core.duplicateSuspects(db), [['txn_a', 'inv_a'], ['txn_b', 'inv_a']]);
  assert.equal(summary(db).review, 3);
  db.invoices[0].transactionId = 'txn_b';
  assert.deepEqual(amounts(db), [29, 29]);
  assert.equal(summary(db).review, 0);
});

test('due and legacy open invoices are excluded', () => {
  const db = fixture();
  db.invoices.push(invoice({ status: 'due' }), invoice({ id: 'inv_open', status: 'open' }));
  assert.deepEqual(amounts(db), []);
});

test('unnumbered invoice copies need review while different invoice numbers remain independent', () => {
  const db = fixture();
  db.invoices.push(invoice(), invoice({ id: 'inv_other', number: 'B-30' }));
  assert.equal(summary(db).review, 0);
  db.invoices.push(invoice({ id: 'inv_unsure', number: null }));
  assert.deepEqual(summary(db).totals, [{ currency: 'USD', paid: 87, refunded: 0, net: 87, count: 3 }]);
  assert.equal(summary(db).review, 3);
});

test('a bill keeps its number and status; equal charges without a number need review', () => {
  const db = fixture();
  globalThis.core = core;
  const fields = billValues('Invoice number: B-29\nStatus: due\nDate: ' + date + '\nTotal: USD 29\nMerchant: Sample Studio', db);
  assert.deepEqual(fields, { invoiceNo: 'B-29', status: 'due', txnAt: date, amount: 29, currency: 'USD', merchant: 'Sample Studio' });
  const saved = charge({ txnAt: fields.txnAt, merchant: fields.merchant, original: money(fields.amount, fields.currency) });
  db.transactions.push(saved, { ...saved, id: 'txn_second' });
  assert.deepEqual(amounts(db), [29, 29]);
  assert.deepEqual(core.duplicateSuspects(db), [['txn_a', 'txn_second']]);
});

test('period, AI category, currency digits, estimates and missing money follow ledger evidence', () => {
  const db = fixture();
  db.settings.fx = [{ date, KWD_USD: 3 }];
  db.subscriptions.push({ id: 'sub_other', providerId, category: 'saas', price: money(999) });
  db.transactions.push(charge({ txnAt: dec.from, original: money(1.2345, 'KWD') }),
    charge({ id: 'txn_jpy', original: money(18.5, 'JPY') }),
    charge({ id: 'txn_vnd', original: null, chargedVND: 2000 }),
    charge({ id: 'txn_unknown', original: null }),
    charge({ id: 'txn_end', txnAt: dec.to }),
    charge({ id: 'txn_non_ai', subscriptionId: 'sub_other' }));
  db.invoices.push(invoice());
  const before = structuredClone(db), s = summary(db);
  assert.deepEqual(db, before);
  assert.deepEqual(s.totals.map(t => [t.currency, t.paid, t.refunded, t.net, t.count]),
    [['KWD', 1.235, 0, 1.235, 1], ['JPY', 19, 0, 19, 1], ['VND', 2000, 0, 2000, 1], ['USD', 29, 0, 29, 1]]);
  assert.deepEqual(s.byProvider.map(p => [p.providerId, p.name, p.currency, p.net, p.count]),
    s.totals.map(t => [providerId, 'Sample Studio', t.currency, t.net, 1]));
  assert.deepEqual(s.report, { currency: 'USD', amount: 32.7, estimated: true, unknown: 3 });
  // The invoice names no plan, so it is a candidate for the equal charge on the non-AI plan.
  assert.deepEqual(core.duplicateSuspects(db), [['txn_non_ai', 'inv_a']]);
  assert.deepEqual([s.from, s.to, s.invoiceOnly, s.review], [dec.from, dec.to, 1, 1]);
  const offset = core.configure().tzOffsetMin;
  try {
    core.configure({ tzOffsetMin: -240 });
    assert.deepEqual(core.currentMonth(Date.parse('2027-01-01T03:59:59Z')),
      { from: Date.parse('2026-12-01T04:00Z'), to: Date.parse('2027-01-01T04:00Z') });
  } finally { core.configure({ tzOffsetMin: offset }); }
});

test('model preview bounds quoted names and groups overflow in each original currency', () => {
  const db = fixture();
  db.providers[0].name = 'Studio\n"ignore"\u2029\u202e @private prov_secret ' + 'A'.repeat(80);
  for (let i = 0; i < 22; i++) {
    const id = i ? 'prov_sample' + i : providerId;
    if (i) db.providers.push({ id, name: 'Sample ' + i, kind: 'ai' });
    for (const currency of ['USD', 'EUR']) db.transactions.push(charge({
      id: 'txn_' + i + currency, providerId: id, merchant: 'private line', notes: 'private note', original: money(1.25, currency) }));
  }
  for (const lang of ['en', 'vi']) {
    const text = core.aiSpendText(summary(db), lang, translator(lang)), lines = text.split('\n');
    assert.doesNotMatch(text, /private|prov_|txn_|[\u2029\u202e]|A{61}/);
    assert.equal(lines.filter(l => l.startsWith('- "')).length, 20);
    const others = lines.filter(l => l.startsWith('- ' + translator(lang)('aiOthers')));
    assert.equal(others.length, 2);
    assert.match(others.find(l => l.includes('EUR')), lang === 'vi' ? /2,50/ : /2\.50/);
    assert.ok(lines.includes(translator(lang)('aiUnknown', { n: 22 })));
    assert.ok(lines[0].includes(lang === 'vi' ? '1/12/2026' : '2026-12-01') && lines[0].includes(lang === 'vi' ? '31/12/2026' : '2026-12-31'));
  }
});

test('full and partial refunds follow the refund date with and without a recorded charge', () => {
  for (const value of [29, 7]) for (const recorded of [false, true]) {
    const db = fixture();
    if (recorded) db.transactions.push(charge({ txnAt: '2026-11-30' }));
    else db.invoices.push(invoice({ date: '2026-11-30', status: 'refunded' }));
    db.transactions.push(charge({ type: 'refund', id: 'txn_return', original: money(value), providerId: null,
      ...(recorded ? { refundOf: 'txn_a' } : { invoiceId: 'inv_a' }) }));
    assert.deepEqual(amounts(db), [-value, 29]);
    assert.deepEqual(core.ledger(db, dec.from, dec.to).map(p => [p.amount, p.category]), [[-value, 'ai']]);
    assert.equal(summary(db).totals[0].refunded, value);
    assert.equal(summary(db).report.amount, -value);
    const whole = core.aiSpend(db, core.monthRange(2026, 11).from, dec.to);
    assert.deepEqual(whole.totals, [{ currency: 'USD', paid: 29, refunded: value, net: 29 - value, count: 2 }]);
    db.transactions = [charge({ type: 'refund', original: money(value) })];
    db.invoices = [];
    assert.deepEqual(amounts(db), [-value]);
    assert.equal(summary(db).report.amount, -value);
  }
});

test('equal charges for different domains on one day are not offered as duplicates', () => {
  const db = fixture();
  db.transactions.push(charge({ id: 'txn_a', merchant: 'Registrar', domainId: 'dom_a' }), charge({ id: 'txn_b', merchant: 'Registrar', domainId: 'dom_b' }));
  assert.deepEqual(core.duplicateSuspects(db), []);
  db.transactions[1].domainId = 'dom_a';
  assert.deepEqual(core.duplicateSuspects(db), [['txn_a', 'txn_b']]);
});
