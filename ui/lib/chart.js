import { h, sectionHead } from './dom.js';
import { approx, d2, fmtAxis, fmtPercent, fmtRep, fmtShort, monthText, now, ymLabel, ymShort } from './format.js';
import { t as tr, tn } from './i18n.js';
import { S, lsGet } from '../state.js';

function niceStep(x) { if (!(x > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(x))); return [1, 2, 5, 10].map(function (m) { return m * p; }).find(function (v) { return v >= x; }); }
export var CAT_CLS = { ai: 'ai', domain: 'domain', hosting: 'hosting', 'wp-license': 'wp', saas: 'saas', email: 'email', social: 'social', other: 'other', none: 'none' };

export function monthDelta(total, previous) {
  if (!previous || !previous.count || !previous.total) return null;
  const rate = (total - previous.total) / Math.abs(previous.total);
  return { rate, icon: rate > 0 ? '↑' : rate < 0 ? '↓' : '', tone: rate > 0 ? 'amber' : rate < 0 ? 'green' : '' };
}

export function topProviders(totals) {
  return Object.entries(totals).filter(([id, amount]) => id !== 'none' && amount > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5)
    .map(([id, amount]) => ({ id, amount }));
}

// The left gutter holds axis labels. Three lanes above the plot leave room for
// all eligible value labels even when the selected, highest and current bars touch.
export function chartLabels(cols, width, { selected, current, avg, avgLabel = '' } = {}) {
  const top = 88, bottom = 190, x0 = Math.max(42, avgLabel.length * 8 + 10), right = width - 8;
  const slot = (right - x0) / cols.length;
  const step = niceStep(Math.max(1, ...cols.map(col => Math.abs(col.total))) / 3);
  const floor = Math.floor(Math.min(0, ...cols.map(col => col.total)) / step) * step;
  const ceil = Math.max(step, Math.ceil(Math.max(0, ...cols.map(col => col.total)) / step) * step);
  const y = value => bottom - (value - floor) / (ceil - floor) * (bottom - top);
  const avgY = avg == null ? null : y(avg);
  const average = avgY == null ? null : { x: x0 - 6, y: avgY + 4, left: 0, right: x0 - 4, top: avgY - 10, bottom: avgY + 7 };
  let peak = -1;
  cols.forEach((col, i) => {
    if (col.hasData && (peak < 0 || col.total > cols[peak].total)) peak = i;
  });
  const labels = [];
  const center = i => x0 + (i + 0.5) * slot;
  // A label is wider than its bar, so it can reach over a taller neighbour: it must clear every bar it spans.
  const bw = Math.min(46, slot * 0.72), barTop = i => Math.min(y(cols[i].total), y(0) - 2);
  cols.forEach((col, index) => {
    if (!col.hasData || ![selected, current, peak].includes(index)) return;
    // Allow for the text outline and use a conservative width per character.
    const half = Math.min((right - x0) / 2, (col.label.length * 11 + 6) / 2);
    const x = Math.max(x0 + half, Math.min(right - half, center(index)));
    const label = { index, x, y: Math.min(y(col.total), y(0)) - 7, left: x - half, right: x + half };
    for (;;) {
      label.top = label.y - 13;
      label.bottom = label.y + 4;
      if (avgY != null && label.top < avgY + 3 && label.bottom > avgY - 3) {
        label.y = avgY - 8;
        continue;
      }
      const bar = cols.findIndex((other, i) => other.hasData && label.left < center(i) + bw / 2 && label.right > center(i) - bw / 2 &&
        label.bottom > barTop(i) - 2);
      if (bar >= 0) {
        label.y = barTop(bar) - 6;
        continue;
      }
      const collision = labels.find(other => label.left < other.right && label.right > other.left && label.top < other.bottom && label.bottom > other.top);
      if (!collision) break;
      label.y = collision.top - 5;
    }
    labels.push(label);
  });
  return { labels, average, avgY, y, top, bottom, x0, right, slot, center, step, floor, ceil, bw };
}

// Where a bar's tooltip box starts when the chart is wider than the screen (narrow mode, see .chart-scroll in app.css): next to its own bar.
export function tipX(center, x0, right, width = 200) { return Math.round(Math.max(x0, Math.min(right - width, center - width / 2))); }

