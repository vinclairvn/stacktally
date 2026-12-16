import { paidBtn, pmChip } from './chips.js';
import { blk, h, ic, sectionHead, shLink } from './dom.js';
import { approx, fmtDate, fmtMoney, fmtRep, monName, now, reportCurrency, wdName } from './format.js';
import { t, tn } from './i18n.js';
import { logoOf, provTile } from './logos.js';
import { savedFor } from './layout.js';
import { moneyOf, planTitle } from './records.js';
import { isEmptyWorkspace } from './setup.js';
import { groupChip, groupsOn } from './tracking.js';
import { S } from '../state.js';

// the month calendar block of Today (id "calendar"): a Mon-Sun grid, the charges of the month on their days ----------
// Payments come from the ledger, and scheduled charges and markers come from renewals.
// S.cal = { ym, sel, cur } holds the month shown, the day picked and the day the keyboard is on.
var MAX_LOGOS = 2;
var HISTORY_MONTHS = 24;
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
function isCharge(e) { return e.kind === 'charge' || e.kind === 'domain_autorenew'; }
function dayItems() { return { paid: [], charges: [], trials: [], overdue: [], expires: [] }; }

// Use the same payment window for the day cells and the paid total.
export function monthModel(db, ym, nowMs) {
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7), r = core.monthRange(y, m), todayKey = core.dayKey(nowMs), by = {};
  var paidTo = Math.min(r.to, nowMs + 1), paid = core.ledger(db, r.from, paidTo);
  var ev = core.renewals(db, r.from, r.to, nowMs);
  function day(k) { return by[k] || (by[k] = dayItems()); }
  paid.forEach(function (p) { day(core.dayKey(p.at)).paid.push(p); });
  ev.forEach(function (e) {
    if (e.at < r.from || e.at >= r.to) return;
    var k = core.dayKey(e.at);
    if (isCharge(e) && k >= todayKey) day(k).charges.push(e);
    else if (e.kind === 'trial_ends') day(k).trials.push(e);
    else if (e.kind === 'overdue') day(k).overdue.push(e);
    else if (e.kind === 'domain_expires' && k >= todayKey) day(k).expires.push(e); // it ends that day; no money leaves by itself
  });
  var keys = Object.keys(by).sort(), withCharge = keys.filter(function (k) { return by[k].charges.length; });
  var charges = withCharge.flatMap(function (k) { return by[k].charges; });
  var col = core.convertColumn(db, charges.map(moneyOf), core.reportCurrencyOf(db), null);
  var next = withCharge[0] || null;
  var cells = monthCells(y, m).map(function (c) { return Object.assign(dayItems(), c, c.inMonth && by[c.key]); });
  return { ym: ym, y: y, m: m, todayKey: todayKey, cells: cells, paidTo: paidTo, charges: charges, total: col.total, priced: col.rows.some(function (x) { return x.amount != null; }),
    paid: paid, paidTotal: core.spend(db, r.from, paidTo), next: next, daysWith: withCharge.length };
}
function state(nowMs) {
  var cur = ymOf(nowMs), limit = shiftMonth(cur, -HISTORY_MONTHS);
  var paid = core.ledger(S.db, null, nowMs + 1), earliest = paid.length ? ymOf(paid[paid.length - 1].at) : cur;
  // A past due date can predate all recorded payments.
  core.renewals(S.db, nowMs, nowMs, nowMs).forEach(function (e) {
    if (e.kind === 'overdue' && ymOf(e.at) < earliest) earliest = ymOf(e.at);
  });
  if (earliest < limit) earliest = limit;
  var c = S.cal && /^\d{4}-(0[1-9]|1[0-2])$/.test(S.cal.ym || '') ? S.cal : null;
  return { ym: c ? (c.ym < earliest ? earliest : c.ym) : cur, sel: c && c.sel, cur: c && c.cur, now: cur, earliest: earliest };
}

