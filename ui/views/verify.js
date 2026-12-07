import { FIELDS } from '../drawer.js';
import { extBtn, h, okLine, sectionHead } from '../lib/dom.js';
import { groupBy, now } from '../lib/format.js';
import { logoOf, provTile } from '../lib/logos.js';
import { get, label } from '../lib/records.js';
import { L, S } from '../state.js';

// ---------- verification (opened from Today) ----------
function fieldLabel(c, f) { var x = (FIELDS[c] || []).find(function (y) { return y[0] === f; }); return x ? x[1] : f; }
function reasonText(c, r) {
  if (r.kind === 'field') return fieldLabel(c, r.field) + (r.status === 'inferred' ? ': app đoán' : ': chưa thấy trong ảnh');
  if (r.kind === 'record') return r.status === 'inferred' ? 'App đoán' : 'Chưa thấy trên trang của nhà cung cấp';
  if (r.kind === 'recon') return 'Đối soát: ' + (L.recon[r.status] || r.status);
  return r.text;
}
function howToCheck(c, rec, reasons) {
  var src = ((rec._meta && rec._meta.sources) || []).map(function (e) { return get('evidence', e); }).filter(Boolean);
  var fromLink = false, fromChat = src.some(function (e) { return e.type === 'chat'; });
  if (reasons.some(function (r) { return r.kind === 'stale'; })) return 'Lâu rồi chưa kiểm. Chụp lại trang Billing hoặc Settings gửi Claude.';
  if (c === 'subscriptions' && fromLink && rec._meta.status !== 'verified') return 'Trên app Link, bấm vào gói này rồi chụp màn hình (có chu kỳ, thẻ, tài khoản).';
  if (reasons.every(function (r) { return r.status === 'inferred'; })) return 'App đoán dựa trên ảnh. Đúng thì bấm “Đúng rồi”, sai thì bấm vào dòng để sửa.';
  if (fromChat) return 'Lấy từ bảng chat cũ. Gửi ảnh trang Settings/Billing, hoặc bấm “Đúng rồi” nếu bạn chắc.';
  return 'Gửi ảnh trang của nhà cung cấp cho Claude, hoặc bấm “Đúng rồi” nếu bạn chắc.';
}
export function vVerify() {
  var q = core.verificationQueue(S.db, now());
  var html = '<div class="row"><div><h1>Cần xác minh</h1><p class="sub">Chỉ những thông tin làm đổi số tiền bị trừ mà app chưa thấy tận mắt trên trang của nhà cung cấp, hoặc app đoán. Bạn chắc là đúng thì bấm “Đúng rồi”; muốn sửa thì bấm vào dòng.</p></div><span class="sp"></span><a class="btn" href="#/today">← Hôm nay</a></div>';
  if (!q.length) return html + okLine('Không còn gì cần xác minh');
  var groups = groupBy(q, function (x) { var p = x.c === 'domains' ? x.rec.registrarId : x.rec.providerId; return p || (x.c + ':' + x.rec.id); });
  return html + groups.map(function (g) {
    var prov = get('providers', g[0]), title = prov ? prov.name : label(g[1][0].c, g[1][0].rec), refs = g[1].map(function (x) { return x.c + ':' + x.rec.id; }).join(',');
    var allDom = g[1].every(function (x) { return x.c === 'domains'; }), onlyAuto = allDom && g[1].every(function (x) { return x.reasons.every(function (r) { return r.field === 'autoRenew'; }); });
    var todo = onlyAuto ? 'Chụp trang tự gia hạn (Renewals / Auto-renew) của ' + title + ': một ảnh cho cả ' + g[1].length + ' domain.' : allDom ? 'Chụp danh sách domain của ' + title + ' (có cột ngày hết hạn và tự gia hạn).' : howToCheck(g[1][0].c, g[1][0].rec, g[1][0].reasons);
    return sectionHead(prov ? provTile(prov.id) : logoOf(g[1][0].c, g[1][0].rec), title, g[1].length, 'amber', (prov ? extBtn(prov.billingUrl, 'Mở trang của ' + title) : '') + (g[1].length > 1 ? '<button class="btn sm" data-act="verify-all" data-refs="' + h(refs) + '" title="Ghi mọi dòng trong khối này là đúng">Đúng hết</button>' : '')) +
      '<p class="how">' + h(todo) + '</p><div class="tbl-wrap"><table class="t"><tbody>' + g[1].map(function (x) {
      return '<tr data-open="' + x.c + ':' + h(x.rec.id) + '"><td style="width:38%"><span class="nm">' + h(label(x.c, x.rec)) + '</span></td><td>' + x.reasons.map(function (r) { return '<span class="chip ' + (r.status === 'inferred' ? 'teal' : 'amber') + '" style="margin:2px">' + h(reasonText(x.c, r)) + '</span>'; }).join('') + '</td><td class="r"><button class="btn sm" data-act="verify" data-ref="' + x.c + ':' + h(x.rec.id) + '">Đúng rồi</button></td></tr>';
    }).join('') + '</tbody></table></div>';
  }).join('');
}
