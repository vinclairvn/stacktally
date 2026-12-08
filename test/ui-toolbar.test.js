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
    { op: 'upsert', c: 'subscriptions', id: 'sub_a', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Live Plan', status: 'active', cycle: 'monthly', category: 'ai', price: { amount: 20, currency: 'USD' }, nextRenewalAt: '2026-12-17' }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'subscriptions', id: 'sub_b', set: { providerId: 'prov_x', accountId: 'acct_x', name: 'Stopped Plan', status: 'canceled', cycle: 'monthly', category: 'ai', price: { amount: 20, currency: 'USD' } }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'domains', id: 'dom_a', set: { name: 'example.test', registrarId: 'prov_r', status: 'active', autoRenew: false, expiresAt: '2027-01-17', renewalPrice: { amount: 10, currency: 'USD' } }, ev: 'ev_ui_manual' }
  ];
  S.db = core.applyOps(core.emptyDb(), ops, 'test', NOW).db; S.base = S.db; S.mode = 'ro'; S.pending = []; S._ix = null; S.showCanc = {}; S.subsGroup = ''; S.arrange = null;
  tbState('subs').chips = {}; tbState('domains').chips = {};
}
const count = (html, re) => (html.match(re) || []).length;

test('Plans and Domains: one amber primary, Arrange page, Export CSV and Export .ics in the page head', () => {
  setLang('en'); load();
  for (const [name, html, add] of [['Plans', vSubs(), 'Add plan'], ['Domains', vDomains(), 'Add domain']]) {
    assert.equal(count(html, /class="btn pri"/g), 1, name + ': one primary');
    assert.match(html, new RegExp('class="btn pri"[^>]*>.*?' + add), name + ': the primary is ' + add);
    const head = html.slice(html.indexOf('<div class="ph">'), html.indexOf('</div></div>', html.indexOf('<div class="ph">')));
    for (const a of ['data-act="arrange"', 'data-act="export-ics"', 'data-act="csv"']) assert.ok(head.includes(a), name + ' head has ' + a);
    assert.match(head, /class="lede"/, name + ' has a subtitle');
    assert.ok(!/class="btn sm" data-act="csv" data-t="(subs|domains)"/.test(html), name + ': no second CSV button in the card');
  }
});

test('Plans: group tabs with count, filter chips with icon and count, no group or status select', () => {
  setLang('en'); load();
  const html = vSubs();
  assert.match(html, /<div class="utabs"[^>]*>/);
  assert.ok(count(html, /data-act="subgrp"/g) >= 2, 'All plus a group');
  assert.match(html, /<button data-act="subgrp" data-v="all" class="on"[^>]*>.*?<b class="n">\d+<\/b>/, 'the selected tab is marked and has a count');
  const chips = html.match(/<button class="fchip[^"]*"[^>]*data-act="chip"[^>]*>.*?<\/button>/g) || [];
  assert.equal(chips.length, 4);
  for (const c of chips) { assert.match(c, /<svg class="ic"/); assert.match(c, /<b>\d+<\/b>/); }
  assert.ok(!/data-tsel="subs\.(status|group)"/.test(html), 'no status or group select');
  assert.ok(!/Any status|All groups/.test(html));
  assert.match(html, /data-act="showcanc"[^>]*>.*?Show canceled.*?<b>1<\/b>/, 'one "Show canceled (N)" chip');
  assert.ok(!/Show \d+ canceled|cancel\.show/.test(html));
  assert.ok(!/<div class="sh"/.test(html.slice(html.indexOf('class="utabs"') - 300, html.indexOf('class="utabs"'))), 'no card title above the toolbar');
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
  assert.match(html, /data-act="domview" data-v="month" class="on"/);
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

test('Domains by month: every month card is open and lists its domains, even a month more than 90 days away; cards in a row stretch', () => {
  setLang('en'); load();
  S.db = core.applyOps(S.db, [{ op: 'upsert', c: 'domains', id: 'dom_far', set: { name: 'far-away.test', registrarId: 'prov_r', status: 'active', autoRenew: true, expiresAt: '2027-05-20', renewalPrice: { amount: 10, currency: 'USD' } } }], 'test', NOW).db;
  S.base = S.db; S.domView = 'month';
  const html = vDomains(), cards = html.split('<details class="mc').slice(1).map(c => c.split('</details>')[0]);
  assert.equal(cards.length, 2);
  for (const c of cards) { assert.match(c, /^[^>]*\sopen>/, 'card is open'); assert.match(c, /class="lr /, 'card lists a domain'); }
  assert.match(cards[1], /far-away\.test/);
  assert.match(html, /<div class="g3 stretch"/);
  S.domView = null;
});
