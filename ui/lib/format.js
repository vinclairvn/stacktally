import { getLang, locale, t, tn } from './i18n.js';

// ---------- numbers, money, dates: every number and date shown goes through here, in the language chosen in Settings ----------
export function wdName(i) { return t('l.wd.' + i); }
export function now() { return Date.now(); }
// ---------- money: one formatter (core.formatMoney, Intl) for every amount; the language picks the locale and the unit words ----------
// The report currency is set once per data load (setReportCurrency); an amount in it is fmtRep(n), its short form fmtShort(n).
var repCur = 'USD';
export function setReportCurrency(c) { repCur = c || 'USD'; }
export function reportCurrency() { return repCur; }
function unitWords() { return { k: t('fmt.u.k'), m: t('fmt.u.m'), b: t('fmt.u.b') }; }
function money(n, cur, o) { return n == null ? '—' : core.formatMoney(n, cur || repCur, { locale: locale(), units: unitWords(), compact: o && o.compact, bare: o && o.bare, min: o && o.min }); }
// number in the report currency, in full: $1,234.50 / 25.990 ₫
export function fmtRep(n, o) { return money(n, repCur, o); }
// the short form: $25.7K / 25,7 tr ₫ (amounts under 1M for VND, 10K for USD stay in full)
export function fmtShort(n, o) { return money(n, repCur, Object.assign({ compact: true }, o)); }
// chart axis: the short form without the currency (the chart says which currency it is in), from 1k
export function fmtAxis(v) { return money(v, repCur, { compact: true, bare: true, min: 1000 }); }
export function fmtPercent(value, options) { return new Intl.NumberFormat(locale(), { style: 'percent', ...options }).format(value); }
// {amount, currency} in its own currency; no currency = the report currency
// a rough guide in a currency that is not the report currency: Vietnamese writes the code after the number (10 USD, a symbol such as $ is read as a different currency in vi); English keeps the symbol ($10.00)
export function fmtGuide(n, cur) {
  if (getLang() !== 'vi') return fmtMoney({ amount: n, currency: cur });
  try { return new Intl.NumberFormat(locale(), { style: 'currency', currency: cur, currencyDisplay: 'code', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n); } catch (e) { return n + ' ' + cur; }
}
// the usual price under a service's name: "15.49 USD / month"; a guide in USD, never a figure from the user's data
export function tplPrice(x) { return fmtGuide(x.usd, 'USD') + ' / ' + t('tpl.per_' + x.cycle); }
export function fmtMoney(m, o) { return !m || m.amount == null ? '—' : money(m.amount, m.currency, o); }
// the mark in front of a converted figure: "≈ " for a partial result (a refund of unknown amount, so the real figure can be lower or higher),
// "≥ " when some items had no rate or price, "≈ " when a rate was used, else nothing. A result without `partial` keeps the old behaviour.
export function approx(r) { return r && r.partial ? '≈ ' : r && r.unknown ? '≥ ' : r && r.estimated ? '≈ ' : ''; }
// the short note that goes with a partial figure; empty for any other
export function partialNote(r) { return r && r.partial ? t('fmt.partial') : ''; }
// "1 USD = 25,990 VND" from the pair key; the rate keeps up to 6 decimals
export function fmtRate(key, rate) { return '1 ' + key.slice(0, 3) + ' = ' + Number(rate).toLocaleString(locale(), { maximumFractionDigits: 6 }) + ' ' + key.slice(4); }
export function d2(n) { return (n < 10 ? '0' : '') + n; }
function intl(opts, y, m, d) { return new Intl.DateTimeFormat(locale(), Object.assign({ timeZone: 'UTC' }, opts)).format(Date.UTC(y, m - 1, d)); }
// vi: 07/12/2026 (07/12 without the year; Intl writes a dash there, so that case is built by hand); en: Dec 7, 2026 (Dec 7)
export function fmtDate(ms, withYear) {
  if (ms == null) return '—'; var p = core.vn(ms), y = withYear !== false;
  if (getLang() === 'vi') return y ? intl({ day: '2-digit', month: '2-digit', year: 'numeric' }, p.y, p.m, p.d) : d2(p.d) + '/' + d2(p.m);
  return intl(y ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }, p.y, p.m, p.d);
}
export function fmtDT(ms) { if (ms == null) return '—'; var p = core.vn(ms); return fmtDate(ms) + ' ' + d2(p.h) + ':' + d2(p.mi); }
export function fmtD(s) { return fmtDate(core.parseT(s)); }
export function dayDiff(ms) { var a = core.vn(now()), b = core.vn(ms); return Math.round((core.fromVN(b.y, b.m, b.d) - core.fromVN(a.y, a.m, a.d)) / core.DAY); }
export function countdown(ms) {
  var s = Math.max(0, Math.floor((ms - now()) / 1000)), d = Math.floor(s / 86400); s %= 86400;
  var hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
  return d ? t('fmt.countdown', { d: d, h: hh }) : d2(hh) + ':' + d2(mm) + ':' + d2(ss);
}
export function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
export function whenText(ms) { var d = dayDiff(ms); return d < 0 ? tn('when.over', -d) : d === 0 ? t('when.today') : d === 1 ? t('when.tomorrow') : tn('when.in', d); }
export function groupBy(arr, f) { var m = {}, o = []; arr.forEach(function (x) { var k = f(x); if (!m[k]) { m[k] = []; o.push(k); } m[k].push(x); }); return o.map(function (k) { return [k, m[k]]; }); }
// "2026-12" -> vi 12/2026, en Dec 2026; no key -> "All months"
export function ymLabel(k) { if (!k) return t('fmt.allMonths'); if (getLang() === 'vi') return +k.slice(5) + '/' + k.slice(0, 4); return intl({ month: 'short', year: 'numeric' }, +k.slice(0, 4), +k.slice(5), 1); }
// "2026-12" -> short axis month, without its year.
export function ymShort(k) { return getLang() === 'vi' ? k.slice(5) : intl({ month: 'short' }, +k.slice(0, 4), +k.slice(5), 1); }
// "Month 12" text: vi uses the number, en the month name
export function monName(m) { return getLang() === 'vi' ? String(m) : intl({ month: 'long' }, 2000, m, 1); }
export function monthText(ym) { return t('fmt.month', { m: ymLabel(ym) }); }
export function isEmpty(v) { return v == null || v === '' || (Array.isArray(v) && !v.length); }
export function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'x'; }
