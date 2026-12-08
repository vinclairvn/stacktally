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
  assert.equal(core.reportCurrencyOf(db), 'VND');
  assert.equal(core.budgetStatus(db, 2026, 12)[0].limit, 5000000);
});

test('migration preserves implicit VND on record money, including zero', () => {
  const db = ws({}, [prov, plan('sub_a', 100000)]);
  db.meta.schemaVersion = 1;
  core.migrate(db);
  assert.equal(core.reportCurrencyOf(db), 'VND');
  assert.equal(db.subscriptions[0].price.currency, 'VND');
  assert.equal(core.recurring(db).monthly, 100000);
  assert.equal(core.toReport(db, db.subscriptions[0].price, null, 'USD').amount, null);

  db.meta.schemaVersion = 1;
  db.subscriptions[0].expectedRenewal = { amount: 0 };
  db.domains.push({ renewalPrice: { amount: 1 } });
  db.transactions.push({ original: { amount: 2 } });
  db.invoices.push({ total: { amount: 3 } });
  db.hostings.push({ price: { amount: 4 }, renewalPrice: { amount: 5, currency: 'EUR' } });
  core.migrate(db);
  for (const m of [db.subscriptions[0].expectedRenewal, db.domains[0].renewalPrice,
    db.transactions[0].original, db.invoices[0].total, db.hostings[0].price]) assert.equal(m.currency, 'VND');
  assert.equal(db.hostings[0].renewalPrice.currency, 'EUR');
});

test('CSV imports prefer row, then profile, then VND even with USD reports', () => {
  const db = ws({ reportCurrency: 'USD' });
  const profile = { id: 'demo', cols: { date: 0, amount: 1 } };
  function row(currency = '') {
    return core.csvToOps(db, 'date,amount,currency\n2026-01-01,123,' + currency, profile).ops[0].set;
  }
  assert.equal(row().original.currency, 'VND');
  assert.equal(row().chargedVND, 123);
  profile.currency = 'EUR';
  assert.equal(row().original.currency, 'EUR');
  assert.equal(row().chargedVND, null);
  profile.cols.currency = 2;
  assert.equal(row('VND').chargedVND, 123);
  assert.equal(row(' ').original.currency, 'EUR');
});

test('future direct and inverse quotes compete by earliest date; cross dates follow leg order', () => {
  const db = ws({ fx: [{ date: '2026-01-20', EUR_USD: 7, USD_CAD: 2 }, { date: '2026-01-05', USD_EUR: 0.5 }] });
  const at = T('2026-01-01');
  assert.equal(core.fxRate(db, 'EUR', 'USD', at), 2);
  for (const day of [at, T('2026-01-10')]) {
    const info = core.fxInfo(db, 'EUR', 'CAD', day);
    assert.deepEqual(info.dates, ['2026-01-05', '2026-01-20']);
    assert.equal(info.date, '2026-01-20');
    assert.equal(info.after, true);
    assert.deepEqual(core.toReport(db, { amount: 1, currency: 'EUR' }, day, 'CAD').fxDates, info.dates);
  }
});

test('decimal currency ties round away from zero for conversion and display', () => {
  const db = ws({ reportCurrency: 'USD' });
  for (const sign of [1, -1]) {
    assert.equal(core.toReport(db, { amount: sign * 1.005, currency: 'USD' }).amount, sign * 1.01);
    assert.equal(core.formatMoney(sign * 1.005, 'USD'), sign < 0 ? '-$1.01' : '$1.01');
  }
});

test('paid totals count matching unknowns and flag an unknown refund, including split budgets', () => {
  const db = ws({ reportCurrency: 'USD', fx: [{ date: '2026-01-01', EUR_USD: 2 }] });
  db.subscriptions.push({ id: 'sub_a', projectIds: ['proj_a', 'proj_b'] });
  db.settings.budgets.push({ scope: 'project', key: 'proj_a', monthly: 100 });
  const r = core.monthRange(2026, 1);
  db.transactions.push({ type: 'charge', subscriptionId: 'sub_a', postedAt: '2026-01-01', original: { amount: 10, currency: 'EUR' } });
  db.invoices.push({ status: 'paid', subscriptionId: 'sub_a', date: '2026-01-01' });
  for (const partial of [false, true]) {
    if (partial) db.transactions.push({ type: 'refund', subscriptionId: 'sub_a', postedAt: '2026-01-01', original: { amount: 9, currency: 'JPY' } });
    const budget = core.budgetStatus(db, 2026, 1)[0];
    assert.equal(budget.used, 10);
    for (const item of [budget, core.spend(db, r.from, r.to), core.spendByMonth(db, r.from, r.to)[0],
      core.forecastMonth(db, 2026, 1, r.to)]) {
      assert.equal(item.unknown, partial ? 2 : 1);
      assert.equal(item.partial, partial);
      assert.equal(item.estimated, true);
    }
  }
});

test('variable prices mark both recurring and card totals as estimated', () => {
  const db = ws({}, [prov, plan('sub_a', 10, 'USD')]);
  db.paymentMethods.push({ id: 'pm_a' });
  db.projects.push({ id: 'proj_a' });
  Object.assign(db.subscriptions[0], { paymentMethodId: 'pm_a', projectIds: ['proj_a'], priceVaries: true });
  assert.equal(core.recurring(db).estimated, true);
  assert.equal(core.projectCosts(db).proj_a.estimated, true);
  assert.equal(core.concentrationRisks(db, T('2026-01-01'), {}).find(r => r.kind === 'card_hub').estimated, true);
});

test('layout validation rejects inherited object names as block ids', () => {
  for (const id of ['constructor', '__proto__', 'toString']) {
    assert.equal(core.validate(ws({ ui: { layout: { today: [{ id }] } } })).ok, false);
  }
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

test('formatMoney writes the narrow symbol: "$" and not "US$" in Vietnamese; a currency Intl does not know still prints', () => {
  assert.equal(core.formatMoney(11.99, 'USD', { locale: 'vi-VN' }), '11,99' + NB + '$');
  assert.equal(core.formatMoney(11.99, 'USD', { locale: 'en-US' }), '$11.99');
  assert.equal(core.formatMoney(25990, 'VND', { locale: 'vi-VN' }), '25.990' + NB + '₫');
  assert.equal(core.formatMoney(5, 'EUR', { locale: 'vi-VN' }), '5,00' + NB + '€');
  assert.equal(core.formatMoney(1234.5, 'USD', { locale: 'vi-VN', bare: true }), '1.235', 'bare stays a plain number');
  assert.match(core.formatMoney(5, 'xx', { locale: 'en-US' }), /^5\.00 xx$/);
});
