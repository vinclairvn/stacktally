import { csvSnapshot, save, uiEvidence } from './lib/api.js';
import { batches, cardsInFile, dateAmbiguity, decodeBuffer, dryRun, fromProfile, guessMapping, mergeProfile, previewRows, profileId, toProfile } from './lib/csvmap.js';
import { h, toast } from './lib/dom.js';
import { currencyList } from './editor.js';
import { fmtD, fmtMoney, now, reportCurrency, slug } from './lib/format.js';
import { errText, getLang, t, tn } from './lib/i18n.js';
import { render } from './render.js';
import { $app, S } from './state.js';

// import a bank CSV in the page ----------
// One dialog: pick or drop a file, see the first rows, match the columns, read "N new, M duplicates, K skipped", import.
// The work is in ui/lib/csvmap.js (guessing, profile, counting) and the core (csvToOps); this file draws the dialog and sends revision-checked batches.
// State lives in S.csvi. A change repaints the dialog body and footer only, so a select keeps the keyboard focus.
var PREVIEW_ROWS = 10, BATCH_BYTES = 1000000, BATCH_OPS = 2000; // the server refuses a request over 5 MB
var MAX_BYTES = 40 * 1024 * 1024;

export function openCsv() {
  S.csvi = { name: '', text: '', rows: [], map: null, profileId: '', id: '', cardId: '', last4: '', save: false, profName: '', res: null, err: null, busy: false, progress: null };
  S.modal = { kind: 'csv' }; render();
}
function closeCsv() { if (S.csvi && S.csvi.busy) return; S.modal = null; S.csvi = null; render(); }
export function csvOpen() { return !!(S.modal && S.modal.kind === 'csv' && S.csvi); }

// ---------- state ----------
function profiles() { return S.db.settings.csvProfiles || []; }
function setText(name, text) {
  var c = S.csvi; c.importKeys = []; c.name = name; c.text = text; c.err = null; c.profileId = ''; c.id = ''; c.last4 = '';
  c.map = guessMapping(text, { dateFallback: getLang() === 'vi' ? 'DD/MM/YYYY' : 'MM/DD/YYYY' });
  c.profName = ''; c.save = false; c.cardId = ''; defaultCurrency();
  reparse(); guessCard(); recalc();
}
// no currency guessed and no currency column: the report currency, so a USD file is not read as VND (the core's own default)
function defaultCurrency() { var m = S.csvi.map; if (!m.currency) m.currency = m.cols.currency == null ? reportCurrency() : 'VND'; }
function reparse() { var c = S.csvi; c.rows = c.text ? previewRows(c.text, c.map.delimiter, 1e9) : []; }
// the card column, when the file has one: the plan is to put a file with a single card on that card at once
function guessCard() {
  var c = S.csvi, cards = cardsInFile(c.rows, c.map.skipRows, c.map.cols.last4); c.last4 = '';
  if (cards.length > 1) c.last4 = cards[0].last4;
  if (cards.length) { var pm = S.db.paymentMethods.filter(function (p) { return String(p.last4 || '') === (c.last4 || cards[0].last4); }); if (pm.length === 1) c.cardId = pm[0].id; }
}
function currentId() { var c = S.csvi; return c.id || profileId(c.profName); }
function profileNow() { var c = S.csvi; return toProfile(c.map, { id: currentId(), bank: c.profName.trim() || currentId(), paymentMethodId: c.cardId || null }); }
function ready() { var c = S.csvi, m = c.map; return !!(m && m.cols.date != null && (m.mode === 'two' ? m.cols.debit != null || m.cols.credit != null : m.cols.amount != null)); }
function evIdNow() { return 'ev_csv_' + slug(S.csvi.name) + '_' + core.isoVN(now()).slice(0, 10).replace(/-/g, ''); }
function recalc() {
  var c = S.csvi; c.res = null; c.cards = c.map ? cardsInFile(c.rows, c.map.skipRows, c.map.cols.last4) : [];
  if (!c.text || !ready()) return;
  try { c.res = dryRun(S.db, c.text, profileNow(), { last4: c.last4 || '', evId: evIdNow(), creditCol: c.map.mode === 'two' ? c.map.creditCol : null }); } catch (e) { c.err = e.message; }
}

