import { arrange } from '../arrange.js';
import { decideSeg, dueChip, pmChip, unvDot } from '../lib/chips.js';
import { blk, copyable, h, ic, kpi, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtDate, fmtMoney, fmtRep, fmtShort, now, reportCurrency, approx } from '../lib/format.js';
import { logoOf } from '../lib/logos.js';
import { t as tr, tn } from '../lib/i18n.js';
import { get, hintText, inQueue, label, origCell, planMonthly, pmOpts, repCell, totalText } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, fchip, tbState, tbl, toolbar, utabs } from '../lib/table.js';
import { emptyState } from '../lib/ill.js';
import { groupChip, groupIcon, groupName, groupOn, groupTone, groupsOn } from '../lib/tracking.js';
import { L, S } from '../state.js';

// ---------- subscriptions ----------
export function subsTable(key, subs) {
  var q = inQueue(), pm = {}, conv = {};
  subs.forEach(function (s) { pm[s.id] = planMonthly(s); });
  core.convertColumn(S.db, subs.map(function (s) { return pm[s.id].entry; }), reportCurrency(), null).rows.forEach(function (r, i) { conv[subs[i].id] = r; });
  return tbl({ key: key, rows: subs, pick: true, csv: 'subscriptions', id: function (s) { return s.id; }, open: function (s) { return 'subscriptions:' + s.id; },
    text: function (s) { var a = get('accounts', s.accountId), e = a && get('emails', a.loginEmailId); return [s.name, s.plan, (get('providers', s.providerId) || {}).name, e && e.address, L.cat[s.category], L.sub[s.status]].join(' '); },
    cols: [
      { k: 'name', h: 'col.plan', cls: 'first', sort: function (s) { return s.name.toLowerCase(); }, cell: function (s) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoOf('subscriptions', s) + '<div style="min-width:0"><span class="nm" title="' + h(s.name) + '">' + h(s.name) + unvDot('subscriptions', s, q) + '</span><small class="sm2">' + (s.status !== 'active' ? '<span class="chip ' + (s.status === 'canceling' ? 'amber' : s.status === 'unknown' ? 'red' : '') + '">' + h(L.sub[s.status] || s.status) + '</span>' : '') + (groupsOn().length > 1 ? groupChip(core.groupOfPlan(s)) : '') + '<span class="sm2t">' + h((get('providers', s.providerId) || {}).name || '') + (s.category ? ' · ' + h(L.cat[s.category] || s.category) : '') + '</span></small></div></div>'; } },
      { k: 'acct', h: 'col.account', cls: 'cap', cell: function (s) { var acc = get('accounts', s.accountId), em = acc && get('emails', acc.loginEmailId); return em ? copyable(em.address) : acc ? h(label('accounts', acc)) : '<span class="muted">—</span>'; } },
      { k: 'next', h: 'col.renewal', sort: function (s) { return core.parseT(s.nextRenewalAt) || core.parseT(s.cancelsAt); }, cell: function (s) { var nr = core.parseT(s.nextRenewalAt), cn = core.parseT(s.cancelsAt); if (s.status === 'canceled') return '<span class="muted">' + h(L.sub.canceled || '—') + '</span>'; if (s.status === 'canceling' && (cn || nr)) return '<div class="num" style="font-weight:800">' + fmtDate(cn || nr) + '</div><small>' + tr('cancel.ends_on') + '</small>'; return nr ? '<div class="num" style="font-weight:800">' + fmtDate(nr) + '</div>' + (['active', 'trial'].indexOf(s.status) >= 0 ? dueChip(nr) : '') : cn ? '<div class="num">' + fmtDate(cn) + '</div><small>' + tr('subs.cancels_from') + '</small>' : '<span class="muted">—</span>'; } },
      { k: 'price', h: 'col.original', cls: 'r', sort: function (s) { return core.monthlyCost(S.db, s).amount || null; }, cell: function (s) { return origCell(s.expectedRenewal || s.price, s.priceVaries === true); } },
      { k: 'cyc', h: '', cls: 'cyc', cell: function (s) { var m = s.expectedRenewal || s.price; return m && m.amount != null && s.cycle ? '/' + h(s.cycle === 'term' ? tn('fmt.months', s.termMonths) : L.cycle[s.cycle] || s.cycle) : ''; } },
      { k: 'rep', h: 'col.in_report', hp: { cur: reportCurrency() }, hs: 'today.per_month', cls: 'r', sort: function (s) { return core.monthlyCost(S.db, s).amount || null; }, cell: function (s) { var c = pm[s.id], r = conv[s.id]; return c.entry === undefined ? '<span class="muted">—</span>' : repCell(c.missingFx ? { missingFx: true } : r); } },
      { k: 'pm', h: 'col.card', sort: function (s) { return s.paymentMethodId; }, cell: function (s) { return pmChip(s.paymentMethodId); } },
      { k: 'dec', h: 'col.decision', cls: 'dec', cell: function (s) { return ['active', 'trial'].indexOf(s.status) >= 0 && ['yearly', 'term', 'quarterly'].indexOf(s.cycle) >= 0 ? decideSeg('subscriptions', s) : '<span class="muted">—</span>'; } }],
    bulk: bulkCommon(key).concat([bulkSelect(key, 'status', tr('bulk.status'), Object.keys(L.sub).map(function (k) { return [k, L.sub[k]]; })), bulkSelect(key, 'paymentMethodId', tr('bulk.card'), pmOpts()), bulkSelect(key, 'scope', tr('bulk.scope'), Object.keys(L.scope).map(function (k) { return [k, L.scope[k]]; })), bulkDelete(key)]),
    total: function (rs) { var c = core.convertColumn(S.db, rs.map(function (s) { return pm[s.id].entry; }), reportCurrency(), null); return { name: '<b>' + tr('subs.total_mo') + '</b><small>' + tn('tb.u.plan', rs.length) + '</small>', rep: '<b class="num">' + h(totalText(c.total)) + '</b>' }; },
    empty: 'subs.empty' });
}
// ---------- Plans: row 1 = 3 money tiles; row 2 = decide keep/drop (hero, 2) + savings (1); row 3 = all plans (3) ----------
export function vSubs() {
  var LIVE = ['active', 'trial', 'canceling', 'paused', 'unknown'], st = tbState('subs', { cat: '', pm: '' }), t = now(), q = inQueue(), dec = {};
  // one filter chip per group that is on (Plans page and the sidebar entries of bills, insurance, ... use the same filter); a group that was switched off falls back to all
  var on = groupsOn(), grp = on.indexOf(S.subsGroup) >= 0 ? S.subsGroup : '';
  var decs = core.renewalDecisions(S.db, t).pending;
  decs.forEach(function (x) { if (x.c === 'subscriptions') dec[x.rec.id] = 1; });
  var showCanc = !!(S.showCanc && S.showCanc.subs), nCanc = S.db.subscriptions.filter(function (s) { return s.status === 'canceled' && (!grp || core.groupOfPlan(s) === grp) && (!st.cat || s.category === st.cat) && (!st.pm || s.paymentMethodId === st.pm); }).length;
  var base = S.db.subscriptions.filter(function (s) {
    if (LIVE.indexOf(s.status) < 0 && !(showCanc && s.status === 'canceled')) return false;
    if (grp && core.groupOfPlan(s) !== grp) return false;
    if (st.cat && s.category !== st.cat) return false; if (st.pm && s.paymentMethodId !== st.pm) return false; return true;
  }).sort(function (a, b) { return (core.parseT(a.nextRenewalAt) || core.parseT(a.cancelsAt) || 9e15) - (core.parseT(b.nextRenewalAt) || core.parseT(b.cancelsAt) || 9e15); });
  var CH = [{ k: 'soon', ic: 'clock', label: tr('subs.c_soon'), tone: 'amber', f: function (s) { var n = core.parseT(s.nextRenewalAt); return n != null && n - t <= 30 * core.DAY && n >= t - core.DAY; } },
    { k: 'undec', ic: 'help', label: tr('subs.c_undecided'), tone: 'amber', f: function (s) { return !!dec[s.id]; } },
    { k: 'nocycle', ic: 'subs', label: tr('subs.c_nocycle'), f: function (s) { return !s.cycle; } },
    { k: 'unv', ic: 'shield_q', label: L.meta.unverified, f: function (s) { return !!q['subscriptions:' + s.id]; } }];
  var rows = applyChips('subs', base, CH), rec = core.recurring(S.db), table = subsTable('subs', rows), nLive = 0;
  // on a group's page the three tiles count that group's live plans only (the domain fees belong to the Domains group)
  if (grp) {
    var gs = S.db.subscriptions.filter(function (s) { return core.groupOfPlan(s) === grp; }), gc = core.convertColumn(S.db, gs.map(function (s) { return planMonthly(s).entry; }), reportCurrency(), null);
    nLive = gs.filter(function (s) { return ['active', 'trial'].indexOf(s.status) >= 0; }).length;
    rec = { monthly: gc.total.amount, annual: core.convertColumn(S.db, [{ amount: gc.total.amount * 12, currency: reportCurrency() }], reportCurrency(), null).total.amount, estimated: gc.total.estimated, unknown: gc.total.unknown };
  }
  var sel = function (k, ph, opts) { return '<select class="fsel" data-tsel="subs.' + k + '" aria-label="' + h(String(ph).replace(/<[^>]+>/g, '')) + '"><option value="">' + ph + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '"' + (st[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
  var own = grp && grp !== 'apps' && grp !== 'ai' && grp !== 'domains', inLive = S.db.subscriptions.filter(function (s) { return LIVE.indexOf(s.status) >= 0; });
  // the group tabs: All plus one per group that is on, each with its live plan count
  var tabs = utabs([{ attrs: 'data-act="subgrp" data-v="all"', icon: ic('layers'), label: tr('trk.all'), n: inLive.length, on: !grp }].concat(on.map(function (g) { return { attrs: 'data-act="subgrp" data-v="' + h(g) + '"', icon: ic(groupIcon(g)), label: groupName(g), n: inLive.filter(function (s) { return core.groupOfPlan(s) === g; }).length, on: grp === g }; })), tr('trk.group'));
  var canc = nCanc || showCanc ? fchip('data-act="showcanc" data-v="subs"', 'archive', tr('m1m2.show_canc'), nCanc, showCanc) : '';
  var nTracked = grp ? inLive.filter(function (s) { return core.groupOfPlan(s) === grp; }).length : inLive.length;
  var html = pageHead(own ? groupName(grp) : tr('nav.subs'), h(tn('m1m2.lede_plans', nTracked)), (S.db.subscriptions.length ? '<button class="btn" data-act="export-ics" title="' + h(tr('ics.hint')) + '">' + ic('cal') + tr('m1m2.ics') + '</button><button class="btn" data-act="csv" data-t="subs">' + ic('download') + tr('tb.csv') + '</button>' : '') + '<button class="btn pri" data-act="new" data-c="subscriptions">' + ic('plus') + tr('ai.add_plan') + '</button>');
  if (!S.db.subscriptions.length) return html + emptyState('empty', 'emp.plans', 'emp.plans_btn', 'subscriptions');
  var B = [{ id: 'monthly', w: 1, stretch: true, html: kpi(tr('today.recurring'), approx(rec) + fmtShort(rec.monthly), grp ? tn('trk.live', nLive) : tr('subs.incl_domains'), 's1', null, 'wallet') },
    { id: 'annual', w: 1, stretch: true, html: kpi(tr('subs.k_annual'), approx(rec) + fmtShort(rec.annual), tr('subs.if_keep'), 's1', null, 'trend') },
    { id: 'noprice', w: 1, stretch: true, html: kpi(tr('subs.k_noprice'), tn(groupOn('domains') && (!grp || grp === 'domains') ? 'subs.n_plans_domains' : 'tb.u.plan', rec.unknown), rec.unknown ? tr('subs.noprice_note') : tr('subs.all_priced'), 's1' + (rec.unknown ? ' amber' : ''), null, 'alert') }];
  // decide: plans renewing within 30 days that still need Keep / Drop
  var soon = decs.filter(function (x) { return x.c === 'subscriptions' && x.at - t <= 30 * core.DAY && (!grp || core.groupOfPlan(x.rec) === grp); });
  var decide = sectionHead('cal', tr('subs.decide'), soon.length || null, soon.length ? 'amber' : 'green') + (soon.length ? soon.map(function (x) {
    return lrow(logoOf('subscriptions', x.rec), h(x.rec.name), h(fmtDate(x.at)) + ' · ' + (x.money ? h(fmtMoney(x.money)) : '—') + ' · ' + dueChip(x.at), decideSeg('subscriptions', x.rec), 'subscriptions:' + x.rec.id);
  }).join('') : okLine(tr('subs.none_to_decide')));
  var hints = core.savingsHints(S.db).filter(function (x) { return !grp || (x.sub ? core.groupOfPlan(x.sub) === grp : grp === 'domains'); }), hs = S.hintsAll ? hints : hints.filter(function (x) { return x.kind !== 'no_website'; }).slice(0, 6), nNoWeb = hints.filter(function (x) { return x.kind === 'no_website'; }).length;
  var save = sectionHead('trend', tr('today.savings'), hints.length || null, hints.length ? 'amber' : '', nNoWeb ? '<button class="linkbtn" data-act="hintsall">' + (S.hintsAll ? tr('today.collapse') : tn('subs.more_domains', nNoWeb)) + '</button>' : '', null, 'save') +
    (hs.length ? hs.map(function (x) { var c = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(c, r), h(r.name), h(hintText(x)), x.monthly ? '≈ ' + fmtShort(x.monthly) + '<small>' + tr('today.per_month') + '</small>' : '', c + ':' + r.id); }).join('') : okLine(tr('today.no_savings')));
  B.push({ id: 'decide', w: 2, html: blk(2, decide, 'hero') }, { id: 'savings', w: 1, html: blk(1, save) });
  B.push({ id: 'all', w: 3, html: blk(3, toolbar('subs', CH, 'tb.u.plan', canc + sel('cat', tr('subs.any_cat'), Object.keys(L.cat).map(function (k) { return [k, L.cat[k]]; })) + sel('pm', tr('subs.any_card'), pmOpts()), { head: true, tabs: tabs, also: ['cat', 'pm'] }) + table + '<span class="vh"><h2>' + h(grp ? groupName(grp) : tr('subs.all')) + '</h2></span>', 'flat') });
  return html + arrange('subs', B);
}
