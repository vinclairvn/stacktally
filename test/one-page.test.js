// Each plan is listed on one page, and the parts of a total add up to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.location = { hash: '#/ledger' };
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });
const { setLang } = await import('../ui/lib/i18n.js');
const { S } = await import('../ui/state.js');
const { pageOf } = await import('../ui/render.js');
const { roundedParts, vLedger } = await import('../ui/views/ledger.js');
const { vDomains } = await import('../ui/views/domains.js');
const { vSubs } = await import('../ui/views/subs.js');
const { vAI } = await import('../ui/views/ai.js');
const { shell } = await import('../ui/shell.js');
const { drawer } = await import('../ui/drawer.js');

const usd = amount => ({ amount, currency: 'USD' });
function load(more = []) {
  const sub = (id, category, name, amount, x) => ({ op: 'upsert', c: 'subscriptions', id, set: { providerId: 'prov_x', name, category, status: 'active', cycle: 'monthly', price: amount == null ? null : usd(amount), ...x } });
  S.db = core.applyOps(core.emptyDb(), [
    { op: 'setting', key: 'reportCurrency', value: 'USD' },
    { op: 'upsert', c: 'providers', id: 'prov_x', set: { name: 'Acme', kind: 'other' } },
    { op: 'upsert', c: 'emails', id: 'em_a', set: { address: 'linh.home@example.com' } },
    { op: 'upsert', c: 'accounts', id: 'acct_a', set: { providerId: 'prov_x', platform: 'claude', loginEmailId: 'em_a', status: 'active' } },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_a', set: { label: 'Visa 4242', network: 'visa', last4: '4242' } },
    sub('sub_ai', 'ai', 'Max', 100, { accountId: 'acct_a', tier: 'Max 5x', paymentMethodId: 'pm_a' }), sub('sub_app', 'saas', 'Tunes', 10), sub('sub_host', 'hosting', 'Box server', 240, { cycle: 'term', termMonths: 24 }),
    sub('sub_reg', 'domain', 'Registrar fees', null, { cycle: null }), sub('sub_gone', 'hosting', 'Old server', 9, { status: 'canceled' }),
    { op: 'upsert', c: 'domains', id: 'dom_a', set: { name: 'one.test', registrarId: 'prov_x', subscriptionId: 'sub_reg', status: 'active', autoRenew: true, expiresAt: '2031-01-01', renewalPrice: usd(12) } },
    { op: 'upsert', c: 'domains', id: 'dom_b', set: { name: 'two.test', registrarId: 'prov_x', status: 'active', autoRenew: false, expiresAt: '2031-02-01', renewalPrice: usd(24) } }, ...more], 'test').db;
  S.base = S.db; S._ix = null; S.mode = 'rw'; S.pending = []; S.showCanc = {}; S.arrange = null; S.drawer = null; S.usage = null; S.domView = null;
}

test('the monthly total is the sum of its parts; a registrar plan whose domains carry the price is not "no price"', () => {
  load();
  const items = core.recurringItems(S.db), rec = core.recurring(S.db);
  assert.equal(rec.monthly, 100 + 10 + 10 + 1); assert.equal(rec.unknown, 0);
  assert.ok(Math.abs(items.reduce((s, x) => s + x.monthly, 0) - rec.monthly) < 0.005);
  assert.deepEqual(items.map(x => x.rec.id), ['sub_ai', 'sub_app', 'sub_host', 'dom_a']);
});

