import { autoChip, decideSeg, dueChip, pmChip, unvDot } from '../lib/chips.js';
import { blk, extBtn, g3, h, ic, kpi, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { fmtDate, fmtShortVND, groupBy, now } from '../lib/format.js';
import { logoImg, provTile } from '../lib/logos.js';
import { decisionOf, get, inQueue, link, moneyCell, pmOpts } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, tbState, tbl, toolbar } from '../lib/table.js';
import { L, S, lsGet } from '../state.js';

// ---------- domains & websites ----------
// ---------- Domain: row 1 = 3 tiles; row 2 = domains by expiry month (cards, or the full table) (3); row 3 = websites (3) ----------
export function vDomains() {
  var t = now(), st = tbState('domains', { reg: '' }), q = inQueue(), web = {}, undec = {};
  S.db.websites.forEach(function (w) { if (w.domainId) web[w.domainId] = w; });
  core.renewalDecisions(S.db, t).pending.forEach(function (x) { if (x.c === 'domains') undec[x.rec.id] = 1; });
  var gone = function (d) { return ['closed', 'expired'].indexOf(d.status) >= 0; };
  var exp = function (d) { return core.parseT(d.expiresAt); };
  var regs = S.db.providers.filter(function (p) { return p.kind === 'registrar'; });
  var all = S.db.domains.filter(function (d) { return !st.reg || d.registrarId === st.reg; });
  var CH = [{ k: 'off', label: 'Tắt tự gia hạn', tone: 'red', f: function (d) { return d.autoRenew === false && !gone(d); } },
    { k: 'd90', label: 'Hết hạn ≤ 90 ngày', tone: 'amber', f: function (d) { var e = exp(d); return !gone(d) && e != null && e - t <= 90 * core.DAY; } },
    { k: 'undec', label: 'Chưa quyết', tone: 'amber', f: function (d) { return !!undec[d.id]; } },
    { k: 'noweb', label: 'Chưa có website', f: function (d) { return !gone(d) && !web[d.id]; } },
    { k: 'unv', label: 'Chưa xác minh', f: function (d) { return !!q['domains:' + d.id]; } },
    { k: 'gone', label: 'Đã bỏ', f: gone }];
  var base = all.filter(function (d) { return tbState('domains').chips.gone || !gone(d); }).sort(function (a, b) { return (exp(a) || 9e15) - (exp(b) || 9e15); });
  var rows = applyChips('domains', base, CH);
  var live = S.db.domains.filter(function (d) { return !gone(d); });
  var yr = core.renewals(S.db, t, t + 365 * core.DAY).filter(function (e) { return e.domain || (e.sub && e.sub.category === 'domain'); });
  var yrVND = yr.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), nOff = S.db.domains.filter(CH[0].f).length, n90 = S.db.domains.filter(CH[1].f).length, noPrice = live.filter(function (d) { return !d.renewalPrice; }).length;
  var vnd = function (d) { return d.renewalPrice ? core.toVND(S.db, d.renewalPrice, null).vnd : null; };
  var mkey = function (d) { var e = exp(d); return e ? core.isoVN(e).slice(0, 7) : 'x'; };
  var groupsTotal = {};
  rows.forEach(function (d) { var g = groupsTotal[mkey(d)] || (groupsTotal[mkey(d)] = { n: 0, vnd: 0 }); g.n++; g.vnd += vnd(d) || 0; });
  var table = tbl({ key: 'domains', rows: rows, pick: true, csv: 'domains', id: function (d) { return d.id; }, open: function (d) { return 'domains:' + d.id; },
    text: function (d) { return [d.name, (get('providers', d.registrarId) || {}).name, (get('accounts', d.registrarAccountId) || {}).handle, web[d.id] && web[d.id].name].join(' '); },
    group: function (d) { var e = exp(d), k = mkey(d), g = groupsTotal[k]; return { k: k, html: '<span class="gh">' + ic('cal') + '<b>' + (e ? 'Hết hạn tháng ' + core.vn(e).m + '/' + core.vn(e).y : 'Chưa biết ngày hết hạn') + '</b><span class="cnt sm">' + g.n + ' domain' + (g.vnd ? ' · ' + fmtShortVND(g.vnd) : '') + '</span></span>' }; },
    rowCls: function (d) { var e = exp(d); return (d.autoRenew === false && !gone(d) && e != null && e - t <= 90 * core.DAY ? 'redge ' : '') + (gone(d) ? 'dim' : ''); },
    cols: [
      { k: 'name', h: 'Domain', cls: 'first', sort: function (d) { return d.name; }, cell: function (d) {
        var pv = get('providers', d.registrarId), ac = get('accounts', d.registrarAccountId), warn = decisionOf('domains', d) === 'drop' && d.autoRenew === true ? '<small class="warn-l">' + ic('alert') + 'Đã chọn Bỏ nhưng tự gia hạn còn bật: tắt trên ' + h(pv ? pv.name : 'nhà đăng ký') + '</small>' : '';
        return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + provTile(d.registrarId) + '<div><span class="nm">' + h(d.name) + unvDot('domains', d, q) + '</span><small>' + h((pv ? pv.name : '—') + (ac && ac.handle ? ' · ' + ac.handle : '')) + (gone(d) ? ' · đã bỏ' : '') + '</small>' + warn + '</div></div>'; } },
      { k: 'exp', h: 'Hết hạn', sort: exp, cell: function (d) { var e = exp(d); return e ? '<div class="num" style="font-weight:800">' + fmtDate(e) + '</div>' + (gone(d) ? '' : dueChip(e)) : '<span class="muted">—</span>'; } },
      { k: 'auto', h: 'Tự gia hạn', cls: 'nw', sort: function (d) { return d.autoRenew === true ? 1 : d.autoRenew === false ? 0 : null; }, cell: function (d) { return autoChip(d); } },
      { k: 'pm', h: 'Thẻ', sort: function (d) { return d.paymentMethodId; }, cell: function (d) { return pmChip(d.paymentMethodId); } },
      { k: 'price', h: 'Giá gia hạn', cls: 'r', sort: vnd, cell: function (d) { return moneyCell(d.renewalPrice); } },
      { k: 'web', h: 'Website', sort: function (d) { return web[d.id] ? web[d.id].name : null; }, cell: function (d) { return web[d.id] ? h(web[d.id].name) : '<span class="muted">—</span>'; } },
      { k: 'dec', h: 'Quyết định', cell: function (d) { return gone(d) ? '<span class="muted">—</span>' : decideSeg('domains', d); } }],
    bulk: bulkCommon('domains').concat(['<button class="btn sm keep" data-act="bulk" data-t="domains" data-op="keep">Giữ</button><button class="btn sm" data-act="bulk" data-t="domains" data-op="drop">Bỏ</button>', bulkSelect('domains', 'paymentMethodId', 'Gắn thẻ…', pmOpts()), bulkSelect('domains', 'status', 'Đổi trạng thái…', Object.keys(L.dom).map(function (k) { return [k, L.dom[k]]; })), bulkDelete('domains')]) });
  var html = pageHead('Domain & Website', null, '<button class="btn" data-act="new" data-c="websites">' + ic('plus') + 'Thêm website</button><button class="btn" data-act="new" data-c="hostings">' + ic('plus') + 'Thêm hosting</button><button class="btn pri" data-act="new" data-c="domains">' + ic('plus') + 'Thêm domain</button>');
  html += g3(
    kpi('Domain đang giữ', live.length + ' domain', '12 tháng tới gia hạn ≈ ' + fmtShortVND(yrVND) + ' (' + yr.length + ' lần trừ)', 's1', null, 'domains') +
    kpi('Hết hạn trong 90 ngày', n90 + ' domain', nOff ? nOff + ' domain đang tắt tự gia hạn' : 'mọi domain đều tự gia hạn hoặc chưa tới hạn', 's1' + (nOff ? ' red' : n90 ? ' amber' : ''), null, 'cal') +
    kpi('Chưa có giá gia hạn', noPrice + ' domain', noPrice ? 'chưa được cộng vào tiền định kỳ' : 'domain nào cũng có giá', 's1' + (noPrice ? ' amber' : ''), null, 'alert'));
  var view = S.domView || lsGet('stacktally:domview') || 'month';
  var sw = '<div class="viewsw"><button data-act="domview" data-v="month" class="' + (view === 'month' ? 'on' : '') + '">Theo tháng</button><button data-act="domview" data-v="table" class="' + (view === 'table' ? 'on' : '') + '">Bảng đầy đủ</button></div>';
  var reg = '<div class="regtabs" style="padding:0 18px 8px"><button data-act="reg" data-v="" class="' + (!st.reg ? 'on' : '') + '"><span class="tile" style="background:var(--navy)">' + ic('domains') + '</span>Tất cả <span class="n">' + live.length + '</span></button>' + regs.map(function (p) {
    var n = S.db.domains.filter(function (d) { return d.registrarId === p.id && !gone(d); }).length;
    return '<div role="button" tabindex="0" data-act="reg" data-v="' + h(p.id) + '" class="rt-b ' + (st.reg === p.id ? 'on' : '') + '">' + provTile(p.id) + h(p.name.replace(' Registrar', '')) + ' <span class="n">' + n + '</span></div>'; }).join('') + '</div>';
  var body;
  if (view === 'table') body = table;
  else {
    var months = groupBy(rows, mkey);
    body = rows.length ? '<div class="g3 start" style="margin:0;padding:4px 18px 20px">' + months.map(function (g) {
      var k = g[0], ds = g[1], e = exp(ds[0]), tot = groupsTotal[k], far = e == null || e - t > 90 * core.DAY;
      var hot = ds.some(function (d) { return d.autoRenew === false && !gone(d); }) && !far, warm = !far && !hot;
      return '<details class="mc s1 ' + (hot ? 'red' : warm ? 'amber' : '') + '"' + (far ? '' : ' open') + '><summary>' + ic('cal') + '<span>' + (e ? 'Tháng ' + core.vn(e).m + '/' + core.vn(e).y : 'Chưa biết ngày') + '</span><span class="cnt sm' + (hot ? ' red' : warm ? ' amber' : '') + '">' + tot.n + (tot.vnd ? ' · ' + fmtShortVND(tot.vnd) : '') + '</span></summary>' +
        ds.map(function (d) { var x = exp(d), pv = get('providers', d.registrarId); return lrow(provTile(d.registrarId), h(d.name), h((pv ? pv.name.replace(' Registrar', '') : '—') + (x ? ' · ' + fmtDate(x) : '')), autoChip(d), 'domains:' + d.id, gone(d) ? 'dim' : ''); }).join('') + '</details>';
    }).join('') + '</div>' : '<div class="empty">Không có domain nào ở bộ lọc này.</div>';
  }
  html += g3(blk(3, sectionHead('domains', 'Domain theo tháng hết hạn', rows.length, '', sw) + reg + toolbar('domains', CH, 'domain') + body, 'flat'));
  var wt = tbl({ key: 'websites', rows: S.db.websites, pick: true, csv: 'websites', id: function (w) { return w.id; }, open: function (w) { return 'websites:' + w.id; }, text: function (w) { return [w.name, w.url, w.cms].join(' '); },
    cols: [{ k: 'name', h: 'Website', sort: function (w) { return w.name; }, cell: function (w) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (/wordpress/i.test(w.cms || '') ? logoImg('wordpress') : '<span class="tile" style="background:var(--teal)">' + ic('domains') + '</span>') + '<div><span class="nm">' + h(w.name) + '</span>' + (w.url ? '<small>' + h(w.url) + '</small>' : '') + '</div>' + (w.url ? extBtn(w.url, 'Mở website') : '') + '</div>'; } },
      { k: 'dom', h: 'Domain', cell: function (w) { return link('domains', w.domainId); } },
      { k: 'host', h: 'Hosting', cell: function (w) { var ho = get('hostings', w.hostingId); return ho ? '<div class="row" style="gap:8px;flex-wrap:nowrap">' + provTile(ho.providerId) + '<div>' + h(ho.name) + '</div></div>' : '<span class="muted">—</span>'; } },
      { k: 'cms', h: 'CMS', sort: function (w) { return w.cms; }, cell: function (w) { return h(w.cms || '—'); } },
      { k: 'proj', h: 'Dự án', cell: function (w) { return link('projects', w.projectId); } },
      { k: 'st', h: 'Trạng thái', sort: function (w) { return w.status; }, cell: function (w) { return L.proj[w.status] || '—'; } }],
    bulk: bulkCommon('websites').concat([bulkDelete('websites')]), empty: 'Chưa có website. Ví dụ: lunabakery.example → hosting nào → CMS WordPress.' });
  html += g3(blk(3, sectionHead('globe', 'Website & hosting', S.db.websites.length, '') + toolbar('websites', [], 'website') + wt, 'flat'));
  return html;
}
