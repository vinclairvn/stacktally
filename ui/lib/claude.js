import { copyBtn, extBtn, h, ic } from './dom.js';
import { WD, countdown, d2, fmtD, fmtDT, fmtDate, now } from './format.js';
import { logoImg } from './logos.js';
import { L } from '../state.js';

var CL_IC = { ready: 'check', low: 'alert', limited: 'alert', likely_reset: 'refresh', no_pct: 'search', no_data: 'search' };
export function claudeCard(x, pick) {
  var st = x.st, pct = st.pct, plan = x.sub ? (x.sub.tier || x.sub.plan) : null;
  var name = x.email ? x.email.address : (x.a.handle || x.a.id);
  var bar = pct == null ? '<div class="bar"><i style="width:0"></i></div><div class="pct"><span>' + (st.state === 'likely_reset' ? 'Đã qua mốc reset ' + fmtDT(st.lastResetAt) : 'Chưa có % từ ảnh') + '</span></div>' :
    '<div class="bar ' + (pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'green') + '"><i style="width:' + pct + '%"></i></div><div class="pct"><span>Tuần này đã dùng</span><span class="num">' + pct + '%</span></div>';
  var reset = st.resetAt ? '<div class="reset"><small>' + (st.state === 'limited' || st.state === 'low' ? 'Mở lại hạn mức sau' : 'Reset tuần sau') + '</small><span class="cd num" data-until="' + st.resetAt + '">' + countdown(st.resetAt) + '</span><small>' + WD[core.vn(st.resetAt).wd] + ' ' + fmtDate(st.resetAt, false) + ' ' + d2(core.vn(st.resetAt).h) + ':' + d2(core.vn(st.resetAt).mi) + (st.estimated ? ' (ước tính)' : '') + '</small></div>' : '<div class="reset"><small>Chưa biết giờ reset</small></div>';
  var lr = st.obs && (st.obs.limitResets || []).filter(function (y) { return !y.expiresAt || core.parseT(y.expiresAt) > now(); });
  if (lr && lr.length) reset += '<div><span class="chip teal" title="Lượt reset miễn phí trong Settings > Usage > Limit resets">' + lr.length + ' lượt ' + h(lr[0].kind) + ' · hết hạn ' + fmtD(lr[0].expiresAt) + '</span></div>';
  var obs = st.obs ? 'Ảnh ngày ' + fmtD(st.obs.observedAt) + (st.obs._meta && st.obs._meta.status !== 'verified' ? ' · chưa xác minh' : '') : 'Chưa có ảnh Usage';
  var acts = '<span class="acts">' + copyBtn(x.email && x.email.address, 'Chép email') + extBtn('https://claude.ai/settings/usage', 'Mở trang Usage') + '<button class="ib" data-act="new-obs" data-v="' + h(x.a.id) + '" title="Ghi % usage mới" aria-label="Ghi % usage mới">' + ic('pen') + '</button></span>';
  return '<div class="cl' + (pick ? ' pick' : '') + '" data-st="' + st.state + '" data-open="accounts:' + h(x.a.id) + '"><div class="top-row"><span class="pill">' + ic(CL_IC[st.state] || 'check') + L.cl[st.state] + '</span>' + (pick ? '<span class="use">Dùng cái này</span>' : '') + '</div>' +
    '<div class="who">' + logoImg('claude', 'lg') + '<div style="min-width:0"><div class="em" title="' + h(name) + '">' + h(name) + '</div>' + (plan ? '<small class="plan">' + h(plan) + '</small>' : '') + '</div></div>' + bar + reset + '<div class="foot"><small class="muted" style="font-size:12px" title="' + h(st.obs && st.obs.note || '') + '">' + h(obs) + '</small>' + acts + '</div></div>';
}
