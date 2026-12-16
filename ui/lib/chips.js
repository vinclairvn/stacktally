import { h, ic } from './dom.js';
import { cap, dayDiff, fmtDate, now, whenText } from './format.js';
import { t, tn } from './i18n.js';
import { decisionOf, get, nextDateOf, planWho } from './records.js';
import { L, S } from '../state.js';

// one colour per urgency, each with an icon, so colour is never the only signal: red = overdue (exclamation), amber = within 3 days (clock), green = fine (check), neutral = later (calendar)
var TONE_IC = { red: 'alert', amber: 'clock', green: 'check', '': 'cal' };
export function statusChip(tone, text, title) { return '<span class="chip ' + (tone || '') + '"' + (title ? ' title="' + h(title) + '"' : '') + '>' + ic(TONE_IC[tone || '']) + '<span>' + text + '</span></span>'; }
// What happens on a day and when, in one chip: "Renews Thursday 17/12 \u00b7 Tomorrow". kind is the kind of a core.renewals entry; near = the date alone, so that a narrow column keeps its three lines.
export function renewChip(ms, kind, near) {
  if (ms == null) return '';
  var d = dayDiff(ms), date = fmtDate(ms, core.vn(ms).y !== core.vn(now()).y);
  if (kind === 'overdue' || (d < 0 && kind === 'charge')) return statusChip('red', h(tn('rn.over', Math.max(1, -d))), date);
  if (d < 0 || d > 3) return statusChip('', h(t('rn.' + kind, { when: date })));
  if (near) return statusChip('amber', h(t('rn.' + kind, { when: date })), cap(d > 1 ? tn('today.left', d) : whenText(ms)));
  var day = t('when.day.' + core.vn(ms).wd).replace(/^Th\u1ee9/, 'th\u1ee9') + ' ' + date;
  return statusChip('amber', h(t('rn.' + kind, { when: day })) + '<span class="rn-l"> \u00b7 ' + h(cap(d > 1 ? tn('today.left', d) : whenText(ms))) + '</span>');
}
// The same for a plan: its next charge, or the day it ends once its renewal is canceled.
export function planChip(s, near) {
  if (!s || ['canceled', 'expired'].indexOf(s.status) >= 0) return '';
  var next = core.parseT(s.nextRenewalAt), end = core.parseT(s.cancelsAt), trial = s.status === 'trial' && core.parseT(s.trialEndsAt);
  return s.status === 'canceling' ? renewChip(end != null ? end : next, 'cancels', near) : trial ? renewChip(trial, 'trial_ends', near) : renewChip(next, 'charge', near);
}
// THE card of an account, a plan or a domain. Always the same three lines, on every page:
//   1 the name (login before the @, or what the plan is called)   2 what happens when, then which plan   3 the login email
// A table with a date column of its own leaves the chip out. open: the record the name links to.
export function whoBlock(w, o) {
  o = o || {};
  var name = '<b class="nm" title="' + h(w.title || w.name) + '">' + h(w.name).replace(/(\w)\.(?=\w)/g, '$1.<wbr>') + (o.mark || '') + '</b>';
  return '<div class="w3">' + (o.open ? '<a href="#" data-open="' + h(o.open) + '">' + name + '</a>' : name) +
    (o.chip || w.plan ? '<div class="w3-p">' + (o.chip || '') + (w.plan ? '<span>' + h(w.plan) + '</span>' : '') + '</div>' : '') +
    (w.email && w.email !== w.name ? '<div class="w3-e" title="' + h(w.email) + '">' + h(w.email) + '</div>' : '') + (o.more || '') + '</div>';
}
// The three lines of a plan or a domain; one without an AI account says its provider where the AI plan would stand.
export function whoOf(rec, domain) {
  var w = domain ? { name: rec.name, plan: '', email: '' } : planWho(rec), p = get('providers', domain ? rec.registrarId : rec.providerId);
  return Object.assign({}, w, { title: rec.name, plan: w.plan || (p && p.name !== w.name ? p.name.replace(' Registrar', '') : '') });
}
export function dueChip(ms) {
  var d = dayDiff(ms);
  if (d < 0) return statusChip('red', tn('due.over', -d));
  if (d === 0) return statusChip('amber', t('when.today'));
  if (d === 1) return statusChip('amber', t('when.tomorrow'));
  return statusChip(d <= 3 ? 'amber' : '', tn('due.left', d));
}
// a day in a list: "Saturday 19/12" over "in 3 days"; amber within 3 days, red once it has passed
export function whenCell(ms) {
  var left = dayDiff(ms), far = core.vn(ms).y !== core.vn(now()).y;
  return '<b class="num">' + h(far ? fmtDate(ms) : t('when.day.' + core.vn(ms).wd) + ' ' + fmtDate(ms, false)) + '</b><small class="' + (left < 0 ? 'late' : left <= 3 ? 'soon' : '') + '">' + h(left < 0 || left > 1 ? cap(left < 0 ? whenText(ms) : tn('today.left', left)) : cap(whenText(ms))) + '</small>';
}
export function metaChip(r) {
  var st = (r && r._meta && r._meta.status) || 'unverified';
  var cls = st === 'verified' ? 'green' : st === 'inferred' ? 'teal' : st === 'superseded' ? '' : 'amber';
  return '<span class="chip ' + cls + '">' + L.meta[st] + '</span>';
}
// short: the logo and the last 4 digits only (a table column that is narrow); the full label is in the title
export function pmChip(id, short) {
  var p = get('paymentMethods', id); if (!p) return '<span class="muted">—</span>';
  var n = p.network === 'mastercard' ? '<img src="assets/logos/mastercard.svg" alt="Mastercard">' : p.network === 'visa' ? '<img class="wm" src="assets/logos/visa.svg" alt="Visa">' : p.network === 'amex' ? '<img class="wm" src="assets/logos/americanexpress.svg" alt="American Express">' : short ? ic('cards') : '<i>' + h((p.network || t('chip.card')).toUpperCase()) + '</i>';
  var bank = short ? '' : h(({ Vietcombank: 'VCB', Payoneer: 'PO' })[(p.bank || '').split(' ')[0]] || (p.bank || '').split(' ')[0]);
  return '<span class="card-chip' + (short ? ' short' : '') + '" title="' + h(p.label + (p.bank ? ' · ' + p.bank : '')) + '">' + n + bank + ' •' + h(p.last4 || '????') + '</span>';
}
export function decideSeg(c, r) {
  var nd = nextDateOf(c, r); if (nd == null) return '<span class="muted">—</span>';
  var v = decisionOf(c, r), ref = c + ':' + h(r.id), d = core.dayKey(nd);
  return '<span class="seg3" title="' + h(t('chip.decide_for', { date: fmtDate(nd) })) + '">' + [['keep', t('seg.keep')], ['none', t('seg.none')], ['drop', t('seg.drop')]].map(function (x) {
    var on = (v || 'none') === x[0]; return '<button class="' + x[0] + (on ? ' on' : '') + '" data-act="decide" data-ref="' + ref + '" data-v="' + x[0] + '" data-for="' + d + '">' + x[1] + '</button>'; }).join('') + '</span>';
}
export function unvDot(c, r, q) { return q[c + ':' + r.id] ? '<span class="udot" title="' + h(t('chip.unverified')) + '"></span>' : ''; }
export function twoFAChip(v) { return v === 'on' ? '<span class="chip green">' + L.twoFA.on + '</span>' : v === 'off' ? '<span class="chip red">' + L.twoFA.off + '</span>' : '<span class="chip">' + L.twoFA.unknown + '</span>'; }
export function autoChip(d) { var a = core.parseT(d.autoRenewAt); return (d.autoRenew === true ? '<span class="chip green">' + t('chip.auto_on') + '</span>' : d.autoRenew === false ? '<span class="chip red" title="' + h(t('chip.auto_off_title')) + '">' + ic('alert') + L.twoFA.off + '</span>' : '<span class="chip">' + L.twoFA.unknown + '</span>') + (a && d.autoRenew === true ? '<small>' + t('chip.charged', { date: fmtDate(a) }) + '</small>' : ''); }
export function fieldChip(r, f) { var m = r._meta && r._meta.fields && r._meta.fields[f]; return m && m.status !== 'verified' ? '<span class="chip ' + (m.status === 'inferred' ? 'teal' : 'amber') + '">' + t(m.status === 'inferred' ? 'chip.guessed' : 'chip.not_seen') + '</span>' : ''; }
// "Paid" sits on the plan's own next bill only (an overdue one, or the first charge); the repeats after it are forecasts, and the muted rows are not due yet.
// The button waits for the day itself, so a row a week away does not ask for anything; paying early is in the detail panel.
export function paidBtn(e) {
  var s = e.sub; if (!s || dayDiff(e.at) > 0 || (e.kind !== 'overdue' && e.kind !== 'charge') || e.at !== core.parseT(s.nextRenewalAt) || !core.payOps(S.db, s.id, {}).ok) return '';
  return '<div class="paidw"><button class="btn sm quiet" data-act="paid" data-s="' + h(s.id) + '" title="' + h(t('paid.paid_title')) + '">' + t('paid.paid') + '</button></div>';
}
