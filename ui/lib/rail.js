import { dueChip, statusChip } from './chips.js';
import { blk, h, ic, lrow, okLine, sectionHead, shLink } from './dom.js';
import { d2, fmtDate, fmtShort, now, wdName } from './format.js';
import { has, locale, t as tr, tn } from './i18n.js';
import { logoImg, logoOf, pmLogo, provTile } from './logos.js';
import { cardExp, get } from './records.js';
import { startedBlock } from './started.js';
import { groupOn } from './tracking.js';
import { L, S } from '../state.js';

// ---------- the right-hand column of Today: AI quota; with no usage readings, the next block that has data ----------
// order of fallbacks: payment cards, domains expiring, savings hints. Rows of the second block are trimmed by fitRail() to the height of the hero.
export function ago(ms) {
  var m = Math.max(0, Math.round((now() - ms) / 60000));
  return m < 1 ? tr('aiq.ago_now') : m < 60 ? tr('aiq.ago_m', { n: m }) : m < 48 * 60 ? tr('aiq.ago_h', { n: Math.round(m / 60) }) : tr('aiq.ago_d', { n: Math.round(m / 1440) });
}
const PRODUCT = { claude: 'Claude', chatgpt: 'ChatGPT' };

export function windowLabel(key) {
  const [duration, model] = String(key).split(':').reverse();
  const label = duration === '5h' ? tr('ai.hours') : duration === 'week' ? tr('ai.week') :
    /^m\d+$/.test(duration) ? tr('ai.minutes', { n: Number(duration.slice(1)) }) : tr('ai.unknown_window');
  return [model, label].filter(Boolean).join(' · ');
}
const before = address => address.replace(/@.*/, '');
export function accountName(a) {
  const email = get('emails', a.loginEmailId);
  if (a.handle && !S.db.accounts.some(other => other !== a && other.handle === a.handle)) return a.handle;
  if (!email) return a.handle || a.id;
  // work@one.example and work@two.example are two logins: then the whole address is the name.
  const clash = S.db.accounts.some(o => { const e = get('emails', o.loginEmailId); return e && e.address !== email.address && before(e.address) === before(email.address); });
  return clash ? email.address : before(email.address);
}
// The core orders windows by severity and usage. A separate denial may have no window at all.
export function usageRows(includeEmpty = false) {
  const at = now(), seen = new Set(core.usageAccounts(S.db, S.usage?.live).map(a => a.id));
  return S.db.accounts.filter(a => seen.has(a.id) || (includeEmpty && a.status !== 'closed' &&
    (Object.hasOwn(PRODUCT, a.platform) || get('providers', a.providerId)?.kind === 'ai' ||
     S.db.subscriptions.some(s => s.accountId === a.id && s.category === 'ai') ||
     S.usage?.sources.some(s => s.accountId === a.id)))).map(a => {
    const u = core.usageStatus(S.db, a.id, at, S.usage?.live);
    const tight = u.windows.find(w => w.observedAt === u.observedAt && (w.value === u.pct || w.expected));
    const plans = S.db.subscriptions.filter(s => s.accountId === a.id && ['active', 'trial', 'canceling'].includes(s.status));
    const sub = plans.find(s => s.category === 'ai') || plans[0];
    const state = u.stale || tight?.expected ? 'unknown' : u.state;
    const text = tight?.expected || u.stale ? tr('ai.old') : L.cl[u.detail];
    return { a, u, tight, state, name: accountName(a), email: get('emails', a.loginEmailId)?.address || '', plan: sub?.tier || sub?.plan || sub?.name, tier: sub?.tier || sub?.plan || '',
      chip: statusChip(tone(state), h(text)) };
  });
}
function tone(state) {
  return state === 'ready' ? 'green' : state === 'low' ? 'amber' : state === 'limit' ? 'red' : '';
}
// The bar holds what is used, like the number beside it and like the providers' own pages.
export const percent = w => Number(Math.max(0, Math.min(100, Number(w?.value) || 0)).toFixed(2));
export function usageBar(w) {
  return '<div class="bar ' + tone(w?.state) + '"><i style="width:' + percent(w) + '%"></i></div>';
}
export function resetTime(ms) {
  const v = core.vn(ms);
  return fmtDate(ms, false) + ' ' + d2(v.h) + ':' + d2(v.mi);
}
// "Saturday, 09:00"; a week from today, or later, needs its date
export function dayTime(at) {
  const v = core.vn(at), left = at - now(), sameDay = v.wd === core.vn(now()).wd && left > 864e5;
  return sameDay || left > 7 * 864e5 ? resetTime(at) : tr('ai.day', { day: wdName(v.wd).replace(/^Th\u1ee9/, 'th\u1ee9'), time: d2(v.h) + ':' + d2(v.mi) });
}
// Every quota of one account, the short one first: name, how much is used, when it starts again. The mark on the bar is the time
// already gone in that window, so a bar ahead of its mark is being used faster than it lasts.
const SPAN = { '5h': 300 * 60000, week: 7 * 864e5 };
const spanOf = w => SPAN[String(w.key).split(':').pop()] || 1e12;
export const windowsOf = u => u.windows.filter(w => w.value != null).sort((x, y) => spanOf(x) - spanOf(y) || x.key.length - y.key.length);
function meter(w, old, big) {
  const at = Number(w.resetsAt), left = at - now(), span = spanOf(w), open = at && left > 0, gone = open && left <= span && span < 1e12 ? span - left : null;
  const v = core.vn(at), when = open && left < 864e5 && (span < 864e5 || v.d === core.vn(now()).d) ? tr('ai.resets_at', { time: d2(v.h) + ':' + d2(v.mi) }) : open ? tr('ai.resets_day', { when: dayTime(at) }) :
    at ? tr('ai.reset_passed') : percent(w) ? '' : tr('ai.not_started');
  const m = gone === null ? 0 : Math.floor(gone / 60000), so = gone === null ? '' : span > 864e5 ? tr('ai.gone_days', { n: Math.min(7, Math.floor(gone / 864e5) + 1) }) :
    tr('ai.gone_hours', { h: Math.floor(m / 60), m: m % 60 });
  return '<div class="qm"' + (open ? ' data-reset="' + at + '"' : '') + ' data-st="' + (old ? 'old' : w.state) + '"><b class="qm-n">' + h(windowLabel(w.key)) + '</b><div class="qm-b"' + (so ? ' title="' + h(so) + '"' : '') + '>' +
    usageBar(old ? { value: w.value } : w) + (so && !old ? '<s style="left:' + (gone / span * 100).toFixed(1) + '%"></s>' : '') + '</div><b class="num">' + percent(w) + '%</b>' +
    '<small>' + h(when) + (big && so && !old ? '<span>' + h(so) + '</span>' : '') + '</small></div>';
}
export const usedLine = u => windowsOf(u).map(w => windowLabel(w.key) + ' ' + percent(w) + '%').join(' \u00b7 ');
export const meters = (u, old, big) => '<div class="mts' + (big ? ' big' : '') + '">' + windowsOf(u).map(w => meter(w, old || w.stale || w.expected, big)).join('') + '</div>';
// What a card can honestly say: a number that is current, a number that is old, or no number at all.
// One window may be past its reset while another still holds: the one that holds is shown, as an old number.
export const known = r => r.tight?.value != null ? r.tight : r.u.windows.find(w => w.value != null);
export function kind(r) {
  const past = !!r.tight?.expected || r.u.stale;
  return !r.u.obs || (past && !known(r)) ? 'blank' : past ? 'old' : r.state;
}
const CHAT_TOOLS = ['codex'];
export function chatSource(accountId) {
  return S.usage?.sources.find(s => s.accountId === accountId && s.on && CHAT_TOOLS.includes(s.adapter)) || null;
}
// Why Chat is not offered on this account: shown on the card, so nobody has to guess.
export function chatBlocked(row) {
  const source = S.usage?.sources.find(s => s.accountId === row.a.id);
  if (source?.adapter === 'claude-code') return tr('chat.no_claude');
  if (!source || source.code === 'unlinked') return tr('chat.no_link');
  if (!source.on) return tr('chat.no_paused');
  if (['identity_changed', 'logged_out', 'not_subscription', 'not_installed', 'unsupported_version'].includes(source.code)) return chatMessage(source.code);
  return row.u.state === 'limit' && !row.u.stale ? tr('chat.no_quota') : '';
}
export function chatMessage(code) {
  const own = 'chat.error.' + code, shared = 'ai.error.' + code;
  return tr(has(own) ? own : has(shared) ? shared : 'chat.error.unavailable', { tool: 'Codex' });
}
// The one thing to do with an account now: chat with it, or get its number up to date. Nothing when neither is possible.
export function accountActs(r, skip) {
  const k = kind(r), source = chatSource(r.a.id) || S.usage?.sources.find(s => s.accountId === r.a.id && s.on && s.code !== 'unlinked');
  if (k === 'ready' || k === 'low') return chatSource(r.a.id) && !chatBlocked(r) ? '<button class="btn sm quiet" data-act="chat" data-v="' + h(r.a.id) + '">' + h(tr('chat.open')) + '</button>' : '';
  if (k === 'limit') return '';
  return source ? '<button class="btn sm quiet" data-act="usage-refresh" data-source="' + h(source.id) + '"' + (S.usageBusy ? ' disabled' : '') + '>' + h(tr('ai.refresh_one')) + '</button>' :
    skip === 'new-obs' ? '' : '<button class="btn sm quiet" data-act="new-obs" data-v="' + h(r.a.id) + '">' + h(tr('ai.enter')) + '</button>';
}
// What the chats here have used today. Separate from the plan's quota: only Codex knows that one.
export function tokensToday(accountId) {
  const today = S.usage?.turns?.[accountId]?.today; if (!today?.turns) return '';
  return '<small>' + h(tr('ai.tokens_today', { n: today.tokens.total.toLocaleString(locale()) }) + (today.unknown ? ' · ' + tn('ai.tokens_unknown', today.unknown) : '')) + '</small>';
}
// An account whose number arrives by itself: it has its own link, or it is a Claude login and Claude Code is linked (that link follows whoever is signed in).
export function automatic(r) {
  const on = (S.usage?.sources || []).filter(s => s.on && s.code !== 'unlinked');
  return on.some(s => s.accountId === r.a.id) || (r.a.platform === 'claude' && !!r.email && on.some(s => s.adapter === 'claude-code'));
}
// The programs that can sign a person in, and whose page they open.
export const SIGN_IN = { 'claude-code': { platform: 'claude', site: 'Claude', logo: 'claude' }, codex: { platform: 'chatgpt', site: 'ChatGPT', logo: 'openai' } };
// An account without a link of its own whose program is here: one sign-in and its number comes by itself from then on.
const needsSignin = r => !!r.email && !S.usage?.sources.some(s => s.accountId === r.a.id) &&
  !!S.usage?.tools.some(x => x.installed !== false && SIGN_IN[x.adapter]?.platform === r.a.platform);
