import { h, ic } from './dom.js';
import { dayDiff, fmtDate } from './format.js';
import { decisionOf, get, nextDateOf } from './records.js';
import { L } from '../state.js';

export function dueChip(ms) {
  var d = dayDiff(ms);
  if (d < 0) return '<span class="chip red">quá ' + (-d) + ' ngày</span>';
  if (d === 0) return '<span class="chip warm">hôm nay</span>';
  if (d === 1) return '<span class="chip amber">ngày mai</span>';
  return '<span class="chip ' + (d <= 7 ? 'amber' : '') + '">còn ' + d + ' ngày</span>';
}
export function metaChip(r) {
  var st = (r && r._meta && r._meta.status) || 'unverified';
  var cls = st === 'verified' ? 'green' : st === 'inferred' ? 'teal' : st === 'superseded' ? '' : 'amber';
  return '<span class="chip ' + cls + '">' + L.meta[st] + '</span>';
}
export function pmChip(id) {
  var p = get('paymentMethods', id); if (!p) return '<span class="muted">—</span>';
  var n = p.network === 'mastercard' ? '<img src="assets/logos/mastercard.svg" alt="Mastercard">' : p.network === 'visa' ? '<img src="assets/logos/visa.svg" alt="Visa">' : '<i>' + h((p.network || 'THẺ').toUpperCase()) + '</i>';
  return '<span class="card-chip" title="' + h(p.label + (p.bank ? ' · ' + p.bank : '')) + '">' + n + h(({ Vietcombank: 'VCB', Payoneer: 'PO' })[(p.bank || '').split(' ')[0]] || (p.bank || '').split(' ')[0]) + ' •' + h(p.last4 || '????') + '</span>';
}
export function decideSeg(c, r) {
  var t = nextDateOf(c, r); if (t == null) return '<span class="muted">—</span>';
  var v = decisionOf(c, r), ref = c + ':' + h(r.id), d = core.dayKey(t);
  return '<span class="seg3" title="Quyết định cho lần gia hạn ' + fmtDate(t) + '">' + [['keep', 'Giữ'], ['none', 'Chưa'], ['drop', 'Bỏ']].map(function (x) {
    var on = (v || 'none') === x[0]; return '<button class="' + x[0] + (on ? ' on' : '') + '" data-act="decide" data-ref="' + ref + '" data-v="' + x[0] + '" data-for="' + d + '">' + x[1] + '</button>'; }).join('') + '</span>';
}
export function unvDot(c, r, q) { return q[c + ':' + r.id] ? '<span class="udot" title="Còn thông tin chưa xác minh"></span>' : ''; }
export function twoFAChip(v) { return v === 'on' ? '<span class="chip green">Bật</span>' : v === 'off' ? '<span class="chip red">Tắt</span>' : '<span class="chip">Chưa rõ</span>'; }
export function autoChip(d) { var a = core.parseT(d.autoRenewAt); return (d.autoRenew === true ? '<span class="chip green">Tự gia hạn</span>' : d.autoRenew === false ? '<span class="chip red" title="Tới ngày hết hạn domain sẽ mất nếu không gia hạn tay">' + ic('alert') + 'Tắt</span>' : '<span class="chip">Chưa rõ</span>') + (a && d.autoRenew === true ? '<small>trừ ' + fmtDate(a) + '</small>' : ''); }
export function fieldChip(r, f) { var m = r._meta && r._meta.fields && r._meta.fields[f]; return m && m.status !== 'verified' ? '<span class="chip ' + (m.status === 'inferred' ? 'teal' : 'amber') + '">' + (m.status === 'inferred' ? 'app đoán' : 'chưa thấy trong ảnh') + '</span>' : ''; }
