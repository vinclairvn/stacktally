import { arrange } from '../arrange.js';
import { decideSeg, dueChip, pmChip, unvDot, whenCell, whoBlock, whoOf } from '../lib/chips.js';
import { blk, figures, folded, h, ic, kpi, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { fmtDate, fmtMoney, fmtRep, fmtShort, now, reportCurrency, approx } from '../lib/format.js';
import { logoOf } from '../lib/logos.js';
import { t as tr, tn } from '../lib/i18n.js';
import { get, inQueue, label, leaving, origCell, planMonthly, planTitle, planWho, pmOpts, repCell, totalText } from '../lib/records.js';
import { applyChips, bulkCommon, bulkDelete, bulkSelect, fchip, tbState, tbl, toolbar } from '../lib/table.js';
import { emptyPlans } from '../lib/empty.js';
import { customGroup, groupName, groupsOn } from '../lib/tracking.js';
import { L, S } from '../state.js';

// ---------- subscriptions ----------
function subsTable(key, subs) {
  var q = inQueue(), pm = {}, conv = {};
  subs.forEach(function (s) { pm[s.id] = planMonthly(s); });
  core.convertColumn(S.db, subs.map(function (s) { return pm[s.id].entry; }), reportCurrency(), null).rows.forEach(function (r, i) { conv[subs[i].id] = r; });
  return tbl({ key: key, cls: 't-plans', rows: subs, pick: true, csv: 'subscriptions', rowCls: function (s) { return leaving(s) ? 'dim' : ''; }, id: function (s) { return s.id; }, open: function (s) { return 'subscriptions:' + s.id; },
    text: function (s) { var a = get('accounts', s.accountId), e = a && get('emails', a.loginEmailId); return [planTitle(s), s.name, s.plan, (get('providers', s.providerId) || {}).name, e && e.address, L.cat[s.category], L.sub[s.status]].join(' '); },
    cols: [
      { k: 'name', h: 'col.plan', cls: 'first', sort: function (s) { return planWho(s).name.toLowerCase(); }, cell: function (s) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoOf('subscriptions', s) + whoBlock(whoOf(s), { mark: unvDot('subscriptions', s, q), chip: s.status === 'active' || s.status === 'canceling' ? '' : '<span class="chip ' + (s.status === 'unknown' ? 'red' : '') + '">' + h(L.sub[s.status] || s.status) + '</span>' }) + '</div>'; } },
      { k: 'next', h: 'col.renewal', cls: 'when', sort: function (s) { return core.parseT(s.nextRenewalAt) || core.parseT(s.cancelsAt); }, cell: function (s) { var nr = core.parseT(s.nextRenewalAt), cn = core.parseT(s.cancelsAt); if (s.status === 'canceled') return '<span class="muted">' + h(L.sub.canceled || '—') + '</span>'; if (s.status === 'canceling' && (cn || nr)) return '<b class="num">' + fmtDate(cn || nr) + '</b><small>' + tr('cancel.ends_on') + '</small>'; return nr && ['active', 'trial'].indexOf(s.status) >= 0 ? whenCell(nr) : nr ? '<b class="num">' + fmtDate(nr) + '</b>' : cn ? '<b class="num">' + fmtDate(cn) + '</b><small>' + tr('subs.cancels_from') + '</small>' : '<span class="muted">—</span>'; } },
      { k: 'pm', h: 'today.col_from', cls: 'card', sort: function (s) { return s.paymentMethodId; }, cell: function (s) { return pmChip(s.paymentMethodId, true); } },
      { k: 'price', h: 'col.original', cls: 'r c-price', sort: function (s) { return core.monthlyCost(S.db, s).amount || null; }, cell: function (s) { var m = s.expectedRenewal || s.price; return origCell(m, s.priceVaries === true) + (m && m.amount != null && s.cycle ? '<small>/' + h(s.cycle === 'term' ? tn('fmt.months', s.termMonths) : L.cycle[s.cycle] || s.cycle) + '</small>' : ''); } },
      { k: 'rep', h: 'subs.col_month', cls: 'r c-rep', sort: function (s) { return core.monthlyCost(S.db, s).amount || null; }, cell: function (s) { var c = pm[s.id], r = conv[s.id]; return c.entry === undefined ? '<span class="muted">—</span>' : repCell(c.missingFx ? { missingFx: true } : r); } },
      { k: 'dec', h: 'col.decision', cls: 'dec', cell: function (s) { return ['active', 'trial'].indexOf(s.status) >= 0 && ['yearly', 'term', 'quarterly'].indexOf(s.cycle) >= 0 ? decideSeg('subscriptions', s) : '<span class="muted">—</span>'; } }],
    bulk: bulkCommon(key).concat([bulkSelect(key, 'status', tr('bulk.status'), Object.keys(L.sub).map(function (k) { return [k, L.sub[k]]; })), bulkSelect(key, 'paymentMethodId', tr('bulk.card'), pmOpts()), bulkSelect(key, 'scope', tr('bulk.scope'), Object.keys(L.scope).map(function (k) { return [k, L.scope[k]]; })), bulkDelete(key)]),
    total: function (rs) { var c = core.convertColumn(S.db, rs.map(function (s) { return pm[s.id].entry; }), reportCurrency(), null); return { name: '<b>' + tr('subs.total_mo') + '</b><small>' + tn('tb.u.plan', rs.length) + '</small>', rep: '<b class="num">' + h(totalText(c.total)) + '</b>' }; },
    empty: 'subs.empty' });
}
// ---------- the plans of one group (other software, bills, insurance, ...): row 1 = 3 money tiles; row 2 = decide keep/drop; row 3 = the plans ----------
// AI plans and hosting have pages of their own, and the total of all groups is on the Spending page: a plan is listed in one place only.
export function plansGroup() { var g = S.subsGroup; return core.TRACK_GROUPS.indexOf(g) >= 0 || customGroup(g) ? g : 'apps'; }
export function vSubs() {
  var LIVE = ['active', 'trial', 'canceling', 'paused', 'unknown'], st = tbState('subs', { cat: '', pm: '' }), t = now(), q = inQueue(), dec = {}, grp = plansGroup();
  var decs = core.renewalDecisions(S.db, t).pending;
  decs.forEach(function (x) { if (x.c === 'subscriptions') dec[x.rec.id] = 1; });
  var showCanc = !!(S.showCanc && S.showCanc.subs), nCanc = S.db.subscriptions.filter(function (s) { return s.status === 'canceled' && core.groupOfPlan(s) === grp && (!st.cat || s.category === st.cat) && (!st.pm || s.paymentMethodId === st.pm); }).length;
  var base = S.db.subscriptions.filter(function (s) {
    if (LIVE.indexOf(s.status) < 0 && !(showCanc && s.status === 'canceled')) return false;
    if (core.groupOfPlan(s) !== grp) return false;
    if (st.cat && s.category !== st.cat) return false; if (st.pm && s.paymentMethodId !== st.pm) return false; return true;
  }).sort(function (a, b) { return (core.parseT(a.nextRenewalAt) || core.parseT(a.cancelsAt) || 9e15) - (core.parseT(b.nextRenewalAt) || core.parseT(b.cancelsAt) || 9e15); });
  var CH = [{ k: 'soon', ic: 'clock', label: tr('subs.c_soon'), tone: 'amber', f: function (s) { var n = core.parseT(s.nextRenewalAt); return n != null && n - t <= 30 * core.DAY && n >= t - core.DAY; } },
    { k: 'undec', ic: 'help', label: tr('subs.c_undecided'), tone: 'amber', f: function (s) { return !!dec[s.id]; } },
    { k: 'nocycle', ic: 'subs', label: tr('subs.c_nocycle'), f: function (s) { return !s.cycle; } },
    { k: 'unv', ic: 'shield_q', label: L.meta.unverified, f: function (s) { return !!q['subscriptions:' + s.id]; } }];
  var rows = applyChips('subs', base, CH), table = subsTable('subs', rows);
  // the three tiles count this group's live plans only
  var gs = S.db.subscriptions.filter(function (s) { return core.groupOfPlan(s) === grp; }), gc = core.convertColumn(S.db, gs.map(function (s) { return planMonthly(s).entry; }), reportCurrency(), null);
  var nLive = gs.filter(function (s) { return ['active', 'trial'].indexOf(s.status) >= 0; }).length, nTracked = gs.filter(function (s) { return LIVE.indexOf(s.status) >= 0; }).length;
  var rec = { monthly: gc.total.amount, annual: core.convertColumn(S.db, [{ amount: gc.total.amount * 12, currency: reportCurrency() }], reportCurrency(), null).total.amount, estimated: gc.total.estimated, unknown: gc.total.unknown };
  var sel = function (k, ph, opts) { return '<select class="fsel" data-tsel="subs.' + k + '" aria-label="' + h(String(ph).replace(/<[^>]+>/g, '')) + '"><option value="">' + ph + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '"' + (st[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
  var canc = nCanc || showCanc ? fchip('data-act="showcanc" data-v="subs"', 'archive', tr('filt.show_canc'), nCanc, showCanc) : '';
  var html = pageHead(groupName(grp), h(tn('filt.lede_plans', nTracked)), (gs.length ? '<button class="btn" data-act="export-ics" title="' + h(tr('ics.hint')) + '">' + ic('cal') + tr('filt.ics') + '</button><button class="btn" data-act="csv" data-t="subs">' + ic('download') + tr('tb.csv') + '</button>' : '') + '<button class="btn pri" data-act="new" data-c="subscriptions" data-g="' + h(grp) + '">' + ic('plus') + tr('ai.add_plan') + '</button>');
  if (!gs.length) return html + emptyPlans(S.db.subscriptions.length || grp !== 'apps' ? [grp] : groupsOn());
  var B = [figures(['monthly', 'annual', 'noprice'], [
    kpi(tr('today.recurring'), approx(rec) + fmtShort(rec.monthly), tn('trk.live', nLive), '', null, 'wallet'),
    kpi(tr('subs.k_annual'), approx(rec) + fmtShort(rec.annual), tr('subs.if_keep'), '', null, 'trend'),
    kpi(tr('subs.k_noprice'), tn('tb.u.plan', rec.unknown), rec.unknown ? tr('subs.noprice_note') : tr('subs.all_priced'), (rec.unknown ? 'amber' : ''), null, 'alert')])];
  // decide: plans renewing within 30 days that still need Keep / Drop
  var soon = decs.filter(function (x) { return x.c === 'subscriptions' && x.at - t <= 30 * core.DAY && core.groupOfPlan(x.rec) === grp; });
  var decide = sectionHead('cal', tr('subs.decide'), soon.length || null, soon.length ? 'amber' : 'green') + (soon.length ? folded('decide', soon.map(function (x) {
    return lrow(logoOf('subscriptions', x.rec), h(planTitle(x.rec)), h(fmtDate(x.at)) + ' · ' + (x.money ? h(fmtMoney(x.money)) : '—') + ' ' + dueChip(x.at), decideSeg('subscriptions', x.rec), 'subscriptions:' + x.rec.id);
  }), 6) : okLine(tr('subs.none_to_decide')));
  B.push({ id: 'decide', w: 3, html: blk(3, decide, 'hero') });
  B.push({ id: 'all', w: 3, html: blk(3, toolbar('subs', CH, 'tb.u.plan', canc + sel('cat', tr('subs.any_cat'), Object.keys(L.cat).map(function (k) { return [k, L.cat[k]]; })) + sel('pm', tr('subs.any_card'), pmOpts()), { head: true, also: ['cat', 'pm'] }) + table + '<span class="vh"><h2>' + h(groupName(grp)) + '</h2></span>', 'flat') });
  return html + arrange('subs', B);
}