// Old numbers share one button at the head of their group: sign in where that is possible, check again where a link can, type only where neither is.
export function oldAction(rows) {
  if (rows.some(needsSignin)) return '<button class="btn sm" data-act="usage-signin"' + (S.usageBusy ? ' disabled' : '') + '>' + ic('ext') + h(tr('ai.signin')) + '</button>';
  const typed = rows.filter(r => !automatic(r)), linked = (S.usage?.sources || []).filter(s => s.on && s.code !== 'unlinked' && rows.some(r => r.a.id === s.accountId));
  if (typed.length) return '<button class="btn sm" data-act="new-obs"' + (typed.length === 1 ? ' data-v="' + h(typed[0].a.id) + '"' : '') + '>' + h(tr('ai.enter')) + '</button>';
  return linked.length ? '<button class="btn sm" data-act="usage-refresh"' + (linked.length === 1 ? ' data-source="' + h(linked[0].id) + '"' : '') + (S.usageBusy ? ' disabled' : '') + '>' + h(tr('ai.refresh_one')) + '</button>' : '';
}
export const followsLogin = rows => rows.some(needsSignin) ? '<p class="rw-note">' + h(tr('ai.follows')) + '</p>' : '';
export const accountLogo = a => a.platform === 'claude' ? logoImg('claude') : provTile(a.providerId, a.platform);
export const isOld = r => ['old', 'unknown', 'blank'].includes(kind(r));
// One account on Today: its name, what to do with it, then both of its quotas.
// Which AI the account is, and its plan: "ChatGPT · Plus". The name alone does not say it when one person has several.
const AI_NAME = { chatgpt: 'ChatGPT', claude: 'Claude' };
export function aiLabel(r) {
  const brand = AI_NAME[r.a.platform] || String(get('providers', r.a.providerId)?.name || '').replace(/\s*\([^)]*\)/g, '').trim();
  return [brand, r.tier].filter(Boolean).join(' · ');
}
function quotaRow(r) {
  const k = kind(r), a = r.a;
  const back = k === 'limit' && Math.max(0, ...r.u.windows.filter(x => x.state === 'limit').map(x => x.resetsAt || 0));
  const say = k === 'limit' ? h(back > now() ? tr('ai.back_at', { when: dayTime(back) }) : tr('chat.no_quota')) : '';
  return '<div class="aq-r" data-st="' + k + '" data-open="accounts:' + h(a.id) + '">' + accountLogo(a) +
    '<div class="aq-m"><div class="aq-t"><b title="' + h([r.name, r.plan].filter(Boolean).join(' · ')) + '">' + h(r.name) + '</b>' + accountActs(r) + '</div>' +
    (aiLabel(r) ? '<small class="aq-ai">' + h(aiLabel(r)) + '</small>' : '') + meters(r.u) + (say ? '<small class="aq-say">' + say + '</small>' : '') + '</div></div>';
}
// An old number is one thin grey line, so it never looks like one you can act on.
function oldRow(r) {
  const w = known(r);
  return '<div class="rw slim" data-st="old" data-open="accounts:' + h(r.a.id) + '">' + accountLogo(r.a) + '<div class="tw"><b title="' + h([r.name, r.plan].filter(Boolean).join(' · ')) + '">' + h(r.name) + '</b></div>' +
    (w ? '<b class="num" title="' + h(ago(w.observedAt)) + '">' + h(usedLine(r.u)) + '</b>' : '<span class="rw-w">' + h(tr('ai.no_number')) + '</span>') + '</div>';
}
const ROW_ORDER = ['ready', 'low', 'limit', 'old', 'unknown', 'blank'];
export const byUse = (x, y) => ROW_ORDER.indexOf(kind(x)) - ROW_ORDER.indexOf(kind(y));
function quotaBlock() {
  const rows = usageRows(); if (!rows.length) return null;
  rows.sort((x, y) => byUse(x, y) || (x.u.resetAt || 0) - (y.u.resetAt || 0));
  const old = rows.filter(isOld);
  return { cls: '', rows: rows.length, head: sectionHead('gauge', tr('aiq.title'), rows.length, '', shLink('#/ai', tr('today.details'))), body: '<div class="aq-body">' + rows.filter(r => !isOld(r)).map(quotaRow).join('') + '</div>' +
    (old.length ? '<div class="rw-cap"><span>' + h(tr('ai.g.old')) + '</span>' + oldAction(old) + '</div>' + old.map(oldRow).join('') + followsLogin(old) : '') };
}
function cardsBlock() {
  var pms = S.db.paymentMethods.filter(function (p) { return p.status !== 'closed'; }); if (!pms.length) return null;
  var cur = core.reportCurrencyOf(S.db), per = {};
  S.db.subscriptions.forEach(function (s) { if (['active', 'trial'].indexOf(s.status) < 0 || !s.paymentMethodId) return; per[s.paymentMethodId] = (per[s.paymentMethodId] || 0) + core.monthlyCost(S.db, s, cur).amount; });
  var ix = core.index(S.db);
  S.db.domains.forEach(function (d) { if (d.status !== 'active' || d.autoRenew === false || !d.paymentMethodId || !d.renewalPrice || core.billedByPlan(ix, d)) return; var v = core.toReport(S.db, d.renewalPrice, null, cur); if (v.amount) per[d.paymentMethodId] = (per[d.paymentMethodId] || 0) + v.amount / 12; });
  var rows = pms.slice().sort(function (a, b) { return (per[b.id] || 0) - (per[a.id] || 0); }).map(function (p) {
    var exp = cardExp(p) ? tr('fb.card_expires', { date: cardExp(p) }) : '';
    return lrow('<span class="logo">' + pmLogo(p) + '</span>', h(p.label), h(exp), per[p.id] ? '<b class="num">' + h(fmtShort(per[p.id])) + '</b><small>' + h(tr('today.per_month')) + '</small>' : '<small>' + tr('fb.card_none') + '</small>', 'paymentMethods:' + p.id);
  }).join('');
  return { cls: '', head: sectionHead('cards', tr('fb.cards'), pms.length, '', shLink('#/ledger', tr('nav.ledger'))), body: rows };
}
function domainsBlock() {
  var t = now(), ds = S.db.domains.filter(function (d) { return d.status === 'active' && core.parseT(d.expiresAt) != null && core.parseT(d.expiresAt) >= t - core.DAY; }).sort(function (a, b) { return core.parseT(a.expiresAt) - core.parseT(b.expiresAt); });
  if (!ds.length) return null;
  var rows = ds.slice(0, 6).map(function (d) { var e = core.parseT(d.expiresAt), pv = get('providers', d.registrarId); return lrow(logoOf('domains', d), h(d.name), h((pv ? pv.name.replace(' Registrar', '') : '') + (pv ? ' · ' : '') + tr('fb.dom_in', { date: fmtDate(e) })), dueChip(e), 'domains:' + d.id); }).join('');
  return { cls: '', head: sectionHead('domains', tr('fb.domains'), ds.length, '', shLink('#/domains', tr('nav.domains'))), body: rows };
}
// The blocks for the right-hand column of Today, those that have data: AI quota, payment cards, domains expiring. Each is a normal block on the page
// (it can be moved, resized and hidden); the page puts the first two in the column under/next to the hero, and the last one in the column stretches to the hero's height.
export function railBlocks() {
  // a block of a group that is switched off (AI quota = ai, domains expiring = domains) is not built at all; its saved place in the layout stays
  var out = [], gs = startedBlock(), q = groupOn('ai') ? quotaBlock() : null, c = cardsBlock(), d = groupOn('domains') ? domainsBlock() : null;
  if (gs) out.push(gs); // the setup checklist leads the column until it is hidden
  if (q) out.push({ id: 'aiquota', w: 1, rows: q.rows, stretch: true, html: blk(1, q.head + q.body, q.cls) });
  if (c) out.push({ id: 'cards', w: 1, stretch: true, html: blk(1, c.head + c.body, c.cls) });
  if (d) out.push({ id: 'domains_exp', w: 1, stretch: true, html: blk(1, d.head + d.body, d.cls) });
  return out;
}
