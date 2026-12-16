import { arrange } from '../arrange.js';
import { connections, questions, toolName } from '../connections.js';
import { decideSeg, statusChip, whenCell } from '../lib/chips.js';
import { blk, h, ic, pageHead, sectionHead } from '../lib/dom.js';
import { t as tr } from '../lib/i18n.js';
import { logoOf } from '../lib/logos.js';
import { accountActs, accountLogo, ago, byUse, chatBlocked, chatSource, dayTime, followsLogin, isOld, kind, known, oldAction, percent, refill, resetTime, tokensToday, usageBar, usageRows, windowLabel } from '../lib/rail.js';
import { cap, fmtDate, now, reportCurrency } from '../lib/format.js';
import { get, planMonthly, repCell, totalText } from '../lib/records.js';
import { spendBlock } from '../lib/spend.js';
import { tbl, tbState, toolbar } from '../lib/table.js';
import { L, S } from '../state.js';

const MANY = 10; // a longer list gets a search box
export function recommendation(rows) {
  const pick = rows.filter(r => r.state === 'ready' || r.state === 'low')
    .sort((x, y) => (x.state === y.state ? x.u.pct - y.u.pct : x.state === 'ready' ? -1 : 1))[0];
  if (pick) {
    const left = Number((100 - Number(pick.tight.value)).toFixed(2));
    const label = windowLabel(pick.tight.key);
    return { pick, title: tr('ai.use', { name: pick.name }),
      detail: [pick.plan, tr('ai.left', { pct: left, window: pick.tight.key === 'week' ? label.toLowerCase() : label })].filter(Boolean).join(', ') };
  }
  // If two windows block an account, both must reset before it comes back.
  let first;
  for (const r of rows.filter(r => r.state === 'limit')) {
    const limits = r.u.windows.filter(w => w.state === 'limit');
    if (!r.u.resetAt || limits.some(w => !w.resetsAt)) continue;
    const at = Math.max(r.u.resetAt, ...limits.map(w => w.resetsAt));
    if (!first || at < first.at) first = { name: r.name, at };
  }
  if (first) return { title: tr('ai.back', { name: first.name, time: resetTime(first.at) }) };
  const readings = rows.filter(r => r.u.obs);
  return { title: tr(!readings.length ? 'ai.empty' : readings.every(r => r.u.stale || r.tight?.expected) ? 'ai.all_old' : 'ai.none') };
}

