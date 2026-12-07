import { twoFAChip, unvDot } from '../lib/chips.js';
import { blk, copyBtn, copyable, extBtn, g3, h, ic, kpi, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { cap, d2, now } from '../lib/format.js';
import { logoImg, pmLogo, provTile } from '../lib/logos.js';
import { get, inQueue, label, link } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, tbl, toolbar } from '../lib/table.js';
import { L, S } from '../state.js';

// ---------- Tài khoản: row 1 = 3 tiles; row 2 = email -> accounts (2) + cards (1); row 3 = all accounts (3) ----------
export function vAccounts() {
  var by = S.acctBy === 'email' ? 'account' : S.acctBy, q = inQueue(), t = now();
  var html = pageHead('Tài khoản & Email', null, '<button class="btn" data-act="new" data-c="emails">' + ic('plus') + 'Thêm email</button><button class="btn pri" data-act="new" data-c="accounts">' + ic('plus') + 'Thêm tài khoản</button>');
  var no2fa = S.db.emails.filter(function (e) { return e.twoFA !== 'on'; }).length, bad = S.db.accounts.filter(function (a) { return ['restricted', 'suspended', 'recovering'].indexOf(a.status) >= 0; }).length;
  var risks = core.cardRisks(S.db, t), nRisk = risks.reduce(function (n, r) { return n + r.providers.length; }, 0);
  html += g3(
    kpi('Email', S.db.emails.length + ' email', no2fa ? no2fa + ' email chưa bật 2FA hoặc chưa rõ' : 'mọi email đã bật 2FA', 's1' + (no2fa ? ' amber' : ''), null, 'accounts') +
    kpi('Tài khoản', S.db.accounts.length + ' tài khoản', bad ? bad + ' tài khoản bị hạn chế hoặc khóa' : 'không có tài khoản nào bị khóa', 's1' + (bad ? ' red' : ''), null, 'accounts') +
    kpi('Thẻ thanh toán', S.db.paymentMethods.length + ' thẻ', nRisk ? nRisk + ' nhà cung cấp sẽ trừ vào thẻ sắp hết hạn' : 'không thẻ nào sắp hết hạn', 's1' + (nRisk ? ' red' : ''), null, 'cards'));
  var et = tbl({ key: 'emails', rows: S.db.emails, csv: null, id: function (e) { return e.id; }, open: function (e) { return 'emails:' + e.id; }, text: function (e) { return e.address; },
    cols: [{ k: 'addr', h: 'Email', sort: function (e) { return e.address; }, cell: function (e) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoImg('gmail') + copyable(e.address) + '</div>'; } },
      { k: 'accs', h: 'Tài khoản dùng email này', sort: function (e) { return S.db.accounts.filter(function (a) { return a.loginEmailId === e.id; }).length; }, cell: function (e) { var accs = S.db.accounts.filter(function (a) { return a.loginEmailId === e.id || a.recoveryEmailId === e.id; }); return accs.length ? accs.map(function (a) { return '<span class="chip acc-chip">' + provTile(a.providerId, a.platform).replace('class="logo', 'class="logo xs').replace('class="tile', 'class="tile xs') + h(label('accounts', a)) + '</span>'; }).join('') : '<span class="muted">—</span>'; } },
      { k: '2fa', h: '2FA', sort: function (e) { return e.twoFA; }, cell: function (e) { return twoFAChip(e.twoFA); } }] });
  var cards = sectionHead('cards', 'Thẻ thanh toán', S.db.paymentMethods.length, '') + S.db.paymentMethods.map(function (pm) {
    var n = S.db.subscriptions.filter(function (s) { return s.paymentMethodId === pm.id && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; }).length + S.db.domains.filter(function (d) { return d.paymentMethodId === pm.id && ['closed', 'expired'].indexOf(d.status) < 0; }).length;
    var rk = risks.find(function (r) { return r.pm.id === pm.id; });
    return lrow('<span class="logo">' + pmLogo(pm) + '</span>', h(pm.label), (pm.expMonth ? 'hết hạn ' + d2(pm.expMonth) + '/' + pm.expYear : 'chưa biết ngày hết hạn') + (rk ? ' · <span class="chip red">sắp hỏng lần trừ</span>' : ''), n + '<small>gói, domain</small>', 'paymentMethods:' + pm.id);
  }).join('');
  html += g3(blk(2, sectionHead('accounts', 'Email và tài khoản dùng nó', S.db.emails.length, '', null, null, 'acct') + toolbar('emails', [], 'email') + et, 'flat') + blk(1, cards, nRisk ? 'red' : ''));
  var CH = [{ k: '2fa', label: '2FA tắt hoặc chưa rõ', tone: 'red', f: function (a) { return a.twoFA !== 'on'; } },
    { k: 'bad', label: 'Bị hạn chế / khóa', tone: 'red', f: function (a) { return ['restricted', 'suspended', 'recovering'].indexOf(a.status) >= 0; } },
    { k: 'noemail', label: 'Chưa biết email', f: function (a) { return !a.loginEmailId; } },
    { k: 'unv', label: 'Chưa xác minh', f: function (a) { return !!q['accounts:' + a.id]; } }];
  var rows = applyChips('accounts', S.db.accounts.slice().sort(function (a, b) { return String(a.platform || '').localeCompare(String(b.platform || '')); }), CH);
  var grp = by === 'platform' ? function (a) { var k = cap(a.platform || 'khác'); return { k: k, html: '<span class="gh">' + provTile(a.providerId, a.platform) + '<b>' + h(k) + '</b></span>' }; } :
    by === 'project' ? function (a) { var p = a.projectIds && a.projectIds[0] && get('projects', a.projectIds[0]); var k = p ? p.name : 'Chưa gắn dự án'; return { k: k, html: '<span class="gh">' + ic('projects') + '<b>' + h(k) + '</b></span>' }; } : null;
  if (by === 'project') rows = rows.slice().sort(function (a, b) { var x = a.projectIds && a.projectIds[0] || '~', y = b.projectIds && b.projectIds[0] || '~'; return x < y ? -1 : x > y ? 1 : 0; });
  var table = tbl({ key: 'accounts', rows: rows, pick: true, csv: 'accounts', group: grp, id: function (a) { return a.id; }, open: function (a) { return 'accounts:' + a.id; },
    text: function (a) { var e = get('emails', a.loginEmailId); return [a.handle, a.platform, e && e.address, (get('providers', a.providerId) || {}).name].join(' '); },
    cols: [{ k: 'acc', h: 'Tài khoản', sort: function (a) { return String(a.handle || '').toLowerCase(); }, cell: function (a) { var e = get('emails', a.loginEmailId); return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + provTile(a.providerId, a.platform) + '<div><span class="nm">' + h(a.handle || (e && e.address) || a.id) + unvDot('accounts', a, q) + '</span><small>' + h(cap(a.platform || (get('providers', a.providerId) || {}).name || '')) + '</small></div>' + (a.profileUrl ? extBtn(a.profileUrl, 'Mở hồ sơ') : '') + '</div>'; } },
      { k: 'em', h: 'Email đăng nhập', sort: function (a) { var e = get('emails', a.loginEmailId); return e ? e.address : null; }, cell: function (a) { var e = get('emails', a.loginEmailId); return e ? '<span class="copyable">' + link('emails', e.id) + copyBtn(e.address, 'Chép email') + '</span>' : '<span class="muted">chưa biết</span>'; } },
      { k: 'st', h: 'Trạng thái', sort: function (a) { return a.status; }, cell: function (a) { return '<span class="chip ' + (a.status === 'active' ? 'green' : ['restricted', 'suspended'].indexOf(a.status) >= 0 ? 'red' : '') + '">' + (L.acct[a.status] || '—') + '</span>'; } },
      { k: '2fa', h: '2FA', sort: function (a) { return a.twoFA; }, cell: function (a) { return twoFAChip(a.twoFA); } },
      { k: 'proj', h: 'Dự án', cell: function (a) { return (a.projectIds || []).map(function (p) { return '<span class="chip">' + h(label('projects', get('projects', p))) + '</span>'; }).join(' ') || '<span class="muted">—</span>'; } }],
    bulk: bulkCommon('accounts').concat([bulkSelect('accounts', 'twoFA', '2FA…', [['on', 'Bật'], ['off', 'Tắt'], ['unknown', 'Chưa rõ']]), bulkSelect('accounts', 'status', 'Đổi trạng thái…', Object.keys(L.acct).map(function (k) { return [k, L.acct[k]]; })), bulkDelete('accounts')]) });
  var tabs = '<div class="viewsw">' + [['account', 'Theo tài khoản'], ['platform', 'Theo nền tảng'], ['project', 'Theo dự án']].map(function (x) { return '<button data-act="acctby" data-v="' + x[0] + '" class="' + (by === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
  html += g3(blk(3, sectionHead('accounts', 'Tất cả tài khoản', rows.length, '', tabs) + toolbar('accounts', CH, 'tài khoản') + table, 'flat'));
  return html;
}
