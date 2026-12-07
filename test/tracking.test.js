// What the user tracks: groups, settings.tracking, the groups in force, plans whose price changes, and hiding without losing data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import { keepUnknown, normalizeLayout, uiWith } from '../ui/lib/layout.js';
const T = (s) => core.parseT(s);
const apply = (db, ops) => core.applyOps(db, ops, 'test', T('2026-12-06T09:00:00+07:00')).db;
const prov = { op: 'upsert', c: 'providers', id: 'prov_x', set: { name: 'Someone', kind: 'other' } };
const sub = (id, set) => ({ op: 'upsert', c: 'subscriptions', id, set: Object.assign({ providerId: 'prov_x', name: id, status: 'active', cycle: 'monthly', price: { amount: 10, currency: 'USD' }, nextRenewalAt: '2026-12-20' }, set) });
const errs = (db) => core.validate(db).errors.map((e) => e.code);

test('every category maps to one group; domains, websites and hostings belong to domains', () => {
  const cats = core.SPEC.subscriptions.enums.category.filter(Boolean);
  for (const c of ['bill', 'insurance', 'membership', 'loan']) assert.ok(cats.includes(c), c);
  const of = (category, groupId) => core.groupOfPlan({ category, groupId });
  assert.deepEqual(['ai', 'domain', 'hosting', 'bill', 'insurance', 'membership', 'loan'].map((c) => of(c)), ['ai', 'domains', 'domains', 'bills', 'insurance', 'memberships', 'loans']);
  for (const c of ['saas', 'social', 'email', 'wp-license', 'other', null, undefined]) assert.equal(of(c), 'apps', String(c));
  assert.equal(of('bill', 'grp_pets'), 'grp_pets', 'a custom group wins over the category');
  assert.deepEqual(core.TRACK_GROUPS, ['apps', 'ai', 'domains', 'bills', 'insurance', 'memberships', 'loans']);
});

test('trackingOf: an empty workspace is just apps; a workspace like a real one gets ai, domains and apps; nothing is written', () => {
  const empty = core.emptyDb();
  assert.deepEqual(core.trackingOf(empty).groups, ['apps']);
  assert.equal(core.trackingOf(empty).inferred, true);
  const db = apply(empty, [prov, sub('sub_ai', { category: 'ai' }), sub('sub_saas', { category: 'saas' }), { op: 'upsert', c: 'domains', id: 'dom_a', set: { name: 'a.example' } }]);
  const before = JSON.stringify(db);
  const tr = core.trackingOf(db);
  assert.deepEqual(tr.groups, ['apps', 'ai', 'domains']);
  assert.deepEqual(tr.hidden, ['bills', 'insurance', 'memberships', 'loans']);
  assert.equal(tr.inferred, true);
  assert.equal(JSON.stringify(db), before, 'inferring does not touch the data');
  assert.equal(db.settings.tracking, undefined);
});

test('trackingOf: only the groups that have data; AI readings count as ai; a bill alone does not turn on apps', () => {
  const bills = apply(core.emptyDb(), [prov, sub('sub_phone', { category: 'bill' }), sub('sub_gym', { category: 'membership' })]);
  assert.deepEqual(core.trackingOf(bills).groups, ['bills', 'memberships']);
  const hosting = apply(core.emptyDb(), [prov, sub('sub_h', { category: 'hosting' })]);
  assert.deepEqual(core.trackingOf(hosting).groups, ['domains']);
  const usage = apply(core.emptyDb(), [{ op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'A', kind: 'ai' } }, { op: 'upsert', c: 'accounts', id: 'acct_a', set: { providerId: 'prov_a' } }, { op: 'upsert', c: 'usageObs', id: 'uo_a', set: { accountId: 'acct_a', observedAt: '2026-12-05' } }]);
  assert.deepEqual(core.trackingOf(usage).groups, ['ai']);
});

test('trackingOf: settings.tracking wins over the data, custom groups are listed, an unknown id is ignored', () => {
  let db = apply(core.emptyDb(), [prov, sub('sub_ai', { category: 'ai' })]);
  db = apply(db, [{ op: 'setting', key: 'tracking', value: { groups: ['bills', 'grp_pets'], custom: [{ id: 'grp_pets', name: 'Pet care' }] } }, sub('sub_pet', { groupId: 'grp_pets' })]);
  const tr = core.trackingOf(db);
  assert.deepEqual(tr.groups, ['bills', 'grp_pets']);
  assert.equal(tr.inferred, false);
  assert.deepEqual(tr.custom, [{ id: 'grp_pets', name: 'Pet care' }]);
  assert.ok(tr.hidden.includes('ai') && tr.hidden.includes('apps'));
  assert.equal(core.groupOn(db, 'ai'), false);
  assert.equal(core.groupOn(db, 'grp_pets'), true);
  assert.equal(core.groupOfPlan(db.subscriptions.find((s) => s.id === 'sub_pet')), 'grp_pets');
  assert.deepEqual(errs(db), []);
});

