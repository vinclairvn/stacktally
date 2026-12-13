// The record editor (ui/editor.js): the currency list of a money field, untouched money left out of an upsert, and "+ New provider…".
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

// the UI modules read the core and the page from globals; a stub page is enough for the editor
globalThis.core = core;
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, documentElement: { dataset: {} }, querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
// FormData over a plain map { name: value | [values] } (the real one needs a form element); a control that is not there reads as empty
globalThis.FormData = class { constructor(m) { this.m = m; } get(k) { const v = this.m[k]; return v === undefined ? '' : Array.isArray(v) ? v[0] : v; } getAll(k) { const v = this.m[k]; return v === undefined ? [] : Array.isArray(v) ? v : [v]; } };

const { S } = await import('../ui/state.js');
const F = await import('../ui/lib/format.js');
const E = await import('../ui/editor.js');

test('datetime editor saves the displayed workspace time', () => {
  const previous = core.configure();
  try {
    for (const tzOffsetMin of [-210, 0, 345]) {
      core.configure({ tzOffsetMin });
      const instant = Date.parse('2026-12-01T01:15:00Z');
      const displayed = core.isoVN(instant).slice(0, 16);
      assert.equal(core.parseT(E.readForm({ observedAt: displayed }, 'usageObs', null).observedAt), instant);
    }
  } finally { core.configure(previous); }
});

