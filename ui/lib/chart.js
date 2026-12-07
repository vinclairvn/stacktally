import { h, sectionHead } from './dom.js';
import { d2, fmtMoney, fmtVND, now, ymLabel } from './format.js';
import { S, lsGet } from '../state.js';

// ---------- spend chart (Sổ chi): hybrid of bars and the monthly average line ----------
// One colour per column with its amount on top; selected month amber; next 3 months dashed (from the renewal schedule);
// dashed line = average of the 3 months before the selected one; category strip of the selected month. Pure SVG, no library.
function shortTr(v) { if (v == null) return '—'; var a = Math.abs(v); if (a >= 1e6) return (v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr'; if (a >= 1e3) return Math.round(v / 1e3) + 'k'; return Math.round(v) + 'đ'; }
function niceStep(x) { if (!(x > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(x))); return [1, 2, 5, 10].map(function (m) { return m * p; }).find(function (v) { return v >= x; }); }
export var CAT_CLS = { ai: 'ai', domain: 'domain', hosting: 'hosting', 'wp-license': 'wp', saas: 'saas', email: 'email', social: 'social', other: 'other', none: 'none' };
export function spendChart(f, keep, catName) {
  var open = lsGet('stacktally:chart') !== '0';
  var html = sectionHead('trend', 'Chi qua các tháng', null, '', '<button class="linkbtn" data-act="chart-toggle">' + (open ? 'Thu gọn biểu đồ' : 'Mở biểu đồ') + '</button>');
  if (!open) return { open: false, head: html };
  var t = now(), p = core.vn(t), from = p.m === 12 ? core.monthRange(p.y, 1).from : core.monthRange(p.y - 1, p.m + 1).from, to = core.monthRange(p.y, p.m).to;
  var past = core.spendByMonth(S.db, from, to, 'category', function (r) { return keep(r, 'unm'); });
  while (past.length > 1 && !past[0].totalVND && !past[0].noVND) past.shift(); // no empty padding before the first month with data
  var fut = [], labelled = f.scope || f.proj; // renewals carry no scope/project split, so no forecast under those filters
  if (!labelled) for (var i = 1; i <= 3; i++) {
    var y0 = p.y + Math.floor((p.m - 1 + i) / 12), m0 = (p.m - 1 + i) % 12 + 1, mr = core.monthRange(y0, m0);
    var ev = core.renewals(S.db, mr.from, mr.to).filter(function (e) {
      if (e.kind !== 'charge' && e.kind !== 'domain_autorenew') return false;
      var pm = e.sub ? e.sub.paymentMethodId : e.domain.paymentMethodId, cat = e.sub ? (e.sub.category || 'none') : 'domain', pv = e.sub ? e.sub.providerId : e.domain.registrarId;
      return (!f.pm || pm === f.pm) && (!f.cat || cat === f.cat) && (!f.prov || pv === f.prov);
    });
    fut.push({ ym: y0 + '-' + d2(m0), totalVND: ev.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), items: ev, future: true });
  }
  var cols = past.concat(fut), sel = f.m || core.isoVN(t).slice(0, 7);
  var mx = Math.max.apply(null, cols.map(function (b) { return b.totalVND; }).concat([1])), step = niceStep(mx / 3); mx = Math.max(mx, step * Math.ceil(mx / step));
  var W = 600, H = 230, top = 26, bot = 36, ch = H - top - bot, x0 = 40, n = cols.length, gap = 8, bw = Math.min(46, (W - x0 - gap * (n - 1)) / n);
  var Y = function (v) { return top + ch - v / mx * ch; };
  var pi0 = past.findIndex(function (b) { return b.ym === sel; }), avgFirst = null;
  if (pi0 >= 1) { var q3 = past.slice(Math.max(0, pi0 - 3), pi0); avgFirst = q3.reduce(function (s, b) { return s + b.totalVND; }, 0) / q3.length; }
  var grid = '';
  for (var g = step; g <= mx + 1; g += step) grid += '<line x1="' + x0 + '" x2="' + W + '" y1="' + Y(g) + '" y2="' + Y(g) + '" class="gl"/>' + (avgFirst != null && Math.abs(Y(g) - Y(avgFirst)) < 14 ? '' : '<text x="' + (x0 - 6) + '" y="' + (Y(g) + 4) + '" class="ax" text-anchor="end">' + shortTr(g) + '</text>');
  grid += '<line x1="' + x0 + '" x2="' + W + '" y1="' + Y(0) + '" y2="' + Y(0) + '" class="gl base"/>';
  var pi = pi0, avg = avgFirst;
  var bars = cols.map(function (b, i) {
    var x = x0 + i * (bw + gap), hg = b.totalVND ? Math.max(2, b.totalVND / mx * ch) : 0, yy = top + ch - hg, on = !b.future && b.ym === sel;
    var tip = 'Tháng ' + ymLabel(b.ym) + ': ' + fmtVND(b.totalVND) + (b.future ? ' (dự báo từ lịch gia hạn)' + b.items.slice(0, 14).map(function (e) { return '\n• ' + (e.sub ? e.sub.name : e.domain.name) + ' ' + (e.money ? fmtMoney(e.money) : ''); }).join('') + (b.items.length > 14 ? '\n…' : '') : (b.count ? ' · ' + b.count + ' khoản' : '') + (b.noVND ? '\n' + b.noVND + ' khoản chưa có tỷ giá, chưa cộng' : '') + '\nBấm để xem tháng này');
    return '<g class="bg' + (b.future ? ' fut' : '') + (on ? ' on' : '') + '"' + (b.future ? '' : ' data-act="lf" data-k="m" data-v="' + b.ym + '"') + '><title>' + h(tip) + '</title>' +
      '<rect x="' + x + '" y="' + top + '" width="' + bw + '" height="' + ch + '" class="hit"/>' + (hg ? '<rect x="' + x + '" y="' + yy + '" width="' + bw + '" height="' + hg + '" rx="3" class="b"/>' : '') +
      (b.totalVND ? '<text x="' + (x + bw / 2) + '" y="' + (avg != null && Math.abs(yy - 6 - Y(avg)) < 12 ? Math.min(yy - 6, Y(avg) - 9) : yy - 6) + '" text-anchor="middle" class="v">' + (b.future ? '≈' : '') + shortTr(b.totalVND) + '</text>' : '') +
      '<text x="' + (x + bw / 2) + '" y="' + (H - bot + 15) + '" text-anchor="middle" class="ax' + (on ? ' sel' : '') + '">' + (+b.ym.slice(5)) + '/' + b.ym.slice(2, 4) + '</text>' +
      (b.future ? '<text x="' + (x + bw / 2) + '" y="' + (H - bot + 28) + '" text-anchor="middle" class="ax f">dự báo</text>' : '') + '</g>';
  }).join('');
  var avgLine = avg != null ? '<line x1="' + x0 + '" x2="' + W + '" y1="' + Y(avg) + '" y2="' + Y(avg) + '" class="avg"/><text x="' + (x0 - 6) + '" y="' + (Y(avg) + 4) + '" text-anchor="end" class="avg-t">TB</text>' : '';
  var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img" aria-label="Tiền đã chi theo tháng">' + grid + bars + avgLine + '</svg>';
  var curOpen = sel === core.isoVN(t).slice(0, 7), noFacet = !(f.pm || f.cat || f.prov || f.scope || f.proj), fmTot = curOpen ? core.forecastMonth(S.db, p.y, p.m, t).totalVND : null;
  var sb = past[pi] || { totalVND: 0, by: {}, count: 0 }, diff = avg != null ? sb.totalVND - avg : null, futSum = fut.reduce(function (s, b) { return s + b.totalVND; }, 0);
  var stat = '<div class="cstat"><div class="k">' + (f.m ? 'Tháng ' + ymLabel(sel) : 'Tháng này (' + ymLabel(sel) + ')') + '</div><div class="big num">' + fmtVND(sb.totalVND) + '</div><div class="muted" style="font-weight:700">' + sb.count + ' khoản</div>' +
    (diff == null ? '<div class="muted cmp">Chưa có tháng trước để so.</div>' : curOpen ? (noFacet ? '<div class="cmp ' + (fmTot > avg ? 'up' : 'down') + '">Tháng chưa hết. Cả tháng dự kiến ≈ ' + shortTr(fmTot) + ': ' + (fmTot > avg ? '▲ ' : '▼ ') + shortTr(Math.abs(fmTot - avg)) + (fmTot > avg ? ' nhiều hơn' : ' ít hơn') + ' trung bình 3 tháng trước (' + shortTr(avg) + ')</div>' : '<div class="muted cmp">Tháng chưa hết, chưa so với tháng trước.</div>') : '<div class="cmp ' + (diff > 0 ? 'up' : 'down') + '">' + (diff > 0 ? '▲ ' : '▼ ') + shortTr(Math.abs(diff)) + (diff > 0 ? ' nhiều hơn' : ' ít hơn') + ' trung bình 3 tháng trước (' + shortTr(avg) + ')</div>') +
    (fut.length ? '<div class="fc">3 tháng tới dự kiến trừ ≈ <b class="num">' + shortTr(futSum) + '</b><small>theo lịch gia hạn, chưa gồm khoản phát sinh</small></div>' : '') + '</div>';
  var keys = Object.keys(sb.by).sort(function (a, b) { return ((a === 'none') - (b === 'none')) || sb.by[b] - sb.by[a]; }), tot = sb.totalVND || 1;
  var strip = keys.length ? '<div class="cstrip">' + keys.map(function (k, i) {
    var pc = sb.by[k] * 100 / tot, cc = 'k-' + (CAT_CLS[k] || 'other');
    return '<button style="flex:' + pc.toFixed(2) + ' 1 0" class="' + cc + (f.cat === k ? ' on' : '') + '" data-act="lf" data-k="cat" data-v="' + h(k) + '" title="' + h(catName(k) + ': ' + fmtVND(sb.by[k]) + ' (' + Math.round(pc) + '%). Bấm để lọc') + '">' + (pc >= 9 ? h(catName(k)) + ' ' + Math.round(pc) + '%' : '') + '</button>';
  }).join('') + '</div><div class="clegend">' + keys.map(function (k, i) { return '<span><i class="sw k-' + (CAT_CLS[k] || 'other') + '"></i><b>' + h(catName(k)) + '</b> ' + shortTr(sb.by[k]) + '</span>'; }).join('') + '</div>' : '<div class="muted" style="padding:10px 0;font-weight:700">Tháng ' + ymLabel(sel) + ' chưa có khoản nào' + (f.pm || f.cat || f.prov ? ' ở bộ lọc này' : '') + '.</div>';
  return { open: true, head: html, main: '<div class="cmain">' + svg + strip + '</div>', stat: stat };
}
