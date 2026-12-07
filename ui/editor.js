import { FIELDS, fieldOf, groupsOf, restOf } from './drawer.js';
import { h, sectionHead } from './lib/dom.js';
import { slug } from './lib/format.js';
import { get, label } from './lib/records.js';
import { COLL_NAME, S } from './state.js';

// ---------- editor modal ----------
function inputOf(f, r) {
  var k = f[0], v = r[k], t = f[2], full = t === 'textarea' || t === 'refs' || t === 'list' ? ' full' : '', inp;
  if (t === 'enum') inp = '<select name="' + k + '"><option value="">—</option>' + Object.keys(f[3]).map(function (x) { return '<option value="' + h(x) + '"' + (String(v) === x ? ' selected' : '') + '>' + h(f[3][x]) + '</option>'; }).join('') + '</select>';
  else if (t === 'ref') inp = '<select name="' + k + '"><option value="">—</option>' + S.db[f[3]].map(function (x) { return '<option value="' + h(x.id) + '"' + (v === x.id ? ' selected' : '') + '>' + h(label(f[3], x)) + '</option>'; }).join('') + '</select>';
  else if (t === 'refs') inp = '<div class="checks">' + (S.db[f[3]].length ? S.db[f[3]].map(function (x) { return '<span><input type="checkbox" name="' + k + '" value="' + h(x.id) + '"' + ((v || []).indexOf(x.id) >= 0 ? ' checked' : '') + '>' + h(label(f[3], x)) + '</span>'; }).join('') : '<span class="muted">Chưa có ' + COLL_NAME[f[3]].toLowerCase() + '</span>') + '</div>';
  else if (t === 'money') inp = '<div class="money"><input name="' + k + '.amount" type="number" step="0.01" value="' + h(v ? v.amount : '') + '"><select name="' + k + '.currency">' + ['USD', 'VND', 'EUR'].map(function (cu) { return '<option' + ((v ? v.currency : 'USD') === cu ? ' selected' : '') + '>' + cu + '</option>'; }).join('') + '</select></div>';
  else if (t === 'textarea') inp = '<textarea name="' + k + '">' + h(v) + '</textarea>';
  else if (t === 'bool') inp = '<select name="' + k + '"><option value="">—</option><option value="1"' + (v === true ? ' selected' : '') + '>Có</option><option value="0"' + (v === false ? ' selected' : '') + '>Không</option></select>';
  else if (t === 'date') inp = '<input type="date" name="' + k + '" value="' + h(v ? core.isoVN(core.parseT(v)).slice(0, 10) : '') + '">';
  else if (t === 'datetime') inp = '<input type="datetime-local" name="' + k + '" value="' + h(v ? core.isoVN(core.parseT(v)).slice(0, 16) : '') + '">';
  else if (t === 'list') inp = '<input name="' + k + '" value="' + h((v || []).join(', ')) + '">';
  else inp = '<input name="' + k + '" type="' + (t === 'number' ? 'number' : 'text') + '"' + (t === 'number' ? ' step="any"' : '') + ' value="' + h(v) + '">';
  return '<label class="' + full + '">' + h(f[1]) + inp + '</label>';
}
export function editor() {
  var m = S.modal; if (!m) return '';
  if (m.kind === 'conflict') return conflictModal(m);
  var c = m.c, r = m.id ? get(c, m.id) : (m.preset || {});
  var secs = groupsOf(c).map(function (g) { var fs = g[3].map(function (k) { return fieldOf(c, k); }).filter(Boolean); return fs.length ? '<div class="dsec">' + sectionHead(g[1], g[0], null, '', null, null, g[2]) + '<div class="fg">' + fs.map(function (f) { return inputOf(f, r); }).join('') + '</div></div>' : ''; }).join('');
  var rest = restOf(c);
  if (rest.length) secs += '<details class="dsec"><summary>' + sectionHead('settings', 'Nâng cao', null, '', null, null, 'data') + '</summary><div class="fg">' + rest.map(function (f) { return inputOf(f, r); }).join('') + '</div></details>';
  return '<div class="scrim modal-scrim" data-act="mclose"></div><form class="modal" id="edform"><div class="drawer-h"><h2>' + (m.id ? 'Sửa ' : 'Thêm ') + COLL_NAME[c].toLowerCase() + '</h2><button type="button" class="x" data-act="mclose">×</button></div><div class="form">' + secs + '</div><div class="modal-f"><span class="muted" style="font-size:13px">Thông tin bạn nhập được ghi là “đã xác minh”. Không nhập mật khẩu, số thẻ đầy đủ, CVV.</span><span class="sp"></span><button type="button" class="btn ghost" data-act="mclose">Hủy</button><button class="btn pri">Lưu</button></div></form>';
}
export function readForm(form, c, old) {
  var set = {}, fd = new FormData(form);
  FIELDS[c].forEach(function (f) {
    var k = f[0], t = f[2], v;
    if (t === 'refs') v = fd.getAll(k);
    else if (t === 'money') { var a = fd.get(k + '.amount'); v = a === '' || a == null ? null : { amount: Number(a), currency: fd.get(k + '.currency') }; }
    else if (t === 'bool') { v = fd.get(k); v = v === '' ? null : v === '1'; }
    else if (t === 'number') { v = fd.get(k); v = v === '' ? null : Number(v); }
    else if (t === 'list') { v = String(fd.get(k) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
    else if (t === 'datetime') { v = fd.get(k); v = v ? v + ':00+07:00' : null; }
    else if (t === 'enum' && c === 'usageObs' && k === 'resetWeekday') { v = fd.get(k); v = v === '' ? null : Number(v); }
    else { v = fd.get(k); v = v === '' ? null : v; }
    if (k === 'last4' && v != null) v = String(v);
    var ov = old ? old[k] : undefined;
    if (JSON.stringify(ov === undefined ? null : ov) !== JSON.stringify(v)) set[k] = v;
  });
  return set;
}
export function newId(c, set) { var base = core.SPEC[c].prefix + '_' + slug(set.name || set.address || set.handle || set.label || set.merchant || set.date || (set.accountId ? set.accountId.replace(/^acct_/, '') + '_' + String(set.observedAt || '').slice(0, 10) : '')), id = base, n = 2; while (get(c, id)) id = base + '_' + n++; return id; }
function conflictModal(m) {
  return '<div class="scrim modal-scrim"></div><form class="modal" id="cfform"><div class="drawer-h"><div><h2>Có thay đổi khác cùng chỗ bạn đang sửa</h2><p class="muted" style="margin:4px 0 0">Chọn giữ bản nào cho từng dòng. Các thay đổi khác đã được gộp tự động.</p></div></div><div class="form" style="display:block"><table class="t conflict"><thead><tr><th>Bản ghi</th><th>Trường</th><th>Bản kia ghi</th><th>Bạn sửa</th><th>Giữ</th></tr></thead><tbody>' + m.conflicts.map(function (c, i) {
    return '<tr><td>' + h(c.c ? label(c.c, get(c.c, c.id) || { id: c.id }) : 'Cài đặt') + '</td><td>' + h(c.field || c.key) + '</td><td>' + h(JSON.stringify(c.theirs)) + '</td><td>' + h(JSON.stringify(c.mine)) + '</td><td><select name="c' + i + '"><option value="mine">Của bạn</option><option value="theirs">Bản kia</option></select></td></tr>';
  }).join('') + '</tbody></table></div><div class="modal-f"><span class="sp"></span><button class="btn pri">Gộp và lưu</button></div></form>';
}
