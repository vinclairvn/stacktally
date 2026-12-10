import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { documentElement: {}, getElementById: () => null, querySelector: () => null };
const { chartLabels, monthDelta, topProviders } = await import('../ui/lib/chart.js');

for (const count of [6, 12, 15]) {
  for (const width of [360, 1440]) {
    test(`chart labels stay apart with ${count} columns at ${width}px`, () => {
      const cols = Array.from({ length: count }, (_, i) => ({
        total: 100 - Math.abs(i - 2), label: '999.9 tr', hasData: i !== count - 1
      }));
      const { labels, average, avgY } = chartLabels(cols, width, { selected: 1, current: 3, avg: 99, avgLabel: 'Avg' });
      assert.deepEqual(labels.map(label => label.index), [1, 2, 3]);
      for (const label of labels) assert.ok(label.bottom <= avgY - 3 || label.top >= avgY + 3);
      const printed = [...labels, average];
      for (const [i, a] of printed.entries()) {
        assert.ok(a.left >= 0 && a.right <= width && a.top >= 0);
        for (const b of printed.slice(i + 1)) {
          assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
        }
      }
    });
  }
}

test('a value label clears every bar it spans, including a taller neighbour', () => {
  // The shape of a real year: a tall November next to a small current December, then a forecast peak.
  const totals = [0.4, 2.5, 0.4, 3.7, null, null, 3.6, 4.4, 4.8, 3.8, 9.7, 1.2, 40.8, 10, 8.5];
  const cols = totals.map((total, i) => ({ total: total || 0, hasData: total != null, future: i > 11, label: '≈ 99,9 tr' }));
  for (const width of [480, 520]) {
    const { labels, center, bw, y } = chartLabels(cols, width, { selected: 11, current: 11, avg: 6.4, avgLabel: 'Trung bình' });
    assert.deepEqual(labels.map(label => label.index), [11, 12]);
    for (const label of labels) {
      cols.forEach((col, i) => {
        if (!col.hasData || label.right <= center(i) - bw / 2 || label.left >= center(i) + bw / 2) return;
        assert.ok(label.bottom <= Math.min(y(col.total), y(0) - 2), 'label ' + label.index + ' covers bar ' + i);
      });
    }
  }
});

test('chart prints each eligible bar once and leaves missing values to the empty markers', () => {
  const cols = [{ total: 4, label: '4', hasData: true }, { total: 0, label: '0', hasData: false }];
  assert.deepEqual(chartLabels(cols, 360, { selected: 0, current: 1 }).labels.map(label => label.index), [0]);
  assert.deepEqual(chartLabels([cols[1]], 360).labels, []);
});

test('top providers are ranked by net spend and capped at five', () => {
  assert.deepEqual(topProviders({ a: 10, b: 20, c: 15, d: 40, e: 5, f: 6, g: -10, none: 200 }), [
    { id: 'd', amount: 40 }, { id: 'b', amount: 20 }, { id: 'c', amount: 15 },
    { id: 'a', amount: 10 }, { id: 'f', amount: 6 }
  ]);
});

test('month delta pairs the sign, arrow and chip colour and handles unavailable baselines', () => {
  assert.deepEqual(monthDelta(112, { count: 1, total: 100 }), { rate: 0.12, icon: '↑', tone: 'amber' });
  assert.deepEqual(monthDelta(88, { count: 1, total: 100 }), { rate: -0.12, icon: '↓', tone: 'green' });
  assert.deepEqual(monthDelta(100, { count: 1, total: 100 }), { rate: 0, icon: '', tone: '' });
  assert.equal(monthDelta(12, { count: 0, total: 0 }), null);
  assert.equal(monthDelta(12, { count: 2, total: 0 }), null);
});

test('narrow screens: the chart keeps a 520px drawing width inside a scroller, and each tooltip sits by its own bar', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../ui/app.css', import.meta.url), 'utf8');
  assert.match(css, /\.chart-scroll\{overflow-x:auto/);
  assert.match(css, /@media \(max-width:560px\)\{\s*\.chart-scroll \.lc-chart\{[^}]*min-width:520px/);
  assert.match(css, /\.chart-scroll \.lc-bar-tip\{x:var\(--tip-x\)/);
  const src = fs.readFileSync(new URL('../ui/render.js', import.meta.url), 'utf8');
  assert.match(src, /data-scroll-end[\s\S]*scrollLeft/);
  const { tipX } = await import('../ui/lib/chart.js');
  assert.equal(tipX(20, 42, 472), 42);
  assert.equal(tipX(250, 42, 472), 150);
  assert.equal(tipX(470, 42, 472), 272);
});
