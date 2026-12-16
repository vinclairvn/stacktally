import { copyBtn, extBtn, h, ic } from './dom.js';
import { countdown, d2, fmtD, fmtDT, fmtDate, now, wdName } from './format.js';
import { t, tn } from './i18n.js';
import { logoImg } from './logos.js';
import { usageBar, windowLabel } from './rail.js';
import { L, S } from '../state.js';

var CL_TONE = { ready: 'green', low: 'amber', limited: 'red' }; // the card's status chip: the same chip as everywhere else
var CL_IC = { ready: 'check', low: 'alert', limited: 'alert', likely_reset: 'refresh', no_pct: 'search', no_data: 'search' };
export function claudeCard(x, pick) {
  const u = core.usageStatus(S.db, x.a.id, now(), S.usage?.live);
  var st = { ...u, state: u.detail }, pct = st.pct != null && isFinite(Number(st.pct)) ? Number(st.pct) : null, plan = x.sub ? (x.sub.tier || x.sub.plan) : null;
  if (st.estimated) pct = st.windows.find(w => w.expected && w.observedAt === st.observedAt)?.value ?? null;
  var name = x.email ? x.email.address : (x.a.handle || x.a.id);
  const window = st.windows.find(w => w.observedAt === st.observedAt && w.value === pct);
  const status = st.state === 'likely_reset' || st.stale ? t('ai.old') : L.cl[st.state];
  if (st.stale) st = { ...st, state: 'no_data' };
  var bar = pct == null ? '<div class="bar"><i style="width:0"></i></div><div class="pct"><span>' + (st.state === 'likely_reset' ? t('cl.past_reset', { date: fmtDT(st.lastResetAt) }) : t('cl.no_pct')) + '</span></div>' :
    usageBar(window) + '<div class="pct"><span>' + h(windowLabel(window?.key)) + '</span><span class="num">' + h(t('aiq.left', { pct: Number(Math.max(0, 100 - pct).toFixed(2)) })) + '</span></div>';
  var reset = st.resetAt ? '<div class="reset"><small>' + t(st.state === 'limited' || st.state === 'low' ? 'cl.reopens_in' : 'cl.resets_in') + '</small><span class="cd num" data-until="' + (isFinite(Number(st.resetAt)) ? Number(st.resetAt) : 0) + '">' + countdown(st.resetAt) + '</span><small>' + wdName(core.vn(st.resetAt).wd) + ' ' + fmtDate(st.resetAt, false) + ' ' + d2(core.vn(st.resetAt).h) + ':' + d2(core.vn(st.resetAt).mi) + (st.estimated ? ' (' + t('cl.estimated') + ')' : '') + '</small></div>' : '<div class="reset"><small>' + t('cl.no_reset') + '</small></div>';
  var lr = st.obs && (st.obs.limitResets || []).filter(function (y) { return !y.expiresAt || core.parseT(y.expiresAt) > now(); });
  if (lr && lr.length) reset += '<div><span class="chip teal" title="' + h(t('cl.resets_title')) + '">' + h(tn('cl.resets_n', lr.length, { kind: lr[0].kind, date: fmtD(lr[0].expiresAt) })) + '</span></div>';
  var obs = st.obs ? fmtD(st.obs.observedAt) + (st.obs._meta && st.obs._meta.status !== 'verified' ? ' · ' + t('cl.not_verified') : '') : t('ai.missing');
  var acts = '<span class="acts">' + copyBtn(x.email && x.email.address, t('cl.copy_email')) + extBtn('https://claude.ai/settings/usage', t('cl.open_usage')) + '<button class="ib" data-act="new-obs" data-v="' + h(x.a.id) + '" title="' + h(t('cl.new_obs')) + '" aria-label="' + h(t('cl.new_obs')) + '">' + ic('pen') + '</button></span>';
  return '<div class="cl' + (pick ? ' pick' : '') + '" data-st="' + st.state + '" data-open="accounts:' + h(x.a.id) + '"><div class="top-row"><span class="chip ' + (CL_TONE[st.state] || '') + '">' + ic(CL_IC[st.state] || 'check') + '<span>' + h(status) + '</span></span>' + (pick ? '<span class="chip use">' + t('cl.use_this') + '</span>' : '') + '</div>' +
    '<div class="who">' + logoImg('claude', 'lg') + '<div style="min-width:0"><div class="em" title="' + h(name) + '">' + h(name) + '</div>' + (plan ? '<small class="plan">' + h(plan) + '</small>' : '') + '</div></div>' + bar + reset + '<div class="foot"><small class="muted" style="font-size:12px" title="' + h(st.obs && st.obs.note || '') + '">' + h(obs) + '</small>' + acts + '</div></div>';
}
