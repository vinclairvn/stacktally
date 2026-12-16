import { csvSnapshot, offerUndo, save, undoable, uiEvidence } from './lib/api.js';
import { batches, cardsInFile, dateAmbiguity, dryRun, fromProfile, guessMapping, layoutKey, matchingLayout, mergeProfile, previewRows, profileId, reviewChoice, reviewRows, toProfile } from './lib/csvmap.js';
import { billValues, identifyInput } from './lib/bill.js';
import { blk, g3, h, ic, sectionHead, toast } from './lib/dom.js';
import { billFields, currencyList, editorOp, newId, readForm } from './editor.js';
import { fmtD, fmtMoney, now, slug } from './lib/format.js';
import { errText, getLang, t, tn } from './lib/i18n.js';
import { render } from './render.js';
import { previewStacktally } from './views/settings.js';
import { $app, S } from './state.js';
import { planTitle } from './lib/records.js';

const PREVIEW_ROWS = 6, BATCH_BYTES = 1000000, BATCH_OPS = 2000, MAX_BYTES = 40 * 1024 * 1024;

function emptyState(trigger) {
  return { trigger, name: '', rows: [], profileId: '', id: '', cardId: '', last4: '', profName: '',
    choices: new Map(), dismissed: new Set(), importKeys: [], limit: 50 };
}
export function openCsv(trigger) {
  if (S.csvi?.busy) return;
  releaseImage();
  S.csvi = emptyState(trigger?.id || 'add-stack');
  S.modal = { kind: 'csv' };
  render();
}
function releaseImage() { if (S.csvi?.url) URL.revokeObjectURL(S.csvi.url); }
function closeCsv() {
  if (S.csvi?.busy) return;
  const trigger = S.csvi?.trigger;
  releaseImage();
  S.modal = null; S.csvi = null; render();
  document.getElementById(trigger)?.focus();
}
export function csvOpen() { return !!(S.modal && S.modal.kind === 'csv' && S.csvi); }
function profiles() { return S.db.settings.csvProfiles || []; }
function reparse() {
  const c = S.csvi;
  c.rows = previewRows(c.text, c.map.delimiter, Infinity);
}
function nameLayout() {
  const c = S.csvi;
  if (c.profileId || c.named) return;
  const card = S.db.paymentMethods.find(p => p.id === c.cardId);
  c.profName = (card?.label || card?.bank || c.name.replace(/\.[^.]+$/, '') || t('add.layout')).slice(0, 40);
}
function guessCard() {
  const c = S.csvi, cards = cardsInFile(c.rows, c.map.skipRows, c.map.cols.last4);
  c.last4 = cards.length > 1 ? cards[0].last4 : '';
  c.cardId = ''; c.cardAnswered = false;
  if (cards.length) {
    const matches = S.db.paymentMethods.filter(p => p.last4 === cards[0].last4);
    if (matches.length === 1) c.cardId = matches[0].id;
  }
  nameLayout();
}
function applyLayout(p) {
  const c = S.csvi;
  c.profileId = c.id = p?.id || '';
  c.profName = p?.bank || c.id; c.named = false;
  c.map = p ? fromProfile(p) : guessMapping(c.text, { dateFallback: getLang() === 'vi' ? 'DD/MM/YYYY' : 'MM/DD/YYYY' });
  c.dateAnswered = !!p;
  reparse(); guessCard();
  if (p && !c.cardId && (c.map.cols.last4 == null || !cardsInFile(c.rows, c.map.skipRows, c.map.cols.last4).length)) {
    c.cardId = S.db.paymentMethods.some(x => x.id === p.paymentMethodId) ? p.paymentMethodId : '';
    c.cardAnswered = !p.paymentMethodId;
  }
}
function currentId() {
  const c = S.csvi;
  if (c.id) return c.id;
  const base = profileId(c.profName);
  let id = base, n = 2;
  while (profiles().some(p => p.id === id)) id = base + '-' + n++;
  return id;
}
function profileNow() {
  const c = S.csvi;
  return toProfile(c.map, { id: currentId(), bank: c.profName.trim() || currentId(), paymentMethodId: c.cardId || null });
}
function ready() { var m = S.csvi.map; return !!(m && m.cols.date != null && (m.mode === 'two' ? m.cols.debit != null || m.cols.credit != null : m.cols.amount != null)); }
function evIdNow() { return 'ev_csv_' + slug(S.csvi.name) + '_' + core.isoVN(now()).slice(0, 10).replace(/-/g, ''); }
function recalc() {
  const c = S.csvi, m = c.map;
  c.res = null; c.review = [];
  c.cards = cardsInFile(c.rows, m.skipRows, m.cols.last4);
  c.needsCurrency = !m.currency && (m.cols.currency == null || c.rows.slice(m.skipRows).some(r => !r[m.cols.currency]?.trim()));
  c.ambiguous = !c.dateAnswered && m.cols.date != null && dateAmbiguity(c.rows.slice(m.skipRows).map(r => r[m.cols.date]));
  if (!ready() || c.needsCurrency) return;
  try {
    c.res = dryRun(S.db, c.text, profileNow(), { last4: c.last4, evId: evIdNow(), creditCol: m.mode === 'two' ? m.creditCol : null });
    c.review = reviewRows(S.db, c.res.ops, c.choices, c.res.lines);
  } catch (e) { c.err = e.message; }
}
// ---------- drawing ----------
function opt(v, label, cur) { return '<option value="' + h(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + h(label) + '</option>'; }
function sel(key, label, options, prefix = 'csv') { return '<label>' + h(label) + '<select id="' + prefix + '-' + key + '" data-csv="' + key + '">' + options + '</select></label>'; }
function colOptions(i, withNone) {
  var c = S.csvi, m = c.map, head = m.skipRows > 0 ? c.rows[m.skipRows - 1] || [] : [], first = c.rows[m.skipRows] || [], n = Math.max(head.length, first.length, 0), out = withNone ? opt('', t('csvin.none'), i == null ? '' : i) : '';
  if (i != null && i >= n) n = i + 1;
  for (var k = 0; k < n; k++) { var name = String((m.skipRows > 0 ? head[k] : '') || '').trim() || String(first[k] || '').trim(); out += opt(k, t('csvin.column', { n: k + 1 }) + (name ? ': ' + (name.length > 26 ? name.slice(0, 25) + '…' : name) : ''), i == null ? '' : i); }
  return out;
}
function colSel(k, label, none) { return sel('col.' + k, label, colOptions(S.csvi.map.cols[k], none)); }
function previewTable() {
  const c = S.csvi, m = c.map, rows = c.rows.slice(0, PREVIEW_ROWS), n = Math.max(0, ...rows.map(r => r.length)), k = m.cols;
  // Once the columns are known, show the ones that matter, so the amount is never scrolled out of sight.
  const used = [k.date, k.merchant, ...(m.mode === 'two' ? [k.debit, k.credit] : [k.amount])].filter(x => x != null && x < n);
  const cols = ready() ? [...new Set(used)] : Array.from({ length: n }, (_, x) => x);
  const cell = (r, x) => { const v = String(r[x] ?? ''); return '<td title="' + h(v.slice(0, 200)) + '">' + h(v.length > 21 ? v.slice(0, 20) + '…' : v) + '</td>'; };
  return '<div class="csv-pv"><table class="t">' + (m.skipRows ? '' : '<thead><tr>' + cols.map(x => '<th>' + h(t('csvin.column', { n: x + 1 })) + '</th>').join('') + '</tr></thead>') +
    '<tbody>' + rows.map((r, y) => '<tr' + (y < m.skipRows ? ' class="csv-hd"' : '') + '>' + cols.map(x => cell(r, x)).join('') + '</tr>').join('') + '</tbody></table></div>';
}
// "01/12/2026: 1 Dec or 12 Jan?" under Date format, while the file itself cannot tell day from month
function dateNote() {
  var c = S.csvi, m = c.map, ex = m.cols.date == null ? null : dateAmbiguity(c.rows.slice(m.skipRows).map(function (r) { return r[m.cols.date]; }));
  if (!ex) return '';
  var vi = getLang() === 'vi', f = new Intl.DateTimeFormat(vi ? 'vi-VN' : 'en-GB', { month: vi ? 'long' : 'short', timeZone: 'UTC' }), day = function (mo, d) { return t('csvin.day_md', { d: d, mon: (function (x) { return vi ? x.toLowerCase() : x; })(f.format(new Date(Date.UTC(2026, mo - 1, 1)))) }); };
  return '<p class="csv-note csv-datenote">' + h(t('csvin.date_ambig', { ex: ex.text, a: day(ex.b, ex.a), b: day(ex.a, ex.b) })) + '</p>';
}
function mappingForm() {
  var c = S.csvi, m = c.map, cards = c.cards || [], saved = profiles();
  var delims = [[',', t('csvin.d_comma')], [';', t('csvin.d_semi')], ['\t', t('csvin.d_tab')], ['|', t('csvin.d_pipe')]];
  var f = [];
  if (saved.length) f.push(sel('profile', t('csvin.saved'), opt('', t('csvin.saved_auto'), c.profileId) + saved.map(function (p) { return opt(p.id, p.bank || p.id, c.profileId); }).join('')));
  f.push('<label>' + h(t('csvin.f_skip')) + '<input id="csv-skipRows" data-csv="skipRows" type="number" min="0" max="50" step="1" value="' + h(m.skipRows) + '"></label>');
  f.push(sel('delimiter', t('csvin.f_delim'), delims.map(function (d) { return opt(d[0], d[1], m.delimiter); }).join('')));
  f.push(sel('decimal', t('csvin.f_dec'), opt('.', t('csvin.dec_dot'), m.decimal) + opt(',', t('csvin.dec_comma'), m.decimal)));
  f.push('<div class="csv-datefmt">' + sel('dateFormat', t('csvin.f_datefmt'), opt('DD/MM/YYYY', t('csvin.df_dmy'), m.dateFormat) + opt('MM/DD/YYYY', t('csvin.df_mdy'), m.dateFormat)) + dateNote() + '</div>');
  f.push(colSel('date', t('csvin.f_date'), true));
  f.push(colSel('merchant', t('csvin.f_desc'), true));
  f.push(sel('mode', t('csvin.f_mode'), opt('one', t('csvin.mode_one'), m.mode) + opt('two', t('csvin.mode_two'), m.mode)));
  if (m.mode === 'two') { f.push(colSel('debit', t('csvin.f_debit'), true)); f.push(colSel('credit', t('csvin.f_credit'), true)); }
  else {
    f.push(colSel('amount', t('csvin.f_amount'), true));
    f.push(sel('sign', t('csvin.f_sign'), opt('auto', t('csvin.sign_auto'), m.sign) + opt('debit-negative', t('csvin.sign_neg'), m.sign) + opt('debit-positive', t('csvin.sign_pos'), m.sign)));
  }
  f.push(colSel('currency', t('csvin.f_curcol'), true));
  if (m.cols.currency == null || c.needsCurrency) f.push(fileCurrency());
  f.push(colSel('ref', t('csvin.f_ref'), true));
  f.push(colSel('last4', t('csvin.f_last4'), true));
  if (cards.length > 1) f.push(sel('last4only', t('csvin.f_only'), opt('', t('csvin.all_rows'), c.last4) + cards.map(function (x) { return opt(x.last4, tn('csvin.card_rows', x.n, { last4: x.last4 }), c.last4); }).join('')));
  f.push(sel('card', t('csvin.f_card'), opt('', t('csvin.no_card'), c.cardId) + S.db.paymentMethods.map(function (p) { return opt(p.id, p.label || p.id, c.cardId); }).join('')));
  return '<div class="csv-grid">' + f.join('') + '</div>' + (m.mode === 'two' ? '<p class="muted csv-note">' + h(t('csvin.credit_hint')) + '</p>' : '');
}

function button(action, text, value = '', cls = 'btn') {
  return '<button type="button" class="' + cls + '" data-act="csv-' + action + '" data-v="' + h(value) + '">' + h(text) + '</button>';
}
function fileCurrency(prefix) {
  const cur = S.csvi.map.currency;
  return sel('currency', t('csvin.f_cur'), opt('', '—', cur) + currencyList(cur).map(x => opt(x, x, cur)).join(''), prefix);
}
function questions() {
  const c = S.csvi;
  if (!ready()) {
    const m = c.map, date = m.cols.date == null, amount = m.mode === 'two' ? 'debit' : 'amount';
    const missingBoth = date && (m.mode === 'one' ? m.cols.amount == null : m.cols.debit == null && m.cols.credit == null);
    const key = date ? 'date' : amount;
    return [{ title: t(missingBoth ? 'csvin.need_cols' : date ? 'add.dateColumn' : 'add.amountColumn'),
      controls: sel('col.' + key, t('csvin.f_' + key), colOptions(null, true), 'ask') + button('columns', t('add.columns')) }];
  }
  if (c.ambiguous) return [{ title: t('add.date', { date: c.ambiguous.text }),
    controls: button('date', t('csvin.df_dmy'), 'DD/MM/YYYY') + button('date', t('csvin.df_mdy'), 'MM/DD/YYYY') }];
  if (c.needsCurrency) return [{ title: t('add.currency'), controls: fileCurrency('ask') }];
  const qs = [];
  if (!c.res) return qs;
  if (!c.cardId && !c.cardAnswered && S.db.paymentMethods.length && (c.res.nNew || c.res.otherProfile)) {
    qs.push({ title: t('add.card'), controls: sel('card', t('col.card'), opt('', '—', '') +
      S.db.paymentMethods.map(p => opt(p.id, p.label || p.id, '')).join(''), 'ask') + button('card', t('add.leave')) });
  }
  // One answer covers every row held back for the same reason.
  for (const reason of ['other_profile', 'currency_mismatch']) {
    const held = c.res.reasons.filter(r => r.reason === reason);
    if (held.length && !c.dismissed.has(reason)) qs.push({ held });
  }
  for (const row of c.review) if (row.ask) qs.push({ row });
  return qs;
}
function questionBlock(qs) {
  if (!qs.length) return '';
  const { held, row } = qs[0];
  let { title, controls } = qs[0], detail = '';
  if (held) {
    const reason = held[0].reason;
    title = tn(reason === 'other_profile' ? 'add.copy' : 'add.mismatch', held.length);
    detail = held.slice(0, 5).map(reasonLine).join('') + (held.length > 5 ? '<p class="csv-note">' + h(t('add.held_more', { n: held.length - 5 })) + '</p>' : '');
    controls = button('dismiss', t('add.skip'), reason) + button('columns', t('add.columns'));
  }
  if (row) {
    const { tx, candidates } = row, one = candidates.length === 1;
    title = t(one ? 'add.same' : 'add.which', { merchant: tx.merchant || t('add.charge'), plan: planTitle(candidates[0].sub) });
    detail = '<b>' + h(fmtD(tx.txnAt) + ' · ' + fmtMoney(tx.original)) + '</b>';
    controls = candidates.map((x, i) => button('plan', one ? t('add.yes') : planTitle(x.sub), row.index + ':' + i)).join('') +
      button('plan', t('add.leave'), row.index + ':-1');
  }
  return blk(3, sectionHead('help', t('add.needs'), qs.length, '', null, null, 'up') +
    '<h3 id="csv-question" tabindex="-1">' + h(title) + '</h3>' + detail + '<div class="csv-actions">' + controls + '</div>', 'amber csv-question');
}
function reasonLine({ line, reason }) {
  const c = S.csvi, r = c.rows[line - 1] || [], cols = c.map.cols;
  const cells = [cols.date, cols.merchant, cols.amount ?? cols.debit, cols.currency].map(i => r[i]).filter(Boolean);
  return '<p class="csv-note">' + h('#' + line + ' · ' + cells.join(' · ').slice(0, 160) + ' · ' + t('add.reason.' + reason)) + '</p>';
}
function rowHtml(row, price) {
  const { tx, plan, index } = row;
  const k = price ? 'price' : 'row', checked = price ? row.update : row.selected;
  const amount = (tx.type === 'refund' ? '−' : '') + fmtMoney(tx.original);
  const link = plan && !price ? '<small>' + h(plan.name) + '</small>' : '';
  const label = price ? plan.name : tx.merchant || t('add.charge');
  return '<div class="csv-line"><label><input type="checkbox" data-csv="' + k + '" data-index="' + index + '" id="csv-' + k + index + '"' + (checked ? ' checked' : '') + '>' +
    '<span>' + h(label) + link + '</span><span class="num">' + h(price ? fmtMoney(row.price) + ' →' : fmtD(tx.txnAt)) + '</span><b class="num">' + h(amount) + '</b></label>' +
    (link ? button('plan', t('add.leave'), index + ':-1', 'btn quiet') : '') + '</div>';
}
function reviewBlock() {
  const c = S.csvi, r = c.res;
  let html = questionBlock(questions());
  if (!r || c.ambiguous) return html;
  const changes = c.review.filter(row => row.change);
  if (changes.length) html += blk(3, sectionHead('txns', t('add.changes'), changes.length) +
    changes.map(row => rowHtml(row, true)).join(''));
  if (c.review.length) html += blk(3, sectionHead('plus', t('add.new'), c.review.length) +
    c.review.slice(0, c.limit).map(row => rowHtml(row, false)).join('') +
    (c.review.length > c.limit ? button('more', t('add.more')) : ''));
  const skipped = r.skipped + r.otherCard;
  if (r.nDup + skipped) html += '<details class="blk" id="csv-already"><summary>' +
    sectionHead('layers', t('add.here'), r.nDup + skipped) + '</summary><p>' +
    h([r.nDup && tn('csvin.dup', r.nDup), skipped && t('csvin.n_skipped', { n: skipped })].filter(Boolean).join(' · ')) +
    '</p>' + r.reasons.map(reasonLine).join('') + '</details>';
  return html;
}
function dropArea() {
  return '<div class="csv-drop" id="csv-drop">' + ic('doc') + '<b>' + h(t('add.drop')) + '</b>' +
    '<button type="button" class="btn" id="csv-pick" data-act="csv-pick" autofocus>' + h(t('csvin.choose')) + '</button>' +
    '<p class="muted">' + h(t('add.private')) + '</p></div>';
}
function sourcePane() {
  const c = S.csvi;
  if (c.kind === 'image') return '<img class="csv-image" src="' + h(c.url) + '" alt="' + h(t('add.bill')) + '">';
  if (c.kind === 'pdf') return '<p>' + h(t('add.pdf')) + '</p>';
  if (!c.map) return '<pre class="csv-text">' + h(c.text.slice(0, 50000)) + '</pre>';
  const auto = c.map.mode === 'one' && c.map.sign === 'auto' && c.res?.sign;
  return (auto ? '<p class="csv-note">' + h(t(auto === 'debit-negative' ? 'csvin.read_neg' : 'csvin.read_pos')) + '</p>' : '') +
    '<label>' + h(t(c.profileId ? 'csvin.saved' : 'add.layout')) +
    '<input id="csv-profName" data-csv="profName" maxlength="40" autocomplete="off" value="' + h(c.profName) + '"></label>' +
    previewTable() + (c.cards.length > 1 ? '<p>' + h(c.last4 ? t('add.filtered', { card: c.last4 }) : t('csvin.warn_cards', { n: c.cards.length })) + '</p>' : '') +
    '<details id="csv-columns"><summary>' + h(t('add.columns')) + '</summary>' + mappingForm() + '</details>';
}
// An unpaid bill is kept as an invoice and never counted as money spent, so the reader says which one it is.
function billState(c) {
  const mark = key => c.read[key] ? '<small class="csv-read">' + h(t('add.read')) + '</small>' : '';
  return '<label>' + h(t('add.paid_q')) + '<select required name="billStatus"><option value="">—</option>' + ['paid', 'due'].map(v =>
    '<option value="' + v + '"' + (c.values.status === v ? ' selected' : '') + '>' + h(t('add.' + v)) + '</option>').join('') + '</select>' + mark('status') +
    '</label><label>' + h(t('add.number')) + '<input name="invoiceNo" maxlength="40" autocomplete="off" value="' + h(c.values.invoiceNo) + '">' + mark('invoiceNo') + '</label>';
}
function bodyHtml() {
  const c = S.csvi;
  if (!c.kind) return dropArea() + (c.err ? '' : '<p class="csv-intro">' + h(t('add.allowed')) + '</p>') +
    '<div class="csv-intro">' + button('manual', t('led.add')) + '</div>';
  const right = c.map ? reviewBlock() : blk(3, sectionHead('receipt', t('add.bill')) +
    '<p>' + h(t('add.required')) + '</p><div class="csv-grid">' + billFields(c.values, c.read) + billState(c) + '</div>');
  return g3(blk(1, dropArea() + sourcePane(), 'csv-source hero') +
    '<div class="s2 csv-review">' + right + '</div>', 'csv-panes');
}
function footHtml() {
  const c = S.csvi;
  const selected = c.review?.filter(r => r.selected) || [];
  const count = c.map ? selected.length + selected.filter(r => r.update).length : 1;
  const can = !c.busy && (c.uncertain || c.kind && count && (!c.map || !questions().length));
  const status = c.busy && c.progress ? t('csvin.progress', c.progress) : c.err || (c.res && !c.res.nNew ? t('csvin.nothing') : '');
  return '<span class="csv-status ' + (c.err ? 'csv-err' : 'muted') + '" role="status">' + h(status) + '</span><span class="sp"></span>' +
    '<button type="button" class="btn ghost" data-act="csv-close"' + (c.busy ? ' disabled' : '') + '>' + h(t('ed.cancel')) + '</button>' +
    (c.kind ? '<button type="button" class="btn pri" data-act="csv-go"' + (can ? '' : ' disabled') + '>' +
      h(c.uncertain ? t('add.retry') : tn('add.save', count)) + '</button>' : '');
}
function fileTitle() {
  const c = S.csvi;
  return h(c.map ? tn('csvin.file_rows', Math.max(0, c.rows.length - c.map.skipRows), { name: c.name }) : c.name);
}
export function csvModal() {
  if (!csvOpen()) return '';
  queueMicrotask(() => {
    const d = document.getElementById('csv-dialog');
    if (!d?.showModal || d.open || !csvOpen()) return;
    d.addEventListener('cancel', e => { e.preventDefault(); closeCsv(); });
    d.addEventListener('keydown', e => e.stopPropagation());
    d.addEventListener('click', e => { if (e.target === d) closeCsv(); });
    d.showModal();
  });
  return '<dialog class="modal csvm" id="csv-dialog" aria-labelledby="csv-h"><form id="csvform"><div class="drawer-h"><span class="sh-ic sc-data">' + ic('doc') +
    '</span><div><h2 id="csv-h">' + h(t('add.title')) + '</h2><div class="muted" id="csv-name">' + fileTitle() + '</div></div>' +
    '<button type="button" class="x" data-act="csv-close" aria-label="' + h(t('shell.close')) + '">×</button></div>' +
    '<div class="form csv-body" id="csv-body"' + (S.csvi.busy || S.csvi.uncertain ? ' inert' : '') + '>' + bodyHtml() +
    '</div><div class="modal-f" id="csv-foot">' + footHtml() + '</div><input type="file" id="csv-file" hidden data-csv="file"></form></dialog>';
}
function paint(advance = false) {
  const body = document.getElementById('csv-body'), foot = document.getElementById('csv-foot');
  if (!body || !foot) { render(); return; }
  const active = document.activeElement, columns = document.getElementById('csv-columns')?.open;
  const top = body.scrollTop, caret = active?.selectionStart;
  body.inert = !!(S.csvi.busy || S.csvi.uncertain);
  document.getElementById('csv-name').innerHTML = fileTitle();
  body.innerHTML = bodyHtml(); foot.innerHTML = footHtml();
  if (columns && !advance && S.csvi.map) document.getElementById('csv-columns').open = true;
  body.scrollTop = advance ? 0 : top;
  const focus = advance ? document.getElementById('csv-question') || body.querySelector('.csv-review input,.csv-review select') :
    active?.id && document.getElementById(active.id);
  if (focus) {
    focus.focus({ preventScroll: !advance });
    if (caret != null && focus.setSelectionRange) focus.setSelectionRange(caret, caret);
  } else if (!body.inert) document.getElementById('csv-pick')?.focus();
}

async function readFile(file) {
  const prev = S.csvi;
  if (!file || !csvOpen() || prev.busy || prev.uncertain) return;
  releaseImage();
  const c = S.csvi = emptyState(prev.trigger);
  c.busy = true; paint();
  try {
    if (file.size > MAX_BYTES) { c.err = t('add.size'); return; }
    const buf = await file.arrayBuffer();
    if (S.csvi !== c) return;
    const input = identifyInput(buf);
    if (!input) { c.err = t('add.allowed'); return; }
    if (input.kind === 'json') {
      S.csvi = null; S.modal = null;
      previewStacktally(file.name, input.data); return;
    }
    c.name = core.maskCardNumbers(file.name); c.kind = input.kind; c.text = input.text || '';
    if (c.kind === 'csv') {
      applyLayout(null);
      const p = await matchingLayout(profiles(), c.rows, c.map.delimiter);
      if (S.csvi !== c) return;
      if (p) applyLayout(p);
      recalc();
    } else {
      if (input.mime) c.url = URL.createObjectURL(new Blob([buf], { type: input.mime }));
      c.read = billValues(c.text, S.db);
      const { amount, currency, ...fields } = c.read;
      c.values = { ...fields, original: { amount, currency } };
    }
  } catch {
    c.kind = ''; c.err = t('add.allowed');
  } finally {
    if (S.csvi === c) { c.busy = false; paint(true); }
  }
}
function setChoice(index, change) {
  const c = S.csvi, row = c.review[index];
  // A display-name edit must not change the import keys underneath reviewed rows.
  c.id = currentId();
  c.choices.set(row.key, { ...c.choices.get(row.key), ...change });
  c.review[index] = reviewChoice(row, c.choices.get(row.key));
}
export function csvAct(act, el) {
  if (act === 'csv-open') { openCsv(el); return true; }
  if (!csvOpen() || !act?.startsWith('csv-')) return false;
  const c = S.csvi, value = el?.dataset.v;
  if (c.busy) return true;
  if (act === 'csv-close') { closeCsv(); return true; }
  if (act === 'csv-go') {
    if (c.map) csvImport().catch(() => {
      c.busy = false; c.err = t('csvin.failed'); paint();
    });
    else if (c.kind) saveBill();
    return true;
  }
  if (c.uncertain) return true;
  if (act === 'csv-manual') { S.csvi = null; S.modal = { c: 'transactions', preset: {} }; render(); }
  if (act === 'csv-pick') { const inp = document.getElementById('csv-file'); inp.value = ''; inp.click(); }
  if (act === 'csv-columns') {
    const details = document.getElementById('csv-columns');
    details.open = true; details.querySelector('summary').focus(); details.scrollIntoView({ block: 'nearest' });
  }
  if (act === 'csv-more') { c.limit += 50; paint(); document.getElementById('csv-row' + (c.limit - 50))?.focus(); }
  if (act === 'csv-date') { c.dateAnswered = true; c.map.dateFormat = value; recalc(); paint(true); }
  if (act === 'csv-card') { c.cardAnswered = true; paint(true); }
  if (act === 'csv-dismiss') { c.dismissed.add(value); paint(true); }
  if (act === 'csv-plan') {
    const [index, i] = value.split(':');
    setChoice(index, { plan: c.review[index].candidates[i]?.sub.id || '', price: null });
    paint(true);
  }
  return true;
}
export function csvField(e) {
  const el = e.target, k = el.dataset?.csv;
  if (!csvOpen()) return false;
  const c = S.csvi, m = c.map;
  if (k === 'file') { if (e.type === 'change') readFile(el.files?.[0]); return true; }
  if (c.busy || c.uncertain) return true;
  if (!m && c.values && el.name) {
    const [key, part] = el.name.split('.');
    if (part) c.values[key][part] = el.value; else c.values[key] = el.value;
    delete c.read[part || key];
    el.closest('label')?.querySelector('.csv-read')?.remove();
    return true;
  }
  if (!k || !m) return false;
  if (k === 'profName') {
    const before = currentId();
    c.named = true; c.profName = el.value;
    if (currentId() !== before) { recalc(); paint(); }
    return true;
  }
  if (e.type === 'input') return true;
  if (k === 'row' || k === 'price') {
    const row = c.review[el.dataset.index];
    if (k === 'price' && el.checked) {
      for (const other of c.review) if (other.update && other.plan.id === row.plan.id) setChoice(other.index, { price: null });
    }
    setChoice(row.index, k === 'row' ? { skip: !el.checked, price: null } : { price: el.checked ? row.plan.id : null });
    paint(); return true;
  }
  if (k === 'profile') applyLayout(profiles().find(x => x.id === el.value));
  else if (k === 'delimiter') {
    c.map = guessMapping(c.text, { delimiter: el.value, dateFallback: m.dateFormat, dateKeep: true });
    c.dateAnswered = false; reparse(); guessCard();
  } else if (k === 'skipRows') { m.skipRows = Math.max(0, Math.min(50, Math.floor(+el.value || 0))); guessCard(); }
  else if (k === 'card') { c.cardId = el.value; c.cardAnswered = true; nameLayout(); }
  else if (k === 'last4only') {
    c.last4 = el.value;
    const hits = S.db.paymentMethods.filter(p => el.value && p.last4 === el.value);
    c.cardId = hits.length === 1 ? hits[0].id : ''; c.cardAnswered = false; nameLayout();
  } else if (k.startsWith('col.')) {
    m.cols[k.slice(4)] = el.value === '' ? null : +el.value;
    if (k === 'col.last4') guessCard();
    if (k === 'col.date') c.dateAnswered = false;
  } else {
    m[k] = el.value;
    if (k === 'dateFormat') c.dateAnswered = true;
  }
  for (const [key, choice] of c.choices) {
    // Layout, column or card changes can alter a proposed match. Never revive an excluded charge.
    if (choice.skip) c.choices.set(key, { skip: true }); else c.choices.delete(key);
  }
  c.dismissed.clear(); c.err = null;
  recalc(); paint(el.id?.startsWith('ask-')); return true;
}
$app.addEventListener('paste', e => {
  if (!csvOpen() || e.target.closest('input,textarea,select') || !e.clipboardData) return;
  const data = e.clipboardData, text = data.getData('text/plain');
  e.preventDefault();
  readFile(text ? new File([text], t('add.paste')) : data.files[0]);
});
$app.addEventListener('dragover', e => {
  if (!csvOpen()) return;
  e.preventDefault(); document.getElementById('csv-drop')?.classList.add('on');
});
$app.addEventListener('dragleave', () => document.getElementById('csv-drop')?.classList.remove('on'));
$app.addEventListener('drop', e => {
  if (!csvOpen() || !e.dataTransfer) return;
  e.preventDefault(); document.getElementById('csv-drop')?.classList.remove('on');
  readFile(e.dataTransfer.files[0]);
});

// A blank card in this dialog is an explicit choice. matchOps normally inherits the plan's card.
function confirmedMatch(db, id, plan, card) {
  const match = core.matchOps(db, id, plan, { ev: 'ev_ui_manual', note: t('ev.note_match') });
  if (!card) {
    for (const op of match.ops) {
      if (op.c === 'transactions' && op.id === id && op.set) delete op.set.paymentMethodId;
    }
  }
  return match.ops;
}
// The same bill: one number, one seller and one amount. Without a number two equal bills stay two, and the ledger asks about them.
function sameBill(bill) {
  if (!bill.number) return () => false;
  const plan = id => S.db.subscriptions.find(s => s.id === id)?.providerId;
  const seller = r => r.providerId || plan(r.subscriptionId) || '', name = v => String(v || '').trim().toLowerCase();
  const known = id => name(S.db.providers.find(p => p.id === id)?.name);
  return r => {
    const total = r.total || r.original, a = seller(r), b = seller(bill);
    return String(r.number ?? r.invoiceNo ?? '').trim() === bill.number && total?.amount === bill.total.amount && total.currency === bill.total.currency &&
      (a && b ? a === b : (known(a) || name(r.merchant || r.plan)) === (known(b) || name(bill.merchant)));
  };
}
function saveBill() {
  const c = S.csvi, form = document.getElementById('csvform');
  if (!form.reportValidity()) return;
  if (S.saving || S.mode !== 'rw') { c.err = t('bk.pending'); paint(); return; }
  const set = readForm(form, 'transactions', null, true), data = new FormData(form);
  const status = data.get('billStatus'), number = String(data.get('invoiceNo') || '').trim();
  if (!set.txnAt || set.original?.amount == null || !set.original.currency || !['paid', 'due'].includes(status)) { c.err = t('add.required'); paint(); return; }
  const same = sameBill({ ...set, number, total: set.original }), waiting = S.db.invoices.find(same);
  if (S.db.transactions.some(same) || (waiting && (status === 'due' || waiting.status !== 'due'))) { c.err = t('add.bill_here', { number }); paint(); return; }
  const ev = newId('evidence', { name: c.name });
  const ops = [{ op: 'upsert', c: 'evidence', id: ev, set: { type: c.kind === 'email' ? 'email' : 'invoice',
    ref: 'imports/' + c.name, capturedAt: core.dayKey(now()) } }];
  if (status === 'due') {
    const seller = String(set.merchant || '').trim().toLowerCase();
    const invoice = { date: set.txnAt, total: set.original, status, number, plan: set.merchant, subscriptionId: set.subscriptionId, paymentMethodId: set.paymentMethodId,
      providerId: S.db.subscriptions.find(s => s.id === set.subscriptionId)?.providerId || (seller && S.db.providers.find(p => p.name?.trim().toLowerCase() === seller)?.id) };
    for (const key of Object.keys(invoice)) if (!invoice[key]) delete invoice[key];
    ops.push(editorOp('invoices', newId('invoices', invoice), invoice, false, ev));
  } else {
    const plan = set.subscriptionId;
    delete set.subscriptionId;
    set.type = 'charge';
    if (number) set.invoiceNo = number;
    const id = newId('transactions', set);
    ops.push(editorOp('transactions', id, set, false, ev));
    if (plan) ops.push(...confirmedMatch(core.applyOps(S.db, ops, 'ui').db, id, plan, set.paymentMethodId));
    if (waiting) ops.push(editorOp('invoices', waiting.id, { status: 'paid', transactionId: id }, true, ev)); // the bill that was waiting is the one just paid
  }
  const validation = core.validate(core.applyOps(S.db, uiEvidence().concat(ops), 'ui').db);
  if (!validation.ok) { c.err = errText(validation.errors[0]); paint(); return; }
  if (undoable(ops, status === 'due' ? t('add.saved_due') : tn('ev.csv_done', 1))) closeCsv();
}

// Keep a transaction, its match and the optional price update together, even at a batch boundary.
// matchOps needs the plan and its previous cycles, including those just confirmed in this file.
function rowGroups(rows) {
  const states = new Map();
  return rows.map(row => {
    const group = [row.op], plan = row.plan;
    if (!plan) return group;
    let db = states.get(plan.id);
    if (!db) {
      db = core.emptyDb();
      db.subscriptions = [plan];
      db.transactions = S.db.transactions.filter(tx => tx.cycleKey?.startsWith(plan.id + '@'));
    }
    db = core.applyOps(db, group, 'ui').db;
    // File evidence belongs to the new charge. Plan edits keep the manual source across Undo.
    const match = confirmedMatch(db, row.op.id, plan.id, row.tx.paymentMethodId);
    group.push(...match);
    if (row.update) {
      const field = plan.expectedRenewal ? 'expectedRenewal' : 'price';
      group.push(editorOp('subscriptions', plan.id, { [field]: row.tx.original }, true));
    }
    db = core.applyOps(db, match, 'ui').db;
    db.audit = [];
    db.transactions = db.transactions.filter(tx => tx.cycleKey);
    states.set(plan.id, db);
    return group;
  });
}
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
  recalc();
  const rows = c.review.filter(row => row.selected);
  if (!rows.length || questions().length) { paint(); return; }
  var prof = profileNow(), date = core.isoVN(now()).slice(0, 10), evId = evIdNow();
  if (!c.profName.trim()) { c.err = t('csvin.err_name'); paint(); var nm = document.getElementById('csv-profName'); if (nm) nm.focus(); return; }
  const manual = uiEvidence();
  var first = manual.concat([{ op: 'upsert', c: 'evidence', id: evId, set: { type: 'csv', ref: 'imports/' + c.name, capturedAt: date, note: 'CSV ' + (prof.bank || prof.id) } }]);
  c.busy = true;
  if (prof.skipRows) prof.headerKey = await layoutKey(c.rows[prof.skipRows - 1]);
  first.push({ op: 'setting', key: 'csvProfiles', value: mergeProfile(profiles(), prof), note: t('csvin.note_profile') });
  const parts = batches(rowGroups(rows), BATCH_BYTES, BATCH_OPS);
  const total = rows.length, keys = rows.map(row => row.tx.importKey);
  let done = 0, back = null;
  c.id = prof.id;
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
    var ops = (i === 0 ? first : []).concat(parts[i].flat());
    // invertOps replays each operation against a copy. Limit it to small, single-batch saves.
    if (ops.length <= 100 && parts.length === 1 && !c.inFlight) back = core.invertOps(S.db, ops.slice(manual.length));
    var validation = core.validate(core.applyOps(S.db, ops, 'ui').db);
    if (!validation.ok) {
      if (i) { reconcile(); recalc(); }
      c.err = (i ? c.err + ' ' : '') + errText(validation.errors[0]);
      c.busy = false; paint(); return;
    }
    c.inFlight = parts[i].map(group => group[0].set.importKey);
    try { await csvSnapshot(ops); }
    catch {
      c.uncertain = true;
      try { await csvSnapshot(); c.uncertain = false; } catch { /* Retry reads the server before sending more rows. */ }
      reconcile(); c.busy = false; recalc(); paint(); return;
    }
    done += parts[i].length; c.progress = { done: done, total: total }; paint();
  }
  const msg = tn('ev.csv_done', reconcile()) + ' · ' + t('csvin.profile_saved', { name: prof.bank });
  c.busy = false; closeCsv();
  if (back) offerUndo(back, msg); else toast(msg);
}
