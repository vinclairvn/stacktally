import { autoChip, dueChip, fieldChip, metaChip, planChip, whoBlock, whoOf } from './lib/chips.js';
import { ago, kind, known, meters, needsSignin, usageRows } from './lib/rail.js';
import { cardFace } from './lib/cardface.js';
import { copyable, extBtn, h, ic, sectionHead } from './lib/dom.js';
import { fmtD, fmtDT, fmtDate, fmtMoney, fmtRep, isEmpty, now, reportCurrency } from './lib/format.js';
import { has, t, tn } from './lib/i18n.js';
import { logoOf, pmLogo, provTile } from './lib/logos.js';
import { RES_IC, accountName, aiPlan, get, label, link, planTitle, subUrl, whyText } from './lib/records.js';
import { groupName } from './lib/tracking.js';
import { COLL_NAME, L, S } from './state.js';

// ---------- drawer ----------
export var FIELDS = {
  providers: [['name', 'text'], ['kind', 'enum', 'kind'], ['merchantAliases', 'list'], ['logo', 'text'], ['billingUrl', 'text'], ['website', 'text'], ['notes', 'textarea']],
  projects: [['name', 'text'], ['kind', 'text'], ['status', 'enum', 'proj'], ['scope', 'enum', 'scope'], ['notes', 'textarea']],
  emails: [['address', 'text'], ['providerId', 'ref', 'providers'], ['recoveryEmailId', 'ref', 'emails'], ['twoFA', 'enum', 'twoFA'], ['status', 'enum', 'acct'], ['notes', 'textarea']],
  accounts: [['providerId', 'ref', 'providers'], ['platform', 'text'], ['handle', 'text'], ['profileUrl', 'text'], ['loginEmailId', 'ref', 'emails'], ['recoveryEmailId', 'ref', 'emails'], ['projectIds', 'refs', 'projects'], ['status', 'enum', 'acct'], ['twoFA', 'enum', 'twoFA'], ['createdAt', 'date'], ['lastActivityAt', 'date'], ['notes', 'textarea']],
  paymentMethods: [['label', 'text'], ['bank', 'text'], ['network', 'enum', 'net'], ['type', 'text'], ['last4', 'text'], ['expMonth', 'number'], ['expYear', 'number'], ['ownerLabel', 'text'], ['statementCloseDay', 'number'], ['dueDay', 'number'], ['status', 'enum', 'pmst'], ['notes', 'textarea']],
  subscriptions: [['name', 'text'], ['providerId', 'ref', 'providers'], ['accountId', 'ref', 'accounts'], ['plan', 'text'], ['tier', 'text'], ['category', 'enum', 'cat'], ['groupId', 'cgroup'], ['scope', 'enum', 'scope'], ['status', 'enum', 'sub'], ['cycle', 'enum', 'cycle'], ['termMonths', 'number'], ['price', 'money'], ['expectedRenewal', 'money'], ['priceVaries', 'check'], ['autoRenew', 'bool'], ['nextRenewalAt', 'date'], ['cancelsAt', 'date'], ['trialEndsAt', 'date'], ['paymentMethodId', 'ref', 'paymentMethods'], ['projectIds', 'refs', 'projects'], ['billingUrl', 'text'], ['todo', 'text'], ['todoNote', 'textarea'], ['notes', 'textarea']],
  transactions: [['type', 'enum', 'type'], ['txnAt', 'date'], ['postedAt', 'date'], ['merchant', 'text'], ['original', 'money'], ['chargedVND', 'number'], ['fees', 'number'], ['paymentMethodId', 'ref', 'paymentMethods'], ['subscriptionId', 'ref', 'subscriptions'], ['domainId', 'ref', 'domains'], ['invoiceId', 'ref', 'invoices'], ['recon', 'enum', 'recon'], ['scope', 'enum', 'scope'], ['refundOf', 'ref', 'transactions'], ['notes', 'textarea']],
  invoices: [['date', 'date'], ['plan', 'text'], ['total', 'money'], ['status', 'enum', 'inv'], ['subscriptionId', 'ref', 'subscriptions'], ['paymentMethodId', 'ref', 'paymentMethods'], ['transactionId', 'ref', 'transactions'], ['fileRef', 'text'], ['notes', 'textarea']],
  domains: [['name', 'text'], ['registrarId', 'ref', 'providers'], ['registrarAccountId', 'ref', 'accounts'], ['registeredAt', 'date'], ['expiresAt', 'date'], ['autoRenew', 'bool'], ['autoRenewAt', 'date'], ['renewalPrice', 'money'], ['paymentMethodId', 'ref', 'paymentMethods'], ['dnsProvider', 'text'], ['projectId', 'ref', 'projects'], ['status', 'enum', 'dom'], ['notes', 'textarea']],
  websites: [['name', 'text'], ['url', 'text'], ['domainId', 'ref', 'domains'], ['hostingId', 'ref', 'hostings'], ['cms', 'text'], ['projectId', 'ref', 'projects'], ['status', 'enum', 'web'], ['notes', 'textarea']],
  hostings: [['name', 'text'], ['providerId', 'ref', 'providers'], ['accountId', 'ref', 'accounts'], ['plan', 'text'], ['type', 'text'], ['subscriptionId', 'ref', 'subscriptions'], ['notes', 'textarea']],
  usageObs: [['accountId', 'ref', 'accounts'], ['observedAt', 'datetime'], ['weekPct', 'number'], ['resetWeekday', 'enum', 'wd'], ['resetTime', 'text'], ['note', 'textarea']],
  evidence: [['type', 'text'], ['ref', 'text'], ['capturedAt', 'date'], ['note', 'textarea']]
};
function showVal(c, f, r) {
  var v = r[f[0]], ty = f[1];
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="muted">—</span>';
  if (ty === 'ref') return link(f[2], v);
  if (ty === 'refs') return v.map(function (x) { return link(f[2], x); }).join(', ');
  if (ty === 'enum') return h(L[f[2]][v] || v);
  if (ty === 'money') return h(fmtMoney(v)) + (v.amount && v.currency && v.currency !== reportCurrency() ? ' <span class="muted">≈ ' + h(fmtRep(core.toReport(S.db, v, null, reportCurrency()).amount)) + '</span>' : '');
  if (ty === 'date') return fmtD(v);
  if (ty === 'datetime') return fmtDT(core.parseT(v));
  if (ty === 'bool' || ty === 'check') return v ? t('yes') : t('no');
  if (ty === 'cgroup') return h(groupName(v));
  if (ty === 'list') return h(v.join(', '));
  if (f[0] === 'chargedVND' || f[0] === 'fees') return h(fmtMoney({ amount: v, currency: 'VND' }));
  if ((f[0] === 'billingUrl' || f[0] === 'profileUrl' || f[0] === 'url') && core.safeUrl(v)) return '<a href="' + h(core.safeUrl(v)) + '" target="_blank" rel="noopener" data-act="ext">' + h(v) + '</a>';
  if (ty === 'text' && typeof v === 'string' && ['address', 'handle', 'name', 'last4', 'merchant'].indexOf(f[0]) >= 0) return copyable(v);
  return h(v);
}
// field label: f.<collection>.<field> when that collection words it differently, else f.<field>
export function flabel(c, k) { var kk = 'f.' + c + '.' + k; return has(kk) ? t(kk) : t('f.' + k); }
// drawer + editor sections: [title key, icon, section colour, fields]; fields not listed go to the folded "Advanced" section
var GROUPS = {
  subscriptions: [['grp.sub_main', 'subs', 'money', ['name', 'providerId', 'plan', 'tier', 'category', 'groupId', 'status']], ['grp.money', 'cal', 'up', ['price', 'expectedRenewal', 'priceVaries', 'cycle', 'termMonths', 'nextRenewalAt', 'trialEndsAt', 'autoRenew', 'paymentMethodId']], ['grp.acct_proj', 'accounts', 'acct', ['accountId', 'scope', 'projectIds']], ['grp.todo', 'list', 'todo', ['todo', 'todoNote']]],
  domains: [['grp.domain', 'domains', 'domain', ['name', 'registrarId', 'registrarAccountId', 'status', 'dnsProvider']], ['grp.money', 'cal', 'up', ['expiresAt', 'autoRenew', 'autoRenewAt', 'renewalPrice', 'paymentMethodId']], ['grp.project', 'projects', 'acct', ['projectId']]],
  accounts: [['grp.account', 'accounts', 'acct', ['providerId', 'platform', 'handle', 'status', 'twoFA']], ['grp.email', 'accounts', 'acct', ['loginEmailId', 'recoveryEmailId']], ['grp.project', 'projects', 'acct', ['projectIds']]],
  transactions: [['grp.txn', 'txns', 'money', ['type', 'txnAt', 'merchant', 'original', 'chargedVND', 'fees', 'paymentMethodId']], ['grp.match', 'check', 'save', ['subscriptionId', 'domainId', 'invoiceId', 'recon', 'scope']]],
  invoices: [['grp.invoice', 'doc', 'money', ['date', 'plan', 'total', 'status']], ['grp.match', 'check', 'save', ['subscriptionId', 'paymentMethodId', 'transactionId']]],
  paymentMethods: [['grp.card', 'cards', 'acct', ['label', 'bank', 'network', 'type', 'last4', 'expMonth', 'expYear', 'status']], ['grp.statement', 'cal', 'up', ['statementCloseDay', 'dueDay']]],
  emails: [['grp.email', 'accounts', 'acct', ['address', 'providerId', 'twoFA', 'status', 'recoveryEmailId']]],
  websites: [['grp.website', 'globe', 'domain', ['name', 'url', 'domainId', 'hostingId', 'cms', 'status', 'projectId']]],
  hostings: [['grp.hosting', 'globe', 'domain', ['name', 'providerId', 'accountId', 'plan', 'type', 'subscriptionId']]],
  usageObs: [['grp.usage', 'refresh', 'claude', ['accountId', 'observedAt', 'weekPct', 'resetWeekday', 'resetTime']]]
};
export function groupsOf(c) { if (GROUPS[c]) return GROUPS[c]; return [['grp.info', 'list', 'data', (FIELDS[c] || []).map(function (f) { return f[0]; }).filter(function (k) { return k !== 'notes'; })]]; }
export function restOf(c) { var used = {}; groupsOf(c).forEach(function (g) { g[3].forEach(function (k) { used[k] = 1; }); }); return (FIELDS[c] || []).filter(function (f) { return !used[f[0]]; }); }
export function fieldOf(c, k) { return (FIELDS[c] || []).find(function (f) { return f[0] === k; }); }
var STATUS_L = { subscriptions: 'sub', domains: 'dom', accounts: 'acct', emails: 'acct', projects: 'proj', invoices: 'inv' };
// The head of a plan or an account is the same three-line card as everywhere else; the price line below a plan already has its date.
function headName(c, r, status) {
  if (c !== 'subscriptions' && c !== 'accounts') return '<h2>' + h(label(c, r)) + status + '</h2>';
  var sub = c === 'accounts' && S.db.subscriptions.find(function (s) { return s.accountId === r.id && s.category === 'ai' && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; });
  var w = c === 'subscriptions' ? whoOf(r) : { name: accountName(r), plan: aiPlan(r, sub || null), email: (get('emails', r.loginEmailId) || {}).address };
  return '<h2 class="dh-w">' + whoBlock(w, { chip: status + (sub ? planChip(sub) : '') }) + '</h2>';
}
function drawerHead(c, r) {
  var logo = ['subscriptions', 'domains', 'accounts', 'hostings', 'providers', 'invoices'].indexOf(c) >= 0 && (c === 'domains' ? r.registrarId : r.providerId) ? logoOf(c, r) : c === 'paymentMethods' ? '<span class="logo">' + pmLogo(r) + '</span>' : c === 'accounts' && r.platform ? provTile(r.providerId, r.platform) : '<span class="tile" style="background:var(--navy)">' + ic(RES_IC[c] || 'list') + '</span>';
  var sl = L[STATUS_L[c]], stc = r.status && sl ? '<span class="chip ' + (['active', 'paid', 'on'].indexOf(r.status) >= 0 ? 'green' : ['canceling', 'unknown'].indexOf(r.status) >= 0 ? 'amber' : ['restricted', 'suspended', 'expired'].indexOf(r.status) >= 0 ? 'red' : '') + '">' + h(sl[r.status] || r.status) + '</span>' : '';
  var price = '';
  if (c === 'subscriptions') { var m = r.expectedRenewal || r.price, nr = core.parseT(r.nextRenewalAt), v = m && m.amount && m.currency && m.currency !== reportCurrency() ? core.toReport(S.db, m, null, reportCurrency()).amount : null;
    price = (m ? '<b class="num">' + h(fmtMoney(m)) + '</b><small>' + (r.cycle ? '/ ' + h(r.cycle === 'term' ? tn('fmt.months', r.termMonths) : L.cycle[r.cycle] || r.cycle) : '') + (v != null ? ' ≈ ' + h(fmtRep(v)) : '') + '</small>' : '') + (r.status === 'canceling' && (core.parseT(r.cancelsAt) || nr) ? '<span class="chip amber">' + t('cancel.until', { date: fmtDate(core.parseT(r.cancelsAt) || nr) }) + '</span>' : r.status === 'canceled' || r.status === 'expired' ? '' : nr ? '<span class="chip teal">' + t('dr.renews', { date: fmtDate(nr) }) + '</span>' + dueChip(nr) : ''); }
  if (c === 'domains') { var e = core.parseT(r.expiresAt); price = (r.renewalPrice ? '<b class="num">' + h(fmtMoney(r.renewalPrice)) + '</b><small>' + t('dr.per_year') + '</small>' : '<small>' + t('dr.no_price') + '</small>') + (e ? '<span class="chip teal">' + t('dr.expires', { date: fmtDate(e) }) + '</span>' + dueChip(e) : '') + autoChip(r); }
  if (c === 'transactions') price = (r.original ? '<b class="num">' + h(fmtMoney(r.original)) + '</b>' : '') + (r.chargedVND != null ? '<small>' + t('dr.bank_charged', { v: h(fmtMoney({ amount: r.chargedVND, currency: 'VND' })) }) + '</small>' : '');
  if (c === 'invoices') price = r.total ? '<b class="num">' + h(fmtMoney(r.total)) + '</b>' : '';
  return '<div class="dh">' + logo + '<div class="kind">' + h(COLL_NAME[c]) + '</div>' + headName(c, r, stc) + '</div>' + (price ? '<div class="dprice">' + price + '</div>' : '');
}
export function drawer() {
  var d = S.drawer; if (!d) return '';
  var r = get(d.c, d.id); if (!r) { S.drawer = null; return ''; }
  var c = d.c;
  var kv = function (fs) { var rows = fs.filter(function (f) { return f && !isEmpty(r[f[0]]) && !(c === 'subscriptions' && f[0] === 'nextRenewalAt' && (r.status === 'canceled' || r.status === 'expired')); }).map(function (f) { return '<dt>' + h(c === 'subscriptions' && f[0] === 'nextRenewalAt' && r.status === 'canceling' ? t('cancel.ends_on') : flabel(c, f[0])) + '</dt><dd>' + showVal(c, f, r) + fieldChip(r, f[0]) + '</dd>'; }); return rows.length ? '<dl class="kv">' + rows.join('') + '</dl>' : ''; };
  var use = c === 'accounts' ? usageRows(true).find(function (x) { return x.a.id === r.id; }) : null, signin = !!use && needsSignin(use);
  var face = c === 'paymentMethods', onFace = ['label', 'network', 'last4', 'expMonth', 'expYear'];
  var body = (face ? cardFace(r) : '') + quotaSec(use) + groupsOf(c).map(function (g) { var x = kv(g[3].filter(function (k) { return !face || onFace.indexOf(k) < 0; }).map(function (k) { return fieldOf(c, k); })); return x ? '<div class="dsec">' + sectionHead(g[1], t(g[0]), null, '', null, null, g[2]) + x + '</div>' : ''; }).join('');
  body += related(c, r);
  var m = r._meta || {}, adv = kv(restOf(c));
  if (c !== 'evidence') adv += '<h3 style="margin:12px 0 4px">' + t('dr.sources') + ' ' + metaChip(r) + '</h3><ul class="mini">' + (m.sources || []).map(function (e) { var ev = get('evidence', e); return '<li data-open="evidence:' + h(e) + '"><span>' + h(ev ? (ev.note || ev.ref) : e) + '</span><small>' + h(ev ? fmtD(ev.capturedAt) : '') + '</small>' + (ev && /^imports\//.test(ev.ref || '') ? extBtn(ev.ref, t('dr.open_source', { ref: ev.ref })) : '') + '</li>'; }).join('') + '</ul><p class="muted" style="font-size:13px">' + t('dr.first_seen', { date: fmtDT(core.parseT(m.capturedAt)) }) + (m.verifiedAt ? ' · ' + t('dr.verified_at', { date: fmtDT(core.parseT(m.verifiedAt)) }) : '') + '</p>';
  var hist = S.db.audit.filter(function (a) { return a.ref === r.id; }).slice(-12).reverse();
  if (hist.length) adv += '<h3 style="margin:12px 0 4px">' + t('dr.history') + '</h3><ul class="mini">' + hist.map(function (a) { return '<li><span class="num">' + fmtDT(core.parseT(a.at)) + '</span><span>' + h(a.op === 'create' ? t('dr.h_create') : a.op === 'delete' ? t('dr.h_delete') : t('dr.h_edit') + ' ' + (a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '')) + (a.note ? ' — ' + h(a.note) : '') + '</span><small>' + h(a.by === 'ui' ? t('dr.by_ui') : a.by) + '</small></li>'; }).join('') + '</ul>';
  adv += '<p class="muted" style="font-size:12px;margin:8px 0 0">' + t('dr.record_id') + ' <code>' + h(r.id) + '</code></p>';
  body += '<details class="dsec"><summary>' + sectionHead('settings', t('dr.advanced'), null, '', null, null, 'data') + '</summary>' + adv + '</details>';
  var pay = c === 'subscriptions' ? core.safeUrl(subUrl(r)) : c === 'domains' ? core.safeUrl((get('providers', r.registrarId) || {}).billingUrl) : null;
  var paid = c === 'subscriptions' && core.payOps(S.db, r.id, {}).ok ? '<button class="btn sm pri" data-act="paid" data-s="' + h(r.id) + '" title="' + h(t('paid.paid_title')) + '">' + ic('check') + t('paid.paid') + '</button>' : '';
  var acts = '<div class="row" style="margin-top:12px;gap:8px">' + (signin ? '<button class="btn sm pri" id="dr-signin" data-act="usage-signin" data-v="' + h(r.id) + '"' + (S.usageBusy ? ' disabled' : '') + '>' + ic('ext') + h(t('ai.sg_go')) + '</button>' : '') + (c !== 'evidence' ? '<button class="btn sm" data-act="edit">' + ic('pen') + t('dr.edit') + '</button>' : '') + paid + planActs(c, r, d) + (pay ? '<a class="btn sm' + (paid ? '' : ' pri') + '" data-act="ext" href="' + h(pay) + '" target="_blank" rel="noopener">' + ic('ext') + t('dr.open_billing') + '</a>' : '') + (r._meta && r._meta.status !== 'verified' ? '<button class="btn sm" data-act="verify" data-ref="' + c + ':' + h(r.id) + '">' + ic('check') + t('tb.verify') + '</button>' : '') + (c === 'accounts' && ['claude', 'chatgpt'].includes(r.platform) ? '<button class="btn sm" data-act="new-obs" data-v="' + h(r.id) + '">' + t('dr.record_usage') + '</button>' : '') + '<span class="sp"></span><button class="btn sm ghost danger" data-act="del">' + t('tb.delete') + '</button></div>' + (signin ? '<p class="dr-note">' + h(t('dr.signin_note')) + '</p>' : '');
  return '<div class="scrim" data-act="close"></div><aside class="drawer"><div class="drawer-h"><div style="flex:1;min-width:0">' + drawerHead(c, r) + acts + '</div><button class="x" data-act="close" aria-label="' + h(t('shell.close')) + '">×</button>' + cancelAsk(c, r, d) + '</div><div class="drawer-b">' + body + '</div></aside>';
}
// the status of a listed record; a plan that runs to the end of its period says until when
function statusText(coll, x) {
  var st = L.sub[x.status] || L.acct[x.status] || '', end = x.status === 'canceling' && coll === 'subscriptions' ? core.parseT(x.cancelsAt) || core.parseT(x.nextRenewalAt) : null;
  return end ? t('cancel.list_until', { status: st, date: fmtDate(end) }) : st;
}
// Cancel renewal / renew again / reactivate, on a plan only. "Cancel renewal" opens a choice below the buttons (d.ask) instead of a browser dialog.
function planActs(c, r, d) {
  if (c !== 'subscriptions') return '';
  if (['active', 'trial'].indexOf(r.status) >= 0) return '<button class="btn sm" data-act="cancel-ask">' + ic('alert') + t('cancel.btn') + '</button>';
  if (r.status === 'canceling') return '<button class="btn sm" data-act="resume" data-s="' + h(r.id) + '">' + ic('refresh') + t('cancel.resume') + '</button>';
  if (r.status === 'canceled') return '<button class="btn sm" data-act="resume" data-s="' + h(r.id) + '">' + ic('refresh') + t('cancel.reactivate') + '</button>';
  return '';
}
function cancelAsk(c, r, d) {
  if (c !== 'subscriptions' || !d.ask || ['active', 'trial'].indexOf(r.status) < 0) return '';
  var nr = core.parseT(r.nextRenewalAt);
  return '<div class="ask" role="group" aria-label="' + h(t('cancel.ask', { name: planTitle(r) })) + '"><b>' + h(t('cancel.ask', { name: planTitle(r) })) + '</b>' +
    (nr ? '<button class="btn opt" data-act="cancel-go" data-s="' + h(r.id) + '" data-v="end"><span><b>' + h(t('cancel.use_until', { date: fmtDate(nr) })) + '</b><small>' + h(t('cancel.use_until_sub')) + '</small></span></button>' : '') +
    '<button class="btn opt danger" data-act="cancel-go" data-s="' + h(r.id) + '" data-v="now"><span><b>' + h(t('cancel.stop_now')) + '</b></span></button><button class="btn sm txt" data-act="cancel-no">' + h(t('cancel.keep')) + '</button></div>';
}
// the price of a plan over time, newest first (core.priceHistory: audit log, invoices, bank charges); shown from two points on
export function priceHistoryList(r) {
  var ph = core.priceHistory(S.db, r.id); if (ph.length < 2) return '';
  return '<div class="sec"><h3>' + h(t('ph.title')) + ' <span class="chip">' + ph.length + '</span></h3><ul class="mini">' + ph.map(function (p, i) {
    var q = ph[i - 1], pct = q && q.currency === p.currency ? Math.round((p.amount / q.amount - 1) * 1000) / 10 : null;
    return '<li><span class="num">' + h(fmtDate(p.at)) + '</span><b class="num">' + h(fmtMoney(p)) + '</b><small>' + h(t('ph.src.' + p.source)) + (pct ? ' · ' + (pct > 0 ? '+' : '') + pct + '%' : '') + '</small></li>';
  }).reverse().slice(0, 8).join('') + '</ul></div>';
}
// The quota of an account, first in its panel: how much is used, when it starts again, how old the number is.
function quotaSec(row) {
  if (!row || (!row.u.obs && ['claude', 'chatgpt'].indexOf(row.a.platform) < 0)) return '';
  var seen = row.u.windows.filter(function (w) { return w.value != null; }).sort(function (a, b) { return a.observedAt - b.observedAt; })[0];
  var free = ((row.u.obs && row.u.obs.limitResets) || []).filter(function (y) { return !y.expiresAt || core.parseT(y.expiresAt) > now(); });
  return '<div class="dsec">' + sectionHead('gauge', t('dr.quota'), null, '', row.a.platform === 'claude' ? extBtn('https://claude.ai/settings/usage', t('cl.open_usage')) : '') + (seen ? meters(row.u, kind(row) === 'old') : '<p class="muted">' + h(t('ai.no_number')) + '</p>') +
    '<div class="row dr-q">' + row.chip + (seen ? '<small class="muted">' + h(t('dr.seen', { ago: ago(seen.observedAt) })) + '</small>' : '') +
    (free.length ? '<span class="chip teal" title="' + h(t('cl.resets_title')) + '">' + h(tn('cl.resets_n', free.length, { kind: free[0].kind, date: fmtD(free[0].expiresAt) })) + '</span>' : '') + '</div></div>';
}
function related(c, r) {
  var out = '';
  function list(title, coll, items) { if (!items.length) return ''; return '<div class="sec"><h3>' + h(title) + ' <span class="chip">' + items.length + '</span></h3><ul class="mini">' + items.map(function (x) { return '<li data-open="' + coll + ':' + h(x.id) + '">' + h(label(coll, x)) + '<small>' + h(x.status ? statusText(coll, x) : x.recon ? L.recon[x.recon] : '') + '</small></li>'; }).join('') + '</ul></div>'; }
  var db = S.db;
  if (c === 'emails') { out += list(t('dr.rel_accounts_email'), 'accounts', db.accounts.filter(function (a) { return a.loginEmailId === r.id || a.recoveryEmailId === r.id; })); out += list(t('dr.rel_plans_of_accounts'), 'subscriptions', db.subscriptions.filter(function (s) { var a = get('accounts', s.accountId); return a && a.loginEmailId === r.id; })); }
  if (c === 'accounts') {
    out += list(t('grp.plan'), 'subscriptions', db.subscriptions.filter(function (s) { return s.accountId === r.id; }));
    out += list(t('dr.rel_usage'), 'usageObs', db.usageObs.filter(function (o) { return o.accountId === r.id; }).sort(function (a, b) { return core.parseT(b.observedAt) - core.parseT(a.observedAt); }));
  }
  if (c === 'subscriptions') out += priceHistoryList(r);
  if (c === 'subscriptions') { out += list(t('grp.invoice'), 'invoices', db.invoices.filter(function (x) { return x.subscriptionId === r.id; }).sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); })); out += list(t('f.transactionId'), 'transactions', db.transactions.filter(function (x) { return x.subscriptionId === r.id; })); }
  if (c === 'paymentMethods') out += list(t('dr.rel_plans_card'), 'subscriptions', db.subscriptions.filter(function (s) { return s.paymentMethodId === r.id; }));
  if (c === 'projects') { out += list(t('grp.plan'), 'subscriptions', db.subscriptions.filter(function (s) { return (s.projectIds || []).indexOf(r.id) >= 0; })); out += list(t('grp.account'), 'accounts', db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(r.id) >= 0; })); out += list(t('grp.website'), 'websites', db.websites.filter(function (w) { return w.projectId === r.id; })); out += list(t('grp.domain'), 'domains', db.domains.filter(function (d) { return d.projectId === r.id; })); }
  if (c === 'providers') { out += list(t('grp.account'), 'accounts', db.accounts.filter(function (a) { return a.providerId === r.id; })); out += list(t('grp.plan'), 'subscriptions', db.subscriptions.filter(function (s) { return s.providerId === r.id; })); }
  if (c === 'evidence') { COLLECTIONS_UI.forEach(function (cc) { out += list(t('dr.rel_uses_source', { name: COLL_NAME[cc] }), cc, db[cc].filter(function (x) { return x._meta && (x._meta.sources || []).indexOf(r.id) >= 0; })); }); }
  if (c === 'hostings') out += list(t('grp.website'), 'websites', db.websites.filter(function (w) { return w.hostingId === r.id; }));
  if (c === 'transactions' && r.recon !== 'matched') { var cand = core.matchCandidates(db, r); if (cand.length) out += '<div class="sec"><h3>' + t('dr.suggest') + '</h3><ul class="mini">' + cand.map(function (x) { return '<li><button class="btn sm" data-act="match" data-t="' + h(r.id) + '" data-s="' + h(x.sub.id) + '">' + t('dr.match') + '</button><b>' + h(planTitle(x.sub)) + '</b><small>' + h(t('dr.score', { n: x.score, why: whyText(x.why) })) + '</small></li>'; }).join('') + '</ul></div>'; }
  return out;
}
var COLLECTIONS_UI = ['providers', 'emails', 'accounts', 'paymentMethods', 'subscriptions', 'invoices', 'transactions', 'usageObs', 'domains', 'websites', 'hostings', 'projects'];
