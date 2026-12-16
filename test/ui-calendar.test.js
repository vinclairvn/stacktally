// Date groups on Today and the Calendar block: grouping and totals, the month grid, the cells (two logos and "+N"), markers, the day list,
// the keyboard, the empty state (one "Add your first plan" on the page) and the dismissed hints.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const el = () => ({ addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: () => el(), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.fetch = async () => ({ status: 200, json: async () => ({}) });

const { S } = await import('../ui/state.js');
const { dateGroups, dateGroupKey, DATE_GROUPS } = await import('../ui/lib/dategroups.js');
const { monthCells, monthModel, calendarBlock, calKey, calAct, shiftMonth } = await import('../ui/lib/calendar.js');
const { setLang } = await import('../ui/lib/i18n.js');
const { setReportCurrency } = await import('../ui/lib/format.js');
const { moneyOf } = await import('../ui/lib/records.js');
const { vToday, hintsDismissOps } = await import('../ui/views/today.js');

const NOW = core.fromVN(2026, 12, 8, 10); // Tuesday 8 Dec 2026
const usd = (amount) => ({ amount, currency: 'USD' });
const BASE = [
  { op: 'upsert', c: 'evidence', id: 'ev_t', set: { type: 'manual', capturedAt: '2026-01-01' } },
  { op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Alpha', kind: 'saas' } },
  { op: 'upsert', c: 'providers', id: 'prov_b', set: { name: 'Beta', kind: 'saas' } },
  { op: 'upsert', c: 'providers', id: 'prov_reg', set: { name: 'Regio', kind: 'registrar' } }
];
const plan = (id, next, amount, set) => ({ op: 'upsert', c: 'subscriptions', id, ev: 'ev_t', set: Object.assign({ providerId: id.length % 2 ? 'prov_a' : 'prov_b', name: id, status: 'active', cycle: 'yearly', price: usd(amount), nextRenewalAt: next, category: 'saas' }, set) });
function mk(ops) { return core.applyOps(core.emptyDb(), BASE.concat(ops), 'test', NOW).db; }
function load(db) { S.db = db; S.base = db; S.mode = 'ro'; S.pending = []; S._ix = null; S.cal = null; S.todoAll = {}; S.tbls = {}; S.picked = {}; S.lfAll = {}; S.upDays = 14; S.upAll = false; setReportCurrency('USD'); setLang('en'); }
function at(fn) { const real = Date.now; Date.now = () => NOW; try { return fn(); } finally { Date.now = real; } }

// ---------- date groups ----------
const GROUPED = [plan('sub_over', '2026-12-01', 5), plan('sub_tue', '2026-12-09', 10), plan('sub_sun', '2026-12-13', 20), plan('sub_mon', '2026-12-14', 40), plan('sub_sun2', '2026-12-20', 80),
  plan('sub_late', '2026-12-21', 160), plan('sub_jan', '2027-01-05', 320), plan('sub_feb', '2027-02-10', 640)];

test('date groups: Monday-to-Sunday weeks, then the rest of the month, the next month, later; overdue first', () => {
  const db = mk(GROUPED), ev = core.renewals(db, NOW, NOW + 90 * core.DAY, NOW);
  const key = (id) => dateGroupKey(ev.find((e) => e.sub && e.sub.id === id), NOW);
  assert.deepEqual(['sub_over', 'sub_tue', 'sub_sun', 'sub_mon', 'sub_sun2', 'sub_late', 'sub_jan', 'sub_feb'].map(key), ['overdue', 'week', 'week', 'next_week', 'next_week', 'month', 'next_month', 'later']);
  const g = dateGroups(ev, NOW);
  assert.deepEqual(g.map((x) => x.key), ['overdue', 'week', 'next_week', 'month', 'next_month', 'later']);
  assert.deepEqual(g.map((x) => x.key), DATE_GROUPS, 'the fixed order');
  assert.ok(g.every((x) => x.items.length), 'no empty group');
});

test('date groups: the group totals add up to the total of the block (the overdue ones are not in it)', () => {
  const db = mk(GROUPED); load(db);
  for (const days of [7, 14, 30, 90]) {
    const ev = core.renewals(db, NOW, NOW + days * core.DAY, NOW).filter((e) => e.kind !== 'cancels' && e.kind !== 'trial_ends');
    const future = ev.filter((e) => e.kind !== 'overdue'), all = core.convertColumn(db, future.map(moneyOf), 'USD', null).total.amount;
    const sum = dateGroups(ev, NOW).filter((x) => x.key !== 'overdue').reduce((s, x) => s + core.convertColumn(db, x.items.map(moneyOf), 'USD', null).total.amount, 0);
    assert.ok(Math.abs(all - sum) < 0.005, days + ' days: ' + all + ' vs ' + sum);
  }
});

test('Today lists the charges by week: the name and the count once, in the margin; the total and each week in the strip', () => {
  load(mk(GROUPED)); S.upDays = 30;
  const html = at(() => vToday());
  const heads = [...html.matchAll(/<th scope="rowgroup" rowspan="(\d+)">([^<]+)<small>([^<]+)<\/small>/g)].map((m) => [m[2], m[1], m[3]]);
  assert.deepEqual(heads, [['Overdue', '1', '1 charge'], ['This week', '2', '2 charges'], ['Next week', '2', '2 charges'], ['Later this month', '1', '1 charge']]);
  const strip = /<div class="upt">.*?<\/div><\/div>/s.exec(html)[0];
  assert.deepEqual([...strip.matchAll(/<b class="[^"]*num">([^<]+)<\/b>/g)].map((m) => m[1]), ['$630.00', '$30.00', '$120.00', '$480.00'], 'the overdue charge is not in the total; what comes after next week is one sum (160 + 320)');
  assert.match(strip, /Overdue/i, 'and the strip says so');
  assert.equal((html.match(/data-act="paid"/g) || []).length, 1, 'only the overdue charge asks to be marked as paid');
  setLang('vi'); assert.match(at(() => vToday()), /Tuần này[\s\S]*Tuần sau[\s\S]*Cuối tháng/); setLang('en');
});

// ---------- the month grid ----------
test('month grid: Monday first, whole weeks, the days around the month are marked out', () => {
  const dec = monthCells(2026, 12);
  assert.equal(dec.length, 35); assert.equal(dec[0].key, '2026-11-30'); assert.equal(dec[0].inMonth, false); assert.equal(dec[1].key, '2026-12-01'); assert.equal(dec[34].key, '2027-01-03');
  assert.ok(dec.every((c, i) => (c.wd + 6) % 7 === i % 7), 'column 0 is Monday');
  assert.equal(monthCells(2027, 2).length, 28, 'February 2027 starts on a Monday and fits four weeks');
  assert.equal(monthCells(2026, 11).length, 42, 'November 2026 starts on a Sunday'); assert.equal(monthCells(2026, 2).length, 35); assert.equal(monthCells(2024, 9).length, 42, 'a month that starts on a Sunday and has 30 days needs six weeks');
  assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2027-01', -1), '2026-12'); assert.equal(shiftMonth('2026-12', 13), '2028-01');
});

test('month model: charges from the schedule, the total adds up, a trial is a marker without money, the next charge day is picked', () => {
  const db = mk([plan('sub_a', '2026-12-11', 20), plan('sub_b', '2026-12-11', 30), plan('sub_c', '2026-12-11', 40), plan('sub_d', '2026-12-11', 50), plan('sub_e', '2026-12-20', 7.5),
    plan('sub_over', '2026-12-02', 9), plan('sub_trial', '2026-12-15', 12, { status: 'trial', trialEndsAt: '2026-12-15' })]);
  const m = monthModel(db, '2026-12', NOW), by = Object.fromEntries(m.cells.map((c) => [c.key, c]));
  assert.equal(by['2026-12-11'].charges.length, 4); assert.equal(by['2026-12-20'].charges.length, 1);
  assert.equal(m.next, '2026-12-11'); assert.equal(m.daysWith >= 2, true);
  const sum = m.charges.reduce((s, e) => s + (e.amount || 0), 0); assert.equal(m.total.amount, sum);
  assert.equal(by['2026-12-02'].overdue.length, 1, 'an overdue plan is a red marker on its day');
  assert.equal(by['2026-12-15'].trials.length, 1, 'a trial ending is a marker');
  assert.ok(m.charges.every((e) => e.kind !== 'trial_ends'), 'a trial marker is not a charge');
  assert.ok(!by['2026-12-02'].charges.length && !by['2026-11-30'].charges.length);
  const jan = monthModel(db, '2027-01', NOW); assert.ok(!jan.cells.some((c) => c.charges.length) && jan.next === null, 'a yearly plan comes back in a year, not in January');
});

const txn = (id, date, amount, set) => ({ op: 'upsert', c: 'transactions', id, ev: 'ev_t', set: Object.assign({ type: 'charge', txnAt: date, original: usd(amount), merchant: 'Studio Tools' }, set) });

test('past month uses ledger dates and amounts, including refunds, and keeps overdue renewals', () => {
  const db = mk([
    plan('sub_over', '2026-11-15', 9),
    plan('sub_future', '2026-12-20', 19),
    { op: 'upsert', c: 'paymentMethods', id: 'pm_demo', set: { label: 'Demo card', last4: '1111' } },
    txn('txn_pay', '2026-10-31', 20, { postedAt: '2026-11-01', paymentMethodId: 'pm_demo' }),
    txn('txn_refund', '2026-11-10', 5, { type: 'refund' }),
    txn('txn_current', '2026-12-04', 42)
  ]);
  load(db);
  const m = monthModel(db, '2026-11', NOW), range = core.monthRange(2026, 11);
  const ledger = core.ledger(db, range.from, range.to);
  assert.deepEqual(m.cells.find((c) => c.key === '2026-11-01').paid, [ledger.find((r) => r.src.id === 'txn_pay')]);
  assert.equal(m.paidTotal.total, ledger.reduce((sum, r) => sum + r.amount, 0));
  assert.equal(m.cells.find((c) => c.key === '2026-11-15').overdue.length, 1);
  assert.equal(m.charges.length, 0);
  const current = calendarBlock(NOW).html;
  assert.match(current.slice(current.indexOf('class="cal-foot"')), /Paid so far[^]*?\$42\.00[^]*?Still to charge[^]*?\$19\.00/);
  at(() => calAct('cal-prev', {}));
  assert.equal(S.cal?.ym, '2026-11');
  const past = calendarBlock(NOW).html;
  assert.ok(/data-cal-day="2026-11-01"[^>]+1 payment[^>]*>.*?class="cal-paid"/.test(past));
  assert.ok(/data-open="transactions:txn_pay"[^]*?Studio Tools[^]*?\$20\.00/.test(past));
  assert.ok(/class="card-chip short" title="Demo card"/.test(past));
  assert.ok(/Paid in November 2026:[^]*?\$15\.00/.test(past));
  assert.ok(!past.includes('Still to charge'));
});

test('a payment with only a bank amount shows that amount in the calendar day list', () => {
  load(mk([
    { op: 'setting', key: 'reportCurrency', value: 'VND' },
    txn('txn_bank', '2026-11-09', 0, { original: null, chargedVND: 75000 })
  ]));
  setReportCurrency('VND');
  at(() => calAct('cal-prev', {}));
  assert.match(calendarBlock(NOW).html, /data-open="transactions:txn_bank"[^]*?<b class="num">[^<]*75,000[^<]*<\/b>/);
});

test('click and keyboard navigation share the earliest month', () => {
  load(mk([txn('txn_old', '2024-11-01', 20)]));
  S.cal = { ym: '2025-01', cur: '2025-01-31' };
  const key = (day) => ({ key: 'PageUp', target: { closest: () => ({ dataset: { calDay: day } }) } });
  at(() => {
    calKey(key('2025-01-31'));
    assert.equal(S.cal.ym, '2024-12');
    calAct('cal-prev', {});
    calKey(key('2024-12-31'));
    assert.equal(S.cal.ym, '2024-12');
  });
});

test('calendar block: at most two logos in a cell and a "+N" badge for the rest; the selected day lists its charges with Paid', () => {
  load(mk([plan('sub_a', '2026-12-11', 20), plan('sub_b', '2026-12-11', 30), plan('sub_c', '2026-12-11', 40), plan('sub_d', '2026-12-11', 50), plan('sub_e', '2026-12-20', 7.5)]));
  const html = calendarBlock(NOW).html;
  const cell = (k) => new RegExp('<button type="button" class="cal-d[^"]*"[^>]*data-cal-day="' + k + '".*?</button>', 's').exec(html)[0];
  const c11 = cell('2026-12-11'), c20 = cell('2026-12-20');
  assert.equal((c11.match(/class="logo/g) || []).length, 2); assert.match(c11, /<span class="cal-more">\+2<\/span>/);
  assert.equal((c20.match(/class="logo/g) || []).length, 1); assert.doesNotMatch(c20, /cal-more/);
  assert.match(cell('2026-12-08'), /class="cal-d today/); assert.match(cell('2026-12-08'), /aria-current="date"/);
  assert.match(c11, /class="cal-d[^"]* sel/, 'the next charge day is selected by default');
  assert.equal((html.match(/class="cd-r/g) || []).length, 4, 'four charges listed under the day');
  assert.equal((html.match(/data-act="paid"/g) || []).length, 4);
  assert.match(html, /Charges on Friday, Dec 11, 2026/); assert.match(html, /Still to charge in December 2026<\/b><small>5 charges<\/small>.*?\$147\.50/s);
  assert.match(html, /href="#\/subs\/all">View all/);
  assert.match(html, /data-act="cal-prev"[^>]*disabled/, 'no month before this one');
});

test('calendar block: the grid is a keyboard grid (roving tabindex), arrow keys move the day, Enter is the button click', () => {
  load(mk([plan('sub_a', '2026-12-11', 20)])); calendarBlock(NOW);
  const html = calendarBlock(NOW).html;
  assert.equal((html.match(/tabindex="0"/g) || []).length, 1, 'one tab stop in the grid');
  assert.match(html, /data-cal-day="2026-12-11" tabindex="0"/);
  const key = (k, day) => ({ key: k, target: { closest: () => ({ dataset: { calDay: day } }) } });
  at(() => {
    assert.equal(calKey(key('ArrowRight', '2026-12-11')), true); assert.equal(S.cal.cur, '2026-12-12');
    calKey(key('ArrowDown', '2026-12-12')); assert.equal(S.cal.cur, '2026-12-19');
    calKey(key('Home', '2026-12-17')); assert.equal(S.cal.cur, '2026-12-14'); calKey(key('End', '2026-12-17')); assert.equal(S.cal.cur, '2026-12-20');
    calKey(key('ArrowRight', '2026-12-31')); assert.equal(S.cal.cur, '2027-01-01'); assert.equal(S.cal.ym, '2027-01', 'the month follows the day');
    S.cal = { ym: '2026-12', cur: '2026-12-01' }; calKey(key('ArrowLeft', '2026-12-01')); assert.equal(S.cal.cur, '2026-12-01', 'not before this month');
    assert.equal(calKey(key('Enter', '2026-12-01')), false, 'Enter is left to the button');
    assert.equal(calKey({ key: 'ArrowLeft', target: { closest: () => null } }), false, 'only inside the grid');
    S.cal = null; assert.equal(calAct('cal-next', {}), true); assert.equal(S.cal.ym, '2027-01'); assert.equal(calAct('cal-sel', { dataset: { v: '2027-01-04' } }), true); assert.equal(S.cal.sel, '2027-01-04');
    calAct('cal-prev', {}); assert.equal(S.cal.ym, '2026-12'); calAct('cal-prev', {}); assert.equal(S.cal.ym, '2026-12', 'this month is the earliest'); calAct('cal-today', {}); assert.equal(S.cal, null);
  });
});

test('an empty workspace: an empty grid and one "Add your first plan" button on the whole page, no AI or card data', () => {
  const db = core.emptyDb(); db.settings.onboarded = true; load(db);
  const cal = calendarBlock(NOW).html;
  assert.equal((cal.match(/data-act="new"/g) || []).length, 1); assert.equal((cal.match(/class="logo/g) || []).length, 0);
  const page = at(() => vToday());
  assert.equal((page.match(/data-act="new" data-c="subscriptions"/g) || []).length, 1, 'the page has one add-plan button');
  assert.equal((page.match(/Add your first plan/g) || []).length, 2, 'the checklist names the step once and the calendar button once, but only the calendar has the button');
  assert.doesNotMatch(page, /AI quota|Payment cards/);
  assert.match(page, /class="blk s2 cal"[^]*?<\/section><section class="blk s1 /, 'the calendar and checklist fill a three-column row');
  // hidden calendar: the checklist keeps its own button
  db.settings.ui = { layout: { today: [{ id: 'calendar', w: 3, hidden: true }] } }; load(db);
  const checklistOnly = at(() => vToday());
  assert.equal((checklistOnly.match(/data-act="new" data-c="subscriptions"/g) || []).length, 1);
  assert.match(checklistOnly, /class="blk s3 "[^]*?<h2>Getting started<\/h2>/);
  db.settings.ui = { layout: { today: [{ id: 'started', w: 1, hidden: true }] } }; load(db);
  assert.match(at(() => vToday()), /class="blk s3 cal"/);
});

test('an empty selected day lists the next charge, including across a month boundary', () => {
  load(mk([plan('sub_jan', '2027-01-05', 20)]));
  at(() => calAct('cal-sel', { dataset: { v: '2026-12-31' } }));
  const html = calendarBlock(NOW).html;
  assert.match(html, /Nothing on [^<]*Dec 31, 2026\. Next: [^<]*Jan 5, 2027/);
  assert.match(html, /class="cd-r" data-open="subscriptions:sub_jan"/);
  assert.match(html, /data-cal-day="2026-12-31" tabindex="0" aria-selected="true"/);
});

test('the default bottom row: few items and nothing red = calendar and hints, the to-do list waits; many items = the to-do list first, the calendar below', () => {
  load(mk([plan('sub_a', '2026-12-11', 20), plan('sub_b', '2026-12-20', 30)]));
  let page = at(() => vToday()); const order = (h) => [...h.matchAll(/<section class="blk s(\d) ([^"]*)"/g)].map((m) => m[2].trim());
  assert.ok(page.indexOf('class="blk s2 cal"') > 0 && page.indexOf('Ways to save') > page.indexOf('class="blk s2 cal"'));
  assert.ok(!/<h2>To do<\/h2>/.test(page), 'the to-do list is hidden by default');
  load(mk(['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x, i) => plan('sub_' + x, '2026-12-' + (10 + i), 5))));
  page = at(() => vToday());
  assert.ok(page.indexOf('<h2>To do</h2>') > 0 && page.indexOf('<h2>To do</h2>') < page.indexOf('class="blk s3 cal"'), 'seven plans: to-do first, the calendar full width under it');
  assert.ok(order(page).length > 3);
});

test('dismiss all: the hints are hidden by key and stay hidden; a new hint shows up', () => {
  const db = mk([plan('sub_a', '2026-12-11', 20, { status: 'unknown' })]); load(db);
  const hint = core.savingsHints(db).filter((x) => x.kind !== 'no_website');
  assert.ok(hint.length >= 1, 'a plan with unknown status is a hint');
  assert.match(at(() => vToday()), /data-act="hints-dismiss"/);
  const ops = hintsDismissOps(); assert.equal(ops[0].key, 'ui'); assert.deepEqual(ops[0].value.hintsDismissed, hint.map((x) => x.kind + ':' + x.sub.id));
  db.settings.ui = ops[0].value; load(db);
  const after = at(() => vToday());
  assert.doesNotMatch(after, /data-act="hints-dismiss"/); assert.match(after, /Nothing to cut right now/);
});
