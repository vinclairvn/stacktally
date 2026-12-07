import { decideSeg, dueChip, pmChip, unvDot } from '../lib/chips.js';
import { blk, copyable, g3, h, ic, kpi, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtDate, fmtMoney, fmtShortVND, fmtVND, now } from '../lib/format.js';
import { logoOf } from '../lib/logos.js';
import { get, inQueue, label, pmOpts } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, tbState, tbl, toolbar } from '../lib/table.js';
import { L, S } from '../state.js';

// ---------- subscriptions ----------
export function subsTable(key, subs) {
  var q = inQueue();
  return tbl({ key: key, rows: subs, pick: true, csv: 'subscriptions', id: function (s) { return s.id; }, open: function (s) { return 'subscriptions:' + s.id; },
    text: function (s) { var a = get('accounts', s.accountId), e = a && get('emails', a.loginEmailId); return [s.name, s.plan, (get('providers', s.providerId) || {}).name, e && e.address, L.cat[s.category], L.sub[s.status]].join(' '); },
    cols: [
      { k: 'name', h: 'Gói', cls: 'first', sort: function (s) { return s.name.toLowerCase(); }, cell: function (s) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoOf('subscriptions', s) + '<div style="min-width:0"><span class="nm" title="' + h(s.name) + '">' + h(s.name) + unvDot('subscriptions', s, q) + '</span><small>' + (s.status !== 'active' ? '<span class="chip ' + (s.status === 'canceling' ? 'amber' : s.status === 'unknown' ? 'red' : '') + '">' + (L.sub[s.status] || s.status) + '</span> ' : '') + h((get('providers', s.providerId) || {}).name || '') + (s.category ? ' · ' + (L.cat[s.category] || s.category) : '') + '</small></div></div>'; } },
      { k: 'acct', h: 'Tài khoản', cls: 'cap', cell: function (s) { var acc = get('accounts', s.accountId), em = acc && get('emails', acc.loginEmailId); return em ? copyable(em.address) : acc ? h(label('accounts', acc)) : '<span class="muted">—</span>'; } },
      { k: 'next', h: 'Gia hạn', sort: function (s) { return core.parseT(s.nextRenewalAt) || core.parseT(s.cancelsAt); }, cell: function (s) { var nr = core.parseT(s.nextRenewalAt), cn = core.parseT(s.cancelsAt); return nr ? '<div class="num" style="font-weight:800">' + fmtDate(nr) + '</div>' + (['active', 'trial'].indexOf(s.status) >= 0 ? dueChip(nr) : '') : cn ? '<div class="num">' + fmtDate(cn) + '</div><small>hủy từ ngày này</small>' : '<span class="muted">—</span>'; } },
      { k: 'price', h: 'Giá / kỳ', cls: 'r', sort: function (s) { return core.monthlyVND(S.db, s).vnd || null; }, cell: function (s) { var m = s.expectedRenewal || s.price, cyc = s.cycle ? '/' + (s.cycle === 'term' ? s.termMonths + ' tháng' : L.cycle[s.cycle] || s.cycle) : ''; if (!m || m.amount == null) return '<span class="muted">—</span>'; var v = m.currency && m.currency !== 'VND' ? core.toVND(S.db, m, null).vnd : null; return '<b class="num">' + h(fmtMoney(m)) + '</b> <span class="muted" style="font-weight:800">' + h(cyc) + '</span>' + (v != null ? '<small class="num">≈ ' + fmtVND(v) + '</small>' : ''); } },
      { k: 'pm', h: 'Thẻ', sort: function (s) { return s.paymentMethodId; }, cell: function (s) { return pmChip(s.paymentMethodId); } },
      { k: 'dec', h: 'Quyết định', cell: function (s) { return ['active', 'trial'].indexOf(s.status) >= 0 && ['yearly', 'term', 'quarterly'].indexOf(s.cycle) >= 0 ? decideSeg('subscriptions', s) : '<span class="muted">—</span>'; } }],
    bulk: bulkCommon(key).concat([bulkSelect(key, 'status', 'Đổi trạng thái…', Object.keys(L.sub).map(function (k) { return [k, L.sub[k]]; })), bulkSelect(key, 'paymentMethodId', 'Gắn thẻ…', pmOpts()), bulkSelect(key, 'scope', 'Công việc / Cá nhân…', [['business', 'Công việc'], ['personal', 'Cá nhân']]), bulkDelete(key)]),
    empty: 'Không có gói nào ở bộ lọc này.' });
}
// ---------- Gói: row 1 = 3 money tiles; row 2 = decide keep/drop (hero, 2) + savings (1); row 3 = all plans (3) ----------
export function vSubs() {
  var st = tbState('subs', { status: 'live', cat: '', pm: '' }), t = now(), q = inQueue(), dec = {};
  var decs = core.renewalDecisions(S.db, t).pending;
  decs.forEach(function (x) { if (x.c === 'subscriptions') dec[x.rec.id] = 1; });
  var base = S.db.subscriptions.filter(function (s) {
    if (st.status === 'live' && ['active', 'trial', 'canceling', 'paused', 'unknown'].indexOf(s.status) < 0) return false;
    if (st.status && st.status !== 'live' && s.status !== st.status) return false;
    if (st.cat && s.category !== st.cat) return false; if (st.pm && s.paymentMethodId !== st.pm) return false; return true;
  }).sort(function (a, b) { return (core.parseT(a.nextRenewalAt) || core.parseT(a.cancelsAt) || 9e15) - (core.parseT(b.nextRenewalAt) || core.parseT(b.cancelsAt) || 9e15); });
  var CH = [{ k: 'soon', label: 'Gia hạn ≤ 30 ngày', tone: 'amber', f: function (s) { var n = core.parseT(s.nextRenewalAt); return n != null && n - t <= 30 * core.DAY && n >= t - core.DAY; } },
    { k: 'undec', label: 'Chưa quyết', tone: 'amber', f: function (s) { return !!dec[s.id]; } },
    { k: 'nocycle', label: 'Chưa rõ chu kỳ', f: function (s) { return !s.cycle; } },
    { k: 'unv', label: 'Chưa xác minh', f: function (s) { return !!q['subscriptions:' + s.id]; } }];
  var rows = applyChips('subs', base, CH), rec = core.recurring(S.db), table = subsTable('subs', rows);
  var sel = function (k, ph, opts) { return '<select class="fsel" data-tsel="subs.' + k + '"><option value="">' + ph + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '"' + (st[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
  var html = pageHead('Gói dịch vụ', null, '<button class="btn pri" data-act="new" data-c="subscriptions">' + ic('plus') + 'Thêm gói</button>');
  html += g3(
    kpi('Định kỳ mỗi tháng', (rec.unknown ? '≥ ' : '≈ ') + fmtShortVND(rec.monthlyVND), 'gồm phí domain', 's1', null, 'wallet') +
    kpi('Quy năm', (rec.unknown ? '≥ ' : '≈ ') + fmtShortVND(rec.annualVND), 'nếu giữ mọi gói đang chạy', 's1', null, 'trend') +
    kpi('Chưa rõ giá', rec.unknown + ' gói/domain', rec.unknown ? 'không được cộng vào hai số bên trái, nên số thật cao hơn' : 'mọi gói đều có giá', 's1' + (rec.unknown ? ' amber' : ''), null, 'alert'));
  // decide: plans renewing within 30 days that still need Keep / Drop
  var soon = decs.filter(function (x) { return x.c === 'subscriptions' && x.at - t <= 30 * core.DAY; });
  var decide = sectionHead('cal', 'Cần quyết Giữ / Bỏ trong 30 ngày', soon.length || null, soon.length ? 'amber' : 'green') + (soon.length ? soon.map(function (x) {
    return lrow(logoOf('subscriptions', x.rec), h(x.rec.name), h(fmtDate(x.at)) + ' · ' + (x.money ? h(fmtMoney(x.money)) : '—') + ' · ' + dueChip(x.at), decideSeg('subscriptions', x.rec), 'subscriptions:' + x.rec.id);
  }).join('') : okLine('Không có gói nào cần quyết trong 30 ngày tới'));
  var hints = core.savingsHints(S.db), hs = S.hintsAll ? hints : hints.filter(function (x) { return x.kind !== 'no_website'; }).slice(0, 6), nNoWeb = hints.filter(function (x) { return x.kind === 'no_website'; }).length;
  var save = sectionHead('trend', 'Gợi ý cắt giảm', hints.length || null, hints.length ? 'amber' : '', nNoWeb ? '<button class="linkbtn" data-act="hintsall">' + (S.hintsAll ? 'Thu gọn' : 'Thêm ' + nNoWeb + ' domain') + '</button>' : '', null, 'save') +
    (hs.length ? hs.map(function (x) { var c = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(c, r), h(r.name), h(x.why), x.monthlyVND ? '≈ ' + fmtShortVND(x.monthlyVND) + '<small>mỗi tháng</small>' : '', c + ':' + r.id); }).join('') : okLine('Chưa thấy khoản nào nên cắt'));
  html += g3(blk(2, decide, 'hero') + blk(1, save));
  html += g3(blk(3, sectionHead('subs', 'Tất cả gói', rows.length, '') + toolbar('subs', CH, 'gói', sel('status', 'Mọi trạng thái', [['live', 'Đang dùng + sắp hủy']].concat(Object.keys(L.sub).map(function (k) { return [k, L.sub[k]]; }))) + sel('cat', 'Mọi nhóm', Object.keys(L.cat).map(function (k) { return [k, L.cat[k]]; })) + sel('pm', 'Mọi thẻ', pmOpts())) + table, 'flat'));
  return html;
}
