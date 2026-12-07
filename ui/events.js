import { newId, readForm } from './editor.js';
import { commit, decideOps, exportFile, resolveConflicts, save, uiEvidence } from './lib/api.js';
import { copyText } from './lib/dom.js';
import { now, slug } from './lib/format.js';
import { get, label, nextDateOf } from './lib/records.js';
import { bulkSet, collOf, csvDownload, pickedIds, tbSave, tbState } from './lib/table.js';
import { render, route } from './render.js';
import { $app, LS, S, lfState, lsGet } from './state.js';
import { budgetPrompt } from './views/settings.js';

// ---------- events ----------
$app.addEventListener('click', function (e) {
  var a = e.target.closest('[data-act],[data-open],[data-go]'); if (!a) return;
  if (a.dataset.go) { location.hash = '#/' + a.dataset.go; return; }
  if (a.dataset.open && !a.dataset.act) { e.preventDefault(); var p = a.dataset.open.split(':'); S.drawer = { c: p[0], id: p.slice(1).join(':') }; S.q = ''; render(); return; }
  var act = a.dataset.act, v = a.dataset.v;
  if (act === 'ext') { e.stopPropagation(); return; }
  if (act === 'copy') { e.preventDefault(); e.stopPropagation(); copyText(v); return; }
  if (act === 'save') save();
  else if (act === 'export') exportFile();
  else if (act === 'dismiss-err') { S.err = null; render(); }
  else if (act === 'theme') { document.documentElement.dataset.theme = v; localStorage.setItem(LS.theme, v); render(); }
  else if (act === 'updays') { S.upDays = +v; render(); }
  else if (act === 'acctby') { S.acctBy = v; render(); }
  else if (act === 'domview') { S.domView = v; localStorage.setItem('stacktally:domview', v); render(); }
  else if (act === 'ro-hide') { S.roHidden = true; localStorage.setItem('stacktally:rohide', '1'); render(); }
  else if (act === 'pmsel') { S.pmSel = v; render(); }
  else if (act === 'close') { S.drawer = null; render(); }
  else if (act === 'mclose') { S.modal = null; render(); }
  else if (act === 'edit') { S.modal = { c: S.drawer.c, id: S.drawer.id }; render(); }
  else if (act === 'new') { S.modal = { c: a.dataset.c, preset: {} }; render(); }
  else if (act === 'new-obs') { S.modal = { c: 'usageObs', preset: { accountId: v || null, observedAt: core.isoVN(now()), resetWeekday: null } }; var last = v && core.latestObs(S.db, v); if (last) { S.modal.preset.resetWeekday = last.resetWeekday; S.modal.preset.resetTime = last.resetTime; } render(); }
  else if (act === 'del') { var r = get(S.drawer.c, S.drawer.id); if (confirm('Xóa “' + label(S.drawer.c, r) + '”? Bản cũ vẫn còn trong backups/ và nhật ký.')) { commit([{ op: 'delete', c: S.drawer.c, id: S.drawer.id, note: 'xóa trên giao diện' }], 'Đã xóa'); S.drawer = null; render(); } }
  else if (act === 'verify-all') { var vops = uiEvidence(); a.dataset.refs.split(',').forEach(function (ref) { var p2 = ref.split(':'), r3 = get(p2[0], p2.slice(1).join(':')), f3 = {}; Object.keys((r3 && r3._meta && r3._meta.fields) || {}).forEach(function (f) { if (r3._meta.fields[f].status !== 'verified') f3[f] = 'verified'; }); vops.push({ op: 'upsert', c: p2[0], id: p2.slice(1).join(':'), set: {}, status: 'verified', fieldStatus: f3, ev: 'ev_ui_manual', note: 'owner bấm Đúng hết' }); }); commit(vops, 'Đã ghi ' + (vops.length - (vops[0].c === 'evidence' ? 1 : 0)) + ' dòng là đúng'); }
  else if (act === 'verify') { var pr = a.dataset.ref.split(':'); var vr = get(pr[0], pr.slice(1).join(':')), vfs = {}; Object.keys((vr && vr._meta && vr._meta.fields) || {}).forEach(function (f) { if (vr._meta.fields[f].status !== 'verified') vfs[f] = 'verified'; });
    commit(uiEvidence().concat([{ op: 'upsert', c: pr[0], id: pr.slice(1).join(':'), set: {}, status: 'verified', fieldStatus: vfs, ev: 'ev_ui_manual', note: 'owner bấm Đúng rồi' }]), 'Đã ghi là đúng'); }
  else if (act === 'match') { e.stopPropagation(); var tx = get('transactions', a.dataset.t), sb = get('subscriptions', a.dataset.s); if (confirm('Xác nhận giao dịch ' + label('transactions', tx) + ' là tiền trả cho ' + sb.name + '?')) commit(uiEvidence().concat([{ op: 'upsert', c: 'transactions', id: tx.id, set: { subscriptionId: sb.id, recon: 'matched', paymentMethodId: tx.paymentMethodId || sb.paymentMethodId || null }, ev: 'ev_ui_manual', fieldStatus: { subscriptionId: 'verified' }, note: 'owner xác nhận khớp' }]), 'Đã khớp'); }
  else if (act === 'sort') { var ts = tbState(a.dataset.t); if (ts.sort === a.dataset.k) { if (ts.dir > 0) ts.dir = -1; else { ts.sort = null; ts.dir = 1; } } else { ts.sort = a.dataset.k; ts.dir = 1; } tbSave(); render(); }
  else if (act === 'chip') { var tc = tbState(a.dataset.t); tc.chips[a.dataset.k] = !tc.chips[a.dataset.k]; tbSave(); render(); }
  else if (act === 'pick') { e.stopPropagation(); var pk = S.picked[a.dataset.t] || (S.picked[a.dataset.t] = {}); if (pk[v]) delete pk[v]; else pk[v] = 1; render(); }
  else if (act === 'pickall') { var tt = S.tbls[a.dataset.t], pa = S.picked[a.dataset.t] || (S.picked[a.dataset.t] = {}), allOn = tt.rows.every(function (r) { return pa[tt.sp.id(r)]; }); tt.rows.forEach(function (r) { if (allOn) delete pa[tt.sp.id(r)]; else pa[tt.sp.id(r)] = 1; }); render(); }
  else if (act === 'unpick') { S.picked[a.dataset.t] = {}; render(); }
  else if (act === 'csv') { csvDownload(a.dataset.t, a.dataset.only === 'picked'); }
  else if (act === 'bulk') {
    var key = a.dataset.t, ids = pickedIds(key), cc = collOf(key), op = a.dataset.op; if (!ids.length) return;
    if (op === 'verify') { var bo = uiEvidence(); ids.forEach(function (id) { var r = get(cc, id), f = {}; Object.keys((r && r._meta && r._meta.fields) || {}).forEach(function (k) { if (r._meta.fields[k].status !== 'verified') f[k] = 'verified'; }); bo.push({ op: 'upsert', c: cc, id: id, set: {}, status: 'verified', fieldStatus: f, ev: 'ev_ui_manual', note: 'owner bấm Đúng rồi (chọn nhiều dòng)' }); }); if (commit(bo, 'Đã ghi ' + ids.length + ' dòng là đúng')) { S.picked[key] = {}; render(); } }
    else if (op === 'delete') { if (confirm('Xóa ' + ids.length + ' dòng? Bản cũ vẫn còn trong backups/ và nhật ký.')) { if (commit(ids.map(function (id) { return { op: 'delete', c: cc, id: id, note: 'xóa nhiều dòng trên giao diện' }; }), 'Đã xóa ' + ids.length + ' dòng')) { S.picked[key] = {}; render(); } } }
    else if (op === 'keep' || op === 'drop') { var dops = uiEvidence(), nd = 0; ids.forEach(function (id) { var r = get(cc, id), tn = nextDateOf(cc, r); if (tn != null) { dops.push(decideOps(cc, id, op, core.dayKey(tn))); nd++; } }); if (nd && commit(dops, (op === 'keep' ? 'Giữ ' : 'Bỏ ') + nd + ' domain')) { S.picked[key] = {}; render(); } }
  }
  else if (act === 'decide') { e.stopPropagation(); var pd = a.dataset.ref.split(':'); commit(uiEvidence().concat([decideOps(pd[0], pd.slice(1).join(':'), v, a.dataset.for)]), v === 'keep' ? 'Đã ghi: giữ' : v === 'drop' ? 'Đã ghi: bỏ. Nhớ tắt tự gia hạn trên trang nhà cung cấp.' : 'Đã bỏ quyết định'); }
  else if (act === 'turned-off') { e.stopPropagation(); var po = a.dataset.ref.split(':'), ro = get(po[0], po.slice(1).join(':')); if (confirm('Bạn đã tắt tự gia hạn ' + ro.name + ' trên trang nhà cung cấp?')) { var so = po[0] === 'domains' ? { autoRenew: false } : { autoRenew: false, status: 'canceling', cancelsAt: ro.nextRenewalAt || null }; commit(uiEvidence().concat([{ op: 'upsert', c: po[0], id: ro.id, set: so, ev: 'ev_ui_manual', fieldStatus: { autoRenew: 'verified' }, note: 'owner: đã tắt tự gia hạn' }]), 'Đã ghi: tự gia hạn tắt'); } }
  else if (act === 'todo-done') { e.stopPropagation(); var ptd = a.dataset.ref.split(':'); commit(uiEvidence().concat([{ op: 'upsert', c: ptd[0], id: ptd.slice(1).join(':'), set: { todo: null, todoNote: null }, ev: 'ev_ui_manual', note: 'owner: đã làm xong việc' }]), 'Đã xong'); }
  else if (act === 'upall') { S.upAll = !S.upAll; render(); }
  else if (act === 'todoall') { S.todoAll[v] = !S.todoAll[v]; render(); }
  else if (act === 'hintsall') { S.hintsAll = !S.hintsAll; render(); }
  else if (act === 'reg') { var rs = tbState('domains'); rs.reg = v; tbSave(); render(); }
  else if (act === 'lf') { var lf = lfState(), k = a.dataset.k; if (k === 'unm') lf.unm = !lf.unm; else lf[k] = lf[k] === v ? (k === 'm' ? '' : '') : v; localStorage.setItem('stacktally:lf', JSON.stringify(lf)); S.picked.ledger = {}; render(); }
  else if (act === 'chart-toggle') { localStorage.setItem('stacktally:chart', lsGet('stacktally:chart') === '0' ? '1' : '0'); render(); }
  else if (act === 'lfall') { S.lfAll[v] = !S.lfAll[v]; render(); }
  else if (act === 'proj-from-web') {
    var ws = S.db.websites.filter(function (w) { return !w.projectId; }); if (!ws.length || !confirm('Tạo ' + ws.length + ' dự án, mỗi website một dự án, và gắn domain của website vào dự án đó?')) return;
    var pops = uiEvidence(); ws.forEach(function (w) { var pid = 'proj_' + slug(w.name); if (!get('projects', pid)) pops.push({ op: 'upsert', c: 'projects', id: pid, set: { name: w.name, kind: 'website', status: ['active', 'building', 'paused', 'closed'].indexOf(w.status) >= 0 ? w.status : 'active', scope: 'business' }, ev: 'ev_ui_manual', status: 'verified', note: 'tạo từ website' }); pops.push({ op: 'upsert', c: 'websites', id: w.id, set: { projectId: pid }, ev: 'ev_ui_manual', note: 'gắn dự án' }); if (w.domainId && !(get('domains', w.domainId) || {}).projectId) pops.push({ op: 'upsert', c: 'domains', id: w.domainId, set: { projectId: pid }, ev: 'ev_ui_manual', note: 'gắn dự án theo website' }); });
    commit(pops, 'Đã tạo ' + ws.length + ' dự án');
  }
  else if (act === 'notif') { Notification.requestPermission().then(render); }
  else if (act === 'fx-add') { var cur = (prompt('Loại tiền (USD, EUR, GBP…)', 'USD') || '').trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(cur)) return; var r2 = prompt('Tỷ giá 1 ' + cur + ' = ? VND (theo sao kê hoặc ngân hàng)'); var rate = r2 && +r2.replace(/[^\d]/g, ''); if (rate > 0) { var fxe = { date: core.isoVN(now()).slice(0, 10), source: 'Owner nhập trên giao diện' }; fxe[cur + '_VND'] = rate; commit([{ op: 'setting', key: 'fx', value: (S.db.settings.fx || []).concat([fxe]) }], 'Đã thêm tỷ giá ' + cur); } }
  else if (act === 'budget-add') { S.modal = { kind: 'budget' }; budgetPrompt(); }
  else if (act === 'budget-del') { var bs = (S.db.settings.budgets || []).slice(); bs.splice(+v, 1); commit([{ op: 'setting', key: 'budgets', value: bs }], 'Đã xóa ngân sách'); }
});
$app.addEventListener('submit', function (e) {
  e.preventDefault();
  if (e.target.id === 'cfform') { var fd = new FormData(e.target), ch = S.modal.conflicts.map(function (_, i) { return fd.get('c' + i); }); resolveConflicts(ch); return; }
  var m = S.modal, c = m.c, old = m.id ? get(c, m.id) : null, set = readForm(e.target, c, old);
  if (!old && c === 'usageObs' && (!set.accountId || set.resetWeekday == null)) { alert('Cần chọn tài khoản và ngày reset.'); return; }
  if (!Object.keys(set).length) { S.modal = null; render(); return; }
  var id = m.id || newId(c, set), fs = {}; Object.keys(set).forEach(function (k) { fs[k] = 'verified'; });
  var ok = commit(uiEvidence().concat([{ op: 'upsert', c: c, id: id, set: set, ev: 'ev_ui_manual', fieldStatus: c === 'evidence' ? undefined : fs, status: old ? undefined : 'verified', note: old ? 'sửa trên giao diện' : 'thêm trên giao diện' }]), old ? 'Đã sửa' : 'Đã thêm');
  if (ok) { S.modal = null; if (!old && c !== 'usageObs') S.drawer = { c: c, id: id }; render(); }
});
$app.addEventListener('input', function (e) {
  if (e.target.id === 'q') { S.q = e.target.value; S.qSel = 0; render(); }
  if (e.target.dataset.tq) { tbState(e.target.dataset.tq).q = e.target.value; tbSave(); render(); }
});
$app.addEventListener('change', function (e) {
  var t = e.target;
  if (t.dataset.lsel) { var lf0 = lfState(); lf0[t.dataset.lsel] = t.value; localStorage.setItem('stacktally:lf', JSON.stringify(lf0)); S.picked.ledger = {}; render(); }
  if (t.dataset.tsel) { var ps = t.dataset.tsel.split('.'); tbState(ps[0])[ps[1]] = t.value; tbSave(); render(); }
  if (t.dataset.bulk) { var pb = t.dataset.bulk.split('.'); if (t.value) bulkSet(pb[0], pb[1], t.value); t.value = ''; }
  if (t.dataset.filt) { var p = t.dataset.filt.split('.'); S.filt[p[0]][p[1]] = t.value; render(); }
  if (t.dataset.setting) { var n = +t.value; if (n > 0) commit([{ op: 'setting', key: t.dataset.setting, value: n }], 'Đã lưu ngưỡng'); }
  if (t.id === 'csvfile' && t.files[0]) {
    var prof = (S.db.settings.csvProfiles || []).find(function (p) { return p.id === document.getElementById('csvprof').value; });
    t.files[0].text().then(function (text) {
      var res = core.csvToOps(S.db, text.replace(/^\uFEFF/, ''), prof, null);
      if (!res.ops.length) { alert('Không có giao dịch mới.' + (res.skipped.length ? ' Bỏ qua dòng: ' + res.skipped.join(', ') : '')); return; }
      if (confirm('Nhập ' + res.ops.length + ' giao dịch mới từ ' + t.files[0].name + '?' + (res.skipped.length ? '\nBỏ qua dòng: ' + res.skipped.join(', ') : ''))) {
        var evId = 'ev_csv_' + slug(t.files[0].name) + '_' + core.isoVN(now()).slice(0, 10).replace(/-/g, '');
        var ops = [{ op: 'upsert', c: 'evidence', id: evId, set: { type: 'csv', ref: 'imports/' + t.files[0].name, capturedAt: core.isoVN(now()).slice(0, 10), note: 'CSV ' + (prof.bank || prof.id) } }].concat(res.ops.map(function (o) { o.ev = [evId]; return o; }));
        commit(ops, 'Đã nhập ' + res.ops.length + ' giao dịch');
      }
    });
  }
});
document.addEventListener('keydown', function (e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { var q = document.getElementById('q'); if (q) { e.preventDefault(); q.focus(); q.select(); } }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  if (e.key === 'Escape') { if (S.modal && S.modal.kind !== 'conflict') S.modal = null; else if (S.q) S.q = ''; else S.drawer = null; render(); }
  if (e.target.id === 'q' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); var n = document.querySelectorAll('.results button').length; if (n) { S.qSel = ((S.qSel || 0) + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; render(); } }
  if (e.key === 'Enter' && e.target.id === 'q') { var b = document.querySelector('.results button.on') || document.querySelector('.results button'); if (b) b.click(); }
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', function (e) { if (S.pending.length) { e.preventDefault(); e.returnValue = ''; } });
