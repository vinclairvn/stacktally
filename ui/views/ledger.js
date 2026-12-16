import { arrange } from '../arrange.js';
import { CAT_CLS, spendChart, topProviders } from '../lib/chart.js';
import { pmChip } from '../lib/chips.js';
import { blk, folded, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { groupSlices, spendDonut } from '../lib/donut.js';
import { hintRow } from '../lib/hints.js';
import { groupHref, groupName, groupOn, groupTile, groupTone } from '../lib/tracking.js';
import { approx, fmtD, fmtDate, fmtMoney, fmtRep, fmtShort, monthText, now, partialNote, reportCurrency } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { pmLogo, provTile } from '../lib/logos.js';
import { bareHosts, get, hostPlans, label, liveDomains, planTitle, repCell, totalText, whyText } from '../lib/records.js';
import { bulkSelect, tbl, toolbar } from '../lib/table.js';
import { L, S, lfState } from '../state.js';

// a long plan name is cut in the button label; the tooltip has the whole name
function clip(s) { s = String(s || ''); return s.length > 26 ? s.slice(0, 25) + '…' : s; }

// The app handles Ledger filters on its root before this listener runs.
if (typeof document !== 'undefined') document.addEventListener('click', function (e) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  var link = e.target.closest('.lc-chart a, [data-lc-ledger-table]');
  if (!link) return;
  e.preventDefault();
  if (link.hasAttribute('data-lc-ledger-table')) {
    var table = document.getElementById('ledger-table');
    if (table) { table.focus({ preventScroll: true }); table.scrollIntoView(); }
  } else {
    document.querySelector('.lc-chart a[data-v="' + link.dataset.v + '"]')?.focus({ preventScroll: true });
  }
});