function drawChart(cols, sel, current, avg) {
  const width = 480, height = 248;
  const selected = cols.findIndex(col => !col.future && col.ym === sel);
  const chosen = cols.findIndex(col => col.ym === current);
  const { labels, average, avgY, y, top, bottom, x0, right, slot, center, step, floor, ceil, bw } =
    chartLabels(cols, width, { selected, current: chosen, avg, avgLabel: tr('chart.avg') });
  const text = (x, y, value, cls, anchor = 'middle') => '<text x="' + x + '" y="' + y +
    '" class="' + cls + '" text-anchor="' + anchor + '">' + h(value) + '</text>';
  const line = (at, cls) => '<line x1="' + x0 + '" x2="' + right + '" y1="' + at + '" y2="' + at + '" class="' + cls + '"/>';
  let grid = '';
  for (let g = Math.round(floor / step); g <= Math.round(ceil / step); g++) {
    const value = g * step, at = y(value);
    grid += line(at, g === 0 ? 'gl base' : 'gl');
    if (g !== 0 && (avgY == null || Math.abs(at - avgY) >= 15)) grid += text(x0 - 6, at + 4, fmtAxis(value), 'ax', 'end');
  }
  const bars = cols.map((col, i) => {
    const cx = center(i), on = i === selected, at = y(col.total), zero = y(0);
    const amount = col.hasData ? approx(col) + fmtRep(col.total) : '—';
    const tip = monthText(col.ym) + ': ' + amount + (col.future ? ' · ' + tr('spend.forecast') : '') +
      (col.noRate ? ' · ' + tn('chart.tip_nofx', col.noRate) : '');
    const x = cx - bw / 2;
    const bar = col.hasData ? '<rect x="' + x + '" y="' + (col.total < 0 ? zero : Math.min(at, zero - 2)) +
      '" width="' + bw + '" height="' + Math.max(2, Math.abs(at - zero)) + '" rx="3" class="b"/>' : text(cx, bottom + 11, '—', 'ax');
    const axes = text(cx, bottom + 24, ymShort(col.ym), 'ax' + (on ? ' sel' : '')) +
      (!i || cols[i - 1].ym.slice(0, 4) !== col.ym.slice(0, 4) ? text(cx, bottom + 36, col.ym.slice(0, 4), 'ax y') : '');
    const attrs = ' aria-label="' + h(tip) + '"';
    const hit = '<rect x="' + (cx - slot / 2) + '" y="' + top + '" width="' + slot + '" height="' + (bottom - top + 25) + '" class="hit"/>';
    const target = col.future ? '<g role="img" tabindex="0"' + attrs + '>' + hit + '</g>' :
      '<a href="#/ledger" data-act="lf" data-k="m" data-v="' + col.ym + '"' + attrs + (on ? ' aria-current="date"' : '') + '>' + hit + '</a>';
    return '<g class="bg' + (col.future ? ' fut' : '') + (on ? ' on' : '') + '">' + bar + axes + target +
      '<foreignObject class="lc-bar-tip" style="--tip-x:' + tipX(cx, x0, right) + 'px" x="' + x0 + '" y="0" width="' + (right - x0) + '" height="32" aria-hidden="true"><div>' +
      h(tip) + '</div></foreignObject></g>';
  }).join('');
  const start = cols.findIndex(col => col.future);
  let forecast = '';
  if (start >= 0) {
    const left = center(start) - bw / 2, end = center(cols.length - 1) + bw / 2;
    forecast = '<path class="lc-bracket" d="M' + left + ' 229v4H' + end + 'v-4"/>' +
      text((left + end) / 2, 245, tr('spend.forecast'), 'ax f');
  }
  return '<svg viewBox="0 0 ' + width + ' ' + height + '" class="chart lc-chart" role="group" aria-label="' + h(tr('chart.aria')) + '">' +
    grid + (average ? line(avgY, 'avg') + text(average.x, average.y, tr('chart.avg'), 'avg-t', 'end') : '') + bars +
    labels.map(label => text(label.x, label.y, cols[label.index].label, 'v')).join('') + forecast + '</svg>';
}

