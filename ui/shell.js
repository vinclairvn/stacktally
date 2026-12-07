import { dataName } from './lib/api.js';
import { h, ic } from './lib/dom.js';
import { WD, fmtDate, now } from './lib/format.js';
import { provTile } from './lib/logos.js';
import { RES_IC, counts, label } from './lib/records.js';
import { todoGroups } from './lib/todo.js';
import { COLL_NAME, S } from './state.js';

// ---------- shell: sidebar, banners, search, first-run welcome ----------
var NAV = [['today', 'Hôm nay'], ['ai', 'AI & Claude'], ['subs', 'Gói dịch vụ'], ['domains', 'Domain & Website'], ['accounts', 'Tài khoản & Email'], ['ledger', 'Sổ chi'], ['projects', 'Dự án'], ['settings', 'Cài đặt']];
var NAV_OF = { verify: 'today', cards: 'ledger', txns: 'ledger' };
function tasksNow(c) { return todoGroups().reduce(function (s, g) { return s + g.items.length; }, 0) + (c.verify ? 1 : 0) + (c.unmatched ? 1 : 0); }
export function shell(inner) {
  var c = S.db ? counts() : null, theme = document.documentElement.dataset.theme, onNav = NAV_OF[S.view] || S.view;
  var nav = NAV.map(function (n) {
    var nT = c && n[0] === 'today' ? tasksNow(c) : 0, b = nT ? '<span class="badge">' + nT + '</span>' : c && n[0] === 'ledger' && c.unmatched ? '<span class="badge">' + c.unmatched + '</span>' : '';
    return '<a href="#/' + n[0] + '" title="' + n[1] + '" class="' + (onNav === n[0] ? 'on' : '') + '">' + ic(n[0]) + '<span>' + n[1] + '</span>' + b + '</a>';
  }).join('');
  var conn = S.mode === 'rw' ? '<span class="dot ok" title="Đang chạy trên máy"></span><span class="lbl">Chạy trên máy · ' + h(dataName()) + '</span>' : S.mode === 'ro' ? '<span class="dot warn" title="Chỉ xem"></span><span class="lbl">Chỉ xem (dữ liệu có lỗi)</span>' : '<span class="dot bad" title="Chưa kết nối"></span><span class="lbl">Chưa kết nối server</span>';
  var saveState = !S.db ? '' : S.saving ? '<span class="muted">Đang lưu…</span>' : S.pending.length ? (S.mode === 'rw' ? '<span class="chip amber">' + S.pending.length + ' thay đổi chờ lưu</span><button class="btn sm pri" data-act="save">Lưu</button>' : '<span class="chip amber">' + S.pending.length + ' thay đổi chưa ghi</span><button class="btn sm pri" data-act="export">' + ic('download') + 'Xuất file</button>') : '<span class="chip green"><span class="dot ok"></span>Đã lưu</span>';
  return '<div class="shell"><aside class="side"><div class="brand"><img class="mark" src="assets/brand/stacktally.svg" alt=""><div><b>stack<em>tally</em></b><small>Know what renews.</small></div></div><nav class="nav">' + nav + '</nav>' +
    '<div class="side-foot"><div class="conn">' + conn + '</div>' +
    '<div class="seg"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">' + ic('sun') + '<span class="lbl">Sáng</span></button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">' + ic('moon') + '<span class="lbl">Tối</span></button></div><div class="vin" title="Một sản phẩm của VINCLAIR"><img src="assets/brand/vinclair.png" alt="VINCLAIR"><span class="lbl">Một sản phẩm của <b>VINCLAIR</b></span></div></div></aside>' +
    '<div class="main"><header class="top"><div class="search">' + ic('search') + '<input id="q" placeholder="Tìm email, domain, 4 số cuối thẻ, tài khoản, hóa đơn…" value="' + h(S.q) + '" autocomplete="off"><kbd>Ctrl K</kbd>' + searchResults() + '</div>' +
    '<span class="today-date">' + WD[core.vn(now()).wd] + ' ' + fmtDate(now()) + '</span><div class="savebox">' + saveState + '</div></header><div class="content">' + banners() + inner + '</div></div></div>';
}
function banners() {
  var b = '';
  if (S.err) b += '<div class="warnbar red"><span title="' + h(S.err) + '">' + h(S.err) + '</span><button class="btn sm" data-act="dismiss-err">Đóng</button></div>';
  if (S.changedOnDisk) b += '<div class="warnbar"><span>Dữ liệu vừa được sửa ở nơi khác (dòng lệnh hoặc tab khác) trong lúc bạn đang sửa. Bấm Lưu để gộp; chỗ cả hai cùng sửa sẽ hỏi bạn chọn.</span><button class="btn sm pri" data-act="save">Lưu và gộp</button></div>';
  if (S.mode === 'ro' && !S.roHidden) b += '<div class="warnbar"><span>Chỉ xem: dữ liệu đang có lỗi nên chưa cho lưu. Sửa lỗi bằng lệnh stacktally validate rồi tải lại trang.</span><button class="btn sm ghost" data-act="ro-hide">Ẩn</button></div>';
  return b;
}
var SEARCH_IN = ['emails', 'accounts', 'subscriptions', 'paymentMethods', 'domains', 'websites', 'hostings', 'projects', 'providers', 'invoices', 'transactions'];
function searchResults() {
  if (!S.q || S.q.length < 2 || !S.db) return '';
  var q = S.q.toLowerCase(), out = [];
  SEARCH_IN.forEach(function (c) {
    S.db[c].forEach(function (r) {
      var hay = (label(c, r) + ' ' + JSON.stringify(r, function (k, v) { return k === '_meta' ? undefined : v; })).toLowerCase();
      if (hay.indexOf(q) >= 0) out.push([c, r]);
    });
  });
  if (!out.length) return '<div class="results"><div class="empty">Không tìm thấy “' + h(S.q) + '”</div></div>';
  var cur = Math.min(S.qSel || 0, Math.min(out.length, 50) - 1);
  return '<div class="results">' + out.slice(0, 50).map(function (x, i) {
    var r = x[1], pv = x[0] === 'domains' ? r.registrarId : r.providerId;
    return '<button data-open="' + x[0] + ':' + h(r.id) + '" class="' + (i === cur ? 'on' : '') + '">' + (pv ? provTile(pv, r.platform) : '<span class="tile" style="background:var(--well);color:var(--muted)">' + ic(RES_IC[x[0]] || 'search') + '</span>') + '<span class="rt">' + h(label(x[0], r)) + '<small>' + COLL_NAME[x[0]] + '</small></span></button>';
  }).join('') + (out.length > 50 ? '<div class="muted" style="padding:8px 12px">' + (out.length - 50) + ' kết quả nữa, gõ thêm chữ để lọc</div>' : '') + '</div>';
}
export function welcome() {
  return '<div style="max-width:620px;margin:80px auto;text-align:center"><img src="assets/brand/stacktally.svg" width="72" height="72" alt=""><h1 style="margin-top:16px">stack<span style="color:var(--teal)">tally</span></h1><p class="sub">Know what renews. · Biết trước khoản sắp trừ.</p>' +
    (S.err ? '<div class="warnbar red" style="text-align:left">' + h(S.err) + '</div>' : '<p class="muted">Đang tải dữ liệu…</p>') + '</div>';
}
