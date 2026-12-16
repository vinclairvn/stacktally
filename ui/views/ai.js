import { arrange } from '../arrange.js';
import { connections, questions, toolName } from '../connections.js';
import { statusChip } from '../lib/chips.js';
import { arrangeButton, blk, h, ic, pageHead, sectionHead } from '../lib/dom.js';
import { d2, fmtDate, now, wdName } from '../lib/format.js';
import { t as tr } from '../lib/i18n.js';
import { logoImg, provTile } from '../lib/logos.js';
import { ago, usageBar, usageRows, windowLabel } from '../lib/rail.js';
import { get } from '../lib/records.js';
import { toolbar } from '../lib/table.js';
import { S } from '../state.js';
import { subsTable } from './subs.js';

function resetTime(ms) {
  const v = core.vn(ms);
  return fmtDate(ms, false) + ' ' + d2(v.h) + ':' + d2(v.mi);
}
// Hours and minutes: the page is read at a glance, so nothing on it ticks.
function timeLeft(ms) {
  const m = Math.max(1, Math.ceil((ms - now()) / 60000));
  return m < 60 ? tr('ai.in_m', { m }) : tr('ai.in_hm', { h: Math.floor(m / 60), m: m % 60 });
}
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

// The page speaks of what is left, never of what is used: one number per card.
function refill(w) {
  const at = Number(w?.resetsAt), left = at - now();
  if (!at || left <= 0) return '';
  const v = core.vn(at), week = /(^|:)week$/.test(w.key), sameDay = v.wd === core.vn(now()).wd && left > 864e5; // a week from today needs its date
  const when = !week ? tr('ai.in_time', { cd: timeLeft(at) }) : sameDay || left > 7 * 864e5 ? resetTime(at) :
    tr('ai.day', { day: wdName(v.wd).replace(/^Th\u1ee9/, 'th\u1ee9'), time: d2(v.h) + ':' + d2(v.mi) });
  return '<span class="ai-refill" data-reset="' + at + '">' + h(w.key === 'week' ? tr('ai.refills', { when }) :
    tr('ai.refills_w', { window: windowLabel(w.key).toLowerCase(), when })) + '</span>';
}
const percent = w => Number(Math.max(0, 100 - Number(w.value)).toFixed(2));
// What a card can honestly say: a number that is current, a number that is old, or no number at all.
// One window may be past its reset while another still holds: the one that holds is shown, as an old number.
const known = r => r.tight?.value != null ? r.tight : r.u.windows.find(w => w.value != null);
function kind(r) {
  const past = !!r.tight?.expected || r.u.stale;
  return !r.u.obs || (past && !known(r)) ? 'blank' : past ? 'old' : r.state;
}
const CARD_ORDER = ['ready', 'low', 'old', 'limit', 'unknown', 'blank'];
function accountCard(r, pick, title, full) {
  const { a, u } = r, lead = r === pick, k = kind(r), blank = k === 'blank';
  const logo = a.platform === 'claude' ? logoImg('claude', 'lg') : provTile(a.providerId, a.platform).replace('class="logo', 'class="logo lg');
  const chip = blank ? statusChip('', h(tr('ai.blank'))) : lead ? statusChip(k === 'low' ? 'amber' : 'green', h(tr('ai.now'))) :
    k === 'ready' ? statusChip('green', h(tr('ai.ok'))) : k === 'old' ? statusChip('', h(tr('ai.old'))) : r.chip;
  // A blocked account comes back when its last blocking window does.
  const w = k === 'limit' ? u.windows.filter(x => x.state === 'limit').sort((x, y) => (y.resetsAt || 0) - (x.resetsAt || 0))[0] || r.tight : k === 'old' ? known(r) : r.tight;
  const more = blank ? [] : u.windows.filter(x => x !== w && x.value != null && !x.expected);
  const others = more.map(x =>
    '<small>' + h(tr('ai.also', { window: windowLabel(x.key), pct: percent(x) })) + '</small>').join('');
  const level = blank ? '<button class="btn" data-act="new-obs" data-v="' + h(a.id) + '">' + ic('pen') + h(tr('ai.enter')) + '</button>' :
    '<div class="ai-level">' + (w?.value == null ? '' : '<div class="ai-left">' + h(tr('ai.remains')) + ' <b class="num">' + percent(w) + '%</b></div>' + usageBar(w)) +
      refill(w) + others + '</div>';
  // The oldest number on the card sets its age, and the source named beside that age is the one that gave this number.
  const oldest = [w, ...more].filter(Boolean).sort((x, y) => x.observedAt - y.observedAt)[0] || u;
  const label = tr(!oldest.source || oldest.source === 'manual' ? 'ai.typed' : 'ai.read_by', { tool: toolName(oldest.source), ago: ago(oldest.observedAt) });
  const foot = blank ? '' : '<div class="foot"><small class="muted" title="' + h(label) + '">' + h(label) + '</small><button class="ib" data-act="new-obs" data-v="' + h(a.id) +
    '" title="' + h(tr('ai.enter')) + '" aria-label="' + h(tr('ai.enter')) + '">' + ic('pen') + '</button></div>';
  return '<article class="cl ai-card' + (lead ? ' lead' + (full ? ' full' : '') : '') + '" data-st="' + (k === 'limit' ? 'limited' : k) + '" aria-label="' + h(lead ? title : r.name) + '" data-open="accounts:' + h(a.id) + '">' +
    '<div class="top-row">' + chip + '</div><div class="who">' + logo + '<div><a class="em" href="#/ai" data-open="accounts:' + h(a.id) + '" title="' + h(r.name) + '">' + h(r.name) + '</a>' +
    (r.plan ? '<small class="plan" title="' + h(r.plan) + '">' + h(r.plan) + '</small>' : '') + '</div></div>' + level + foot + '</article>';
}
// An image or voice service nobody ever recorded is not waiting for a number: one quiet button instead of a card.
const untracked = r => !r.u.obs && !['claude', 'chatgpt'].includes(r.a.platform) && !S.usage?.sources.some(s => s.accountId === r.a.id);
function accountCards(all, pick, title) {
  const rest = all.every(untracked) ? [] : all.filter(untracked), rows = all.filter(r => !rest.includes(r));
  if (!rows.length) return blk(3, '<div class="empty"><button class="btn" data-act="new" data-c="accounts">' + ic('plus') + h(tr('ai.new')) + '</button></div>', 'flat');
  const full = rows.length === 1 || rows.length % 3 === 0; // otherwise the last row would hold one card and a hole
  return '<div class="s3 ai-cards"><div class="ai-grid">' + rows.map(r => accountCard(r, pick, title, full)).join('') + '</div>' + (rest.length ? '<div class="row ai-rest"><span>' + h(tr('ai.rest')) + '</span>' + rest.map(r =>
    '<button class="btn sm" data-act="new-obs" data-v="' + h(r.a.id) + '">' + h(get('providers', r.a.providerId)?.name || r.name) + '</button>').join('') + '</div>' : '') + '</div>';
}

