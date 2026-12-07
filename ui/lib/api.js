import { toast } from './dom.js';
import { now } from './format.js';
import { get } from './records.js';
import { render } from '../render.js';
import { S } from '../state.js';

// ---------- persistence: the local server is the only writer ----------
export function api(path, opts) {
  opts = opts || {};
  var init = { method: opts.method || 'GET', headers: { 'x-stacktally': '1' }, credentials: 'same-origin', cache: 'no-store' };
  if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  return fetch(path, init).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
}
export function dataName() { var d = (S.info && S.info.dataDir) || ''; return d.split(/[\\/]/).filter(Boolean).pop() || 'dữ liệu'; }
export function loadText(text, mod, mode) {
  var db;
  try { db = core.migrate(JSON.parse(text)); }
  catch (e) { S.err = 'File dữ liệu bị hỏng nên không mở được. Khôi phục bản gần nhất trong thư mục backups/ rồi mở lại. (' + e.message + ')'; render(); return; }
  core.configure(db.settings || {});
  // a file that fails validation opens read-only, so one bad edit outside the app cannot be saved over
  var v = core.validate(db);
  if (core.COLLECTIONS.some(function (c) { return !Array.isArray(db[c]); })) { S.err = 'File dữ liệu sai cấu trúc nên không mở được: ' + v.errors.slice(0, 2).join('; ') + '. Khôi phục bản gần nhất trong thư mục backups/.'; render(); return; }
  S.base = db; S.baseRev = db.meta.revision; S.pending = []; S.fileMod = mod; S.mode = v.ok ? mode : 'ro'; S.changedOnDisk = false;
  S.err = v.ok ? null : 'Dữ liệu có ' + v.errors.length + ' lỗi nên trang chỉ cho xem, chưa cho lưu. Lỗi đầu: ' + v.errors.slice(0, 2).join('; ');
  recompute(); render();
}
function recompute() { S.db = S.pending.length ? core.applyOps(S.base, S.pending, 'ui').db : S.base; S._ix = null; }
export function loadFromServer() {
  return api('/api/db').then(function (j) {
    if (j._status !== 200) { S.err = j.error || 'Không đọc được dữ liệu.'; render(); return; }
    S.offline = false; var keep = S.drawer; loadText(j.text, j.rev, 'rw'); S.drawer = keep; render();
  }).catch(function () { S.offline = true; S.err = 'Không kết nối được stacktally trên máy này. Mở lại bằng lệnh stacktally hoặc Start.cmd.'; render(); });
}
var saveTimer = null;
export function commit(ops, msg) {
  var trial = core.applyOps(S.db, ops, 'ui');
  var v = core.validate(trial.db);
  if (!v.ok) { alert('Không lưu được:\n' + v.errors.slice(0, 8).join('\n')); return false; }
  if (!trial.changes.length) return true;
  S.pending = S.pending.concat(ops); recompute(); render();
  if (msg) toast(msg);
  if (S.mode === 'rw') { clearTimeout(saveTimer); saveTimer = setTimeout(save, 900); }
  return true;
}
export async function save(resolved) {
  if (S.mode !== 'rw' || S.saving || !S.pending.length) return;
  S.saving = true; render();
  try {
    var ops = resolved || S.pending, j = await api('/api/ops', { method: 'POST', body: { baseRev: S.baseRev, ops: ops } });
    if (j._status === 409) {
      // someone else (CLI, another tab) saved first: replay our ops on top of their version; same-field edits ask
      var theirs = core.migrate(JSON.parse(j.text)), rb = core.rebase(S.base, theirs, ops);
      if (rb.conflicts.length && !resolved) { S.saving = false; S.modal = { kind: 'conflict', conflicts: rb.conflicts, theirs: theirs }; render(); return; }
      j = await api('/api/ops', { method: 'POST', body: { baseRev: theirs.meta.revision, ops: ops } });
    }
    if (j._status !== 200) throw new Error(j.error || ('máy chủ trả mã ' + j._status));
    var db = core.migrate(JSON.parse(j.text));
    S.base = db; S.baseRev = db.meta.revision; S.pending = S.pending.slice(ops.length); S.changedOnDisk = false; S.err = null; // keep edits made while this save was in flight
    recompute();
  } catch (e) { S.err = 'Lưu thất bại: ' + e.message; }
  S.saving = false; render();
  if (S.pending.length && !S.err) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); }
}
export function resolveConflicts(choice) {
  var m = S.modal, ops = JSON.parse(JSON.stringify(S.pending));
  m.conflicts.forEach(function (c, i) {
    if (choice[i] !== 'theirs') return;
    var op = ops[c.k];
    if (c.field && op.set && c.field in op.set) delete op.set[c.field];
    else op._drop = true;
  });
  ops = ops.filter(function (o) { return !o._drop; });
  S.modal = null; S.pending = ops; save(ops);
}
export function poll() {
  if (!S.db || S.saving || S.offline) return;
  api('/api/rev').then(function (j) {
    if (j._status !== 200 || j.rev === S.baseRev) return;
    if (!S.pending.length) return loadFromServer().then(function () { toast('Đã nạp dữ liệu mới'); });
    S.changedOnDisk = true; render();
  }).catch(function () { });
}
export function exportFile() {
  var blob = new Blob([core.serialize(S.db)], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'stacktally.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}
export function uiEvidence() {
  var id = 'ev_ui_manual';
  return get('evidence', id) ? [] : [{ op: 'upsert', c: 'evidence', id: id, set: { type: 'manual', ref: 'Nhập trên giao diện stacktally', capturedAt: core.isoVN(now()).slice(0, 10) } }];
}
export function decideOps(c, id, v, d) { return { op: 'upsert', c: c, id: id, set: { renewDecision: v === 'none' ? null : { value: v, for: d } }, ev: 'ev_ui_manual', note: v === 'keep' ? 'owner: giữ lần gia hạn ' + d : v === 'drop' ? 'owner: bỏ, không gia hạn ' + d : 'owner: chưa quyết' }; }
