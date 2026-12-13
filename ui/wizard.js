import { commit } from './lib/api.js';
import { h, ic } from './lib/dom.js';
import { approx, fmtD, fmtDate, fmtGuide, fmtMoney, now, whenText } from './lib/format.js';
import { L, getLang, locale, t, tn } from './lib/i18n.js';
import { ill } from './lib/ill.js';
import { REMIND_DAYS, STEPS, addCustomGroup, addFromTemplate, addTyped, blankRow, budgetSample, buildSetupOps, currencyChoices, currencyGroups, tzLabel, groupIds, last4Of, needsSetup, newDraft, offsetChoices, offsetLabel, parseDateText, samplePrice, templateOf, setupTotal, submitCardForm, templateRow, toggleGroup, tzName, tzOffsetNow } from './lib/setup.js';
import { logoImg, networkLogo, NETWORKS } from './lib/logos.js';
import { TEMPLATES, fold, searchTemplates, topOf } from './lib/templates.js';
import { groupIcon } from './lib/tracking.js';
import { render } from './render.js';
import { S } from './state.js';

// ---------- first-run setup: a dialog of five steps over an empty workspace ----------
// The draft lives in S.setup. Nothing is written until Finish (one commit through the normal path), except the language, which applies at once.
// A step that was skipped writes nothing. Every control carries data-fid so the focus survives a render.
var STEP_IC = ['today', 'settings', 'list', 'subs', 'cards'], STEP_ILL = ['welcome', 'basics', 'track', 'plans', 'cards'];
function ctx() { return { db: S.db, now: now(), locale: navigator.language || 'en-US', tz: tzOffsetNow(), t: t }; }
// the name of a group in the draft: a built-in one by its key, one of the user's own by the name typed in step 3
function gname(g, short) { var c = S.setup.custom.find(function (x) { return x.id === g; }); return c ? c.name : t((short ? 'trk.s.' : 'trk.') + g); }
function stepName(n) { return t('wz.s' + n); }

// open the wizard once per page load, on an empty workspace that was never set up (and only when the file can be written)
export function ensureWizard() {
  if (S.setupChecked || !S.db) return; S.setupChecked = true;
  if (S.mode === 'rw' && !S.err && needsSetup(S.db)) { S.setup = newDraft(ctx()); S.setup.focusHead = true; }
}
export function wizardOpen() { return !!S.setup; }

