import { h } from './dom.js';
import { fmtPercent, fmtRep } from './format.js';
import { t } from './i18n.js';
import { groupName, groupTone } from './tracking.js';

export function groupSlices(rows, plans, currency) {
  const byPlan = new Map(plans.map(plan => [plan.id, plan]));
  const totals = new Map();
  const scale = 10 ** core.currencyDigits(currency);
  let total = 0;
  for (const row of rows) {
    if (row.amount == null) continue;
    const plan = byPlan.get(row.subscriptionId);
    const id = plan ? core.groupOfPlan(plan) : core.CATEGORY_GROUP[row.category] || 'apps';
    // Ledger amounts are already converted and rounded. Add their minor units exactly.
    const amount = Math.round(row.amount * scale);
    total += amount;
    totals.set(id, (totals.get(id) || 0) + amount);
  }
  const ranked = [...totals].filter(([, amount]) => amount !== 0).sort((a, b) => b[1] - a[1]);
  const slices = ranked.slice(0, 5).map(([id, amount]) => ({ id, amount }));
  if (ranked.length > 5) slices.push({ id: null, amount: ranked.slice(5).reduce((sum, [, amount]) => sum + amount, 0) });
  return { slices, total, scale };
}

export function spendDonut({ slices, total, scale }, month, totalLabel) {
  const nameOf = slice => slice.id == null ? t('spend.other_group') : groupName(slice.id);
  const toneOf = slice => slice.id == null ? 'custom' : groupTone(slice.id);
  const magnitude = slices.reduce((sum, slice) => sum + Math.abs(slice.amount), 0);
  const share = slice => magnitude ? Math.abs(slice.amount) / magnitude : 0;
  const summary = t('spend.group_summary', { month, total: totalLabel }) + (slices.length
    ? ' · ' + slices.map(slice => nameOf(slice) + ': ' + fmtRep(slice.amount / scale)).join(', ') : '');
  let offset = 0;
  const arcs = slices.filter(slice => slice.amount !== 0).map(slice => {
    const length = share(slice) * 100;
    const arc = '<circle class="lc-arc g-' + h(toneOf(slice)) + '" cx="80" cy="80" r="64" pathLength="100" stroke-dasharray="' +
      length + ' 100" stroke-dashoffset="' + -offset + '"/>';
    offset += length;
    return arc;
  }).join('');
  const svg = '<div class="lc-donut"><svg viewBox="0 0 160 160" role="img" aria-label="' + h(summary) +
    '"><circle class="lc-ring" cx="80" cy="80" r="64"/><g transform="rotate(-90 80 80)">' + arcs +
    '</g></svg><span class="lc-donut-total num" aria-hidden="true">' + h(totalLabel) + '</span></div>';
  const legend = '<ul class="lc-legend">' + slices.map(slice => '<li><i class="gdot g-' + h(toneOf(slice)) +
    '" aria-hidden="true"></i><span>' + h(nameOf(slice)) + '</span><span class="num muted">' + h(fmtPercent(share(slice))) +
    '</span><b class="num">' + h(fmtRep(slice.amount / scale)) + '</b></li>').join('') + '</ul>';
  return svg + (slices.length ? legend : '<p class="muted">' + t('spend.no_spend') + '</p>') +
    (magnitude > Math.abs(total) ? '<p class="muted">' + t('spend.refund_shares') + '</p>' : '');
}