// Only for an account that could chat now but for its link; why Claude cannot chat is said once, under Connections.
function whyNoChat(r, k) {
  const why = S.usage && r.a.platform === 'chatgpt' && (k === 'ready' || k === 'low') && chatBlocked(r);
  return why ? '<small>' + h(why) + '</small>' : '';
}
// The page's one answer: the account to use now, how much it has, one button.
function answer(r, title) {
  const w = r.tight, chat = chatSource(r.a.id) && !chatBlocked(r);
  return '<section class="blk s3 hero ai-hero" data-name="' + h(tr('ai.now')) + '" aria-label="' + h(title) + '"><div class="ai-now" data-open="accounts:' + h(r.a.id) + '">' + accountLogo(r.a) +
    '<div class="who">' + statusChip(r.state === 'low' ? 'amber' : 'green', h(tr('ai.now'))) + '<a class="nm" href="#/ai" data-open="accounts:' + h(r.a.id) + '">' + h(r.name) + '</a>' + (refill(w) || (r.plan ? '<small>' + h(r.plan) + '</small>' : '')) + '</div>' +
    '<div class="lvl"><b class="num">' + percent(w) + '%</b>' + usageBar(w) + '</div>' +
    (chat ? '<button class="btn pri" data-act="chat" data-v="' + h(r.a.id) + '">' + h(tr('chat.open')) + '</button>' : '') + '</div></section>';
}
// An image or voice service nobody ever recorded has no quota to show: it is listed for its price only.
const untracked = r => !r.u.obs && !['claude', 'chatgpt'].includes(r.a.platform) && !S.usage?.sources.some(s => s.accountId === r.a.id);
// Accounts and plans are the same things to the reader, so they are one list: an account with the plan that pays for it, then plans without a quota.
export function aiRows(rows, subs) {
  const used = new Set(), live = s => ['active', 'trial', 'canceling'].includes(s.status);
  const list = rows.map(r => {
    const sub = subs.find(s => s.accountId === r.a.id && live(s)) || subs.find(s => s.accountId === r.a.id);
    if (sub) used.add(sub.id);
    return { ...(sub || { name: r.name }), id: sub ? sub.id : r.a.id, sub, r, group: untracked(r) ? 'none' : isOld(r) ? 'old' : 'new' };
  }).concat(subs.filter(s => !used.has(s.id)).map(s => ({ ...s, sub: s, r: null, group: 'none' })));
  const rank = { new: 0, old: 1, none: 2 };
  return list.sort((x, y) => rank[x.group] - rank[y.group] || (x.r && y.r ? byUse(x.r, y.r) : 0));
}
function leftCell(x) {
  const r = x.group === 'none' ? null : x.r; if (!r) return '<span class="muted">—</span>';
  const k = kind(r), w = k === 'limit' ? r.u.windows.filter(v => v.state === 'limit').sort((p, q) => (q.resetsAt || 0) - (p.resetsAt || 0))[0] || r.tight : k === 'old' ? known(r) : r.tight;
  if (k === 'blank' || w?.value == null) return '<span class="muted">' + h(tr('ai.no_number')) + '</span>' + tokensToday(r.a.id);
  const more = r.u.windows.filter(v => v !== w && v.value != null && !v.expected).map(v => '<small>' + h(tr('ai.also', { window: windowLabel(v.key), pct: percent(v) })) + '</small>').join('');
  return '<b class="num">' + percent(w) + '%</b>' + usageBar(k === 'old' ? { value: w.value } : w) + more + tokensToday(r.a.id) + whyNoChat(r, k);
}
// When it fills up; for an old number, how old it is. The second line names where the number came from, with the age of the oldest one shown.
function refillCell(x) {
  const r = x.group === 'none' ? null : x.r; if (!r?.u.obs) return '<span class="muted">—</span>';
  const k = kind(r), seen = r.u.windows.filter(v => v.value != null && (!v.expected || k === 'old')).sort((p, q) => p.observedAt - q.observedAt)[0] || r.u;
  const label = tr(!seen.source || seen.source === 'manual' ? 'ai.typed' : 'ai.read_by', { tool: toolName(seen.source), ago: ago(seen.observedAt) });
  const at = k === 'limit' ? Math.max(0, ...r.u.windows.filter(v => v.state === 'limit').map(v => v.resetsAt || 0)) : isOld(r) ? 0 : r.tight?.resetsAt;
  return (at > now() && k !== 'limit' && !/(^|:)week$/.test(r.tight.key) ? refill(r.tight, true) : at > now() ? '<span data-reset="' + at + '">' + h(cap(dayTime(at))) + '</span>' : '') + '<small>' + h((at > now() && !/(^|:)week$/.test(r.tight?.key) ? windowLabel(r.tight.key) + ' · ' : '') + label) + '</small>';
}
function accountList(list) {
  const month = new Map(), conv = new Map();
  list.forEach(x => { if (x.sub) month.set(x, planMonthly(x.sub)); });
  const priced = [...month.keys()]; core.convertColumn(S.db, priced.map(x => month.get(x).entry), reportCurrency(), null).rows.forEach((v, i) => conv.set(priced[i], v));
  // an account with a quota goes by its own name; anything else by the name of its plan
  const who = x => x.r && (x.group !== 'none' || !x.sub) ? x.r.name : x.name;
  // "Claude Pro \u2014 work" beside work@example.com says the login twice
  const short = x => (x.sub?.name || '').replace(/\s+[\u2014\u2013-]\s+(\S+)$/, (m, login) => x.r && [x.r.name, x.r.email].some(v => v && v.toLowerCase().replace(/[^a-z0-9]/g, '').includes(login.toLowerCase().replace(/[^a-z0-9]/g, ''))) ? '' : m);
  const plan = x => [x.group === 'none' ? x.sub?.name : short(x), x.r?.email || ''].filter(v => v && v !== who(x));
  const old = list.filter(x => x.group === 'old').map(x => x.r);
  const acts = new Map(list.map(x => [x, (x.group === 'new' ? accountActs(x.r, 'new-obs') : '') + (x.sub && ['active', 'trial'].includes(x.sub.status) && ['yearly', 'term', 'quarterly'].includes(x.sub.cycle) ? decideSeg('subscriptions', x.sub) : '')]));
  return tbl({ key: 'ai', cls: 't-ai', rows: list, csv: 'subscriptions', csvOnly: x => x.sub, id: x => x.id, open: x => x.r ? 'accounts:' + x.r.a.id : 'subscriptions:' + x.sub.id,
    rowCls: x => x.group === 'old' ? 'st-old' : x.r && kind(x.r) === 'limit' ? 'st-limit' : '',
    text: x => [who(x), ...plan(x), x.sub?.plan, get('providers', x.sub?.providerId || x.r?.a.providerId)?.name].join(' '),
    group: x => ({ k: x.group, html: '<div class="rw-cap"><span>' + h(tr('ai.g.' + x.group)) + '</span>' + (x.group === 'old' ? oldAction(old) : '') + '</div>' + (x.group === 'old' ? followsLogin(old) : '') }),
    cols: [
      { k: 'name', h: 'col.account', cls: 'first', sort: x => who(x).toLowerCase(), cell: x => '<div class="row" style="gap:12px;flex-wrap:nowrap">' + (x.r ? accountLogo(x.r.a) : logoOf('subscriptions', x.sub)) + '<div style="min-width:0;flex:1"><div class="who-l"><span class="nm" title="' + h(who(x)) + '">' + h(who(x)) + '</span>' +
        (x.sub && x.sub.status !== 'active' ? '<span class="chip ' + (x.sub.status === 'canceling' ? 'amber' : '') + '">' + h(L.sub[x.sub.status] || x.sub.status) + '</span>' : '') + '</div>' + (plan(x).length ? '<small title="' + h(plan(x).join(' · ')) + '">' + h(plan(x).join(' · ')) + '</small>' : '') + '</div></div>' },
      { k: 'left', h: 'ai.col_left', cls: 'left', sort: x => x.group !== 'none' && x.r && known(x.r) ? percent(known(x.r)) : null, cell: leftCell },
      { k: 'refill', h: 'ai.col_refill', cls: 'when', sort: x => x.r?.tight?.resetsAt || null, cell: refillCell },
      { k: 'next', h: 'col.renewal', cls: 'when', sort: x => x.sub ? core.parseT(x.sub.nextRenewalAt) || core.parseT(x.sub.cancelsAt) : null, cell: x => { const at = x.sub && (core.parseT(x.sub.status === 'canceling' ? x.sub.cancelsAt || x.sub.nextRenewalAt : x.sub.nextRenewalAt)); return !at || x.sub.status === 'canceled' ? '<span class="muted">—</span>' : x.sub.status === 'canceling' ? '<b class="num">' + fmtDate(at) + '</b><small>' + h(tr('cancel.ends_on')) + '</small>' : whenCell(at); } },
      { k: 'rep', h: 'subs.col_month', cls: 'r rep', sort: x => x.sub ? core.monthlyCost(S.db, x.sub).amount || null : null, cell: x => { const m = month.get(x); return !m || m.entry === undefined ? '<span class="muted">—</span>' : repCell(m.missingFx ? { missingFx: true } : conv.get(x)); } },
      { k: 'act', h: 'ai.col_act', cls: 'act', cell: x => acts.get(x) }].filter(col => col.k !== 'act' || [...acts.values()].some(Boolean)),
    total: rs => { const t = core.convertColumn(S.db, rs.filter(x => month.has(x)).map(x => month.get(x).entry), reportCurrency(), null); return { name: '<b>' + h(tr('subs.total_mo')) + '</b>', rep: '<b class="num">' + h(totalText(t.total)) + '</b>' }; },
    empty: 'subs.empty' });
}

