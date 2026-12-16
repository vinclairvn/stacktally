// Plans and Domains share one toolbar: one amber primary per page, one tab component, one filter chip with icon and count, "Clear filters" only while a chip is on, no duplicate group or status select.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });

const { S } = await import('../ui/state.js');
const { vSubs } = await import('../ui/views/subs.js');
const { vDomains } = await import('../ui/views/domains.js');
const { tbState } = await import('../ui/lib/table.js');
const { setLang } = await import('../ui/lib/i18n.js');

const NOW = core.parseT('2026-12-06T09:00:00+07:00');
function load() {
  const ops = [
    { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', capturedAt: '2026-12-06' } },
    { op: 'upsert', c: 'providers', id: 'prov_x', set: { name: 'Acme AI', kind: 'ai' } },
    { op: 'upsert', c: 'providers', id: 'prov_r', set: { name: 'Demo Registrar', kind: 'registrar' } },
    { op: 'upsert', c: 'accounts', id: 'acct_x', set: { providerId: 'prov_x' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_a', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Live Plan', status: 'active', cycle: 'monthly', category: 'saas', price: { amount: 20, currency: 'USD' }, nextRenewalAt: '2026-12-17' }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'subscriptions', id: 'sub_b', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Stopped Plan', status: 'canceled', cycle: 'monthly', category: 'saas', price: { amount: 20, currency: 'USD' } }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'domains', id: 'dom_a', set: { name: 'example.test', registrarId: 'prov_r', status: 'active', autoRenew: false, expiresAt: '2027-01-17', renewalPrice: { amount: 10, currency: 'USD' } }, ev: 'ev_ui_manual' }
  ];
  S.db = core.applyOps(core.emptyDb(), ops, 'test', NOW).db; S.base = S.db; S.mode = 'ro'; S.pending = []; S._ix = null; S.showCanc = {}; S.subsGroup = 'apps'; S.domView = null; S.arrange = null;
  tbState('subs').chips = {}; tbState('domains').chips = {};
}
const count = (html, re) => (html.match(re) || []).length;

test('Other software and Domains: one amber primary, Arrange page, Export CSV and Export .ics once each', () => {
  setLang('en'); load();
  for (const [name, html, add] of [['Other software', vSubs(), 'Add plan'], ['Domains', vDomains(), 'Add domain']]) {
    assert.equal(count(html, /class="btn pri"/g), 1, name + ': one primary');
    assert.match(html, new RegExp('class="btn pri"[^>]*>.*?' + add), name + ': the primary is ' + add);
    assert.equal(count(html, /data-act="arrange"/g), 1, name);
    assert.equal(count(html, /data-act="export-ics"/g), 1, name);
    assert.equal(count(html, /data-act="csv" data-t="(subs|domains)"/g), 1, name);
  }
  assert.match(vDomains(), /data-act="new-host"[^>]*>.*?Add hosting/);
});

test('Other software: no group tabs, filter chips with icon and count, no group or status select', () => {
  setLang('en'); load();
  const html = vSubs();
  assert.ok(!html.includes('class="utabs"') && !html.includes('subgrp'), 'each group has its own page');
  const chips = html.match(/<button class="fchip[^"]*"[^>]*data-act="chip"[^>]*>.*?<\/button>/g) || [];
  assert.equal(chips.length, 4);
  for (const c of chips) { assert.match(c, /<svg class="ic"/); assert.match(c, /<b>\d+<\/b>/); }
  assert.ok(!/data-tsel="subs\.(status|group)"/.test(html), 'no status or group select');
  assert.ok(!/Any status|All groups/.test(html));
  assert.match(html, /data-act="showcanc"[^>]*>.*?Show canceled.*?<b>1<\/b>/, 'one "Show canceled (N)" chip');
  assert.ok(!/Show \d+ canceled|cancel\.show/.test(html));
});

test('Clear filters appears only while a chip is on; an active chip has the x', () => {
  setLang('en'); load();
  assert.ok(!vSubs().includes('data-act="tbclear"'));
  assert.ok(!vDomains().includes('data-act="tbclear"'));
  tbState('subs').chips.soon = true; tbState('domains').chips.off = true;
  const s = vSubs(), d = vDomains();
  assert.match(s, /data-act="tbclear" data-t="subs"[^>]*>Clear filters/);
  assert.match(d, /data-act="tbclear" data-t="domains"[^>]*>Clear filters/);
  assert.match(s, /<button class="fchip amber on"[^>]*aria-pressed="true">.*?<i class="fx">/);
  assert.match(d, /<button class="fchip red on"[^>]*aria-pressed="true">.*?<i class="fx">/);
  load();
});

test('Domains: registrar tabs with a logo and count, the view switch is the same tab component, six chips with icons', () => {
  setLang('en'); load();
  const html = vDomains();
  assert.equal(count(html, /<div class="utabs"/g), 2, 'registrar tabs and the view switch');
  assert.match(html, /<button data-act="reg" data-v="prov_r" class=""[^>]*>.*?Demo.*?<b class="n">1<\/b>/);
  assert.match(html, /data-act="domview" data-v="list" class="on"/);
  const chips = html.match(/<button class="fchip[^"]*"[^>]*data-act="chip"[^>]*>.*?<\/button>/g) || [];
  assert.equal(chips.length, 6);
  for (const c of chips) assert.match(c, /<svg class="ic"/);
  assert.ok(!/class="viewsw"|class="regtabs"/.test(html));
});

test('Vietnamese: the new texts exist in both languages', () => {
  setLang('vi'); load();
  const html = vSubs();
  assert.match(html, /Xuất \.ics/); assert.match(html, /Đang theo dõi 1 gói/);
  setLang('en');
});

test('CSS: the toolbar block sizes tabs and chips through the role tokens and wraps on a phone', () => {
  const css = fs.readFileSync(new URL('../ui/app.css', import.meta.url), 'utf8');
  const from = css.indexOf('/* Plans and Domains toolbars'), to = css.indexOf('/*', from + 10), block = css.slice(from, to < 0 ? undefined : to);
  assert.ok(block.length > 100);
  assert.match(block, /\.utabs button\{[^}]*min-height:var\(--h-seg\)[^}]*padding:0 var\(--px-seg\)[^}]*font-size:var\(--fs-seg\)/);
  assert.match(block, /\.utabs\{[^}]*flex-wrap:wrap/);
  assert.match(block, /\.fchip\.on,\.fchip\.on:hover\{[^}]*var\(--teal-soft\)[^}]*var\(--teal\)/);
  assert.match(block, /\.tb2\{display:flex;flex-wrap:wrap/);
  assert.match(block, /@media \(max-width:560px\)/);
  assert.ok(!/(?<![-\w])(height|font-size):\d/.test(block.replace(/\.(logo|tile|ic|fx)[^{]*\{[^}]*\}/g, '')), 'no literal height or font size for a role element');
});

