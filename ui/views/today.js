import { arrange } from '../arrange.js';
import { calendarBlock } from '../lib/calendar.js';
import { paidBtn, pmChip } from '../lib/chips.js';
import { blk, h, ic, kpi, lrow, okLine, pageHead, sectionHead, shLink } from '../lib/dom.js';
import { approx, cap, dayDiff, fmtDate, fmtMoney, fmtRep, fmtShort, monName, now, partialNote, reportCurrency, whenText } from '../lib/format.js';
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
var LIMIT = 5; // compact rows of the hero shown before "See more"
var AHEAD = 30; // days after the chosen window that the dashed strip sums up
var warned = {}; // cards already named as expiring in this drawing of the page: one card is one thing to do, said at its first charge
var FEW = 6; // a workspace with this many live plans and domains or fewer is "few": the calendar and the hints take the bottom row
export function vToday() {
  warned = {};
  var t = now(), p = core.vn(t), fm = core.forecastMonth(S.db, p.y, p.m, t), rec = core.recurring(S.db);
  var mr = core.monthRange(p.y, p.m), sp = core.spend(S.db, mr.from, t + 1), lm = p.m === 1 ? core.monthRange(p.y - 1, 12) : core.monthRange(p.y, p.m - 1), spl = core.spend(S.db, lm.from, lm.to);
  var c = counts();
  var ev = core.renewals(S.db, t, t + S.upDays * core.DAY).filter(function (e) { return e.kind !== 'cancels' && e.kind !== 'trial_ends' && !(e.money && e.money.amount === 0); });
  var over = ev.filter(function (e) { return e.kind === 'overdue'; }), future = ev.filter(function (e) { return e.kind !== 'overdue'; }), nx = future[0];
  var groups = todoGroups(), nTodo = groups.reduce(function (s, g) { return s + g.items.length; }, 0), red = groups.some(function (g) { return g.tone === 'red' && g.items.length; });
  var vq = c.vq, tasks = nTodo + (vq.length ? 1 : 0) + (c.unmatched ? 1 : 0);
  var lede = (tasks ? tn('today.lede_tasks', tasks) : tr('today.lede_none')) + ' · ' + (nx ? tr('today.lede_next', { when: whenText(nx.at) }) : tr('today.lede_no_charge', { n: S.upDays }));
  var html = pageHead(tr('nav.today'), h(lede), '<button class="btn pri" id="add-stack" data-act="csv-open">' + ic('plus') + tr('add.open') + '</button>'), blocks = [], chain = railBlocks();
  // hero, near is large and far is small: the total, anything overdue, the next charge, the rest of the window one line each, then one dashed strip for what is only expected
  var tabs = utabs([7, 14, 30].map(function (d) { return { attrs: 'data-act="updays" data-v="' + d + '"', label: tn('today.days', d), on: S.upDays === d }; }), tr('today.upcoming'));
  var hero = sectionHead('cal', tr('today.upcoming'), null, '', tabs);
  if (future.length) hero += '<div class="upt"><span>' + h(tr('today.total_in', { d: S.upDays })) + '</span><b class="num">' + h(sumText(future)) + '</b></div>';
  else if (!over.length) hero += okLine(tr('today.none_in', { n: S.upDays }));
  if (over.length) hero += upCaption(tr('today.overdue'), sumText(over), 'over') + '<ul class="upl">' + over.map(function (e) { return upRow(e, 'over'); }).join('') + '</ul>';
  if (nx) hero += nextCharge(nx);
  var rest = future.slice(1), shown = S.upAll ? rest : rest.slice(0, LIMIT);
  if (rest.length) hero += upCaption(tr('today.then'), sumText(rest), '') + '<ul class="upl rest">' + shown.map(function (e) { return upRow(e, ''); }).join('') + '</ul>' +
    (rest.length > LIMIT ? '<button class="linkbtn" data-act="upall">' + (S.upAll ? tr('today.collapse') : tn('today.see_more', rest.length - LIMIT)) + '</button>' : '');
  var winEnd = t + S.upDays * core.DAY, later = core.renewals(S.db, winEnd, winEnd + AHEAD * core.DAY, t).filter(function (e) { return e.at >= winEnd && ['overdue', 'cancels', 'trial_ends'].indexOf(e.kind) < 0 && !(e.money && e.money.amount === 0); });
  var end = (later.length ? laterStrip(later) : '') + paidLine(t);
  if (end) hero += '<div class="up-end">' + end + '</div>';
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
// What a list of charges comes to, in the report currency; about, when a rate or a changing price is in it.
function sumText(items) {
  var c = core.convertColumn(S.db, items.map(moneyOf), reportCurrency(), null);
  return c.rows.some(function (r) { return r.amount != null; }) ? approx(c.total) + fmtRep(c.total.amount) : tr('today.no_price_yet');
}
function upCaption(name, sum, cls) { return '<div class="up-cap ' + cls + '"><span>' + h(name) + '</span><span class="num">' + h(sum) + '</span></div>'; }
// a domain-like name may break after a dot, never in the middle of a word
function nameHtml(name) { return h(name).replace(/(\w)\.(?=\w)/g, '$1.<wbr>'); }
function parts(e) {
  var r = e.sub || e.domain, c = e.sub ? 'subscriptions' : 'domains', cv = e.money ? core.convertColumn(S.db, [moneyOf(e)], reportCurrency(), null).rows[0] : null;
  return { r: r, open: ' data-open="' + c + ':' + h(r.id) + '"', logo: logoOf(c, r),
    name: '<a class="nm" href="#/today" data-open="' + c + ':' + h(r.id) + '" title="' + h(r.name) + '">' + nameHtml(r.name) + '</a>' + (e.kind === 'domain_expires' ? '<small>' + h(tr('today.r_dom_expires')) + '</small>' : ''),
    // the amount that leaves, in the report currency; the billed amount is in its title and in the detail panel
    price: !e.money ? '<span class="muted">' + (e.sub && e.sub.cycle === 'usage' ? L.cycle.usage : h(tr('today.no_price_yet'))) + '</span>' : cv.amount == null ? origCell(e.money, e.varies) + '<small>' + repCell(cv) + '</small>' :
      e.money.currency === reportCurrency() ? origCell(e.money, e.varies) : '<span title="' + h(fmtMoney(e.money)) + '">' + repCell(cv) + '</span>' };
}
// A card that is no longer valid on the day of the charge: the one thing here that will fail unless somebody acts.
function cardEnds(e) {
  var pm = get('paymentMethods', (e.sub || e.domain).paymentMethodId); if (!pm) return '';
  var ended = pm.status === 'expired' || pm.status === 'closed' || (pm.expYear && pm.expMonth && e.at >= core.monthRange(pm.expYear, pm.expMonth).to);
  if (!ended || warned[pm.id]) return ''; warned[pm.id] = true;
  return '<small class="late">' + h(tr('today.card_ends', { last4: pm.last4 || '????' })) + '</small>';
}
function upDay(ms) { return h(tr('when.day.' + core.vn(ms).wd) + ' ' + fmtDate(ms, core.vn(ms).y !== core.vn(now()).y)); }
function upLeft(ms) { var d = dayDiff(ms); return d > 3 ? '' : '<small class="' + (d < 0 ? 'late' : 'soon') + '">' + h(cap(d > 1 ? tn('today.left', d) : whenText(ms))) + '</small>'; }
function nextCharge(e) {
  var x = parts(e), left = dayDiff(e.at), rec = e.sub || e.domain;
  return '<div class="up-next"' + x.open + '>' + x.logo + '<div class="up-who">' + x.name + '<span>' + upDay(e.at) + '</span>' + (upLeft(e.at) || '<small>' + h(cap(tn('today.left', left))) + '</small>') + cardEnds(e) + '</div>' +
    '<div class="up-amt">' + x.price + (rec.paymentMethodId ? pmChip(rec.paymentMethodId) : '') + paidBtn(e) + '</div></div>';
}
function upRow(e, cls) {
  var x = parts(e);
  return '<li class="' + cls + '"' + x.open + '>' + x.logo + '<div class="up-who">' + x.name + cardEnds(e) + '</div><div class="up-day"><span>' + h(fmtDate(e.at, core.vn(e.at).y !== core.vn(now()).y)) + '</span>' + upLeft(e.at) + '</div><div class="up-amt">' + x.price + paidBtn(e) + '</div></li>';
}
// Not counted in the total above, so it looks like another kind of thing: dashed, grey and folded (the ledger chart draws its forecast the same way).
function laterStrip(items) {
  var seen = {}, logos = items.filter(function (e) { var id = (e.sub || e.domain).id; return seen[id] ? false : (seen[id] = true); }).slice(0, 3).map(function (e) { return parts(e).logo; }).join(''), sum = sumText(items);
  return '<div class="up-later"><button data-act="uplater" aria-expanded="' + (S.upLater ? 'true' : 'false') + '"><span class="up-logos" aria-hidden="true">' + logos + '</span><span class="up-txt">' + h(tn('today.later', items.length, { d: AHEAD })) + '</span>' +
    '<span class="num">' + h((/^[\u2248\u2265]/.test(sum) ? '' : '\u2248 ') + sum) + '</span>' + ic('chev_r') + '</button>' + (S.upLater ? '<ul class="upl">' + items.map(function (e) { return upRow(e, 'far'); }).join('') + '</ul>' : '') + '</div>';
}
// What went well: charges recorded in the last week.
function paidLine(t) {
  var paid = function (p) { return p.fromInvoice || p.src.type === 'charge'; }, from = t - 7 * core.DAY, n = core.ledger(S.db, from, t + 1).filter(paid).length; if (!n) return '';
  var s = core.spend(S.db, from, t + 1, paid);
  return '<a class="up-paid" href="#/ledger">' + ic('check') + '<span>' + h(tn('today.paid_week', n)) + '</span><span class="num">' + h(approx(s) + fmtRep(s.total)) + '</span></a>';
}
// a hint that was dismissed stays hidden (settings.ui.hintsDismissed, a list of "kind:id")
export function hintKey(x) { return x.kind + ':' + (x.sub || x.domain).id; }
function dismissedHints() { var u = S.db.settings && S.db.settings.ui; return u && Array.isArray(u.hintsDismissed) ? u.hintsDismissed : []; }
export function hintsDismissOps() {
  var u = Object.assign({}, (S.db.settings && S.db.settings.ui) || {}), gone = dismissedHints().slice();
  core.savingsHints(S.db).forEach(function (x) { if (x.kind !== 'no_website' && gone.indexOf(hintKey(x)) < 0) gone.push(hintKey(x)); });
  u.hintsDismissed = gone.slice(-200); return [{ op: 'setting', key: 'ui', value: u, note: tr('cal.dismiss_note') }];
}
