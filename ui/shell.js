import { dataName } from './lib/api.js';
import { h, ic } from './lib/dom.js';
import { fmtDate, now, wdName } from './lib/format.js';
import { t, tn } from './lib/i18n.js';
import { provTile } from './lib/logos.js';
import { RES_IC, counts, label } from './lib/records.js';
import { todoGroups } from './lib/todo.js';
import { groupIcon, groupName, groupTile, groupsOff, groupsOn } from './lib/tracking.js';
import { COLL_NAME, S } from './state.js';

// ---------- shell: sidebar, banners, search, first-run welcome ----------
// The sidebar follows what the user tracks: Today, Plans, Accounts, Ledger, Projects and Settings are always there; AI and Domains only when that group is on;
// each other group that is on (bills, insurance, memberships, loans, the user's own) opens Plans filtered to it.
// An entry is [id, label, icon, href, on]; the label is a ready text.
function navItems() {
  var on = S.db ? groupsOn() : ['apps', 'ai', 'domains'], plan = S.view === 'subs' ? S.subsGroup || '' : '', own = on.filter(function (g) { return BUILTIN.indexOf(g) >= 0 || CUSTOM_ID.test(g); }), out = [['today', t('nav.today'), 'today', '#/today', S.view === 'today']];
  if (on.indexOf('ai') >= 0) out.push(['ai', t('nav.ai'), 'ai', '#/ai', S.view === 'ai']);
  out.push(['subs', t('nav.subs'), 'subs', '#/subs/all', S.view === 'subs' && own.indexOf(plan) < 0]);
  own.forEach(function (g) { out.push(['g:' + g, groupName(g), groupIcon(g), '#/subs/' + g, S.view === 'subs' && plan === g]); });
  if (on.indexOf('domains') >= 0) out.push(['domains', t('nav.domains'), 'domains', '#/domains', S.view === 'domains']);
  [['accounts', 'nav.accounts'], ['ledger', 'nav.ledger'], ['projects', 'nav.projects'], ['settings', 'nav.settings']].forEach(function (n) { out.push([n[0], t(n[1]), n[0], '#/' + n[0], (NAV_OF[S.view] || S.view) === n[0]]); });
  return out;
}
// "Hidden: AI · Manage" or "Hidden: 4 groups · Manage" (names in the tooltip) under the nav, left out when every group is on
function hiddenLine() {
  var off = S.db ? groupsOff() : []; if (!off.length) return '';
  var names = off.map(groupName);
  return '<div class="nav-hidden" title="' + h(t('trk.hidden', { names: names.join(', ') })) + '"><span>' + h(names.length > 1 ? tn('trk.hidden_c', names.length) : t('trk.hidden', { names: names[0] })) + '</span> <a href="#/settings/track">' + h(t('trk.manage')) + '</a></div>';
}
// B7: the entries of a tracking group (AI, Domains, and each group of bills, insurance, ...) wear that group's colour as a small tile; the others keep a plain icon
function navIcon(n) { var g = n[0] === 'ai' || n[0] === 'domains' ? n[0] : n[0].indexOf('g:') === 0 ? n[0].slice(2) : null; return g ? groupTile(g) : ic(n[2]); }
var BUILTIN = ['bills', 'insurance', 'memberships', 'loans'], CUSTOM_ID = /^grp_[a-z0-9_-]+$/; // a group link is built only from a built-in group or a well-formed custom id
var NAV_OF = { verify: 'today', cards: 'ledger', txns: 'ledger' };
function tasksNow(c, groups) { return (groups || todoGroups()).reduce(function (s, g) { return s + g.items.length; }, 0) + (c.verify ? 1 : 0) + (c.unmatched ? 1 : 0); }
// For the browser tab: how many to-dos are open, and whether one is red (a red to-do group or a red concentration risk).
export function tabState() { if (!S.db) return { n: 0, red: false }; var g = todoGroups(); return { n: tasksNow(counts(), g), red: g.some(function (x) { return x.tone === 'red' && x.items.length > 0; }) }; }
export function shell(inner) {
  var c = S.db ? counts() : null, theme = document.documentElement.dataset.theme;
  var nav = navItems().map(function (n) {
    var nT = c && n[0] === 'today' ? tasksNow(c) : 0, b = nT ? '<span class="badge">' + nT + '</span>' : c && n[0] === 'ledger' && c.unmatched ? '<span class="badge">' + c.unmatched + '</span>' : '';
    return '<a href="' + h(n[3]) + '" title="' + h(n[1]) + '" class="' + (n[4] ? 'on' : '') + '"' + (n[4] ? ' aria-current="page"' : '') + '>' + ic(n[2]) + '<span>' + h(n[1]) + '</span>' + b + '</a>';
  }).join('');
  var conn = S.mode === 'rw' ? '<span class="dot ok" title="' + h(t('shell.running_title')) + '"></span><span class="lbl">' + h(t('shell.running', { name: dataName() })) + '</span>' : S.mode === 'ro' ? '<span class="dot warn" title="' + h(t('shell.ro_title')) + '"></span><span class="lbl">' + h(t('shell.ro')) + '</span>' : '<span class="dot bad" title="' + h(t('shell.off_title')) + '"></span><span class="lbl">' + h(t('shell.off')) + '</span>';
  var saveState = !S.db ? '' : S.saving ? '<span class="muted">' + t('shell.saving') + '</span>' : S.pending.length ? (S.mode === 'rw' ? '<span class="chip amber">' + tn('shell.pending', S.pending.length) + '</span><button class="btn sm' + (S.arrange ? '' : ' pri') + '" data-act="save">' + t('shell.save') + '</button>' : '<span class="chip amber">' + tn('shell.unwritten', S.pending.length) + '</span><button class="btn sm pri" data-act="export">' + ic('download') + t('shell.export') + '</button>') : '<span class="chip green"><span class="dot ok"></span>' + t('shell.saved') + '</span>';
  return '<div class="shell"><aside class="side"><div class="brand"><img class="mark" src="assets/brand/stacktally.svg" alt=""><div><b>stack<em>tally</em></b><small>' + t('brand.tagline') + '</small></div></div><nav class="nav">' + nav + hiddenLine() + '</nav>' +
    '<div class="side-foot"><div class="conn">' + conn + '</div>' +
    '<div class="seg"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">' + ic('sun') + '<span class="lbl">' + t('theme.light') + '</span></button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">' + ic('moon') + '<span class="lbl">' + t('theme.dark') + '</span></button></div><div class="vin" title="' + h(t('brand.by')) + ' VINCLAIR"><img src="assets/brand/vinclair.png" alt="VINCLAIR"><span class="lbl">' + t('brand.by') + ' <b>VINCLAIR</b></span>' + (S.info && S.info.version ? '<span class="ver" title="stacktally ' + h(S.info.version) + '">v' + h(S.info.version) + '</span>' : '') + '</div></div></aside>' +
    '<div class="main"><header class="top"><div class="search">' + ic('search') + '<input id="q" placeholder="' + h(t('shell.search')) + '" value="' + h(S.q) + '" autocomplete="off"><kbd>Ctrl K</kbd>' + searchResults() + '</div>' +
    '<span class="today-date">' + wdName(core.vn(now()).wd) + ' ' + fmtDate(now()) + '</span><div class="savebox">' + saveState + '</div></header><div class="content">' + banners() + inner + '</div></div></div>';
}
function banners() {
  var b = '';
  if (S.err) b += '<div class="warnbar red"><span title="' + h(S.err) + '">' + h(S.err) + '</span><button class="btn sm" data-act="dismiss-err">' + t('shell.close') + '</button></div>';
  if (S.changedOnDisk) b += '<div class="warnbar"><span>' + t('shell.changed') + '</span><button class="btn sm pri" data-act="save">' + t('shell.merge') + '</button></div>';
  if (S.mode === 'ro' && !S.roHidden) b += '<div class="warnbar"><span>' + t('shell.ro_bar') + '</span><button class="btn sm ghost" data-act="ro-hide">' + t('shell.hide') + '</button></div>';
  return b;
}
var SEARCH_IN = ['emails', 'accounts', 'subscriptions', 'paymentMethods', 'domains', 'websites', 'hostings', 'projects', 'providers', 'invoices', 'transactions'];
function searchResults() {
  if (!S.q || S.q.length < 2 || !S.db) return '';
  var q = S.q.toLowerCase(), out = [];
  SEARCH_IN.forEach(function (c) {
    S.db[c].forEach(function (r) {
      var hay = (label(c, r) + ' ' + JSON.stringify(r, function (k, v) { return k === '_meta' ? undefined : v; })).toLowerCase();
      if (hay.indexOf(q) >= 0) out.push([c, r]);
    });
  });
  if (!out.length) return '<div class="results"><div class="empty">' + h(t('shell.nothing_found', { q: S.q })) + '</div></div>';
  var cur = Math.min(S.qSel || 0, Math.min(out.length, 50) - 1);
  return '<div class="results">' + out.slice(0, 50).map(function (x, i) {
    var r = x[1], pv = x[0] === 'domains' ? r.registrarId : r.providerId;
    return '<button data-open="' + x[0] + ':' + h(r.id) + '" class="' + (i === cur ? 'on' : '') + '">' + (pv ? provTile(pv, r.platform) : '<span class="tile" style="background:var(--well);color:var(--muted)">' + ic(RES_IC[x[0]] || 'search') + '</span>') + '<span class="rt">' + h(label(x[0], r)) + '<small>' + COLL_NAME[x[0]] + '</small></span></button>';
  }).join('') + (out.length > 50 ? '<div class="muted" style="padding:8px 12px">' + tn('shell.more_results', out.length - 50) + '</div>' : '') + '</div>';
}
export function welcome() {
  return '<div style="max-width:620px;margin:80px auto;text-align:center"><img src="assets/brand/stacktally.svg" width="72" height="72" alt=""><h1 style="margin-top:16px">stack<span style="color:var(--teal)">tally</span></h1><p class="sub">' + t('welcome.tagline') + '</p>' +
    (S.err ? '<div class="warnbar red" style="text-align:left">' + h(S.err) + '</div>' : '<p class="muted">' + t('welcome.loading') + '</p>') + '</div>';
}