test('Domains: one list, soonest first, each row with what happens next and the price of a year or a button to add it', () => {
  setLang('en'); load();
  const set = (id, x) => ({ op: 'upsert', c: 'domains', id, set: { registrarId: 'prov_r', status: 'active', ...x } });
  S.db = core.applyOps(S.db, [set('dom_far', { name: 'far-away.test', autoRenew: true, expiresAt: '2027-05-20', renewalPrice: { amount: 12, currency: 'USD' } }), set('dom_np', { name: 'no-price.test', autoRenew: true, expiresAt: '2027-03-01' }),
    { op: 'upsert', c: 'subscriptions', id: 'sub_own', set: { providerId: 'prov_r', name: 'Own plan', status: 'active', category: 'domain', cycle: 'term', termMonths: 24, price: { amount: 40, currency: 'USD' } } }, set('dom_own', { name: 'own-plan.test', autoRenew: true, expiresAt: '2027-06-20', subscriptionId: 'sub_own' })], 'test', NOW).db;
  S.base = S.db; S._ix = null;
  const rows = vDomains().split(/<div class="yr(?=[" ])/).slice(1).filter(x => x.includes('data-open="domains:'));
  assert.deepEqual(rows.map(x => /data-open="domains:(\w+)"/.exec(x)[1]), ['dom_a', 'dom_np', 'dom_far', 'dom_own']);
  assert.match(rows[0], /^ dim"/); assert.match(rows[0], /Auto-renew off/);
  assert.match(rows[1], /data-act="price" data-ref="domains:dom_np"/);
  assert.match(rows[2], /Renews/); assert.match(rows[2], /\$12\.00/);
  assert.match(rows[3], /\$20\.00/, 'a 24-month price is shown for one year'); assert.match(rows[3], /\$40\.00 \/ 24 months/);
});

test('Domains: many registrars keep the bar short: the fullest are tabs, the rest one select; empty ones are left out', () => {
  setLang('en'); load();
  const ops = []; for (let i = 0; i < 25; i++) { ops.push({ op: 'upsert', c: 'providers', id: 'prov_n' + i, set: { name: 'Reg ' + i, kind: 'registrar' } });
    for (let k = 0; k < i; k++) ops.push({ op: 'upsert', c: 'domains', id: 'dom_n' + i + '_' + k, set: { name: 'n' + i + '-' + k + '.test', registrarId: 'prov_n' + i, status: 'active' } }); }
  S.db = core.applyOps(S.db, ops, 'test', NOW).db; S.base = S.db; S._ix = null;
  const tabs = html => [...html.matchAll(/data-act="reg" data-v="(\w*)"/g)].map(m => m[1]);
  let html = vDomains();
  assert.deepEqual(tabs(html), ['', 'prov_n24', 'prov_n23', 'prov_n22', 'prov_n21']);
  const list = html.slice(html.indexOf('data-tsel="domains.reg"'), html.indexOf('</select>', html.indexOf('data-tsel="domains.reg"')));
  assert.equal(count(list, /<option value="prov_/g), 21); assert.ok(!list.includes('prov_n0"'), 'a registrar with no domain is not a filter'); assert.match(list, />21 other registrars</);
  tbState('domains').reg = 'prov_n3'; html = vDomains();
  assert.match(html, /class="fsel reg-more on"/); assert.match(html, /<option value="prov_n3" selected>/); assert.equal(count(html, /data-open="domains:/g), 3);
  tbState('domains').reg = ''; load();
});