// Amounts rounded for display that still add up to the rounded total: the leftover cent goes to the part that was rounded the furthest.
export function roundedParts(parts, total) {
  var k = Math.pow(10, core.currencyDigits(reportCurrency())), r = parts.map(function (v) { return Math.round(v * k); });
  var left = Math.round(total * k) - r.reduce(function (a, b) { return a + b; }, 0), step = left < 0 ? -1 : 1;
  parts.map(function (v, i) { return { i: i, off: (v * k - r[i]) * step }; }).sort(function (a, b) { return b.off - a.off; }).slice(0, Math.abs(left)).forEach(function (x) { r[x.i] += step; });
  return r.map(function (v) { return v / k; });
}
// The fixed cost of a month, the largest figure of the page, and the groups it is made of: each row opens the page that lists that group.
function fixedBlock() {
  var items = core.recurringItems(S.db), rec = core.recurring(S.db), by = {}, total = 0;
  items.forEach(function (x) { var g = by[x.group] || (by[x.group] = { id: x.group, n: 0, monthly: 0 }); g.n++; g.monthly += x.monthly; total += x.monthly; });
  var count = function (g) { var n = hostPlans().length + bareHosts().length; return g.id === 'domains' ? [n ? tn('dom.n_hosts', n) : '', tn('tb.u.domain', liveDomains().length)].filter(Boolean).join(', ') : tn('tb.u.plan', g.n); };
  var groups = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.monthly - a.monthly; }), shown = roundedParts(groups.map(function (g) { return g.monthly; }), rec.monthly);
  var rows = groups.map(function (g, i) {
    return '<a class="fx-r g-' + groupTone(g.id) + '" href="' + h(groupHref(g.id)) + '">' + groupTile(g.id) + '<span class="fx-n"><b>' + h(g.id === 'ai' ? tr('nav.ai') : groupName(g.id)) + '</b><small>' + h(count(g) + (groupOn(g.id) ? '' : ' \u00b7 ' + tr('led.fx_hidden'))) +
      '</small></span><span class="fx-b" aria-hidden="true"><i style="width:' + (total ? 100 * g.monthly / total : 0).toFixed(1) + '%"></i></span><b class="num">' + h(fmtRep(shown[i])) + '</b><i class="fx-go" aria-hidden="true">\u2192</i></a>';
  });
  var after = function (list, max) { return fmtRep(list.slice(max).reduce(function (a, b) { return a + b; }, 0)); };
  var noFx = items.filter(function (x) { return x.missingFx; }).length, noPrice = items.filter(function (x) { return x.unknown && !x.missingFx; }).length;
  var notes = [noPrice ? '<p>' + h(tn('led.fx_noprice', noPrice)) + '</p>' : '', noFx ? '<p><a href="#/settings">' + h(tn('led.fx_norate', noFx)) + '</a></p>' : ''].join('');
  return blk(3, '<div class="fx"><div class="fx-t"><h2>' + h(tr('led.fx_month')) + '</h2><div class="fx-v num">' + h((rec.estimated ? '\u2248 ' : '') + fmtRep(rec.monthly)) + '</div><p>' + h(tr('led.fx_year', { v: fmtRep(rec.annual) })) + '</p>' + notes + '</div><div class="fx-l">' +
    (rows.length ? folded('groups', rows, 6, after(shown, 6)) : '<p class="muted">' + h(tr('led.fx_none')) + '</p>') + '</div></div>', 'hero fx-blk');
}
// The same monthly total, split by the card that pays it.
function cardsBlock() {
  var per = {};
  core.recurringItems(S.db).forEach(function (x) { if (x.monthly) per[x.paymentMethodId || ''] = (per[x.paymentMethodId || ''] || 0) + x.monthly; });
  var t = now(), next = {};
  core.renewals(S.db, t, t + 30 * core.DAY).forEach(function (e) { var id = (e.sub || e.domain).paymentMethodId || ''; if (e.kind !== 'cancels') next[id] = (next[id] || 0) + (e.amount || 0); });
  var ids = Object.keys(per).sort(function (a, b) { return !a - !b || per[b] - per[a]; });
  var shown = roundedParts(ids.map(function (id) { return per[id]; }), core.recurring(S.db).monthly);
  return sectionHead('cards', tr('led.fx_cards'), null, '', null, null, 'acct') + (folded('cards', ids.map(function (id, i) {
    var p = get('paymentMethods', id);
    return lrow('<span class="logo">' + (p ? pmLogo(p) : ic('help')) + '</span>', h(p ? p.label : tr('led.fx_nocard')), next[id] ? h(tr('led.next30', { v: fmtRep(next[id]) })) : '', '<b class="num">' + h(fmtRep(shown[i])) + '</b><small>' + h(tr('today.per_month')) + '</small>', p ? 'paymentMethods:' + p.id : '');
  }), 5, fmtRep(shown.slice(5).reduce(function (a, b) { return a + b; }, 0))) || '<p class="muted">' + h(tr('led.fx_none')) + '</p>');
}
function savingsBlock() {
  var hints = core.savingsHints(S.db), hs = S.hintsAll ? hints : hints.filter(function (x) { return x.kind !== 'no_website'; }).slice(0, 4), nNoWeb = hints.filter(function (x) { return x.kind === 'no_website'; }).length;
  return sectionHead('trend', tr('today.savings'), hs.length || null, hs.length ? 'amber' : '', '', null, 'save') + (hs.length ? hs.map(hintRow).join('') : okLine(tr('today.no_savings'))) +
    (nNoWeb ? '<button class="linkbtn" data-act="hintsall">' + (S.hintsAll ? tr('today.collapse') : tn('subs.more_domains', nNoWeb)) + '</button>' : '');
}
// ---------- Spending: row 1 = the fixed cost of a month by group; row 2 = paid month by month (2) + which card pays (1); then providers, groups paid, savings, import ----------
export function vLedger() {
  var f = lfState(), t = now(), p = core.vn(t), from12 = p.m === 12 ? core.monthRange(p.y, 1).from : core.monthRange(p.y - 1, p.m + 1).from, to = core.monthRange(p.y, p.m).to;
  var mp = core.matchPrep(S.db), all = core.ledger(S.db, null, null), ymOf = function (r) { return core.isoVN(r.at).slice(0, 7); };
  var inM = f.m ? all.filter(function (r) { return ymOf(r) === f.m; }) : all;
  var keep = function (r, skip) { return (skip === 'pm' || !f.pm || r.paymentMethodId === f.pm) && (skip === 'cat' || !f.cat || (r.category || 'none') === f.cat) && (skip === 'prov' || !f.prov || r.providerId === f.prov) && (skip === 'scope' || !f.scope || (r.scope || 'none') === f.scope) && (skip === 'proj' || !f.proj || r.projectIds.indexOf(f.proj) >= 0 || r.websiteId === f.proj) && (!f.unm || skip === 'unm' || (!r.fromInvoice && r.recon !== 'matched')); };
  var rows = inM.filter(function (r) { return keep(r); });
  var ledgerColumn = function (arr) { return core.convertColumn(S.db, arr.map(function (r) { return r.amount == null ? null : { amount: r.amount, currency: reportCurrency() }; }), reportCurrency(), null); };
  var sumOf = function (arr) { return arr.reduce(function (s, r) { return s + (r.amount || 0); }, 0); };
  var catName = function (k) { return k === 'none' ? tr('led.no_cat') : L.cat[k] || k; }, provName = function (k) { var x = get('providers', k); return x ? x.name : tr('led.no_provider'); };
  var projName = function (v) { return label(v.indexOf('web_') === 0 ? 'websites' : 'projects', get(v.indexOf('web_') === 0 ? 'websites' : 'projects', v)); };
  var html = pageHead(tr('nav.ledger'), tr('led.lede'), '<button class="btn pri" id="add-stack" data-act="csv-open">' + ic('plus') + tr('add.open') + '</button>');
  var sc = spendChart(f, keep, catName);
  var selectedMonth = f.m || core.isoVN(t).slice(0, 7);
  var range = core.monthRange(+selectedMonth.slice(0, 4), +selectedMonth.slice(5));
  var monthRows = all.filter(function (r) { return r.at >= range.from && r.at < range.to && keep(r, 'unm'); });
  var groups = groupSlices(monthRows, S.db.subscriptions, reportCurrency());
  var paid = core.spendByMonth(S.db, range.from, range.to, 'providerId', function (r) { return keep(r, 'unm'); })[0];
  var byGroup = sectionHead('tag', tr('spend.by_group'), null, '', null, null, 'money') +
    spendDonut(groups, monthText(selectedMonth), approx(paid) + fmtShort(groups.total / groups.scale));
  var providers = topProviders(paid.by);
  var top = sectionHead('grid', tr('spend.top_providers'), null, '', '<a class="linkbtn" href="#/ledger" data-lc-ledger-table>' + tr('spend.view_all') + '</a>', null, 'money');
  top += providers.length ? '<ol class="lc-providers">' + providers.map(function (provider) {
    var filter = f.prov === provider.id ? '' : ' data-act="lf" data-k="prov" data-v="' + h(provider.id) + '"';
    return '<li>' + provTile(provider.id) + '<a href="#/ledger" data-lc-ledger-table' + filter + '>' + h(provName(provider.id)) +
      '</a><b class="num">' + h(fmtRep(provider.amount)) + '</b><div class="lc-provider-meter" aria-hidden="true"><span style="width:' +
      (100 * provider.amount / providers[0].amount) + '%"></span></div></li>';
  }).join('') + '</ol>' : '<p class="muted">' + tr('spend.no_providers') + '</p>';
  var B = [
    { id: 'fixed', w: 3, html: fixedBlock() },
    { id: 'chart', w: 2, stretch: true, html: blk(2, sc.head + (sc.open ? sc.stat + sc.main : ''), 'hero') },
    { id: 'bycard', w: 1, html: blk(1, cardsBlock()) },
    { id: 'bygroup', w: 1, stack: true, html: blk(1, byGroup) },
    { id: 'topprov', w: 2, html: blk(2, top) },
    { id: 'savings', w: 1, html: blk(1, savingsBlock()) }
  ];
  var unm = S.db.transactions.filter(function (x) { return ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected', 'disputed'].indexOf(x.recon) >= 0; }).sort(function (a, b) { return core.parseT(b.postedAt || b.txnAt) - core.parseT(a.postedAt || a.txnAt); });
  var um = sectionHead('txns', L.recon.unmatched, unm.length || null, unm.length ? 'amber' : 'green', unm.length ? '<button class="linkbtn" data-act="lf" data-k="unm" data-v="1">' + tr(f.unm ? 'led.show_all' : 'led.show_unmatched') + '</button>' : '', null, 'money') +
    (unm.length ? unm.slice(0, 5).map(function (x) {
      var cand = core.matchCandidates(S.db, x, mp)[0], m = x.original || (x.chargedVND != null ? { amount: x.chargedVND, currency: 'VND' } : null);
      return lrow('<span class="tile" style="background:var(--well);color:var(--muted)">' + ic('txns') + '</span>', h(x.merchant || '—'), h(fmtD(x.postedAt || x.txnAt)) + (cand ? '' : ' · ' + tr('led.no_guess')), (m ? h(fmtMoney(m)) : '—') + (cand ? '<small><button class="btn sm" data-act="match" data-t="' + h(x.id) + '" data-s="' + h(cand.sub.id) + '" title="' + h(tr('led.match_with', { name: planTitle(cand.sub), why: whyText(cand.why) })) + '">' + tr('match.match_to', { name: clip(planTitle(cand.sub)) }) + '</button></small>' : ''), 'transactions:' + x.id);
    }).join('') + (unm.length > 5 ? '<p class="muted" style="margin:10px 0 0;font-weight:700">' + tn('led.more_below', unm.length - 5) + '</p>' : '') : okLine(tr('led.all_matched')));
  // bank charges that repeat like a subscription and belong to no plan; the owner adds a plan or says it is not one (nothing is created on its own)
  var sus = core.recurringSuspects(S.db, t);
  if (sus.length) um += '<div class="tg-h">' + ic('refresh') + '<b>' + tr('watch.sus_title') + '</b><span class="cnt sm amber">' + sus.length + '</span></div>' + sus.slice(0, 3).map(function (x) {
    var m = x.money || { amount: x.amount, currency: reportCurrency() };
    return lrow('<span class="tile" style="background:var(--well);color:var(--muted)">' + ic('refresh') + '</span>', h(x.merchant), h(tn('watch.sus_sub', x.n, { cycle: tr('watch.cycle.' + x.cycle), date: fmtDate(x.last) })), h(fmtMoney(m)) + '<small><button class="btn sm" data-act="suspect-add" data-v="' + h(x.key) + '">' + tr('watch.sus_add') + '</button> <button class="btn sm ghost" data-act="notsub" data-v="' + h(x.key) + '">' + tr('watch.sus_no') + '</button></small>');
  }).join('') + (sus.length > 3 ? '<p class="muted" style="margin:10px 0 0;font-weight:700">' + tn('watch.sus_more', sus.length - 3) + '</p>' : '');
  B.push({ id: 'unmatched', w: 3, html: blk(3, um, unm.length || sus.length ? 'amber' : '') });
  // The ledger table and its filters.
  var opt = function (k, ph, list) { return '<select class="lsel" data-lsel="' + k + '" aria-label="' + h(ph) + '"><option value="">' + h(ph) + '</option>' + list.map(function (o) { return '<option value="' + h(o[0]) + '"' + (f[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
  var uniq = function (getK) { var m = {}; all.forEach(function (r) { var k = getK(r); if (k) m[k] = 1; }); return Object.keys(m); };
  var months = core.spendByMonth(S.db, from12, to, 'category').reverse().map(function (b) { return [b.ym, monthText(b.ym)]; });
  var filters = opt('m', tr('fmt.allMonths'), months) + opt('cat', tr('subs.any_cat'), uniq(function (r) { return r.category || 'none'; }).map(function (k) { return [k, catName(k)]; })) +
    opt('prov', tr('led.any_provider'), uniq(function (r) { return r.providerId; }).map(function (k) { return [k, provName(k)]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })) +
    opt('pm', tr('subs.any_card'), S.db.paymentMethods.map(function (x) { return [x.id, x.label]; })) +
    opt('scope', tr('led.any_scope'), [['business', L.scope.business], ['personal', L.scope.personal], ['none', tr('led.scope_none')]]) +
    (S.db.projects.length || S.db.websites.length ? opt('proj', tr('led.any_proj'), uniq(function (r) { return r.projectIds[0] || r.websiteId; }).map(function (k) { return [k, projName(k)]; })) : '') +
    '<button class="fchip amber' + (f.unm ? ' on' : '') + '" data-act="lf" data-k="unm" data-v="1">' + tr('led.only_unmatched') + ' <b>' + all.filter(function (r) { return !r.fromInvoice && r.recon !== 'matched'; }).length + '</b></button>';
  var table = tbl({ key: 'ledger', rows: rows, pick: true, csv: 'ledger', id: function (r) { return (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id; }, open: function (r) { return (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id; },
    text: function (r) { return [r.label, provName(r.providerId), catName(r.category || 'none'), r.src.number, r.src.merchant].join(' '); },
    cols: [
      { k: 'at', h: 'col.date', sort: function (r) { return r.at; }, cell: function (r) { return '<span class="num" style="font-weight:800">' + fmtDate(r.at) + '</span>'; } },
      { k: 'what', h: 'col.item', sort: function (r) { return String(r.label || '').toLowerCase(); }, cell: function (r) { var tag = r.websiteId ? (get('websites', r.websiteId) || {}).name : r.projectIds.length ? r.projectIds.map(function (x) { return label('projects', get('projects', x)); }).join(', ') : r.domainId ? (get('domains', r.domainId) || {}).name : ''; return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (r.providerId ? provTile(r.providerId) : '<span class="tile" style="background:var(--well);color:var(--muted)">?</span>') + '<div style="min-width:0"><span class="nm">' + h(r.label || '—') + '</span><small><i class="sw k-' + (CAT_CLS[r.category || 'none'] || 'other') + '"></i> ' + h(provName(r.providerId) + ' · ' + catName(r.category || 'none') + (tag ? ' · ' + tag : '')) + '</small></div></div>'; } },
      { k: 'pm', h: 'col.card', sort: function (r) { return r.paymentMethodId; }, cell: function (r) { return pmChip(r.paymentMethodId) + (r.pmFromPlan ? '<small>' + tr('csv.by_plan') + '</small>' : ''); } },
      { k: 'amount', h: 'col.original', cls: 'r', sort: function (r) { return r.amount; }, cell: function (r) { return r.original && r.original.amount != null ? '<span class="num orig">' + (r.amount != null && r.amount < 0 ? '−' : '') + h(fmtMoney(r.original)) + '</span>' : '<span class="muted">—</span>'; } },
      { k: 'rep', h: 'col.in_report', hp: { cur: reportCurrency() }, cls: 'r', sort: function (r) { return r.amount; }, cell: function (r) { return r.amount == null ? repCell({ missingFx: true }) : repCell({ amount: r.amount }) + (r.estimated ? '<small>' + tr('led.by_rate') + '</small>' : ''); } },
      { k: 'doc', h: 'col.invoice', sort: function (r) { return r.fromInvoice || r.src.invoiceId ? 1 : 0; }, cell: function (r) { var has = r.fromInvoice || r.src.invoiceId; return has ? '<span class="doc-ok" title="' + h(tr('led.has_invoice', { n: r.fromInvoice ? r.src.number || '' : '' })) + '">' + ic('doc') + '</span>' : '<span class="doc-no" title="' + h(tr('led.no_invoice')) + '">' + ic('doc') + '</span>'; } },
      { k: 'rec', h: 'col.recon', sort: function (r) { return r.fromInvoice ? 2 : r.recon === 'matched' ? 1 : 0; }, cell: function (r) {
        if (r.fromInvoice) return '<span class="chip" title="' + h(tr('led.inv_title')) + '">' + tr('led.no_statement') + '</span>';
        if (r.recon === 'matched') return '<span class="chip green">' + ic('check') + L.recon.matched + '</span>';
        var cand = core.matchCandidates(S.db, r.src, mp)[0];
        return '<span class="chip ' + (r.recon === 'disputed' ? 'red' : 'amber') + '">' + (L.recon[r.recon] || L.recon.unmatched) + '</span>' + (cand ? '<div style="margin-top:4px"><button class="btn sm" data-act="match" data-t="' + h(r.src.id) + '" data-s="' + h(cand.sub.id) + '" title="' + h(tr('led.match_with', { name: planTitle(cand.sub), why: whyText(cand.why) })) + '">' + tr('match.match_to', { name: clip(planTitle(cand.sub)) }) + '</button></div>' : ''); } }],
    total: function (rs) { var c = ledgerColumn(rs); return { what: '<b>' + tr('led.total') + '</b> <small>' + tn('tb.u.item', rs.length) + '</small>', rep: '<b class="num">' + h(totalText(c.total)) + '</b>' + (c.total.partial ? '<small>' + h(partialNote(c.total)) + '</small>' : '') + (c.total.unknown ? '<small>' + tn('chart.tip_nofx', c.total.unknown) + '</small>' : '') }; },
    bulk: [bulkSelect('ledger', 'scope', tr('bulk.scope'), [['business', L.scope.business], ['personal', L.scope.personal]])],
    empty: S.db.transactions.length || S.db.invoices.length ? 'led.empty_filter' : 'led.empty' });
  B.push({ id: 'ledger', w: 3, html: blk(3, sectionHead('ledger', tr('led.paid'), rows.length, '', '<span class="sh-a" style="color:var(--text)">' + (f.m ? monthText(f.m) : tr('fmt.allMonths')) + ': <b class="num">' + h(totalText(ledgerColumn(rows).total)) + '</b>' + (ledgerColumn(rows).total.partial ? ' <small>' + h(partialNote(ledgerColumn(rows).total)) + '</small>' : '') + '</span><button class="btn sm" data-act="csv-open">' + tr('csvin.open_btn') + '</button>', null, 'money') + '<div class="tb" style="padding:0 18px">' + filters + '</div>' + toolbar('ledger', [], 'tb.u.item') + table, 'flat', ' id="ledger-table" tabindex="-1"') });
  // bank CSV import opens a dialog (ui/csvimport.js)
  B.push({ id: 'import', w: 3, html: blk(3, sectionHead('download', tr('led.import'), (S.db.settings.csvProfiles || []).length || null, '', '<button class="btn sm" data-act="csv-open">' + tr('csvin.open_btn') + '</button>') + '<p class="muted" style="margin:8px 0 0">' + tr('csvin.blk_lede') + '</p>') });
  return html + arrange('ledger', B);
}
