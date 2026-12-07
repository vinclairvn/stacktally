import { arrange } from '../arrange.js';
import { currencyList } from '../editor.js';
import { render } from '../render.js';
import { commit } from '../lib/api.js';
import { blk, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtD, fmtDT, fmtMoney, fmtRate, now, reportCurrency, slug } from '../lib/format.js';
import { getLang, t as tr } from '../lib/i18n.js';
import { budgetName, riskRows } from '../lib/records.js';
import { CUSTOM_IC, GROUP_IC, tracking } from '../lib/tracking.js';
import { COMMON_CURRENCIES } from '../lib/setup.js';
import { COLL_NAME, L, S } from '../state.js';

export function vSettings() {
  var st = S.db.settings, fx = (st.fx || []).slice().sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); });
  var aud = S.db.audit.slice(-80).reverse(), theme = document.documentElement.dataset.theme;
  var html = pageHead(tr('nav.settings'), null);
  var data = sectionHead('folder', tr('set.data'), null, '') + '<ul class="mini"><li class="dir"><span>' + tr('set.data_dir') + '</span>' + dirBlock() + '<small>' + tr('set.revision', { n: S.baseRev }) + '</small></li><li><span>' + tr('set.backup_each') + ' <code>backups/</code>. ' + tr('set.keep30') + '</span></li><li>' + tr('set.same_drive') + '</li></ul><div class="row" style="margin-top:12px"><button class="btn sm" data-act="export">' + ic('download') + tr('set.export') + '</button><button class="btn sm" data-act="setup-again">' + ic('refresh') + tr('set.run_setup') + '</button></div>';
  var rates = sectionHead('wallet', tr('set.rates'), null, '', '<button class="btn sm" data-act="fx-add" aria-expanded="' + !!S.fxForm + '">' + ic('plus') + tr('set.add') + '</button>') + fxFormHtml() + (fx.length ? fx.slice(0, 5).map(function (f) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', Object.keys(f).filter(function (k) { return /^[A-Z]{3}_[A-Z]{3}$/.test(k); }).map(function (k) { return h(fmtRate(k, f[k])); }).join(' · '), '<span title="' + h(f.source || '') + '">' + h(fmtD(f.date) + (f.source ? ' · ' + f.source : '')) + '</span>', '', null, 'wrapsub'); }).join('') : okLine(tr('set.no_rates'))) + '<label class="setcur">' + tr('set.report_cur') + ' <select data-setting-cur="reportCurrency">' + curOptions() + '</select></label>';
  var look = sectionHead('sun', tr('set.look'), null, '') + '<div class="viewsw"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">' + tr('theme.light') + '</button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">' + tr('theme.dark') + '</button></div><p class="muted" style="font-weight:700;margin:12px 0 6px">' + tr('set.language') + '</p><div class="viewsw">' + ['en', 'vi'].map(function (l) { return '<button data-act="lang" data-v="' + l + '" class="' + (getLang() === l ? 'on' : '') + '">' + tr('lang.' + l) + '</button>'; }).join('') + '</div><p class="muted" style="font-weight:700;margin:12px 0 0">' + tr('set.font') + '</p>';
  var B = [{ id: 'track', w: 3, html: blk(3, trackBlock()) }, { id: 'data', w: 1, html: blk(1, data) }, { id: 'rates', w: 1, html: blk(1, rates) }, { id: 'look', w: 1, html: blk(1, look) }];
  var bud = sectionHead('trend', tr('set.budgets'), (st.budgets || []).length || null, '', '<button class="btn sm" data-act="budget-add">' + ic('plus') + tr('set.add') + '</button>') + ((st.budgets || []).length ? st.budgets.map(function (b, i) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', h(budgetName(b)), h(tr('set.by_' + b.scope)), h(fmtMoney({ amount: b.monthly != null ? b.monthly : b.monthlyVND, currency: b.monthly != null ? b.currency || reportCurrency() : 'VND' })) + '<small><button class="btn sm ghost danger" data-act="budget-del" data-v="' + i + '">' + tr('tb.delete') + '</button></small>', null); }).join('') : okLine(tr('set.no_budgets')));
  var about = sectionHead('check', tr('set.about'), null, '', null, null, 'data') + '<div class="about"><div class="lock"><img src="assets/brand/stacktally.svg" alt=""><b>stack<em>tally</em></b></div><p class="muted" style="margin:0;font-weight:700">' + tr('set.about_text') + '</p><div class="by"><img src="assets/brand/vinclair.png" alt=""><span>' + tr('brand.by') + ' <b>VINCLAIR</b></span></div><small class="muted" style="font-weight:700">' + tr('set.license', { v: S.db.meta.schemaVersion }) + '</small></div>';
  B.push({ id: 'budgets', w: 2, html: blk(2, bud) }, { id: 'about', w: 1, html: blk(1, about) });
  var np = window.Notification ? Notification.permission : 'unsupported';
  var thr = sectionHead('alert', tr('set.thresholds'), null, '') + '<div class="form" style="padding:0;grid-template-columns:1fr"><label>' + tr('set.low_from') + '<input type="number" data-setting="usageLowPct" value="' + h(st.usageLowPct || 75) + '"></label><label>' + tr('set.limit_from') + '<input type="number" data-setting="usageReadyMaxPct" value="' + h(st.usageReadyMaxPct || 90) + '"></label><label>' + tr('set.stale_after') + '<input type="number" data-setting="staleDays" value="' + h(st.staleDays || 45) + '"></label></div>';
  var noti = sectionHead('cal', tr('set.notifications'), null, '') + '<ul class="mini"><li>' + tr('set.browser_notif') + ' <b>' + tr('set.np_' + np) + '</b></li><li>' + tr('set.notif_when') + '</li></ul>' + (np === 'default' ? '<div class="row" style="margin-top:12px"><button class="btn sm" data-act="notif">' + tr('set.notif_on') + '</button></div>' : '');
  B.push({ id: 'thresholds', w: 1, html: blk(1, thr) }, { id: 'notifications', w: 2, html: blk(2, noti) });
  var rk = riskRows();
  B.push({ id: 'risks', w: 3, html: blk(3, sectionHead('alert', tr('todo.g.risk'), rk.length || null, rk.length ? 'amber' : 'green', null, null, 'todo') + '<p class="muted" style="margin:0 0 8px;font-weight:700">' + tr('set.risk_text') + '</p>' + (rk.length ? rk.join('') : okLine(tr('set.no_risks'))), rk.length ? 'amber' : '') });
  B.push({ id: 'audit', w: 3, html: '<details class="blk s3 flat"><summary>' + sectionHead('doc', tr('set.audit'), S.db.audit.length, '') + '</summary><div class="tbl-wrap" style="max-height:520px;overflow:auto"><table class="t audit"><tbody>' + aud.map(function (a) {
    var what = a.op === 'setting' ? tr('set.a_setting', { ref: a.ref }) : tr(a.op === 'create' ? 'set.a_create' : a.op === 'delete' ? 'set.a_delete' : 'set.a_edit', { what: COLL_NAME[a.entity] || a.entity, ref: a.ref });
    var flds = a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '';
    return '<tr><td class="num" style="white-space:nowrap">' + fmtDT(core.parseT(a.at)) + '</td><td><span class="chip ' + (a.by === 'ui' ? 'teal' : '') + '">' + h(a.by === 'ui' ? tr('dr.by_ui') : a.by) + '</span></td><td>' + h(what) + (a.op === 'update' && flds ? '<small>' + h(flds) + '</small>' : '') + (a.note ? '<small>' + h(a.note) + '</small>' : '') + '</td></tr>';
  }).join('') + '</tbody></table></div></details>' });
  return html + arrange('settings', B);
}
// the whole path of the data folder, with a Copy button (the server reports it; "your data folder" when it does not)
function dirBlock() {
  var dir = (S.info || {}).dataDir || ''; if (!dir) return '<code>' + h(tr('api.data')) + '</code>';
  return '<code class="dirpath">' + h(dir) + '</code><button type="button" class="btn sm" data-act="copy" data-v="' + h(dir) + '" aria-label="' + h(tr('dom.copy_x', { text: dir })) + '">' + ic('copy') + tr('dom.copy') + '</button>';
}
// ---------- add an exchange rate: "1 [USD] = [rate] [VND]", a small form in the card; replaces the two browser prompts ----------
export function fxOpen() { var cur = reportCurrency(); S.fxForm = { from: cur === 'USD' ? 'EUR' : 'USD', to: cur, rate: '', err: null }; }
function fxFormHtml() {
  var f = S.fxForm; if (!f) return '';
  var opts = function (sel) { return currencyList(sel).map(function (c) { return '<option' + (c === sel ? ' selected' : '') + '>' + c + '</option>'; }).join(''); };
  return '<form id="fxform" class="fxform" novalidate><div class="fxrow"><span class="fx1">1</span><select data-fx="from" aria-label="' + h(tr('set.fx_from')) + '">' + opts(f.from) + '</select><span>=</span>' +
    '<input id="fx-rate" data-fx="rate" inputmode="decimal" autocomplete="off" value="' + h(f.rate) + '" placeholder="' + h(tr('set.fx_ph')) + '" aria-label="' + h(tr('set.fx_rate')) + '" aria-required="true"' + (f.err ? ' aria-invalid="true" aria-describedby="fx-err"' : '') + '><select data-fx="to" aria-label="' + h(tr('set.fx_to')) + '">' + opts(f.to) + '</select></div>' +
    (f.err ? '<small class="ferr" id="fx-err" role="alert">' + h(f.err) + '</small>' : '') + '<small class="muted fxhint">' + h(tr('set.fx_hint')) + '</small>' +
    '<div class="row" style="gap:8px"><button class="btn sm">' + tr('set.fx_save') + '</button><button type="button" class="btn sm ghost" data-act="fx-cancel">' + tr('ed.cancel') + '</button></div></form>';
}
// typing in the form only updates the draft: no re-render, so the cursor stays
export function fxField(e) {
  var el = e.target, k = el.dataset && el.dataset.fx; if (!k || !S.fxForm) return false;
  S.fxForm[k] = el.value; if (k === 'rate' && S.fxForm.err) { S.fxForm.err = null; el.removeAttribute('aria-invalid'); var er = document.getElementById('fx-err'); if (er) er.remove(); }
  return true;
}
export function fxSubmit() {
  var f = S.fxForm; if (!f) return;
  var rate = core.parseRate(f.rate, getLang());
  if (f.from === f.to) f.err = tr('set.fx_err_same'); else if (!rate) f.err = tr('set.fx_err_rate'); else f.err = null;
  if (f.err) { render(); var r = document.getElementById('fx-rate'); if (r) r.focus(); return; }
  var pair = f.from + '_' + f.to, fxe = { date: core.isoVN(now()).slice(0, 10), source: tr('ev.fx_source') }; fxe[pair] = rate;
  if (commit([{ op: 'setting', key: 'fx', value: (S.db.settings.fx || []).concat([fxe]) }], tr('ev.fx_added', { pair: f.from + '→' + f.to }), { quiet: true })) { S.fxForm = null; render(); }
  else { f.err = tr('api.cannot_save'); render(); }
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
  if (act.indexOf('trk-') !== 0) return false;
  var d = draft(), v = a && a.dataset.v, i;
  if (act === 'trk-toggle') { i = d.groups.indexOf(v); if (i >= 0) d.groups.splice(i, 1); else d.groups.push(v); S.trk = d; }
  else if (act === 'trk-add') {
    var el = document.getElementById('trk-new'), name = el ? el.value.trim().slice(0, 40) : ''; if (!name || d.custom.length >= 12) return true;
    var base = 'grp_' + slug(name), id = base, n = 2; while (d.custom.some(function (c) { return c.id === id; })) id = base + '_' + n++;
    d.custom.push({ id: id, name: name }); d.groups.push(id); S.trk = d;
  }
  else if (act === 'trk-del') {
    var c = d.custom.find(function (x) { return x.id === v; }); if (!c || !confirm(tr('trk.confirm_remove', { name: c.name }))) return true;
    d.custom = d.custom.filter(function (x) { return x.id !== v; }); d.groups = d.groups.filter(function (g) { return g !== v; }); S.trk = d;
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
