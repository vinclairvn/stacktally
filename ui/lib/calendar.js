import { paidBtn } from './chips.js';
import { blk, h, ic, sectionHead, shLink } from './dom.js';
import { approx, fmtDate, fmtMoney, fmtRep, monName, now, reportCurrency, wdName } from './format.js';
import { t, tn } from './i18n.js';
import { logoOf } from './logos.js';
import { savedFor } from './layout.js';
import { moneyOf } from './records.js';
import { isEmptyWorkspace } from './setup.js';
import { groupChip, groupsOn } from './tracking.js';
import { S } from '../state.js';

// ---------- B8: the month calendar block of Today (id "calendar"): a Mon-Sun grid, the charges of the month on their days ----------
// The money and the dates come from core.renewals (no money maths here): charges and domain auto-renewals carry an amount, a trial ending is a marker without one,
// an overdue plan is a red marker. S.cal = { ym, sel, cur } is the page state only (never saved): the month shown, the day picked, the day the keyboard is on.
var MAX_LOGOS = 2;
export function ymOf(ms) { return core.isoVN(ms).slice(0, 7); }
export function shiftMonth(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + (m < 9 ? '0' : '') + (m + 1); }
function pad(n) { return (n < 10 ? '0' : '') + n; }
// the cells of a month grid, Monday first, whole weeks: [{ key: 'YYYY-MM-DD', y, m, d, wd, inMonth }]
export function monthCells(y, m) {
  var lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, days = new Date(Date.UTC(y, m, 0)).getUTCDate(), n = Math.ceil((lead + days) / 7) * 7, out = [];
  for (var i = 0; i < n; i++) {
    var d = new Date(Date.UTC(y, m - 1, 1 - lead + i)), cy = d.getUTCFullYear(), cm = d.getUTCMonth() + 1, cd = d.getUTCDate();
    out.push({ key: cy + '-' + pad(cm) + '-' + pad(cd), y: cy, m: cm, d: cd, wd: d.getUTCDay(), inMonth: cm === m && cy === y });
  }
  return out;
}
// everything the block shows for one month, from the schedule
export function monthModel(db, ym, nowMs) {
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7), r = core.monthRange(y, m), todayKey = core.dayKey(nowMs), by = {};
  var ev = core.renewals(db, r.from, r.to, nowMs).filter(function (e) { return e.at >= r.from && e.at < r.to; });
  function day(k) { return by[k] || (by[k] = { charges: [], trials: [], overdue: [] }); }
  ev.forEach(function (e) {
    var k = core.dayKey(e.at);
    if (e.kind === 'charge' || e.kind === 'domain_autorenew') day(k).charges.push(e);
    else if (e.kind === 'trial_ends') day(k).trials.push(e);
    else if (e.kind === 'overdue') day(k).overdue.push(e);
  });
  var charges = ev.filter(function (e) { return e.kind === 'charge' || e.kind === 'domain_autorenew'; });
  var col = core.convertColumn(db, charges.map(moneyOf), core.reportCurrencyOf(db), null);
  var keys = Object.keys(by).sort(), withCharge = keys.filter(function (k) { return by[k].charges.length; });
  var next = withCharge.find(function (k) { return k >= todayKey; }) || withCharge[0] || null;
  var cells = monthCells(y, m).map(function (c) { var d = c.inMonth && by[c.key]; return Object.assign({ charges: [], trials: [], overdue: [] }, c, d || {}); });
  return { ym: ym, y: y, m: m, todayKey: todayKey, cells: cells, charges: charges, total: col.total, priced: col.rows.some(function (x) { return x.amount != null; }), next: next, daysWith: withCharge.length };
}
function state(nowMs) {
  var cur = ymOf(nowMs), c = S.cal && /^\d{4}-\d{2}$/.test(S.cal.ym || '') && S.cal.ym >= cur ? S.cal : null;
  return { ym: c ? c.ym : cur, sel: c && c.sel, cur: c && c.cur, now: cur };
}
// ---------- events: the page keeps S.cal, the click and key handlers in ui/events.js call these and then render ----------
export function calAct(act, a) {
  var st = state(now());
  if (act === 'cal-prev') { if (st.ym > st.now) S.cal = { ym: shiftMonth(st.ym, -1) }; }
  else if (act === 'cal-next') S.cal = { ym: shiftMonth(st.ym, 1) };
  else if (act === 'cal-today') S.cal = null;
  else if (act === 'cal-sel') S.cal = { ym: st.ym, sel: a.dataset.v, cur: a.dataset.v };
  else return false;
  return true;
}
// arrow keys move the day the keyboard is on (Home/End = the week's first and last day, PageUp/PageDown = the month); Enter and Space are the button's own click.
export function calKey(e) {
  var cell = e.target.closest && e.target.closest('[data-cal-day]'); if (!cell) return false;
  var key = cell.dataset.calDay, p = key.split('-').map(Number), wd = (new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay() + 6) % 7, delta = 0, month = 0;
  if (e.key === 'ArrowLeft') delta = -1; else if (e.key === 'ArrowRight') delta = 1; else if (e.key === 'ArrowUp') delta = -7; else if (e.key === 'ArrowDown') delta = 7;
  else if (e.key === 'Home') delta = -wd; else if (e.key === 'End') delta = 6 - wd; else if (e.key === 'PageUp') month = -1; else if (e.key === 'PageDown') month = 1; else return false;
  var d = month ? new Date(Date.UTC(p[0], p[1] - 1 + month, 1)) : new Date(Date.UTC(p[0], p[1] - 1, p[2] + delta));
  if (month) { var last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), Math.min(p[2], last))); }
  var nk = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()), cur = ymOf(now());
  if (nk.slice(0, 7) < cur) return true; // no earlier than this month
  var st = state(now()); S.cal = { ym: nk.slice(0, 7), sel: nk.slice(0, 7) === st.ym ? st.sel : null, cur: nk };
  return true;
}
// ---------- the block ----------
function monthTitle(y, m, inline) { return t(inline ? 'cal.in_month' : 'cal.month', { month: monName(m), y: y }); }
function dayText(c) { return wdName(c.wd) + ', ' + fmtDate(core.fromVN(c.y, c.m, c.d)); }
function cell(c, md, st, sel, cur) {
  if (!c.inMonth) return '<span class="cal-d out" role="gridcell" aria-hidden="true"><span class="cal-n">' + c.d + '</span></span>';
  var n = c.charges.length, shown = c.charges.slice(0, MAX_LOGOS), more = n - shown.length, today = c.key === md.todayKey, on = c.key === sel;
  var logos = shown.map(function (e) { return e.sub ? logoOf('subscriptions', e.sub) : logoOf('domains', e.domain); }).join('') + (more > 0 ? '<span class="cal-more">+' + more + '</span>' : '');
  var marks = (c.overdue.length ? '<span class="cal-mk red" title="' + h(t('cal.mk_overdue')) + '">' + ic('alert') + '</span>' : '') + (c.trials.length ? '<span class="cal-mk amber" title="' + h(t('cal.mk_trial')) + '">' + ic('clock') + '</span>' : '');
  var label = dayText(c) + (n ? ', ' + tn('cal.n_charges', n) : '') + (c.trials.length ? ', ' + t('cal.mk_trial') : '') + (c.overdue.length ? ', ' + t('cal.mk_overdue') : '');
  return '<button type="button" class="cal-d' + (today ? ' today' : '') + (on ? ' sel' : '') + (n || marks ? ' has' : '') + '" role="gridcell" data-act="cal-sel" data-v="' + c.key + '" data-cal-day="' + c.key + '" tabindex="' + (c.key === cur ? 0 : -1) + '" aria-selected="' + on + '"' + (today ? ' aria-current="date"' : '') + ' aria-label="' + h(label) + '"><span class="cal-n">' + c.d + '</span><span class="cal-l">' + logos + marks + '</span></button>';
}
function dayRow(e) {
  var s = e.sub, d = e.domain, name = s ? s.name : d.name, g = groupsOn().length > 1 ? groupChip(s ? core.groupOfPlan(s) : 'domains') : '';
  var logo = s ? logoOf('subscriptions', s) : logoOf('domains', d), money = '';
  if (e.kind === 'trial_ends') money = '<span class="muted cd-tr">' + ic('clock') + h(t('cal.mk_trial')) + '</span>';
  else if (e.money && e.money.amount != null) money = '<b class="num">' + (e.varies ? '≈ ' : '') + h(fmtMoney(e.money)) + '</b>' + (e.money.currency !== reportCurrency() && e.amount != null ? '<small class="num">≈ ' + h(fmtRep(e.amount)) + '</small>' : '');
  else money = '<span class="muted">—</span>';
  return '<div class="cd-r' + (e.kind === 'overdue' ? ' over' : '') + '" data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '">' + logo + '<div class="cd-m"><b class="nm" title="' + h(name) + '">' + h(name) + '</b>' + (g ? '<small>' + g + '</small>' : '') + '</div><div class="cd-v">' + money + paidBtn(e) + '</div></div>';
}
export function calendarBlock(nowMs) {
  var st = state(nowMs), md = monthModel(S.db, st.ym, nowMs), empty = isEmptyWorkspace(S.db), thisMonth = st.ym === st.now;
  var sel = st.sel && md.cells.some(function (c) { return c.inMonth && c.key === st.sel; }) ? st.sel : md.next, cur = st.cur && md.cells.some(function (c) { return c.inMonth && c.key === st.cur; }) ? st.cur : sel || (thisMonth ? md.todayKey : md.cells.find(function (c) { return c.inMonth; }).key);
  var wds = [1, 2, 3, 4, 5, 6, 0].map(function (i) { return '<span role="columnheader" abbr="' + h(wdName(i)) + '">' + h(t('cal.wd.' + i)) + '</span>'; }).join('');
  var rows = '';
  for (var i = 0; i < md.cells.length; i += 7) rows += '<div class="cal-row" role="row">' + md.cells.slice(i, i + 7).map(function (c) { return cell(c, md, st, sel, cur); }).join('') + '</div>';
  var nav = '<div class="cal-bar"><button type="button" class="ib cal-nav" data-act="cal-prev" aria-label="' + h(t('cal.prev')) + '"' + (thisMonth ? ' disabled' : '') + '>' + ic('chev_l') + '</button><b class="cal-mo" aria-live="polite">' + h(monthTitle(md.y, md.m)) + '</b><button type="button" class="ib cal-nav" data-act="cal-next" aria-label="' + h(t('cal.next')) + '">' + ic('chev_r') + '</button><button type="button" class="btn sm cal-today" data-act="cal-today"' + (thisMonth && sel === md.next ? ' disabled' : '') + '>' + h(t('cal.today')) + '</button></div>';
  var sc = sel && md.cells.find(function (c) { return c.key === sel; }), items = sc ? sc.overdue.concat(sc.charges, sc.trials) : [], side;
  if (empty) side = '<div class="cal-empty"><p>' + h(t('cal.empty')) + '</p><button type="button" class="btn pri" data-act="new" data-c="subscriptions">' + ic('plus') + h(t('cal.add_first')) + '</button></div>';
  else if (!sc) side = '<div class="cal-empty"><p>' + h(t('cal.none_month', { month: monthTitle(md.y, md.m, true) })) + '</p></div>';
  else side = '<div class="cal-dt">' + h(t(items.length ? 'cal.on_day' : 'cal.nothing_on', { date: dayText(sc) })) + '</div>' + (items.length ? '<div class="cd-l">' + items.map(dayRow).join('') + '</div>' : '');
  var foot = '<div class="cal-foot"><span><b>' + h(t(thisMonth ? 'cal.total_left' : 'cal.total', { month: monthTitle(md.y, md.m, true) })) + '</b>' + (md.charges.length ? '<small>' + h(tn('cal.n_charges', md.charges.length)) + '</small>' : '') + '</span><b class="num cal-tv">' + h(md.priced ? approx(md.total) + fmtRep(md.total.amount) : fmtRep(0)) + '</b></div>';
  var head = sectionHead('cal', t('cal.title'), null, '', shLink('#/subs/all', t('cal.view_all')), null, 'money');
  return { id: 'calendar', w: 2, html: blk(2, head + nav + '<div class="cal-body"><div class="cal-gw"><div class="cal-g" role="grid" aria-label="' + h(monthTitle(md.y, md.m)) + '"><div class="cal-wd" role="row">' + wds + '</div>' + rows + '</div></div><div class="cal-side">' + side + '</div></div>' + foot, 'cal') };
}
// The empty calendar carries the one "Add your first plan" button of an empty workspace (the Getting started list drops its own while the calendar is shown).
export function calendarOwnsFirstPlan() {
  var saved = savedFor(S.db.settings && S.db.settings.ui, 'today'), mine = saved && saved.find(function (b) { return b && b.id === 'calendar'; });
  return isEmptyWorkspace(S.db) && !(mine && mine.hidden === true);
}
