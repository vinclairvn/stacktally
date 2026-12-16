import { arrange } from '../arrange.js';
import { calendarBlock } from '../lib/calendar.js';
import { dueChip, paidBtn, pmChip } from '../lib/chips.js';
import { dateGroups } from '../lib/dategroups.js';
import { blk, h, ic, kpi, lrow, okLine, pageHead, sectionHead, shLink } from '../lib/dom.js';
import { approx, fmtDate, fmtMoney, fmtRep, fmtShort, monName, now, partialNote, reportCurrency, whenText } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { savedFor } from '../lib/layout.js';
import { logoOf, provTile } from '../lib/logos.js';
import { railBlocks } from '../lib/rail.js';
import { isEmptyWorkspace } from '../lib/setup.js';
import { budgetName, counts, get, hintText, moneyOf, origCell, repCell, verifyGroups } from '../lib/records.js';
import { utabs } from '../lib/table.js';
import { todoGroups } from '../lib/todo.js';
import { groupChip, groupDot, groupName, groupTone, groupsOn } from '../lib/tracking.js';
import { L, S } from '../state.js';

// ---------- Today: row 1 = upcoming charges (hero, 2) + AI quota (1); row 2 = 3 money tiles; row 3 = to-do (2) + savings (1) ----------
// Each block has an id and a default width; "Arrange page" can re-order, resize or hide them (ui/arrange.js).
var LIMIT = 6; // rows of the hero table shown before "See more"
var FEW = 6; // a workspace with this many live plans and domains or fewer is "few": the calendar and the hints take the bottom row
export function vToday() {
  var t = now(), p = core.vn(t), fm = core.forecastMonth(S.db, p.y, p.m, t), rec = core.recurring(S.db);
  var mr = core.monthRange(p.y, p.m), sp = core.spend(S.db, mr.from, t + 1), lm = p.m === 1 ? core.monthRange(p.y - 1, 12) : core.monthRange(p.y, p.m - 1), spl = core.spend(S.db, lm.from, lm.to);
  var c = counts();
  var ev = core.renewals(S.db, t, t + S.upDays * core.DAY).filter(function (e) { return e.kind !== 'cancels' && e.kind !== 'trial_ends' && !(e.money && e.money.amount === 0); });
  var over = ev.filter(function (e) { return e.kind === 'overdue'; }), future = ev.filter(function (e) { return e.kind !== 'overdue'; }), nx = future[0];
  var groups = todoGroups(), nTodo = groups.reduce(function (s, g) { return s + g.items.length; }, 0), red = groups.some(function (g) { return g.tone === 'red' && g.items.length; });
  var vq = c.vq, tasks = nTodo + (vq.length ? 1 : 0) + (c.unmatched ? 1 : 0);
  var lede = (tasks ? tn('today.lede_tasks', tasks) : tr('today.lede_none')) + ' · ' + (nx ? tr('today.lede_next', { when: whenText(nx.at) }) : tr('today.lede_no_charge', { n: S.upDays }));
  var html = pageHead(tr('nav.today'), h(lede), '<button class="btn pri" id="add-stack" data-act="csv-open">' + ic('plus') + tr('add.open') + '</button>'), blocks = [], chain = railBlocks();
  // hero: the total coming out in the next 7/14/30 days, the split by card, then the charges under small date subheads (this week, next week, ...), one row per charge
  var tabs = utabs([7, 14, 30].map(function (d) { return { attrs: 'data-act="updays" data-v="' + d + '"', label: tn('today.days', d), on: S.upDays === d }; }), tr('today.upcoming'));
  var hero = sectionHead('cal', tr('today.upcoming'), null, '', tabs);
  var col = core.convertColumn(S.db, future.map(moneyOf), reportCurrency(), null);
  if (future.length) hero += upcomingStrip(future, col);
  var rows = over.concat(future), shown = S.upAll ? rows : rows.slice(0, LIMIT), allShown = S.upAll || rows.length <= LIMIT;
  // The charges after the chosen window (muted, up to 8; ui/lib/rail.js drops the last ones until the hero is as tall as the column beside it) fill the hero's lower part with real data; the total sits at the bottom.
  var winEnd = t + S.upDays * core.DAY, later = core.renewals(S.db, t, t + 400 * core.DAY).filter(function (e) { return e.at >= winEnd && e.kind !== 'overdue' && e.kind !== 'cancels' && e.kind !== 'trial_ends' && !(e.money && e.money.amount === 0); }).slice(0, 8);
  var lcol = core.convertColumn(S.db, later.map(moneyOf), reportCurrency(), null);
  var COLS = '<colgroup><col><col style="width:92px"><col style="width:118px"><col style="width:106px"><col style="width:96px"><col style="width:100px"></colgroup>';
  hero += '<div class="upt-body">' + (rows.length ? '<div class="tbl-wrap"><table class="t upt-t">' + COLS + '<thead><tr><th></th><th>' + tr('col.date') + '</th><th></th><th class="r">' + tr('col.price') + '</th><th>' + tr('col.card') + '</th><th></th></tr></thead><tbody>' +
    dateGroups(rows, t).map(function (g) { var its = g.items.filter(function (e) { return shown.indexOf(e) >= 0; }); return its.length ? groupHead(g) + its.map(function (e) { var fi = future.indexOf(e); return renewalRow(e, fi >= 0 ? col.rows[fi] : null); }).join('') : ''; }).join('') +
    (allShown ? '' : '<tr class="more"><td colspan="6"><button class="linkbtn" data-act="upall">' + tn('today.see_more', rows.length - LIMIT) + '</button></td></tr>') + '</tbody></table></div>' : okLine(tr('today.none_in', { n: S.upDays }))) +
    (later.length ? '<div class="upt-later"><div class="upt-cap">' + tr('today.after_days', { d: S.upDays }) + '</div><div class="tbl-wrap"><table class="t upt-t later">' + COLS + '<tbody>' + later.map(function (e, i) { return renewalRow(e, lcol.rows[i], true); }).join('') + '</tbody></table></div></div>' : '') +
    (future.length ? '<div class="tbl-wrap upt-ft"><table class="t upt-t">' + COLS + '<tfoot><tr><td colspan="2"><b>' + tr('today.col_total', { d: S.upDays }) + '</b>' + (over.length ? '<small>' + tr('today.over_note') + '</small>' : '') + '</td><td class="r" colspan="2"><b class="num">' + h(col.rows.some(function (r) { return r.amount != null; }) ? approx(col.total) + fmtRep(col.total.amount) : tr('today.no_price_yet')) + '</b></td><td colspan="2">' + (S.upAll && rows.length > LIMIT ? '<button class="linkbtn" data-act="upall">' + tr('today.collapse') + '</button>' : '') + '</td></tr></tfoot></table></div>' : '') + '</div>';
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
  var hints = core.savingsHints(S.db), gone = dismissedHints(), hs = hints.filter(function (x) { return x.kind !== 'no_website' && gone.indexOf(hintKey(x)) < 0; }), nNoWeb = hints.filter(function (x) { return x.kind === 'no_website'; }).length;
  var save = sectionHead('trend', tr('today.savings'), hs.length || null, hs.length ? 'amber' : '', shLink('#/subs', tr('nav.subs')), null, 'save') +
    (hs.length ? hs.slice(0, 4).map(function (x) { var cc = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(cc, r), h(r.name), h(hintText(x)), x.monthly ? '≈ ' + fmtShort(x.monthly) + '<small>' + tr('today.per_month') + '</small>' : '', cc + ':' + r.id); }).join('') : okLine(tr('today.no_savings'))) +
    (nNoWeb ? '<p class="muted" style="margin:10px 0 0;font-weight:700">' + tn('today.no_web', nNoWeb) + '</p>' : '') +
    (hs.length ? '<div class="hint-end"><button class="linkbtn" data-act="hints-dismiss">' + tr('cal.dismiss_all') + '</button></div>' : '');
  // The right-hand column: the first two blocks that have data (AI quota, payment cards, domains expiring, savings hints) go beside and under the hero,
  // the last one of them stretches to the hero's height. The others are normal blocks too, hidden until you show them in "Arrange page".
  var saveBlock = { id: 'savings', w: 1, stretch: true, html: blk(1, save) };
  if (hs.length) chain.push(saveBlock);
  // one block alone cannot fill the height of the hero (it would be a card with a hole in it): the hero then takes the full width and the block sits with the others
  // On an empty workspace the checklist shares a row with the calendar.
  var bare = isEmptyWorkspace(S.db), solo = chain.length === 1 && chain[0].id === 'started';
  var inCol = chain.length >= 2 ? chain.slice(0, 2) : solo && !bare ? chain.slice() : [], saveInCol = inCol.indexOf(saveBlock) >= 0;
  if (solo) chain[0].stretch = false;
  blocks.push({ id: 'upcoming', w: inCol.length ? 2 : 3, stretch: !solo, html: blk(inCol.length ? 2 : 3, hero, 'hero upt-hero') });
  inCol.forEach(function (d, i) { d.stack = i === 1; blocks.push(d); });
  // a workspace with no record at all has nothing to do and nothing to save yet: those two cards come once there is data
  var cal = calendarBlock(t), todoBlock = { id: 'todo', w: saveInCol ? 3 : 2, html: blk(saveInCol ? 3 : 2, todo, tasks ? (red ? 'red' : 'amber') : '') };
  // the bottom row. A workspace with few items and nothing red puts the calendar (2) and the hints (1) there, and the to-do list waits in "Arrange page";
  // otherwise the to-do list and the hints keep their row and the calendar gets the full row under them.
  var live = S.db.subscriptions.filter(function (x) { return ['active', 'trial'].indexOf(x.status) >= 0; }).length + S.db.domains.filter(function (x) { return x.status === 'active'; }).length, few = live <= FEW && !red;
  blocks = blocks.concat(kpis);
  if (bare) {
    var saved = savedFor(S.db.settings.ui, 'today') || [];
    var startedHidden = saved.some(function (b) { return b && b.id === 'started' && b.hidden === true; });
    cal.w = solo && !startedHidden ? 2 : 3;
    blocks.push(cal);
    if (solo) {
      if (saved.some(function (b) { return b && b.id === 'calendar' && b.hidden === true; })) chain[0].w = 3;
      blocks.push(chain[0]);
    }
  }
  else if (few) {
    cal.w = saveInCol ? 3 : 2; blocks.push(cal);
    if (!saveInCol) blocks.push({ id: 'savings', w: 1, fit: true, html: blk(1, save) });
    todoBlock.hidden = true; blocks.push(todoBlock);
  } else {
    blocks.push(todoBlock);
    if (!saveInCol) blocks.push({ id: 'savings', w: 1, html: blk(1, save) });
    cal.w = 3; blocks.push(cal);
  }
  if (chain.length === 1 && chain[0] !== saveBlock && !solo) { chain[0].stretch = false; blocks.push(chain[0]); }
  chain.slice(2).forEach(function (d) { if (d !== saveBlock) { d.hidden = true; blocks.push(d); } });
  return html + arrange('today', blocks);
}
// The strip under the hero title: the total (the biggest number on the page) and the share of each group (B7: a dot and a bar in the group's hue).
function upcomingStrip(future, col) {
  var by = {}, order = [];
  future.forEach(function (e, i) {
    var gid = e.sub ? core.groupOfPlan(e.sub) : 'domains', g = by[gid] || (by[gid] = { id: gid, amount: 0, n: 0 }); if (!g.n) order.push(gid);
    g.n++; g.amount += col.rows[i].amount || 0;
  });
  var list = order.map(function (k) { return by[k]; }).sort(function (a, b) { return b.amount - a.amount; }), top = list.slice(0, 3), rest = list.slice(3), total = col.total.amount;
  if (rest.length) top.push({ id: '*', amount: rest.reduce(function (s, g) { return s + g.amount; }, 0), n: rest.reduce(function (s, g) { return s + g.n; }, 0) });
  var bars = top.map(function (g) {
    var name = g.id === '*' ? tr('dg.more_groups') : groupName(g.id), share = total > 0 ? Math.round(g.amount / total * 100) : 0;
    return '<div class="sp-r"><div class="sp-l"><span class="sp-n" title="' + h(name) + '">' + (g.id === '*' ? '' : groupDot(g.id)) + h(name) + ' <small>(' + g.n + ')</small></span><b class="num">' + h(total > 0 ? fmtShort(g.amount) : '—') + '</b></div>' + (total > 0 ? '<div class="bar gbar ' + (g.id === '*' ? '' : 'g-' + groupTone(g.id)) + '"><i style="width:' + share + '%"></i></div>' : '') + '</div>';
  }).join('');
  return '<div class="upt"><div class="upt-tot"><div class="upt-v num' + (col.rows.some(function (r) { return r.amount != null; }) ? '' : ' none') + '" title="' + h(fmtRep(total)) + '">' + h(col.rows.some(function (r) { return r.amount != null; }) ? approx(col.total) + fmtShort(total) : tr('today.no_price_yet')) + '</div><div class="upt-s">' + tn('today.charges_in', future.length, { d: S.upDays }) + '</div></div><div class="upt-sp" aria-label="' + h(tr('dg.by_group')) + '">' + bars + '</div></div>';
}
// the subhead of one date group: its name, how many charges, their total in the report currency (the groups add up to the total at the foot)
function groupHead(g) {
  var c = core.convertColumn(S.db, g.items.map(moneyOf), reportCurrency(), null), has = c.rows.some(function (r) { return r.amount != null; });
  return '<tr class="dg dg-' + g.key + '"><th colspan="6" scope="colgroup"><div class="dg-in"><span class="dg-t">' + h(tr('dg.' + g.key)) + '</span><span class="dg-n">' + tn('dg.n', g.items.length) + '</span><span class="dg-v num">' + (has ? h(approx(c.total) + fmtRep(c.total.amount)) : '') + '</span></div></th></tr>';
}
// the group chip of a charge, shown only when more than one group is on (with one group it says nothing)
function gchip(e) { return groupsOn().length > 1 ? groupChip(e.sub ? core.groupOfPlan(e.sub) : 'domains') : ''; }
// a domain-like name may break after a dot, never in the middle of a word
function nameHtml(name) { return h(name).replace(/(\w)\.(?=\w)/g, '$1.<wbr>'); }
function renewalRow(e, conv, later) {
  var s = e.sub, d = e.domain, name = s ? s.name : d.name;
  var what = e.kind === 'overdue' ? tr('today.r_overdue') : e.kind === 'domain_expires' ? tr('today.r_dom_expires') : e.kind === 'domain_autorenew' ? tr('today.r_dom_auto') : (s.cycle ? tr('today.r_renews_by', { cycle: s.cycle === 'term' ? tn('fmt.every_months', s.termMonths) : L.cycleadj[s.cycle] || s.cycle }) : tr('today.r_cycle_unknown'));
  var unv = s && s._meta && s._meta.status !== 'verified' ? ' <span class="nowrap">· ' + h(tr('cl.not_verified')) + '</span>' : ''; // the chip stays on one line
  var cv = conv || (e.money ? core.convertColumn(S.db, [moneyOf(e)], reportCurrency(), null).rows[0] : { noPrice: true });
  // one price cell: what leaves in the report currency, with the billed amount under it when the currency differs
  var price = !e.money ? '<span class="muted">' + (s && s.cycle === 'usage' ? L.cycle.usage : '—') + '</span>' : e.money.currency === reportCurrency() ? '<b>' + origCell(e.money, e.varies) + '</b>' :
    cv.amount == null ? origCell(e.money, e.varies) + '<small class="wrap">' + repCell(cv) + '</small>' : repCell(cv) + '<small>' + origCell(e.money, e.varies) + '</small>';
  return '<tr data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '" class="' + (e.kind === 'overdue' ? 'over ' : '') + (later ? 'later' : '') + '"><td class="first"><div class="row" style="gap:10px;flex-wrap:nowrap">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div style="min-width:0"><span class="nm" title="' + h(name) + '">' + nameHtml(name) + '</span><small class="gsm">' + gchip(e) + '<span>' + h(what) + unv + '</span></small></div></div></td>' +
    '<td class="nw"><span class="num" style="font-weight:800">' + fmtDate(e.at) + '</span></td><td>' + dueChip(e.at) + '</td><td class="r">' + price + '</td><td>' + pmChip(s ? s.paymentMethodId : d.paymentMethodId, true) + '</td><td class="pay">' + paidBtn(e, later) + '</td></tr>';
}
// a hint that was dismissed stays hidden (settings.ui.hintsDismissed, a list of "kind:id")
export function hintKey(x) { return x.kind + ':' + (x.sub || x.domain).id; }
function dismissedHints() { var u = S.db.settings && S.db.settings.ui; return u && Array.isArray(u.hintsDismissed) ? u.hintsDismissed : []; }
export function hintsDismissOps() {
  var u = Object.assign({}, (S.db.settings && S.db.settings.ui) || {}), gone = dismissedHints().slice();
  core.savingsHints(S.db).forEach(function (x) { if (x.kind !== 'no_website' && gone.indexOf(hintKey(x)) < 0) gone.push(hintKey(x)); });
  u.hintsDismissed = gone.slice(-200); return [{ op: 'setting', key: 'ui', value: u, note: tr('cal.dismiss_note') }];
}
