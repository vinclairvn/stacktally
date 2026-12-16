import { arrange } from '../arrange.js';
import { autoChip, decideSeg, dueChip, pmChip, unvDot } from '../lib/chips.js';
import { emptyDomains } from '../lib/empty.js';
import { blk, extBtn, figures, h, ic, kpi, lrow, pageHead, sectionHead } from '../lib/dom.js';
import { approx, fmtDate, fmtMoney, fmtShort, groupBy, now, reportCurrency, ymLabel } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoImg, provTile } from '../lib/logos.js';
import { decisionOf, get, inQueue, link, origCell, pmOpts, rep, repCell, totalText } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, tbState, tbl, toolbar, utabs } from '../lib/table.js';
import { L, S, lsGet } from '../state.js';
import { subsTable } from './subs.js';

// ---------- domains & websites ----------
// ---------- Domains: row 1 = 3 tiles; row 2 = domains by expiry month (cards, or the full table) (3); row 3 = websites (3) ----------
export function vDomains() {
  var t = now(), st = tbState('domains', { reg: '' }), q = inQueue(), web = {}, undec = {};
  S.db.websites.forEach(function (w) { if (w.domainId) web[w.domainId] = w; });
  core.renewalDecisions(S.db, t).pending.forEach(function (x) { if (x.c === 'domains') undec[x.rec.id] = 1; });
  var gone = function (d) { return ['closed', 'expired'].indexOf(d.status) >= 0; };
  var exp = function (d) { return core.parseT(d.expiresAt); };
  var regs = S.db.providers.filter(function (p) { return p.kind === 'registrar'; });
  var all = S.db.domains.filter(function (d) { return !st.reg || d.registrarId === st.reg; });
  var CH = [{ k: 'off', ic: 'power_off', label: tr('dom.c_off'), tone: 'red', f: function (d) { return d.autoRenew === false && !gone(d); } },
    { k: 'd90', ic: 'clock', label: tr('dom.c_90'), tone: 'amber', f: function (d) { var e = exp(d); return !gone(d) && e != null && e - t <= 90 * core.DAY; } },
    { k: 'undec', ic: 'help', label: tr('subs.c_undecided'), tone: 'amber', f: function (d) { return !!undec[d.id]; } },
    { k: 'noweb', ic: 'monitor', label: tr('dom.c_noweb'), f: function (d) { return !gone(d) && !web[d.id]; } },
    { k: 'unv', ic: 'shield_q', label: L.meta.unverified, f: function (d) { return !!q['domains:' + d.id]; } },
    { k: 'gone', ic: 'archive', label: L.dom.closed, f: gone }];
  var base = all.filter(function (d) { return tbState('domains').chips.gone || !gone(d); }).sort(function (a, b) { return (exp(a) || 9e15) - (exp(b) || 9e15); });
  var rows = applyChips('domains', base, CH);
  var live = S.db.domains.filter(function (d) { return !gone(d); });
  var yr = core.renewals(S.db, t, t + 365 * core.DAY).filter(function (e) { return e.domain || (e.sub && e.sub.category === 'domain'); });
  var yrTotal = yr.reduce(function (s, e) { return s + (e.amount || 0); }, 0), yrEst = yr.some(function (e) { return e.estimated; }), nOff = S.db.domains.filter(CH[0].f).length, n90 = S.db.domains.filter(CH[1].f).length, noPrice = live.filter(function (d) { return !d.renewalPrice; }).length;
  var amt = function (d) { return d.renewalPrice ? rep(d.renewalPrice, null).amount : null; };
  var entry = function (d) { return gone(d) ? undefined : d.renewalPrice || null; }, dcol = core.convertColumn(S.db, rows.map(entry), reportCurrency(), null), dconv = {};
  rows.forEach(function (d, i) { dconv[d.id] = dcol.rows[i]; });
  var mkey = function (d) { var e = exp(d); return e ? core.isoVN(e).slice(0, 7) : 'x'; };
  var groupsTotal = {};
  rows.forEach(function (d) { var g = groupsTotal[mkey(d)] || (groupsTotal[mkey(d)] = { n: 0, amt: 0, estimated: false }); g.n++; g.amt += amt(d) || 0; g.estimated = g.estimated || !!(d.renewalPrice && d.renewalPrice.currency && d.renewalPrice.currency !== reportCurrency()); });
  var table = tbl({ key: 'domains', rows: rows, pick: true, csv: 'domains', id: function (d) { return d.id; }, open: function (d) { return 'domains:' + d.id; },
    text: function (d) { return [d.name, (get('providers', d.registrarId) || {}).name, (get('accounts', d.registrarAccountId) || {}).handle, web[d.id] && web[d.id].name].join(' '); },
    group: function (d) { var e = exp(d), k = mkey(d), g = groupsTotal[k]; return { k: k, html: '<span class="gh">' + ic('cal') + '<b>' + (e ? tr('dom.exp_month', { m: ymLabel(k) }) : tr('acc.no_expiry')) + '</b><span class="cnt sm">' + tn('tb.u.domain', g.n) + (g.amt ? ' · ' + approx(g) + fmtShort(g.amt) : '') + '</span></span>' }; },
    rowCls: function (d) { var e = exp(d); return (d.autoRenew === false && !gone(d) && e != null && e - t <= 90 * core.DAY ? 'redge ' : '') + (gone(d) ? 'dim' : ''); },
    cols: [
      { k: 'name', h: 'col.domain', cls: 'first', sort: function (d) { return d.name; }, cell: function (d) {
        var pv = get('providers', d.registrarId), ac = get('accounts', d.registrarAccountId), warn = decisionOf('domains', d) === 'drop' && d.autoRenew === true ? '<small class="warn-l">' + ic('alert') + h(tr('dom.warn_drop', { site: pv ? pv.name : tr('risk.registrar').toLowerCase() })) + '</small>' : '';
        return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + provTile(d.registrarId) + '<div><span class="nm">' + h(d.name) + unvDot('domains', d, q) + '</span><small>' + h((pv ? pv.name : '—') + (ac && ac.handle ? ' · ' + ac.handle : '')) + (gone(d) ? ' · ' + tr('dom.dropped') : '') + '</small>' + warn + '</div></div>'; } },
      { k: 'exp', h: 'col.expires', sort: exp, cell: function (d) { var e = exp(d); return e ? '<div class="num" style="font-weight:800">' + fmtDate(e) + '</div>' + (gone(d) ? '' : dueChip(e)) : '<span class="muted">—</span>'; } },
      { k: 'auto', h: 'col.autorenew', cls: 'nw', sort: function (d) { return d.autoRenew === true ? 1 : d.autoRenew === false ? 0 : null; }, cell: function (d) { return autoChip(d); } },
      { k: 'pm', h: 'col.card', sort: function (d) { return d.paymentMethodId; }, cell: function (d) { return pmChip(d.paymentMethodId); } },
      { k: 'price', h: 'col.original', cls: 'r', sort: amt, cell: function (d) { return origCell(d.renewalPrice); } },
      { k: 'rep', h: 'col.in_report', hp: { cur: reportCurrency() }, cls: 'r', sort: amt, cell: function (d) { return gone(d) ? '<span class="muted">—</span>' : repCell(dconv[d.id]); } },
      { k: 'web', h: 'col.website', sort: function (d) { return web[d.id] ? web[d.id].name : null; }, cell: function (d) { return web[d.id] ? h(web[d.id].name) : '<span class="muted">—</span>'; } },
      { k: 'dec', h: 'col.decision', cls: 'dec', cell: function (d) { return gone(d) ? '<span class="muted">—</span>' : decideSeg('domains', d); } }],
    bulk: bulkCommon('domains').concat(['<button class="btn sm keep" data-act="bulk" data-t="domains" data-op="keep">' + tr('seg.keep') + '</button><button class="btn sm" data-act="bulk" data-t="domains" data-op="drop">' + tr('seg.drop') + '</button>', bulkSelect('domains', 'paymentMethodId', tr('bulk.card'), pmOpts()), bulkSelect('domains', 'status', tr('bulk.status'), Object.keys(L.dom).map(function (k) { return [k, L.dom[k]]; })), bulkDelete('domains')]),
    total: function (rs) { var c = core.convertColumn(S.db, rs.map(entry), reportCurrency(), null); return { name: '<b>' + tr('dom.total') + '</b><small>' + tn('tb.u.domain', rs.length) + '</small>', rep: '<b class="num">' + h(totalText(c.total)) + '</b>' }; } });
  var html = pageHead(tr('nav.domains'), h(tn('filt.lede_domains', live.length)), (S.db.domains.length ? '<button class="btn" data-act="export-ics" title="' + h(tr('ics.hint')) + '">' + ic('cal') + tr('filt.ics') + '</button><button class="btn" data-act="csv" data-t="domains">' + ic('download') + tr('tb.csv') + '</button><button class="btn pri" data-act="new" data-c="domains">' + ic('plus') + tr('dom.add_domain') + '</button>' : ''));
  if (!S.db.domains.length) return html + emptyDomains(S.domDraft);
  var B = [figures(['held', 'd90', 'noprice'], [
    kpi(tr('dom.k_held'), tn('tb.u.domain', live.length), tr('dom.next12', { v: approx({ estimated: yrEst, unknown: noPrice }) + fmtShort(yrTotal), c: tn('todo.n_charges', yr.length).replace(/ /g, ' ') }), '', null, 'domains'),
    kpi(tr('dom.k_90'), tn('tb.u.domain', n90), nOff ? tn('dom.n_off', nOff) : tr('dom.all_auto'), (nOff ? 'red' : n90 ? 'amber' : ''), null, 'cal'),
    kpi(tr('dom.k_noprice'), tn('tb.u.domain', noPrice), noPrice ? tr('dom.noprice_note') : tr('dom.all_priced'), (noPrice ? 'amber' : ''), null, 'alert')])];
  var view = S.domView || lsGet('stacktally:domview') || 'month';
  var sw = utabs([{ attrs: 'data-act="domview" data-v="month"', icon: ic('cal'), label: tr('dom.by_month'), on: view === 'month' }, { attrs: 'data-act="domview" data-v="table"', icon: ic('rows'), label: tr('dom.full_table'), on: view === 'table' }], tr('filt.view'));
  // registrar tabs: All plus one per registrar, each with its logo and live domain count
  var reg = utabs([{ attrs: 'data-act="reg" data-v=""', icon: ic('domains'), label: tr('dom.all_regs'), n: live.length, on: !st.reg }].concat(regs.map(function (p) {
    return { attrs: 'data-act="reg" data-v="' + h(p.id) + '"', icon: provTile(p.id), label: p.name.replace(' Registrar', ''), n: S.db.domains.filter(function (d) { return d.registrarId === p.id && !gone(d); }).length, on: st.reg === p.id }; })), tr('filt.regs'));
  var body;
  if (view === 'table') body = table;
  else {
    var months = groupBy(rows, mkey);
    body = rows.length ? '<div class="months">' + months.map(function (g) {
      var k = g[0], ds = g[1], e = exp(ds[0]), tot = groupsTotal[k], far = e == null || e - t > 90 * core.DAY;
      var hot = ds.some(function (d) { return d.autoRenew === false && !gone(d); }) && !far, warm = !far && !hot;
      return '<details class="mc" open><summary>' + ic('cal') + '<span>' + (e ? tr('dom.exp_month', { m: ymLabel(k) }) : tr('dom.date_unknown')) + '</span><span class="cnt sm' + (hot ? ' red' : warm ? ' amber' : '') + '">' + tot.n + (tot.amt ? ' · ' + approx(tot) + fmtShort(tot.amt) : '') + '</span></summary>' +
        ds.map(function (d) { var x = exp(d), pv = get('providers', d.registrarId); return lrow(provTile(d.registrarId), h(d.name), h((pv ? pv.name.replace(' Registrar', '') : '—') + (x ? ' · ' + fmtDate(x) : '') + (gone(d) ? '' : ' · ' + (d.renewalPrice ? fmtMoney(d.renewalPrice) : tr('dom.no_price')))), autoChip(d), 'domains:' + d.id, gone(d) ? 'slim dim' : 'slim'); }).join('') + '</details>';
    }).join('') + '</div>' : '<div class="empty">' + tr('dom.empty') + '</div>';
  }
  B.push({ id: 'by_expiry', w: 3, html: blk(3, toolbar('domains', CH, 'tb.u.domain', '', { head: true, tabs: reg, sw: sw }) + body + '<span class="vh"><h2>' + h(tr('dom.by_expiry')) + '</h2></span>', 'flat') });
  var wt = tbl({ key: 'websites', rows: S.db.websites, pick: true, csv: 'websites', id: function (w) { return w.id; }, open: function (w) { return 'websites:' + w.id; }, text: function (w) { return [w.name, w.url, w.cms].join(' '); },
    cols: [{ k: 'name', h: 'col.website', sort: function (w) { return w.name; }, cell: function (w) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (/wordpress/i.test(w.cms || '') ? logoImg('wordpress') : '<span class="tile" style="background:var(--teal)">' + ic('domains') + '</span>') + '<div><span class="nm">' + h(w.name) + '</span>' + (w.url ? '<small>' + h(w.url) + '</small>' : '') + '</div>' + (w.url ? extBtn(w.url, tr('dom.open_website')) : '') + '</div>'; } },
      { k: 'dom', h: 'col.domain', cell: function (w) { return link('domains', w.domainId); } },
      { k: 'host', h: 'col.hosting', cell: function (w) { var ho = get('hostings', w.hostingId); return ho ? '<div class="row" style="gap:8px;flex-wrap:nowrap">' + provTile(ho.providerId) + '<div>' + h(ho.name) + '</div></div>' : '<span class="muted">—</span>'; } },
      { k: 'cms', h: 'col.cms', sort: function (w) { return w.cms; }, cell: function (w) { return h(w.cms || '—'); } },
      { k: 'proj', h: 'col.project', cell: function (w) { return link('projects', w.projectId); } },
      { k: 'st', h: 'col.status', sort: function (w) { return w.status; }, cell: function (w) { return L.web[w.status] || '—'; } }],
    bulk: bulkCommon('websites').concat([bulkDelete('websites')]), empty: 'dom.web_empty' });
  // Hosting first: its plans with their price and date, then a hosting recorded without a plan, which has neither yet.
  var plans = S.db.subscriptions.filter(function (s) { return s.category === 'hosting' && ['canceled', 'expired'].indexOf(s.status) < 0; }).sort(function (a, b) { return (core.parseT(a.nextRenewalAt) || 9e15) - (core.parseT(b.nextRenewalAt) || 9e15); });
  var bare = S.db.hostings.filter(function (x) { return !get('subscriptions', x.subscriptionId); });
  var hosts = (plans.length ? subsTable('hosting', plans) : '') + bare.map(function (x) { return lrow(provTile(x.providerId), h(x.name), h([x.plan, x.type].filter(Boolean).join(' · ')), '<span class="muted">' + h(tr('today.no_price_yet')) + '</span>', 'hostings:' + x.id); }).join('');
  B.push({ id: 'websites', w: 3, html: blk(3, sectionHead('globe', tr('dom.web_hosting'), plans.length + bare.length + S.db.websites.length, '', '<span class="acts"><button class="btn sm" data-act="new" data-c="websites">' + ic('plus') + tr('dom.add_website') + '</button><button class="btn sm" data-act="new" data-c="hostings">' + ic('plus') + tr('dom.add_hosting') + '</button></span>') + hosts + toolbar('websites', [], 'tb.u.website') + wt, 'flat') });
  return html + arrange('domains', B);
}
