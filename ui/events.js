import { arrangeAct } from './arrange.js';
import { openChat } from './chat.js';
import { usageAction } from './connections.js';
import { runMenu } from './shell.js';
import { csvAct, csvField } from './csvimport.js';
import { editorOp, NEW_PROV, clearError, issueErrors, missingFields, missingProviderNames, newId, newProviders, readForm, showErrors } from './editor.js';
import { calAct, calKey } from './lib/calendar.js';
import { commit, decideOps, exportFile, icsFile, resolveConflicts, save, uiEvidence, undoable } from './lib/api.js';
import { keepLast4 } from './lib/cardface.js';
import { networkLogo } from './lib/logos.js';
import { ask, copyText, toast } from './lib/dom.js';
import { fmtDate, now, reportCurrency, slug } from './lib/format.js';
import { getLang, t, tn } from './lib/i18n.js';
import { get, label, nextDateOf, planTitle } from './lib/records.js';
import { bulkSet, collOf, csvDownload, pickedIds, tbSave, tbState } from './lib/table.js';
import { findTemplate } from './lib/templates.js';
import { render, route } from './render.js';
import { setupAct, setupField, setupKey } from './wizard.js';
import { $app, LS, S, lfState, lsGet } from './state.js';
import { hintsDismissOps } from './views/today.js';
import { makeIcon } from './lib/started.js';
import { budgetPrompt, fxField, fxOpen, fxSubmit, importField, trackAct } from './views/settings.js';