// ---------- steps ----------
function welcome() {
  var dir = (S.info && S.info.dataDir) || '', sep = dir.indexOf('\\') >= 0 ? '\\' : '/', path = dir ? dir + sep + 'data' + sep + 'stacktally.json' : 'data' + sep + 'stacktally.json';
  var item = function (icon, head, text) { return '<div class="wz-prom"><span class="wz-pi">' + ic(icon) + '</span><div><b>' + h(head) + '</b><p>' + text + '</p></div></div>'; };
  return '<h1 id="wz-h" tabindex="-1">' + h(t('brand.tagline')) + '</h1><p class="wz-sub">' + h(t('wz.w_sub')) + '</p><div class="wz-proms">' +
    item('monitor', t('wz.p1'), h(t('wz.p1d'))) + item('folder', t('wz.p2'), h(t('wz.p2d')) + ' <code class="wz-path">' + h(path) + '</code><span class="wz-nl">' + h(t('wz.p2e')) + '</span>') + item('lock', t('wz.p3'), h(t('wz.p3d'))) + '</div>' +
    '<p class="wz-demo">' + h(t('wz.demo')) + ' <code>stacktally demo</code><button type="button" class="ib" data-act="copy" data-v="stacktally demo" data-fid="democopy" title="' + h(t('dom.copy')) + '" aria-label="' + h(t('dom.copy_x', { text: 'stacktally demo' })) + '">' + ic('copy') + '</button></p>';
}
function currencyOptions(d) {
  var names = null; try { names = new Intl.DisplayNames([locale()], { type: 'currency' }); } catch (e) { names = null; }
  var g = currencyGroups(d.suggested, core.fxCurrencies(S.db));
  var opt = function (c) { var nm = ''; try { nm = names ? names.of(c) : ''; } catch (e) { nm = ''; } return '<option value="' + c + '"' + (c === d.currency ? ' selected' : '') + '>' + c + (nm && nm !== c ? ' - ' + h(nm) : '') + '</option>'; };
  return '<optgroup label="' + h(t('wz.cur_common')) + '">' + g.common.map(opt).join('') + '</optgroup>' + (g.other.length ? '<optgroup label="' + h(t('wz.cur_all')) + '">' + g.other.map(opt).join('') + '</optgroup>' : '');
}
function basics() {
  var d = S.setup, det = tzOffsetNow(), when = now() + 5 * 86400000;
  var langs = ['en', 'vi'].map(function (l) { return '<button type="button" data-act="lang" data-v="' + l + '" data-fid="lang:' + l + '" class="' + (getLang() === l ? 'on' : '') + '" aria-pressed="' + (getLang() === l) + '">' + h(t('lang.' + l)) + '</button>'; }).join('');
  var tzs = offsetChoices(det).map(function (m) { return '<option value="' + m + '"' + (m === d.tz ? ' selected' : '') + '>' + offsetLabel(m) + (m === det && tzLabel(tzName(), det) !== offsetLabel(det) ? ' - ' + h(tzLabel(tzName(), det)) : '') + '</option>'; }).join('');
  var amount = samplePrice(d.currency);
  return '<h1 id="wz-h" tabindex="-1">' + h(t('wz.b_h')) + '</h1><p class="wz-sub">' + h(t('wz.b_sub')) + '</p><div class="wz-fields">' +
    '<div class="wz-f"><span class="wz-l">' + ic('globe') + h(t('wz.lang')) + '</span><div class="viewsw" role="group" aria-label="' + h(t('wz.lang')) + '">' + langs + '</div></div>' +
    '<div class="wz-f"><label class="wz-l" for="wz-cur">' + ic('wallet') + h(t('wz.cur')) + '</label><select id="wz-cur" data-wz="cur" data-fid="cur">' + currencyOptions(d) + '</select><small>' + h(t(d.currency === d.suggested ? 'wz.cur_hint' : 'wz.cur_hint2')) + '</small></div>' +
    '<div class="wz-f"><label class="wz-l" for="wz-tz">' + ic('cal') + h(t('wz.tz')) + '</label><select id="wz-tz" data-wz="tz" data-fid="tz">' + tzs + '</select><small>' + h(t('wz.tz_hint', { name: tzLabel(tzName(), det) })) + '</small></div></div>' +
    '<div class="wz-prev"><span class="wz-l">' + ic('eye') + h(t('wz.preview')) + '</span><p>' + h(t('wz.preview_t', { amount: fmtMoney({ amount: amount, currency: d.currency }), date: fmtDate(when) })) + ' <span class="chip amber">' + h(whenText(when)) + '</span></p></div>';
}
function tracks() {
  var d = S.setup, ids = core.TRACK_GROUPS.concat(d.custom.map(function (c) { return c.id; }));
  var tiles = ids.map(function (g) {
    var on = d.groups.indexOf(g) >= 0, cust = d.custom.find(function (c) { return c.id === g; });
    return '<button type="button" class="wz-tile' + (on ? ' on' : '') + '" data-act="wz-group" data-v="' + h(g) + '" data-fid="g:' + h(g) + '" aria-pressed="' + on + '"><span class="wz-ck" aria-hidden="true">' + (on ? ic('check') : '') + '</span>' + ic(groupIcon(g)) + '<b>' + h(cust ? cust.name : t('trk.' + g)) + '</b>' + (cust ? '' : '<small>' + h(t('trk.' + g + '.d')) + '</small>') + '</button>';
  }).join('');
  var add = d.custom.length >= 12 ? '' : '<div class="wz-tile wz-add"><span class="wz-add-h">' + ic('plus') + '<b>' + h(t('trk.else')) + '</b></span><div class="trk-f"><input id="wz-newgrp" maxlength="40" data-fid="newgrp" placeholder="' + h(t('trk.add_ph')) + '" aria-label="' + h(t('trk.else')) + '" autocomplete="off"><button type="button" class="btn sm" data-act="wz-addgrp" data-fid="addgrp">' + h(t('trk.add')) + '</button></div></div>';
  return '<h1 id="wz-h" tabindex="-1">' + h(t('wz.t_h')) + '</h1><p class="wz-sub">' + h(t('wz.t_sub')) + '</p><div class="wz-grid">' + tiles + add + '</div>' + (d.err ? '<p class="wz-err" role="alert">' + h(d.err) + '</p>' : '');
}
function money(row) { return fmtMoney({ amount: Number(row.amount), currency: row.currency }); }
function cycleOptions(sel) { return ['monthly', 'quarterly', 'yearly', 'weekly'].map(function (c) { return '<option value="' + c + '"' + (c === sel ? ' selected' : '') + '>' + h(L.cycleadj[c]) + '</option>'; }).join(''); }
function curOptions(sel) { var list = [sel, 'USD', S.setup.currency].filter(function (c, i, a) { return a.indexOf(c) === i; }); return list.map(function (c) { return '<option' + (c === sel ? ' selected' : '') + '>' + c + '</option>'; }).join(''); }
function planRow(r) {
  var d = S.setup, k = h(r.key), nm = h(r.name), grpSel = '';
  var nameCell = r.tpl ? '<b class="wz-rn">' + nm + '</b>' : '<input class="wz-name" data-wz="row" data-k="' + k + '" data-f="name" data-fid="n:' + k + '" value="' + nm + '" maxlength="80" placeholder="' + h(t('wz.name_ph')) + '" aria-label="' + h(t('wz.col_name')) + '">';
  if (!r.tpl && groupIds(d).length > 1) grpSel = '<select data-wz="row" data-k="' + k + '" data-f="group" data-fid="gr:' + k + '" aria-label="' + h(t('wz.col_group')) + '">' + groupIds(d).map(function (g) { return '<option value="' + h(g) + '"' + (g === r.group ? ' selected' : '') + '>' + h(gname(g, true)) + '</option>'; }).join('') + '</select>';
  var hint = r.hint != null && r.amount === '' ? '<small class="wz-hint" id="h:' + k + '">' + h(t('wz.usually', { amount: fmtGuide(r.hint, 'USD') })) + '</small>' : '';
  var meta = '<span class="wz-meta"><label class="wz-vary"><input type="checkbox" data-wz="row" data-k="' + k + '" data-f="varies" data-fid="v:' + k + '"' + (r.varies ? ' checked' : '') + '>' + h(t('wz.varies')) + '</label>' + (r.typical ? '<span class="wz-typ">' + h(t('wz.typical')) + '</span>' : r.approx ? '<span class="wz-typ" title="' + h(t('wz.converted')) + '">≈ ' + h(t('wz.typical')) + '</span>' : '') + '</span>';
  return '<div class="wz-row" data-key="' + k + '"><span class="wz-ri">' + (templateOf(r) ? tplLogo(templateOf(r)) : ic(groupIcon(r.group))) + '</span><div class="wz-rname">' + nameCell + grpSel + meta + hint + '</div>' +
    '<input type="number" min="0" step="any" inputmode="decimal" data-wz="row" data-k="' + k + '" data-f="amount" data-fid="a:' + k + '" value="' + h(r.amount) + '" placeholder="' + h(t('wz.price_ph')) + '" aria-label="' + h(t('wz.col_price') + ': ' + (r.name || '')) + '"' + (r.hint != null ? ' aria-describedby="h:' + k + '"' : '') + '><select data-wz="row" data-k="' + k + '" data-f="currency" data-fid="c:' + k + '" aria-label="' + h(t('wz.col_cur')) + '">' + curOptions(r.currency) + '</select>' +
    '<select data-wz="row" data-k="' + k + '" data-f="cycle" data-fid="y:' + k + '" aria-label="' + h(t('wz.col_cycle')) + '">' + cycleOptions(r.cycle) + '</select>' +
    '<input type="text" inputmode="numeric" autocomplete="off" data-wz="row" data-k="' + k + '" data-f="date" data-fid="d:' + k + '" value="' + h(r.date ? fmtD(r.date) : '') + '" placeholder="' + h(t('wz.date_ph', { example: fmtDate(now()) })) + '" aria-label="' + h(t('wz.col_next')) + '">' +
    '<button type="button" class="ib wz-x" data-act="wz-rm" data-v="' + k + '" data-fid="x:' + k + '" title="' + h(t('wz.remove', { name: r.name || '' })) + '" aria-label="' + h(t('wz.remove', { name: r.name || '' })) + '">×</button></div>';
}
// ---------- the search box: type a service, pick a suggestion ----------
function tplName(x) { return x.name || t(x.nameKey); }
// the brand logo of a template; one with no brand (a phone plan) gets the letters of its name
function tplLogo(x) { return logoImg(x.logo || tplName(x), 'sm'); }
// the options under the box for the text typed: the matching templates of the groups that are on (best match first), then "add it as typed" unless the text is a name already offered
function sugOptions() {
  var d = S.setup, q = String(d.q || '').trim(); if (!q) return [];
  var hits = searchTemplates(q, groupIds(d), tplName, 8), exact = hits.some(function (x) { return fold(x.name) === fold(q); });
  var opts = hits.map(function (x) { return { kind: 'tpl', tpl: x.tpl, name: x.name, group: x.group }; });
  if (!exact) opts.push({ kind: 'typed', name: q.slice(0, 80) });
  return opts;
}
function sugHtml() {
  var d = S.setup, opts = sugOptions(); if (!opts.length) return '';
  var sel = Math.min(d.sel || 0, opts.length - 1), none = opts.length === 1 && opts[0].kind === 'typed' ? '<p class="wz-sugnone">' + h(t('wz.sug_none')) + '</p>' : '';
  return none + opts.map(function (o, i) {
    var on = i === sel, have = o.kind === 'tpl' && d.rows.some(function (r) { return r.key === o.tpl.id; });
    var body = o.kind === 'tpl' ? tplLogo(o.tpl) + '<b>' + h(o.name) + '</b><small>' + h(gname(o.group, true)) + '</small>' + (have ? '<span class="wz-have">' + ic('check') + '</span>' : '') : '<span class="wz-plus">' + ic('plus') + '</span><b>' + h(t('wz.sug_add', { name: o.name })) + '</b>';
    return '<button type="button" role="option" id="wz-so' + i + '" class="wz-so' + (on ? ' on' : '') + '" data-act="wz-sug" data-v="' + i + '" data-fid="so:' + i + '" tabindex="-1" aria-selected="' + on + '">' + body + '</button>';
  }).join('');
}
function searchBox() {
  var d = S.setup, open = !!String(d.q || '').trim();
  return '<div class="wz-search"><label class="wz-sb">' + ic('search') + '<input id="wz-search" type="text" role="combobox" aria-expanded="' + open + '" aria-controls="wz-sug" aria-autocomplete="list" autocomplete="off" maxlength="80" data-wz="search" data-fid="search" value="' + h(d.q || '') + '" placeholder="' + h(t('wz.search_ph')) + '" aria-label="' + h(t('wz.search_ph')) + '"></label>' +
    '<div class="wz-sug" id="wz-sug" role="listbox"' + (open ? '' : ' hidden') + '>' + sugHtml() + '</div><p class="wz-sugmsg" id="wz-sugmsg" role="status">' + h(d.msg || '') + '</p></div>';
}
function patchSug() {
  var el = document.getElementById('wz-sug'), sb = document.getElementById('wz-search'), d = S.setup; if (!el) return;
  el.innerHTML = sugHtml(); el.hidden = !String(d.q || '').trim();
  if (sb) { sb.setAttribute('aria-expanded', String(!el.hidden)); var on = el.querySelector('.wz-so.on'); if (on) sb.setAttribute('aria-activedescendant', on.id); else sb.removeAttribute('aria-activedescendant'); }
  var m = document.getElementById('wz-sugmsg'); if (m) m.textContent = d.msg || '';
  var on2 = el.querySelector('.wz-so.on'); if (on2 && on2.scrollIntoView) on2.scrollIntoView({ block: 'nearest' });
}
// pick option i: a template becomes a plan row, typed text becomes a plain row; the box is emptied and keeps the focus for the next one
function pickSug(i) {
  var d = S.setup, o = sugOptions()[i]; if (!o) return false;
  var r = o.kind === 'tpl' ? addFromTemplate(d, o.tpl, o.name, ctx()) : addTyped(d, o.name, ctx());
  d.msg = t(r.have ? 'wz.sug_have' : 'wz.sug_added', { name: o.name }); d.q = ''; d.sel = 0; d.focusKey = 'search';
  return true;
}
function plans() {
  var d = S.setup, ids = groupIds(d);
  var secs = ids.map(function (g) {
    var tpls = topOf(g), body;
    if (tpls.length) body = '<div class="wz-tpls">' + tpls.map(function (x) {
      var on = d.rows.some(function (r) { return r.key === x.id; }), nm = tplName(x);
      return '<button type="button" class="wz-tile wz-tpl' + (on ? ' on' : '') + '" data-act="wz-tpl" data-v="' + h(x.id) + '" data-fid="t:' + h(x.id) + '" aria-pressed="' + on + '"><span class="wz-ck" aria-hidden="true">' + (on ? ic('check') : '') + '</span>' + tplLogo(x) + '<b>' + h(nm) + '</b></button>';
    }).join('') + '</div>';
    else body = '<p class="wz-none">' + h(t(g === 'domains' ? 'wz.p_dom' : 'wz.p_own')) + '</p>';
    return '<div class="wz-sec"><h2>' + ic(groupIcon(g)) + h(gname(g)) + '</h2>' + body + '</div>';
  }).join('');
  var head = d.rows.length ? '<div class="wz-rows" role="list" aria-label="' + h(t('wz.rows')) + '">' + d.rows.map(planRow).join('') + '</div>' : '';
  return '<h1 id="wz-h" tabindex="-1">' + h(t('wz.p_h')) + '</h1><p class="wz-sub">' + h(t('wz.p_sub')) + '</p>' + searchBox() + secs +
    '<div class="wz-more"><button type="button" class="linkbtn" data-act="wz-addrow" data-fid="addrow">' + ic('plus') + h(t('wz.p_else')) + '</button></div>' + head +
    '<div class="wz-csv"><button type="button" class="linkbtn" data-act="wz-csv" data-fid="csv">' + ic('doc') + h(t('wz.csv')) + '</button></div>';
}
function cards() {
  var d = S.setup, f = d.card;
  var list = d.cards.length ? d.cards.map(function (c) {
    var ex = c.expMonth && c.expYear ? ' · ' + t('fb.card_expires', { date: (c.expMonth < 10 ? '0' : '') + c.expMonth + '/' + c.expYear }) : '';
    return '<div class="wz-card">' + ic('cards') + '<span>' + h(c.label + ex) + '</span><button type="button" class="ib" data-act="wz-rmcard" data-v="' + h(c.id) + '" data-fid="rc:' + h(c.id) + '" aria-label="' + h(t('wz.remove', { name: c.label })) + '" title="' + h(t('wz.remove', { name: c.label })) + '">×</button></div>';
  }).join('') + (d.rows.length && d.cards.length === 1 ? '' : '') : '<p class="wz-none">' + h(t('wz.cards_none')) + '</p>';
  var nets = NETWORKS.map(function (n) { return '<button type="button" data-act="wz-net" data-v="' + n + '" data-fid="net:' + n + '" class="net' + (f.network === n ? ' on' : '') + '" aria-pressed="' + (f.network === n) + '">' + networkLogo(n) + '<span>' + h(L.net[n]) + '</span></button>'; }).join('');
  var assign = '';
  if (d.cards.length && d.rows.length) assign = '<div class="wz-box"><h3>' + ic('subs') + h(t('wz.assign')) + '</h3>' + d.rows.filter(function (r) { return String(r.name || '').trim(); }).map(function (r) {
    return '<label class="wz-as"><span>' + h(r.name) + '</span><select data-wz="assign" data-k="' + h(r.key) + '" data-fid="as:' + h(r.key) + '"><option value="">' + h(t('wz.no_card')) + '</option>' + d.cards.map(function (c) { return '<option value="' + h(c.id) + '"' + (r.cardId === c.id ? ' selected' : '') + '>' + h(c.label) + '</option>'; }).join('') + '</select></label>';
  }).join('') + (d.cards.length ? '<button type="button" class="linkbtn" data-act="wz-allcard" data-fid="allcard">' + h(t('wz.use_all', { card: d.cards[d.cards.length - 1].label })) + '</button>' : '') + '</div>';
  var days = REMIND_DAYS.map(function (x) { var on = d.days.indexOf(x) >= 0; return '<button type="button" class="wz-day' + (on ? ' on' : '') + '" data-act="wz-day" data-v="' + x + '" data-fid="day:' + x + '" aria-pressed="' + on + '">' + (on ? ic('check') : '') + h(tn('today.days', x)) + '</button>'; }).join('');
  return '<h1 id="wz-h" tabindex="-1">' + h(t('wz.c_h')) + '</h1><p class="wz-sub">' + h(t('wz.c_sub')) + '</p><div class="wz-two"><div class="wz-colA">' +
    '<div class="wz-box"><h3>' + ic('cards') + h(t('wz.cards')) + '</h3>' + list + '</div>' +
    '<div class="wz-box"><h3>' + ic('plus') + h(t('wz.add_card')) + '</h3><div class="wz-cf">' +
    '<label for="wz-c-label">' + h(t('wz.label')) + '</label><input id="wz-c-label" data-wz="card" data-f="label" data-fid="cl" value="' + h(f.label) + '" maxlength="60" autocomplete="off">' +
    '<span class="wz-cl" id="wz-c-net">' + h(t('wz.network')) + '</span><div class="netpick" role="group" aria-labelledby="wz-c-net">' + nets + '</div>' +
    '<label for="wz-c-last4">' + h(t('wz.last4')) + '</label><input id="wz-c-last4" data-wz="card" data-f="last4" data-fid="c4" value="' + h(f.last4) + '" inputmode="numeric" autocomplete="off" placeholder="4242">' +
    '<label for="wz-c-exp">' + h(t('wz.expiry')) + '</label><input id="wz-c-exp" data-wz="card" data-f="exp" data-fid="ce" value="' + h(f.exp) + '" autocomplete="off" placeholder="09/28"></div>' +
    (d.err ? '<p class="wz-err" role="alert">' + h(d.err) + '</p>' : '') + '<button type="button" class="btn sm" data-act="wz-addcard" data-fid="addcard">' + ic('plus') + h(t('wz.add_card_btn')) + '</button></div>' +
    '<p class="wz-note">' + ic('lock') + '<span>' + h(t('wz.card_note')) + '</span></p></div>' +
    '<div class="wz-colB"><div class="wz-box"><h3>' + ic('bell') + h(t('wz.remind')) + '</h3><div class="wz-days" role="group" aria-label="' + h(t('wz.remind')) + '">' + days + '</div><small>' + h(t('wz.remind_d')) + '</small></div>' +
    assign + '<div class="wz-box"><h3>' + ic('trend') + h(t('wz.budget')) + '</h3><label class="wz-bud"><span>' + h(S.setup.currency) + '</span><input id="wz-budget" type="number" min="0" step="any" data-wz="budget" data-fid="bud" inputmode="decimal" value="' + h(d.budget) + '" placeholder="' + h(t('wz.budget_ph', { amount: fmtMoney({ amount: budgetSample(S.setup.currency), currency: S.setup.currency }, { bare: true }) })) + '" aria-label="' + h(t('wz.budget')) + '" autocomplete="off"></label><small>' + h(t('wz.budget_d')) + '</small></div></div></div>';
}
var BODY = [null, welcome, basics, tracks, plans, cards];
function sumText() {
  var d = S.setup; if (d.step !== 4) return '';
  var tot = setupTotal(d, ctx()); if (!tot.n) return h(t('wz.p_zero'));
  var count = h(tn('wz.p_count', tot.n)) + ' \u00b7 ';
  if (tot.unknown >= tot.n) return count + h(tot.missing ? t('wz.p_norate', { cur: tot.missing }) : t('wz.p_noprice')); // nothing to add up yet: no price typed, or no rate
  return count + '<b class="num">' + h((tot.unknown ? '\u2265 ' : approx(tot)) + fmtMoney({ amount: tot.monthly, currency: tot.currency })) + '</b> ' + h(t('wz.per_month'));
}
export function wizard() {
  var d = S.setup; if (!d) return '';
  var s = d.step, last = s === STEPS;
  var rail = '<nav class="wz-rail" aria-label="' + h(t('wz.steps')) + '"><ol>' + [1, 2, 3, 4, 5].map(function (n) {
    var cls = n === s ? ' on' : n < s || d.done[n] ? ' done' : ' up', can = n <= d.visited;
    return '<li><button type="button" class="wz-st' + cls + '" data-act="wz-go" data-v="' + n + '" data-fid="st:' + n + '"' + (can ? '' : ' disabled') + (n === s ? ' aria-current="step"' : '') + '><span class="wz-n">' + (cls === ' done' ? ic('check') : n) + '</span>' + ic(STEP_IC[n - 1]) + '<span>' + h(stepName(n)) + '</span></button></li>';
  }).join('') + '</ol>' + ill(STEP_ILL[s - 1]) + '</nav>';
  var go = '<button type="button" class="btn go" data-act="wz-next" data-fid="next">' + h(t(s === 1 ? 'wz.get_started' : last ? 'wz.finish' : 'wz.continue')) + ic(last ? 'check' : 'arrow') + '</button>';
  return '<div class="scrim wz-scrim"></div><div class="wiz' + (s <= 3 ? ' short' : '') + '" role="dialog" aria-modal="true" aria-labelledby="wz-h"><div class="wz-body">' + rail + '<div class="wz-main">' + BODY[s]() + '</div></div>' +
    '<div class="wz-foot"><div class="wz-sum" id="wz-sum" aria-live="polite">' + sumText() + '</div><div class="wz-prog"><span>' + h(t('wz.step_of', { n: s, total: STEPS })) + '</span><div class="bar" role="progressbar" aria-label="' + h(t('wz.progress')) + '" aria-valuetext="' + h(t('wz.step_of', { n: s, total: STEPS })) + '" aria-valuemin="1" aria-valuemax="' + STEPS + '" aria-valuenow="' + s + '"><i style="width:' + Math.round(s * 100 / STEPS) + '%"></i></div></div>' +
    '<button type="button" class="linkbtn wz-skip" data-act="wz-skip" data-fid="skip">' + h(t('wz.skip')) + '</button>' + go + '</div></div>';
}
// ---------- finishing ----------
function finish(to) {
  var d = S.setup, ops = buildSetupOps(d, ctx());
  if (!commit(ops, t('wz.done'), { now: true })) return false; // saved at once: a reload right after Skip or Finish must not bring the dialog back
  S.setup = null; if (to) location.hash = '#/' + to; else if (S.view !== 'today') location.hash = '#/today'; render();
  return true;
}
function addCard() {
  var r = submitCardForm(S.setup, L.net[S.setup.card.network]);
  if (r.err) { S.setup.err = t(r.err === 'last4' ? 'wz.err_last4' : 'wz.err_exp'); return false; }
  return true;
}
function go(n) { var d = S.setup; d.step = n; d.visited = Math.max(d.visited, n); d.err = null; d.focusHead = true; }
function patchSum() { var el = document.getElementById('wz-sum'); if (el) el.innerHTML = sumText(); }
// ---------- clicks ----------
export function setupAct(act, a) {
  if (act === 'setup-again') { S.setup = newDraft(ctx()); S.setup.focusHead = true; render(); return true; }
  if (act === 'started-hide') { var ui = Object.assign({}, (S.db.settings && S.db.settings.ui) || {}, { gettingStartedDone: core.isoVN(now()).slice(0, 10) }); commit([{ op: 'setting', key: 'ui', value: ui, note: t('gs.note') }]); return true; }
  if (act === 'backup-seen') { var ui2 = Object.assign({}, (S.db.settings && S.db.settings.ui) || {}, { backupChecked: core.isoVN(now()).slice(0, 10) }); commit([{ op: 'setting', key: 'ui', value: ui2, note: t('gs.note') }]); location.hash = '#/settings'; return true; }
  if (act.indexOf('wz-') !== 0 || !S.setup) return false;
  var d = S.setup, v = a && a.dataset.v, c = ctx(), i;
  if (act === 'wz-go') { if (+v <= d.visited) go(+v); }
  else if (act === 'wz-next') {
    if (d.step === 3 && !groupIds(d).length) { d.err = t('trk.need_one'); render(); return true; }
    if (d.step === 5) { if (!addCard()) { render(); return true; } d.done[5] = true; finish(); return true; }
    if (d.step > 1) d.done[d.step] = true; go(d.step + 1);
  }
  else if (act === 'wz-skip') { if (d.step === 1) { finish(); return true; } if (d.step === STEPS) { finish(); return true; } go(d.step + 1); }
  else if (act === 'wz-group') { toggleGroup(d, v); d.err = null; }
  else if (act === 'wz-addgrp') { var el = document.getElementById('wz-newgrp'); if (el && addCustomGroup(d, el.value)) d.err = null; else return true; }
  else if (act === 'wz-tpl') {
    i = d.rows.findIndex(function (r) { return r.key === v; });
    if (i >= 0) d.rows.splice(i, 1); else { var tp = null, g = null; Object.keys(TEMPLATES).forEach(function (k) { TEMPLATES[k].forEach(function (x) { if (x.id === v) { tp = x; g = k; } }); }); if (tp) { d.rows.push(templateRow(Object.assign({ group: g }, tp), tp.name || t(tp.nameKey), c, d.currency)); d.curGroup = g; } }
  }
  else if (act === 'wz-sug') { if (!pickSug(+v)) return true; }
  else if (act === 'wz-addrow') { d.seq = (d.seq || 0) + 1; var row = blankRow(groupIds(d)[0] || 'apps', c, d.currency, d.seq); d.rows.push(row); d.focusKey = 'n:' + row.key; }
  else if (act === 'wz-rm') d.rows = d.rows.filter(function (r) { return r.key !== v; });
  else if (act === 'wz-net') d.card.network = v;
  else if (act === 'wz-addcard') { if (!addCard()) { render(); return true; } }
  else if (act === 'wz-rmcard') { d.cards = d.cards.filter(function (x) { return x.id !== v; }); d.rows.forEach(function (r) { if (r.cardId === v) r.cardId = null; }); }
  else if (act === 'wz-allcard') { var last = d.cards[d.cards.length - 1]; if (last) d.rows.forEach(function (r) { r.cardId = last.id; }); }
  else if (act === 'wz-day') { i = d.days.indexOf(+v); if (i >= 0) { if (d.days.length > 1) d.days.splice(i, 1); } else d.days.push(+v); }
  else if (act === 'wz-csv') { d.done[4] = d.done[4] || false; finish('ledger/import'); return true; }
  else return true;
  render(); return true;
}
// ---------- typing and choosing ----------
export function setupField(e) {
  var el = e.target, w = el.dataset && el.dataset.wz; if (!w || !S.setup) return false;
  var d = S.setup, f = el.dataset.f, isChange = e.type === 'change';
  if (w === 'cur') { if (isChange && /^[A-Z]{3}$/.test(el.value)) { d.currency = el.value; render(); } return true; }
  if (w === 'tz') { if (isChange) { d.tz = +el.value; render(); } return true; }
  if (w === 'search') { d.q = el.value; d.sel = 0; d.msg = ''; patchSug(); return true; }
  if (w === 'budget') { d.budget = el.value; return true; }
  if (w === 'card') { if (f === 'last4') { var l4 = last4Of(el.value); if (l4 !== el.value) el.value = l4; d.card.last4 = l4; } else d.card[f] = el.value; d.err = null; return true; }
  if (w === 'assign') { if (isChange) { var rw = d.rows.find(function (r) { return r.key === el.dataset.k; }); if (rw) rw.cardId = el.value || null; } return true; }
  if (w === 'row') {
    var r = d.rows.find(function (x) { return x.key === el.dataset.k; }); if (!r) return true;
    if (f === 'date') { if (!isChange) return true; var iso = parseDateText(el.value, getLang()); if (iso) { r.date = iso; delete r.suggestedDate; el.value = fmtD(iso); el.removeAttribute('aria-invalid'); } else { el.setAttribute('aria-invalid', 'true'); } return true; }
    if (f === 'varies') r.varies = el.checked; else if (f === 'group') { r.group = el.value; if (isChange) render(); return true; } else r[f] = el.value;
    if (f === 'amount') { delete r.suggestedAmount; r.approx = false; }
    if (f === 'amount' || f === 'currency') r.typical = false;
    if (f === 'currency' || f === 'cycle' || f === 'amount' || f === 'name') patchSum();
    return true;
  }
  return false;
}
// Enter in a text field of the dialog adds what the field belongs to; it never moves to the next step by accident.
export function setupKey(e) {
  if (!S.setup) return false;
  if (e.target.id === 'wz-search') {
    var n = sugOptions().length;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) { e.preventDefault(); S.setup.sel = ((S.setup.sel || 0) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n; patchSug(); return true; }
    if (e.key === 'Enter') { e.preventDefault(); if (pickSug(Math.min(S.setup.sel || 0, n - 1))) render(); return true; }
    if (e.key === 'Escape' && S.setup.q) { e.preventDefault(); S.setup.q = ''; S.setup.sel = 0; patchSug(); e.target.value = ''; return true; }
  }
  if (e.key === 'Enter' && e.target.id === 'wz-newgrp') { e.preventDefault(); setupAct('wz-addgrp', e.target); return true; }
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.wz === 'card') { e.preventDefault(); setupAct('wz-addcard', e.target); return true; }
  return false;
}
// after every render: the page behind the dialog is inert (the keyboard stays inside it) and the focus goes back where it was, or to the heading on a new step
export function afterWizard(keepFid) {
  var shell = document.querySelector('.shell'); if (!shell) return;
  if (!S.setup) { shell.inert = false; return; }
  shell.inert = true; var d = S.setup, el = null;
  if (d.focusKey) { el = document.querySelector('[data-fid="' + d.focusKey + '"]'); d.focusKey = null; }
  else if (d.focusHead) { el = document.getElementById('wz-h'); d.focusHead = false; }
  else if (keepFid) el = document.querySelector('.wiz [data-fid="' + keepFid + '"]');
  if (!el) el = document.getElementById('wz-h');
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
}
export function currentFid() { var a = document.activeElement; return S.setup && a && a.closest && a.closest('.wiz') ? a.dataset.fid || null : null; }
