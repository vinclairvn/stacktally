import { arrange } from '../arrange.js';
import { twoFAChip, unvDot } from '../lib/chips.js';
import { blk, copyBtn, copyable, extBtn, h, ic, kpi, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { cap, d2, now } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoImg, pmLogo, provTile } from '../lib/logos.js';
import { get, inQueue, label, link } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, tbl, toolbar } from '../lib/table.js';
import { L, S } from '../state.js';

// ---------- Accounts: row 1 = 3 tiles; row 2 = email -> accounts (2) + cards (1); row 3 = all accounts (3) ----------
export function vAccounts() {
  var by = S.acctBy === 'email' ? 'account' : S.acctBy, q = inQueue(), t = now();
  var html = pageHead(tr('nav.accounts'), null, '<button class="btn" data-act="new" data-c="emails">' + ic('plus') + tr('acc.add_email') + '</button><button class="btn pri" data-act="new" data-c="accounts">' + ic('plus') + tr('acc.add_account') + '</button>');
  var no2fa = S.db.emails.filter(function (e) { return e.twoFA !== 'on'; }).length, bad = S.db.accounts.filter(function (a) { return ['restricted', 'suspended', 'recovering'].indexOf(a.status) >= 0; }).length;
  var risks = core.cardRisks(S.db, t), nRisk = risks.reduce(function (n, r) { return n + r.providers.length; }, 0);
  var B = [{ id: 'k_email', w: 1, stretch: true, html: kpi(tr('acc.k_email'), tn('tb.u.email', S.db.emails.length), no2fa ? tn('acc.no2fa', no2fa) : tr('acc.all2fa'), 's1' + (no2fa ? ' amber' : ''), null, 'accounts') },
    { id: 'k_accounts', w: 1, stretch: true, html: kpi(tr('col.account'), tn('tb.u.account', S.db.accounts.length), bad ? tn('acc.bad', bad) : tr('acc.none_bad'), 's1' + (bad ? ' red' : ''), null, 'accounts') },
    { id: 'k_cards', w: 1, stretch: true, html: kpi(tr('acc.k_cards'), tn('acc.n_cards', S.db.paymentMethods.length), nRisk ? tn('acc.risk_cards', nRisk) : tr('acc.no_card_risk'), 's1' + (nRisk ? ' red' : ''), null, 'cards') }];
  var et = tbl({ key: 'emails', rows: S.db.emails, csv: null, id: function (e) { return e.id; }, open: function (e) { return 'emails:' + e.id; }, text: function (e) { return e.address; },
    cols: [{ k: 'addr', h: 'col.email', sort: function (e) { return e.address; }, cell: function (e) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoImg('gmail') + copyable(e.address) + '</div>'; } },
      { k: 'accs', h: 'col.accounts_using', sort: function (e) { return S.db.accounts.filter(function (a) { return a.loginEmailId === e.id; }).length; }, cell: function (e) { var accs = S.db.accounts.filter(function (a) { return a.loginEmailId === e.id || a.recoveryEmailId === e.id; }); return accs.length ? accs.map(function (a) { return '<span class="chip acc-chip">' + provTile(a.providerId, a.platform).replace('class="logo', 'class="logo xs').replace('class="tile', 'class="tile xs') + h(label('accounts', a)) + '</span>'; }).join('') : '<span class="muted">—</span>'; } },
      { k: '2fa', h: 'col.twofa', sort: function (e) { return e.twoFA; }, cell: function (e) { return twoFAChip(e.twoFA); } }] });
  var cards = sectionHead('cards', tr('acc.k_cards'), S.db.paymentMethods.length, '') + S.db.paymentMethods.map(function (pm) {
    var n = S.db.subscriptions.filter(function (s) { return s.paymentMethodId === pm.id && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; }).length + S.db.domains.filter(function (d) { return d.paymentMethodId === pm.id && ['closed', 'expired'].indexOf(d.status) < 0; }).length;
    var rk = risks.find(function (r) { return r.pm.id === pm.id; });
    return lrow('<span class="logo">' + pmLogo(pm) + '</span>', h(pm.label), (pm.expMonth ? tr('dr.card_expires', { date: d2(pm.expMonth) + '/' + pm.expYear }) : tr('acc.no_expiry')) + (rk ? ' · <span class="chip red">' + tr('acc.will_fail') + '</span>' : ''), n + '<small>' + tr('acc.plans_domains') + '</small>', 'paymentMethods:' + pm.id);
  }).join('');
  B.push({ id: 'emails', w: 2, html: blk(2, sectionHead('accounts', tr('acc.emails_accounts'), S.db.emails.length, '', null, null, 'acct') + toolbar('emails', [], 'tb.u.email') + et, 'flat') }, { id: 'cards', w: 1, html: blk(1, cards, nRisk ? 'red' : '') });
  var CH = [{ k: '2fa', label: tr('acc.c_2fa'), tone: 'red', f: function (a) { return a.twoFA !== 'on'; } },
    { k: 'bad', label: tr('acc.c_bad'), tone: 'red', f: function (a) { return ['restricted', 'suspended', 'recovering'].indexOf(a.status) >= 0; } },
    { k: 'noemail', label: tr('acc.c_noemail'), f: function (a) { return !a.loginEmailId; } },
    { k: 'unv', label: L.meta.unverified, f: function (a) { return !!q['accounts:' + a.id]; } }];
  var rows = applyChips('accounts', S.db.accounts.slice().sort(function (a, b) { return String(a.platform || '').localeCompare(String(b.platform || '')); }), CH);
  var grp = by === 'platform' ? function (a) { var k = cap(a.platform || tr('acc.other_platform')); return { k: k, html: '<span class="gh">' + provTile(a.providerId, a.platform) + '<b>' + h(k) + '</b></span>' }; } :
    by === 'project' ? function (a) { var p = a.projectIds && a.projectIds[0] && get('projects', a.projectIds[0]); var k = p ? p.name : tr('acc.no_project'); return { k: k, html: '<span class="gh">' + ic('projects') + '<b>' + h(k) + '</b></span>' }; } : null;
  if (by === 'project') rows = rows.slice().sort(function (a, b) { var x = a.projectIds && a.projectIds[0] || '~', y = b.projectIds && b.projectIds[0] || '~'; return x < y ? -1 : x > y ? 1 : 0; });
  var table = tbl({ key: 'accounts', rows: rows, pick: true, csv: 'accounts', group: grp, id: function (a) { return a.id; }, open: function (a) { return 'accounts:' + a.id; },
    text: function (a) { var e = get('emails', a.loginEmailId); return [a.handle, a.platform, e && e.address, (get('providers', a.providerId) || {}).name].join(' '); },
    cols: [{ k: 'acc', h: 'col.account', sort: function (a) { return String(a.handle || '').toLowerCase(); }, cell: function (a) { var e = get('emails', a.loginEmailId); return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + provTile(a.providerId, a.platform) + '<div><span class="nm">' + h(a.handle || (e && e.address) || a.id) + unvDot('accounts', a, q) + '</span><small>' + h(cap(a.platform || (get('providers', a.providerId) || {}).name || '')) + '</small></div>' + (a.profileUrl ? extBtn(a.profileUrl, tr('acc.open_profile')) : '') + '</div>'; } },
      { k: 'em', h: 'col.login_email', sort: function (a) { var e = get('emails', a.loginEmailId); return e ? e.address : null; }, cell: function (a) { var e = get('emails', a.loginEmailId); return e ? '<span class="copyable">' + link('emails', e.id) + copyBtn(e.address, tr('cl.copy_email')) + '</span>' : '<span class="muted">' + tr('acc.unknown') + '</span>'; } },
      { k: 'st', h: 'col.status', sort: function (a) { return a.status; }, cell: function (a) { return '<span class="chip ' + (a.status === 'active' ? 'green' : ['restricted', 'suspended'].indexOf(a.status) >= 0 ? 'red' : '') + '">' + (L.acct[a.status] || '—') + '</span>'; } },
      { k: '2fa', h: 'col.twofa', sort: function (a) { return a.twoFA; }, cell: function (a) { return twoFAChip(a.twoFA); } },
      { k: 'proj', h: 'col.project', cell: function (a) { return (a.projectIds || []).map(function (p) { return '<span class="chip">' + h(label('projects', get('projects', p))) + '</span>'; }).join(' ') || '<span class="muted">—</span>'; } }],
    bulk: bulkCommon('accounts').concat([bulkSelect('accounts', 'twoFA', '2FA…', Object.keys(L.twoFA).map(function (k) { return [k, L.twoFA[k]]; })), bulkSelect('accounts', 'status', tr('bulk.status'), Object.keys(L.acct).map(function (k) { return [k, L.acct[k]]; })), bulkDelete('accounts')]) });
  var tabs = '<div class="viewsw">' + [['account', tr('acc.by_account')], ['platform', tr('acc.by_platform')], ['project', tr('acc.by_project')]].map(function (x) { return '<button data-act="acctby" data-v="' + x[0] + '" class="' + (by === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
  B.push({ id: 'all', w: 3, html: blk(3, sectionHead('accounts', tr('acc.all'), rows.length, '', tabs) + toolbar('accounts', CH, 'tb.u.account') + table, 'flat') });
  return html + arrange('accounts', B);
}