export function spendChart(f, keep, catName) {
  var open = lsGet('stacktally:chart') !== '0';
  var html = sectionHead('trend', tr('chart.title'), null, '', '<button class="linkbtn" data-act="chart-toggle">' + tr(open ? 'chart.collapse' : 'chart.expand') + '</button>');
  if (!open) return { open: false, head: html };
  var t = now(), p = core.vn(t), from = p.m === 12 ? core.monthRange(p.y, 1).from : core.monthRange(p.y - 1, p.m + 1).from, to = core.monthRange(p.y, p.m).to;
  var past = core.spendByMonth(S.db, from, to, 'category', function (r) { return keep(r, 'unm'); });
  var fut = [], labelled = f.scope || f.proj; // renewals carry no scope/project split, so no forecast under those filters
  if (!labelled) for (var i = 1; i <= 3; i++) {
    var y0 = p.y + Math.floor((p.m - 1 + i) / 12), m0 = (p.m - 1 + i) % 12 + 1, mr = core.monthRange(y0, m0);
    var ev = core.forecastWindow(S.db, mr.from, mr.to, t).filter(function (e) {
      if (e.kind !== 'charge' && e.kind !== 'domain_autorenew') return false;
      var pm = e.sub ? e.sub.paymentMethodId : e.domain.paymentMethodId, cat = e.sub ? (e.sub.category || 'none') : 'domain', pv = e.sub ? e.sub.providerId : e.domain.registrarId;
      return (!f.pm || pm === f.pm) && (!f.cat || cat === f.cat) && (!f.prov || pv === f.prov);
    });
    fut.push({ ym: y0 + '-' + d2(m0), total: ev.reduce(function (s, e) { return s + (e.amount || 0); }, 0), items: ev, future: true });
  }
  var current = core.isoVN(t).slice(0, 7), sel = f.m || current;
  var pi = past.findIndex(function (b) { return b.ym === sel; }), avg = null;
  var firstData = past.findIndex(function (b) { return b.count || b.noRate; });
  if (firstData >= 0 && pi > firstData) {
    var earlier = past.slice(Math.max(firstData, pi - 3), pi);
    avg = earlier.reduce(function (s, b) { return s + b.total; }, 0) / earlier.length;
  }
  var cols = past.concat(fut).map(function (b) {
    var hasData = b.future ? b.items.length > 0 : b.count > 0;
    return { ...b, hasData, label: (b.future ? '≈' : approx(b)) + (b.total && Math.abs(b.total) < 1 ? fmtRep(b.total) : fmtAxis(b.total)) };
  });
  var selectedRange = core.monthRange(+sel.slice(0, 4), +sel.slice(5));
  var previousFrom = core.addCycle(selectedRange.from, 'monthly', -1);
  var filter = function (r) { return keep(r, 'unm'); };
  var sb = past[pi] || core.spendByMonth(S.db, selectedRange.from, selectedRange.to, 'category', filter)[0];
  var previous = past[pi - 1] || core.spend(S.db, previousFrom, selectedRange.from, filter);
  var delta = monthDelta(sb.total, previous);
  var deltaLabel = delta ? [delta.icon, fmtPercent(delta.rate, { signDisplay: delta.rate ? 'always' : 'auto', maximumFractionDigits: 1 })].filter(Boolean).join(' ') : '—';
  var deltaChip = '<span class="chip' + (delta && delta.tone ? ' ' + delta.tone : '') + '" aria-label="' +
    h(deltaLabel + ' ' + tr('spend.vs_previous')) + '">' + h(deltaLabel) + '</span>';
  var svg = drawChart(cols, sel, current, avg);
  var curOpen = sel === current, noFacet = !(f.pm || f.cat || f.prov || f.scope || f.proj), fmTot = curOpen ? core.forecastMonth(S.db, p.y, p.m, t).total : null;
  var diff = avg != null ? sb.total - avg : null, futSum = fut.reduce(function (s, b) { return s + b.total; }, 0);
  var stat = '<div class="cstat"><div class="k">' + (f.m ? monthText(sel) : tr('chart.this_month', { m: ymLabel(sel) })) +
    '</div><div class="lc-month-total"><span class="big num">' + h(approx(sb) + fmtRep(sb.total)) + '</span>' + deltaChip +
    '<span class="muted">' + tr('spend.vs_previous') + '</span></div><div class="muted" style="font-weight:700">' + tn('chart.items', sb.count) + '</div>' +
    (diff == null ? '<div class="muted cmp">' + tr('chart.cmp_none') + '</div>' : curOpen ? (noFacet ? '<div class="cmp ' + (fmTot > avg ? 'up' : 'down') + '">' + tr(fmTot > avg ? 'chart.cmp_open_more' : 'chart.cmp_open_less', { fc: fmtShort(fmTot), diff: fmtShort(Math.abs(fmTot - avg)), avg: fmtShort(avg) }) + '</div>' : '<div class="muted cmp">' + tr('chart.cmp_open_none') + '</div>') : '<div class="cmp ' + (diff > 0 ? 'up' : 'down') + '">' + tr(diff > 0 ? 'chart.cmp_more' : 'chart.cmp_less', { diff: fmtShort(Math.abs(diff)), avg: fmtShort(avg) }) + '</div>') +
    (fut.length ? '<div class="fc">' + tr('chart.next3') + ' <b class="num">' + fmtShort(futSum) + '</b><small>' + tr('chart.next3_note') + '</small></div>' : '') + '</div>';
  var keys = Object.keys(sb.by).sort(function (a, b) { return ((a === 'none') - (b === 'none')) || sb.by[b] - sb.by[a]; }), tot = sb.total || 1;
  var strip = keys.length ? '<div class="cstrip">' + keys.map(function (k, i) {
    var pc = sb.by[k] * 100 / tot, cc = 'k-' + (CAT_CLS[k] || 'other');
    return '<button style="flex:' + pc.toFixed(2) + ' 1 0" class="' + cc + (f.cat === k ? ' on' : '') + '" data-act="lf" data-k="cat" data-v="' + h(k) + '" title="' + h(catName(k) + ': ' + fmtRep(sb.by[k]) + ' (' + Math.round(pc) + '%). ' + tr('chart.strip_click')) + '">' + (pc >= 9 ? h(catName(k)) + ' ' + Math.round(pc) + '%' : '') + '</button>';
  }).join('') + '</div><div class="clegend">' + keys.map(function (k, i) { return '<span><i class="sw k-' + (CAT_CLS[k] || 'other') + '"></i><b>' + h(catName(k)) + '</b> ' + fmtShort(sb.by[k]) + '</span>'; }).join('') + '</div>' : '<div class="muted" style="padding:10px 0;font-weight:700">' + tr(f.pm || f.cat || f.prov ? 'chart.empty_filtered' : 'chart.empty', { m: monthText(sel) }) + '</div>';
  return { open: true, head: html, main: '<div class="cmain"><div class="chart-scroll" data-scroll-end>' + svg + '</div>' + strip + '</div>', stat: stat };
}
