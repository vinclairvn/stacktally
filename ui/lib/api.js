import { toast } from './dom.js';
import { setLogoSet } from './logos.js';
import { errText, locale, pickLang, setLang, t } from './i18n.js';
import { now, setReportCurrency } from './format.js';
import { get } from './records.js';
import { render } from '../render.js';
import { S } from '../state.js';

// ---------- persistence: the local server is the only writer ----------
const authKey = 'stacktally:browser-auth';
export async function apiRequest(path, opts = {}) {
  if (typeof path !== 'string' || !/^\/api\/(?:[a-z0-9-]+\/)*[a-z0-9-]+(?:\.svg)?$/.test(path)) throw new TypeError('Invalid API path');
  var init = { method: opts.method || 'GET', headers: { 'x-stacktally': '1' }, mode: 'same-origin', credentials: 'omit', redirect: 'error', cache: 'no-store' };
  if (opts.signal) init.signal = opts.signal;
  const credential = path === '/api/pair' ? null : localStorage.getItem(authKey);
  if (credential) init.headers['x-stacktally-auth'] = credential;
  if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
  const r = await fetch(path, init);
  if (r.status === 401 && credential && credential === localStorage.getItem(authKey)) {
    localStorage.removeItem(authKey);
    window.dispatchEvent(new Event('stacktally-disconnected'));
  }
  return r;
}
export async function connectBrowser() {
  if (!location.hash.startsWith('#pair=')) return !!localStorage.getItem(authKey);
  const code = location.hash.slice(6);
  history.replaceState(history.state, '', location.pathname + location.search);
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) return !!localStorage.getItem(authKey);
  const r = await apiRequest('/api/pair', { method: 'POST', body: { code } });
  if (!r.ok) return !!localStorage.getItem(authKey);
  const { credential } = await r.json();
  if (typeof credential !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(credential)) return !!localStorage.getItem(authKey);
  localStorage.setItem(authKey, credential);
  return true;
}
export function api(path, opts) {
  return apiRequest(path, opts).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
}
export function dataName() { var d = (S.info && S.info.dataDir) || ''; return d.split(/[\\/]/).filter(Boolean).pop() || t('api.data'); }
export function loadText(text, mod, mode) {
  var db;
  try { db = core.migrate(JSON.parse(text)); }
  catch (e) { S.err = t('api.broken', { msg: e.message }); render(); return; }
  core.configure(db.settings || {});
  setLang(pickLang(db.settings && db.settings.lang, navigator.language));
  // a file that fails validation opens read-only, so one bad edit outside the app cannot be saved over
  var v = core.validate(db);
  if (core.COLLECTIONS.some(function (c) { return !Array.isArray(db[c]); })) { S.err = t('api.badshape', { list: v.errors.slice(0, 2).map(errText).join('; ') }); render(); return; }
  S.base = db; S.baseRev = db.meta.revision; S.pending = []; S.fileMod = mod; S.mode = v.ok ? mode : 'ro'; S.changedOnDisk = false;
  S.err = v.ok ? null : t('api.readonly', { n: v.errors.length, list: v.errors.slice(0, 2).map(errText).join('; ') });
  recompute(); render();
}
function recompute() { S.db = S.pending.length ? core.applyOps(S.base, S.pending, 'ui').db : S.base; S._ix = null; core.configure(S.db.settings || {}); setReportCurrency(core.reportCurrencyOf(S.db)); setLang(pickLang(S.db.settings && S.db.settings.lang, navigator.language)); }
export function loadFromServer(background = false) {
  const before = S.baseRev;
  // /api/info first: it lists the logo files the server has, so the page asks for no other logo. A failure here is not fatal (the db call below reports a lost server).
  return api('/api/info').then(function (i) { if (i._status === 200) { S.info = i; return setLogoSet(i.logos, i.workspaceLogos, apiRequest); } }).catch(function () { }).then(function () { return api('/api/db'); }).then(function (j) {
    if (j._status !== 200) { S.err = j.error || t('api.unreadable'); render(); return; }
    // A poll can finish after the next edit, save or shutdown has already started.
    if (S.stopped || (background && (S.baseRev !== before || S.pending.length || S.saving || S.modal))) return;
    S.offline = false; var keep = S.drawer; loadText(j.text, j.rev, 'rw'); S.drawer = keep; render();
  }).catch(function () { S.offline = true; S.err = t('api.offline'); render(); });
}
var saveTimer = null;
// opt.now: save at once, not after the 900 ms pause (a dialog that closes for good). opt.quiet: no native alert; the issues stay in S.lastErrors for the caller to show.
export function commit(ops, msg, opt) {
  var trial = core.applyOps(S.db, ops, 'ui');
  var v = core.validate(trial.db);
  S.lastErrors = v.ok ? null : v.errors;
  if (!v.ok) { if (!(opt && opt.quiet)) alert(t('api.cannot_save') + '\n' + v.errors.slice(0, 8).map(errText).join('\n')); return false; }
  if (!trial.changes.length) return true;
  S.pending = S.pending.concat(ops); recompute(); render();
  if (msg) toast(msg);
  if (S.mode === 'rw') { clearTimeout(saveTimer); if (opt && opt.now) save(); else saveTimer = setTimeout(save, 900); }
  return true;
}
// ---------- undo ----------
// Writes ops through the normal path and offers "Undo" for a few seconds: the undo ops are worked out first, from the records as they are now.
export function undoable(ops, msg, opt) {
  var back = core.invertOps(S.db, ops).map(function (o) { o.note = t('paid.note_undo'); return o; });
  if (!commit(opt && opt.plain ? ops : uiEvidence().concat(ops), null)) return false; // opt.plain: no evidence record (a page layout change)
  return offerUndo(back, msg);
}
export function offerUndo(back, msg) {
  var written = S.db;
  var old = document.querySelector('.toast.undo'); if (old) old.remove();
  var el = document.createElement('div'), b = document.createElement('button');
  el.className = 'toast undo'; el.appendChild(document.createTextNode(msg + ' '));
  b.type = 'button'; b.textContent = t('paid.undo'); b.style.cssText = 'margin-left:10px;background:none;border:0;padding:0;font:inherit;font-weight:800;color:var(--amber);text-decoration:underline;cursor:pointer';
  b.onclick = function () { el.remove(); if (!core.canUndo(written, S.db, back)) { toast(t('undo.changed')); return; } commit(back, t('paid.undone')); };
  el.appendChild(b); document.body.appendChild(el); setTimeout(function () { el.remove(); }, 9000);
  return true;
}
let saving;
export function save(resolved) {
  if (S.saving) return saving;
  if (S.mode !== 'rw' || !S.pending.length) return;
  saving = writePending(resolved);
  return saving;
}
// A shutdown or revision-bound operation must wait for edits made during an earlier save too.
export async function flushEdits() {
  if (S.saving) {
    await saving;
    if (S.err && S.pending.length) return false;
  }
  while (S.pending.length && !S.saving && S.mode === 'rw' && S.modal?.kind !== 'conflict') {
    clearTimeout(saveTimer);
    await save();
    if (S.err) return false;
  }
  return !S.saving && !S.pending.length;
}
async function writePending(resolved) {
  S.saving = true; render();
  try {
    var ops = resolved || S.pending, j = await api('/api/ops', { method: 'POST', body: { baseRev: S.baseRev, ops: ops } });
    if (j._status === 409) {
      // someone else (CLI, another tab) saved first: replay our ops on top of their version; same-field edits ask
      var theirs = core.migrate(JSON.parse(j.text)), rb = core.rebase(S.base, theirs, ops);
      if (rb.conflicts.length && !resolved) { S.saving = false; S.modal = { kind: 'conflict', conflicts: rb.conflicts, theirs: theirs }; render(); return; }
      j = await api('/api/ops', { method: 'POST', body: { baseRev: theirs.meta.revision, ops: ops } });
    }
    if (j._status !== 200) throw new Error(j.error || t('api.status', { status: j._status }));
    var db = core.migrate(JSON.parse(j.text));
    S.base = db; S.baseRev = db.meta.revision; S.pending = S.pending.slice(ops.length); S.changedOnDisk = false; S.err = null; // keep edits made while this save was in flight
    recompute();
  } catch (e) { S.err = t('api.save_failed', { msg: e.message }); }
  S.saving = false; render();
  if (S.pending.length && !S.err) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); }
}
// Import batches are sent once at a known revision. Keep them out of autosave and reconcile uncertain replies by reading the file.
export async function csvSnapshot(ops) {
  if (S.saving || S.pending.length || S.mode !== 'rw') throw new Error(t('bk.pending'));
  S.saving = true;
  try {
    var j = ops ? await api('/api/ops', { method: 'POST', body: { baseRev: S.baseRev, ops: ops } }) : await api('/api/db');
    if (j._status !== 200) throw new Error(j.error || t('api.status', { status: j._status }));
    var db = core.migrate(JSON.parse(j.text));
    S.base = db; S.baseRev = db.meta.revision; S.changedOnDisk = false; S.err = null;
    recompute();
  } finally { S.saving = false; render(); }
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
export async function poll() {
  if (!S.db || S.saving || S.stopped || S.mode === 'none' || S.polling) return;
  S.polling = true;
  let j;
  try { j = await api('/api/rev', { signal: AbortSignal.timeout(5000) }); }
  catch { /* A missed heartbeat changes the indicator. Keep checking for recovery. */ }
  finally { S.polling = false; }
  if (S.stopped || S.mode === 'none') return;
  const offline = j?._status !== 200;
  if (!!S.offline !== offline) {
    S.offline = offline;
    window.dispatchEvent(new Event('stacktally-status'));
  }
  if (offline || j.rev === S.baseRev || S.saving || S.modal || S.usageBusy) return;
  if (!S.pending.length) return loadFromServer(true).then(function () { toast(t('api.reloaded')); });
  S.changedOnDisk = true; render();
}
export function exportFile() {
  var blob = new Blob([core.exportJson(S.db)], { type: 'application/json' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'stacktally.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
}
// Import confirmation is tied to the preview revision. In particular, a retry must never rebase an add over a newly created record.
export async function writeImport(plan, data, replace, baseRev) {
  var rev = baseRev, saved = 0;
  async function post(path, body) {
    var j = await api(path, { method: 'POST', body: body });
    if (j._status !== 200) {
      var e = new Error(j.error || t('api.status', { status: j._status }));
      e.stale = j._status === 409;
      throw e;
    }
    return j;
  }
  try {
    if (replace) {
      var j = await post('/api/import/replace', { confirm: 'replace', baseRev: rev, data: data });
      return { backup: j.saved };
    }
    var parts = core.detectImportFormat(data) === 'wallos' ? core.wallosBatches(plan.ops) : [plan.ops];
    for (var ops of parts) {
      var result = await post('/api/ops', { baseRev: rev, ops: ops });
      rev = result.rev; saved += result.changes;
    }
    return { saved: saved };
  } catch (e) {
    e.saved = saved;
    throw e;
  }
}
// One calendar file (.ics) from the current data, built by core.toICS in the language of the page.
export function icsFile() {
  var text = core.toICS(S.db, { version: S.info && S.info.version, t: t, locale: locale() }), n = (text.match(/^BEGIN:VEVENT$/gm) || []).length;
  var blob = new Blob([text], { type: 'text/calendar;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'stacktally.ics'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  toast(t('ics.done', { n: n }));
}
export function uiEvidence() {
  var id = 'ev_ui_manual';
  return get('evidence', id) ? [] : [{ op: 'upsert', c: 'evidence', id: id, set: { type: 'manual', ref: t('api.ev_ref'), capturedAt: core.isoVN(now()).slice(0, 10) } }];
}
export function decideOps(c, id, v, d) { return { op: 'upsert', c: c, id: id, set: { renewDecision: v === 'none' ? null : { value: v, for: d } }, ev: 'ev_ui_manual', note: t(v === 'keep' ? 'api.note_keep' : v === 'drop' ? 'api.note_drop' : 'api.note_undecided', { d: d }) }; }
