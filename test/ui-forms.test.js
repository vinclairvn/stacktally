// UI forms: the wizard saves "onboarded" at once on Skip, the add/edit form shows its errors inline (no native alert),
// the registrar list, the VND-only transaction fields, and the exchange-rate form.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

// the UI modules read the core and the page from globals; stubs are enough for these functions
globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.FormData = class { constructor(m) { this.m = m; } get(k) { const v = this.m[k]; return v === undefined ? '' : Array.isArray(v) ? v[0] : v; } getAll(k) { const v = this.m[k]; return v === undefined ? [] : Array.isArray(v) ? v : [v]; } };
const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url, body: init && init.body ? JSON.parse(init.body) : null }); return { status: 200, json: async () => ({ text: core.serialize(core.emptyDb()), rev: 1 }) }; };
globalThis.alert = () => { throw new Error('a native alert was used'); };
globalThis.confirm = () => { throw new Error('a native confirm was used'); };
globalThis.prompt = () => { throw new Error('a native prompt was used'); };

const { S } = await import('../ui/state.js');
const F = await import('../ui/lib/format.js');
const E = await import('../ui/editor.js');
const W = await import('../ui/wizard.js');
const SET = await import('../ui/lib/setup.js');
const ST = await import('../ui/views/settings.js');
const { commit } = await import('../ui/lib/api.js');
const { t } = await import('../ui/lib/i18n.js');