test('Spending: one row per group, the biggest first, each opening the page of that group; then the card that pays', () => {
  setLang('en'); load();
  const html = vLedger(), rows = html.split('<a class="fx-r').slice(1);
  assert.deepEqual(rows.map(x => /href="([^"]+)"/.exec(x)[1]), ['#/ai', '#/domains', '#/subs/apps']);
  assert.match(html, /fx-v num">[^<]*\$121\.00/); assert.match(rows[1], /1 hosting plan, 2 domains/); assert.match(rows[1], /\$11\.00/);
  assert.match(html, /Visa 4242[\s\S]*\$100\.00[\s\S]*Card not recorded[\s\S]*\$21\.00/);
});

test('a plan is listed on one page only: AI, Domains & Hosting or Other software', () => {
  setLang('en'); load(); S.subsGroup = 'apps';
  const at = { ai: vAI(), domains: vDomains(), apps: vSubs() };
  for (const [id, page] of [['acct_a', 'ai'], ['sub_app', 'apps'], ['sub_host', 'domains']])
    assert.deepEqual(Object.keys(at).filter(k => at[k].includes(':' + id + '"')), [page], id);
  assert.match(at.domains, /fx-v num">[^<]*\$132\.00/); assert.match(at.domains, /1 domain will not renew/);
  assert.ok(!at.domains.includes('Old server')); S.showCanc.hosting = true; assert.match(vDomains(), /Old server/);
});

test('rounded parts still add up to the rounded total; an exact part is left alone', () => {
  load(); assert.deepEqual(roundedParts([54, 13.3983, 10.9167], 78.31), [54, 13.4, 10.91]); assert.deepEqual(roundedParts([], 0), []);
});

test('old addresses lead to the page that has the plans now', () => {
  assert.deepEqual([pageOf('subs'), pageOf('subs', 'all'), pageOf('subs', 'ai'), pageOf('subs', 'domains'), pageOf('subs', 'apps'), pageOf('subs', 'grp_pets'), pageOf('cards')], ['ledger', 'ledger', 'ai', 'domains', 'subs', 'subs', 'ledger']);
});

test('sidebar: totals, then one entry per group, then the rest, with a line between them', () => {
  setLang('en'); load([{ op: 'upsert', c: 'subscriptions', id: 'sub_bill', set: { providerId: 'prov_x', name: 'Water', category: 'bill', status: 'active' } }]); S.view = 'subs'; S.subsGroup = 'apps';
  const html = shell(''), nav = html.slice(html.indexOf('class="nav"'), html.indexOf('</nav>'));
  assert.deepEqual([...nav.matchAll(/<a href="([^"]+)"|(nav-line)/g)].map(m => m[1] || '|').filter(x => x !== '#/settings/track'),
    ['#/today', '#/ledger', '|', '#/ai', '#/domains', '#/subs/apps', '#/subs/bills', '|', '#/accounts', '#/projects', '#/settings']);
  assert.match(nav, /href="#\/subs\/apps"[^>]*aria-current="page"/);
});

test('account panel: Sign in comes first, only while the account still needs it; the quota stands above the details', () => {
  setLang('en'); load(); S.drawer = { c: 'accounts', id: 'acct_a' };
  assert.ok(!drawer().includes('usage-signin'), 'no program that can sign in');
  S.usage = { tools: [{ adapter: 'claude-code', installed: true, candidates: [] }], sources: [], live: [] };
  const html = drawer(), acts = html.slice(html.indexOf('class="row"'));
  assert.ok(acts.indexOf('data-act="usage-signin" data-v="acct_a"') < acts.indexOf('data-act="edit"')); assert.match(html, /switch accounts on that page/);
  assert.ok(html.indexOf('<h2>Quota') > 0 && html.indexOf('<h2>Quota') < html.indexOf('<h2>Account'));
  S.usage.sources = [{ id: 'src', accountId: 'acct_a', adapter: 'claude-code', on: true, code: null }];
  assert.ok(!drawer().includes('usage-signin')); S.usage = null; S.drawer = null;
});

test('long lists fold: the first rows and one button that says what is hidden; a click shows them all', () => {
  setLang('en'); S.unfolded = {};
  const ops = []; for (let i = 0; i < 12; i++) ops.push({ op: 'upsert', c: 'subscriptions', id: 'sub_h' + i, set: { providerId: 'prov_x', name: 'Server ' + i, category: 'hosting', status: 'active', cycle: 'yearly', price: usd(12) } });
  for (let i = 0; i < 60; i++) ops.push({ op: 'upsert', c: 'domains', id: 'dom_x' + i, set: { name: 'x' + i + '.test', registrarId: 'prov_x', status: 'active' } });
  for (let i = 0; i < 9; i++) ops.push({ op: 'upsert', c: 'subscriptions', id: 'sub_g' + i, set: { providerId: 'prov_x', name: 'Own ' + i, groupId: 'grp_n' + i, status: 'active', cycle: 'monthly', price: usd(1) } });
  ops.unshift({ op: 'setting', key: 'tracking', value: { groups: ['apps', 'ai', 'domains', ...Array.from({ length: 9 }, (_, i) => 'grp_n' + i)], custom: Array.from({ length: 9 }, (_, i) => ({ id: 'grp_n' + i, name: 'Own group ' + i })) } });
  load(ops);
  const n = (html, re) => (html.match(re) || []).length;
  let html = vDomains();
  assert.equal(n(html, /data-open="subscriptions:/g), 8); assert.match(html, /data-v="hosting"[^>]*>Show 5 more</); assert.equal(n(html, /data-open="domains:/g), 40); assert.match(html, /data-v="domains"[^>]*>Show 22 more</);
  S.unfolded = { hosting: true, domains: true }; html = vDomains(); assert.equal(n(html, /data-open="domains:/g), 62); assert.equal(n(html, /data-open="subscriptions:/g), 13);
  html = vLedger(); assert.equal(n(html, /class="fx-r /g), 6); assert.match(html, /data-v="groups"[^>]*>Show 6 more \u00b7 \$6\.00</);
  S.unfolded = {};
});