test('validate: each tracking problem has its own code, and a plan must point to a custom group that exists', () => {
  const base = core.emptyDb();
  const check = (value) => errs(Object.assign({}, base, { settings: Object.assign({}, base.settings, { tracking: value }) }));
  assert.deepEqual(check({ groups: ['apps', 'bills'], custom: [] }), []);
  assert.deepEqual(check('apps'), ['bad_tracking']);
  assert.deepEqual(check({ custom: [] }), ['bad_tracking']);
  assert.deepEqual(check({ groups: ['apps'], custom: 'x' }), ['bad_tracking']);
  assert.deepEqual(check({ groups: ['apps', 'pets'] }), ['unknown_tracking_group']);
  assert.deepEqual(check({ groups: ['apps', 'apps'] }), ['duplicate_tracking_group']);
  assert.deepEqual(check({ groups: ['apps'], custom: [{ id: 'pets', name: 'Pets' }] }), ['bad_tracking_custom']);
  assert.deepEqual(check({ groups: ['apps'], custom: [{ id: 'grp_a', name: '' }] }), ['bad_tracking_custom']);
  assert.deepEqual(check({ groups: ['apps'], custom: [{ id: 'grp_a', name: 'x'.repeat(41) }] }), ['bad_tracking_custom']);
  assert.deepEqual(check({ groups: ['apps'], custom: [{ id: 'grp_a', name: 'A' }, { id: 'grp_a', name: 'B' }] }), ['duplicate_tracking_group']);
  assert.deepEqual(check({ groups: ['grp_gone'], custom: [] }), ['unknown_tracking_group']);
  const db = apply(base, [prov, sub('sub_x', { groupId: 'grp_nope' })]);
  assert.deepEqual(errs(db), ['dangling_group']);
  assert.deepEqual(errs(apply(base, [prov, sub('sub_y', { priceVaries: 'yes' })])), ['bad_price_varies']);
  assert.deepEqual(errs(apply(base, [prov, sub('sub_z', { priceVaries: true }), sub('sub_w', { priceVaries: null })])), []);
  for (const code of ['bad_tracking', 'bad_tracking_custom', 'duplicate_tracking_group', 'unknown_tracking_group', 'dangling_group', 'bad_price_varies']) assert.ok(core.ERROR_CODES.includes(code), code);
});

test('priceVaries: the plan, the monthly total, the renewals and a converted column are marked estimated', () => {
  const db = apply(core.emptyDb(), [{ op: 'setting', key: 'reportCurrency', value: 'USD' }, prov, sub('sub_fixed', { category: 'bill' }), sub('sub_elec', { category: 'bill', priceVaries: true, price: { amount: 60, currency: 'USD' } })]);
  const fixed = db.subscriptions[0], elec = db.subscriptions[1];
  assert.equal(core.monthlyCost(db, fixed).estimated, false);
  assert.equal(core.monthlyCost(db, elec).estimated, true);
  assert.equal(core.monthlyCost(db, elec).amount, 60, 'the typical amount is the figure');
  const rec = core.recurring(db);
  assert.equal(rec.estimated, true);
  assert.equal(rec.monthly, 70);
  assert.equal(core.recurring(apply(db, [{ op: 'delete', c: 'subscriptions', id: 'sub_elec' }])).estimated, false);
  const ev = core.renewals(db, T('2026-12-06'), T('2027-01-10')).filter((e) => e.kind === 'charge');
  assert.deepEqual(ev.map((e) => [e.sub.id, e.estimated === true, e.varies === true]).sort(), [['sub_elec', true, true], ['sub_fixed', false, false]]);
  const col = core.convertColumn(db, [{ amount: 5, currency: 'USD' }, { amount: 60, currency: 'USD', estimated: true }], 'USD');
  assert.equal(col.total.estimated, true);
  assert.deepEqual(col.rows.map((r) => [r.estimated, !!r.varies]), [[false, false], [true, true]]);
  assert.equal(core.convertColumn(db, [{ amount: 5, currency: 'USD' }], 'USD').total.estimated, false);
});

