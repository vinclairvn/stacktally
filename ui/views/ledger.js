import { CAT_CLS, spendChart } from '../lib/chart.js';
import { pmChip } from '../lib/chips.js';
import { blk, g3, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtD, fmtDate, fmtMoney, fmtShortVND, fmtVND, now, ymLabel } from '../lib/format.js';
import { pmLogo, provTile } from '../lib/logos.js';
import { get, label } from '../lib/records.js';
import { bulkSelect, tbl, toolbar } from '../lib/table.js';
import { L, S, lfState } from '../state.js';

// ---------- Sổ chi: row 1 = chart (hero, 2) + selected month (1); row 2 = unmatched (2) + by card (1); row 3 = ledger (3) ----------
export function vLedger() {
  var f = lfState(), t = now(), p = core.vn(t), from12 = p.m === 12 ? core.monthRange(p.y, 1).from : core.monthRange(p.y - 1, p.m + 1).from, to = core.monthRange(p.y, p.m).to;
  var all = core.ledger(S.db, null, null), ymOf = function (r) { return core.isoVN(r.at).slice(0, 7); };
  var inM = f.m ? all.filter(function (r) { return ymOf(r) === f.m; }) : all;
  var keep = function (r, skip) { return (skip === 'pm' || !f.pm || r.paymentMethodId === f.pm) && (skip === 'cat' || !f.cat || (r.category || 'none') === f.cat) && (skip === 'prov' || !f.prov || r.providerId === f.prov) && (skip === 'scope' || !f.scope || (r.scope || 'none') === f.scope) && (skip === 'proj' || !f.proj || r.projectIds.indexOf(f.proj) >= 0 || r.websiteId === f.proj) && (!f.unm || skip === 'unm' || (!r.fromInvoice && r.recon !== 'matched')); };
  var rows = inM.filter(function (r) { return keep(r); });
  var sumOf = function (arr) { return arr.reduce(function (s, r) { return s + (r.vnd || 0); }, 0); };
  var catName = function (k) { return k === 'none' ? 'Chưa phân nhóm' : L.cat[k] || k; }, provName = function (k) { var x = get('providers', k); return x ? x.name : 'Chưa rõ nhà cung cấp'; };
  var projName = function (v) { return label(v.indexOf('web_') === 0 ? 'websites' : 'projects', get(v.indexOf('web_') === 0 ? 'websites' : 'projects', v)); };
  var html = pageHead('Sổ chi', 'Tiền thật đã trả: sao kê ngân hàng, cộng hóa đơn chưa thấy trên sao kê. Gợi ý khớp chỉ là đề xuất, bạn bấm mới tính là khớp.', '<button class="btn pri" data-act="new" data-c="transactions">' + ic('plus') + 'Thêm giao dịch</button>');
  // row 1: chart + the selected month
  var sc = spendChart(f, keep, catName);
  html += sc.open ? g3(blk(2, sc.head + sc.main, 'hero') + blk(1, sectionHead('wallet', f.m ? 'Tháng ' + ymLabel(f.m) : 'Tháng này', null, '') + sc.stat)) : g3(blk(3, sc.head));
  // row 2: bank lines not matched yet + money per card
  var unm = S.db.transactions.filter(function (x) { return ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected', 'disputed'].indexOf(x.recon) >= 0; }).sort(function (a, b) { return core.parseT(b.postedAt || b.txnAt) - core.parseT(a.postedAt || a.txnAt); });
  var um = sectionHead('txns', 'Chưa khớp', unm.length || null, unm.length ? 'amber' : 'green', unm.length ? '<button class="linkbtn" data-act="lf" data-k="unm" data-v="1">' + (f.unm ? 'Xem mọi khoản' : 'Chỉ xem khoản chưa khớp') + '</button>' : '', null, 'money') +
    (unm.length ? unm.slice(0, 5).map(function (x) {
      var cand = core.matchCandidates(S.db, x)[0], m = x.original || (x.chargedVND != null ? { amount: x.chargedVND, currency: 'VND' } : null);
      return lrow('<span class="tile" style="background:var(--well);color:var(--muted)">' + ic('txns') + '</span>', h(x.merchant || '—'), h(fmtD(x.postedAt || x.txnAt)) + (cand ? ' · có thể là ' + h(cand.sub.name) : ' · chưa đoán được là gói nào'), (m ? h(fmtMoney(m)) : '—') + (cand ? '<small><button class="btn sm" data-act="match" data-t="' + h(x.id) + '" data-s="' + h(cand.sub.id) + '" title="' + h(cand.why.join(', ')) + '">Khớp</button></small>' : ''), 'transactions:' + x.id);
    }).join('') + (unm.length > 5 ? '<p class="muted" style="margin:10px 0 0;font-weight:700">Còn ' + (unm.length - 5) + ' khoản nữa trong bảng bên dưới.</p>' : '') : okLine('Mọi giao dịch ngân hàng đã khớp'));
  var cardsRail = S.db.paymentMethods.map(function (pm) {
    var per = core.statementPeriod(pm, t), n = S.db.transactions.filter(function (x) { return x.paymentMethodId === pm.id && x.recon !== 'matched'; }).length;
    var up30 = core.renewals(S.db, t, t + 30 * core.DAY).filter(function (e) { return (e.sub ? e.sub.paymentMethodId : e.domain.paymentMethodId) === pm.id && e.kind !== 'cancels'; }).reduce(function (s, e) { return s + (e.vnd || 0); }, 0);
    return '<button class="fi card' + (f.pm === pm.id ? ' on' : '') + '" data-act="lf" data-k="pm" data-v="' + h(pm.id) + '"><span class="logo">' + pmLogo(pm) + '</span><span>' + h(pm.label) + '</span><b class="num">' + fmtShortVND(sumOf(inM.filter(function (r) { return r.paymentMethodId === pm.id && keep(r, 'pm'); }))) + '</b><small>' + (per ? 'kỳ sao kê ' + fmtDate(per.from, false) + '–' + fmtDate(per.to - 60000, false) : 'chưa đặt ngày chốt sao kê') + ' · 30 ngày tới trừ ' + fmtShortVND(up30) + (n ? ' · ' + n + ' chưa khớp' : '') + '</small></button>';
  }).join('');
  html += g3(blk(2, um, unm.length ? 'amber' : '') + blk(1, sectionHead('cards', 'Chi theo thẻ', null, '', null, null, 'acct') + '<div class="rail">' + cardsRail + '</div>'));
  // row 3: the ledger with plain filters
  var opt = function (k, ph, list) { return '<select class="lsel" data-lsel="' + k + '"><option value="">' + h(ph) + '</option>' + list.map(function (o) { return '<option value="' + h(o[0]) + '"' + (f[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
  var uniq = function (getK) { var m = {}; all.forEach(function (r) { var k = getK(r); if (k) m[k] = 1; }); return Object.keys(m); };
  var months = core.spendByMonth(S.db, from12, to, 'category').reverse().map(function (b) { return [b.ym, 'Tháng ' + ymLabel(b.ym)]; });
  var filters = opt('m', 'Mọi tháng', months) + opt('cat', 'Mọi nhóm', uniq(function (r) { return r.category || 'none'; }).map(function (k) { return [k, catName(k)]; })) +
    opt('prov', 'Mọi nhà cung cấp', uniq(function (r) { return r.providerId; }).map(function (k) { return [k, provName(k)]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })) +
    opt('pm', 'Mọi thẻ', S.db.paymentMethods.map(function (x) { return [x.id, x.label]; })) +
    opt('scope', 'Công việc + cá nhân', [['business', 'Công việc'], ['personal', 'Cá nhân'], ['none', 'Chưa gắn']]) +
    (S.db.projects.length || S.db.websites.length ? opt('proj', 'Mọi website / dự án', uniq(function (r) { return r.projectIds[0] || r.websiteId; }).map(function (k) { return [k, projName(k)]; })) : '') +
    '<button class="fchip amber' + (f.unm ? ' on' : '') + '" data-act="lf" data-k="unm" data-v="1">Chỉ khoản chưa khớp <b>' + all.filter(function (r) { return !r.fromInvoice && r.recon !== 'matched'; }).length + '</b></button>';
  var table = tbl({ key: 'ledger', rows: rows, pick: true, csv: 'ledger', id: function (r) { return (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id; }, open: function (r) { return (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id; },
    text: function (r) { return [r.label, provName(r.providerId), catName(r.category || 'none'), r.src.number, r.src.merchant].join(' '); },
    cols: [
      { k: 'at', h: 'Ngày', sort: function (r) { return r.at; }, cell: function (r) { return '<span class="num" style="font-weight:800">' + fmtDate(r.at) + '</span>'; } },
      { k: 'what', h: 'Khoản', sort: function (r) { return String(r.label || '').toLowerCase(); }, cell: function (r) { var tag = r.websiteId ? (get('websites', r.websiteId) || {}).name : r.projectIds.length ? r.projectIds.map(function (x) { return label('projects', get('projects', x)); }).join(', ') : r.domainId ? (get('domains', r.domainId) || {}).name : ''; return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (r.providerId ? provTile(r.providerId) : '<span class="tile" style="background:var(--well);color:var(--muted)">?</span>') + '<div style="min-width:0"><span class="nm">' + h(r.label || '—') + '</span><small><i class="sw k-' + (CAT_CLS[r.category || 'none'] || 'other') + '"></i> ' + h(provName(r.providerId) + ' · ' + catName(r.category || 'none') + (tag ? ' · ' + tag : '')) + '</small></div></div>'; } },
      { k: 'pm', h: 'Thẻ', sort: function (r) { return r.paymentMethodId; }, cell: function (r) { return pmChip(r.paymentMethodId) + (r.pmFromPlan ? '<small>theo gói</small>' : ''); } },
      { k: 'vnd', h: 'Số tiền', cls: 'r', sort: function (r) { return r.vnd; }, cell: function (r) { return '<b class="num">' + (r.vnd == null ? '<span class="muted">chưa có tỷ giá</span>' : fmtVND(r.vnd)) + '</b>' + (r.original && r.original.currency && r.original.currency !== 'VND' ? '<small class="num">' + h(fmtMoney(r.original)) + (r.estimated ? ' · ≈ tỷ giá' : '') + '</small>' : ''); } },
      { k: 'doc', h: 'Hóa đơn', sort: function (r) { return r.fromInvoice || r.src.invoiceId ? 1 : 0; }, cell: function (r) { var has = r.fromInvoice || r.src.invoiceId; return has ? '<span class="doc-ok" title="Có hóa đơn ' + h(r.fromInvoice ? r.src.number || '' : '') + '">' + ic('doc') + '</span>' : '<span class="doc-no" title="Chưa có hóa đơn">' + ic('doc') + '</span>'; } },
      { k: 'rec', h: 'Đối soát', sort: function (r) { return r.fromInvoice ? 2 : r.recon === 'matched' ? 1 : 0; }, cell: function (r) {
        if (r.fromInvoice) return '<span class="chip" title="Hóa đơn của nhà cung cấp, chưa thấy dòng sao kê ngân hàng">chưa có sao kê</span>';
        if (r.recon === 'matched') return '<span class="chip green">' + ic('check') + 'Đã khớp</span>';
        var cand = core.matchCandidates(S.db, r.src)[0];
        return '<span class="chip ' + (r.recon === 'disputed' ? 'red' : 'amber') + '">' + (L.recon[r.recon] || 'Chưa khớp') + '</span>' + (cand ? '<div style="margin-top:4px"><button class="btn sm" data-act="match" data-t="' + h(r.src.id) + '" data-s="' + h(cand.sub.id) + '" title="Khớp với ' + h(cand.sub.name) + ' (' + h(cand.why.join(', ')) + ')">Khớp</button><small class="cand">' + h(cand.sub.name) + '</small></div>' : ''); } }],
    total: function (rs) { var est = rs.some(function (r) { return r.estimated; }), no = rs.filter(function (r) { return r.vnd == null; }).length; return '<div class="tot"><span>Tổng phần đang lọc: <b>' + rs.length + ' khoản</b></span><b class="num big2">' + fmtVND(sumOf(rs)) + '</b>' + (est ? '<small>có khoản quy đổi theo tỷ giá</small>' : '') + (no ? '<small>' + no + ' khoản chưa có tỷ giá, chưa cộng</small>' : '') + '</div>'; },
    bulk: [bulkSelect('ledger', 'scope', 'Công việc / Cá nhân…', [['business', 'Công việc'], ['personal', 'Cá nhân']])],
    empty: S.db.transactions.length || S.db.invoices.length ? 'Không có khoản nào ở bộ lọc này.' : 'Chưa có giao dịch hay hóa đơn nào.' });
  html += g3(blk(3, sectionHead('ledger', 'Khoản đã trả', rows.length, '', '<span class="sh-a" style="color:var(--text)">' + (f.m ? 'Tháng ' + ymLabel(f.m) : 'Mọi tháng') + ': <b class="num">' + fmtVND(sumOf(rows)) + '</b></span>', null, 'money') + '<div class="tb" style="padding:0 18px">' + filters + '</div>' + toolbar('ledger', [], 'khoản') + table, 'flat'));
  var profiles = S.db.settings.csvProfiles || [];
  html += g3('<details class="blk s3"><summary>' + sectionHead('download', 'Nhập sao kê CSV', profiles.length || null, '') + '</summary>' + (profiles.length ? '<div class="filters" style="margin:8px 0 0"><select id="csvprof">' + profiles.map(function (p) { return '<option value="' + h(p.id) + '">' + h(p.bank || p.id) + '</option>'; }).join('') + '</select><label class="btn sm" style="cursor:pointer">Chọn file CSV<input type="file" accept=".csv,.txt" id="csvfile" hidden></label><span class="muted">Nhập lại cùng file không tạo trùng.</span></div>' :
    '<p class="muted" style="margin:8px 0 0">Chưa có mẫu đọc CSV cho ngân hàng nào. Thả file sao kê mẫu (VCB, Payoneer…) vào imports/inbox rồi nói “nhập” để Claude tạo mẫu.</p>') + '</details>');
  return html;
}
