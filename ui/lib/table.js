import { commit, uiEvidence } from './api.js';
import { h, ic, toast } from './dom.js';
import { now } from './format.js';
import { t as tr, tn } from './i18n.js';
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
// sp: {key, cls, rows, cols:[{k,h (a text key),cls,sort(r),cell(r)}], id(r), open(r), text(r), rowCls(r), group(r)->{k,html}, total(rows)->html, csv: view|null, csvRow(r), pick: bool, bulk: [html], empty}
export function tbl(sp) {
  var st = tbState(sp.key), rows = sp.rows;
  if (st.q) { var q = st.q.toLowerCase(); rows = rows.filter(function (r) { return sp.text(r).toLowerCase().indexOf(q) >= 0; }); }
  var col = st.sort && sp.cols.find(function (c) { return c.k === st.sort && c.sort; });
  if (col) rows = rows.slice().sort(function (a, b) { var x = col.sort(a), y = col.sort(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * st.dir; });
  S.tbls[sp.key] = { rows: rows, sp: sp };
  var pk = S.picked[sp.key] || {}, ids = rows.map(sp.id), nPick = ids.filter(function (i) { return pk[i]; }).length, ncol = sp.cols.length + (sp.pick ? 1 : 0);
  var head = (sp.pick ? '<th class="ck"><input type="checkbox" data-act="pickall" data-t="' + sp.key + '"' + (nPick && nPick === ids.length ? ' checked' : '') + ' aria-label="' + h(tr('tb.pick_all')) + '"></th>' : '') + sp.cols.map(function (c) {
    var on = col && col.k === c.k;
    return '<th class="' + (c.cls || '') + (c.sort ? ' srt' : '') + (on ? ' on' : '') + '"' + (c.sort ? ' data-act="sort" data-t="' + sp.key + '" data-k="' + c.k + '" title="' + h(tr('tb.sort')) + '"' : '') + '>' + (c.h && HEAD_IC[c.h] ? ic(HEAD_IC[c.h]) : '') + h(tr(c.h, c.hp)) + (c.hs ? '<small>' + h(tr(c.hs)) + '</small>' : '') + (c.sort ? '<span class="ar">' + (on ? (st.dir > 0 ? '▲' : '▼') : '↕') + '</span>' : '') + '</th>';
  }).join('');
  var body = '', lastG = null;
  rows.forEach(function (r) {
    if (sp.group && !col) { var g = sp.group(r); if (g.k !== lastG) { lastG = g.k; body += '<tr class="grp"><td colspan="' + ncol + '">' + g.html + '</td></tr>'; } }
    var id = sp.id(r);
    body += '<tr' + (sp.open ? ' data-open="' + h(sp.open(r)) + '"' : '') + ' class="' + (pk[id] ? 'picked ' : '') + (sp.rowCls ? sp.rowCls(r) : '') + '">' +
      (sp.pick ? '<td class="ck"><input type="checkbox" data-act="pick" data-t="' + sp.key + '" data-v="' + h(id) + '"' + (pk[id] ? ' checked' : '') + ' aria-label="' + h(tr('tb.pick_row')) + '"></td>' : '') +
      sp.cols.map(function (c) { return '<td class="' + (c.cls || '') + '">' + c.cell(r) + '</td>'; }).join('') + '</tr>';
  });
  if (!rows.length) body = '<tr class="none"><td colspan="' + ncol + '"><div class="empty">' + h(tr(sp.empty || 'tb.empty')) + '</div></td></tr>';
  // sp.total(rows): html for one full-width cell, or an object { <column key>: html } so a total sits under its own column
  var tot = sp.total && rows.length ? sp.total(rows) : null;
  var foot = !tot ? '' : typeof tot === 'object' ? '<tfoot><tr class="tfa">' + (sp.pick ? '<td></td>' : '') + sp.cols.map(function (c) { return '<td class="' + (c.cls || '') + '">' + (tot[c.k] || '') + '</td>'; }).join('') + '</tr></tfoot>' : '<tfoot><tr><td colspan="' + ncol + '">' + tot + '</td></tr></tfoot>';
  var bar = nPick ? '<div class="bulk"><b>' + tr('tb.picked', { n: nPick }) + '</b>' + (sp.bulk || []).join('') + '<span class="sp"></span>' + (sp.csv ? '<button class="btn sm" data-act="csv" data-t="' + sp.key + '" data-only="picked">' + ic('download') + tr('tb.csv_picked') + '</button>' : '') + '<button class="btn sm ghost" data-act="unpick" data-t="' + sp.key + '">' + tr('tb.unpick') + '</button></div>' : '';
  return '<div class="tbl-wrap"><table class="t' + (sp.cls ? ' ' + sp.cls : '') + '"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody>' + foot + '</table></div>' + bar;
}
var HEAD_IC = { 'col.plan': 'subs', 'col.account': 'accounts', 'col.renewal': 'cal', 'col.original': 'wallet', 'col.in_report': 'wallet', 'subs.col_month': 'subs', 'today.col_from': 'cards', 'col.card': 'cards', 'col.decision': 'check', 'col.domain': 'domains', 'col.expires': 'cal', 'col.autorenew': 'refresh', 'col.website': 'globe', 'col.date': 'cal', 'col.item': 'list', 'col.amount': 'wallet', 'col.invoice': 'doc', 'col.recon': 'check', 'col.email': 'accounts', 'col.login_email': 'accounts', 'col.accounts_using': 'accounts', 'col.status': 'alert', 'col.twofa': 'check', 'col.project': 'projects', 'col.hosting': 'globe', 'col.cms': 'settings' };
// One filter chip: thin grey outline, icon + label + count; on = teal outline, light teal tint and an x (the whole chip is the button that clears it)
export function fchip(attrs, icon, label, n, on, tone) { return '<button class="fchip ' + (tone || '') + (on ? ' on' : '') + '" ' + attrs + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + (icon ? ic(icon) : '') + '<span>' + h(label) + '</span>' + (n != null ? '<b>' + n + '</b>' : '') + (on ? '<i class="fx">' + ic('x') + '</i>' : '') + '</button>'; }
// The one tab component (Plans groups, Domains registrars, the Domains view switch): icon or logo + label + count; the selected tab has a light teal tint and a teal underline. items: [{ attrs, icon (html), label, n, on, title }]
export function utabs(items, label) { return '<div class="utabs" role="group" aria-label="' + h(label) + '">' + items.map(function (i) { return '<button ' + i.attrs + ' class="' + (i.on ? 'on' : '') + '" aria-pressed="' + (i.on ? 'true' : 'false') + '"' + (i.title ? ' title="' + h(i.title) + '"' : '') + '>' + (i.icon || '') + '<span>' + h(i.label) + '</span>' + (i.n != null ? '<b class="n">' + i.n + '</b>' : '') + '</button>'; }).join('') + '</div>'; }
// toolbar(key, chips, unit, extra, o): search box, then o.tabs, then o.sw (right end), then the chip row (chips, extra, "Clear filters" while a chip or an o.also state key is set).
// o.head = the page header owns the export, so no count and no CSV button here.
export function toolbar(key, chips, unit, extra, o) {
  o = o || {};
  var st = tbState(key), n = S.tbls[key] ? S.tbls[key].rows.length : 0, list = chips || [];
  var any = list.some(function (c) { return st.chips[c.k]; }) || (o.also || []).some(function (k) { return st[k]; });
  var clear = any ? '<button class="linkbtn" data-act="tbclear" data-t="' + key + '" data-also="' + h((o.also || []).join(',')) + '">' + h(tr('filt.clear')) + '</button>' : '';
  var row = list.map(function (c) { return fchip('data-act="chip" data-t="' + key + '" data-k="' + c.k + '"', c.ic, c.label, c.n, !!st.chips[c.k], c.tone); }).join('') + (extra || '') + clear;
  return '<div class="tb tb2"><div class="tb-l"><label class="tq">' + ic('search') + '<input id="tq-' + key + '" data-tq="' + key + '" placeholder="' + h(tr('tb.filter')) + '" value="' + h(st.q) + '" autocomplete="off"></label>' + (o.tabs || '') + (o.sw ? '<div class="tb-sw">' + o.sw + '</div>' : '') +
    (row ? '<div class="tb-chips" role="group" aria-label="' + h(tr('filt.filters')) + '">' + row + '</div>' : '') + '</div>' +
    (o.head ? '' : '<div class="tb-r"><span class="muted cnt-l">' + tn(unit, n) + '</span>' + (S.tbls[key] && S.tbls[key].sp.csv ? '<button class="btn sm" data-act="csv" data-t="' + key + '">' + ic('download') + tr('tb.csv') + '</button>' : '') + '</div>') + '</div>';
}
export function bulkSelect(key, field, ph, opts) { return '<select class="bsel" data-bulk="' + key + '.' + field + '" aria-label="' + h(ph) + '"><option value="">' + h(ph) + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '">' + h(o[1]) + '</option>'; }).join('') + '</select>'; }
export function bulkCommon(key) { return ['<button class="btn sm pri" data-act="bulk" data-t="' + key + '" data-op="verify">' + ic('check') + tr('tb.verify') + '</button>']; }
export function bulkDelete(key) { return '<button class="btn sm ghost danger" data-act="bulk" data-t="' + key + '" data-op="delete" title="' + h(tr('tb.delete_title')) + '">' + tr('tb.delete') + '</button>'; }
// ---------- table actions ----------
export function pickedIds(key) { var pk = S.picked[key] || {}, t = S.tbls[key]; return t ? t.rows.map(t.sp.id).filter(function (i) { return pk[i]; }) : []; }
export function collOf(key) { return { subs: 'subscriptions', ai: 'subscriptions', domains: 'domains', websites: 'websites', accounts: 'accounts', emails: 'emails', projects: 'projects' }[key] || null; }
export function bulkSet(key, field, value) {
  var ids = pickedIds(key); if (!ids.length) return;
  var ops = uiEvidence(), base = ops.length, c = collOf(key);
  if (key === 'ledger') {
    var skip = 0;
    ids.forEach(function (ref) { var p = ref.split(':'); if (p[0] === 'transactions') ops.push({ op: 'upsert', c: 'transactions', id: p.slice(1).join(':'), set: { scope: value }, ev: 'ev_ui_manual', fieldStatus: { scope: 'verified' }, note: tr('tb.note_ledger') }); else skip++; });
    if (skip) toast(tn('tb.skipped', skip));
  } else ids.forEach(function (id) { var set = {}, fsx = {}; set[field] = value; fsx[field] = 'verified'; ops.push({ op: 'upsert', c: c, id: id, set: set, ev: 'ev_ui_manual', fieldStatus: fsx, note: tr('tb.note_bulk') }); });
  if (ops.length > base && commit(ops, tn('tb.edited', ops.length - base))) { S.picked[key] = {}; render(); }
}
export function csvDownload(key, onlyPicked) {
  var t = S.tbls[key]; if (!t || !t.sp.csv) return;
  var rows = t.rows; if (t.sp.csvOnly) rows = rows.filter(t.sp.csvOnly); if (onlyPicked) { var pk = S.picked[key] || {}; rows = rows.filter(function (r) { return pk[t.sp.id(r)]; }); }
  var text = core.toCSV(rows, core.exportCols(S.db, t.sp.csv, tr)), name = t.sp.csv + '_' + core.isoVN(now()).slice(0, 10) + (key === 'ledger' && lfState().m ? tr('tb.csv_month', { m: lfState().m }) : '') + '.csv';
  var blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  toast(tn('tb.exported', rows.length, { name: name }));
}
