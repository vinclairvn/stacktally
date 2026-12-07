import { dueChip } from './chips.js';
import { blk, h, ic, lrow, okLine, sectionHead, shLink } from './dom.js';
import { countdown, fmtDate, fmtShort, now } from './format.js';
import { t as tr } from './i18n.js';
import { logoImg, logoOf, pmLogo, provTile } from './logos.js';
import { cardExp, get } from './records.js';
import { fitCount } from './layout.js';
import { startedBlock } from './started.js';
import { groupOn } from './tracking.js';
import { L, S } from '../state.js';

// ---------- the right-hand column of Today: AI quota; with no usage readings, the next block that has data ----------
// order of fallbacks: payment cards, domains expiring, savings hints. Rows of the second block are trimmed by fitRail() to the height of the hero.
function ago(ms) {
  var m = Math.max(0, Math.round((now() - ms) / 60000));
  return m < 1 ? tr('aiq.ago_now') : m < 60 ? tr('aiq.ago_m', { n: m }) : m < 48 * 60 ? tr('aiq.ago_h', { n: Math.round(m / 60) }) : tr('aiq.ago_d', { n: Math.round(m / 1440) });
}
var ORDER = { ready: 0, low: 1, unknown: 2, limit: 3 };
// products that have their own mark and name; any other provider is shown by its provider name and logo
var PRODUCT = { claude: 'Claude', chatgpt: 'ChatGPT' };
function quotaRows() {
  var t = now(), by = {}, order = [];
  core.usageAccounts(S.db).forEach(function (a) {
    var u = core.usageStatus(S.db, a.id, t), key = PRODUCT[a.platform] ? 'platform:' + a.platform : a.providerId || 'none';
    if (!by[key]) { by[key] = { prov: get('providers', a.providerId), platform: a.platform, key: key, rows: [] }; order.push(key); }
    var em = get('emails', a.loginEmailId), sub = S.db.subscriptions.find(function (s) { return s.accountId === a.id && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; });
    by[key].rows.push({ a: a, u: u, name: em ? em.address.replace(/@.*/, '') : (a.handle || a.id), plan: sub ? (sub.tier || sub.plan || sub.name) : null });
  });
  return order.map(function (k) { var g = by[k]; g.rows.sort(function (x, y) { return (ORDER[x.u.state] - ORDER[y.u.state]) || ((x.u.resetAt || 0) - (y.u.resetAt || 0)); }); return g; });
}
function quotaRow(r) {
  var u = r.u, tone = u.state === 'ready' ? 'green' : u.state === 'low' ? 'amber' : u.state === 'limit' ? 'red' : '', pct = u.pct != null && isFinite(Number(u.pct)) ? Number(u.pct) : null, until = Number(u.resetAt); // numbers are coerced, a stored value never reaches the HTML as text
  var full = [u.observedAt != null ? tr('aiq.recorded', { ago: ago(u.observedAt) }) : null, u.resetAt ? tr('aiq.resets_in', { cd: countdown(u.resetAt) }) : null].filter(Boolean).join(' · ');
  var meta = [u.resetAt ? tr('aiq.resets_in', { cd: '<span class="cd num" data-until="' + (isFinite(until) ? until : 0) + '">' + h(countdown(u.resetAt)) + '</span>' }) : null, u.observedAt != null ? h(tr('aiq.ago_meta', { ago: ago(u.observedAt) })) : null].filter(Boolean).map(function (x) { return '<span class="nowrap">' + x + '</span>'; }).join(' · '); // each part stays on one line; the line breaks at the dot
  // line 1: who + plan, state chip; line 2: % bar, the % itself, when it resets and how old the reading is
  return '<div class="aq-r" data-open="accounts:' + h(r.a.id) + '" title="' + h(full) + '"><div class="aq-who"><b title="' + h(r.name) + '">' + h(r.name) + '</b>' + (r.plan ? '<small>' + h(r.plan) + '</small>' : '') + '</div><span class="chip ' + tone + '">' + h(L.cl[u.detail] || u.state) + '</span>' +
    '<div class="aq-l2"><div class="bar ' + tone + '"><i style="width:' + (pct == null ? 0 : Math.max(0, Math.min(100, pct))) + '%"></i></div><span class="num aq-pct">' + (pct == null ? '—' : h(pct + '%')) + '</span><small class="aq-meta">' + meta + '</small></div></div>';
}
function quotaBlock() {
  var groups = quotaRows(); if (!groups.length) return null;
  var n = groups.reduce(function (s, g) { return s + g.rows.length; }, 0), ready = groups.reduce(function (s, g) { return s + g.rows.filter(function (r) { return r.u.state === 'ready'; }).length; }, 0);
  var body = groups.map(function (g) {
    var name = PRODUCT[g.platform] || (g.prov ? g.prov.name.replace(' API Platform', '') : '?');
    return '<div class="aq-g"><div class="aq-p">' + (g.platform === 'claude' ? logoImg('claude') : provTile(g.prov ? g.prov.id : null, g.platform)) + '<b>' + h(name) + '</b></div>' + g.rows.map(quotaRow).join('') + '</div>';
  }).join('');
  return { cls: ready ? '' : 'red', head: sectionHead('gauge', tr('aiq.title'), n, ready ? 'green' : 'red', shLink('#/ai', tr('today.details'))), body: '<div class="aq-body">' + body + '</div>' };
}
function cardsBlock() {
  var pms = S.db.paymentMethods.filter(function (p) { return p.status !== 'closed'; }); if (!pms.length) return null;
  var cur = core.reportCurrencyOf(S.db), per = {};
  S.db.subscriptions.forEach(function (s) { if (['active', 'trial'].indexOf(s.status) < 0 || !s.paymentMethodId) return; per[s.paymentMethodId] = (per[s.paymentMethodId] || 0) + core.monthlyCost(S.db, s, cur).amount; });
  var ix = core.index(S.db);
  S.db.domains.forEach(function (d) { if (d.status !== 'active' || d.autoRenew === false || !d.paymentMethodId || !d.renewalPrice || core.billedByPlan(ix, d)) return; var v = core.toReport(S.db, d.renewalPrice, null, cur); if (v.amount) per[d.paymentMethodId] = (per[d.paymentMethodId] || 0) + v.amount / 12; });
  var rows = pms.slice().sort(function (a, b) { return (per[b.id] || 0) - (per[a.id] || 0); }).map(function (p) {
    var exp = cardExp(p) ? tr('fb.card_expires', { date: cardExp(p) }) : '';
    return lrow('<span class="logo">' + pmLogo(p) + '</span>', h(p.label), h(exp), per[p.id] ? '<b class="num">' + h(fmtShort(per[p.id])) + '</b><small>' + h(tr('today.per_month')) + '</small>' : '<small>' + tr('fb.card_none') + '</small>', 'paymentMethods:' + p.id);
  }).join('');
  return { cls: '', head: sectionHead('cards', tr('fb.cards'), pms.length, '', shLink('#/ledger', tr('nav.ledger'))), body: rows };
}
function domainsBlock() {
  var t = now(), ds = S.db.domains.filter(function (d) { return d.status === 'active' && core.parseT(d.expiresAt) != null && core.parseT(d.expiresAt) >= t - core.DAY; }).sort(function (a, b) { return core.parseT(a.expiresAt) - core.parseT(b.expiresAt); });
  if (!ds.length) return null;
  var rows = ds.slice(0, 6).map(function (d) { var e = core.parseT(d.expiresAt), pv = get('providers', d.registrarId); return lrow(logoOf('domains', d), h(d.name), h((pv ? pv.name.replace(' Registrar', '') : '') + (pv ? ' · ' : '') + tr('fb.dom_in', { date: fmtDate(e) })), dueChip(e), 'domains:' + d.id); }).join('');
  return { cls: '', head: sectionHead('domains', tr('fb.domains'), ds.length, '', shLink('#/domains', tr('nav.domains'))), body: rows };
}
// The blocks for the right-hand column of Today, those that have data: AI quota, payment cards, domains expiring. Each is a normal block on the page
// (it can be moved, resized and hidden); the page puts the first two in the column under/next to the hero, and the last one in the column stretches to the hero's height.
export function railBlocks() {
  // a block of a group that is switched off (AI quota = ai, domains expiring = domains) is not built at all; its saved place in the layout stays
  var out = [], gs = startedBlock(), q = groupOn('ai') ? quotaBlock() : null, c = cardsBlock(), d = groupOn('domains') ? domainsBlock() : null;
  if (gs) out.push(gs); // the setup checklist leads the column until it is hidden
  if (q) out.push({ id: 'aiquota', w: 1, stretch: true, html: blk(1, q.head + q.body, q.cls) });
  if (c) out.push({ id: 'cards', w: 1, stretch: true, html: blk(1, c.head + c.body, c.cls) });
  if (d) out.push({ id: 'domains_exp', w: 1, stretch: true, html: blk(1, d.head + d.body, d.cls) });
  return out;
}
// After each render of Today (and after a resize): balance the hero with the column next to it by dropping the last "after N days" rows,
// never by stretching. Natural heights are read with both sides aligned to the top. Arrange mode balances the same way.
export function balanceToday() {
  var hero = document.querySelector('.upt-hero'), later = hero && hero.querySelector('.upt-later'), row = hero && hero.closest('.g3');
  if (!later || !row) return;
  var rows = Array.prototype.slice.call(later.querySelectorAll('tbody tr'));
  rows.forEach(function (r) { r.hidden = false; }); later.hidden = false;
  var sibs = Array.prototype.filter.call(row.children, function (c) { return c !== hero; });
  if (!sibs.length) return;
  row.classList.add('measure');
  var H = hero.offsetHeight, C = Math.max.apply(null, sibs.map(function (c) { return c.offsetHeight; })), hs = rows.map(function (x) { return x.offsetHeight; });
  row.classList.remove('measure');
  var n = fitCount(hs, H, C + 16);
  rows.forEach(function (x, i) { x.hidden = i >= n; });
  if (!n) later.hidden = true;
}
