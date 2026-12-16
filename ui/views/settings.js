import { arrange } from '../arrange.js';
import { currencyList } from '../editor.js';
import { render } from '../render.js';
import { api, commit, csvSnapshot as saveSettingsSnapshot, loadFromServer, save, writeImport } from '../lib/api.js';
import { ask, blk, h, ic, lrow, okLine, pageHead, sectionHead, toast } from '../lib/dom.js';
import { dayDiff, fmtD, fmtDT, fmtMoney, fmtRate, now, reportCurrency, slug } from '../lib/format.js';
import { coll1, errText, getLang, locale, t as tr, tn } from '../lib/i18n.js';
import { budgetName, riskRows } from '../lib/records.js';
import { CUSTOM_IC, GROUP_IC, tracking } from '../lib/tracking.js';
import { COMMON_CURRENCIES, otherCurrencies } from '../lib/setup.js';
import { COLL_NAME, L, S } from '../state.js';

export function vSettings() {
  var st = S.db.settings, fx = (st.fx || []).slice().sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); });
  var aud = S.db.audit.slice(-80).reverse(), theme = document.documentElement.dataset.theme;
  var html = pageHead(tr('nav.settings'), null);
  bkSync();
  reminderStatus();
  var data = sectionHead('folder', tr('set.data'), null, '') + '<ul class="mini"><li class="dir"><span>' + tr('set.data_dir') + '</span>' + dirBlock() + '<small>' + tr('set.revision', { n: S.baseRev }) + '</small></li><li><span>' + tr('set.backup_each') + ' <code>backups/</code>. ' + tr('set.keep30', keepParams()) + '</span></li><li>' + tr('set.same_drive') + '</li></ul><div class="row" style="margin-top:12px"><button class="btn sm" data-act="export">' + ic('download') + tr('set.export') + '</button>' + importPicker() + '<button class="btn sm" data-act="export-ics">' + ic('cal') + tr('ics.button') + '</button><button class="btn sm" data-act="setup-again">' + ic('refresh') + tr('set.run_setup') + '</button></div><p class="muted" style="margin:8px 0 0;font-size:12px">' + tr('ics.hint') + '</p>';
  var rates = sectionHead('wallet', tr('set.rates'), null, '', '<button class="btn sm" data-act="fx-add" aria-expanded="' + !!S.fxForm + '">' + ic('plus') + tr('set.add') + '</button>') + fxFormHtml() + fxUseHtml() + (fx.length ? fx.slice(0, 5).map(function (f) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', Object.keys(f).filter(function (k) { return /^[A-Z]{3}_[A-Z]{3}$/.test(k); }).map(function (k) { return h(fmtRate(k, f[k])); }).join(' · '), '<span title="' + h(f.source || '') + '">' + h(fmtD(f.date) + ' · ' + rateAge(f.date) + (f.source ? ' · ' + f.source : '')) + '</span>', '', null, 'wrapsub'); }).join('') : okLine(tr('set.no_rates'))) + '<label class="setcur">' + tr('set.report_cur') + ' <select data-setting-cur="reportCurrency">' + curOptions() + '</select></label>';
  var look = sectionHead('sun', tr('set.look'), null, '') + '<div class="viewsw"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">' + tr('theme.light') + '</button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">' + tr('theme.dark') + '</button></div><p class="muted" style="font-weight:700;margin:12px 0 6px">' + tr('set.language') + '</p><div class="viewsw">' + ['en', 'vi'].map(function (l) { return '<button data-act="lang" data-v="' + l + '" class="' + (getLang() === l ? 'on' : '') + '">' + tr('lang.' + l) + '</button>'; }).join('') + '</div><p class="muted" style="font-weight:700;margin:12px 0 0">' + tr('set.font') + '</p>';
  var B = [{ id: 'track', w: 3, html: blk(3, trackBlock()) }, { id: 'data', w: 1, html: blk(1, data) }, { id: 'rates', w: 1, html: blk(1, rates) }, { id: 'look', w: 1, html: blk(1, look) }, { id: 'backups', w: 2, html: blk(2, backupsBlock()) }, { id: 'wipe', w: 1, html: blk(1, wipeBlock(), 'red') }];
  var bud = sectionHead('trend', tr('set.budgets'), (st.budgets || []).length || null, '', '<button class="btn sm" data-act="budget-add">' + ic('plus') + tr('set.add') + '</button>') + ((st.budgets || []).length ? st.budgets.map(function (b, i) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', h(budgetName(b)), h(tr('set.by_' + b.scope)), h(fmtMoney({ amount: b.monthly != null ? b.monthly : b.monthlyVND, currency: b.monthly != null ? b.currency || reportCurrency() : 'VND' })) + '<small><button class="btn sm ghost danger" data-act="budget-del" data-v="' + i + '">' + tr('tb.delete') + '</button></small>', null); }).join('') : okLine(tr('set.no_budgets')));
  var about = sectionHead('check', tr('set.about'), null, '', null, null, 'data') + '<div class="about"><div class="lock"><img src="assets/brand/stacktally.svg" alt=""><b>stack<em>tally</em></b></div><p class="muted" style="margin:0;font-weight:700">' + tr('rem.local') + '</p><div class="by"><img src="assets/brand/vinclair.png" alt=""><span>' + tr('brand.by') + ' <b>VINCLAIR</b></span></div><small class="muted" style="font-weight:700">' + tr('set.license', { v: S.db.meta.schemaVersion }) + '</small></div>';
  B.push({ id: 'budgets', w: 2, html: blk(2, bud) }, { id: 'about', w: 1, html: blk(1, about + updateSettings()) });
  var np = window.Notification ? Notification.permission : 'unsupported';
  var thr = sectionHead('alert', tr('set.thresholds'), null, '') + '<div class="form" style="padding:0;grid-template-columns:1fr"><label>' + tr('set.low_from') + '<input type="number" data-setting="usageLowPct" value="' + h(st.usageLowPct || 75) + '"></label><label>' + tr('set.limit_from') + '<input type="number" data-setting="usageReadyMaxPct" value="' + h(st.usageReadyMaxPct || 90) + '"></label><label>' + tr('set.stale_after') + '<input type="number" data-setting="staleDays" value="' + h(st.staleDays || 45) + '"></label></div>';
  var noti = sectionHead('cal', tr('set.notifications'), null, '') + '<ul class="mini"><li>' + tr('set.browser_notif') + ' <b>' + tr('set.np_' + np) + '</b></li><li>' + tr('rem.browser') + '</li></ul>' + (np === 'default' ? '<div class="row" style="margin-top:12px"><button class="btn sm" data-act="notif">' + tr('set.notif_on') + '</button></div>' : '');
  B.push({ id: 'thresholds', w: 1, html: blk(1, thr) }, { id: 'notifications', w: 2, html: blk(2, noti + notificationSettings()) });
  var rk = riskRows();
  B.push({ id: 'risks', w: 3, html: blk(3, sectionHead('alert', tr('todo.g.risk'), rk.length || null, rk.length ? 'amber' : 'green', null, null, 'todo') + '<p class="muted" style="margin:0 0 8px;font-weight:700">' + tr('set.risk_text') + '</p>' + (rk.length ? rk.join('') : okLine(tr('set.no_risks'))), rk.length ? 'amber' : '') });
  B.push({ id: 'audit', w: 3, html: '<details class="blk s3 flat"><summary>' + sectionHead('doc', tr('set.audit'), S.db.audit.length, '') + '</summary><div class="tbl-wrap" style="max-height:520px;overflow:auto"><table class="t audit"><tbody>' + aud.map(function (a) {
    var what = a.op === 'restore' || a.op === 'wipe' ? tr('set.a_' + a.op) : a.op === 'setting' ? tr('set.a_setting', { ref: a.ref }) : tr(a.op === 'create' ? 'set.a_create' : a.op === 'delete' ? 'set.a_delete' : 'set.a_edit', { what: COLL_NAME[a.entity] || a.entity, ref: a.ref });
    var flds = a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '';
    return '<tr><td class="num" style="white-space:nowrap">' + fmtDT(core.parseT(a.at)) + '</td><td><span class="chip ' + (a.by === 'ui' ? 'teal' : '') + '">' + h(a.by === 'ui' ? tr('dr.by_ui') : a.by) + '</span></td><td>' + h(what) + (a.op === 'update' && flds ? '<small>' + h(flds) + '</small>' : '') + (a.note ? '<small>' + h(a.note) + '</small>' : '') + '</td></tr>';
  }).join('') + '</tbody></table></div></details>' });
  return html + arrange('settings', B) + importPreviewHtml();
}
// Tie the preview and test to the saved revision. A stale tab cannot test a newly changed destination.
var reminderInfo, reminderRequest, retryAt = 0, remEdits, remBusy = false;
export function reminderStatus() {
  if (S.mode !== 'rw' || S.offline || reminderRequest || Date.now() < retryAt ||
      (reminderInfo && reminderInfo.rev === S.baseRev && reminderInfo.expires > Date.now())) return;
  reminderRequest = api('/api/reminders/status').then(function (j) {
    if (j._status === 200 && j.rev === S.baseRev) reminderInfo = Object.assign(j, { expires: Date.now() + 15 * 60000 });
    else retryAt = Date.now() + 15000;
  }).catch(function () { retryAt = Date.now() + 15000; }).finally(function () {
    reminderRequest = null;
    if (S.view === 'settings') render();
  });
}
function reminderDraft() {
  if (!remEdits || remEdits.rev !== S.baseRev) remEdits = { rev: S.baseRev };
  return remEdits;
}
function reminderPrefs() { return S.db.settings.notifications || core.notificationDefaults(); }
function remDisabled() {
  return remBusy || S.offline || S.mode !== 'rw' || S.saving || S.pending.length ||
    !reminderInfo || reminderInfo.rev !== S.baseRev;
}
function notificationSettings() {
  var n = reminderPrefs(), d = reminderDraft(), example = reminderInfo && reminderInfo.example;
  var disabled = remDisabled() ? ' disabled' : '', changed = Object.keys(d).length > 1;
  function toggle(k, on) {
    return '<label><input type="checkbox" data-reminder="' + k + '"' + ((d[k] ?? on) ? ' checked' : '') + '> ' + tr('rem.' + k) + '</label>';
  }
  var html = '<fieldset class="reminders"' + disabled + '><legend>' + tr('rem.server') + '</legend>' + toggle('os', n.os);
  ['ntfy', 'webhook'].forEach(function (k) {
    var ch = n[k], on = d[k] ?? ch.on;
    html += '<div>' + toggle(k, ch.on) + '<label class="form">HTTPS URL <input type="url" spellcheck="false" autocomplete="off" data-reminder="' +
      k + 'Url" value="' + h(d[k + 'Url'] || '') + '"' + (on ? '' : ' disabled') + ' placeholder="' + h(ch.url ? tr('rem.masked') : 'https://…') + '"></label>';
    if (on && example) html += '<small>' + tr('rem.preview') + '</small><pre>' +
      h('POST · ' + (k === 'ntfy' ? 'text/plain; charset=utf-8\n' + core.reminderText(example) : 'application/json\n' + JSON.stringify(example, null, 2))) + '</pre>';
    html += '</div>';
  });
  return html + '<div class="row"><button class="btn sm" data-act="rem-save"' + (changed ? '' : ' disabled') + '>' + tr('shell.save') +
    '</button><button class="btn sm" data-act="rem-test"' + (changed || !(n.os || n.ntfy.on || n.webhook.on) ? ' disabled' : '') +
    '>' + tr('rem.test') + '</button></div>' + (remDisabled() ? '' : '<small class="muted">' + tr(changed ? 'rem.hint_changed' : !(n.os || n.ntfy.on || n.webhook.on) ? 'rem.hint_off' : 'rem.hint_same') + '</small>') + '</fieldset>';
}
function updateSettings() {
  var on = reminderPrefs().updateCheck, update = on && reminderInfo && reminderInfo.update;
  return '<div class="reminders"><small>' + h(tr('rem.update_hint', { version: (S.info || {}).version || '' })) +
    '</small><button class="btn sm" data-act="rem-update" aria-pressed="' + on + '"' + (remDisabled() || Object.keys(reminderDraft()).length > 1 ? ' disabled' : '') +
    '>' + tr(on ? 'rem.update_off' : 'rem.update_on') + '</button>' + (update ? '<a href="' + h(update.url) +
    '" target="_blank" rel="noreferrer">' + h(tr('rem.release', update)) + '</a>' : '') + '</div>';
}
async function applyReminderAction(action) {
  if (remDisabled()) return;
  var d = reminderDraft(), prefs = structuredClone(reminderPrefs());
  if (action === 'rem-test' && Object.keys(d).length > 1) return;
  remBusy = true;
  render();
  try {
    if (action === 'rem-test') {
      var j = await api('/api/reminders/test', { method: 'POST', body: { baseRev: d.rev } });
      if (j._status === 409) await loadFromServer();
      toast(tr(j.ok ? 'rem.sent' : 'rem.failed'));
      return;
    }
    if (action === 'rem-update') prefs.updateCheck = !prefs.updateCheck;
    else {
      prefs.os = d.os ?? prefs.os;
      ['ntfy', 'webhook'].forEach(function (k) {
        prefs[k].on = d[k] ?? prefs[k].on;
        if (d[k + 'Url'] !== undefined) prefs[k].url = d[k + 'Url'].trim();
        if (!prefs[k].on) prefs[k].url = '';
      });
    }
    if (!core.SETTINGS_SPEC.notifications.check(prefs)) { toast(tr('rem.https')); return; }
    await saveSettingsSnapshot([{ op: 'setting', key: 'notifications', value: prefs }]);
    remEdits = null;
    toast(tr('rem.saved'));
  } catch { toast(tr('rem.failed')); }
  finally { remBusy = false; render(); }
}
// the whole path of the data folder, with a Copy button (the server reports it; "your data folder" when it does not)
function dirBlock() {
  var dir = (S.info || {}).dataDir || ''; if (!dir) return '<code>' + h(tr('api.data')) + '</code>';
  return '<code class="dirpath">' + h(dir) + '</code><button type="button" class="btn sm" data-act="copy" data-v="' + h(dir) + '" aria-label="' + h(tr('dom.copy_x', { text: dir })) + '">' + ic('copy') + tr('dom.copy') + '</button>';
}
// ---------- add an exchange rate: "1 [USD] = [rate] [VND]", a small form in the card; replaces the two browser prompts ----------
export function fxOpen(from, extra) {
  var cur = reportCurrency(), need = missingRates(cur);
  S.fxForm = Object.assign({ from: from || need[0] || (cur === 'USD' ? 'EUR' : 'USD'), to: cur, rate: '', date: today(), err: null }, extra || {});
}
function today() { return core.isoVN(now()).slice(0, 10); }
function fxFormHtml() {
  var f = S.fxForm; if (!f) return '';
  var opts = function (sel) { return currencyList(sel).map(function (c) { return '<option' + (c === sel ? ' selected' : '') + '>' + c + '</option>'; }).join(''); };
  return '<form id="fxform" class="fxform" novalidate><div class="fxrow"><span class="fx1">1</span><select data-fx="from" aria-label="' + h(tr('set.fx_from')) + '">' + opts(f.from) + '</select><span>=</span>' +
    '<input id="fx-rate" data-fx="rate" inputmode="decimal" autocomplete="off" value="' + h(f.rate) + '" placeholder="' + h(tr('set.fx_ph')) + '" aria-label="' + h(tr('set.fx_rate')) + '" aria-required="true"' + (f.err ? ' aria-invalid="true" aria-describedby="fx-err"' : '') + '><select data-fx="to" aria-label="' + h(tr('set.fx_to')) + '">' + opts(f.to) + '</select></div>' +
    (f.err ? '<small class="ferr" id="fx-err" role="alert">' + h(f.err) + '</small>' : '') + '<label class="fxdate"><small class="muted">' + h(tr('fx.date')) + '</small><input type="date" id="fx-date" data-fx="date" value="' + h(f.date) + '" aria-label="' + h(tr('fx.date')) + '"></label>' +
    (f.switchTo ? '<small class="fxwarn" role="alert">' + h(tr('fx.switch_warn', { cur: f.from, to: f.switchTo })) + '</small>' : '') + '<small class="muted fxhint">' + h(tr('set.fx_hint')) + '</small>' +
    '<div class="row" style="gap:8px"><button class="btn sm">' + (f.switchTo ? tr('fx.switch_save', { to: f.switchTo }) : tr('set.fx_save')) + '</button>' + (f.switchTo ? '<button type="button" class="btn sm ghost" data-act="fx-skip">' + tr('fx.switch_skip') + '</button>' : '') + '<button type="button" class="btn sm ghost" data-act="fx-cancel">' + tr('ed.cancel') + '</button></div></form>';
}
// typing in the form only updates the draft: no re-render, so the cursor stays. This hook also takes the backup input and the report-currency select
// (events.js calls it first for every input and change event).
export function fxField(e) {
  var el = e.target; if (!el || !el.dataset) return false;
  if (el.dataset.reminder) {
    var draft = reminderDraft(), key = el.dataset.reminder;
    if (el.type === 'checkbox') {
      draft[key] = el.checked;
      render();
    } else {
      draft[key] = el.value;
      // Keep the cursor in the URL field while enabling Save for an edited destination.
      el.closest('fieldset').querySelector('[data-act="rem-save"]').disabled = false;
      el.closest('fieldset').querySelector('[data-act="rem-test"]').disabled = true;
      var update = document.querySelector('[data-act="rem-update"]');
      if (update) update.disabled = true;
    }
    return true;
  }
  if (el.dataset.bk) return bkField(el);
  if (e.type === 'change' && el.dataset.settingCur) return curChange(el);
  var k = el.dataset.fx; if (!k || !S.fxForm) return false;
  S.fxForm[k] = el.value; if ((k === 'rate' || k === 'date') && S.fxForm.err) { S.fxForm.err = null; el.removeAttribute('aria-invalid'); var er = document.getElementById('fx-err'); if (er) er.remove(); }
  return true;
}
export function fxSubmit() {
  var f = S.fxForm; if (!f) return;
  var rate = core.parseRate(f.rate, getLang());
  if (f.from === f.to) f.err = tr('set.fx_err_same'); else if (!rate) f.err = tr('set.fx_err_rate'); else if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date || '') || core.parseT(f.date) == null) f.err = tr('fx.err_date'); else f.err = null;
  if (f.err) { render(); var r = document.getElementById(f.err === tr('fx.err_date') ? 'fx-date' : 'fx-rate'); if (r) r.focus(); return; }
  var pair = f.from + '_' + f.to, fxe = { date: f.date, source: tr('ev.fx_source') }; fxe[pair] = rate;
  var fxOp = { op: 'setting', key: 'fx', value: (S.db.settings.fx || []).concat([fxe]) }, msg = tr('ev.fx_added', { pair: f.from + '→' + f.to });
  var ok;
  if (f.switchTo) {
    // switching the report currency: another currency may still lack a rate; ask for it next, and switch only when none is missing
    var rest = missingRates(f.switchTo, core.applyOps(S.db, [fxOp], 'ui').db);
    if (rest.length) { ok = commit([fxOp], msg, { quiet: true }); if (ok) { S.fxForm = Object.assign({}, f, { from: rest[0], rate: '', err: null }); render(); return; } }
    else ok = commit([fxOp, { op: 'setting', key: 'reportCurrency', value: f.switchTo }], tr('ev.cur_saved', { cur: f.switchTo }), { quiet: true });
  } else ok = commit([fxOp], msg, { quiet: true });
  if (ok) { S.fxForm = null; render(); }
  else { f.err = tr('api.cannot_save'); render(); }
}
// the currencies a plan or domain is priced in that have no rate to `to` yet (db defaults to the current data)
function missingRates(to, db) { db = db || S.db; return otherCurrencies(db, to).filter(function (c) { return core.fxRate(db, c, to) == null; }); }
// the report currency was changed in the select: when a price is in a currency with no rate to the new one, ask for that rate first
function curChange(el) {
  var to = el.value; if (!/^[A-Z]{3}$/.test(to) || to === reportCurrency()) return false;
  var need = missingRates(to); if (!need.length) return false;
  fxOpen(need[0], { to: to, switchTo: to }); render();
  var r = document.getElementById('fx-rate'); if (r) r.focus();
  return true;
}
// "rate from 63 days ago", worked out from the date of the rate
function rateAge(date) { var n = -dayDiff(core.parseT(date)); return n <= 0 ? tr('set.fx_age_today') : tn('set.fx_age', n); }
// the rates the prices use: one line per currency other than the report currency, with the age of the rate; a cross rate shows the older of its two rates
function fxUseHtml() {
  var rc = reportCurrency(), cs = otherCurrencies(S.db, rc); if (!cs.length) return '';
  var tile = '<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>';
  return '<div class="fxuse"><p class="muted" style="margin:0 0 4px;font-weight:700">' + tr('fx.in_use') + '</p>' + cs.map(function (c) {
    var i = core.fxInfo(S.db, c, rc);
    if (!i) return lrow(tile, h(c + ' → ' + rc), h(tr('fx.none_for')), '<button type="button" class="btn sm" data-act="fx-add-for" data-v="' + h(c) + '">' + tr('set.add') + '</button>', null, 'wrapsub');
    var d = i.dates ? (core.parseT(i.dates[0]) <= core.parseT(i.dates[1]) ? i.dates[0] : i.dates[1]) : i.date;
    return lrow(tile, h(fmtRate(c + '_' + rc, i.rate)), h(rateAge(d) + (i.via ? ' · ' + tr('fx.via', { cur: i.via }) : '')), '', null, 'wrapsub');
  }).join('') + '</div>';
}
// ---------- backups: the list, Restore with a confirm line, Delete all data ----------
// The server owns the files (GET /api/backups, POST /api/restore, POST /api/wipe). The list reloads whenever the revision changes, which the 5-second poll
// already notices, so an open tab shows the copies another tab or the CLI made. Restore and wipe save the current file first (server side).
function bk() { return S.bk || (S.bk = { list: null, keep: null, rev: null, loading: false, fail: false, confirm: null, err: null, wipe: '', busy: false }); }
function bkSync() { var b = bk(); if ((S.mode === 'rw' || S.mode === 'ro') && !b.loading && b.rev !== S.baseRev) bkLoad(); }
function bkLoad() {
  var b = bk(); b.loading = true; b.rev = S.baseRev;
  api('/api/backups').then(function (j) { b.loading = false; b.fail = j._status !== 200; if (!b.fail) { b.list = j.backups || []; b.keep = j.keep || null; } render(); }).catch(function () { b.loading = false; b.fail = true; render(); });
}
function keepParams() { var k = bk().keep || {}; return { n: k.backups || 30, days: k.days || 14, weeks: k.weeks || 8 }; }
// the time in the name of a backup is the local time of this computer, which is also the browser's
function bkWhen(ms) { return fmtDT(ms); }
function bkSize(n) { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toLocaleString(locale(), { maximumFractionDigits: 1 }) + ' KB' : (n / 1048576).toLocaleString(locale(), { maximumFractionDigits: 1 }) + ' MB'; }
function wipeWord() { return tr('bk.wipe_word'); }
// "xoa" and the accented word count the same
function plain(x) { return String(x || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd'); }
function wipeOk() { return plain(bk().wipe) === plain(wipeWord()); }
function backupsBlock() {
  var b = bk(), body;
  if (b.fail) body = '<p class="muted" style="font-weight:700;margin:0">' + tr('bk.offline') + '</p>';
  else if (!b.list) body = '<p class="muted" style="font-weight:700;margin:0">…</p>';
  else if (!b.list.length) body = okLine(tr('bk.none'));
  else body = '<div class="bklist">' + b.list.map(function (x) {
    var ask = b.confirm === x.file;
    return '<div class="bkrow"><div class="tw"><b>' + h(bkWhen(x.at)) + '</b><small>' + h(tr('bk.rev', { n: x.revision }) + ' · ' + bkSize(x.bytes)) + '</small></div>' +
      (ask ? '' : '<button type="button" class="btn sm" data-act="bk-restore" data-v="' + h(x.file) + '"' + (b.busy ? ' disabled' : '') + '>' + ic('refresh') + tr('bk.restore') + '</button>') +
      (ask ? '<div class="bkask" role="alert"><p>' + h(tr('bk.confirm', { date: bkWhen(x.at) })) + '</p><div class="row" style="gap:8px"><button type="button" class="btn sm" data-act="bk-do" data-v="' + h(x.file) + '"' + (b.busy ? ' disabled' : '') + '>' + tr('bk.confirm_yes') + '</button><button type="button" class="btn sm ghost" data-act="bk-cancel">' + tr('ed.cancel') + '</button></div></div>' : '') + '</div>';
  }).join('') + '</div>';
  return sectionHead('folder', tr('bk.title'), b.list ? b.list.length : null, '') + '<p class="bkrule muted">' + h(tr('bk.lede')) + '</p>' + body + (b.err && b.errIn === 'restore' ? '<small class="ferr" role="alert">' + h(b.err) + '</small>' : '');
}
function wipeBlock() {
  var b = bk();
  return sectionHead('alert', tr('bk.wipe_title'), null, 'red') + '<p class="muted" style="margin:0;font-weight:700">' + tr('bk.wipe_text') + '</p><div class="bkwipe"><label><span>' + h(tr('bk.wipe_ask', { word: wipeWord() })) + '</span><input id="bk-wipe-in" data-bk="wipe" autocomplete="off" value="' + h(b.wipe) + '"></label>' +
    '<button type="button" class="btn danger" id="bk-wipe-btn" data-act="bk-wipe"' + (wipeOk() && !b.busy ? '' : ' disabled') + '>' + tr('bk.wipe_btn') + '</button>' + (b.err && b.errIn === 'wipe' ? '<small class="ferr" role="alert">' + h(b.err) + '</small>' : '') + '</div>';
}
// typing the confirm word only updates the draft and the button: no re-render, so the cursor stays
function bkField(el) {
  if (el.dataset.bk !== 'wipe') return false;
  if (!bk().wipe) bk().wipeRev = S.baseRev;
  bk().wipe = el.value; var btn = document.getElementById('bk-wipe-btn'); if (btn) btn.disabled = !wipeOk() || bk().busy;
  return true;
}
// the edits not saved yet go to the file first; if they cannot be saved, nothing is restored or deleted
function flushed() { return Promise.resolve(S.pending.length ? save() : null).then(function () { return !S.pending.length; }); }

function importPicker() {
  return importButton('import-pick', 'import.pick', 'sm', S.mode !== 'rw' || S.offline) +
    '<input id="json-import-file" type="file" accept=".json,application/json" data-json-import="file" hidden>';
}
function importButton(act, label, cls, disabled) {
  return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" id="' + act + '" data-act="' + act + '"' + (disabled ? ' disabled' : '') + '>' + tr(label) + '</button>';
}
function importCountLine(n, key, icon) {
  return n ? '<li>' + ic(icon) + '<span>' + h(tn('import.' + key, n)) + '</span></li>' : '';
}
function importCollectionCounts(db) {
  var first = ['subscriptions', 'domains'];
  var collections = first.concat(core.COLLECTIONS.filter(function (c) { return !first.includes(c); }));
  return collections.filter(function (c) { return db[c].length; }).map(function (c) {
    var n = db[c].length;
    if (c === 'audit') return tn('import.audit', n);
    var name = n === 1 ? coll1(c) : COLL_NAME[c].toLocaleLowerCase(locale());
    return n + ' ' + name;
  }).join(', ');
}
function importSummaryHtml(d) {
  var p = d.plan, html = '';
  if (d.replace) {
    var before = importCollectionCounts(d.base), after = importCollectionCounts(p.replacement);
    html += '<p>' + h(tr(after ? (before ? 'import.replace_counts' : 'import.replace_empty_current') :
      (before ? 'import.replace_no_records' : 'import.replace_settings'), {
      current: before, incoming: after
    })) + '</p><p class="bkask">' + tr('import.warning') + '</p>';
  }
  var lines = (d.replace ? '' : importCountLine(p.newPlans, 'plans_to_add', 'plus')) +
    importCountLine(p.alreadyHere, 'duplicates', 'check') +
    importCountLine(p.needsRate, 'needs_currency', 'wallet') +
    importCountLine(p.issues.length, 'skipped_fields', 'doc') +
    importCountLine(p.skippedRows, 'rows_skipped', 'alert') +
    importCountLine(p.conflicts.length, 'conflicts', 'alert');
  if (!d.replace && d.format === 'stacktally') lines += importCountLine(p.records - p.newPlans, 'other_records', 'plus');
  if (lines) html += '<ul class="import-preview-counts">' + lines + '</ul>';
  else if (!d.replace) html += '<p>' + h(tr('import.nothing')) + '</p>';
  if (p.issues.length) {
    html += '<ul class="mini" id="import-fields">' + p.issues.slice(0, d.showFields ? p.issues.length : 5).map(function (x) {
      return '<li>' + h(tr('import.field', x)) + '</li>';
    }).join('') + '</ul>';
    if (p.issues.length > 5) {
      html += '<button type="button" class="btn sm" id="import-show-fields" data-act="import-show-fields" aria-controls="import-fields" aria-expanded="' + !!d.showFields + '">' +
        h(tr(d.showFields ? 'import.show_less' : 'import.show_all')) + '</button>';
    }
  }
  if (p.blocked) html += '<p class="ferr" role="alert">' + h(tr('import.blocked')) + '</p>';
  if (p.conflicts.length) html += '<ul class="mini">' + p.conflicts.map(function (x) {
    return '<li>' + h(tr('import.conflict', { collection: COLL_NAME[x.collection] || tr('import.groups'), id: x.id, fields: x.fields.join(', '), n: x.dependents })) + '</li>';
  }).join('') + '</ul>';
  return html;
}
function closeImport() {
  if (!S.jsonImport || S.jsonImport.busy) return;
  S.jsonImport = null;
  render();
  (document.getElementById('import-pick') || document.getElementById('add-stack'))?.focus();
}
export function previewStacktally(name, data) {
  S.jsonImport = { name, data, format: 'stacktally' };
  prepareImport(S.jsonImport);
}
export function importPreviewHtml() {
  var d = S.jsonImport;
  if (!d) return '';
  var old = document.getElementById('import-preview'), focus = document.activeElement;
  var focusId = focus && old?.contains(focus) ? focus.id : '';
  var scrollTop = document.getElementById('import-preview-body')?.scrollTop || 0;
  // The Settings render replaces the markup. Open the new element once it is in the DOM.
  queueMicrotask(function () {
    var dialog = document.getElementById('import-preview');
    if (S.jsonImport !== d || !dialog?.showModal || dialog.open) return;
    dialog.addEventListener('keydown', function (e) { if (e.key === 'Escape') e.stopPropagation(); });
    dialog.addEventListener('cancel', function (e) { e.preventDefault(); closeImport(); });
    dialog.addEventListener('click', function (e) { if (e.target === dialog) closeImport(); });
    dialog.showModal();
    if (focusId) document.getElementById(focusId)?.focus();
    document.getElementById('import-preview-body').scrollTop = scrollTop;
  });
  var p = d.plan, stale = d.rev !== S.baseRev, blocked = d.busy || S.saving || S.pending.length || S.offline || S.mode !== 'rw';
  var html = '<dialog class="modal import-preview" id="import-preview" role="dialog" aria-modal="true" aria-labelledby="import-preview-title">' +
    '<div class="drawer-h"><h2 id="import-preview-title">' + h(tr('import.preview', { file: d.name })) + '</h2>' +
    '<button type="button" class="x" id="import-close" data-act="import-cancel" aria-label="' + h(tr('shell.close')) + '"' +
    (d.busy ? ' disabled' : ' autofocus') + '>×</button></div><div class="form import-preview-body" id="import-preview-body">';
  if (d.loading) html += '<p role="status">' + tr('import.reading') + '</p>';
  if (d.format === 'stacktally') html += '<label>' + tr('import.mode') + '<select id="import-mode" data-json-import="mode"' + (d.busy ? ' disabled' : '') + '>' +
    '<option value="add">' + tr('import.add') + '</option><option value="replace"' + (d.replace ? ' selected' : '') + '>' + tr('import.replace') + '</option></select></label>';
  if (d.format === 'wallos') html += '<p class="muted">' + tr('import.wallos') + '</p>';
  if (p) {
    html += importSummaryHtml(d);
    if (p.rows.length) html += '<ul class="mini import-preview-rows">' + p.rows.map(function (row) {
      var cycle = row.cycle === 'term' ? tn('fmt.months', row.termMonths) : row.cycle ? tr('l.cycle.' + row.cycle) : '';
      var paused = row.status === 'paused' ? L.sub.paused : '';
      var details = [row.price && fmtMoney(row.price), cycle, row.date, paused, tr('import.' + row.state)].filter(Boolean);
      return '<li><b>' + h(row.name) + '</b><small>' + h(details.join(' · ')) + '</small></li>';
    }).join('') + '</ul>';
    if (S.pending.length) html += '<p role="status">' + tr('bk.pending') + '</p>';
    if (stale) html += '<p role="status">' + tr('import.stale') + '</p>';
  }
  if (d.error) html += '<p class="ferr" role="alert">' + h(d.error) + '</p>';
  if (d.busy) html += '<p role="status">' + tr('import.saving') + '</p>';
  return html + '</div><div class="modal-f">' + importButton('import-cancel', 'ed.cancel', 'ghost', d.busy) +
    (d.format && (stale || d.refresh) ? importButton('import-refresh', 'import.refresh', '', blocked) :
      p && (p.ops.length || d.replace) && !d.validation ? importButton('import-confirm', d.replace ? 'import.confirm_replace' : 'import.confirm', d.replace ? 'danger' : 'pri', blocked) : '') +
    '</div></dialog>';
}
function prepareImport(d) {
  d.rev = S.baseRev; d.base = S.base; d.plan = null; d.error = null; d.validation = false; d.refresh = false;
  try {
    d.plan = d.format === 'wallos' ? core.wallosToOps(S.base, d.data) : core.mergeOps(S.base, d.data, d.replace);
    if (d.plan.ops.length) {
      var v = core.validate(core.applyOps(S.base, d.plan.ops, 'ui').db);
      if (!v.ok) { d.validation = true; d.error = v.errors.slice(0, 5).map(errText).join('\n'); }
    }
  } catch (e) {
    var key = { newer_schema: 'import.newer', bad_schema_version: 'import.version', import_format: 'import.unknown' }[e.code];
    d.error = e.errors && e.errors.length ? e.errors.slice(0, 5).map(errText).join('\n') : tr(key || 'import.invalid', e.params);
  }
  render();
}
export function importField(e) {
  var el = e.target, field = el.dataset.jsonImport;
  if (!field) return false;
  if (field === 'mode') { S.jsonImport.replace = el.value === 'replace'; prepareImport(S.jsonImport); return true; }
  var file = el.files[0];
  if (!file) return true;
  var d = S.jsonImport = { name: file.name, loading: true, rev: S.baseRev };
  render();
  file.text().then(function (text) {
    if (S.jsonImport !== d) return;
    d.loading = false;
    try { d.data = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { d.error = tr('import.bad_json'); render(); return; }
    d.format = core.detectImportFormat(d.data);
    if (!d.format) { d.error = tr('import.unknown'); render(); return; }
    prepareImport(d);
  }).catch(function () {
    if (S.jsonImport === d) { d.loading = false; d.error = tr('import.bad_json'); render(); }
  });
  return true;
}
async function confirmImport() {
  var d = S.jsonImport;
  if (!d || !d.plan || d.validation || d.busy || d.refresh || d.rev !== S.baseRev || S.mode !== 'rw' || S.pending.length || S.saving || S.offline) return;
  d.busy = true; d.error = null; S.saving = true; render();
  try {
    var out = await writeImport(d.plan, d.data, d.replace, d.rev);
    S.jsonImport = null;
    await loadFromServer();
    toast(out.backup ? tr('import.backup', { file: out.backup }) : tr('import.done', { n: out.saved }));
  } catch (e) {
    d.error = e.code === 'import_size' ? tr('import.too_big') : e.saved ? tr('import.partial', { n: e.saved, msg: e.message }) :
      e.stale ? tr('import.stale') : e.message || tr('api.offline');
    if (e.stale || e.saved) { d.refresh = true; await loadFromServer(); }
  } finally {
    d.busy = false; S.saving = false; render();
  }
}
function bkCall(route, body, done) {
  var b = bk(); if (b.busy) return; b.busy = true; b.err = null; b.errIn = route === '/api/wipe' ? 'wipe' : 'restore'; render();
  flushed().then(function (ok) {
    if (!ok) { b.busy = false; b.err = tr('bk.pending'); render(); return; }
    return api(route, { method: 'POST', body: body }).then(function (j) {
      b.busy = false;
      if (j._status === 409) {
        b.confirm = null; b.wipe = '';
        return loadFromServer().then(function () { b.err = tr('bk.changed'); render(); });
      }
      if (j._status !== 200) { b.err = tr('bk.err', { msg: j.error || j._status }); render(); return; }
      b.confirm = null; b.wipe = ''; b.rev = null;
      return loadFromServer().then(function () { toast(done); });
    });
  }).catch(function (e) { b.busy = false; b.err = tr('bk.err', { msg: e.message }); render(); });
}
// clicks of this page that events.js does not know: the backup buttons and the rate buttons (trackAct is the hook events.js calls for settings clicks)
function settingsAct(act, a) {
  var b = bk(), v = a && a.dataset && a.dataset.v;
  if (['rem-save', 'rem-update', 'rem-test'].includes(act)) { applyReminderAction(act); return true; }
  if (act === 'import-pick') { document.getElementById('json-import-file').click(); return true; }
  if (act === 'import-cancel') { closeImport(); return true; }
  if (act === 'import-show-fields') { S.jsonImport.showFields = !S.jsonImport.showFields; render(); return true; }
  if (act === 'import-refresh') { prepareImport(S.jsonImport); return true; }
  if (act === 'import-confirm') { confirmImport(); return true; }
  if (act === 'bk-restore') { b.confirm = v; b.confirmRev = S.baseRev; b.err = null; render(); return true; }
  if (act === 'bk-cancel') { b.confirm = null; render(); return true; }
  if (act === 'bk-do') { var x = (b.list || []).find(function (y) { return y.file === v; }); bkCall('/api/restore', { file: v, baseRev: b.confirmRev }, tr('bk.restored', { date: x ? bkWhen(x.at) : v })); return true; }
  if (act === 'bk-wipe') { if (wipeOk()) bkCall('/api/wipe', { confirm: 'delete', baseRev: b.wipeRev }, tr('bk.wiped')); return true; }
  if (act === 'fx-add-for') { fxOpen(v); render(); var r = document.getElementById('fx-rate'); if (r) r.focus(); return true; }
  if (act === 'fx-skip') {
    var f = S.fxForm; if (!f || !f.switchTo) return true;
    if (commit([{ op: 'setting', key: 'reportCurrency', value: f.switchTo }], tr('ev.cur_saved', { cur: f.switchTo }))) { S.fxForm = null; render(); }
    return true;
  }
  return false;
}
// ---------- "What you track": one tile per group with an on/off switch, a tile to add a group of your own, and Save ----------
// The tiles edit a draft (S.trk); Save writes settings.tracking through the normal commit path. Hidden groups keep every record.
function draft() { var cur = tracking(); return S.trk || { groups: cur.groups.slice(), custom: cur.custom.map(function (c) { return { id: c.id, name: c.name }; }) }; }
function trackBlock() {
  var d = draft(), ids = core.TRACK_GROUPS.concat(d.custom.map(function (c) { return c.id; }));
  var tiles = ids.map(function (g) {
    var on = d.groups.indexOf(g) >= 0, cust = d.custom.find(function (c) { return c.id === g; }), nm = cust ? cust.name : tr('trk.' + g);
    return '<div class="trk-tile' + (on ? ' on' : '') + '"><button type="button" class="trk-t" data-act="trk-toggle" data-v="' + h(g) + '" role="switch" aria-checked="' + on + '">' + ic(GROUP_IC[g] || CUSTOM_IC) + '<span class="trk-n">' + h(nm) + '</span><span class="sw" aria-hidden="true"><i></i></span><span class="vh">' + h(tr(on ? 'trk.on' : 'trk.off')) + '</span></button>' +
      (cust ? '<button type="button" class="ib trk-x" data-act="trk-del" data-v="' + h(g) + '" title="' + h(tr('trk.remove')) + '" aria-label="' + h(tr('trk.remove') + ': ' + cust.name) + '">×</button>' : '') + '</div>';
  }).join('');
  var add = d.custom.length >= 12 ? '' : '<div class="trk-tile trk-add"><span class="trk-t">' + ic('plus') + '<span class="trk-n">' + tr('trk.else') + '</span></span><div class="trk-f"><input id="trk-new" maxlength="40" placeholder="' + h(tr('trk.add_ph')) + '" aria-label="' + h(tr('trk.else')) + '" autocomplete="off"><button type="button" class="btn sm" data-act="trk-add">' + tr('trk.add') + '</button></div></div>';
  return sectionHead('settings', tr('trk.title'), null, '', null, 'trk') + '<p class="muted" style="margin:0 0 12px;font-weight:700">' + tr('trk.lede') + '</p><div class="trk-grid">' + tiles + add + '</div>' +
    '<div class="trk-foot"><div class="trk-notes"><p class="trk-note">' + ic('eye') + '<span>' + tr('trk.note') + '</span></p><p class="trk-note2">' + tr('trk.charges_note') + '</p></div><button class="btn' + (S.trk ? ' pri' : '') + '" data-act="trk-save"' + (S.trk ? '' : ' disabled') + '>' + tr('shell.save') + '</button></div>';
}
export function trackAct(act, a) {
  if (settingsAct(act, a)) return true;
  if (act.indexOf('trk-') !== 0) return false;
  var d = draft(), v = a && a.dataset.v, i;
  if (act === 'trk-toggle') { i = d.groups.indexOf(v); if (i >= 0) d.groups.splice(i, 1); else d.groups.push(v); S.trk = d; }
  else if (act === 'trk-add') {
    var el = document.getElementById('trk-new'), name = el ? el.value.trim().slice(0, 40) : ''; if (!name || d.custom.length >= 12) return true;
    var base = 'grp_' + slug(name), id = base, n = 2; while (d.custom.some(function (c) { return c.id === id; })) id = base + '_' + n++;
    d.custom.push({ id: id, name: name }); d.groups.push(id); S.trk = d;
  }
  else if (act === 'trk-del') {
    var c = d.custom.find(function (x) { return x.id === v; }); if (!c) return true;
    ask({ title: tr('trk.confirm_remove', { name: c.name }), note: tr('trk.remove_note'), yes: tr('trk.remove'), danger: true }, () => { d.custom = d.custom.filter(x => x.id !== v); d.groups = d.groups.filter(g => g !== v); S.trk = d; render(); });
    return true;
  }
  else if (act === 'trk-save') {
    if (!S.trk) return true;
    var ids = core.TRACK_GROUPS.concat(d.custom.map(function (x) { return x.id; })), groups = ids.filter(function (g) { return d.groups.indexOf(g) >= 0; });
    if (!groups.length) { alert(tr('trk.need_one')); return true; }
    var ops = [{ op: 'setting', key: 'tracking', value: { groups: groups, custom: d.custom }, note: tr('trk.note_change') }];
    // a plan that pointed to a removed custom group goes back to the group of its category
    S.db.subscriptions.forEach(function (s) { if (s.groupId && !d.custom.some(function (x) { return x.id === s.groupId; })) ops.push({ op: 'upsert', c: 'subscriptions', id: s.id, set: {}, unset: ['groupId'], note: tr('trk.note_change') }); });
    if (commit(ops, tr('trk.saved'))) { S.trk = null; render(); }
    return true;
  }
  render(); return true;
}
// the report currency choices: the current one, the currencies in the rate table, and a few common ones
function curOptions() {
  var cur = reportCurrency(), list = [cur].concat(COMMON_CURRENCIES, core.fxCurrencies(S.db)).filter(function (c, i, a) { return a.indexOf(c) === i; });
  return list.map(function (c) { return '<option value="' + c + '"' + (c === cur ? ' selected' : '') + '>' + c + '</option>'; }).join('');
}
export function budgetPrompt() {
  S.modal = null;
  var kind = prompt(tr('set.p_kind'), '1'); if (!kind) return;
  var key, scope;
  if (kind === '1') { var cats = Object.keys(L.cat); var i = prompt(tr('set.p_cat') + '\n' + cats.map(function (k, j) { return (j + 1) + ' = ' + L.cat[k]; }).join('\n'), '1'); key = cats[+i - 1]; scope = 'category'; }
  else if (kind === '2') { if (!S.db.projects.length) { alert(tr('set.p_no_proj')); return; } var j2 = prompt(tr('set.p_proj') + '\n' + S.db.projects.map(function (p, j) { return (j + 1) + ' = ' + p.name; }).join('\n'), '1'); key = (S.db.projects[+j2 - 1] || {}).id; scope = 'project'; }
  else { key = prompt(tr('set.p_scope'), '1') === '2' ? 'personal' : 'business'; scope = 'scope'; }
  if (!key) return;
  var cur = reportCurrency(), amt = core.parseRate(prompt(tr('set.p_amount', { cur: cur })), getLang()); if (!amt) return;
  commit([{ op: 'setting', key: 'budgets', value: (S.db.settings.budgets || []).concat([{ id: 'b_' + scope + '_' + key, scope: scope, key: key, monthly: amt, currency: cur }]) }], tr('set.budget_added'));
}
