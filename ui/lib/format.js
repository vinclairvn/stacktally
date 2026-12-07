import { getLang, locale, t, tn } from './i18n.js';

// ---------- numbers, money, dates: every number and date shown goes through here, in the language chosen in Settings ----------
export function wdName(i) { return t('l.wd.' + i); }
export function now() { return Date.now(); }
function fmtN(n) { return n == null ? '—' : Math.round(n).toLocaleString(locale()); }
// The one place that writes an amount in the reporting currency (VND today). A later multi-currency change starts here.
export function fmtVND(n) { return n == null ? '—' : t('fmt.vnd', { n: fmtN(n) }); }
// compact = the shortest form (chart axes, small tiles)
export function fmtShortVND(n, compact) {
  if (n == null) return '—'; var a = Math.abs(n);
  if (a >= 1e9) return t('fmt.bn', { n: (n / 1e9).toLocaleString(locale(), { maximumFractionDigits: 2 }) });
  if (a >= 1e6) return t(compact ? 'fmt.mnc' : 'fmt.mn', { n: (n / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 }) });
  return fmtVND(n);
}
export function fmtAxis(v) {
  if (v == null) return '—'; var a = Math.abs(v);
  if (a >= 1e6) return t('fmt.mnc', { n: (v / 1e6).toLocaleString(locale(), { maximumFractionDigits: 1 }) });
  if (a >= 1e3) return t('fmt.k', { n: Math.round(v / 1e3) });
  return t('fmt.d', { n: Math.round(v) });
}
export function fmtMoney(m) {
  if (!m || m.amount == null) return '—';
  if (m.currency === 'VND' || !m.currency) return fmtVND(m.amount);
  var sym = m.currency === 'USD' ? '$' : m.currency === 'EUR' ? '€' : m.currency + ' ';
  return sym + Number(m.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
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
// "2026-12" -> vi 12/26, en Dec 26 (chart axis)
export function ymShort(k) { if (getLang() === 'vi') return (+k.slice(5)) + '/' + k.slice(2, 4); return intl({ month: 'short' }, +k.slice(0, 4), +k.slice(5), 1) + ' ' + k.slice(2, 4); }
// "Month 12" text: vi uses the number, en the month name
export function monName(m) { return getLang() === 'vi' ? String(m) : intl({ month: 'long' }, 2000, m, 1); }
export function monthText(ym) { return t('fmt.month', { m: ymLabel(ym) }); }
export function isEmpty(v) { return v == null || v === '' || (Array.isArray(v) && !v.length); }
export function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'x'; }
