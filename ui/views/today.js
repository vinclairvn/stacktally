import { arrange } from '../arrange.js';
import { calendarBlock } from '../lib/calendar.js';
import { paidBtn, pmChip } from '../lib/chips.js';
import { dateGroups } from '../lib/dategroups.js';
import { blk, h, ic, kpi, lrow, okLine, pageHead, sectionHead, shLink } from '../lib/dom.js';
import { approx, cap, dayDiff, fmtDate, fmtMoney, fmtRep, fmtShort, monName, now, partialNote, reportCurrency, wdName, whenText } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { savedFor } from '../lib/layout.js';
import { logoOf, provTile } from '../lib/logos.js';
import { railBlocks } from '../lib/rail.js';
import { isEmptyWorkspace } from '../lib/setup.js';
import { budgetName, counts, get, hintText, moneyOf, origCell, repCell, verifyGroups } from '../lib/records.js';
import { utabs } from '../lib/table.js';
import { todoGroups } from '../lib/todo.js';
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
  // hero: the total coming out in the next 7/14/30 days and its weeks, then one row per charge; the name of the week stands in the left margin
  var tabs = utabs([7, 14, 30].map(function (d) { return { attrs: 'data-act="updays" data-v="' + d + '"', label: tn('today.days', d), on: S.upDays === d }; }), tr('today.upcoming'));
  var hero = sectionHead('cal', tr('today.upcoming'), null, '', tabs);
  var col = core.convertColumn(S.db, future.map(moneyOf), reportCurrency(), null);
  var rows = over.concat(future), shown = S.upAll ? rows : rows.slice(0, LIMIT), weeks = dateGroups(rows, t);
  if (future.length) hero += upcomingStrip(weeks, col, over.length);
  // The charges after the chosen window (muted, up to 8; ui/lib/rail.js drops the last ones until the hero is as tall as the column beside it) fill the hero's lower part with real data.
  var winEnd = t + S.upDays * core.DAY, later = core.renewals(S.db, t, t + 400 * core.DAY).filter(function (e) { return e.at >= winEnd && e.kind !== 'overdue' && e.kind !== 'cancels' && e.kind !== 'trial_ends' && !(e.money && e.money.amount === 0); }).slice(0, 8);
  var body = weeks.map(function (g) { return week(tr('dg.' + g.key), tn('dg.n', g.items.length), g.items.filter(function (e) { return shown.indexOf(e) >= 0; }), g.key === 'overdue' ? 'over' : ''); }).join('');
  if (rows.length > LIMIT) body += '<tbody><tr><td class="more" colspan="5"><button class="linkbtn" data-act="upall">' + (S.upAll ? tr('today.collapse') : tn('today.see_more', rows.length - LIMIT)) + '</button></td></tr></tbody>';
  if (later.length) body += week(tr('today.after_days', { d: S.upDays }), '', later, 'upt-later', true);
  hero += (rows.length ? '' : okLine(tr('today.none_in', { n: S.upDays }))) + (body ? '<table class="upt-t"><colgroup><col style="width:104px"><col><col style="width:128px"><col style="width:96px"><col style="width:128px"></colgroup><thead><tr><td></td><th scope="col">' + tr('col.item') + '</th><th scope="col">' + tr('today.col_when') + '</th><th scope="col">' + tr('today.col_from') + '</th><th scope="col" class="r">' + tr('col.amount') + '</th></tr></thead>' + body + '</table>' : '');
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
// The strip under the hero title: the total (the biggest number on the page), then what each week takes of it.
function upcomingStrip(weeks, col, nOver) {
  var sum = function (items) { var c = core.convertColumn(S.db, items.map(moneyOf), reportCurrency(), null); return c.rows.some(function (r) { return r.amount != null; }) ? fmtRep(c.total.amount) : tr('today.no_price_yet'); }; // the mark for a converted figure stands on the total only
  var list = weeks.filter(function (g) { return g.key !== 'overdue'; }), cells = list.length > 3 ? list.slice(0, 2).concat({ key: 'later', items: list.slice(2).flatMap(function (g) { return g.items; }) }) : list;
  return '<div class="upt"><div><span>' + h(tr('today.total_in', { d: S.upDays })) + '</span><b class="upt-v num">' + h(col.rows.some(function (r) { return r.amount != null; }) ? approx(col.total) + fmtRep(col.total.amount) : tr('today.no_price_yet')) + '</b>' + (nOver ? '<small>' + h(tr('today.over_note')) + '</small>' : '') + '</div>' +
    (cells.length > 1 ? cells.map(function (g) { return '<div><span>' + h(tr('dg.' + g.key)) + '</span><b class="num">' + h(sum(g.items)) + '</b></div>'; }).join('') : '') + '</div>';
}
// One week of the list: its name and how many charges it holds in the margin, its rows beside them.
function week(name, count, items, cls, later) {
  return items.length ? '<tbody class="' + cls + '">' + items.map(function (e, i) { return renewalRow(e, i ? '' : '<th scope="rowgroup" rowspan="' + items.length + '">' + h(name) + (count ? '<small>' + h(count) + '</small>' : '') + '</th>', later); }).join('') + '</tbody>' : '';
}
// a domain-like name may break after a dot, never in the middle of a word
function nameHtml(name) { return h(name).replace(/(\w)\.(?=\w)/g, '$1.<wbr>'); }
// Four facts, one per column. The amount is what leaves in the report currency; the billed amount is in the title and in the detail panel.
function renewalRow(e, margin, later) {
  var s = e.sub, d = e.domain, name = s ? s.name : d.name, left = dayDiff(e.at), far = core.vn(e.at).y !== core.vn(now()).y;
  var cv = e.money ? core.convertColumn(S.db, [moneyOf(e)], reportCurrency(), null).rows[0] : null;
  var price = !e.money ? '<span class="muted">' + (s && s.cycle === 'usage' ? L.cycle.usage : h(tr('today.no_price_yet'))) + '</span>' : e.money.currency === reportCurrency() ? origCell(e.money, e.varies) :
    cv.amount == null ? origCell(e.money, e.varies) + '<small>' + repCell(cv) + '</small>' : '<span title="' + h(fmtMoney(e.money)) + '">' + repCell(cv) + '</span>';
  return '<tr data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '">' + margin + '<td class="first"><div class="row">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div style="min-width:0"><span class="nm" title="' + h(name) + '">' + nameHtml(name) + '</span>' + (e.kind === 'domain_expires' ? '<small>' + h(tr('today.r_dom_expires')) + '</small>' : '') + '</div></div></td>' +
    '<td class="when"><b class="num">' + h(far ? fmtDate(e.at) : wdName(core.vn(e.at).wd) + ' ' + fmtDate(e.at, false)) + '</b><small class="' + (left < 0 ? 'late' : left <= 3 ? 'soon' : '') + '">' + h(left < 0 ? whenText(e.at) : left < 2 ? cap(whenText(e.at)) : tn('today.left', left)) + '</small></td>' +
    '<td class="card">' + pmChip(s ? s.paymentMethodId : d.paymentMethodId, true) + '</td><td class="r">' + price + paidBtn(e, later) + '</td></tr>';
}
// a hint that was dismissed stays hidden (settings.ui.hintsDismissed, a list of "kind:id")
export function hintKey(x) { return x.kind + ':' + (x.sub || x.domain).id; }
function dismissedHints() { var u = S.db.settings && S.db.settings.ui; return u && Array.isArray(u.hintsDismissed) ? u.hintsDismissed : []; }
export function hintsDismissOps() {
  var u = Object.assign({}, (S.db.settings && S.db.settings.ui) || {}), gone = dismissedHints().slice();
  core.savingsHints(S.db).forEach(function (x) { if (x.kind !== 'no_website' && gone.indexOf(hintKey(x)) < 0) gone.push(hintKey(x)); });
  u.hintsDismissed = gone.slice(-200); return [{ op: 'setting', key: 'ui', value: u, note: tr('cal.dismiss_note') }];
}
