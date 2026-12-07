import { arrange } from '../arrange.js';
import { commit, dataName } from '../lib/api.js';
import { blk, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtD, fmtDT, fmtMoney, fmtRate, reportCurrency } from '../lib/format.js';
import { getLang, t as tr } from '../lib/i18n.js';
import { budgetName, riskRows } from '../lib/records.js';
import { COLL_NAME, L, S } from '../state.js';

export function vSettings() {
  var st = S.db.settings, fx = (st.fx || []).slice().sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); });
  var aud = S.db.audit.slice(-80).reverse(), theme = document.documentElement.dataset.theme;
  var html = pageHead(tr('nav.settings'), null);
  var data = sectionHead('folder', tr('set.data'), null, '') + '<ul class="mini"><li>' + tr('set.data_dir') + ' <code title="' + h((S.info || {}).dataDir || '') + '">' + h(dataName()) + '</code><small>' + tr('set.revision', { n: S.baseRev }) + '</small></li><li><span>' + tr('set.backup_each') + ' <code>backups/</code>. ' + tr('set.keep30') + '</span></li><li>' + tr('set.same_drive') + '</li></ul><div class="row" style="margin-top:12px"><button class="btn sm" data-act="export">' + ic('download') + tr('set.export') + '</button></div>';
  var rates = sectionHead('wallet', tr('set.rates'), null, '', '<button class="btn sm" data-act="fx-add">' + ic('plus') + tr('set.add') + '</button>') + (fx.length ? fx.slice(0, 5).map(function (f) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', Object.keys(f).filter(function (k) { return /^[A-Z]{3}_[A-Z]{3}$/.test(k); }).map(function (k) { return h(fmtRate(k, f[k])); }).join(' · '), '<span title="' + h(f.source || '') + '">' + h(fmtD(f.date) + (f.source ? ' · ' + f.source : '')) + '</span>', '', null, 'wrapsub'); }).join('') : okLine(tr('set.no_rates'))) + '<label class="setcur">' + tr('set.report_cur') + ' <select data-setting-cur="reportCurrency">' + curOptions() + '</select></label>';
  var look = sectionHead('sun', tr('set.look'), null, '') + '<div class="viewsw"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">' + tr('theme.light') + '</button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">' + tr('theme.dark') + '</button></div><p class="muted" style="font-weight:700;margin:12px 0 6px">' + tr('set.language') + '</p><div class="viewsw">' + ['en', 'vi'].map(function (l) { return '<button data-act="lang" data-v="' + l + '" class="' + (getLang() === l ? 'on' : '') + '">' + tr('lang.' + l) + '</button>'; }).join('') + '</div><p class="muted" style="font-weight:700;margin:12px 0 0">' + tr('set.font') + '</p>';
  var B = [{ id: 'data', w: 1, html: blk(1, data) }, { id: 'rates', w: 1, html: blk(1, rates) }, { id: 'look', w: 1, html: blk(1, look) }];
  var bud = sectionHead('trend', tr('set.budgets'), (st.budgets || []).length || null, '', '<button class="btn sm" data-act="budget-add">' + ic('plus') + tr('set.add') + '</button>') + ((st.budgets || []).length ? st.budgets.map(function (b, i) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', h(budgetName(b)), tr('set.by_' + b.scope), h(fmtMoney({ amount: b.monthly != null ? b.monthly : b.monthlyVND, currency: b.monthly != null ? b.currency || reportCurrency() : 'VND' })) + '<small><button class="btn sm ghost danger" data-act="budget-del" data-v="' + i + '">' + tr('tb.delete') + '</button></small>', null); }).join('') : okLine(tr('set.no_budgets')));
  var about = sectionHead('check', tr('set.about'), null, '', null, null, 'data') + '<div class="about"><div class="lock"><img src="assets/brand/stacktally.svg" alt=""><b>stack<em>tally</em></b></div><p class="muted" style="margin:0;font-weight:700">' + tr('set.about_text') + '</p><div class="by"><img src="assets/brand/vinclair.png" alt=""><span>' + tr('brand.by') + ' <b>VINCLAIR</b></span></div><small class="muted" style="font-weight:700">' + tr('set.license', { v: S.db.meta.schemaVersion }) + '</small></div>';
  B.push({ id: 'budgets', w: 2, html: blk(2, bud) }, { id: 'about', w: 1, html: blk(1, about) });
  var np = window.Notification ? Notification.permission : 'unsupported';
  var thr = sectionHead('alert', tr('set.thresholds'), null, '') + '<div class="form" style="padding:0;grid-template-columns:1fr"><label>' + tr('set.low_from') + '<input type="number" data-setting="usageLowPct" value="' + h(st.usageLowPct || 75) + '"></label><label>' + tr('set.limit_from') + '<input type="number" data-setting="usageReadyMaxPct" value="' + h(st.usageReadyMaxPct || 90) + '"></label><label>' + tr('set.stale_after') + '<input type="number" data-setting="staleDays" value="' + h(st.staleDays || 45) + '"></label></div>';
  var noti = sectionHead('cal', tr('set.notifications'), null, '') + '<ul class="mini"><li>' + tr('set.browser_notif') + ' <b>' + tr('set.np_' + np) + '</b></li><li>' + tr('set.notif_when') + '</li></ul>' + (np === 'default' ? '<div class="row" style="margin-top:12px"><button class="btn sm pri" data-act="notif">' + tr('set.notif_on') + '</button></div>' : '');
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
// the report currency choices: the current one, the currencies in the rate table, and a few common ones
function curOptions() {
  var cur = reportCurrency(), list = [cur].concat(core.fxCurrencies(S.db), ['USD', 'EUR', 'GBP', 'VND', 'JPY']).filter(function (c, i, a) { return a.indexOf(c) === i; }).sort();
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
