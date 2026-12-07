import { h, ic } from './dom.js';
import { cap, fmtD, fmtMoney, fmtVND, now } from './format.js';
import { L, S } from '../state.js';

export function moneyCell(m, atMs) {
  if (!m || m.amount == null) return '<span class="muted">—</span>';
  if (m.currency === 'VND' || !m.currency) return '<b class="num">' + fmtVND(m.amount) + '</b>';
  var v = core.toVND(S.db, m, atMs);
  return '<b class="num">' + h(fmtMoney(m)) + '</b><small class="num">' + (v.vnd == null ? 'chưa có tỷ giá' : '≈ ' + fmtVND(v.vnd)) + '</small>';
}
function ix() { return S._ix || (S._ix = core.index(S.db)); }
export function get(c, id) { return id ? ix()[c][id] : null; }
export function label(c, r) {
  if (!r) return '—';
  switch (c) {
    case 'providers': case 'projects': case 'subscriptions': case 'domains': case 'websites': case 'hostings': return r.name || r.id;
    case 'emails': return r.address;
    case 'accounts': var e = get('emails', r.loginEmailId); return (r.platform ? cap(r.platform) + ' · ' : '') + (r.handle && r.platform !== 'claude' && r.platform !== 'chatgpt' ? r.handle : e ? e.address : r.handle || r.id);
    case 'paymentMethods': return r.label;
    case 'transactions': return fmtD(r.postedAt || r.txnAt) + ' · ' + (r.merchant || '');
    case 'invoices': return fmtD(r.date) + ' · ' + fmtMoney(r.total) + (r.plan ? ' · ' + r.plan : '');
    case 'usageObs': return fmtD(r.observedAt) + ' · ' + (r.weekPct == null ? '?' : r.weekPct + '%');
    case 'evidence': return r.note || r.ref || r.id;
  }
  return r.id;
}
export function link(c, id, text) { if (!id) return '<span class="muted">—</span>'; var r = get(c, id); return '<a href="#" data-open="' + c + ':' + h(id) + '">' + h(text || label(c, r) || id) + '</a>'; }
export function subUrl(s) { if (!s) return null; if (s.billingUrl) return s.billingUrl; var p = get('providers', s.providerId); return p && p.billingUrl || null; }
// rows for "Rủi ro dồn một chỗ" (Today to-do group and Settings)
// today = only what needs action now (red/amber, not the standing backup reminder); Settings shows all
export function riskRows(today) {
  var t = now(), risks = core.concentrationRisks(S.db, t, S.info || {}).filter(function (r) { return !today || (r.level !== 'info' && r.kind !== 'backup_one_place'); });
  function row(icon, tone, what, sub, open) { return '<div class="trow"' + (open ? ' data-open="' + h(open) + '"' : '') + '><span class="tile" style="background:' + (tone === 'red' ? 'var(--red)' : tone === 'amber' ? 'var(--amber)' : 'var(--teal)') + ';color:' + (tone === 'amber' ? '#14213D' : '#fff') + '">' + ic(icon) + '</span><div class="tw"><b>' + what + '</b><small>' + sub + '</small></div></div>'; }
  return risks.map(function (r) {
    if (r.kind === 'email_hub') return row('accounts', r.level, h(r.email.address) + ' đăng nhập ' + r.n + ' tài khoản', 'Mất email này là mất cả ' + r.n + ' tài khoản. ' + (r.email.twoFA === 'on' ? '2FA đã bật: cất mã khôi phục ở nơi khác máy này.' : 'Email chưa bật 2FA: bật ngay.'), 'emails:' + r.email.id);
    if (r.kind === 'self_recovery') return row('accounts', r.level, r.n + ' tài khoản dùng chính email đăng nhập làm email khôi phục', 'Mất email đó thì không còn đường lấy lại. Đặt một email khôi phục khác.', null);
    if (r.kind === 'card_hub') return row('cards', r.level, h(r.pm.label) + ' trả ' + r.n + ' khoản, khoảng ' + Math.round(r.share * 100) + '% tiền định kỳ', 'Thẻ hết hạn hoặc bị khóa thì ' + r.n + ' khoản cùng lỗi một lúc.' + (r.expiresInDays != null && r.expiresInDays <= 90 ? ' Thẻ còn ' + Math.max(0, r.expiresInDays) + ' ngày là hết hạn.' : '') + ' Chuyển bớt vài khoản sang thẻ thứ hai.', 'paymentMethods:' + r.pm.id);
    if (r.kind === 'registrar_hub') { var pv = get('providers', r.registrarId), ac = r.accountId && get('accounts', r.accountId); return row('domains', r.level, h((pv ? pv.name : 'Nhà đăng ký') + (ac && ac.handle ? ' · ' + ac.handle : '')) + ': một tài khoản giữ ' + r.n + ' domain', 'Mất đăng nhập tài khoản này là mất quyền gia hạn cả ' + r.n + ' domain. Bật 2FA và cất mã khôi phục.', r.accountId ? 'accounts:' + r.accountId : null); }
    if (r.kind === 'secrets_with_data') return row('alert', r.level, 'File mật khẩu .env nằm chung thư mục với dữ liệu', 'Ai lấy được thư mục này là có cả danh sách tài khoản lẫn mật khẩu. Chuyển mật khẩu sang Bitwarden hoặc KeePassXC rồi xóa file .env.', null);
    if (r.kind === 'backup_one_place') return row('folder', r.level, 'Bản sao lưu chỉ nằm cùng chỗ với dữ liệu', 'Hỏng ổ hoặc dính mã độc tống tiền là mất cả dữ liệu lẫn bản sao lưu. Chép một bản ra ổ khác hoặc USB.', null);
    return '';
  }).filter(Boolean);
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