const EV = { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', ref: 'test', capturedAt: '2026-12-07' } };
function dbWith(extra) { return core.applyOps(core.emptyDb(), [EV].concat(extra || []), 'test').db; }

test('Skip on the first step writes "onboarded" through commit and saves at once, not after the 900 ms pause', async () => {
  S.db = core.emptyDb(); S.base = S.db; S.baseRev = 1; S.mode = 'rw'; S.pending = [];
  S.setup = SET.newDraft({ db: S.db, now: Date.parse('2026-12-07T10:00:00+07:00'), locale: 'en-US', tz: 420, t });
  calls.length = 0;
  assert.equal(W.setupAct('wz-skip', { dataset: {} }), true);
  assert.equal(S.setup, null, 'the dialog is closed');
  const saves = calls.filter((c) => c.url === '/api/ops'); // the page may also ask other things (the desktop icon)
  assert.equal(saves.length, 1, 'the save request went out in the same tick');
  assert.ok(saves[0].body.ops.some((o) => o.op === 'setting' && o.key === 'onboarded'), 'onboarded is in the saved ops');
});

test('commit: opt.quiet keeps the native alert away and leaves the issues for the form', () => {
  S.db = dbWith([{ op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Alpha', kind: 'saas' }, ev: 'ev_ui_manual' }]); S.base = S.db; S.mode = 'ro'; S.pending = [];
  const bad = [{ op: 'upsert', c: 'subscriptions', id: 'sub_x', set: { name: 'X' }, ev: 'ev_ui_manual' }]; // no provider, no status
  assert.equal(commit(bad, null, { quiet: true }), false);
  assert.ok(S.lastErrors.some((e) => e.code === 'missing_field' && e.params.field === 'providerId'));
  assert.throws(() => commit(bad), /native alert/, 'without quiet the old alert is still used by other callers');
});

test('required fields: the core list marks the form, and an empty one comes back with plain words', () => {
  S.db = dbWith([{ op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Alpha', kind: 'saas' }, ev: 'ev_ui_manual' }]); S._ix = null;
  S.modal = { c: 'subscriptions', preset: {} };
  const html = E.editor();
  assert.match(html, /<span>Provider<span class="req" aria-hidden="true"> \*<\/span><\/span><select name="providerId"[^>]* aria-required="true"/);
  assert.match(html, /<span>Status<span class="req"[^>]*> \*<\/span><\/span><select name="status" aria-required="true"/);
  assert.doesNotMatch(html, /Notes<span class="req"/);
  const miss = E.missingFields('subscriptions', { name: 'Notion' }, null);
  assert.deepEqual(miss.map((m) => m.name), ['providerId', 'status']);
  assert.equal(miss[0].msg, t('ed.err_pick'));
  assert.deepEqual(E.missingFields('subscriptions', { name: '' }, null).map((m) => m.name).sort(), ['name', 'providerId', 'status'], 'every empty required field is listed');
  assert.deepEqual(E.missingFields('subscriptions', { notes: 'x' }, { providerId: 'prov_a', name: 'N', status: 'active' }), [], 'an edit keeps the stored values');
  assert.deepEqual(E.missingProviderNames({ providerId: E.NEW_PROV }, new FormData({})).map((m) => m.name), ['providerId.newname']);
  assert.deepEqual(E.missingFields('usageObs', {}, null).map((m) => m.name), ['accountId', 'observedAt', 'resetWeekday']);
});

test('issues of the core land on their field in plain words; an issue with no field is a general line', () => {
  const errs = E.issueErrors([{ code: 'missing_field', at: 'subscriptions[0] sub_x', params: { field: 'providerId' } }, { code: 'bad_last4', at: 'paymentMethods[0] pm_x', params: { field: 'last4' } }, { code: 'bad_enum', at: 'x', params: {} }]);
  assert.equal(errs[0].name, 'providerId'); assert.equal(errs[0].msg, t('ed.err_fill'));
  assert.equal(errs[1].name, 'last4'); assert.doesNotMatch(errs[1].msg, /\[|pm_x/, 'no record id or index in the text');
  assert.equal(errs[2].name, null);
});

test('a domain registrar select offers registrars and hosting companies, keeps the chosen one, and has "+ New provider…"', () => {
  S.db = dbWith([
    { op: 'upsert', c: 'providers', id: 'prov_chat', set: { name: 'ChatGPT', kind: 'ai' }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'providers', id: 'prov_reg', set: { name: 'Namecheap', kind: 'registrar' }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'providers', id: 'prov_host', set: { name: 'Hostinger', kind: 'hosting' }, ev: 'ev_ui_manual' }]);
  S.modal = { c: 'domains', preset: {} };
  const html = E.editor(), sel = html.slice(html.indexOf('name="registrarId"'), html.indexOf('</select>', html.indexOf('name="registrarId"')));
  assert.match(sel, /Namecheap/); assert.match(sel, /Hostinger/); assert.doesNotMatch(sel, /ChatGPT/);
  assert.match(sel, /\+ New provider/);
  assert.match(html, /<option value="registrar" selected>/, 'a provider made here starts as a registrar');
  assert.deepEqual(E.providerChoices('domains', 'registrarId', 'prov_chat').map((p) => p.id), ['prov_chat', 'prov_reg', 'prov_host'], 'a stored registrar of another kind stays in the list');
  assert.equal(E.providerChoices('subscriptions', 'providerId', null).length, 3, 'other selects list every provider');
});

test('"VND charged" and "Bank fees" show only for a VND report currency or a record that has them', () => {
  S.db = dbWith([]); S._ix = null;
  F.setReportCurrency('USD');
  S.modal = { c: 'transactions', preset: {} };
  let html = E.editor();
  assert.doesNotMatch(html, /name="chargedVND"/); assert.doesNotMatch(html, /name="fees"/);
  // a hidden field is not read: the form has no control, and the record must not get a 0
  assert.deepEqual(E.readForm({ type: 'charge' }, 'transactions', null), { type: 'charge' });
  F.setReportCurrency('VND');
  html = E.editor();
  assert.match(html, /name="chargedVND"/); assert.match(html, /name="fees"/);
  F.setReportCurrency('USD');
  assert.equal(E.fieldShown('transactions', 'fees', { fees: 5000 }), true);
  assert.equal(E.fieldShown('transactions', 'fees', { fees: null }), false);
  assert.equal(E.fieldShown('subscriptions', 'fees', null), true);
});

test('the exchange-rate form saves a rate through commit, with no prompt; a bad rate stays as an error in the form', () => {
  S.db = dbWith([]); S.base = S.db; S.mode = 'ro'; S.pending = []; S.view = 'settings';
  F.setReportCurrency('VND');
  ST.fxOpen();
  assert.equal(S.fxForm.to, 'VND'); assert.equal(S.fxForm.from, 'USD');
  S.fxForm.rate = 'abc'; ST.fxSubmit();
  assert.equal(S.fxForm.err, t('set.fx_err_rate'));
  S.fxForm.err = null; S.fxForm.from = 'VND'; S.fxForm.rate = '1'; ST.fxSubmit();
  assert.equal(S.fxForm.err, t('set.fx_err_same'));
  S.fxForm.from = 'USD'; S.fxForm.rate = '25,990'; ST.fxSubmit();
  assert.equal(S.fxForm, null, 'saved and closed');
  const fx = S.db.settings.fx.at(-1);
  assert.equal(fx.USD_VND, 25990);
  F.setReportCurrency('USD');
});