// ---------- paid, match and undo (the undo toast itself is undoable() in ui/lib/api.js) ----------
function markPaid(subId) {
  var r = core.payOps(S.db, subId, { nowMs: now(), ev: 'ev_ui_manual', note: t('paid.note_paid') });
  if (!r.ok) { toast(t(r.error === 'already_paid' ? 'paid.already' : 'paid.cannot')); return; }
  undoable(r.ops, t('paid.done', { name: get('subscriptions', subId).name, date: fmtDate(r.to) }));
}
// Cancel renewal ("end" = use it until the end of the period, "now" = stop today), and the way back. All of them can be undone from the toast.
function cancelPlan(subId, mode) {
  var r = core.cancelOps(S.db, subId, mode, { nowMs: now(), ev: 'ev_ui_manual', note: t(mode === 'end' ? 'cancel.note_end' : 'cancel.note_now') });
  if (!r.ok) { render(); return; }
  var name = get('subscriptions', subId).name;
  undoable(r.ops, mode === 'end' ? t('cancel.done_end', { name: name, date: fmtDate(r.until) }) : t('cancel.done_now', { name: name }));
}
function resumePlan(subId) {
  var s = get('subscriptions', subId), was = s && s.status, r = core.resumeOps(S.db, subId, { ev: 'ev_ui_manual', note: t(was === 'canceled' ? 'cancel.note_reactivate' : 'cancel.note_resume') });
  if (r.ok) undoable(r.ops, t(was === 'canceled' ? 'cancel.reactivated' : 'cancel.resumed', { name: planTitle(s) }));
}
// ---------- events ----------
$app.addEventListener('click', function (e) {
  if (S.jsonImport && S.jsonImport.busy) { e.preventDefault(); return; }
  var a = e.target.closest('[data-act],[data-open],[data-go]'); if (!a) return;
  if (S.arrange && !a.dataset.act) { e.preventDefault(); return; } // arrange mode: the blocks are for moving, not for opening
  if (a.dataset.go) { location.hash = '#/' + a.dataset.go; return; }
  if (a.dataset.open && !a.dataset.act) { e.preventDefault(); var p = a.dataset.open.split(':'); S.drawer = { c: p[0], id: p.slice(1).join(':') }; S.q = ''; render(); return; }
  var act = a.dataset.act, v = a.dataset.v;
  if (act === 'run-menu') { runMenu(a); return; }
  if (act === 'chat') { openChat(a); return; }
  if (act?.startsWith('usage-')) { usageAction(act, a); return; }
  if (act === 'ext') { e.stopPropagation(); return; }
  if (act === 'copy') { e.preventDefault(); e.stopPropagation(); copyText(v); return; }
  if (setupAct(act, a)) return;
  if (csvAct(act, a)) return;
  if (calAct(act, a)) { render(); focusCal(act); return; }
  if (arrangeAct(act, a)) return;
  if (trackAct(act, a)) return;
  if (act === 'save') save();
  else if (act === 'export') exportFile();
  else if (act === 'make-icon') makeIcon(a);
  else if (act === 'export-ics') icsFile();
  else if (act === 'dismiss-err') { S.err = null; render(); }
  else if (act === 'theme') { document.documentElement.dataset.theme = v; localStorage.setItem(LS.theme, v); render(); }
  else if (act === 'lang') { commit([{ op: 'setting', key: 'lang', value: v, note: t('ev.note_lang') }]); }
  else if (act === 'updays') { S.upDays = +v; render(); }
  else if (act === 'acctby') { S.acctBy = v; render(); }
  else if (act === 'domview') { S.domView = v; localStorage.setItem('stacktally:domview', v); render(); }
  else if (act === 'ro-hide') { S.roHidden = true; localStorage.setItem('stacktally:rohide', '1'); render(); }
  else if (act === 'pmsel') { S.pmSel = v; render(); }
  else if (act === 'close') { S.drawer = null; render(); }
  else if (act === 'mclose') { S.modal = null; render(); }
  else if (act === 'edit') { S.modal = { c: S.drawer.c, id: S.drawer.id }; render(); }
  else if (act === 'new') { // a plan added on the page of a group starts in that group, so it shows there once saved
    const g = a.dataset.g, category = g && Object.keys(core.CATEGORY_GROUP).find(k => core.CATEGORY_GROUP[k] === g);
    S.modal = { c: a.dataset.c, preset: category ? { category } : /^grp_/.test(g || '') ? { groupId: g } : {} }; render();
  }
  else if (act === 'new-host') { // hosting is a plan (price, date) and the place a website sits on; one form writes both. v: a place recorded earlier that has no plan yet
    const x = get('hostings', v); S.modal = { c: 'subscriptions', host: v || true, preset: { category: 'hosting', status: 'active', name: x?.name || null, providerId: x?.providerId || null, accountId: x?.accountId || null, plan: x?.plan || null } }; render();
  }
  else if (act === 'price') { // "Add price" on a row: the form of that record, at its price
    const [c, id] = [a.dataset.ref.split(':')[0], a.dataset.ref.split(':').slice(1).join(':')];
    S.modal = { c, id }; render(); const box = document.querySelector('#edform [name="' + (c === 'domains' ? 'renewalPrice' : 'price') + '.amount"]'); box?.scrollIntoView({ block: 'center' }); box?.focus();
  }
  else if (act === 'new-tpl') { // a service tapped on the empty Plans page: the form opens with what is known for sure; the price and the date come from the person's bill
    const x = findTemplate(v), name = x && (x.name || t(x.nameKey)); if (!x) return;
    const have = S.db.providers.find(p => p.name.toLowerCase() === name.toLowerCase());
    S.modal = { c: 'subscriptions', preset: { name, providerId: have ? have.id : NEW_PROV, newProvName: name, newProvKind: x.cat === 'ai' ? 'ai' : 'other', category: x.cat, scope: 'personal', status: 'active', cycle: x.cycle, priceVaries: x.varies || null, groupId: a.dataset.g || null } }; render();
  }
  else if (act === 'new-obs') { S.modal = { c: 'usageObs', preset: { accountId: v || null, observedAt: core.isoVN(now()), resetWeekday: null } }; var last = v && core.latestObs(S.db, v); if (last) { S.modal.preset.resetWeekday = last.resetWeekday; S.modal.preset.resetTime = last.resetTime; } render(); }
  else if (act === 'del') { var r = get(S.drawer.c, S.drawer.id); const dc = S.drawer.c, di = S.drawer.id; ask({ title: t('ev.confirm_delete', { name: label(dc, r) }), note: t('ev.delete_note'), yes: t('tb.delete'), danger: true }, () => { commit([{ op: 'delete', c: dc, id: di, note: t('ev.note_delete') }], t('ev.deleted')); S.drawer = null; render(); }); }
  else if (act === 'verify-all') { var vops = uiEvidence(); a.dataset.refs.split(',').forEach(function (ref) { var p2 = ref.split(':'), r3 = get(p2[0], p2.slice(1).join(':')), f3 = {}; Object.keys((r3 && r3._meta && r3._meta.fields) || {}).forEach(function (f) { if (r3._meta.fields[f].status !== 'verified') f3[f] = 'verified'; }); vops.push({ op: 'upsert', c: p2[0], id: p2.slice(1).join(':'), set: {}, status: 'verified', fieldStatus: f3, ev: 'ev_ui_manual', note: t('ev.note_all_ok') }); }); commit(vops, tn('ev.marked', vops.length - (vops[0].c === 'evidence' ? 1 : 0))); }
  else if (act === 'verify') { var pr = a.dataset.ref.split(':'); var vr = get(pr[0], pr.slice(1).join(':')), vfs = {}; Object.keys((vr && vr._meta && vr._meta.fields) || {}).forEach(function (f) { if (vr._meta.fields[f].status !== 'verified') vfs[f] = 'verified'; });
    commit(uiEvidence().concat([{ op: 'upsert', c: pr[0], id: pr.slice(1).join(':'), set: {}, status: 'verified', fieldStatus: vfs, ev: 'ev_ui_manual', note: t('ev.note_ok') }]), t('ev.marked_one')); }
  else if (act === 'cancel-ask') { if (S.drawer) S.drawer.ask = true; render(); }
  else if (act === 'cancel-no') { if (S.drawer) S.drawer.ask = false; render(); }
  else if (act === 'cancel-go') { e.stopPropagation(); if (S.drawer) S.drawer.ask = false; cancelPlan(a.dataset.s, v); }
  else if (act === 'resume') { e.stopPropagation(); resumePlan(a.dataset.s); }
  else if (act === 'showcanc') { S.showCanc = S.showCanc || {}; S.showCanc[v] = !S.showCanc[v]; render(); }
  else if (act === 'paid') { e.stopPropagation(); markPaid(a.dataset.s); }
  else if (act === 'match') { e.stopPropagation(); var tx = get('transactions', a.dataset.t), sb = get('subscriptions', a.dataset.s), mo = core.matchOps(S.db, tx.id, sb.id, { ev: 'ev_ui_manual', note: t('ev.note_match') }), adv = mo.advance ? fmtDate(mo.advance.to) : '';
    ask({ title: mo.advance ? t('paid.confirm_match_adv', { txn: label('transactions', tx), plan: planTitle(sb), date: adv }) : t('ev.confirm_match', { txn: label('transactions', tx), plan: planTitle(sb) }), yes: t('ask.confirm') }, () => undoable(mo.ops, mo.advance ? t('paid.matched_adv', { name: sb.name, date: adv }) : t('ev.matched'))); }
  else if (act === 'sort') { var ts = tbState(a.dataset.t); if (ts.sort === a.dataset.k) { if (ts.dir > 0) ts.dir = -1; else { ts.sort = null; ts.dir = 1; } } else { ts.sort = a.dataset.k; ts.dir = 1; } tbSave(); render(); }
  else if (act === 'chip') { var tc = tbState(a.dataset.t); tc.chips[a.dataset.k] = !tc.chips[a.dataset.k]; tbSave(); render(); }
  else if (act === 'tbclear') { var tz = tbState(a.dataset.t); tz.chips = {}; (a.dataset.also || '').split(',').filter(Boolean).forEach(function (f) { tz[f] = ''; }); tbSave(); render(); }
  else if (act === 'pick') { e.stopPropagation(); var pk = S.picked[a.dataset.t] || (S.picked[a.dataset.t] = {}); if (pk[v]) delete pk[v]; else pk[v] = 1; render(); }
  else if (act === 'pickall') { var tt = S.tbls[a.dataset.t], pa = S.picked[a.dataset.t] || (S.picked[a.dataset.t] = {}), allOn = tt.rows.every(function (r) { return pa[tt.sp.id(r)]; }); tt.rows.forEach(function (r) { if (allOn) delete pa[tt.sp.id(r)]; else pa[tt.sp.id(r)] = 1; }); render(); }
  else if (act === 'unpick') { S.picked[a.dataset.t] = {}; render(); }
  else if (act === 'csv') { csvDownload(a.dataset.t, a.dataset.only === 'picked'); }
  else if (act === 'bulk') {
    var key = a.dataset.t, ids = pickedIds(key), cc = collOf(key), op = a.dataset.op; if (!ids.length) return;
    if (op === 'verify') { var bo = uiEvidence(); ids.forEach(function (id) { var r = get(cc, id), f = {}; Object.keys((r && r._meta && r._meta.fields) || {}).forEach(function (k) { if (r._meta.fields[k].status !== 'verified') f[k] = 'verified'; }); bo.push({ op: 'upsert', c: cc, id: id, set: {}, status: 'verified', fieldStatus: f, ev: 'ev_ui_manual', note: t('ev.note_ok_bulk') }); }); if (commit(bo, tn('ev.marked', ids.length))) { S.picked[key] = {}; render(); } }
    else if (op === 'delete') ask({ title: tn('ev.confirm_delete_n', ids.length), note: t('ev.delete_note'), yes: t('tb.delete'), danger: true }, () => { if (commit(ids.map(function (id) { return { op: 'delete', c: cc, id: id, note: t('ev.note_delete_bulk') }; }), tn('ev.deleted_n', ids.length))) { S.picked[key] = {}; render(); } });
    else if (op === 'keep' || op === 'drop') { var dops = uiEvidence(), nd = 0; ids.forEach(function (id) { var r = get(cc, id), tn = nextDateOf(cc, r); if (tn != null) { dops.push(decideOps(cc, id, op, core.dayKey(tn))); nd++; } }); if (nd && commit(dops, tn(op === 'keep' ? 'ev.kept_n' : 'ev.dropped_n', nd))) { S.picked[key] = {}; render(); } }
  }
  else if (act === 'decide') { e.stopPropagation(); var pd = a.dataset.ref.split(':'); commit(uiEvidence().concat([decideOps(pd[0], pd.slice(1).join(':'), v, a.dataset.for)]), t(v === 'keep' ? 'ev.dec_keep' : v === 'drop' ? 'ev.dec_drop' : 'ev.dec_none')); }
  else if (act === 'turned-off') { e.stopPropagation(); var po = a.dataset.ref.split(':'), ro = get(po[0], po.slice(1).join(':')); ask({ title: t('ev.confirm_off', { name: ro.name }), yes: t('ask.confirm') }, () => { var so = po[0] === 'domains' ? { autoRenew: false } : { autoRenew: false, status: 'canceling', cancelsAt: ro.nextRenewalAt || null }; commit(uiEvidence().concat([{ op: 'upsert', c: po[0], id: ro.id, set: so, ev: 'ev_ui_manual', fieldStatus: { autoRenew: 'verified' }, note: t('ev.note_off') }]), t('ev.off_done')); }); }
  else if (act === 'rise-seen') { e.stopPropagation(); var ps = a.dataset.ref.split(':'), rr = core.priceRiseSeenOps(S.db, ps[0], ps.slice(1).join(':'), { nowMs: now(), ev: 'ev_ui_manual', note: t('watch.note_seen') }); if (rr.ok) undoable(rr.ops, t('watch.seen_done', { name: rr.rise.rec.name })); }
  else if (act === 'notsub') { e.stopPropagation(); var sx = core.recurringSuspects(S.db, now()).filter(function (x) { return x.key === v; })[0], no = core.notSubscriptionOps(S.db, v, { note: t('watch.note_notsub') }); if (no.length) undoable(no, t('watch.notsub_done', { name: sx ? sx.merchant : v })); }
  else if (act === 'suspect-add') { e.stopPropagation(); var sa = core.recurringSuspects(S.db, now()).filter(function (x) { return x.key === v; })[0]; if (sa) { S.modal = { c: 'subscriptions', preset: { name: sa.merchant, providerId: sa.providerId || NEW_PROV, newProvName: sa.merchant, status: 'active', cycle: sa.cycle, price: sa.money || { amount: sa.amount, currency: reportCurrency() }, paymentMethodId: sa.paymentMethodId, nextRenewalAt: core.dayKey(sa.next) } }; render(); } }
  else if (act === 'todo-done') { e.stopPropagation(); var ptd = a.dataset.ref.split(':'); commit(uiEvidence().concat([{ op: 'upsert', c: ptd[0], id: ptd.slice(1).join(':'), set: { todo: null, todoNote: null }, ev: 'ev_ui_manual', note: t('ev.note_todo') }]), t('ev.todo_done')); }
  else if (act === 'hints-dismiss') { commit(hintsDismissOps(), t('cal.dismissed')); }
  else if (act === 'uplater') { S.upLater = !S.upLater; render(); document.querySelector('[data-act=uplater]')?.focus(); }
  else if (act === 'upall') { S.upAll = !S.upAll; render(); }
  else if (act === 'todoall') { S.todoAll[v] = !S.todoAll[v]; render(); }
  else if (act === 'unfold') { S.unfolded[v] = !S.unfolded[v]; render(); }
  else if (act === 'hintsall') { S.hintsAll = !S.hintsAll; render(); }
  else if (act === 'reg') { var rs = tbState('domains'); rs.reg = v; tbSave(); render(); }
  else if (act === 'lf') { var lf = lfState(), k = a.dataset.k; if (k === 'unm') lf.unm = !lf.unm; else lf[k] = lf[k] === v ? (k === 'm' ? '' : '') : v; localStorage.setItem('stacktally:lf', JSON.stringify(lf)); S.picked.ledger = {}; render(); }
  else if (act === 'chart-toggle') { localStorage.setItem('stacktally:chart', lsGet('stacktally:chart') === '0' ? '1' : '0'); render(); }
  else if (act === 'lfall') { S.lfAll[v] = !S.lfAll[v]; render(); }
  else if (act === 'proj-from-web') {
    var ws = S.db.websites.filter(function (w) { return !w.projectId; }); if (!ws.length) return;
    ask({ title: tn('ev.confirm_proj', ws.length), yes: t('ask.confirm') }, () => { var pops = uiEvidence(); ws.forEach(function (w) { var pid = 'proj_' + slug(w.name); if (!get('projects', pid)) pops.push({ op: 'upsert', c: 'projects', id: pid, set: { name: w.name, kind: 'website', status: ['active', 'building', 'paused', 'closed'].indexOf(w.status) >= 0 ? w.status : 'active', scope: 'business' }, ev: 'ev_ui_manual', status: 'verified', note: t('ev.note_proj') }); pops.push({ op: 'upsert', c: 'websites', id: w.id, set: { projectId: pid }, ev: 'ev_ui_manual', note: t('ev.note_attach') }); if (w.domainId && !(get('domains', w.domainId) || {}).projectId) pops.push({ op: 'upsert', c: 'domains', id: w.domainId, set: { projectId: pid }, ev: 'ev_ui_manual', note: t('ev.note_attach_web') }); });
    commit(pops, tn('ev.proj_made', ws.length)); });
  }
  else if (act === 'notif') { Notification.requestPermission().then(render); }
  else if (act === 'fx-add') { fxOpen(); render(); var fr = document.getElementById('fx-rate'); if (fr) fr.focus(); }
  else if (act === 'fx-cancel') { S.fxForm = null; render(); }
  else if (act === 'budget-add') { S.modal = { kind: 'budget' }; budgetPrompt(); }
  else if (act === 'budget-del') { var bs = (S.db.settings.budgets || []).slice(); bs.splice(+v, 1); commit([{ op: 'setting', key: 'budgets', value: bs }], t('ev.budget_deleted')); }
});
$app.addEventListener('submit', function (e) {
  if (S.jsonImport && S.jsonImport.busy) { e.preventDefault(); return; }
  e.preventDefault();
  if (e.target.id === 'csvform') return; // the dialog has its own buttons; Enter in a box must not import
  if (e.target.id === 'cfform') { var fd = new FormData(e.target), ch = S.modal.conflicts.map(function (_, i) { return fd.get('c' + i); }); resolveConflicts(ch); return; }
  if (e.target.id === 'fxform') { fxSubmit(); return; }
  if (e.target.id === 'domfirst') { const f = new FormData(e.target); S.domDraft = {}; S.modal = { c: 'domains', preset: { name: String(f.get('name')).trim(), expiresAt: f.get('expiresAt') || null, status: 'active' } }; render(); return; }
  var m = S.modal, c = m.c, old = m.id ? get(c, m.id) : null, set = readForm(e.target, c, old), fd0 = new FormData(e.target);
  if (old && !Object.keys(set).length) { S.modal = null; render(); return; }
  // every problem is shown at once, under its field; nothing here uses a native alert
  var errs = missingFields(c, set, old).concat(missingProviderNames(set, fd0));
  if (errs.length) { showErrors(e.target, errs); return; }
  var np = newProviders(set, fd0, t('ev.note_add')), made = np.ops; // "+ New provider…": one batch, the provider first, then the record that points to it
  var id = m.id || newId(c, set);
  // the form of "Add hosting" also records the place a website can sit on, or links the one recorded earlier
  var hs = !m.host || set.category !== 'hosting' ? null : m.host === true ? { name: set.name, providerId: set.providerId, plan: set.plan || null, subscriptionId: id } : { subscriptionId: id };
  var host = hs ? [editorOp('hostings', m.host === true ? newId('hostings', hs) : m.host, hs, m.host !== true)] : [];
  var ok = commit(uiEvidence().concat(made, [editorOp(c, id, set, old)], host), t(old ? 'ev.edited' : 'ev.added'), { quiet: true });
  if (!ok) { showErrors(e.target, issueErrors(S.lastErrors)); return; }
  // a new domain closes the form and opens nothing: the drawer would cover the next "Add" button
  S.modal = null; if (!old && c !== 'usageObs' && c !== 'domains') S.drawer = { c: c, id: id }; render();
});
$app.addEventListener('input', function (e) {
  clearError(e.target);
  if (e.target.dataset.last4 != null) keepLast4(e.target);
  if (csvField(e)) return;
  if (setupField(e)) return;
  if (fxField(e)) return;
  if (e.target.form?.id === 'domfirst') S.domDraft = { ...S.domDraft, [e.target.name]: e.target.value };
  if (e.target.id === 'q') { S.q = e.target.value; S.qSel = 0; render(); }
  if (e.target.dataset.tq) { tbState(e.target.dataset.tq).q = e.target.value; tbSave(); render(); }
});
$app.addEventListener('change', function (e) {
  if (S.jsonImport && S.jsonImport.busy) return;
  if (importField(e)) return;
  clearError(e.target);
  if (csvField(e)) return;
  if (setupField(e)) return;
  if (fxField(e)) return;
  var el = e.target;
  if (el.name === 'network') { const face = el.form?.querySelector('[data-net]'); if (face) face.innerHTML = networkLogo(el.value); return; }
  if (el.dataset.newprov) { var nb = el.form && el.form.querySelector('[data-newprov-box="' + el.name + '"]'); if (nb) nb.style.display = el.value === NEW_PROV ? 'grid' : 'none'; return; }
  if (el.dataset.trialsel) { var tbx = el.form && el.form.querySelector('[data-trial-box]'); if (tbx) tbx.style.display = el.value === 'trial' ? '' : 'none'; return; }
  if (el.dataset.lsel) { var lf0 = lfState(); lf0[el.dataset.lsel] = el.value; localStorage.setItem('stacktally:lf', JSON.stringify(lf0)); S.picked.ledger = {}; render(); }
  if (el.dataset.tsel) { var ps = el.dataset.tsel.split('.'); tbState(ps[0])[ps[1]] = el.value; tbSave(); render(); }
  if (el.dataset.bulk) { var pb = el.dataset.bulk.split('.'); if (el.value) bulkSet(pb[0], pb[1], el.value); el.value = ''; }
  if (el.dataset.filt) { var p = el.dataset.filt.split('.'); S.filt[p[0]][p[1]] = el.value; render(); }
  if (el.dataset.settingCur) { if (/^[A-Z]{3}$/.test(el.value)) commit([{ op: 'setting', key: el.dataset.settingCur, value: el.value }], t('ev.cur_saved', { cur: el.value })); return; }
  if (el.dataset.setting) { var n = +el.value; if (n > 0) commit([{ op: 'setting', key: el.dataset.setting, value: n }], t('ev.threshold_saved')); }
});
// after the calendar re-renders the page, the keyboard goes back to where it was: the day it is on, or the button that was pressed
function focusCal(act) { var el = document.querySelector(act === 'cal-sel' && S.cal ? '[data-cal-day="' + S.cal.cur + '"]' : '[data-act="' + act + '"]:not([disabled])'); if (el) el.focus(); }
document.addEventListener('keydown', function (e) {
  if (calKey(e)) { e.preventDefault(); render(); var cd = document.querySelector('[data-cal-day="' + (S.cal && S.cal.cur) + '"]'); if (cd) cd.focus(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { var q = document.getElementById('q'); if (q) { e.preventDefault(); q.focus(); q.select(); } }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
  if (e.key === 'Escape') { if (S.modal && S.modal.kind !== 'conflict') { if (S.csvi && S.csvi.busy) return; S.modal = null; } else if (S.q) S.q = ''; else S.drawer = null; render(); }
  if (e.target.id === 'q' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); var n = document.querySelectorAll('.results button').length; if (n) { S.qSel = ((S.qSel || 0) + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; render(); } }
  if (setupKey(e)) return;
  if (e.key === 'Enter' && e.target.id === 'trk-new') { e.preventDefault(); trackAct('trk-add'); return; }
  if (e.key === 'Enter' && e.target.id === 'q') { var b = document.querySelector('.results button.on') || document.querySelector('.results button'); if (b) b.click(); }
});
window.addEventListener('hashchange', route);
window.addEventListener('beforeunload', function (e) { if (S.pending.length) { e.preventDefault(); e.returnValue = ''; } });
