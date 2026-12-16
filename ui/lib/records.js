import { h, ic } from './dom.js';
import { approx, cap, d2, fmtD, fmtMoney, fmtRep, now, reportCurrency } from './format.js';
import { t } from './i18n.js';
import { L, S } from '../state.js';

// the expiry of a card as MM/YYYY; only numbers are shown, a stored value of any other kind gives ''
export function cardExp(p) { var m = Number(p.expMonth), y = Number(p.expYear); return p.expMonth && p.expYear && isFinite(m) && isFinite(y) ? d2(m) + '/' + y : ''; }
// money converted to the report currency: {amount, estimated, ...}; amount null = no rate
export function rep(m, atMs) { return core.toReport(S.db, m, atMs == null ? null : atMs, reportCurrency()); }
export function moneyCell(m, atMs) {
  if (!m || m.amount == null) return '<span class="muted">—</span>';
  if (!m.currency || m.currency === reportCurrency() || !m.amount) return '<b class="num">' + h(fmtMoney(m)) + '</b>';
  var v = rep(m, atMs);
  return '<b class="num">' + h(fmtMoney(m)) + '</b><small class="num">' + (v.amount == null ? t('rec.no_rate') : '≈ ' + fmtRep(v.amount)) + '</small>';
}
// The two money columns of a table: "Original" = what the provider charges, in its own currency; "≈ <report currency>" = the same charge converted
// (core.convertColumn rounds each row, so the column adds up to its total). With no rate the cell says so; with no price it is a dash.
export function origCell(m, varies) { return !m || m.amount == null ? '<span class="muted">—</span>' : '<span class="num orig">' + (varies ? '≈ ' : '') + h(fmtMoney(m)) + '</span>'; }
export function repCell(r) {
  if (r && r.amount != null) return '<b class="num">' + (r.varies ? '≈ ' : '') + h(fmtRep(r.amount)) + '</b>';
  if (r && r.missingFx) return '<span class="muted">' + t('rec.no_rate') + '</span>';
  return '<span class="muted">—</span>';
}
// The monthly cost of a plan as an entry for core.convertColumn: only live plans are summed (undefined = not part of the sum); no price or no rate = null.
export function planMonthly(s) {
  if (['active', 'trial'].indexOf(s.status) < 0) return { entry: undefined };
  var mc = core.monthlyCost(S.db, s, reportCurrency());
  return mc.unknown ? { entry: null, missingFx: !!mc.missingFx } : { entry: { amount: mc.amount, currency: reportCurrency(), estimated: s.priceVaries === true } };
}
export function totalText(total) { return approx(total) + fmtRep(total.amount); }
function ix() { return S._ix || (S._ix = core.index(S.db)); }
export function get(c, id) { return id ? ix()[c][id] : null; }
// One way of naming accounts and plans on every screen; the rules are in the core.
export const accountName = a => core.accountName(S.db, a, ix());
export const planWho = s => core.planWho(S.db, s, ix());
export const planTitle = s => core.planTitle(S.db, s, ix());
// A plan on its way out, or gone: shown faded wherever it is listed.
export const leaving = s => !!s && ['canceling', 'canceled', 'expired'].includes(s.status);
export const aiPlan = (a, s) => core.aiPlan(S.db, a, s, ix());
// A registrar or a shop account keeps the name typed for it, shared or not: the brand beside it tells them apart.
const accountTitle = a => a.platform === 'claude' || a.platform === 'chatgpt' ? accountName(a) : a.handle || accountName(a);
const accountBrand = a => aiPlan(a) || (a.platform ? cap(a.platform) : '');
export function label(c, r) {
  if (!r) return '—';
  switch (c) {
    case 'subscriptions': return planTitle(r);
    case 'providers': case 'projects': case 'domains': case 'websites': case 'hostings': return r.name || r.id;
    case 'emails': return r.address;
    case 'accounts': return [accountTitle(r), accountBrand(r)].filter(Boolean).join(' \u00b7 ');
    case 'paymentMethods': return r.label;
    case 'transactions': return fmtD(r.postedAt || r.txnAt) + ' · ' + (r.merchant || '');
    case 'invoices': return fmtD(r.date) + ' · ' + fmtMoney(r.total) + (r.plan ? ' · ' + r.plan : '');
    case 'usageObs': return fmtD(r.observedAt) + ' · ' + (r.weekPct == null ? '?' : r.weekPct + '%');
    case 'evidence': return r.note || r.ref || r.id;
  }
  return r.id;
}
export function link(c, id, text) { if (!id) return '<span class="muted">—</span>'; var r = get(c, id); var tx = text || label(c, r) || id; return '<a href="#" data-open="' + c + ':' + h(id) + '" title="' + h(tx) + '">' + h(tx) + '</a>'; }
export function subUrl(s) { if (!s) return null; if (s.billingUrl) return s.billingUrl; var p = get('providers', s.providerId); return p && p.billingUrl || null; }
// rows for the concentration risks (Today to-do group and Settings)
// today = only what needs action now (red/amber, not the standing backup reminder); Settings shows all
export function riskRows(today) {
  var tm = now(), risks = core.concentrationRisks(S.db, tm, S.info || {}).filter(function (r) { return !today || (r.level !== 'info' && r.kind !== 'backup_one_place'); });
  function row(icon, tone, what, sub, open) { return '<div class="trow"' + (open ? ' data-open="' + h(open) + '"' : '') + '><span class="tile" style="background:' + (tone === 'red' ? 'var(--red)' : tone === 'amber' ? 'var(--amber)' : 'var(--teal)') + ';color:' + (tone === 'amber' ? '#14213D' : '#fff') + '">' + ic(icon) + '</span><div class="tw"><b>' + what + '</b><small>' + sub + '</small></div></div>'; }
  return risks.map(function (r) {
    if (r.kind === 'email_hub') return row('accounts', r.level, h(t('risk.email_hub', { email: r.email.address, n: r.n })), t('risk.email_hub.sub', { n: r.n }) + ' ' + t(r.email.twoFA === 'on' ? 'risk.email_hub.on' : 'risk.email_hub.off'), 'emails:' + r.email.id);
    if (r.kind === 'self_recovery') return row('accounts', r.level, t('risk.self_recovery', { n: r.n }), t('risk.self_recovery.sub'), null);
    if (r.kind === 'card_hub') return row('cards', r.level, h(t('risk.card_hub', { label: r.pm.label, n: r.n, pct: Math.round(r.share * 100) })), t('risk.card_hub.sub', { n: r.n }) + (r.expiresInDays != null && r.expiresInDays <= 90 ? ' ' + t('risk.card_hub.days', { d: Math.max(0, r.expiresInDays) }) : '') + ' ' + t('risk.card_hub.move'), 'paymentMethods:' + r.pm.id);
    if (r.kind === 'registrar_hub') { var pv = get('providers', r.registrarId), ac = r.accountId && get('accounts', r.accountId); return row('domains', r.level, h(t('risk.registrar_hub', { name: (pv ? pv.name : t('risk.registrar')) + (ac && ac.handle ? ' · ' + ac.handle : ''), n: r.n })), t('risk.registrar_hub.sub', { n: r.n }), r.accountId ? 'accounts:' + r.accountId : null); }
    if (r.kind === 'secrets_with_data') return row('alert', r.level, t('risk.secrets'), t('risk.secrets.sub'), null);
    if (r.kind === 'backup_one_place') return row('folder', r.level, t('risk.backup'), t('risk.backup.sub'), null);
    return '';
  }).filter(Boolean);
}
// match hints from the core are codes (merchant, same_card, ...)
export function whyText(why) { return why.map(function (w) { return t('why.' + w); }).join(', '); }
// savings hint -> sentence (the core returns kind + params)
export function hintText(x) {
  var p = x.params || {};
  if (x.kind === 'price_up') return t(x.sub ? 'hint.price_up' : 'hint.price_up_domain', { next: fmtMoney(p.next), last: fmtMoney(p.last) });
  if (x.kind === 'unknown_status') return t('hint.unknown_status', { next: fmtMoney(p.next) });
  // With no project made yet, "no project attached" is true of every domain and says nothing.
  if (x.kind === 'no_website' && !(S.db.projects || []).length) return t('hint.no_website_only');
  return t('hint.' + x.kind);
}
// ---------- derived ----------
export function claudeAccounts() {
  var t = now();
  return S.db.accounts.filter(function (a) { return a.platform === 'claude' && a.status !== 'closed'; }).map(function (a) {
    var st = core.claudeStatus(S.db, a.id, t), sub = S.db.subscriptions.find(function (s) { return s.accountId === a.id && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; });
    return { a: a, st: st, sub: sub, email: get('emails', a.loginEmailId) };
  }).sort(function (x, y) {
    var o = { ready: 0, likely_reset: 1, low: 2, no_pct: 3, limited: 4, no_data: 5 };
    return (o[x.st.state] - o[y.st.state]) || ((x.st.resetAt || 0) - (y.st.resetAt || 0));
  });
}
// The verify queue as one entry per name: a provider and the plans or domains that point to it (Netflix the provider, Netflix the plan) are one entry.
// [{ name, pv (the provider record or null), items }] in queue order.
export function verifyGroups(vq) {
  var by = {}, out = [];
  vq.forEach(function (x) {
    var pv = x.c === 'providers' ? x.rec : get('providers', x.c === 'domains' ? x.rec.registrarId : x.rec.providerId);
    var name = pv ? String(pv.name).replace(' API Platform', '').replace(' Registrar', '') : label(x.c, x.rec), k = name.trim().toLowerCase();
    if (!by[k]) { by[k] = { name: name, pv: pv || null, items: [] }; out.push(by[k]); }
    if (!by[k].pv && pv) by[k].pv = pv;
    by[k].items.push(x);
  });
  return out;
}
export function counts() {
  var vq = core.verificationQueue(S.db, now());
  var unmatched = S.db.transactions.filter(function (t) { return ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected'].indexOf(t.recon) >= 0; }).length;
  var disputed = S.db.transactions.filter(function (t) { return t.recon === 'disputed'; }).length;
  var dec = core.renewalDecisions(S.db, now()), risk = core.cardRisks(S.db, now()).reduce(function (n, r) { return n + r.providers.length; }, 0);
  var act = dec.pending.length + dec.todos.length + risk + S.db.subscriptions.filter(function (s) { return s.todo; }).length;
  return { verify: vq.length, vq: vq, unmatched: unmatched, disputed: disputed, act: act };
}
export var RES_IC = { emails: 'accounts', paymentMethods: 'cards', invoices: 'doc', transactions: 'txns', websites: 'domains', projects: 'projects' };
export function nextDateOf(c, r) { var t = c === 'domains' ? (r.autoRenew === true && r.autoRenewAt ? core.parseT(r.autoRenewAt) : core.parseT(r.expiresAt)) : core.parseT(r.nextRenewalAt); return t; }
export function decisionOf(c, r) { var t = nextDateOf(c, r); return t != null && r.renewDecision && r.renewDecision.for === core.dayKey(t) ? r.renewDecision.value : null; }
export function pmOpts() { return S.db.paymentMethods.map(function (p) { return [p.id, p.label]; }); }
export function inQueue() { var m = {}; core.verificationQueue(S.db, now()).forEach(function (x) { m[x.c + ':' + x.rec.id] = 1; }); return m; }
export function budgetName(b) { return b.scope === 'category' ? (L.cat[b.key] || b.key) : b.scope === 'project' ? label('projects', get('projects', b.key)) : (L.scope[b.key] || b.key); }
// A schedule event's price as an entry for core.convertColumn: a price that changes every month is a typical amount, so it carries the estimate mark.
export function moneyOf(e) { return e.money && e.varies ? Object.assign({}, e.money, { estimated: true }) : e.money || null; }
// Every hosting the person has: its plans, then the places recorded without a plan (no price, no date yet).
export function hostPlans(all) { return S.db.subscriptions.filter(s => s.category === 'hosting' && core.groupOfPlan(s) === 'domains' && (all || !['canceled', 'expired'].includes(s.status))); }
export function bareHosts() { return S.db.hostings.filter(x => !get('subscriptions', x.subscriptionId)); }
export function liveDomains() { return S.db.domains.filter(d => !['closed', 'expired'].includes(d.status)); }
