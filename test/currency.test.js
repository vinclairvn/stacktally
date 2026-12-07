// Report currency tests: which currency the totals are in, how a rate is found, and how money is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
const T = (s) => core.parseT(s);
const NB = '\u00a0';

function ws(settings, ops = []) {
  let db = core.emptyDb();
  const base = Object.entries(settings).map(([key, value]) => ({ op: 'setting', key, value }));
  return core.applyOps(db, base.concat(ops), 'test', T('2026-12-06T09:00:00+07:00')).db;
}
const plan = (id, amount, currency, cycle = 'monthly') => ({ op: 'upsert', c: 'subscriptions', id, set: { providerId: 'prov_x', name: id, status: 'active', cycle, price: { amount, currency } } });
const prov = { op: 'upsert', c: 'providers', id: 'prov_x', set: { name: 'X', kind: 'saas' } };

test('reportCurrencyOf: the setting wins; else VND when the data has VND; else the most used currency; else USD', () => {
  assert.equal(core.reportCurrencyOf(ws({ reportCurrency: 'EUR', fx: [{ date: '2026-12-01', USD_VND: 26000 }] })), 'EUR');
  assert.equal(core.reportCurrencyOf(ws({ fx: [{ date: '2026-12-01', USD_VND: 26000 }] })), 'VND', 'an old workspace keeps VND');
  assert.equal(core.reportCurrencyOf(ws({}, [prov, plan('sub_a', 9, 'EUR'), plan('sub_b', 5, 'EUR'), plan('sub_c', 20, 'USD')])), 'EUR');
  assert.equal(core.reportCurrencyOf(ws({})), 'USD', 'an empty new workspace');
});

test('fxInfo: direct pair, inverse, cross through a shared currency; never a guess', () => {
  const db = ws({ fx: [{ date: '2026-12-01', USD_VND: 26000, EUR_USD: 1.1 }] });
  const at = T('2026-12-05');
  assert.equal(core.fxRate(db, 'USD', 'VND', at), 26000);
  assert.equal(core.fxRate(db, 'VND', 'USD', at), 1 / 26000);
  const cross = core.fxInfo(db, 'EUR', 'VND', at);
  assert.equal(Math.round(cross.rate), 28600); assert.equal(cross.via, 'USD');
  assert.equal(core.fxInfo(db, 'GBP', 'VND', at), null);
  assert.equal(core.fxRate(db, 'USD', 'USD', at), 1);
});

test('a rate dated after the money only stands in, and is marked', () => {
  const db = ws({ fx: [{ date: '2026-12-01', EUR_USD: 1.1 }] });
  const r = core.toReport(db, { amount: 10, currency: 'EUR' }, T('2026-06-01'), 'USD');
  assert.equal(r.amount, 11); assert.equal(r.estimated, true); assert.equal(r.fxAfter, true);
});

test('totals in USD: plans in USD add up as they are, a VND plan is converted, rounding follows the currency', () => {
  const db = ws({ reportCurrency: 'USD', fx: [{ date: '2026-12-01', USD_VND: 25000 }] }, [prov, plan('sub_a', 20, 'USD'), plan('sub_b', 250000, 'VND'), plan('sub_y', 120, 'USD', 'yearly')]);
  const r = core.recurring(db);
  assert.equal(r.currency, 'USD');
  assert.equal(r.monthly, 20 + 10 + 10);
  assert.equal(r.estimated, true, 'the VND plan went through a rate');
  assert.equal(core.toReport(db, { amount: 1, currency: 'VND' }, null).amount, 0.00, 'USD keeps 2 decimals');
  assert.equal(core.toReport(db, { amount: 333.333, currency: 'USD' }, null).amount, 333.33);
});

test('a missing rate leaves the total open (unknown), it is not counted as 0 silently', () => {
  const db = ws({ reportCurrency: 'USD' }, [prov, plan('sub_a', 20, 'USD'), plan('sub_e', 9, 'EUR')]);
  const r = core.recurring(db);
  assert.equal(r.monthly, 20); assert.equal(r.unknown, 1);
});