export function vAI() {
  const rows = usageRows(true), { pick, title } = recommendation(rows);
  const refresh = '<button id="ai-refresh" class="btn' + (S.pending.length ? '' : ' pri') + '" data-act="usage-refresh"' +
    (S.usageBusy ? ' disabled' : '') + '>' + ic('refresh') + h(tr('ai.refresh')) + '</button>';
  rows.sort((a, b) => Number(b === pick) - Number(a === pick) || CARD_ORDER.indexOf(kind(a)) - CARD_ORDER.indexOf(kind(b)));
  const html = '<div class="ai-head">' + pageHead(tr('nav.ai'), '', refresh, true) +
    (pick || !rows.length ? '' : '<p role="status">' + h(title) + '</p>') + '</div>' + // the first card is the answer; a sentence stands in only when no account can be used
    (S.usageError ? '<div role="alert" class="ai-error">' + h(S.usageError) + '</div>' : '') +
    (S.usageNotice ? '<p role="status">' + h(S.usageNotice) + '</p>' : '') + questions();
  const B = [{ id: 'accounts', w: 3, html: accountCards(rows, pick, title) }];
  const aiAll = S.db.subscriptions.filter(s => s.category === 'ai'), nCanc = aiAll.filter(s => s.status === 'canceled').length, showCanc = !!S.showCanc?.ai;
  const subs = aiAll.filter(s => s.status !== 'expired' && (showCanc || s.status !== 'canceled'));
  const actions = '<div class="row"><button class="btn sm" data-act="new-obs">' + ic('plus') + h(tr('cl.new_obs')) +
    '</button><button class="btn sm" data-act="new" data-c="subscriptions">' + ic('plus') + h(tr('ai.add_plan')) + '</button></div>';
  const toggle = nCanc ? '<button class="linkbtn" data-act="showcanc" data-v="ai">' + h(showCanc ? tr('cancel.hide') : tr('cancel.show', { n: nCanc })) + '</button>' : '';
  const table = subsTable('ai', subs);
  B.push({ id: 'all', w: 3, html: blk(3, sectionHead('ai', tr('ai.all'), subs.length, '', toggle + actions) + toolbar('ai', [], 'tb.u.plan') + table, 'flat ai-plans') });
  if (S.usage?.tools.length) B.push({ id: 'connections', w: 3, html: blk(3, connections(), 'ai-connections') });
  return html + arrange('ai', B) + '<div class="row ai-layout">' + arrangeButton() + '</div>';
}
