export var WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export function now() { return Date.now(); }
function fmtN(n) { return n == null ? '—' : Math.round(n).toLocaleString('vi-VN'); }
export function fmtVND(n) { return n == null ? '—' : fmtN(n) + 'đ'; }
export function fmtShortVND(n) { if (n == null) return '—'; var a = Math.abs(n); if (a >= 1e9) return (n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tỷ'; if (a >= 1e6) return (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' triệu'; return fmtVND(n); }
export function fmtMoney(m) {
  if (!m || m.amount == null) return '—';
  if (m.currency === 'VND' || !m.currency) return fmtVND(m.amount);
  var sym = m.currency === 'USD' ? '$' : m.currency === 'EUR' ? '€' : m.currency + ' ';
  return sym + Number(m.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export function d2(n) { return (n < 10 ? '0' : '') + n; }
export function fmtDate(ms, withYear) { if (ms == null) return '—'; var p = core.vn(ms); return d2(p.d) + '/' + d2(p.m) + (withYear === false ? '' : '/' + p.y); }
export function fmtDT(ms) { if (ms == null) return '—'; var p = core.vn(ms); return fmtDate(ms) + ' ' + d2(p.h) + ':' + d2(p.mi); }
export function fmtD(s) { return fmtDate(core.parseT(s)); }
export function dayDiff(ms) { var a = core.vn(now()), b = core.vn(ms); return Math.round((core.fromVN(b.y, b.m, b.d) - core.fromVN(a.y, a.m, a.d)) / core.DAY); }
export function countdown(ms) {
  var s = Math.max(0, Math.floor((ms - now()) / 1000)), d = Math.floor(s / 86400); s %= 86400;
  var hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
  return d ? d + ' ngày ' + hh + ' giờ' : d2(hh) + ':' + d2(mm) + ':' + d2(ss);
}
export function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
export function whenText(ms) { var d = dayDiff(ms); return d < 0 ? 'đã quá ' + (-d) + ' ngày' : d === 0 ? 'hôm nay' : d === 1 ? 'ngày mai' : 'sau ' + d + ' ngày'; }
export function groupBy(arr, f) { var m = {}, o = []; arr.forEach(function (x) { var k = f(x); if (!m[k]) { m[k] = []; o.push(k); } m[k].push(x); }); return o.map(function (k) { return [k, m[k]]; }); }
export function ymLabel(k) { return k ? +k.slice(5) + '/' + k.slice(0, 4) : 'Mọi tháng'; }
export function isEmpty(v) { return v == null || v === '' || (Array.isArray(v) && !v.length); }
export function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'x'; }