test('hiding a group changes nothing in the data: records stay and the ledger still counts the money paid', () => {
  let db = apply(core.emptyDb(), [{ op: 'setting', key: 'reportCurrency', value: 'USD' }, { op: 'upsert', c: 'providers', id: 'prov_isp', set: { name: 'Net Co', kind: 'other' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_net', set: { providerId: 'prov_isp', name: 'Home internet', status: 'active', cycle: 'monthly', category: 'bill', price: { amount: 30, currency: 'USD' }, nextRenewalAt: '2026-12-18' } },
    { op: 'upsert', c: 'transactions', id: 'txn_net', set: { type: 'charge', postedAt: '2026-12-02', merchant: 'Net Co', original: { amount: 30, currency: 'USD' }, subscriptionId: 'sub_net' } },
    { op: 'upsert', c: 'domains', id: 'dom_a', set: { name: 'a.example', renewalPrice: { amount: 12, currency: 'USD' } } }]);
  const range = [T('2026-12-01'), T('2027-01-01')];
  const spendBefore = core.spend(db, range[0], range[1]).total, rowsBefore = core.ledger(db, range[0], range[1]).length;
  assert.equal(spendBefore, 30);
  const hidden = apply(db, [{ op: 'setting', key: 'tracking', value: { groups: ['apps'], custom: [] } }]);
  assert.deepEqual(core.trackingOf(hidden).groups, ['apps']);
  for (const c of core.COLLECTIONS.filter((c) => c !== 'audit')) assert.deepEqual(hidden[c], db[c], c + ' is untouched');
  assert.equal(core.spend(hidden, range[0], range[1]).total, spendBefore, 'the ledger still counts a hidden group');
  assert.equal(core.ledger(hidden, range[0], range[1]).length, rowsBefore);
  assert.equal(core.ledger(hidden, range[0], range[1])[0].category, 'bill');
  const back = apply(hidden, [{ op: 'setting', key: 'tracking', value: { groups: ['apps', 'bills', 'domains'], custom: [] } }]);
  assert.deepEqual(core.trackingOf(back).groups, ['apps', 'bills', 'domains'], 'turn a group back on and the records are there');
  assert.equal(back.subscriptions.length, 1);
  assert.deepEqual(errs(back), []);
});

test('layout: keepUnknown puts the entries of blocks the page did not build back where they were', () => {
  const saved = [{ id: 'aiquota', w: 1, hidden: false }, { id: 'upcoming', w: 2 }, { id: 'domains_exp', w: 1, hidden: true }, { id: 'todo', w: 2 }];
  const built = [{ id: 'todo', w: 2, hidden: false }, { id: 'upcoming', w: 2, hidden: false }];
  const kept = keepUnknown(saved, built);
  assert.deepEqual(kept.map((b) => b.id).sort(), ['aiquota', 'domains_exp', 'todo', 'upcoming']);
  assert.equal(kept[0].id, 'aiquota', 'a block that was first stays before everything');
  assert.equal(kept.find((b) => b.id === 'domains_exp').hidden, true);
  const inOrder = keepUnknown([{ id: 'a' }, { id: 'x' }, { id: 'b' }], [{ id: 'a', w: 1 }, { id: 'b', w: 1 }]);
  assert.deepEqual(inOrder.map((b) => b.id), ['a', 'x', 'b']);
  assert.deepEqual(keepUnknown(null, built), built);
  assert.deepEqual(keepUnknown([], built), built);
  // the page that hides a group builds fewer blocks: normalizeLayout drops the saved ids it does not know, keepUnknown puts them back when the user rearranges
  const defs = [{ id: 'upcoming', w: 2 }, { id: 'todo', w: 2 }];
  const norm = normalizeLayout(saved, defs);
  assert.deepEqual(norm.map((b) => b.id), ['upcoming', 'todo']);
  const saveBack = keepUnknown(saved, norm);
  assert.deepEqual(saveBack.map((b) => b.id).sort(), ['aiquota', 'domains_exp', 'todo', 'upcoming']);
  const ui = uiWith({ layout: { today: saved } }, 'today', saveBack);
  assert.equal(core.validate(Object.assign(core.emptyDb(), { settings: Object.assign(core.emptyDb().settings, { ui }) })).ok, true);
});