// Today replaces the calendar markup on each render. Keep the live region outside that markup.
var monthStatus, monthAnnouncement;
function announceMonth(ym) {
  if (!monthStatus) {
    monthStatus = document.createElement('div');
    monthStatus.className = 'vh';
    monthStatus.setAttribute('role', 'status');
    monthStatus.setAttribute('aria-live', 'polite');
    monthStatus.setAttribute('aria-atomic', 'true');
    document.body.appendChild(monthStatus);
  }
  clearTimeout(monthAnnouncement);
  monthAnnouncement = setTimeout(function () { monthStatus.textContent = monthTitle(+ym.slice(0, 4), +ym.slice(5, 7)); }, 100);
}
// ---------- events: the page keeps S.cal, the click and key handlers in ui/events.js call these and then render ----------
export function calAct(act, a) {
  if (['cal-prev', 'cal-next', 'cal-today', 'cal-sel'].indexOf(act) < 0) return false;
  var st = state(now());
  if (act === 'cal-prev') {
    if (st.ym === st.earliest) return true;
    S.cal = { ym: shiftMonth(st.ym, -1) };
  }
  else if (act === 'cal-next') S.cal = { ym: shiftMonth(st.ym, 1) };
  else if (act === 'cal-today') S.cal = null;
  else S.cal = { ym: st.ym, sel: a.dataset.v, cur: a.dataset.v };
  var ym = S.cal ? S.cal.ym : st.now;
  if (ym !== st.ym) announceMonth(ym);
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
  var nk = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()), st = state(now()), ym = nk.slice(0, 7);
  if (ym < st.earliest) { ym = st.ym; nk = key; }
  S.cal = { ym: ym, sel: ym === st.ym ? st.sel : null, cur: nk };
  if (ym !== st.ym) announceMonth(ym);
  return true;
}
// ---------- the block ----------
function monthTitle(y, m, inline) { return t(inline ? 'cal.in_month' : 'cal.month', { month: monName(m), y: y }); }
function dayText(c) { return wdName(c.wd) + ', ' + fmtDate(core.fromVN(c.y, c.m, c.d)); }
function chargeLogo(e) { return e.sub ? logoOf('subscriptions', e.sub) : logoOf('domains', e.domain); }
function brief(n) { return fmtRep(n, { compact: true, min: 1000 }); }
// What a day, or a week, comes to: recorded payments and the charges still to come.
function sumOf(md, cells) {
  var day = cells.filter(function (c) { return c.inMonth; }); if (!day.length) return null;
  var from = core.fromVN(day[0].y, day[0].m, day[0].d), last = day[day.length - 1], to = Math.min(core.fromVN(last.y, last.m, last.d + 1), md.paidTo);
  var ch = day.flatMap(function (c) { return c.charges; }), has = ch.length || day.some(function (c) { return c.paid.length; }); if (!has) return null;
  var paid = to > from ? core.spend(S.db, from, to) : { total: 0 }, col = core.convertColumn(S.db, ch.map(moneyOf), reportCurrency(), null);
  if (!day.some(function (c) { return c.paid.length; }) && !col.rows.some(function (r) { return r.amount != null; })) return null;
  return paid.total + (col.total.amount || 0);
}
function cell(c, md, sel, cur) {
  if (!c.inMonth) return '<span class="cal-d out" role="gridcell" aria-hidden="true"><span class="cal-n">' + c.d + '</span></span>';
  var n = c.charges.length, p = c.paid.length, today = c.key === md.todayKey, on = c.key === sel, sum = sumOf(md, [c]);
  var logos = c.paid.slice(0, MAX_LOGOS).map(function (r) { return '<span class="cal-paid" aria-hidden="true">' + provTile(r.providerId) + '</span>'; })
    .concat(c.charges.slice(0, Math.max(0, MAX_LOGOS - p)).map(chargeLogo)).join('');
  if (!n && !p && c.expires.length) logos = chargeLogo(c.expires[0]);
  var more = n + p - MAX_LOGOS;
  if (more > 0) logos += '<span class="cal-more">+' + more + '</span>';
  var name = n + p === 1 ? (p ? c.paid[0].label || '' : (c.charges[0].sub ? planTitle(c.charges[0].sub) : c.charges[0].domain.name)) : n + p ? tn('cal.n_charges', n + p) : c.expires.length ? c.expires[0].domain.name : '';
  var marks = (p && !n ? '<span class="cal-mk green" title="' + h(tn('cal.n_paid', p)) + '">' + ic('check') + '</span>' : '') + (c.overdue.length ? '<span class="cal-mk red" title="' + h(t('cal.mk_overdue')) + '">' + ic('alert') + '</span>' : '') + (c.trials.length ? '<span class="cal-mk amber" title="' + h(t('cal.mk_trial')) + '">' + ic('clock') + '</span>' : '') + (c.expires.length ? '<span class="cal-mk amber" title="' + h(t('today.r_dom_expires')) + '">' + ic('domains') + '</span>' : '');
  var label = dayText(c) + (p ? ', ' + tn('cal.n_paid', p) : '') + (n ? ', ' + tn('cal.n_charges', n) : '') + (c.trials.length ? ', ' + t('cal.mk_trial') : '') + (c.overdue.length ? ', ' + t('cal.mk_overdue') : '') + (c.expires.length ? ', ' + t('today.r_dom_expires') : '');
  return '<button type="button" class="cal-d' + (today ? ' today' : '') + (on ? ' sel' : '') + (n ? ' due' : p ? ' paid' : '') + (c.key < md.todayKey ? ' gone' : '') + '" role="gridcell" data-act="cal-sel" data-v="' + c.key + '" data-cal-day="' + c.key + '" tabindex="' + (c.key === cur ? 0 : -1) + '" aria-selected="' + on + '"' + (today ? ' aria-current="date"' : '') + ' aria-label="' + h(label) + '"><span class="cal-n">' + c.d + '</span>' + (marks ? '<span class="cal-mks">' + marks + '</span>' : '') +
    (logos ? '<span class="cal-l">' + logos + '</span><span class="cal-nm">' + h(name) + '</span>' + (!sum ? '' : '<b class="num">' + h(brief(sum)) + '</b>') : '') + '</button>';
}
function dayRow(e) {
  var s = e.sub, d = e.domain, name = s ? planTitle(s) : d.name, g = groupsOn().length > 1 ? groupChip(s ? core.groupOfPlan(s) : 'domains') : '';
  var logo = chargeLogo(e), money = '';
  if (e.kind === 'trial_ends') money = '<span class="muted cd-tr">' + ic('clock') + h(t('cal.mk_trial')) + '</span>';
  else if (e.money && e.money.amount != null) money = '<b class="num">' + (e.varies ? '≈ ' : '') + h(fmtMoney(e.money)) + '</b>' + (e.money.currency !== reportCurrency() && e.amount != null ? '<small class="num">≈ ' + h(fmtRep(e.amount)) + '</small>' : '');
  else money = '<span class="muted">—</span>';
  return '<div class="cd-r' + (e.kind === 'overdue' ? ' over' : '') + '" data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '">' + logo + '<div class="cd-m"><b class="nm" title="' + h(name) + '">' + h(name) + '</b>' + (g ? '<small>' + g + '</small>' : '') + '</div><div class="cd-v">' + money + paidBtn(e) + '</div></div>';
}
function paidRow(r) {
  var name = r.label || '—', ref = (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id;
  var reported = r.amount == null ? '' : approx(r) + fmtRep(r.amount);
  var showOriginal = r.original && r.original.amount != null && (!reported || r.original.currency !== reportCurrency());
  var money = showOriginal ? (!r.fromInvoice && r.src.type === 'refund' ? '−' : '') + fmtMoney(r.original) : reported || '—';
  var converted = showOriginal && reported ? '<small class="num">' + h(reported) + '</small>' : '';
  return '<div class="cd-r" data-open="' + h(ref) + '">' + provTile(r.providerId) + '<div class="cd-m"><b class="nm" title="' + h(name) + '">' + h(name) + '</b><small>' + pmChip(r.paymentMethodId, true) + '</small></div><div class="cd-v"><b class="num">' + h(money) + '</b>' + converted + '</div></div>';
}
function nextCharges(db, sc, nowMs) {
  var p = core.vn(nowMs), from = Math.max(core.fromVN(sc.y, sc.m, sc.d + 1), core.fromVN(p.y, p.m, p.d));
  var charges = core.renewals(db, from, Infinity, nowMs).filter(function (e) { return isCharge(e) && e.at >= from; });
  if (!charges.length) return [];
  var key = core.dayKey(charges[0].at);
  return charges.filter(function (e) { return core.dayKey(e.at) === key; });
}
function summary(label, amount, count) {
  return '<div class="cal-foot"><span><b>' + h(label) + '</b>' + (count ? '<small>' + h(count) + '</small>' : '') + '</span><b class="num cal-tv">' + h(amount) + '</b></div>';
}
export function calendarBlock(nowMs) {
  var st = state(nowMs), md = monthModel(S.db, st.ym, nowMs), empty = isEmptyWorkspace(S.db), thisMonth = st.ym === st.now, past = st.ym < st.now;
  var days = md.cells.filter(function (c) { return c.inMonth; });
  var firstActivity = days.find(function (c) { return c.paid.length || c.overdue.length || c.trials.length; });
  var defaultDay = md.next || (firstActivity && firstActivity.key) || (thisMonth ? md.todayKey : days[0].key);
  var sc = days.find(function (c) { return c.key === st.sel; }) || days.find(function (c) { return c.key === defaultDay; });
  var cur = days.some(function (c) { return c.key === st.cur; }) ? st.cur : sc.key;
  var wds = [1, 2, 3, 4, 5, 6, 0].map(function (i) { return '<span role="columnheader" abbr="' + h(wdName(i)) + '">' + h(t('cal.wd.' + i)) + '</span>'; }).join('') + '<span class="cal-wk" role="columnheader">' + h(t('cal.week')) + '</span>';
  var rows = '';
  for (var i = 0; i < md.cells.length; i += 7) {
    var week = md.cells.slice(i, i + 7), sum = sumOf(md, week);
    rows += '<div class="cal-row' + (week.some(function (c) { return c.paid.length || c.charges.length || c.expires.length; }) ? '' : ' bare') + '" role="row">' + week.map(function (c) { return cell(c, md, sc.key, cur); }).join('') + '<span class="cal-wk num" role="gridcell">' + (sum == null ? '' : h(brief(sum))) + '</span></div>';
  }
  var nav = '<div class="cal-bar"><button type="button" class="ib cal-nav" data-act="cal-prev" aria-label="' + h(t('cal.prev')) + '"' + (st.ym === st.earliest ? ' aria-disabled="true"' : '') + '>' + ic('chev_l') + '</button><b class="cal-mo">' + h(monthTitle(md.y, md.m)) + '</b><button type="button" class="ib cal-nav" data-act="cal-next" aria-label="' + h(t('cal.next')) + '">' + ic('chev_r') + '</button><button type="button" class="btn sm cal-today" data-act="cal-today"' + (thisMonth && sc.key === defaultDay ? ' aria-disabled="true"' : '') + '>' + h(t('cal.today')) + '</button></div>';
  var events = sc.overdue.concat(sc.charges, sc.trials, sc.expires), dayRows = '', side;
  if (empty) side = '<div class="cal-empty"><p>' + h(t('cal.empty')) + '</p><button type="button" class="btn" data-act="new" data-c="subscriptions">' + ic('plus') + h(t('cal.add_first')) + '</button></div>';
  else {
    var date = dayText(sc), caption;
    if (sc.paid.length || events.length) {
      caption = t(sc.paid.length ? (events.length ? 'cal.activity_on' : 'cal.paid_on') : 'cal.on_day', { date: date });
      dayRows = sc.paid.map(paidRow).concat(events.map(dayRow)).join('');
    } else {
      var upcoming = nextCharges(S.db, sc, nowMs);
      caption = upcoming.length ? t('cal.next_charge_day', { date: date, next: fmtDate(upcoming[0].at) }) : t('cal.empty_day', { date: date });
      dayRows = upcoming.map(dayRow).join('');
    }
    side = '<div class="cal-dt">' + h(caption) + '</div>' + (dayRows ? '<div class="cd-l">' + dayRows + '</div>' : '');
  }
  var month = monthTitle(md.y, md.m, true), foot = '';
  if (thisMonth || past) foot += summary(t(thisMonth ? 'cal.paid_so_far' : 'cal.paid_month', { month: month }) + (past ? ':' : ''), approx(md.paidTotal) + fmtRep(md.paidTotal.total), md.paid.length ? tn('cal.n_paid', md.paid.length) : '');
  if (!past) foot += summary(t(thisMonth ? 'cal.total_left' : 'cal.total', { month: month }), md.priced ? approx(md.total) + fmtRep(md.total.amount) : fmtRep(0), md.charges.length ? tn('cal.n_charges', md.charges.length) : '');
  var head = sectionHead('cal', t('cal.title'), null, '', shLink('#/subs/all', t('cal.view_all')), null, 'money');
  return { id: 'calendar', w: 2, html: blk(2, head + nav + '<div class="cal-body"><div class="cal-gw"><div class="cal-g" role="grid" aria-label="' + h(monthTitle(md.y, md.m)) + '"><div class="cal-wd" role="row">' + wds + '</div>' + rows + '</div></div><div class="cal-side' + (st.sel || empty ? '' : ' auto') + '">' + side + '</div></div><div class="cal-feet">' + foot + '</div>', 'cal') };
}
// The empty calendar carries the one "Add your first plan" button of an empty workspace (the Getting started list drops its own while the calendar is shown).
export function calendarOwnsFirstPlan() {
  var saved = savedFor(S.db.settings && S.db.settings.ui, 'today'), mine = saved && saved.find(function (b) { return b && b.id === 'calendar'; });
  return isEmptyWorkspace(S.db) && !(mine && mine.hidden === true);
}