export function vAI() {
  const rows = usageRows(true), { pick, title } = recommendation(rows);
  const refresh = '<button id="ai-refresh" class="btn' + (S.pending.length || (pick && chatSource(pick.a.id) && !chatBlocked(pick)) ? '' : ' pri') + '" data-act="usage-refresh"' +
    (S.usageBusy ? ' disabled' : '') + '>' + ic('refresh') + h(tr('ai.refresh')) + '</button>';
  const html = '<div class="ai-head">' + pageHead(tr('nav.ai'), '', refresh) +
    (pick || !rows.length ? '' : '<p role="status">' + h(title) + '</p>') + '</div>' + // the first block is the answer; a sentence stands in only when no account can be used
    (S.usageError ? '<div role="alert" class="ai-error">' + h(S.usageError) + '</div>' : '') +
    (S.usageNotice ? '<p role="status">' + h(S.usageNotice) + '</p>' : '') + questions();
  const B = pick ? [{ id: 'now', w: 3, html: answer(pick, title) }] : [];
  const aiAll = S.db.subscriptions.filter(s => s.category === 'ai'), nCanc = aiAll.filter(s => s.status === 'canceled').length, showCanc = !!S.showCanc?.ai;
  const subs = aiAll.filter(s => s.status !== 'expired' && (showCanc || s.status !== 'canceled'));
  const toggle = nCanc ? '<button class="linkbtn" data-act="showcanc" data-v="ai">' + h(showCanc ? tr('cancel.hide') : tr('cancel.show', { n: nCanc })) + '</button>' : '';
  const actions = '<div class="row">' + (subs.length ? '<button class="btn sm" data-act="csv" data-t="ai">' + ic('download') + h(tr('tb.csv')) + '</button>' : '') + '<button class="btn sm" data-act="new" data-c="accounts">' + ic('plus') + h(tr('ai.new')) + '</button><button class="btn sm" data-act="new" data-c="subscriptions">' + ic('plus') + h(tr('ai.add_plan')) + '</button></div>';
  const list = aiRows(rows, subs), table = accountList(list);
  B.push({ id: 'all', was: ['accounts'], w: 3, html: blk(3, sectionHead('ai', tr('ai.list'), list.length, '', toggle + actions) + (list.length > MANY || tbState('ai').q ? toolbar('ai', [], 'tb.u.plan', '', { head: true }) : '') + table, 'ai-plans') });
  if (rows.length) B.push({ id: 'spend', w: 3, html: spendBlock() });
  if (S.usage?.tools.length) B.push({ id: 'connections', w: 3, html: blk(3, connections(), 'ai-connections') });
  return html + arrange('ai', B);
}
