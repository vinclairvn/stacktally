import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
globalThis.document = { documentElement: {}, getElementById: () => null, querySelector: () => null };
const { groupSlices } = await import('../ui/lib/donut.js');

test('group slices retain the exact minor-unit total from the selected month ledger', () => {
  const groups = ['apps', 'ai', 'domains', 'bills', 'insurance', 'memberships', 'loans'];
  const categories = ['saas', 'ai', 'domain', 'bill', 'insurance', 'membership', 'loan'];
  const db = core.emptyDb();
  db.settings.reportCurrency = 'USD';
  db.subscriptions = categories.map((category, i) => ({
    id: 'sub_' + i, category, ...(i === 0 ? { groupId: 'custom-test' } : {})
  }));
  db.transactions = groups.map((_, i) => ({
    id: 'tx_' + i, txnAt: '2026-05-12', subscriptionId: 'sub_' + i,
    original: { currency: 'USD', amount: (110 - i * 13) / 100 }
  }));
  db.transactions.push(
    { txnAt: '2026-05-13', type: 'refund', subscriptionId: 'sub_6', original: { currency: 'USD', amount: 0.75 } },
    { txnAt: '2026-05-14', original: { currency: 'USD', amount: 0.05 } },
    { txnAt: '2026-06-01', original: { currency: 'USD', amount: 42 } }
  );
  const { from, to } = core.monthRange(2026, 5);
  const rows = core.ledger(db, from, to);
  const { slices, total } = groupSlices(rows, db.subscriptions, 'USD');
  assert.equal(slices.length, 6);
  assert.deepEqual(slices[0], { id: 'custom-test', amount: 110 });
  assert.deepEqual(slices.at(-1), { id: null, amount: 7 });
  assert.equal(slices.reduce((sum, slice) => sum + slice.amount, 0), total);
  assert.equal(total, Math.round(core.spend(db, from, to).total * 100));
});

test('refund-only and unknown amounts keep their ledger meaning', () => {
  const { slices, total } = groupSlices([{ category: 'ai', amount: -20 }, { amount: null }], [], 'VND');
  assert.deepEqual(slices, [{ id: 'ai', amount: -20 }]);
  assert.equal(total, -20);
});
