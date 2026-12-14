import { arrange } from '../arrange.js';
import { connections, questions, toolName } from '../connections.js';
import { arrangeButton, blk, h, ic, pageHead, sectionHead } from '../lib/dom.js';
import { d2, fmtDate, now } from '../lib/format.js';
import { t as tr } from '../lib/i18n.js';
import { logoImg, provTile } from '../lib/logos.js';
import { ago, usageBar, usageRows, windowLabel } from '../lib/rail.js';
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

function windowCell(w, small = false) {
  if (!w) return '<span class="ai-missing">' + h(tr('ai.missing')) + '</span>';
  if (w.expected) return h(tr('ai.due'));
  const at = Number(w.resetsAt);
  const reset = !at ? '' : '<span class="ai-reset" data-reset="' + at + '">' +
    h(w.key === '5h' ? tr('aiq.resets_in', { cd: timeLeft(at) }) : tr('ai.reset', { time: resetTime(at) })) + '</span>';
  const pct = w.value == null ? h(tr('ai.missing')) : h(Number(w.value)) + '%';
  const old = w.stale ? ' <span class="ai-old">' + h(tr('ai.old')) + '</span>' : '', meta = old + reset;
  if (small) return [pct, meta].filter(Boolean).join(' · ');
  return '<b class="ai-pct num">' + pct + '</b>' + old + (w.value == null ? '' : usageBar(w)) + reset;
}
function accountRow(r, pick, keys) {
  const { a, u } = r, typed = !u.source || u.source === 'manual';
  const logo = a.platform === 'claude' ? logoImg('claude') : provTile(a.providerId, a.platform);
  const label = !u.obs ? tr('ai.missing') : tr(typed ? 'ai.typed' : 'ai.read_by', { tool: toolName(u.source), ago: ago(u.observedAt).replaceAll(' ', '\u00a0') });
  const extra = u.windows.filter(w => !['5h', 'week'].includes(w.key)).map(w =>
    '<small>' + h(windowLabel(w.key)) + ' · ' + windowCell(w, true) + '</small>').join('');
  return '<tr' + (u.obs ? '' : ' class="ai-blank"') + '><th scope="row"><div class="ai-who">' + logo + '<div><a href="#/ai" title="' + h(r.name) + '" data-open="accounts:' + h(a.id) + '">' + h(r.name) +
    '</a>' + (r.plan ? '<div class="ai-plan" title="' + h(r.plan) + '">' + h(r.plan) + '</div>' : '') + (u.obs ? r.chip : '') + (r === pick ? '<span class="chip use">' + h(tr('cl.use_this')) + '</span>' : '') +
    '</div></div></th>' + (u.obs ? keys.map(key => '<td><span class="ai-label">' + h(windowLabel(key)) + '</span>' +
      windowCell(u.windows.find(w => w.key === key)) + (key === 'week' ? extra : '') + '</td>').join('') : '') +
    '<td' + (u.obs ? '' : ' colspan="' + (keys.length + 1) + '"') + '><div class="ai-read">' + (u.obs ? ic(typed ? 'pen' : 'monitor') : '') + '<span>' + h(u.obs ? label : tr('ai.none_yet')) + '</span>' +
    (typed ? '<button class="btn sm" data-act="new-obs" data-v="' + h(a.id) + '">' + h(tr('ai.update')) + '</button>' : '') + '</div></td></tr>';
}
function accountsTable(rows, pick) {
  if (!rows.length) return '<div class="empty"><button class="btn" data-act="new" data-c="accounts">' + ic('plus') + h(tr('ai.new')) + '</button></div>';
  // A window that no account has ever reported gets no column.
  const keys = ['5h', 'week'].filter(key => key === 'week' || rows.some(r => r.u.windows.some(w => w.key === key)));
  const heads = ['ai.account', ...(keys.length > 1 ? ['ai.hours'] : []), 'ai.week', 'ai.read'].map(key => '<th scope="col">' + h(tr(key)) + '</th>').join('');
  return '<table class="ai-table" aria-label="' + h(tr('nav.ai')) + '"><thead><tr>' + heads + '</tr></thead><tbody>' +
    rows.map(r => accountRow(r, pick, keys)).join('') + '</tbody></table>';
}

export function vAI() {
  const rows = usageRows(true), { pick, title, detail } = recommendation(rows);
  const refresh = '<button id="ai-refresh" class="btn' + (S.pending.length ? '' : ' pri') + '" data-act="usage-refresh"' +
    (S.usageBusy ? ' disabled' : '') + '>' + ic('refresh') + h(tr('ai.refresh')) + '</button>';
  rows.sort((a, b) => Number(b === pick) - Number(a === pick) || Number(!!b.u.obs) - Number(!!a.u.obs));
  const html = '<div class="ai-head">' + pageHead(tr('nav.ai'), '', refresh, true) +
    '<p role="status"><strong>' + h(title) + '</strong>' + (detail ? ' <span class="ai-why">' + h(detail) + '</span>' : '') + '</p></div>' +
    (S.usageError ? '<div role="alert" class="ai-error">' + h(S.usageError) + '</div>' : '') +
    (S.usageNotice ? '<p role="status">' + h(S.usageNotice) + '</p>' : '') + questions();
  const B = [{ id: 'accounts', w: 3, html: blk(3, accountsTable(rows, pick), 'flat hero ai-quota') }];
  if (S.usage?.tools.length) B.push({ id: 'connections', w: 3, html: blk(3, connections(), 'ai-connections') });
  const aiAll = S.db.subscriptions.filter(s => s.category === 'ai'), nCanc = aiAll.filter(s => s.status === 'canceled').length, showCanc = !!S.showCanc?.ai;
  const subs = aiAll.filter(s => s.status !== 'expired' && (showCanc || s.status !== 'canceled'));
  const actions = '<div class="row"><button class="btn sm" data-act="new-obs">' + ic('plus') + h(tr('cl.new_obs')) +
    '</button><button class="btn sm" data-act="new" data-c="subscriptions">' + ic('plus') + h(tr('ai.add_plan')) + '</button></div>';
  const toggle = nCanc ? '<button class="linkbtn" data-act="showcanc" data-v="ai">' + h(showCanc ? tr('cancel.hide') : tr('cancel.show', { n: nCanc })) + '</button>' : '';
  const table = subsTable('ai', subs);
  B.push({ id: 'all', w: 3, html: blk(3, sectionHead('ai', tr('ai.all'), subs.length, '', toggle + actions) + toolbar('ai', [], 'tb.u.plan') + table, 'flat ai-plans') });
  return html + arrange('ai', B) + '<div class="row ai-layout">' + arrangeButton() + '</div>';
}
