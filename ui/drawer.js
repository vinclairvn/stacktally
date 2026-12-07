import { autoChip, dueChip, fieldChip, metaChip } from './lib/chips.js';
import { claudeCard } from './lib/claude.js';
import { copyable, extBtn, h, ic, sectionHead } from './lib/dom.js';
import { d2, fmtD, fmtDT, fmtDate, fmtMoney, fmtVND, isEmpty, now } from './lib/format.js';
import { logoOf, pmLogo, provTile } from './lib/logos.js';
import { RES_IC, get, label, link, subUrl } from './lib/records.js';
import { COLL_NAME, L, S } from './state.js';

// ---------- drawer ----------
export var FIELDS = {
  providers: [['name', 'Tên', 'text'], ['kind', 'Loại', 'enum', L.kind], ['merchantAliases', 'Tên trên sao kê (phẩy)', 'list'], ['logo', 'Logo (tên file trong logos/ của thư mục dữ liệu hoặc assets/logos, bỏ .svg; thêm bằng stacktally logo add)', 'text'], ['billingUrl', 'Link trang thanh toán', 'text'], ['website', 'Website', 'text'], ['notes', 'Ghi chú', 'textarea']],
  projects: [['name', 'Tên dự án', 'text'], ['kind', 'Loại (website, app, kênh…)', 'text'], ['status', 'Trạng thái', 'enum', L.proj], ['scope', 'Phạm vi', 'enum', L.scope], ['notes', 'Ghi chú', 'textarea']],
  emails: [['address', 'Địa chỉ', 'text'], ['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['recoveryEmailId', 'Email khôi phục', 'ref', 'emails'], ['twoFA', '2FA', 'enum', L.twoFA], ['status', 'Trạng thái', 'enum', L.acct], ['notes', 'Ghi chú', 'textarea']],
  accounts: [['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['platform', 'Nền tảng', 'text'], ['handle', 'Tên/handle', 'text'], ['profileUrl', 'Link hồ sơ', 'text'], ['loginEmailId', 'Email đăng nhập', 'ref', 'emails'], ['recoveryEmailId', 'Email khôi phục', 'ref', 'emails'],
    ['projectIds', 'Dự án', 'refs', 'projects'], ['status', 'Trạng thái', 'enum', L.acct], ['twoFA', '2FA', 'enum', L.twoFA], ['createdAt', 'Ngày tạo', 'date'], ['lastActivityAt', 'Hoạt động gần nhất', 'date'], ['notes', 'Ghi chú', 'textarea']],
  paymentMethods: [['label', 'Tên hiển thị', 'text'], ['bank', 'Ngân hàng', 'text'], ['network', 'Mạng thẻ', 'enum', { visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex', jcb: 'JCB', napas: 'Napas', paypal: 'PayPal', other: 'Khác' }], ['type', 'Loại thẻ', 'text'], ['last4', '4 số cuối', 'text'],
    ['expMonth', 'Tháng hết hạn', 'number'], ['expYear', 'Năm hết hạn', 'number'], ['ownerLabel', 'Chủ thẻ (nhãn)', 'text'], ['statementCloseDay', 'Ngày chốt sao kê', 'number'], ['dueDay', 'Hạn thanh toán (ngày)', 'number'], ['status', 'Trạng thái', 'enum', { active: 'Đang dùng', expired: 'Hết hạn', blocked: 'Bị khóa', closed: 'Đã đóng', unknown: 'Chưa rõ' }], ['notes', 'Ghi chú', 'textarea']],
  subscriptions: [['name', 'Tên gói', 'text'], ['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['accountId', 'Tài khoản', 'ref', 'accounts'], ['plan', 'Gói', 'text'], ['tier', 'Hạng', 'text'], ['category', 'Nhóm', 'enum', L.cat], ['scope', 'Phạm vi', 'enum', L.scope],
    ['status', 'Trạng thái', 'enum', L.sub], ['cycle', 'Chu kỳ', 'enum', L.cycle], ['termMonths', 'Số tháng mỗi kỳ (nếu trả trước)', 'number'], ['price', 'Giá mỗi kỳ', 'money'], ['expectedRenewal', 'Số tiền lần gia hạn tới', 'money'], ['autoRenew', 'Tự gia hạn', 'bool'], ['nextRenewalAt', 'Ngày gia hạn tới', 'date'], ['cancelsAt', 'Hủy từ ngày', 'date'],
    ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['projectIds', 'Dự án (chia đều)', 'refs', 'projects'], ['billingUrl', 'Link trang thanh toán', 'text'], ['todo', 'Việc cần làm', 'text'], ['todoNote', 'Cách làm', 'textarea'], ['notes', 'Ghi chú', 'textarea']],
  transactions: [['type', 'Loại', 'enum', L.type], ['txnAt', 'Ngày giao dịch', 'date'], ['postedAt', 'Ngày ghi sổ', 'date'], ['merchant', 'Merchant trên sao kê', 'text'], ['original', 'Số tiền gốc', 'money'], ['chargedVND', 'Số VND bị trừ', 'number'], ['fees', 'Phí ngân hàng (VND)', 'number'],
    ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['subscriptionId', 'Gói', 'ref', 'subscriptions'], ['domainId', 'Domain', 'ref', 'domains'], ['invoiceId', 'Hóa đơn', 'ref', 'invoices'], ['recon', 'Đối soát', 'enum', L.recon], ['scope', 'Phạm vi', 'enum', L.scope], ['refundOf', 'Hoàn cho giao dịch', 'ref', 'transactions'], ['notes', 'Ghi chú', 'textarea']],
  invoices: [['date', 'Ngày', 'date'], ['plan', 'Gói trên hóa đơn', 'text'], ['total', 'Tổng', 'money'], ['status', 'Trạng thái', 'enum', L.inv], ['subscriptionId', 'Gói', 'ref', 'subscriptions'], ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['transactionId', 'Giao dịch ngân hàng', 'ref', 'transactions'], ['fileRef', 'File PDF (receipts/…)', 'text'], ['notes', 'Ghi chú', 'textarea']],
  domains: [['name', 'Domain', 'text'], ['registrarId', 'Nhà đăng ký', 'ref', 'providers'], ['registrarAccountId', 'Tài khoản nhà đăng ký', 'ref', 'accounts'], ['registeredAt', 'Ngày đăng ký', 'date'], ['expiresAt', 'Ngày hết hạn', 'date'], ['autoRenew', 'Tự gia hạn', 'bool'], ['autoRenewAt', 'Ngày tự gia hạn', 'date'], ['renewalPrice', 'Giá gia hạn', 'money'],
    ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['dnsProvider', 'DNS (vd Cloudflare)', 'text'], ['projectId', 'Dự án', 'ref', 'projects'], ['status', 'Trạng thái', 'enum', L.dom], ['notes', 'Ghi chú', 'textarea']],
  websites: [['name', 'Tên website', 'text'], ['url', 'URL', 'text'], ['domainId', 'Domain', 'ref', 'domains'], ['hostingId', 'Hosting', 'ref', 'hostings'], ['cms', 'CMS', 'text'], ['projectId', 'Dự án', 'ref', 'projects'], ['status', 'Trạng thái', 'enum', { active: 'Đang chạy', building: 'Đang làm', paused: 'Tạm dừng', closed: 'Đã đóng', unknown: 'Chưa rõ' }], ['notes', 'Ghi chú', 'textarea']],
  hostings: [['name', 'Tên dịch vụ', 'text'], ['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['accountId', 'Tài khoản', 'ref', 'accounts'], ['plan', 'Gói', 'text'], ['type', 'Loại (shared, VPS…)', 'text'], ['subscriptionId', 'Gói thanh toán', 'ref', 'subscriptions'], ['notes', 'Ghi chú', 'textarea']],
  usageObs: [['accountId', 'Tài khoản Claude', 'ref', 'accounts'], ['observedAt', 'Lúc chụp', 'datetime'], ['weekPct', '% tuần đã dùng', 'number'], ['resetWeekday', 'Reset vào', 'enum', { 0: 'Chủ nhật', 1: 'Thứ Hai', 2: 'Thứ Ba', 3: 'Thứ Tư', 4: 'Thứ Năm', 5: 'Thứ Sáu', 6: 'Thứ Bảy' }], ['resetTime', 'Giờ reset (HH:MM)', 'text'], ['note', 'Ghi chú', 'textarea']],
  evidence: [['type', 'Loại', 'text'], ['ref', 'Nguồn', 'text'], ['capturedAt', 'Ngày', 'date'], ['note', 'Ghi chú', 'textarea']]
};
function showVal(c, f, r) {
  var v = r[f[0]], t = f[2];
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="muted">—</span>';
  if (t === 'ref') return link(f[3], v);
  if (t === 'refs') return v.map(function (x) { return link(f[3], x); }).join(', ');
  if (t === 'enum') return h(f[3][v] || v);
  if (t === 'money') return h(fmtMoney(v)) + (v.currency && v.currency !== 'VND' ? ' <span class="muted">≈ ' + fmtVND(core.toVND(S.db, v).vnd) + '</span>' : '');
  if (t === 'date') return fmtD(v);
  if (t === 'datetime') return fmtDT(core.parseT(v));
  if (t === 'bool') return v ? 'Có' : 'Không';
  if (t === 'list') return h(v.join(', '));
  if (f[0] === 'chargedVND' || f[0] === 'fees') return fmtVND(v);
  if ((f[0] === 'billingUrl' || f[0] === 'profileUrl' || f[0] === 'url') && core.safeUrl(v)) return '<a href="' + h(core.safeUrl(v)) + '" target="_blank" rel="noopener" data-act="ext">' + h(v) + '</a>';
  if (t === 'text' && typeof v === 'string' && ['address', 'handle', 'name', 'last4', 'merchant'].indexOf(f[0]) >= 0) return copyable(v);
  return h(v);
}
// drawer + editor sections: [title, icon, section colour, fields]; fields not listed go to "Nâng cao" (folded)
var GROUPS = {
  subscriptions: [['Gói', 'subs', 'money', ['name', 'providerId', 'plan', 'tier', 'category', 'status']], ['Tiền & gia hạn', 'cal', 'up', ['price', 'expectedRenewal', 'cycle', 'termMonths', 'nextRenewalAt', 'autoRenew', 'paymentMethodId']], ['Tài khoản & dự án', 'accounts', 'acct', ['accountId', 'scope', 'projectIds']], ['Việc cần làm', 'list', 'todo', ['todo', 'todoNote']]],
  domains: [['Domain', 'domains', 'domain', ['name', 'registrarId', 'registrarAccountId', 'status', 'dnsProvider']], ['Tiền & gia hạn', 'cal', 'up', ['expiresAt', 'autoRenew', 'autoRenewAt', 'renewalPrice', 'paymentMethodId']], ['Dự án', 'projects', 'acct', ['projectId']]],
  accounts: [['Tài khoản', 'accounts', 'acct', ['providerId', 'platform', 'handle', 'status', 'twoFA']], ['Email', 'accounts', 'acct', ['loginEmailId', 'recoveryEmailId']], ['Dự án', 'projects', 'acct', ['projectIds']]],
  transactions: [['Giao dịch', 'txns', 'money', ['type', 'txnAt', 'merchant', 'original', 'chargedVND', 'fees', 'paymentMethodId']], ['Khớp với', 'check', 'save', ['subscriptionId', 'domainId', 'invoiceId', 'recon', 'scope']]],
  invoices: [['Hóa đơn', 'doc', 'money', ['date', 'plan', 'total', 'status']], ['Khớp với', 'check', 'save', ['subscriptionId', 'paymentMethodId', 'transactionId']]],
  paymentMethods: [['Thẻ', 'cards', 'acct', ['label', 'bank', 'network', 'type', 'last4', 'expMonth', 'expYear', 'status']], ['Sao kê', 'cal', 'up', ['statementCloseDay', 'dueDay']]],
  emails: [['Email', 'accounts', 'acct', ['address', 'providerId', 'twoFA', 'status', 'recoveryEmailId']]],
  websites: [['Website', 'globe', 'domain', ['name', 'url', 'domainId', 'hostingId', 'cms', 'status', 'projectId']]],
  hostings: [['Hosting', 'globe', 'domain', ['name', 'providerId', 'accountId', 'plan', 'type', 'subscriptionId']]],
  usageObs: [['Lần ghi usage', 'refresh', 'claude', ['accountId', 'observedAt', 'weekPct', 'resetWeekday', 'resetTime']]]
};
export function groupsOf(c) { if (GROUPS[c]) return GROUPS[c]; return [['Thông tin', 'list', 'data', (FIELDS[c] || []).map(function (f) { return f[0]; }).filter(function (k) { return k !== 'notes'; })]]; }
export function restOf(c) { var used = {}; groupsOf(c).forEach(function (g) { g[3].forEach(function (k) { used[k] = 1; }); }); return (FIELDS[c] || []).filter(function (f) { return !used[f[0]]; }); }
export function fieldOf(c, k) { return (FIELDS[c] || []).find(function (f) { return f[0] === k; }); }
var STATUS_L = { subscriptions: 'sub', domains: 'dom', accounts: 'acct', emails: 'acct', projects: 'proj', invoices: 'inv' };
function drawerHead(c, r) {
  var logo = ['subscriptions', 'domains', 'accounts', 'hostings', 'providers', 'invoices'].indexOf(c) >= 0 && (c === 'domains' ? r.registrarId : r.providerId) ? logoOf(c, r) : c === 'paymentMethods' ? '<span class="logo">' + pmLogo(r) + '</span>' : c === 'accounts' && r.platform ? provTile(r.providerId, r.platform) : '<span class="tile" style="background:var(--navy)">' + ic(RES_IC[c] || 'list') + '</span>';
  var sl = L[STATUS_L[c]], stc = r.status && sl ? '<span class="chip ' + (['active', 'paid', 'on'].indexOf(r.status) >= 0 ? 'green' : ['canceling', 'unknown'].indexOf(r.status) >= 0 ? 'amber' : ['restricted', 'suspended', 'expired'].indexOf(r.status) >= 0 ? 'red' : '') + '">' + h(sl[r.status] || r.status) + '</span>' : '';
  var price = '';
  if (c === 'subscriptions') { var m = r.expectedRenewal || r.price, nr = core.parseT(r.nextRenewalAt), v = m && m.currency && m.currency !== 'VND' ? core.toVND(S.db, m, null).vnd : null;
    price = (m ? '<b class="num">' + h(fmtMoney(m)) + '</b><small>' + (r.cycle ? '/ ' + h(r.cycle === 'term' ? r.termMonths + ' tháng' : L.cycle[r.cycle] || r.cycle) : '') + (v != null ? ' ≈ ' + fmtVND(v) : '') + '</small>' : '') + (nr ? '<span class="chip teal">Gia hạn ' + fmtDate(nr) + '</span>' + dueChip(nr) : ''); }
  if (c === 'domains') { var e = core.parseT(r.expiresAt); price = (r.renewalPrice ? '<b class="num">' + h(fmtMoney(r.renewalPrice)) + '</b><small>/ năm</small>' : '<small>chưa có giá gia hạn</small>') + (e ? '<span class="chip teal">Hết hạn ' + fmtDate(e) + '</span>' + dueChip(e) : '') + autoChip(r); }
  if (c === 'transactions') price = (r.original ? '<b class="num">' + h(fmtMoney(r.original)) + '</b>' : '') + (r.chargedVND != null ? '<small>ngân hàng trừ ' + fmtVND(r.chargedVND) + '</small>' : '');
  if (c === 'invoices') price = r.total ? '<b class="num">' + h(fmtMoney(r.total)) + '</b>' : '';
  if (c === 'paymentMethods') price = r.expMonth ? '<small>hết hạn ' + d2(r.expMonth) + '/' + r.expYear + '</small>' : '';
  return '<div class="dh">' + logo + '<div class="kind">' + h(COLL_NAME[c]) + '</div><h2>' + h(label(c, r)) + stc + '</h2></div>' + (price ? '<div class="dprice">' + price + '</div>' : '');
}
export function drawer() {
  var d = S.drawer; if (!d) return '';
  var r = get(d.c, d.id); if (!r) { S.drawer = null; return ''; }
  var c = d.c;
  var kv = function (fs) { var rows = fs.filter(function (f) { return f && !isEmpty(r[f[0]]); }).map(function (f) { return '<dt>' + h(f[1]) + '</dt><dd>' + showVal(c, f, r) + fieldChip(r, f[0]) + '</dd>'; }); return rows.length ? '<dl class="kv">' + rows.join('') + '</dl>' : ''; };
  var body = groupsOf(c).map(function (g) { var x = kv(g[3].map(function (k) { return fieldOf(c, k); })); return x ? '<div class="dsec">' + sectionHead(g[1], g[0], null, '', null, null, g[2]) + x + '</div>' : ''; }).join('');
  body += related(c, r);
  var m = r._meta || {}, adv = kv(restOf(c));
  if (c !== 'evidence') adv += '<h3 style="margin:12px 0 4px">Nguồn dữ liệu ' + metaChip(r) + '</h3><ul class="mini">' + (m.sources || []).map(function (e) { var ev = get('evidence', e); return '<li data-open="evidence:' + h(e) + '"><span>' + h(ev ? (ev.note || ev.ref) : e) + '</span><small>' + h(ev ? fmtD(ev.capturedAt) : '') + '</small>' + (ev && /^imports\//.test(ev.ref || '') ? extBtn(ev.ref, 'Mở file gốc ' + ev.ref) : '') + '</li>'; }).join('') + '</ul><p class="muted" style="font-size:13px">Lấy lần đầu ' + fmtDT(core.parseT(m.capturedAt)) + (m.verifiedAt ? ' · xác minh ' + fmtDT(core.parseT(m.verifiedAt)) : '') + '</p>';
  var hist = S.db.audit.filter(function (a) { return a.ref === r.id; }).slice(-12).reverse();
  if (hist.length) adv += '<h3 style="margin:12px 0 4px">Lịch sử sửa</h3><ul class="mini">' + hist.map(function (a) { return '<li><span class="num">' + fmtDT(core.parseT(a.at)) + '</span><span>' + (a.op === 'create' ? 'tạo' : a.op === 'delete' ? 'xóa' : 'sửa ' + (a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '')) + (a.note ? ' — ' + h(a.note) : '') + '</span><small>' + h(a.by === 'ui' ? 'giao diện' : a.by) + '</small></li>'; }).join('') + '</ul>';
  adv += '<p class="muted" style="font-size:12px;margin:8px 0 0">Mã bản ghi: <code>' + h(r.id) + '</code></p>';
  body += '<details class="dsec"><summary>' + sectionHead('settings', 'Nâng cao', null, '', null, null, 'data') + '</summary>' + adv + '</details>';
  var pay = c === 'subscriptions' ? core.safeUrl(subUrl(r)) : c === 'domains' ? core.safeUrl((get('providers', r.registrarId) || {}).billingUrl) : null;
  var acts = '<div class="row" style="margin-top:12px;gap:8px">' + (c !== 'evidence' ? '<button class="btn sm" data-act="edit">' + ic('pen') + 'Sửa</button>' : '') + (pay ? '<a class="btn sm pri" data-act="ext" href="' + h(pay) + '" target="_blank" rel="noopener">' + ic('ext') + 'Mở trang thanh toán</a>' : '') + (r._meta && r._meta.status !== 'verified' ? '<button class="btn sm" data-act="verify" data-ref="' + c + ':' + h(r.id) + '">' + ic('check') + 'Đúng rồi</button>' : '') + (c === 'accounts' && r.platform === 'claude' ? '<button class="btn sm" data-act="new-obs" data-v="' + h(r.id) + '">Ghi % usage</button>' : '') + '<span class="sp"></span><button class="btn sm ghost danger" data-act="del">Xóa</button></div>';
  return '<div class="scrim" data-act="close"></div><aside class="drawer"><div class="drawer-h"><div style="flex:1;min-width:0">' + drawerHead(c, r) + acts + '</div><button class="x" data-act="close" aria-label="Đóng">×</button></div><div class="drawer-b">' + body + '</div></aside>';
}
function related(c, r) {
  var out = '';
  function list(title, coll, items) { if (!items.length) return ''; return '<div class="sec"><h3>' + h(title) + ' <span class="chip">' + items.length + '</span></h3><ul class="mini">' + items.map(function (x) { return '<li data-open="' + coll + ':' + h(x.id) + '">' + h(label(coll, x)) + '<small>' + (x.status ? (L.sub[x.status] || L.acct[x.status] || '') : x.recon ? L.recon[x.recon] : '') + '</small></li>'; }).join('') + '</ul></div>'; }
  var db = S.db;
  if (c === 'emails') { out += list('Tài khoản dùng email này', 'accounts', db.accounts.filter(function (a) { return a.loginEmailId === r.id || a.recoveryEmailId === r.id; })); out += list('Gói của các tài khoản này', 'subscriptions', db.subscriptions.filter(function (s) { var a = get('accounts', s.accountId); return a && a.loginEmailId === r.id; })); }
  if (c === 'accounts') {
    out += list('Gói', 'subscriptions', db.subscriptions.filter(function (s) { return s.accountId === r.id; }));
    if (r.platform === 'claude') { var st = core.claudeStatus(db, r.id, now()); out = '<div class="sec">' + claudeCard({ a: r, st: st, sub: db.subscriptions.find(function (s) { return s.accountId === r.id && s.status !== 'canceled'; }), email: get('emails', r.loginEmailId) }) + '</div>' + out; out += list('Các lần ghi usage', 'usageObs', db.usageObs.filter(function (o) { return o.accountId === r.id; }).sort(function (a, b) { return core.parseT(b.observedAt) - core.parseT(a.observedAt); })); }
  }
  if (c === 'subscriptions') { out += list('Hóa đơn', 'invoices', db.invoices.filter(function (x) { return x.subscriptionId === r.id; }).sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); })); out += list('Giao dịch ngân hàng', 'transactions', db.transactions.filter(function (x) { return x.subscriptionId === r.id; })); }
  if (c === 'paymentMethods') out += list('Gói dùng thẻ này', 'subscriptions', db.subscriptions.filter(function (s) { return s.paymentMethodId === r.id; }));
  if (c === 'projects') { out += list('Gói', 'subscriptions', db.subscriptions.filter(function (s) { return (s.projectIds || []).indexOf(r.id) >= 0; })); out += list('Tài khoản', 'accounts', db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(r.id) >= 0; })); out += list('Website', 'websites', db.websites.filter(function (w) { return w.projectId === r.id; })); out += list('Domain', 'domains', db.domains.filter(function (d) { return d.projectId === r.id; })); }
  if (c === 'providers') { out += list('Tài khoản', 'accounts', db.accounts.filter(function (a) { return a.providerId === r.id; })); out += list('Gói', 'subscriptions', db.subscriptions.filter(function (s) { return s.providerId === r.id; })); }
  if (c === 'evidence') { COLLECTIONS_UI.forEach(function (cc) { out += list(COLL_NAME[cc] + ' dùng nguồn này', cc, db[cc].filter(function (x) { return x._meta && (x._meta.sources || []).indexOf(r.id) >= 0; })); }); }
  if (c === 'hostings') out += list('Website', 'websites', db.websites.filter(function (w) { return w.hostingId === r.id; }));
  if (c === 'transactions' && r.recon !== 'matched') { var cand = core.matchCandidates(db, r); if (cand.length) out += '<div class="sec"><h3>Gợi ý khớp</h3><ul class="mini">' + cand.map(function (x) { return '<li><button class="btn sm" data-act="match" data-t="' + h(r.id) + '" data-s="' + h(x.sub.id) + '">Khớp</button><b>' + h(x.sub.name) + '</b><small>' + x.score + ' điểm · ' + h(x.why.join(', ')) + '</small></li>'; }).join('') + '</ul></div>'; }
  return out;
}
var COLLECTIONS_UI = ['providers', 'emails', 'accounts', 'paymentMethods', 'subscriptions', 'invoices', 'transactions', 'usageObs', 'domains', 'websites', 'hostings', 'projects'];