const EV = { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', ref: 'test', capturedAt: '2026-12-07' } }; // what uiEvidence() adds on a fresh workspace
function dbWith(extra) {
  let db = core.emptyDb();
  db = core.applyOps(db, [EV, { op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Alpha', kind: 'saas' }, ev: 'ev_ui_manual' }].concat(extra || []), 'test').db;
  return db;
}

test('the currency list: stored currency first, then report currency, rate table, common ones, no repeats', () => {
  S.db = dbWith([{ op: 'setting', key: 'fx', value: [{ date: '2026-12-01', EUR_USD: 1.08, CHF_USD: 1.1, source: 't' }] }]);
  F.setReportCurrency('USD');
  const common = ['EUR', 'JPY', 'CAD', 'AUD', 'CHF', 'SGD', 'VND'];
  assert.deepEqual(E.currencyList('GBP'), ['GBP', 'USD'].concat(common), 'the common ones come before the rate table (EUR and CHF are in both)');
  assert.deepEqual(E.currencyList(null), ['USD', 'EUR', 'GBP'].concat(common.slice(1)));
  F.setReportCurrency('VND');
  assert.deepEqual(E.currencyList('NOK').slice(0, 4), ['NOK', 'VND', 'USD', 'EUR']);
  assert.deepEqual(E.currencyList('USD').slice(0, 3), ['USD', 'VND', 'EUR']);
  assert.equal(new Set(E.currencyList('EUR')).size, E.currencyList('EUR').length);
  F.setReportCurrency('USD');
});

test('editing only the notes of a GBP plan leaves the price out of the ops', () => {
  S.db = dbWith([{ op: 'upsert', c: 'subscriptions', id: 'sub_g', set: { name: 'Gamma', providerId: 'prov_a', status: 'active', cycle: 'monthly', price: { amount: 12.5, currency: 'GBP' }, notes: 'old' }, ev: 'ev_ui_manual' }]);
  F.setReportCurrency('USD');
  S._ix = null;
  const old = S.db.subscriptions.find((s) => s.id === 'sub_g');
  S.modal = { c: 'subscriptions', id: 'sub_g' };
  const html = E.editor();
  assert.match(html, /<option selected>GBP<\/option>/, 'the stored currency is offered and selected');
  // what the browser would send: every field as shown, notes changed
  const form = { name: 'Gamma', providerId: 'prov_a', status: 'active', cycle: 'monthly', 'price.amount': '12.5', 'price.currency': 'GBP', notes: 'new', 'expectedRenewal.amount': '', 'expectedRenewal.currency': 'GBP', projectIds: [] };
  const set = E.readForm(form, 'subscriptions', old);
  assert.deepEqual(set, { notes: 'new' });
  // a changed amount is written, with its currency
  const set2 = E.readForm(Object.assign({}, form, { 'price.amount': '13' }), 'subscriptions', old);
  assert.deepEqual(set2.price, { amount: 13, currency: 'GBP' });
  assert.equal('notes' in set2, true);
});

test('"+ New provider…": the provider is upserted first, then the plan points to it; the batch validates on an empty workspace', () => {
  S.db = dbWith();
  S.db.providers.length = 0; // no provider at all
  S._ix = null;
  S.modal = { c: 'subscriptions', preset: {} };
  const html = E.editor();
  assert.ok(html.includes('<option value="' + E.NEW_PROV + '" selected>'), 'with no provider the new-provider option is preselected');
  assert.match(html, /data-newprov-box="providerId" style="[^"]*display:grid/, 'and its fields are shown');
  const form = { name: 'Beta Tool', providerId: E.NEW_PROV, 'providerId.newname': ' Beta Inc ', 'providerId.newkind': 'saas', status: 'active', cycle: 'monthly', 'price.amount': '9', 'price.currency': 'USD' };
  const set = E.readForm(form, 'subscriptions', null);
  assert.equal(set.providerId, E.NEW_PROV);
  const np = E.newProviders(set, new FormData(form), 'note');
  assert.equal(np.bad, false);
  assert.equal(np.ops.length, 1);
  assert.deepEqual(np.ops[0].set, { name: 'Beta Inc', kind: 'saas' });
  assert.equal(np.ops[0].id, 'prov_beta_inc');
  assert.equal(set.providerId, 'prov_beta_inc');
  // one batch: evidence, provider, plan; applied to an empty workspace it validates
  let db = core.applyOps(core.emptyDb(), [EV].concat(np.ops, [{ op: 'upsert', c: 'subscriptions', id: 'sub_beta_tool', set, ev: 'ev_ui_manual', status: 'verified' }]), 'ui').db;
  assert.equal(core.validate(db).ok, true, JSON.stringify(core.validate(db).errors));
  assert.equal(db.subscriptions[0].providerId, db.providers[0].id);
  // the id is made unique against providers that exist, and a second new provider in the same batch
  S.db = db; S._ix = null;
  const np2 = E.newProviders({ providerId: E.NEW_PROV, registrarId: E.NEW_PROV }, new FormData({ 'providerId.newname': 'Beta Inc', 'registrarId.newname': 'Beta Inc' }), 'n');
  assert.equal(np2.ops[0].id, 'prov_beta_inc_2');
  assert.notEqual(np2.ops[0].id, np2.ops[1].id);
  assert.ok(!db.providers.some((p) => np2.ops.some((o) => o.id === p.id)));
  // no name = refused
  assert.equal(E.newProviders({ providerId: E.NEW_PROV }, new FormData({ 'providerId.newname': '  ' }), 'n').bad, true);
});

test('the verify chips on Today: one per name, a provider and its plan are one', async () => {
  const R = await import('../ui/lib/records.js');
  S.db = dbWith([{ op: 'upsert', c: 'subscriptions', id: 'sub_n', set: { name: 'Alpha Plus', providerId: 'prov_a', status: 'active', cycle: 'monthly' }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'subscriptions', id: 'sub_o', set: { name: 'Alpha Max', providerId: 'prov_a', status: 'active', cycle: 'monthly' }, ev: 'ev_ui_manual' }]);
  S._ix = null;
  const q = [{ c: 'providers', rec: S.db.providers[0], reasons: [] }, { c: 'subscriptions', rec: S.db.subscriptions[0], reasons: [] }, { c: 'subscriptions', rec: S.db.subscriptions[1], reasons: [] }];
  const g = R.verifyGroups(q);
  assert.equal(g.length, 1); assert.equal(g[0].name, 'Alpha'); assert.equal(g[0].items.length, 3); assert.equal(g[0].pv.id, 'prov_a');
  assert.deepEqual(R.verifyGroups([]).map((x) => x.name), []);
});

test('"+ New provider…": a name that matches a brand stores its logo slug, any other name stores none', () => {
  const np = E.newProviders({ providerId: E.NEW_PROV, registrarId: E.NEW_PROV }, new FormData({ 'providerId.newname': 'Spotify', 'registrarId.newname': 'Gamma Hosting' }), 'n');
  const up = np.ops.filter((o) => o.c === 'providers');
  assert.equal(up.find((o) => o.set.name === 'Spotify').set.logo, 'spotify');
  assert.equal('logo' in up.find((o) => o.set.name === 'Gamma Hosting').set, false);
  const db = core.applyOps(dbWith(), [{ op: 'upsert', c: 'providers', id: 'prov_s', set: up[0].set, ev: 'ev_ui_manual' }], 'ui');
  assert.deepEqual(core.validate(db.db).errors, []);
});