test('VND workspace: the bank number wins over the converted original', () => {
  const db = ws({ fx: [{ date: '2026-12-01', USD_VND: 26000 }] }, [{ op: 'upsert', c: 'transactions', id: 'txn_1', set: { type: 'charge', postedAt: '2026-12-03', original: { amount: 20, currency: 'USD' }, chargedVND: 527000 } }]);
  assert.equal(core.txnAmount(db, db.transactions[0]).amount, 527000);
  const usd = ws({ reportCurrency: 'USD', fx: [{ date: '2026-12-01', USD_VND: 26000 }] }, [{ op: 'upsert', c: 'transactions', id: 'txn_1', set: { type: 'charge', postedAt: '2026-12-03', original: { amount: 20, currency: 'USD' }, chargedVND: 527000 } }]);
  assert.equal(core.txnAmount(usd, usd.transactions[0]).amount, 20, 'in USD the original amount is the truth');
});

test('schema 1 -> 2: a budget in monthlyVND becomes { monthly, currency: VND } and keeps its number', () => {
  const old = core.emptyDb(); old.meta.schemaVersion = 1;
  old.settings.budgets = [{ id: 'b_category_ai', scope: 'category', key: 'ai', monthlyVND: 5000000 }];
  const db = core.migrate(old);
  assert.equal(db.meta.schemaVersion, 2);
  assert.deepEqual(db.settings.budgets[0], { id: 'b_category_ai', scope: 'category', key: 'ai', monthly: 5000000, currency: 'VND' });
});

test('budget limit in another currency is converted to the report currency', () => {
  const db = ws({ reportCurrency: 'USD', fx: [{ date: '2026-12-01', USD_VND: 25000 }], budgets: [{ id: 'b1', scope: 'category', key: 'ai', monthly: 2500000, currency: 'VND' }] });
  const b = core.budgetStatus(db, 2026, 12)[0];
  assert.equal(b.limit, 100); assert.equal(b.used, 0); assert.equal(b.pct, 0);
});

test('validate: reportCurrency must be a 3-letter code', () => {
  assert.equal(core.validate(ws({ reportCurrency: 'USD' })).ok, true);
  const v = core.validate(ws({ reportCurrency: 'dollars' }));
  assert.equal(v.ok, false); assert.equal(v.errors[0].code, 'bad_setting');
});

test('parseRate reads the number the way the language writes it', () => {
  assert.equal(core.parseRate('25,990', 'en'), 25990);
  assert.equal(core.parseRate('25.990', 'vi'), 25990);
  assert.equal(core.parseRate('1.08', 'en'), 1.08);
  assert.equal(core.parseRate('1,08', 'vi'), 1.08);
  assert.equal(core.parseRate('1,08', 'en'), 1.08);
  assert.equal(core.parseRate('abc', 'en'), null);
  assert.equal(core.parseRate('0', 'en'), null);
});

test('formatMoney: one formatter, Intl styles, short forms carry the currency', () => {
  assert.equal(core.formatMoney(1234.5, 'USD'), '$1,234.50');
  assert.equal(core.formatMoney(25700, 'USD', { compact: true }), '$25.7K');
  assert.equal(core.formatMoney(9999.5, 'USD', { compact: true }), '$9,999.50', 'under 10K stays in full');
  assert.equal(core.formatMoney(1234567, 'VND', { locale: 'vi-VN' }), '1.234.567' + NB + '₫');
  assert.equal(core.formatMoney(2500000, 'VND', { locale: 'vi-VN', compact: true, units: { k: NB + 'k', m: NB + 'tr', b: NB + 'tỷ' } }), '2,5' + NB + 'tr' + NB + '₫');
  assert.equal(core.formatMoney(2500000, 'VND', { compact: true, bare: true }), '2.5M');
  assert.equal(core.formatMoney(null, 'USD'), '—');
});
