import { dueChip, pmChip } from '../lib/chips.js';
import { blk, g3, h, ic, kpi, lrow, okLine, pageHead, sectionHead, shLink } from '../lib/dom.js';
import { countdown, fmtDate, fmtMoney, fmtShortVND, fmtVND, groupBy, monName, now, wdName, whenText } from '../lib/format.js';
import { t as tr, tn } from '../lib/i18n.js';
import { logoImg, logoOf, provTile } from '../lib/logos.js';
import { budgetName, claudeAccounts, counts, get, hintText, label, moneyCell } from '../lib/records.js';
import { todoGroups } from '../lib/todo.js';
import { L, S } from '../state.js';

// compact Claude row (Today): who, state, % bar; the full card lives on AI & Claude
function clRow(x) {
  var st = x.st, pct = st.pct, name = x.email ? x.email.address.replace(/@.*/, '') : (x.a.handle || x.a.id);
  var k = st.state === 'ready' ? 'ready' : st.state === 'low' ? 'low' : st.state === 'limited' ? 'limited' : 'other';
  var right = (st.state === 'limited' || st.state === 'low') && st.resetAt ? (L.cl[st.state] || '') + ' · ' + tr('today.reopens_in', { cd: countdown(st.resetAt) }) : (L.cl[st.state] || '') + (pct != null ? ' · ' + pct + '%' : '');
  return '<div class="clr" data-open="accounts:' + h(x.a.id) + '" title="' + h(x.email ? x.email.address : name) + '">' + logoImg('claude') + '<span class="em">' + h(name) + '</span><span class="st ' + k + '">' + h(right) + '</span><div class="bar ' + (pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'green') + '"><i style="width:' + (pct || 0) + '%"></i></div></div>';
}
// ---------- Today: row 1 = next charges (hero, 2) + Claude (1); row 2 = 3 money tiles; row 3 = to-do (2) + savings (1) ----------
export function vToday() {
  var t = now(), cls = claudeAccounts(), ready = cls.filter(function (x) { return x.st.state === 'ready'; }).length;
  var p = core.vn(t), fm = core.forecastMonth(S.db, p.y, p.m, t), rec = core.recurring(S.db);
  var mr = core.monthRange(p.y, p.m), sp = core.spend(S.db, mr.from, t + 1), lm = p.m === 1 ? core.monthRange(p.y - 1, 12) : core.monthRange(p.y, p.m - 1), spl = core.spend(S.db, lm.from, lm.to);
  var c = counts();
  var ev = core.renewals(S.db, t, t + S.upDays * core.DAY).filter(function (e) { return e.kind !== 'cancels' && !(e.money && e.money.amount === 0); });
  var over = ev.filter(function (e) { return e.kind === 'overdue'; }), future = ev.filter(function (e) { return e.kind !== 'overdue'; });
  var sum = future.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), nx = future[0];
  var groups = todoGroups(), nTodo = groups.reduce(function (s, g) { return s + g.items.length; }, 0), red = groups.some(function (g) { return g.tone === 'red' && g.items.length; });
  var vq = c.vq, tasks = nTodo + (vq.length ? 1 : 0) + (c.unmatched ? 1 : 0);
  var lede = (tasks ? tn('today.lede_tasks', tasks) : tr('today.lede_none')) + ' · ' + (nx ? tr('today.lede_next', { when: whenText(nx.at) }) : tr('today.lede_no_charge', { n: S.upDays }));
  var html = pageHead(tr('nav.today'), h(lede));
  // row 1: hero = the earliest charge, big, then the next ones
  var tabs = '<div class="tabs">' + [7, 14, 30].map(function (d) { return '<button data-act="updays" data-v="' + d + '" class="' + (S.upDays === d ? 'on' : '') + '">' + tn('today.days', d) + '</button>'; }).join('') + '</div>';
  var hero = sectionHead('cal', tr('today.upcoming'), future.length ? tn('today.n_charges', future.length) + ' · ' + fmtShortVND(sum) : tn('today.n_charges', 0), future.length ? 'amber' : 'green', tabs);
  if (nx) {
    var s = nx.sub, d = nx.domain, ref = s ? 'subscriptions:' + s.id : 'domains:' + d.id;
    hero += '<div class="nx" data-open="' + h(ref) + '">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div style="min-width:0"><div class="nm">' + h(s ? s.name : d.name) + '</div><div class="when"><span class="num">' + wdName(core.vn(nx.at).wd) + ' ' + fmtDate(nx.at) + '</span>' + dueChip(nx.at) + pmChip(s ? s.paymentMethodId : d.paymentMethodId) + '</div></div>' +
      '<div class="amt">' + (nx.money ? '<b class="num">' + h(fmtMoney(nx.money)) + '</b>' + (nx.money.currency && nx.money.currency !== 'VND' ? '<small class="num">' + (nx.vnd != null ? '≈ ' + fmtVND(nx.vnd) : tr('rec.no_rate')) + '</small>' : '') : '<small>' + tr('today.amount_unknown') + '</small>') + '</div></div>';
  }
  var rest = over.concat(future.slice(1)), shown = S.upAll ? rest : rest.slice(0, 4);
  hero += rest.length ? '<div class="tbl-wrap"><table class="t"><tbody>' + shown.map(function (e) { var r = renewalRow(e); return e.kind === 'overdue' ? r.replace('<tr ', '<tr class="over" ') : r; }).join('') + (rest.length > 4 ? '<tr class="more"><td colspan="4"><button class="linkbtn" data-act="upall">' + (S.upAll ? tr('today.collapse') : tn('today.see_more', rest.length - 4)) + '</button></td></tr>' : '') + '</tbody></table></div>' : nx ? '' : okLine(tr('today.none_in', { n: S.upDays }));
  var clb = sectionHead('<img src="assets/logos/claude.svg" alt="">', 'Claude', ready ? tn('today.ready_n', ready) : tr('today.none_ready'), ready ? 'green' : 'red', shLink('#/ai', tr('today.details'))) + cls.map(clRow).join('');
  html += cls.length ? g3(blk(2, hero, 'hero') + blk(1, clb, ready ? '' : 'red')) : g3(blk(3, hero, 'hero'));
  // row 2: three money tiles
  var bs = core.budgetStatus(S.db, p.y, p.m), bud = bs.length ? '<div class="budget">' + bs.map(function (b) { var pc = b.pct || 0; return '<div><div class="bl"><span>' + h(budgetName(b.budget)) + '</span><span class="num">' + fmtShortVND(b.usedVND) + ' / ' + fmtShortVND(b.budget.monthlyVND) + '</span></div><div class="bar ' + (pc >= 100 ? 'red' : pc >= 80 ? 'amber' : 'green') + '"><i style="width:' + Math.min(100, pc) + '%"></i></div></div>'; }).join('') + '</div>' : '';
  var over100 = bs.some(function (b) { return (b.pct || 0) >= 100; });
  html += g3(
    kpi(tr('today.spent', { m: monName(p.m) }), (sp.unknown ? '≥ ' : '') + fmtVND(sp.vnd), sp.unknown ? tn('today.no_fx', sp.unknown) : sp.fromInvoice ? tn('today.no_statement', sp.fromInvoice) : tr('today.last_month', { m: monName(p.m === 1 ? 12 : p.m - 1), v: fmtVND(spl.vnd) }), 's1' + (over100 ? ' red' : ''), 'ledger', 'wallet', bud) +
    kpi(tr('today.forecast', { m: monName(p.m) }), (fm.unknown ? '≥ ' : fm.estimated ? '≈ ' : '') + fmtShortVND(fm.totalVND), (fm.unknown ? tn('today.no_price', fm.unknown) + ' · ' : '') + tr('today.forecast_sub', { spent: fmtShortVND(fm.actualVND, true), upcoming: fmtShortVND(fm.upcomingVND, true) }), 's1', 'ledger', 'trend') +
    kpi(tr('today.recurring'), (rec.unknown ? '≥ ' : '') + fmtShortVND(rec.monthlyVND), rec.unknown ? tn('today.no_price_plans', rec.unknown) : tr('today.annual', { v: fmtShortVND(rec.annualVND) }), 's1', 'subs', 'subs'));
  // row 3: to-do (decisions, cards, domains, own tasks, unmatched, verify) + savings
  var flat = []; groups.filter(function (g) { return g.items.length; }).forEach(function (g) { g.items.forEach(function (it) { flat.push({ g: g, it: it }); }); });
  var lastG = null, todo = sectionHead('list', tr('today.todo'), tasks, tasks ? (red ? 'red' : 'amber') : 'green') + (flat.length ? '<div class="tg">' + (S.todoAll.all ? flat : flat.slice(0, 3)).map(function (x) { var hd = x.g !== lastG ? '<div class="tg-h">' + ic(x.g.icon) + '<b>' + h(x.g.title) + '</b><span class="cnt sm ' + x.g.tone + '">' + x.g.items.length + '</span></div>' : ''; lastG = x.g; return hd + x.it; }).join('') +
    (flat.length > 3 ? '<button class="linkbtn" data-act="todoall" data-v="all">' + (S.todoAll.all ? tr('today.collapse') : tn('today.see_more_tasks', flat.length - 3)) + '</button>' : '') + '</div>' : '');
  if (c.unmatched) todo += '<div class="vline"><span>' + tn('today.unmatched', c.unmatched) + '</span><a class="btn sm" href="#/txns">' + tr('today.match_in_ledger') + '</a></div>';
  if (vq.length) { var vg = groupBy(vq, function (x) { var pv = x.c === 'domains' ? x.rec.registrarId : x.rec.providerId; return pv || (x.c + ':' + x.rec.id); });
    todo += '<div class="vline"><span>' + h(tr('today.verify_line', { rows: vq.length, n: vg.length })) + '</span><span class="logos">' + vg.slice(0, 6).map(function (g) { var pv = get('providers', g[0]); return '<span class="pchip">' + (pv ? provTile(pv.id) : logoOf(g[1][0].c, g[1][0].rec)) + h(pv ? pv.name.replace(' API Platform', '').replace(' Registrar', '') : label(g[1][0].c, g[1][0].rec)) + '</span>'; }).join('') + '</span><a class="btn sm" href="#/verify">' + tr('today.verify') + '</a></div>'; }
  if (!tasks) todo += okLine();
  var hints = core.savingsHints(S.db), hs = hints.filter(function (x) { return x.kind !== 'no_website'; }), nNoWeb = hints.length - hs.length;
  var save = sectionHead('trend', tr('today.savings'), hs.length || null, hs.length ? 'amber' : '', shLink('#/subs', tr('grp.plan')), null, 'save') +
    (hs.length ? hs.slice(0, 4).map(function (x) { var cc = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(cc, r), h(r.name), h(hintText(x)), x.monthlyVND ? '≈ ' + fmtShortVND(x.monthlyVND) + '<small>' + tr('today.per_month') + '</small>' : '', cc + ':' + r.id); }).join('') : okLine(tr('today.no_savings'))) +
    (nNoWeb ? '<p class="muted" style="margin:10px 0 0;font-weight:700">' + tn('today.no_web', nNoWeb) + '</p>' : '');
  html += g3(blk(2, todo, tasks ? (red ? 'red' : 'amber') : '') + blk(1, save));
  return html;
}
function renewalRow(e) {
  var s = e.sub, d = e.domain, name = s ? s.name : d.name;
  var what = e.kind === 'overdue' ? tr('today.r_overdue') : e.kind === 'domain_expires' ? tr('today.r_dom_expires') : e.kind === 'domain_autorenew' ? tr('today.r_dom_auto') : (s.cycle ? tr('today.r_renews_by', { cycle: s.cycle === 'term' ? tn('fmt.every_months', s.termMonths) : L.cycleadj[s.cycle] || s.cycle }) : tr('today.r_cycle_unknown')) + (s._meta && s._meta.status !== 'verified' ? ' · ' + tr('cl.not_verified') : '');
  return '<tr data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '"><td class="first"><div class="row" style="gap:10px;flex-wrap:nowrap">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div><span class="nm">' + h(name) + '</span><small>' + h(what) + '</small></div></div></td>' +
    '<td><div class="num" style="font-weight:800">' + fmtDate(e.at) + '</div>' + dueChip(e.at) + '</td><td class="r">' + (e.money ? moneyCell(e.money) : '<span class="muted">' + (s && s.cycle === 'usage' ? L.cycle.usage : '—') + '</span>') + '</td><td>' + pmChip(s ? s.paymentMethodId : d.paymentMethodId) + '</td></tr>';
}
