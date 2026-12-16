// The plan drawer offers cancel / renew again / reactivate, a canceled plan can be shown again in the tables, and a plan that runs to the end of its period says until when.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });

const { S } = await import('../ui/state.js');
const { drawer } = await import('../ui/drawer.js');
const { vAI } = await import('../ui/views/ai.js');
const { vSubs } = await import('../ui/views/subs.js');
const { setLang } = await import('../ui/lib/i18n.js');

const NOW = core.parseT('2026-12-06T09:00:00+07:00');
function load() {
  const ops = [
    { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', capturedAt: '2026-12-06' } },
    { op: 'upsert', c: 'providers', id: 'prov_x', set: { name: 'Acme AI', kind: 'ai' } },
    { op: 'upsert', c: 'accounts', id: 'acct_x', set: { providerId: 'prov_x' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_live', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Live Plan', status: 'active', cycle: 'monthly', category: 'ai', price: { amount: 20, currency: 'USD' }, nextRenewalAt: '2026-12-17' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_end', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Ending Plan', status: 'canceling', autoRenew: false, cancelsAt: '2027-01-05', nextRenewalAt: '2027-01-05', cycle: 'monthly', category: 'ai', price: { amount: 20, currency: 'USD' } } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_off', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Stopped Plan', status: 'canceled', cycle: 'monthly', category: 'ai', price: { amount: 20, currency: 'USD' } } },
  ];
  S.db = core.applyOps(core.emptyDb(), ops, 'test', NOW).db; S.base = S.db; S.mode = 'ro'; S.pending = []; S._ix = null; S.showCanc = {};
}
const open = (id, ask) => { S.drawer = { c: 'subscriptions', id, ask: !!ask }; return drawer(); };

test('drawer: an active plan can be canceled, with the choice shown inline and the end date in it', () => {
  setLang('en'); load();
  assert.match(open('sub_live'), /data-act="cancel-ask"/);
  assert.doesNotMatch(open('sub_live'), /data-act="cancel-go"/);
  const ask = open('sub_live', true);
  assert.match(ask, /data-act="cancel-go"[^>]*data-v="end"/); assert.match(ask, /data-v="now"/); assert.match(ask, /data-act="cancel-no"/);
  assert.match(ask, /Use it until the end of this period, until Dec 17, 2026/);
  load(); S.db = core.applyOps(S.db, [{ op: 'upsert', c: 'subscriptions', id: 'sub_live', unset: ['nextRenewalAt'] }], 't').db; S._ix = null;
  assert.doesNotMatch(open('sub_live', true), /data-v="end"/); // no date: no "until the end" choice
});

test('drawer: a plan that runs to its end date can renew again; a canceled plan can be reactivated', () => {
  setLang('en'); load();
  const end = open('sub_end');
  assert.match(end, /Active until Jan 5, 2027/); assert.match(end, /data-act="resume"[^>]*>.*Renew again/s); assert.doesNotMatch(end, /cancel-ask/);
  assert.match(open('sub_off'), /Reactivate/);
  setLang('vi'); assert.match(open('sub_end'), /Gia hạn lại/); assert.match(open('sub_live'), /Hủy gia hạn/); assert.match(open('sub_off'), /Bật lại gói/);
});

test('account drawer: a plan that runs to its end date reads "Ending · until <date>", not "Canceled"', () => {
  setLang('en'); load();
  S.drawer = { c: 'accounts', id: 'acct_x' };
  const html = drawer();
  const li = (name) => html.split('<li').find((x) => x.includes(name));
  assert.match(li('Ending Plan'), /Ending · until Jan 5, 2027/); assert.doesNotMatch(li('Ending Plan'), /Canceled/);
  assert.match(li('Stopped Plan'), /Canceled/);
});

test('tables: canceled plans are hidden by default and come back with one click, on the AI page and the page of a group', () => {
  setLang('en'); load(); S.drawer = null; S.subsGroup = 'apps';
  const ai0 = vAI(); assert.doesNotMatch(ai0, /Stopped Plan/); assert.match(ai0, /Show canceled plans \(1\)/);
  S.showCanc.ai = true; const ai1 = vAI(); assert.match(ai1, /Stopped Plan/); assert.match(ai1, /Hide canceled plans/);
  S.db = core.applyOps(S.db, ['sub_live', 'sub_end', 'sub_off'].map(id => ({ op: 'upsert', c: 'subscriptions', id, set: { category: 'saas' } })), 't').db; S._ix = null;
  assert.doesNotMatch(vAI(), /Live Plan|Stopped Plan/, 'a plan that is not AI is not on the AI page');
  const p0 = vSubs(); assert.doesNotMatch(p0, /Stopped Plan/); assert.match(p0, /data-act="showcanc" data-v="subs"/);
  S.showCanc.subs = true; assert.match(vSubs(), /Stopped Plan/);
  // what the totals count does not change
  assert.equal(core.recurring(S.db).monthly, core.recurring(core.applyOps(S.db, [{ op: 'delete', c: 'subscriptions', id: 'sub_off' }], 't').db).monthly);
});