// ---------- drawing ----------
function opt(v, label, cur) { return '<option value="' + h(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + h(label) + '</option>'; }
function sel(key, label, options, cur, extra) { return '<label>' + h(label) + '<select id="csv-' + key + '" data-csv="' + key + '"' + (extra || '') + '>' + options + '</select></label>'; }
function colOptions(i, withNone) {
  var c = S.csvi, m = c.map, head = m.skipRows > 0 ? c.rows[m.skipRows - 1] || [] : [], first = c.rows[m.skipRows] || [], n = Math.max(head.length, first.length, 0), out = withNone ? opt('', t('csvin.none'), i == null ? '' : i) : '';
  if (i != null && i >= n) n = i + 1;
  for (var k = 0; k < n; k++) { var name = String((m.skipRows > 0 ? head[k] : '') || '').trim() || String(first[k] || '').trim(); out += opt(k, t('csvin.column', { n: k + 1 }) + (name ? ': ' + (name.length > 26 ? name.slice(0, 25) + '…' : name) : ''), i == null ? '' : i); }
  return out;
}
function colSel(k, label, none) { return sel('col.' + k, label, colOptions(S.csvi.map.cols[k], none), S.csvi.map.cols[k] == null ? '' : S.csvi.map.cols[k]); }
function previewTable() {
  var c = S.csvi, m = c.map, rows = c.rows.slice(0, PREVIEW_ROWS), n = rows.reduce(function (a, r) { return Math.max(a, r.length); }, 0), hdr = '<th>#</th>';
  for (var k = 0; k < n; k++) hdr += '<th>' + h(t('csvin.column', { n: k + 1 })) + '</th>';
  return '<div class="csv-pv"><table class="t"><thead><tr>' + hdr + '</tr></thead><tbody>' + rows.map(function (r, i) {
    var tds = ''; for (var k2 = 0; k2 < n; k2++) tds += '<td>' + h(r[k2] == null ? '' : String(r[k2]).slice(0, 60)) + '</td>';
    return '<tr' + (i < m.skipRows ? ' class="csv-hd"' : '') + '><td class="muted">' + (i + 1) + '</td>' + tds + '</tr>';
  }).join('') + '</tbody></table></div><p class="muted csv-note">' + h(t('csvin.preview_note', { n: Math.min(PREVIEW_ROWS, c.rows.length) })) + '</p>';
}
// "01/12/2026: 1 Dec or 12 Jan?" under Date format, while the file itself cannot tell day from month
function dateNote() {
  var c = S.csvi, m = c.map, ex = m.cols.date == null ? null : dateAmbiguity(c.rows.slice(m.skipRows).map(function (r) { return r[m.cols.date]; }));
  if (!ex) return '';
  var vi = getLang() === 'vi', f = new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', { month: vi ? 'long' : 'short', timeZone: 'UTC' }), day = function (mo, d) { return t('csvin.day_md', { d: d, mon: (function (x) { return vi ? x.toLowerCase() : x; })(f.format(new Date(Date.UTC(2026, mo - 1, 1)))) }); };
  return '<p class="csv-note csv-datenote">' + h(t('csvin.date_ambig', { ex: ex.text, a: day(ex.b, ex.a), b: day(ex.a, ex.b) })) + '</p>';
}
function mappingForm() {
  var c = S.csvi, m = c.map, cur = m.currency || '', cards = c.cards || [], saved = profiles();
  var delims = [[',', t('csvin.d_comma')], [';', t('csvin.d_semi')], ['\t', t('csvin.d_tab')], ['|', t('csvin.d_pipe')]];
  var cur2 = currencyList(cur);
  var f = [];
  if (saved.length) f.push(sel('profile', t('csvin.saved'), opt('', t('csvin.saved_auto'), c.profileId) + saved.map(function (p) { return opt(p.id, p.bank || p.id, c.profileId); }).join(''), c.profileId));
  f.push('<label>' + h(t('csvin.f_skip')) + '<input id="csv-skipRows" data-csv="skipRows" type="number" min="0" max="50" step="1" value="' + h(m.skipRows) + '"></label>');
  f.push(sel('delimiter', t('csvin.f_delim'), delims.map(function (d) { return opt(d[0], d[1], m.delimiter); }).join('')));
  f.push(sel('decimal', t('csvin.f_dec'), opt('.', t('csvin.dec_dot'), m.decimal) + opt(',', t('csvin.dec_comma'), m.decimal)));
  f.push('<div class="csv-datefmt">' + sel('dateFormat', t('csvin.f_datefmt'), opt('DD/MM/YYYY', t('csvin.df_dmy'), m.dateFormat) + opt('MM/DD/YYYY', t('csvin.df_mdy'), m.dateFormat)) + dateNote() + '</div>');
  f.push(colSel('date', t('csvin.f_date'), false));
  f.push(colSel('merchant', t('csvin.f_desc'), true));
  f.push(sel('mode', t('csvin.f_mode'), opt('one', t('csvin.mode_one'), m.mode) + opt('two', t('csvin.mode_two'), m.mode)));
  if (m.mode === 'two') { f.push(colSel('debit', t('csvin.f_debit'), true)); f.push(colSel('credit', t('csvin.f_credit'), true)); }
  else {
    f.push(colSel('amount', t('csvin.f_amount'), false));
    f.push(sel('sign', t('csvin.f_sign'), opt('auto', t('csvin.sign_auto'), m.sign) + opt('debit-negative', t('csvin.sign_neg'), m.sign) + opt('debit-positive', t('csvin.sign_pos'), m.sign)));
  }
  f.push(colSel('currency', t('csvin.f_curcol'), true));
  if (m.cols.currency == null) f.push(sel('currency', t('csvin.f_cur'), cur2.map(function (x) { return opt(x, x, cur); }).join('')));
  f.push(colSel('ref', t('csvin.f_ref'), true));
  f.push(colSel('last4', t('csvin.f_last4'), true));
  if (cards.length > 1) f.push(sel('last4only', t('csvin.f_only'), opt('', t('csvin.all_rows'), c.last4) + cards.map(function (x) { return opt(x.last4, tn('csvin.card_rows', x.n, { last4: x.last4 }), c.last4); }).join('')));
  f.push(sel('card', t('csvin.f_card'), opt('', t('csvin.no_card'), c.cardId) + S.db.paymentMethods.map(function (p) { return opt(p.id, p.label || p.id, c.cardId); }).join('')));
  return '<div class="csv-grid">' + f.join('') + '</div>' + (m.mode === 'two' ? '<p class="muted csv-note">' + h(t('csvin.credit_hint')) + '</p>' : '');
}
function resultBlock() {
  var c = S.csvi, r = c.res;
  if (!ready()) return '<p class="muted">' + h(t('csvin.need_cols')) + '</p>';
  if (!r) return c.err ? '<p class="csv-err" role="alert">' + h(c.err) + '</p>' : '';
  var chips = '<span class="chip green">' + h(t('csvin.n_new', { n: r.nNew })) + '</span><span class="chip">' + h(tn('csvin.dup', r.nDup)) + '</span><span class="chip' + (r.skipped + r.otherCard ? ' amber' : '') + '">' + h(t('csvin.n_skipped', { n: r.skipped + r.otherCard })) + '</span>';
  var why = [];
  if (r.income) why.push(t('csvin.r_income', { n: r.income }));
  if (r.otherProfile) why.push(t('csvin.r_other_profile', { n: r.otherProfile }));
  if (r.currencyMismatch) why.push(t('csvin.r_currency_mismatch', { n: r.currencyMismatch }));
  if (r.unreadable) why.push(t('csvin.r_unreadable', { n: r.unreadable }));
  if (r.otherCard) why.push(t('csvin.r_card', { n: r.otherCard }));
  var cards = c.cards || [], warn = [];
  if (cards.length > 1 && !c.last4) warn.push(t('csvin.warn_cards', { n: cards.length }));
  if (r.sign && c.map.mode === 'one' && c.map.sign === 'auto') warn.push(t(r.sign === 'debit-negative' ? 'csvin.read_neg' : 'csvin.read_pos'));
  if (r.skipped && r.unreadable === r.total) warn.push(t('csvin.warn_all_unreadable'));
  var sample = r.ops.slice(0, 3).map(function (o) { var s = o.set, neg = s.type === 'refund'; return '<tr><td class="num">' + h(fmtD(s.txnAt)) + '</td><td>' + h(s.merchant || '—') + '</td><td class="r num">' + (neg ? '−' : '') + h(fmtMoney(s.original)) + '</td></tr>'; }).join('');
  return '<div class="csv-chips" aria-live="polite">' + chips + '</div>' + (why.length ? '<ul class="csv-why">' + why.map(function (x) { return '<li>' + h(x) + '</li>'; }).join('') + '</ul>' : '') +
    (warn.length ? '<ul class="csv-why csv-warn">' + warn.map(function (x) { return '<li>' + h(x) + '</li>'; }).join('') + '</ul>' : '') +
    (sample ? '<p class="csv-note muted">' + h(t('csvin.sample')) + '</p><div class="csv-pv"><table class="t csv-sample"><tbody>' + sample + '</tbody></table></div>' : '');
}
function saveBlock() {
  var c = S.csvi; if (!c.text) return '';
  return '<div class="csv-save"><label class="chk"><input type="checkbox" id="csv-save" data-csv="save"' + (c.save ? ' checked' : '') + '><span>' + h(t('csvin.save_prof')) + '<small>' + h(t('csvin.save_hint')) + '</small></span></label>' +
    '<label>' + h(t('csvin.prof_name')) + '<input id="csv-profName" data-csv="profName" maxlength="40" autocomplete="off" placeholder="' + h(t('csvin.prof_ph')) + '" value="' + h(c.profName) + '"></label></div>';
}
function bodyHtml() {
  var c = S.csvi;
  if (!c.text) {
    return '<div class="csv-drop" id="csv-drop"><p><b>' + h(t('csvin.drop')) + '</b></p><button type="button" class="btn" data-act="csv-pick">' + h(t('csvin.choose')) + '</button><p class="muted">' + h(t('csvin.drop_hint')) + '</p></div>' +
      (c.err ? '<p class="csv-err" role="alert">' + h(c.err) + '</p>' : '');
  }
  return '<div class="csv-file"><span class="chip">' + h(tn('csvin.file_rows', c.rows.length, { name: c.name })) + '</span><button type="button" class="btn sm ghost" data-act="csv-pick">' + h(t('csvin.other_file')) + '</button></div>' +
    '<h3 class="csv-h">' + h(t('csvin.h_preview')) + '</h3>' + previewTable() + '<h3 class="csv-h">' + h(t('csvin.h_map')) + '</h3>' + mappingForm() + '<h3 class="csv-h">' + h(t('csvin.h_result')) + '</h3>' + resultBlock() + saveBlock();
}
function footHtml() {
  var c = S.csvi, r = c.res, can = !!(r && r.nNew && !c.busy), left = c.busy && c.progress ? t('csvin.progress', { done: c.progress.done, total: c.progress.total }) : c.err && !c.busy ? c.err : r && !r.nNew ? t('csvin.nothing') : '';
  return '<span class="muted csv-status" role="status">' + h(left) + '</span><span class="sp"></span><button type="button" class="btn ghost" data-act="csv-close"' + (c.busy ? ' disabled' : '') + '>' + h(t('ed.cancel')) + '</button><button type="button" class="btn pri" data-act="csv-go"' + (can ? '' : ' disabled') + '>' + h(r && r.nNew ? tn('csvin.import_n', r.nNew) : t('csvin.import')) + '</button>';
}
export function csvModal() {
  if (!csvOpen()) return '';
  return '<div class="scrim modal-scrim" data-act="csv-close"></div><form class="modal csvm" id="csvform" role="dialog" aria-modal="true" aria-labelledby="csv-h"><div class="drawer-h"><div><h2 id="csv-h">' + h(t('csvin.title')) + '</h2><p class="muted" style="margin:4px 0 0">' + h(t('csvin.sub')) + '</p></div><button type="button" class="x" data-act="csv-close" aria-label="' + h(t('shell.close')) + '">×</button></div>' +
    '<div class="form csv-body" id="csv-body">' + bodyHtml() + '</div><div class="modal-f" id="csv-foot">' + footHtml() + '</div><input type="file" id="csv-file" accept=".csv,.txt,text/csv,text/plain" hidden data-csv="file"></form>';
}
// repaint the body and the footer; keep the focus and the scroll
function paint() {
  var body = document.getElementById('csv-body'), foot = document.getElementById('csv-foot'); if (!body || !foot) { render(); return; }
  var a = document.activeElement, id = a && a.id && body.contains(a) ? a.id : null, caret = id && a.selectionStart != null ? a.selectionStart : null, top = body.scrollTop;
  body.innerHTML = bodyHtml(); foot.innerHTML = footHtml(); body.scrollTop = top;
  if (id) { var el = document.getElementById(id); if (el) { el.focus(); if (caret != null) { try { el.setSelectionRange(caret, caret); } catch (e) { } } } }
}

// ---------- reading a file ----------
function readFile(file) {
  if (!file || !S.csvi || S.csvi.busy || S.csvi.uncertain) return;
  if (file.size > MAX_BYTES) { S.csvi.err = t('csvin.too_big'); S.csvi.text = ''; paint(); return; }
  file.arrayBuffer().then(function (buf) {
    if (!S.csvi || S.csvi.busy) return;
    var text = decodeBuffer(buf);
    if (!text.trim() || core.parseCSV(text, ',').length === 0) { S.csvi.err = t('csvin.empty_file'); S.csvi.text = ''; paint(); return; }
    setText(file.name, text); paint(); var bd = document.getElementById('csv-body'); if (bd) bd.scrollTop = 0;
  }).catch(function () { if (S.csvi) { S.csvi.err = t('csvin.read_err'); S.csvi.text = ''; paint(); } });
}

// ---------- events ----------
export function csvAct(act) {
  if (act === 'csv-open') { openCsv(); return true; }
  if (act === 'csv-close') { closeCsv(); return true; }
  if (act === 'csv-pick') { var inp = document.getElementById('csv-file'); if (inp) { inp.value = ''; inp.click(); } return true; }
  if (act === 'csv-go') { csvImport(); return true; }
  return false;
}
function num(v) { return v === '' || v == null ? null : +v; }
// a control of the dialog changed. Returns true when the event was ours.
export function csvField(e) {
  var el = e.target, k = el.dataset && el.dataset.csv; if (!k || !csvOpen()) return false;
  var c = S.csvi, m = c.map;
  if (k === 'file') { if (el.files && el.files[0]) readFile(el.files[0]); return true; }
  if (c.busy || c.uncertain || !m) return true;
  if (e.type === 'input' && k !== 'profName') return true; // selects and numbers act on "change"; the name box also follows typing
  if (k === 'profName') {
    var before = currentId(), prev = c.res;
    c.profName = el.value;
    // A new key can turn duplicates into held rows. Avoid replacing the button on blur.
    var after = currentId();
    if (before !== after && prev && S.db.transactions.some(function (tx) {
      return typeof tx.importKey === 'string' && (tx.importKey.startsWith(before + '|') || tx.importKey.startsWith(after + '|'));
    })) {
      recalc();
      if (!c.res || prev.nDup !== c.res.nDup || prev.otherProfile !== c.res.otherProfile || prev.currencyMismatch !== c.res.currencyMismatch) paint();
    }
    return true;
  }
  if (k === 'save') c.save = el.checked;
  else if (k === 'profile') {
    var p = profiles().filter(function (x) { return x.id === el.value; })[0]; c.profileId = el.value;
    if (p) { c.map = fromProfile(p); defaultCurrency(); c.id = p.id; c.profName = p.bank || p.id; c.cardId = p.paymentMethodId || ''; c.last4 = ''; reparse(); }
    else { c.id = ''; c.profName = ''; c.cardId = ''; c.map = guessMapping(c.text, { dateFallback: getLang() === 'vi' ? 'DD/MM/YYYY' : 'MM/DD/YYYY' }); defaultCurrency(); reparse(); guessCard(); }
  }
  else if (k === 'delimiter') { c.map = guessMapping(c.text, { delimiter: el.value, dateFallback: m.dateFormat, dateKeep: true }); defaultCurrency(); reparse(); guessCard(); }
  else if (k === 'skipRows') { m.skipRows = Math.max(0, Math.min(50, +el.value || 0)); }
  else if (k === 'mode') { m.mode = el.value; }
  else if (k === 'card') c.cardId = el.value;
  else if (k === 'last4only') { c.last4 = el.value; var pm = el.value ? S.db.paymentMethods.filter(function (x) { return String(x.last4 || '') === el.value; }) : []; if (pm.length === 1) c.cardId = pm[0].id; }
  else if (k === 'currency') m.currency = el.value;
  else if (k.indexOf('col.') === 0) { m.cols[k.slice(4)] = num(el.value); if (k === 'col.last4') guessCard(); }
  else m[k] = el.value; // decimal, dateFormat, sign
  c.err = null; recalc(); paint(); return true;
}
// drag and drop: the whole dialog takes a file
$app.addEventListener('dragover', function (e) { if (csvOpen() && e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0) { e.preventDefault(); var d = document.getElementById('csv-drop'); if (d) d.classList.add('on'); } });
$app.addEventListener('dragleave', function () { var d = document.getElementById('csv-drop'); if (d) d.classList.remove('on'); });
$app.addEventListener('drop', function (e) { if (!csvOpen() || !e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); var d = document.getElementById('csv-drop'); if (d) d.classList.remove('on'); readFile(e.dataTransfer.files[0]); });

// ---------- importing ----------
// The evidence record and the profile go in the first batch. Each batch is committed and saved before the next one, so a request stays small and a stop costs only the batches left.
async function csvImport() {
  var c = S.csvi; if (!c || c.busy) return;
  if (S.saving || S.mode !== 'rw') { c.err = t('bk.pending'); paint(); return; }
  if (S.pending.length) {
    c.busy = true; await save(); c.busy = false;
    if (S.pending.length) { c.err = t('bk.pending'); paint(); return; }
  }
  if (c.uncertain) {
    c.busy = true;
    try { await csvSnapshot(); } catch { c.busy = false; paint(); return; }
    c.busy = false; c.uncertain = false; reconcile();
  }
  recalc(); var r = c.res; if (!r || !r.nNew) { paint(); return; }
  var prof = profileNow(), date = core.isoVN(now()).slice(0, 10), evId = evIdNow();
  if (c.save && !c.profName.trim() && !c.id) { c.err = t('csvin.err_name'); paint(); var nm = document.getElementById('csv-profName'); if (nm) nm.focus(); return; }
  var first = uiEvidence().concat([{ op: 'upsert', c: 'evidence', id: evId, set: { type: 'csv', ref: 'imports/' + c.name, capturedAt: date, note: 'CSV ' + (prof.bank || prof.id) } }]);
  if (c.save) first.push({ op: 'setting', key: 'csvProfiles', value: mergeProfile(profiles(), prof), note: t('csvin.note_profile') });
  var parts = batches(r.ops, BATCH_BYTES, BATCH_OPS), total = r.ops.length, done = 0, saveProfile = c.save;
  var keys = r.ops.map(function (op) { return op.set.importKey; });
  c.importKeys = Array.from(new Set((c.importKeys || []).concat(keys)));
  c.busy = true; c.err = null; c.progress = { done: 0, total: total }; paint();
  function reconcile() {
    var saved = new Set(S.base.transactions.map(function (row) { return row.importKey; }));
    var committed = c.importKeys.filter(function (key) { return saved.has(key); }).length;
    var pending = c.uncertain ? c.inFlight.filter(function (key) { return !saved.has(key); }).length : 0;
    c.err = t('csvin.save_counts', { done: committed, pending: pending, remaining: c.importKeys.length - committed - pending });
    return committed;
  }
  for (var i = 0; i < parts.length; i++) {
    var ops = (i === 0 ? first : []).concat(parts[i]);
    var validation = core.validate(core.applyOps(S.db, ops, 'ui').db);
    if (!validation.ok) { c.err = errText(validation.errors[0]); c.busy = false; paint(); return; }
    c.inFlight = parts[i].map(function (op) { return op.set.importKey; });
    try { await csvSnapshot(ops); }
    catch {
      c.uncertain = true;
      try { await csvSnapshot(); c.uncertain = false; } catch { /* Retry reads the server before sending more rows. */ }
      reconcile(); c.busy = false; recalc(); paint(); return;
    }
    done += parts[i].length; c.progress = { done: done, total: total }; paint();
  }
  S.modal = null; S.csvi = null; render();
  toast(tn('ev.csv_done', reconcile()) + (saveProfile ? ' · ' + t('csvin.profile_saved', { name: prof.bank || prof.id }) : ''));
}
