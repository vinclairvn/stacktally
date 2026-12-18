import { fieldOf, fieldsOf, flabel, groupsOf, restOf } from './drawer.js';
import { errText } from './lib/i18n.js';
import { cardFace } from './lib/cardface.js';
import { h, sectionHead } from './lib/dom.js';
import { L, coll1, lcodes, t } from './lib/i18n.js';
import { reportCurrency, slug } from './lib/format.js';
import { get, label } from './lib/records.js';
import { COMMON_CURRENCIES } from './lib/setup.js';
import { networkLogo } from './lib/logos.js';
import { logoFor } from './lib/templates.js';
import { tracking } from './lib/tracking.js';
import { templateNames } from './lib/templates.js';
import { COLL_NAME, S } from './state.js';

// ---------- editor modal ----------
export var NEW_PROV = '+new';
// the currency list of a money field: the stored one first, then the report currency, the common ones, and the rest of the rate table; no repeats
export function currencyList(stored) {
  var out = [];
  [stored, reportCurrency()].concat(COMMON_CURRENCIES, core.fxCurrencies(S.db)).forEach(function (cu) { if (typeof cu === 'string' && cu && out.indexOf(cu) < 0) out.push(cu); });
  return out;
}
// the providers a domain's registrar select offers: registrars and hosting companies (the one already chosen stays, whatever its kind)
var REGISTRAR_KINDS = ['registrar', 'hosting'];
export function providerChoices(c, k, selected) {
  var all = S.db.providers; if (!(c === 'domains' && k === 'registrarId')) return all;
  return all.filter(function (p) { return REGISTRAR_KINDS.indexOf(p.kind) >= 0 || p.id === selected; });
}
// "VND charged" and "Bank fees (VND)" only matter when the report currency is VND or the record already has them
export function fieldShown(c, k, r) {
  if (c === 'transactions' && (k === 'chargedVND' || k === 'fees')) return reportCurrency() === 'VND' || (!!r && r[k] != null);
  return true;
}
// required fields: the core's list, plus the one the editor itself needs (an observation needs a reset day)
var UI_REQ = { usageObs: ['resetWeekday'] };
function reqList(c) { return (core.SPEC[c].req || []).concat(UI_REQ[c] || []); }
function isReq(c, k) { return reqList(c).indexOf(k) >= 0; }
// the name of the control that holds field f (a money field is typed into "<field>.amount")
function ctlName(f) { return f[1] === 'money' ? f[0] + '.amount' : f[0]; }
export function editorOp(c, id, set, editing, ev = 'ev_ui_manual') {
  var fs = Object.fromEntries(Object.keys(set).map(k => [k, 'verified']));
  return { op: 'upsert', c, id, set, ev, fieldStatus: c === 'evidence' ? undefined : fs,
    status: editing ? undefined : 'verified', note: t(editing ? 'ev.note_edit' : 'ev.note_add') };
}
export function billFields(values, read) {
  return ['subscriptionId', 'txnAt', 'original', 'paymentMethodId', 'merchant'].map(k =>
    inputOf('transactions', fieldOf('transactions', k), values, read)).join('');
}
function inputOf(c, f, r, read) {
  var k = f[0], v = r[k], ty = f[1], full = ty === 'textarea' || ty === 'refs' || ty === 'list' ? ' full' : '', inp;
  var req = isReq(c, k), ra = req ? ' aria-required="true"' : '', star = req ? '<span class="req" aria-hidden="true"> *</span>' : '', lab = req ? '<span>' + h(flabel(c, k)) + star + '</span>' : h(flabel(c, k));
  const mark = key => read?.[key] != null ? '<small class="csv-read">' + h(t('add.read')) + '</small>' : '';
  if (read && k === 'original') {
    return '<label>' + h(t('col.amount')) + '<input required name="original.amount" type="number" min="0" step="any" value="' + h(v?.amount) + '">' + mark('amount') +
      '</label><label>' + h(t('csv.currency')) + '<select required name="original.currency"><option value="">—</option>' +
      currencyList(v?.currency).map(cu => '<option' + (v?.currency === cu ? ' selected' : '') + '>' + h(cu) + '</option>').join('') + '</select>' + mark('currency') + '</label>';
  }
  if (read && k === 'txnAt') ra = ' required';
  if (ty === 'enum' && c === 'paymentMethods' && k === 'network') return '<div class="fld"><span class="fl" id="ed-net-l">' + h(flabel(c, k)) + '</span><div class="netpick" role="radiogroup" aria-labelledby="ed-net-l">' + lcodes('net').map(function (x) { return '<label><input type="radio" name="' + k + '" value="' + h(x) + '"' + (String(v) === x ? ' checked' : '') + '>' + networkLogo(x) + '<span>' + h(L.net[x]) + '</span></label>'; }).join('') + '</div></div>';
  if (ty === 'enum') inp = '<select name="' + k + '"' + ra + (c === 'subscriptions' && k === 'status' ? ' data-trialsel="1"' : '') + '><option value="">—</option>' + lcodes(f[2]).map(function (x) { return '<option value="' + h(x) + '"' + (String(v) === x ? ' selected' : '') + '>' + h(L[f[2]][x]) + '</option>'; }).join('') + '</select>';
  else if (ty === 'ref') {
    var isProv = f[2] === 'providers', list = isProv ? providerChoices(c, k, v) : S.db[f[2]], newSel = isProv && v === NEW_PROV, noProv = newSel || (isProv && !v && !list.length), dkind = c === 'domains' && k === 'registrarId' ? 'registrar' : 'other';
    inp = '<select name="' + k + '"' + (isProv ? ' data-newprov="1"' : '') + ra + '><option value="">—</option>' + list.map(function (x) { return '<option value="' + h(x.id) + '"' + (v === x.id ? ' selected' : '') + '>' + h(label(f[2], x)) + '</option>'; }).join('') + (isProv ? '<option value="' + NEW_PROV + '"' + (noProv ? ' selected' : '') + '>' + h(t('ed.new_provider')) + '</option>' : '') + '</select>';
    if (isProv) return '<label class="' + full + '">' + lab + inp + '</label><div class="fg" data-newprov-box="' + k + '" style="grid-column:1/-1;display:' + (noProv ? 'grid' : 'none') + '"><label>' + h(t('ed.prov_name')) + '<input name="' + k + '.newname" list="tpl-names" autocomplete="off" aria-required="true" value="' + h(newSel ? r.newProvName : '') + '"></label><label>' + h(t('ed.prov_kind')) + '<select name="' + k + '.newkind">' + lcodes('kind').map(function (x) { return '<option value="' + h(x) + '"' + (x === (newSel && r.newProvKind || dkind) ? ' selected' : '') + '>' + h(L.kind[x]) + '</option>'; }).join('') + '</select></label></div>';
  }
  else if (ty === 'refs') inp = '<div class="checks">' + (S.db[f[2]].length ? S.db[f[2]].map(function (x) { return '<span><input type="checkbox" name="' + k + '" value="' + h(x.id) + '"' + ((v || []).indexOf(x.id) >= 0 ? ' checked' : '') + '>' + h(label(f[2], x)) + '</span>'; }).join('') : '<span class="muted">' + h(t('ed.none_yet', { what: COLL_NAME[f[2]].toLowerCase() })) + '</span>') + '</div>';
  else if (ty === 'cgroup') inp = '<select name="' + k + '"><option value="">—</option>' + tracking().custom.map(function (x) { return '<option value="' + h(x.id) + '"' + (v === x.id ? ' selected' : '') + '>' + h(x.name) + '</option>'; }).join('') + '</select>';
  else if (ty === 'check') return '<label class="chk full"><input type="checkbox" name="' + k + '" value="1"' + (v === true ? ' checked' : '') + '><span>' + h(flabel(c, k)) + '<small>' + h(t('ed.varies_hint')) + '</small></span></label>';
  else if (ty === 'money') inp = '<div class="money"><input name="' + k + '.amount" type="number" step="0.01"' + ra + ' value="' + h(v ? v.amount : '') + '"><select name="' + k + '.currency">' + currencyList(v && v.currency).map(function (cu) { return '<option' + ((v && v.currency ? v.currency : reportCurrency()) === cu ? ' selected' : '') + '>' + h(cu) + '</option>'; }).join('') + '</select></div>';
  else if (ty === 'textarea') inp = '<textarea name="' + k + '">' + h(v) + '</textarea>';
  else if (ty === 'bool') inp = '<select name="' + k + '"><option value="">—</option><option value="1"' + (v === true ? ' selected' : '') + '>' + t('yes') + '</option><option value="0"' + (v === false ? ' selected' : '') + '>' + t('no') + '</option></select>';
  else if (ty === 'date') inp = '<input type="date" name="' + k + '"' + ra + ' value="' + h(v ? core.isoVN(core.parseT(v)).slice(0, 10) : '') + '">';
  else if (ty === 'datetime') inp = '<input type="datetime-local" name="' + k + '"' + ra + ' value="' + h(v ? core.isoVN(core.parseT(v)).slice(0, 16) : '') + '">';
  else if (ty === 'list') inp = '<input name="' + k + '" value="' + h((v || []).join(', ')) + '">';
  else inp = '<input name="' + k + '" type="' + (ty === 'number' ? 'number' : 'text') + '"' + ra + (ty === 'number' ? ' step="any"' : '') + (c === 'subscriptions' && k === 'name' ? ' list="tpl-names" autocomplete="off"' : '') + ' value="' + h(v) + '">';
  // the trial end date is asked only while the plan is a trial (the status select shows and hides it, see ui/events.js)
  if (c === 'subscriptions' && k === 'trialEndsAt') return '<label class="' + full + '" data-trial-box="1"' + (r.status === 'trial' ? '' : ' style="display:none"') + '>' + lab + inp + '</label>';
  return '<label class="' + full + '">' + lab + inp + mark(k) + '</label>';
}
export function editor() {
  var m = S.modal; if (!m) return '';
  if (m.kind === 'conflict') return conflictModal(m);
  if (m.kind === 'csv') return ''; // the CSV import dialog is drawn by ui/csvimport.js
  var c = m.c, r = m.id ? get(c, m.id) : (m.preset || {});
  // a payment card is filled in on a picture of the card; the fields that are not printed on one follow below
  var face = c === 'paymentMethods', onFace = face ? ['label', 'network', 'last4', 'expMonth', 'expYear'] : [];
  var secs = face ? '<div class="pc-edit">' + cardFace(r, function (k) { return 'name="' + k + '"' + (isReq(c, k) ? ' aria-required="true"' : ''); }) + inputOf(c, fieldOf(c, 'network'), r) + '</div>' : '';
  secs += groupsOf(c).map(function (g) { var fs = g[3].filter(function (k) { return onFace.indexOf(k) < 0; }).map(function (k) { return fieldOf(c, k); }).filter(function (f) { return f && !(f[1] === 'cgroup' && !tracking().custom.length) && fieldShown(c, f[0], r); }); return fs.length ? '<div class="dsec">' + sectionHead(g[1], t(g[0]), null, '', null, null, g[2]) + '<div class="fg">' + fs.map(function (f) { return inputOf(c, f, r); }).join('') + '</div></div>' : ''; }).join('');
  var rest = restOf(c).filter(function (f) { return fieldShown(c, f[0], r); });
  if (rest.length) secs += '<details class="dsec"><summary>' + sectionHead('settings', t('dr.advanced'), null, '', null, null, 'data') + '</summary><div class="fg">' + rest.map(function (f) { return inputOf(c, f, r); }).join('') + '</div></details>';
  return '<div class="scrim modal-scrim" data-act="mclose"></div><form class="modal" id="edform"><div class="drawer-h"><h2>' + h(t(m.id ? 'ed.edit' : 'ed.add', { what: coll1(m.host ? 'hostings' : c) })) + '</h2><button type="button" class="x" data-act="mclose" aria-label="' + h(t('shell.close')) + '">×</button></div><div class="form">' + secs + '</div>' + (c === 'subscriptions' ? '<datalist id="tpl-names">' + templateNames(function (x) { return x.name || t(x.nameKey); }).map(function (n) { return '<option value="' + h(n) + '"></option>'; }).join('') + '</datalist>' : '') + '<div class="modal-f"><span class="muted" style="font-size:13px">' + (reqList(c).some(function (k) { return fieldOf(c, k); }) ? '<span class="req" aria-hidden="true">*</span> ' + t('ed.req_note') + ' ' : '') + t('ed.note') + '</span><span class="sp"></span><button type="button" class="btn ghost" data-act="mclose">' + t('ed.cancel') + '</button><button class="btn pri">' + t('shell.save') + '</button></div></form>';
}
export function readForm(form, c, old, partial = false) {
  var set = {}, fd = new FormData(form);
  fieldsOf(c).forEach(function (f) {
    var k = f[0], ty = f[1], v;
    if (partial && !fd.has(ctlName(f))) return;
    if (ty === 'refs') v = fd.getAll(k);
    else if (ty === 'money') { var a = fd.get(k + '.amount'); v = a === '' || a == null ? null : { amount: Number(a), currency: fd.get(k + '.currency') }; }
    else if (ty === 'bool') { v = fd.get(k); v = v === '' ? null : v === '1'; }
    else if (ty === 'check') { v = fd.get(k) === '1' ? true : null; }
    else if (ty === 'number') { v = fd.get(k); v = v === '' ? null : Number(v); if (k === 'expYear' && v && v < 100) v += 2000; }
    else if (ty === 'list') { v = String(fd.get(k) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
    else if (ty === 'datetime') { v = fd.get(k); v = v ? v + ':00' + core.tzStr() : null; }
    else if (ty === 'enum' && c === 'usageObs' && k === 'resetWeekday') { v = fd.get(k); v = v === '' ? null : Number(v); }
    else { v = fd.get(k); v = v === '' ? null : v; }
    if (k === 'last4' && v != null) v = String(v);
    var ov = old ? old[k] : undefined;
    if (ty === 'money' && ov && v && Number(ov.amount) === v.amount && ov.currency === v.currency) return; // untouched: leave it out of the upsert
    var nil = function (x) { return x === undefined || (Array.isArray(x) && !x.length) ? null : x; }; // nothing stored and an empty list are the same
    if (JSON.stringify(nil(ov)) !== JSON.stringify(nil(v))) set[k] = v;
  });
  return set;
}
// ---------- inline errors: under the field, in plain words; no native alert in the add/edit flow ----------
// The required fields that end up empty: set = what the form changed, old = the stored record (null when adding).
// Returns [{ name, msg }] where name is the control.
export function missingFields(c, set, old) {
  var out = [];
  reqList(c).forEach(function (k) {
    var f = fieldOf(c, k); if (!f) return;
    var v = k in set ? set[k] : (old ? old[k] : null);
    if (v == null || v === '') out.push({ name: ctlName(f), msg: t(f[1] === 'ref' || f[1] === 'enum' ? 'ed.err_pick' : 'ed.err_fill') });
  });
  return out;
}
// "+ New provider…" chosen with no name typed
export function missingProviderNames(set, fd) {
  var out = [];
  Object.keys(set).forEach(function (k) { if (set[k] === NEW_PROV && !String(fd.get(k + '.newname') || '').trim()) out.push({ name: k + '.newname', msg: t('ed.need_prov') }); });
  return out;
}
// validate() issues of the core -> errors under the control of the field they name, the rest as general lines
export function issueErrors(issues) {
  return (issues || []).map(function (e) {
    var fld = e.params && e.params.field;
    if (e.code === 'missing_field') return { name: fld, alt: fld + '.amount', msg: t('ed.err_fill') };
    return { name: fld || null, alt: fld ? fld + '.amount' : null, msg: errText({ code: e.code, params: e.params }) };
  });
}
function errId(name) { return 'fe-' + String(name).replace(/[^w-]/g, '_'); }
export function clearError(el) {
  if (!el || !el.getAttribute || el.getAttribute('aria-invalid') !== 'true' || !el.closest('#edform')) return false;
  el.removeAttribute('aria-invalid'); el.removeAttribute('aria-describedby');
  var lab = el.closest('label'), e = lab && lab.querySelector('.ferr'); if (e) e.remove();
  return true;
}
// put the errors on the form (no re-render: what was typed stays). An error with no control goes in a line above the buttons.
export function showErrors(form, errs) {
  form.querySelectorAll('.ferr, .form-err').forEach(function (n) { n.remove(); });
  form.querySelectorAll('[aria-invalid]').forEach(function (n) { n.removeAttribute('aria-invalid'); n.removeAttribute('aria-describedby'); });
  var general = [], first = null;
  errs.forEach(function (e) {
    var ctl = e.name && (form.querySelector('[name="' + e.name + '"]') || (e.alt && form.querySelector('[name="' + e.alt + '"]'))), lab = ctl && ctl.closest('label');
    if (!ctl || !lab) { general.push(e.msg); return; }
    if (lab.querySelector('.ferr')) return;
    var id = errId(ctl.name), p = document.createElement('small'); p.className = 'ferr'; p.id = id; p.setAttribute('role', 'alert'); p.textContent = e.msg; lab.appendChild(p);
    ctl.setAttribute('aria-invalid', 'true'); ctl.setAttribute('aria-describedby', id);
    var d = ctl.closest('details'); if (d) d.open = true;
    if (!first) first = ctl;
  });
  if (general.length) {
    var g = document.createElement('div'); g.className = 'form-err'; g.setAttribute('role', 'alert'); g.textContent = t('ed.err_general') + ' ' + general.join(' '); form.insertBefore(g, form.querySelector('.modal-f'));
    if (!first) first = g;
  }
  if (first && first.focus) first.focus();
  if (first && first.scrollIntoView) first.scrollIntoView({ block: 'center' });
}
// "+ New provider…" chosen in a provider select: the upsert of that provider (new id, unique) goes in front, and the field of `set` points to it.
// fd = the form data; a chosen "new" with no name is `bad`. Returns { ops, bad }.
export function newProviders(set, fd, note) {
  var ops = [], bad = false;
  Object.keys(set).forEach(function (k) {
    if (set[k] !== NEW_PROV) return;
    var nm = String(fd.get(k + '.newname') || '').trim(); if (!nm) { bad = true; return; }
    var pset = { name: nm, kind: fd.get(k + '.newkind') || 'other' }, brand = logoFor(nm), pid = newId('providers', pset), base = pid, n = 2;
    if (brand) pset.logo = brand;
    while (ops.some(function (o) { return o.id === pid; })) pid = base + '_' + n++;
    ops.push({ op: 'upsert', c: 'providers', id: pid, set: pset, ev: 'ev_ui_manual', fieldStatus: { name: 'verified', kind: 'verified' }, status: 'verified', note: note });
    set[k] = pid;
  });
  return { ops: ops, bad: bad };
}
export function newId(c, set) { var base = core.SPEC[c].prefix + '_' + slug(set.name || set.address || set.handle || set.label || set.merchant || set.date || (set.accountId ? set.accountId.replace(/^acct_/, '') + '_' + String(set.observedAt || '').slice(0, 10) : '')), id = base, n = 2; while (get(c, id)) id = base + '_' + n++; return id; }
// a conflict on a whole record carries codes (field '(delete)' / '(record)'; theirs 'edited' / 'deleted'; mine 'edit' / 'delete')
function cfField(c) { return c.field === '(delete)' ? t('cf.f_delete') : c.field === '(record)' ? t('cf.f_record') : c.field || c.key; }
function cfVal(c, v) { return typeof v === 'string' && (c.field || '').charAt(0) === '(' ? t('cf.v.' + v) : JSON.stringify(v); }
function conflictModal(m) {
  return '<div class="scrim modal-scrim"></div><form class="modal" id="cfform"><div class="drawer-h"><div><h2>' + t('cf.title') + '</h2><p class="muted" style="margin:4px 0 0">' + t('cf.sub') + '</p></div></div><div class="form" style="display:block"><table class="t conflict"><thead><tr><th>' + t('cf.h_record') + '</th><th>' + t('cf.h_field') + '</th><th>' + t('cf.h_theirs') + '</th><th>' + t('cf.h_mine') + '</th><th>' + t('cf.h_keep') + '</th></tr></thead><tbody>' + m.conflicts.map(function (c, i) {
    return '<tr><td>' + h(c.c ? label(c.c, get(c.c, c.id) || { id: c.id }) : t('nav.settings')) + '</td><td>' + h(cfField(c)) + '</td><td>' + h(cfVal(c, c.theirs)) + '</td><td>' + h(cfVal(c, c.mine)) + '</td><td><select name="c' + i + '"><option value="mine">' + t('cf.mine') + '</option><option value="theirs">' + t('cf.theirs') + '</option></select></td></tr>';
  }).join('') + '</tbody></table></div><div class="modal-f"><span class="sp"></span><button class="btn pri">' + t('shell.merge') + '</button></div></form>';
}
