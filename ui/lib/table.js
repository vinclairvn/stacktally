import { commit, uiEvidence } from './api.js';
import { h, ic, toast } from './dom.js';
import { now } from './format.js';
import { render } from '../render.js';
import { S, lfState, lsGet } from '../state.js';

// ---------- shared table: sort, text filter, preset chips, multi-select, CSV ----------
var TB = (function () { try { return JSON.parse(lsGet('stacktally:tb') || '{}'); } catch (e) { return {}; } })();
export function tbState(key, def) { var s = TB[key]; if (!s) { s = TB[key] = Object.assign({ sort: null, dir: 1, q: '', chips: {} }, def || {}); } if (!s.chips) s.chips = {}; return s; }
export function tbSave() { localStorage.setItem('stacktally:tb', JSON.stringify(TB)); }
// chips: [{k, label, tone, f(row)}] -> rows kept when every switched-on chip passes; n = count over base rows
export function applyChips(key, base, chips) {
  var st = tbState(key); chips.forEach(function (c) { c.n = base.filter(c.f).length; });
  return base.filter(function (r) { return chips.every(function (c) { return !st.chips[c.k] || c.f(r); }); });
}
// sp: {key, rows, cols:[{k,h,cls,sort(r),cell(r)}], id(r), open(r), text(r), rowCls(r), group(r)->{k,html}, total(rows)->html, csv: view|null, csvRow(r), pick: bool, bulk: [html], empty}
export function tbl(sp) {
  var st = tbState(sp.key), rows = sp.rows;
  if (st.q) { var q = st.q.toLowerCase(); rows = rows.filter(function (r) { return sp.text(r).toLowerCase().indexOf(q) >= 0; }); }
  var col = st.sort && sp.cols.find(function (c) { return c.k === st.sort && c.sort; });
  if (col) rows = rows.slice().sort(function (a, b) { var x = col.sort(a), y = col.sort(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * st.dir; });
  S.tbls[sp.key] = { rows: rows, sp: sp };
  var pk = S.picked[sp.key] || {}, ids = rows.map(sp.id), nPick = ids.filter(function (i) { return pk[i]; }).length, ncol = sp.cols.length + (sp.pick ? 1 : 0);
  var head = (sp.pick ? '<th class="ck"><input type="checkbox" data-act="pickall" data-t="' + sp.key + '"' + (nPick && nPick === ids.length ? ' checked' : '') + ' aria-label="Chọn tất cả"></th>' : '') + sp.cols.map(function (c) {
    var on = col && col.k === c.k;
    return '<th class="' + (c.cls || '') + (c.sort ? ' srt' : '') + (on ? ' on' : '') + '"' + (c.sort ? ' data-act="sort" data-t="' + sp.key + '" data-k="' + c.k + '" title="Bấm để sắp xếp"' : '') + '>' + (c.h && HEAD_IC[c.h] ? ic(HEAD_IC[c.h]) : '') + h(c.h) + (c.sort ? '<span class="ar">' + (on ? (st.dir > 0 ? '▲' : '▼') : '↕') + '</span>' : '') + '</th>';
  }).join('');
  var body = '', lastG = null;
  rows.forEach(function (r) {
    if (sp.group && !col) { var g = sp.group(r); if (g.k !== lastG) { lastG = g.k; body += '<tr class="grp"><td colspan="' + ncol + '">' + g.html + '</td></tr>'; } }
    var id = sp.id(r);
    body += '<tr' + (sp.open ? ' data-open="' + h(sp.open(r)) + '"' : '') + ' class="' + (pk[id] ? 'picked ' : '') + (sp.rowCls ? sp.rowCls(r) : '') + '">' +
      (sp.pick ? '<td class="ck"><input type="checkbox" data-act="pick" data-t="' + sp.key + '" data-v="' + h(id) + '"' + (pk[id] ? ' checked' : '') + ' aria-label="Chọn dòng"></td>' : '') +
      sp.cols.map(function (c) { return '<td class="' + (c.cls || '') + '">' + c.cell(r) + '</td>'; }).join('') + '</tr>';
  });
  if (!rows.length) body = '<tr class="none"><td colspan="' + ncol + '"><div class="empty">' + h(sp.empty || 'Không có dòng nào ở bộ lọc này.') + '</div></td></tr>';
  var foot = sp.total && rows.length ? '<tfoot><tr><td colspan="' + ncol + '">' + sp.total(rows) + '</td></tr></tfoot>' : '';
  var bar = nPick ? '<div class="bulk"><b>Đã chọn ' + nPick + '</b>' + (sp.bulk || []).join('') + '<span class="sp"></span>' + (sp.csv ? '<button class="btn sm" data-act="csv" data-t="' + sp.key + '" data-only="picked">' + ic('download') + 'Xuất CSV dòng đã chọn</button>' : '') + '<button class="btn sm ghost" data-act="unpick" data-t="' + sp.key + '">Bỏ chọn</button></div>' : '';
  return '<div class="tbl-wrap"><table class="t"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody>' + foot + '</table></div>' + bar;
}
var HEAD_IC = { 'Gói': 'subs', 'Tài khoản': 'accounts', 'Gia hạn': 'cal', 'Giá / kỳ': 'wallet', 'Thẻ': 'cards', 'Quyết định': 'check', 'Domain': 'domains', 'Hết hạn': 'cal', 'Tự gia hạn': 'refresh', 'Giá gia hạn': 'wallet', 'Website': 'globe', 'Ngày': 'cal', 'Khoản': 'list', 'Số tiền': 'wallet', 'Hóa đơn': 'doc', 'Đối soát': 'check', 'Email': 'accounts', 'Email đăng nhập': 'accounts', 'Tài khoản dùng email này': 'accounts', 'Trạng thái': 'alert', '2FA': 'check', 'Dự án': 'projects', 'Hosting': 'globe', 'CMS': 'settings' };
export function toolbar(key, chips, unit, extra) {
  var st = tbState(key), n = S.tbls[key] ? S.tbls[key].rows.length : 0;
  return '<div class="tb"><label class="tq">' + ic('search') + '<input id="tq-' + key + '" data-tq="' + key + '" placeholder="Lọc theo chữ…" value="' + h(st.q) + '" autocomplete="off"></label>' +
    (chips || []).map(function (c) { return '<button class="fchip ' + (c.tone || '') + (st.chips[c.k] ? ' on' : '') + '" data-act="chip" data-t="' + key + '" data-k="' + c.k + '">' + h(c.label) + ' <b>' + c.n + '</b></button>'; }).join('') +
    (extra || '') + '<span class="sp"></span><span class="muted cnt-l">' + n + ' ' + unit + '</span>' + (S.tbls[key] && S.tbls[key].sp.csv ? '<button class="btn sm" data-act="csv" data-t="' + key + '">' + ic('download') + 'Xuất CSV</button>' : '') + '</div>';
}
export function bulkSelect(key, field, ph, opts) { return '<select class="bsel" data-bulk="' + key + '.' + field + '"><option value="">' + h(ph) + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '">' + h(o[1]) + '</option>'; }).join('') + '</select>'; }
export function bulkCommon(key) { return ['<button class="btn sm pri" data-act="bulk" data-t="' + key + '" data-op="verify">' + ic('check') + 'Đúng rồi</button>']; }
export function bulkDelete(key) { return '<button class="btn sm ghost danger" data-act="bulk" data-t="' + key + '" data-op="delete" title="Xóa các dòng đã chọn">Xóa</button>'; }
// ---------- table actions ----------
export function pickedIds(key) { var pk = S.picked[key] || {}, t = S.tbls[key]; return t ? t.rows.map(t.sp.id).filter(function (i) { return pk[i]; }) : []; }
export function collOf(key) { return { subs: 'subscriptions', ai: 'subscriptions', domains: 'domains', websites: 'websites', accounts: 'accounts', emails: 'emails', projects: 'projects' }[key] || null; }
export function bulkSet(key, field, value) {
  var ids = pickedIds(key); if (!ids.length) return;
  var ops = uiEvidence(), base = ops.length, c = collOf(key);
  if (key === 'ledger') {
    var skip = 0;
    ids.forEach(function (ref) { var p = ref.split(':'); if (p[0] === 'transactions') ops.push({ op: 'upsert', c: 'transactions', id: p.slice(1).join(':'), set: { scope: value }, ev: 'ev_ui_manual', fieldStatus: { scope: 'verified' }, note: 'chọn nhiều dòng trên Sổ chi' }); else skip++; });
    if (skip) toast(skip + ' khoản là hóa đơn chưa có sao kê: gắn Công việc/Cá nhân trên gói của nó.');
  } else ids.forEach(function (id) { var set = {}, fsx = {}; set[field] = value; fsx[field] = 'verified'; ops.push({ op: 'upsert', c: c, id: id, set: set, ev: 'ev_ui_manual', fieldStatus: fsx, note: 'chọn nhiều dòng' }); });
  if (ops.length > base && commit(ops, 'Đã sửa ' + (ops.length - base) + ' dòng')) { S.picked[key] = {}; render(); }
}
export function csvDownload(key, onlyPicked) {
  var t = S.tbls[key]; if (!t || !t.sp.csv) return;
  var rows = t.rows; if (onlyPicked) { var pk = S.picked[key] || {}; rows = rows.filter(function (r) { return pk[t.sp.id(r)]; }); }
  var text = core.toCSV(rows, core.exportCols(S.db, t.sp.csv)), name = t.sp.csv + '_' + core.isoVN(now()).slice(0, 10) + (key === 'ledger' && lfState().m ? '_thang-' + lfState().m : '') + '.csv';
  var blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  toast('Đã xuất ' + rows.length + ' dòng: ' + name);
}
