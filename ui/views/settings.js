import { commit, dataName } from '../lib/api.js';
import { blk, g3, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtD, fmtDT, fmtVND } from '../lib/format.js';
import { budgetName, riskRows } from '../lib/records.js';
import { COLL_NAME, L, S } from '../state.js';

export function vSettings() {
  var st = S.db.settings, fx = (st.fx || []).slice().sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); });
  var aud = S.db.audit.slice(-80).reverse(), theme = document.documentElement.dataset.theme;
  var html = pageHead('Cài đặt', null);
  var data = sectionHead('folder', 'Dữ liệu & sao lưu', null, '') + '<ul class="mini"><li>Thư mục dữ liệu <code title="' + h((S.info || {}).dataDir || '') + '">' + h(dataName()) + '</code><small>lần lưu thứ ' + S.baseRev + '</small></li><li>Mỗi lần lưu, bản cũ được chép vào <code>backups/</code><small>giữ 30 bản</small></li><li>Bản sao lưu đang nằm cùng ổ với dữ liệu</li></ul><div class="row" style="margin-top:12px"><button class="btn sm" data-act="export">' + ic('download') + 'Xuất stacktally.json</button></div>';
  var rates = sectionHead('wallet', 'Tỷ giá', null, '', '<button class="btn sm" data-act="fx-add">' + ic('plus') + 'Thêm</button>') + (fx.length ? fx.slice(0, 5).map(function (f) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', Object.keys(f).filter(function (k) { return /_VND$/.test(k); }).map(function (k) { return '1 ' + k.slice(0, 3) + ' = ' + fmtVND(f[k]); }).join(' · '), h(fmtD(f.date) + (f.source ? ' · ' + f.source : '')), '', null); }).join('') : okLine('Chưa có tỷ giá nào'));
  var look = sectionHead('sun', 'Giao diện', null, '') + '<div class="viewsw"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">Sáng</button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">Tối</button></div><p class="muted" style="font-weight:700;margin:12px 0 0">Font Nunito nằm trong máy, trang không tải gì từ mạng.</p>';
  html += g3(blk(1, data) + blk(1, rates) + blk(1, look));
  var bud = sectionHead('trend', 'Ngân sách tháng', (st.budgets || []).length || null, '', '<button class="btn sm" data-act="budget-add">' + ic('plus') + 'Thêm</button>') + ((st.budgets || []).length ? st.budgets.map(function (b, i) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', h(budgetName(b)), ({ category: 'theo nhóm', project: 'theo dự án', scope: 'theo phạm vi' })[b.scope], fmtVND(b.monthlyVND) + '<small><button class="btn sm ghost danger" data-act="budget-del" data-v="' + i + '">Xóa</button></small>', null); }).join('') : okLine('Chưa đặt ngân sách nào'));
  var about = sectionHead('check', 'Về ứng dụng', null, '', null, null, 'data') + '<div class="about"><div class="lock"><img src="assets/brand/stacktally.svg" alt=""><b>stack<em>tally</em></b></div><p class="muted" style="margin:0;font-weight:700">Theo dõi gói, domain, thẻ và tài khoản AI. Dữ liệu chỉ nằm trên máy này.</p><div class="by"><img src="assets/brand/vinclair.png" alt="">Một sản phẩm của <b>VINCLAIR</b></div><small class="muted" style="font-weight:700">Giấy phép MIT · dữ liệu phiên bản ' + S.db.meta.schemaVersion + '</small></div>';
  html += g3(blk(2, bud) + blk(1, about));
  var np = window.Notification ? Notification.permission : 'unsupported';
  var thr = sectionHead('alert', 'Ngưỡng', null, '') + '<div class="form" style="padding:0;grid-template-columns:1fr"><label>Claude “gần hết” từ (%)<input type="number" data-setting="usageLowPct" value="' + h(st.usageLowPct || 75) + '"></label><label>Claude “hết hạn mức” từ (%)<input type="number" data-setting="usageReadyMaxPct" value="' + h(st.usageReadyMaxPct || 90) + '"></label><label>Nhắc kiểm lại sau (ngày)<input type="number" data-setting="staleDays" value="' + h(st.staleDays || 45) + '"></label></div>';
  var noti = sectionHead('cal', 'Thông báo', null, '') + '<ul class="mini"><li>Thông báo trình duyệt: <b>' + ({ granted: 'đã bật', denied: 'bị chặn (bật lại trong cài đặt trang của Chrome)', default: 'chưa bật', unsupported: 'không hỗ trợ' })[np] + '</b></li><li>Chỉ hiện khi tab này đang mở: tài khoản Claude qua mốc reset tuần, gói sắp gia hạn trong 7 ngày.</li></ul>' + (np === 'default' ? '<div class="row" style="margin-top:12px"><button class="btn sm pri" data-act="notif">Bật thông báo</button></div>' : '');
  html += g3(blk(1, thr) + blk(2, noti));
  var rk = riskRows();
  html += g3(blk(3, sectionHead('alert', 'Rủi ro dồn một chỗ', rk.length || null, rk.length ? 'amber' : 'green', null, null, 'todo') + '<p class="muted" style="margin:0 0 8px;font-weight:700">Những chỗ mà mất một thứ là hỏng nhiều thứ cùng lúc.</p>' + (rk.length ? rk.join('') : okLine('Chưa thấy chỗ nào dồn quá nhiều')), rk.length ? 'amber' : ''));
  html += g3('<details class="blk s3 flat"><summary>' + sectionHead('doc', 'Nhật ký thay đổi', S.db.audit.length, '') + '</summary><div class="tbl-wrap" style="max-height:520px;overflow:auto"><table class="t audit"><tbody>' + aud.map(function (a) {
    var what = a.op === 'setting' ? 'cài đặt ' + a.ref : (a.op === 'create' ? 'tạo ' : a.op === 'delete' ? 'xóa ' : 'sửa ') + (COLL_NAME[a.entity] || a.entity) + ' ' + a.ref;
    var flds = a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '';
    return '<tr><td class="num" style="white-space:nowrap">' + fmtDT(core.parseT(a.at)) + '</td><td><span class="chip ' + (a.by === 'ui' ? 'teal' : '') + '">' + h(a.by === 'ui' ? 'giao diện' : a.by) + '</span></td><td>' + h(what) + (a.op === 'update' && flds ? '<small>' + h(flds) + '</small>' : '') + (a.note ? '<small>' + h(a.note) + '</small>' : '') + '</td></tr>';
  }).join('') + '</tbody></table></div></details>');
  return html;
}
export function budgetPrompt() {
  S.modal = null;
  var kind = prompt('Ngân sách theo:\n1 = nhóm (AI, Domain, Hosting…)\n2 = dự án\n3 = công việc / cá nhân', '1'); if (!kind) return;
  var key, scope;
  if (kind === '1') { var cats = Object.keys(L.cat); var i = prompt('Chọn nhóm:\n' + cats.map(function (k, j) { return (j + 1) + ' = ' + L.cat[k]; }).join('\n'), '1'); key = cats[+i - 1]; scope = 'category'; }
  else if (kind === '2') { if (!S.db.projects.length) { alert('Chưa có dự án nào.'); return; } var j2 = prompt('Chọn dự án:\n' + S.db.projects.map(function (p, j) { return (j + 1) + ' = ' + p.name; }).join('\n'), '1'); key = (S.db.projects[+j2 - 1] || {}).id; scope = 'project'; }
  else { key = prompt('1 = công việc, 2 = cá nhân', '1') === '2' ? 'personal' : 'business'; scope = 'scope'; }
  if (!key) return;
  var amt = prompt('Ngân sách mỗi tháng (VND)'); amt = amt && +amt.replace(/[^\d]/g, ''); if (!amt) return;
  commit([{ op: 'setting', key: 'budgets', value: (S.db.settings.budgets || []).concat([{ id: 'b_' + scope + '_' + key, scope: scope, key: key, monthlyVND: amt }]) }], 'Đã thêm ngân sách');
}
