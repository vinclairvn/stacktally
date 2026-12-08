import { arrange } from '../arrange.js';
import { dueChip, pmChip } from '../lib/chips.js';
import { blk, h, ic, kpi, lrow, okLine, pageHead, sectionHead, shLink } from '../lib/dom.js';
import { approx, fmtDate, fmtMoney, fmtRep, fmtShort, monName, now, partialNote, reportCurrency, whenText } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoOf, provTile } from '../lib/logos.js';
import { railBlocks } from '../lib/rail.js';
import { isEmptyWorkspace } from '../lib/setup.js';
import { budgetName, counts, get, hintText, origCell, repCell, verifyGroups } from '../lib/records.js';
import { todoGroups } from '../lib/todo.js';
import { L, S } from '../state.js';

// ---------- Today: row 1 = upcoming charges (hero, 2) + AI quota (1); row 2 = 3 money tiles; row 3 = to-do (2) + savings (1) ----------
// Each block has an id and a default width; "Arrange page" can re-order, resize or hide them (ui/arrange.js).
var LIMIT = 6; // rows of the hero table shown before "See more"
export function vToday() {
  var t = now(), p = core.vn(t), fm = core.forecastMonth(S.db, p.y, p.m, t), rec = core.recurring(S.db);
  var mr = core.monthRange(p.y, p.m), sp = core.spend(S.db, mr.from, t + 1), lm = p.m === 1 ? core.monthRange(p.y - 1, 12) : core.monthRange(p.y, p.m - 1), spl = core.spend(S.db, lm.from, lm.to);
  var c = counts();
  var ev = core.renewals(S.db, t, t + S.upDays * core.DAY).filter(function (e) { return e.kind !== 'cancels' && e.kind !== 'trial_ends' && !(e.money && e.money.amount === 0); });
  var over = ev.filter(function (e) { return e.kind === 'overdue'; }), future = ev.filter(function (e) { return e.kind !== 'overdue'; }), nx = future[0];
  var groups = todoGroups(), nTodo = groups.reduce(function (s, g) { return s + g.items.length; }, 0), red = groups.some(function (g) { return g.tone === 'red' && g.items.length; });
  var vq = c.vq, tasks = nTodo + (vq.length ? 1 : 0) + (c.unmatched ? 1 : 0);
  var lede = (tasks ? tn('today.lede_tasks', tasks) : tr('today.lede_none')) + ' · ' + (nx ? tr('today.lede_next', { when: whenText(nx.at) }) : tr('today.lede_no_charge', { n: S.upDays }));
  var html = pageHead(tr('nav.today'), h(lede)), blocks = [], chain = railBlocks();
  // hero: the total coming out in the next 7/14/30 days, the split by card, then one row per charge (the nearest one tinted)
  var tabs = '<div class="tabs">' + [7, 14, 30].map(function (d) { return '<button data-act="updays" data-v="' + d + '" class="' + (S.upDays === d ? 'on' : '') + '">' + tn('today.days', d) + '</button>'; }).join('') + '</div>';
  var hero = sectionHead('cal', tr('today.upcoming'), null, '', tabs);
  var col = core.convertColumn(S.db, future.map(moneyOf), reportCurrency(), null);
  if (future.length) hero += upcomingStrip(future, col);
  var rows = over.concat(future), shown = S.upAll ? rows : rows.slice(0, LIMIT), allShown = S.upAll || rows.length <= LIMIT;
  // The charges after the chosen window (muted, up to 8; ui/lib/rail.js drops the last ones until the hero is as tall as the column beside it) fill the hero's lower part with real data; the total sits at the bottom.
  var winEnd = t + S.upDays * core.DAY, later = core.renewals(S.db, t, t + 400 * core.DAY).filter(function (e) { return e.at >= winEnd && e.kind !== 'overdue' && e.kind !== 'cancels' && e.kind !== 'trial_ends' && !(e.money && e.money.amount === 0); }).slice(0, 8);
  var lcol = core.convertColumn(S.db, later.map(moneyOf), reportCurrency(), null);
  var COLS = '<colgroup><col><col style="width:96px"><col style="width:98px"><col style="width:78px"><col style="width:94px"><col style="width:98px"></colgroup>';
  hero += '<div class="upt-body">' + (rows.length ? '<div class="tbl-wrap"><table class="t upt-t">' + COLS + '<thead><tr><th></th><th>' + tr('col.date') + '</th><th></th><th class="r">' + tr('col.original') + '</th><th class="r">' + h(tr('col.in_report', { cur: reportCurrency() })) + '</th><th>' + tr('col.card') + '</th></tr></thead><tbody>' +
    shown.map(function (e) { var fi = future.indexOf(e); return renewalRow(e, fi >= 0 ? col.rows[fi] : null, fi === 0); }).join('') +
    (allShown ? '' : '<tr class="more"><td colspan="6"><button class="linkbtn" data-act="upall">' + tn('today.see_more', rows.length - LIMIT) + '</button></td></tr>') + '</tbody></table></div>' : okLine(tr('today.none_in', { n: S.upDays }))) +
    (later.length ? '<div class="upt-later"><div class="upt-cap">' + tr('today.after_days', { d: S.upDays }) + '</div><div class="tbl-wrap"><table class="t upt-t later">' + COLS + '<tbody>' + later.map(function (e, i) { return renewalRow(e, lcol.rows[i], false, true); }).join('') + '</tbody></table></div></div>' : '') +
    (future.length ? '<div class="tbl-wrap upt-ft"><table class="t upt-t">' + COLS + '<tfoot><tr><td colspan="4"><b>' + tr('today.col_total', { d: S.upDays }) + '</b>' + (over.length ? '<small>' + tr('today.over_note') + '</small>' : '') + '</td><td class="r"><b class="num">' + h(col.rows.some(function (r) { return r.amount != null; }) ? approx(col.total) + fmtRep(col.total.amount) : tr('today.no_price_yet')) + '</b></td><td>' + (S.upAll && rows.length > LIMIT ? '<button class="linkbtn" data-act="upall">' + tr('today.collapse') + '</button>' : '') + '</td></tr></tfoot></table></div>' : '') + '</div>';
  // row 2: three money tiles
  var bs = core.budgetStatus(S.db, p.y, p.m), bud = bs.length ? '<div class="budget">' + bs.map(function (b) { var pc = b.pct || 0; return '<div><div class="bl"><span>' + h(budgetName(b.budget)) + '</span><span class="num">' + (b.partial ? '<small>' + h(partialNote(b)) + '</small> ' : '') + h(approx({ partial: b.partial, unknown: b.unknown }) + fmtShort(b.used)) + ' / ' + (b.limit == null ? '—' : fmtShort(b.limit)) + '</span></div><div class="bar ' + (pc >= 100 ? 'red' : pc >= 80 ? 'amber' : 'green') + '"><i style="width:' + Math.min(100, pc) + '%"></i></div></div>'; }).join('') + '</div>' : '';
  var over100 = bs.some(function (b) { return (b.pct || 0) >= 100; });
  var kpis = [{ id: 'spent', w: 1, stretch: true, html: kpi(tr('today.spent', { m: monName(p.m) }), approx(sp) + fmtRep(sp.total), (sp.partial ? partialNote(sp) + ' · ' : '') + (sp.unknown ? tn('today.no_fx', sp.unknown) : sp.fromInvoice ? tn('today.no_statement', sp.fromInvoice) : tr('today.last_month', { m: monName(p.m === 1 ? 12 : p.m - 1), v: fmtRep(spl.total) })), 's1' + (over100 ? ' red' : ''), 'ledger', 'wallet', bud) },
    { id: 'forecast', w: 1, stretch: true, html: kpi(tr('today.forecast', { m: monName(p.m) }), approx(fm) + fmtShort(fm.total), (fm.partial ? partialNote(fm) + ' · ' : '') + (fm.unknown ? tn('today.no_price', fm.unknown) + ' · ' : '') + tr('today.forecast_sub', { spent: fmtShort(fm.actual), upcoming: fmtShort(fm.rest) }), 's1', 'ledger', 'trend') },
    { id: 'recurring', w: 1, stretch: true, html: kpi(tr('today.recurring'), approx(rec) + fmtShort(rec.monthly), rec.unknown ? tn('today.no_price_plans', rec.unknown) : tr('today.annual', { v: fmtShort(rec.annual) }), 's1', 'subs', 'subs') }];
  // row 3: to-do (decisions, cards, domains, own tasks, unmatched, verify) + savings
  var flat = []; groups.filter(function (g) { return g.items.length; }).forEach(function (g) { g.items.forEach(function (it) { flat.push({ g: g, it: it }); }); });
  var lastG = null, todo = sectionHead('list', tr('today.todo'), tasks, tasks ? (red ? 'red' : 'amber') : 'green') + (flat.length ? '<div class="tg">' + (S.todoAll.all ? flat : flat.slice(0, 3)).map(function (x) { var hd = x.g !== lastG ? '<div class="tg-h">' + ic(x.g.icon) + '<b>' + h(x.g.title) + '</b><span class="cnt sm ' + x.g.tone + '">' + x.g.items.length + '</span></div>' : ''; lastG = x.g; return hd + x.it; }).join('') +
    (flat.length > 3 ? '<button class="linkbtn" data-act="todoall" data-v="all">' + (S.todoAll.all ? tr('today.collapse') : tn('today.see_more_tasks', flat.length - 3)) + '</button>' : '') + '</div>' : '');
  if (c.unmatched) todo += '<div class="vline"><span>' + tn('today.unmatched', c.unmatched) + '</span><a class="btn sm" href="#/txns">' + tr('today.match_in_ledger') + '</a></div>';
  // one chip per name: a provider and its plans (Netflix the provider, Netflix the plan) are one chip, never two
  if (vq.length) { var vg = verifyGroups(vq);
    todo += '<div class="vline"><span>' + h(tr('today.verify_line', { rows: vq.length, n: vg.length })) + '</span><span class="logos">' + vg.slice(0, 6).map(function (g) { return '<span class="pchip">' + (g.pv ? provTile(g.pv.id) : logoOf(g.items[0].c, g.items[0].rec)) + h(g.name) + '</span>'; }).join('') + '</span><a class="btn sm" href="#/verify">' + tr('today.verify') + '</a></div>'; }
  if (!tasks) todo += okLine();
  var hints = core.savingsHints(S.db), hs = hints.filter(function (x) { return x.kind !== 'no_website'; }), nNoWeb = hints.length - hs.length;
  var save = sectionHead('trend', tr('today.savings'), hs.length || null, hs.length ? 'amber' : '', shLink('#/subs', tr('nav.subs')), null, 'save') +
    (hs.length ? hs.slice(0, 4).map(function (x) { var cc = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(cc, r), h(r.name), h(hintText(x)), x.monthly ? '≈ ' + fmtShort(x.monthly) + '<small>' + tr('today.per_month') + '</small>' : '', cc + ':' + r.id); }).join('') : okLine(tr('today.no_savings'))) +
    (nNoWeb ? '<p class="muted" style="margin:10px 0 0;font-weight:700">' + tn('today.no_web', nNoWeb) + '</p>' : '');
  // The right-hand column: the first two blocks that have data (AI quota, payment cards, domains expiring, savings hints) go beside and under the hero,
  // the last one of them stretches to the hero's height. The others are normal blocks too, hidden until you show them in "Arrange page".
  var saveBlock = { id: 'savings', w: 1, stretch: true, html: blk(1, save) };
  if (hs.length) chain.push(saveBlock);
  // one block alone cannot fill the height of the hero (it would be a card with a hole in it): the hero then takes the full width and the block sits with the others
  // the Getting started list on a workspace with nothing else to show sits beside the hero as it is (no stretching: the hero has no rows to fill the height)
  var solo = chain.length === 1 && chain[0].id === 'started', inCol = chain.length >= 2 ? chain.slice(0, 2) : solo ? chain.slice() : [], saveInCol = inCol.indexOf(saveBlock) >= 0;
  if (solo) chain[0].stretch = false;
  blocks.push({ id: 'upcoming', w: inCol.length ? 2 : 3, stretch: !solo, html: blk(inCol.length ? 2 : 3, hero, 'hero upt-hero') });
  inCol.forEach(function (d, i) { d.stack = i === 1; blocks.push(d); });
  // a workspace with no record at all has nothing to do and nothing to save yet: those two cards come once there is data
  var bare = isEmptyWorkspace(S.db);
  blocks = blocks.concat(kpis, bare ? [] : [{ id: 'todo', w: saveInCol ? 3 : 2, html: blk(saveInCol ? 3 : 2, todo, tasks ? (red ? 'red' : 'amber') : '') }]);
  if (!saveInCol && !bare) blocks.push({ id: 'savings', w: 1, html: blk(1, save) });
  if (chain.length === 1 && chain[0] !== saveBlock && !solo) { chain[0].stretch = false; blocks.push(chain[0]); }
  chain.slice(2).forEach(function (d) { if (d !== saveBlock) { d.hidden = true; blocks.push(d); } });
  return html + arrange('today', blocks);
}
// The strip under the hero title: the total (the biggest number on the page) and the share of each card.
function upcomingStrip(future, col) {
  var by = {}, order = [];
  future.forEach(function (e, i) {
    var pmId = (e.sub ? e.sub.paymentMethodId : e.domain.paymentMethodId) || '', g = by[pmId] || (by[pmId] = { id: pmId, amount: 0, n: 0 }); if (!g.n) order.push(pmId);
    g.n++; g.amount += col.rows[i].amount || 0;
  });
  var list = order.map(function (k) { return by[k]; }).sort(function (a, b) { return b.amount - a.amount; }), top = list.slice(0, 3), rest = list.slice(3), total = col.total.amount;
  if (rest.length) top.push({ id: '*', amount: rest.reduce(function (s, g) { return s + g.amount; }, 0), n: rest.length });
  var bars = top.map(function (g) {
    var pm = g.id && g.id !== '*' ? get('paymentMethods', g.id) : null, name = g.id === '*' ? tr('today.more_cards') : pm ? pm.label : tr('today.no_card'), share = total > 0 ? Math.round(g.amount / total * 100) : 0;
    return '<div class="sp-r"><div class="sp-l"><span class="sp-n" title="' + h(name) + '">' + h(name) + '</span><b class="num">' + h(total > 0 ? fmtShort(g.amount) : '—') + '</b></div>' + (total > 0 ? '<div class="bar"><i style="width:' + share + '%"></i></div>' : '') + '</div>';
  }).join('');
  return '<div class="upt"><div class="upt-tot"><div class="upt-v num' + (col.rows.some(function (r) { return r.amount != null; }) ? '' : ' none') + '" title="' + h(fmtRep(total)) + '">' + h(col.rows.some(function (r) { return r.amount != null; }) ? approx(col.total) + fmtShort(total) : tr('today.no_price_yet')) + '</div><div class="upt-s">' + tn('today.charges_in', future.length, { d: S.upDays }) + '</div></div><div class="upt-sp" aria-label="' + h(tr('today.by_card')) + '">' + bars + '</div></div>';
}
// a price that changes every month is shown as a typical amount: the row and the totals above it carry the estimate mark
function moneyOf(e) { return e.money && e.varies ? Object.assign({}, e.money, { estimated: true }) : e.money || null; }
// a domain-like name may break after a dot, never in the middle of a word
function nameHtml(name) { return h(name).replace(/(\w)\.(?=\w)/g, '$1.<wbr>'); }
// "Paid" sits on the plan's own next bill only (an overdue one, or the first charge); the repeats after it are forecasts, and the muted rows are not due yet.
function paidBtn(e, later) {
  var s = e.sub; if (!s || later || (e.kind !== 'overdue' && e.kind !== 'charge') || e.at !== core.parseT(s.nextRenewalAt) || !core.payOps(S.db, s.id, {}).ok) return '';
  return '<div class="paidw"><button class="btn sm" data-act="paid" data-s="' + h(s.id) + '" title="' + h(tr('j1.paid_title')) + '">' + ic('check') + tr('j1.paid') + '</button></div>';
}
function renewalRow(e, conv, first, later) {
  var s = e.sub, d = e.domain, name = s ? s.name : d.name;
  var what = e.kind === 'overdue' ? tr('today.r_overdue') : e.kind === 'domain_expires' ? tr('today.r_dom_expires') : e.kind === 'domain_autorenew' ? tr('today.r_dom_auto') : (s.cycle ? tr('today.r_renews_by', { cycle: s.cycle === 'term' ? tn('fmt.every_months', s.termMonths) : L.cycleadj[s.cycle] || s.cycle }) : tr('today.r_cycle_unknown'));
  var unv = s && s._meta && s._meta.status !== 'verified' ? ' <span class="nowrap">· ' + h(tr('cl.not_verified')) + '</span>' : ''; // the chip stays on one line
  var orig = e.money ? origCell(e.money, e.varies) : '<span class="muted">' + (s && s.cycle === 'usage' ? L.cycle.usage : '—') + '</span>';
  var cv = conv || (e.money ? core.convertColumn(S.db, [moneyOf(e)], reportCurrency(), null).rows[0] : { noPrice: true });
  return '<tr data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '" class="' + (e.kind === 'overdue' ? 'over ' : '') + (first ? 'nxrow' : '') + (later ? 'later' : '') + '"><td class="first"><div class="row" style="gap:10px;flex-wrap:nowrap">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div style="min-width:0"><span class="nm" title="' + h(name) + '">' + nameHtml(name) + '</span><small>' + h(what) + unv + '</small></div></div></td>' +
    '<td class="nw"><span class="num" style="font-weight:800">' + fmtDate(e.at) + '</span></td><td>' + dueChip(e.at) + paidBtn(e, later) + '</td><td class="r">' + orig + '</td><td class="r">' + repCell(cv) + '</td><td>' + pmChip(s ? s.paymentMethodId : d.paymentMethodId, true) + '</td></tr>';
}
