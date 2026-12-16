import { arrange } from '../arrange.js';
import { autoChip, decideSeg, dueChip, planChip, pmChip, statusChip, unvDot } from '../lib/chips.js';
import { emptyDomains } from '../lib/empty.js';
import { blk, extBtn, folded, h, ic, pageHead, sectionHead } from '../lib/dom.js';
import { approx, dayDiff, fmtDate, fmtMoney, fmtRep, fmtShort, now, reportCurrency, whenText, ymLabel } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoImg, logoOf, provTile } from '../lib/logos.js';
import { bareHosts, decisionOf, get, hostPlans, inQueue, leaving, link, origCell, planWho, pmOpts, rep, repCell, totalText } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, tbState, tbl, toolbar, utabs } from '../lib/table.js';
import { L, S, lsGet } from '../state.js';

// What happens to a domain next, in one chip: it renews, it stops, or (nobody recorded which) it expires.
function domChip(d) {
  var at = core.parseT(d.expiresAt); if (at == null) return '<span class="muted">' + h(tr('dom.date_unknown')) + '</span>';
  var days = dayDiff(at), date = fmtDate(at, core.vn(at).y !== core.vn(now()).y), left = days >= 0 && days <= 60 ? '<span class="rn-l"> \u00b7 ' + h(days > 1 ? tn('today.left', days) : whenText(at)) + '</span>' : '';
  if (days < 0) return statusChip('red', h(tr('dom.ended', { date: date })));
  return d.autoRenew === false ? statusChip('red', h(tr('dom.off_until', { date: date }))) : statusChip(days <= 30 ? 'amber' : '', h(tr(d.autoRenew ? 'rn.charge' : 'rn.cancels', { when: date })) + left);
}
// One thing paid for by the year: logo, name over its details, what happens next, the price of a year. ref opens the record.
function payRow(o) {
  return '<div class="yr' + (o.cls ? ' ' + o.cls : '') + '" data-open="' + h(o.ref) + '">' + o.logo + '<div class="tw"><b title="' + h(o.name) + '">' + h(o.name).replace(/\.(?=\w)/g, '.<wbr>') + (o.mark || '') + '</b>' + (o.sub ? '<small title="' + h(o.sub) + '">' + h(o.sub) + '</small>' : '') + (o.warn || '') + '</div><div class="yr-c">' + (o.chip || '') + '</div><div class="yr-m">' + o.price + '</div></div>';
}
// v: { amount, estimated, missingFx } of a year in the report currency; money: the price as recorded; note: how it is really charged when that is not yearly
function yearPrice(v, money, note, add) {
  if (v.amount != null && !v.unknown) return '<b class="num">' + h((v.estimated ? '\u2248 ' : '') + fmtRep(v.amount)) + '</b><small>' + h(note || tr('dom.a_year')) + '</small>';
  if (v.missingFx && money) return '<b class="num">' + h(fmtMoney(money)) + '</b><small>' + h(tr('rec.no_rate')) + '</small>';
  return '<button class="btn sm" ' + add + '>' + ic('plus') + h(tr('dom.add_price')) + '</button>';
}
var MANY_REGS = 6;
// ---------- Domains & Hosting: what a year costs; hosting (it costs the most); domains (rows, or the full table); websites ----------
export function vDomains() {
  var t = now(), st = tbState('domains', { reg: '' }), q = inQueue(), web = {}, undec = {};
  S.db.websites.forEach(function (w) { if (w.domainId) web[w.domainId] = w; });
  core.renewalDecisions(S.db, t).pending.forEach(function (x) { if (x.c === 'domains') undec[x.rec.id] = 1; });
  var gone = function (d) { return ['closed', 'expired'].indexOf(d.status) >= 0; };
  var exp = function (d) { return core.parseT(d.expiresAt); };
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
  var dix = core.index(S.db), anyChip = Object.values(tbState('domains').chips).some(Boolean);
  var dropWarn = function (d, pv) { return decisionOf('domains', d) === 'drop' && d.autoRenew === true ? '<small class="warn-l">' + ic('alert') + h(tr('dom.warn_drop', { site: pv ? pv.name : tr('risk.registrar').toLowerCase() })) + '</small>' : ''; };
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
        var pv = get('providers', d.registrarId), ac = get('accounts', d.registrarAccountId), warn = dropWarn(d, pv);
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
  var html = pageHead(tr('nav.domains'), '', '<button class="btn" data-act="new-host" data-v="">' + ic('plus') + tr('dom.add_hosting') + '</button><button class="btn pri" data-act="new" data-c="domains">' + ic('plus') + tr('dom.add_domain') + '</button>');
  var showCanc = !!(S.showCanc && S.showCanc.hosting), nCanc = hostPlans(true).length - hostPlans().length, at = function (s) { return core.parseT(s.nextRenewalAt) || core.parseT(s.cancelsAt) || 9e15; };
  var plans = hostPlans(showCanc).sort(function (a, b) { return leaving(a) - leaving(b) || at(a) - at(b); }), bare = bareHosts();
  // a yearly fee for a domain that has no record of its own yet
  var fees = S.db.subscriptions.filter(function (s) { return core.groupOfPlan(s) === 'domains' && s.category !== 'hosting' && ['canceled', 'expired'].indexOf(s.status) < 0 && !S.db.domains.some(function (d) { return d.subscriptionId === s.id; }); });
  if (!S.db.domains.length && !plans.length && !bare.length && !nCanc && !fees.length) return html + emptyDomains(S.domDraft);
  // the total of a year: the same entries the Spending page adds up, so both pages say the same
  var items = core.recurringItems(S.db).filter(function (x) { return x.group === 'domains'; }), isHost = function (x) { return x.c === 'subscriptions' && x.rec.category === 'hosting'; };
  var year = function (f) { return items.filter(f).reduce(function (s, x) { return s + x.monthly * 12; }, 0); }, est = items.some(function (x) { return x.estimated; }) ? '\u2248 ' : '';
  var noPrice = live.filter(function (d) { return d.status === 'active' && d.autoRenew !== false && core.domainYear(S.db, d, dix).unknown; }).length, noFx = items.filter(function (x) { return x.missingFx; }).length, nOff = live.filter(CH[0].f).length;
  var notes = [noPrice ? tn('dom.left_noprice', noPrice) : '', nOff ? tn('dom.left_off', nOff) : ''].filter(Boolean).map(function (x) { return '<p>' + h(x) + '</p>'; }).join('') + (noFx ? '<p><a href="#/settings">' + h(tn('led.fx_norate', noFx)) + '</a></p>' : '');
  var part = function (icon, name, v, sub) { return '<div class="yt-p"><span class="kic">' + ic(icon) + '</span><div><small>' + h(name) + '</small><b class="num">' + h(fmtRep(v)) + '</b><small>' + h(sub) + '</small></div></div>'; };
  var nHost = hostPlans().length + bare.length;
  var B = [{ id: 'money', was: ['held', 'd90', 'noprice'], w: 3, html: blk(3, '<div class="yt"><div class="fx-t"><h2>' + h(tr('dom.year_total')) + '</h2><div class="fx-v num">' + h(est + fmtRep(year(function () { return true; }))) + '</div>' + notes + '</div>' +
    part('server', 'Hosting', year(isHost), tn('dom.n_hosts', nHost)) + part('domains', 'Domain', year(function (x) { return !isHost(x); }), tn('tb.u.domain', live.length)) + '</div>', 'hero') }];
  var hosts = folded('hosting', plans.map(function (s) {
    var who = planWho(s), m = s.expectedRenewal || s.price, v = core.monthlyCost(S.db, s), free = m && m.amount === 0, pv = get('providers', s.providerId), note = s.cycle && s.cycle !== 'yearly' && m && !free ? tr('dom.charged', { v: fmtMoney(m), c: s.cycle === 'term' ? tn('fmt.months', s.termMonths) : L.cycle[s.cycle] || s.cycle }) : '';
    return payRow({ ref: 'subscriptions:' + s.id, cls: leaving(s) ? 'dim' : '', logo: logoOf('subscriptions', s), name: who.name, mark: unvDot('subscriptions', s, q), sub: [s.plan || (pv && pv.name !== who.name ? pv.name : ''), who.email].filter(Boolean).join(' \u00b7 '),
      chip: planChip(s) || (['canceled', 'expired'].indexOf(s.status) >= 0 ? '<span class="chip">' + h(L.sub[s.status]) + '</span>' : ''), price: yearPrice({ amount: v.amount * 12, unknown: v.unknown, estimated: v.estimated, missingFx: v.missingFx }, m, note, 'data-act="price" data-ref="subscriptions:' + h(s.id) + '"') });
  }).concat(bare.map(function (x) { return payRow({ ref: 'hostings:' + x.id, logo: provTile(x.providerId), name: x.name, sub: [x.plan, x.type].filter(Boolean).join(' \u00b7 '), price: yearPrice({ unknown: true }, null, '', 'data-act="new-host" data-v="' + h(x.id) + '"') }); })), 8);
  if (hosts || nCanc) B.push({ id: 'hosting', w: 3, html: blk(3, sectionHead('server', 'Hosting', nHost, '', nCanc ? '<button class="linkbtn" data-act="showcanc" data-v="hosting">' + h(showCanc ? tr('cancel.hide') : tr('cancel.show', { n: nCanc })) + '</button>' : '', null, 'g-domains') + '<div class="yrs">' + hosts + '</div>') });
  var view = (S.domView || lsGet('stacktally:domview')) === 'table' ? 'table' : 'list';
  var sw = utabs([{ attrs: 'data-act="domview" data-v="list"', icon: ic('rows'), label: tr('dom.list'), on: view === 'list' }, { attrs: 'data-act="domview" data-v="table"', icon: ic('grid'), label: tr('dom.full_table'), on: view === 'table' }], tr('filt.view'));
  // registrar tabs: All plus one per registrar that holds a domain, the fullest first. Past MANY_REGS only the first ones are tabs and the rest are one select, so the bar keeps its line however many there are.
  var held = {}; live.forEach(function (d) { if (d.registrarId) held[d.registrarId] = (held[d.registrarId] || 0) + 1; });
  var regs = S.db.providers.filter(function (p) { return held[p.id] || p.id === st.reg; }).sort(function (a, b) { return (held[b.id] || 0) - (held[a.id] || 0) || a.name.localeCompare(b.name); });
  var top = regs.length > MANY_REGS ? regs.slice(0, MANY_REGS - 2) : regs, more = regs.slice(top.length), inMore = more.some(function (p) { return p.id === st.reg; }), regName = function (p) { return p.name.replace(' Registrar', ''); };
  var reg = '<div class="tb-tabs">' + utabs([{ attrs: 'data-act="reg" data-v=""', icon: ic('domains'), label: tr('dom.all_regs'), n: live.length, on: !st.reg }].concat(top.map(function (p) {
    return { attrs: 'data-act="reg" data-v="' + h(p.id) + '"', icon: provTile(p.id), label: regName(p), title: regName(p), n: held[p.id] || 0, on: st.reg === p.id }; })), tr('filt.regs')) +
    (more.length ? '<select class="fsel reg-more' + (inMore ? ' on' : '') + '" data-tsel="domains.reg" aria-label="' + h(tn('dom.more_regs', more.length)) + '"><option value="">' + h(tn('dom.more_regs', more.length)) + '</option>' + more.map(function (p) { return '<option value="' + h(p.id) + '"' + (p.id === st.reg ? ' selected' : '') + '>' + h(regName(p) + ' \u00b7 ' + (held[p.id] || 0)) + '</option>'; }).join('') + '</select>' : '') + '</div>';
  var shown = S.tbls.domains.rows; // the rows the search box leaves
  var body = view === 'table' ? table : shown.length ? '<div class="yrs">' + folded('domains', shown.map(function (d) {
    var pv = get('providers', d.registrarId), y = core.domainYear(S.db, d, dix), note = y.plan && y.plan.cycle !== 'yearly' && !y.unknown ? tr('dom.charged', { v: fmtMoney(y.money), c: y.plan.cycle === 'term' ? tn('fmt.months', y.plan.termMonths) : L.cycle[y.plan.cycle] || y.plan.cycle }) : '';
    return payRow({ ref: 'domains:' + d.id, cls: gone(d) || d.autoRenew === false ? 'dim' : '', logo: provTile(d.registrarId), name: d.name, mark: unvDot('domains', d, q), sub: pv ? pv.name.replace(' Registrar', '') : '', warn: dropWarn(d, pv),
      chip: gone(d) ? '<span class="chip">' + h(L.dom[d.status] || d.status) + '</span>' : domChip(d), price: gone(d) ? '' : yearPrice(y, y.money, note, 'data-act="price" data-ref="domains:' + h(d.id) + '"') });
  }), 40) + (view === 'list' && !st.reg && !anyChip ? fees.map(function (s) { var v = core.monthlyCost(S.db, s); return payRow({ ref: 'subscriptions:' + s.id, cls: leaving(s) ? 'dim' : '', logo: logoOf('subscriptions', s), name: planWho(s).name, sub: s.plan || '', chip: planChip(s), price: yearPrice({ amount: v.amount * 12, unknown: v.unknown, estimated: v.estimated, missingFx: v.missingFx }, s.expectedRenewal || s.price, '', 'data-act="price" data-ref="subscriptions:' + h(s.id) + '"') }); }).join('') : '') + '</div>' : '<div class="empty">' + tr('dom.empty') + '</div>';
  var out = '<button class="btn sm" data-act="export-ics" title="' + h(tr('ics.hint')) + '">' + ic('cal') + tr('filt.ics') + '</button><button class="btn sm" data-act="csv" data-t="domains">' + ic('download') + tr('tb.csv') + '</button>';
  B.push({ id: 'by_expiry', w: 3, html: blk(3, sectionHead('domains', 'Domain', live.length, '', '<span class="acts">' + sw + out + '</span>') + toolbar('domains', CH, 'tb.u.domain', '', { head: true, tabs: reg }) + body, 'flat') });
  var wt = tbl({ key: 'websites', rows: S.db.websites, pick: true, csv: 'websites', id: function (w) { return w.id; }, open: function (w) { return 'websites:' + w.id; }, text: function (w) { return [w.name, w.url, w.cms].join(' '); },
    cols: [{ k: 'name', h: 'col.website', sort: function (w) { return w.name; }, cell: function (w) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (/wordpress/i.test(w.cms || '') ? logoImg('wordpress') : '<span class="tile" style="background:var(--teal)">' + ic('domains') + '</span>') + '<div><span class="nm">' + h(w.name) + '</span>' + (w.url ? '<small>' + h(w.url) + '</small>' : '') + '</div>' + (w.url ? extBtn(w.url, tr('dom.open_website')) : '') + '</div>'; } },
      { k: 'dom', h: 'col.domain', cell: function (w) { return link('domains', w.domainId); } },
      { k: 'host', h: 'col.hosting', cell: function (w) { var ho = get('hostings', w.hostingId); return ho ? '<div class="row" style="gap:8px;flex-wrap:nowrap">' + provTile(ho.providerId) + '<div>' + h(ho.name) + '</div></div>' : '<span class="muted">—</span>'; } },
      { k: 'cms', h: 'col.cms', sort: function (w) { return w.cms; }, cell: function (w) { return h(w.cms || '—'); } },
      { k: 'proj', h: 'col.project', cell: function (w) { return link('projects', w.projectId); } },
      { k: 'st', h: 'col.status', sort: function (w) { return w.status; }, cell: function (w) { return L.web[w.status] || '—'; } }],
    bulk: bulkCommon('websites').concat([bulkDelete('websites')]), empty: 'dom.web_empty' });
  B.push({ id: 'websites', w: 3, html: blk(3, sectionHead('globe', 'Website', S.db.websites.length, '', '<button class="btn sm" data-act="new" data-c="websites">' + ic('plus') + tr('dom.add_website') + '</button>') + toolbar('websites', [], 'tb.u.website') + wt, 'flat') });
  return html + arrange('domains', B);
}
