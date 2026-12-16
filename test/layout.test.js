// Page layout (ui/lib/layout.js), the settings.ui check in the core, and the converted money column.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
const T = (s) => core.parseT(s);
import { keepUnknown, moveStep, moveTo, normalizeLayout, packRows, savedFor, setHidden, setWidth, stackGroups, uiWith } from '../ui/lib/layout.js';

const DEFS = [{ id: 'hero', w: 2 }, { id: 'ai', w: 1 }, { id: 'k1', w: 1 }, { id: 'k2', w: 1 }, { id: 'k3', w: 1 }];
const ids = (l) => l.map((b) => b.id).join(',');

test('layout: no saved list gives the defaults', () => {
  const l = normalizeLayout(null, DEFS);
  assert.equal(ids(l), 'hero,ai,k1,k2,k3');
  assert.deepEqual(l.map((b) => b.w), [2, 1, 1, 1, 1]);
  assert.ok(l.every((b) => b.hidden === false));
  assert.deepEqual(packRows(l).map((r) => ids(r)), ['hero,ai', 'k1,k2,k3']);
});

test('layout: a broken or unknown layout falls back, a gone block is dropped, a new block is appended', () => {
  for (const bad of [undefined, 'x', 5, {}, [null], [{ id: 7 }], [{ id: 'nope', w: 2 }]]) assert.equal(ids(normalizeLayout(bad, DEFS)), 'hero,ai,k1,k2,k3', JSON.stringify(bad));
  const saved = [{ id: 'k3', w: 3 }, { id: 'gone', w: 1 }, { id: 'hero', w: 9, hidden: true }, { id: 'k3', w: 1 }];
  const l = normalizeLayout(saved, DEFS);
  assert.equal(ids(l), 'k3,hero,ai,k1,k2', 'unknown id and the repeated id are dropped; the blocks the list did not know follow');
  assert.equal(l[0].w, 3);
  assert.equal(l[1].w, 2, 'a bad width falls back to the default width');
  assert.equal(l[1].hidden, true);
});

test('layout: saved ids named like Object members are unknown ids, not blocks (Today must not break on them)', () => {
  const saved = JSON.parse('[{"id":"constructor","w":2},{"id":"__proto__","w":1},{"id":"toString","w":3},{"id":"hasOwnProperty"},{"id":"k2","w":3},{"id":"valueOf","hidden":true}]');
  const l = normalizeLayout(saved, DEFS);
  assert.equal(ids(l), 'k2,hero,ai,k1,k3', 'only the real block keeps its saved place');
  assert.equal(l[0].w, 3);
  assert.ok(l.every((b) => b.hidden === false));
  // the same steps the page takes with the result: group the visible blocks, pack the rows, look the blocks up by id
  const by = Object.create(null); DEFS.forEach((d) => { by[d.id] = d; });
  const rows = packRows(stackGroups(l.filter((b) => !b.hidden).map((b) => ({ id: b.id, w: b.w, stack: by[b.id].stack === true }))));
  assert.equal(rows.flat().length, DEFS.length);
  // the entries of blocks the page did not build are kept as they are, in their own place, and nothing is read from the object prototype
  const built = l.map((b) => ({ id: b.id, w: b.w, hidden: b.hidden }));
  assert.deepEqual(keepUnknown(saved, built).map((b) => b.id).sort(), ['__proto__', 'ai', 'constructor', 'hasOwnProperty', 'hero', 'k1', 'k2', 'k3', 'toString', 'valueOf']);
  assert.equal(Object.getPrototypeOf(keepUnknown(saved, built)[0]), Object.prototype);
  assert.equal(savedFor({ layout: { constructor: [{ id: 'hero' }] } }, 'toString'), null);
});

test('layout: a row that no longer fits pushes the block to the next row', () => {
  const l = setWidth(normalizeLayout(null, DEFS), 'ai', 2); // hero 2 + ai 2 do not fit one row
  assert.deepEqual(packRows(l).map((r) => ids(r)), ['hero', 'ai,k1', 'k2,k3']);
  assert.deepEqual(packRows(setWidth(l, 'hero', 3).filter((b) => b.id === 'hero')).map((r) => ids(r)), ['hero']);
});

test('layout: move by step skips hidden blocks, drop moves in front of a block', () => {
  let l = normalizeLayout(null, DEFS);
  l = setHidden(l, 'ai', true);
  assert.equal(ids(moveStep(l, 'hero', 1)), 'k1,ai,hero,k2,k3', 'hero swaps with the next visible block (k1)');
  assert.equal(ids(moveStep(l, 'hero', -1)), 'hero,ai,k1,k2,k3', 'first block stays');
  assert.equal(ids(moveTo(l, 'k3', 'hero')), 'k3,hero,ai,k1,k2');
  assert.equal(ids(moveTo(l, 'hero', null)), 'ai,k1,k2,k3,hero');
  assert.equal(ids(moveTo(l, 'hero', 'hero')), 'hero,ai,k1,k2,k3');
});

test('layout: save and load through settings.ui keeps other pages and keys, null resets the page', () => {
  const l = setWidth(normalizeLayout(null, DEFS), 'k1', 3);
  let ui = uiWith({ other: 1, layout: { ai: [{ id: 'a', w: 1 }] } }, 'today', l);
  assert.equal(ui.other, 1);
  assert.deepEqual(Object.keys(ui.layout).sort(), ['ai', 'today']);
  assert.equal(ids(normalizeLayout(savedFor(ui, 'today'), DEFS)), 'hero,ai,k1,k2,k3');
  assert.equal(normalizeLayout(savedFor(ui, 'today'), DEFS)[2].w, 3);
  ui = uiWith(ui, 'today', null);
  assert.equal(savedFor(ui, 'today'), null);
  assert.equal(savedFor(undefined, 'today'), null);
  assert.deepEqual(uiWith('junk', 'today', null), { layout: {} });
});

test('core: settings.ui goes through applyOps and validate; a bad shape is refused', () => {
  const db0 = core.emptyDb();
  const good = { layout: { today: [{ id: 'hero', w: 2, hidden: false }, { id: 'ai', w: 1 }] } };
  const db = core.applyOps(db0, [{ op: 'setting', key: 'ui', value: good }], 't').db;
  assert.deepEqual(db.settings.ui, good);
  assert.equal(core.validate(db).ok, true);
  for (const bad of ['x', [], { layout: [] }, { layout: { Today: [] } }, { layout: { today: 'x' } }, { layout: { today: [{ id: 'a b' }] } }, { layout: { today: [{ id: 'a', w: 4 }] } }, { layout: { today: [{ id: 'a', hidden: 'no' }] } }]) {
    const d = core.applyOps(db0, [{ op: 'setting', key: 'ui', value: bad }], 't').db;
    const v = core.validate(d);
    assert.ok(!v.ok && v.errors.some((e) => e.code === 'bad_setting' && e.at === 'settings.ui'), JSON.stringify(bad));
  }
});

// ---- converted column ----
const fxDb = () => core.applyOps(core.emptyDb(), [{ op: 'setting', key: 'reportCurrency', value: 'USD' }, { op: 'setting', key: 'fx', value: [{ date: '2026-12-01', USD_VND: 26000, EUR_USD: 1.1, source: 't' }] }], 't').db;

test('convertColumn: each row is rounded, the rows add up to the total shown', () => {
  const db = fxDb();
  const r = core.convertColumn(db, [{ amount: 20, currency: 'USD' }, { amount: 260000, currency: 'VND' }, { amount: 12.98 }, { amount: 9.99, currency: 'EUR' }], 'USD');
  assert.deepEqual(r.rows.map((x) => x.amount), [20, 10, 12.98, 10.99]);
  assert.equal(Math.round(r.rows.reduce((s, x) => s + x.amount, 0) * 100) / 100, r.total.amount);
  assert.equal(r.total.amount, 53.97);
  assert.equal(r.total.unknown, 0);
  assert.equal(r.total.estimated, true);
  assert.equal(r.rows[0].estimated, false, 'a row already in the report currency still has a number, and is not an estimate');
});

test('convertColumn: no rate or no price counts as unknown; a skipped row is not summed', () => {
  const db = fxDb();
  const r = core.convertColumn(db, [{ amount: 10, currency: 'USD' }, { amount: 5, currency: 'GBP' }, null, undefined, { amount: 5, currency: 'USD' }], 'USD');
  assert.deepEqual(r.rows.map((x) => x.amount), [10, null, null, null, 5]);
  assert.equal(r.rows[1].missingFx, true);
  assert.equal(r.rows[3].skipped, true);
  assert.equal(r.total.amount, 15);
  assert.equal(r.total.unknown, 2, 'the "≥" mark is shown when unknown > 0');
});

// ---- usageStatus: any provider, Claude through the old name ----
test('usageStatus: Claude and a non-Claude account, same rules; claudeStatus keeps the old state names', () => {
  let db = core.applyOps(core.emptyDb(), [
    { op: 'upsert', c: 'providers', id: 'prov_anthropic', set: { name: 'Anthropic', kind: 'ai' } },
    { op: 'upsert', c: 'providers', id: 'prov_openai', set: { name: 'OpenAI', kind: 'ai' } },
    { op: 'upsert', c: 'accounts', id: 'acct_c', set: { providerId: 'prov_anthropic', platform: 'claude', handle: 'c' } },
    { op: 'upsert', c: 'accounts', id: 'acct_g', set: { providerId: 'prov_openai', platform: 'chatgpt', handle: 'g' } },
    { op: 'upsert', c: 'accounts', id: 'acct_n', set: { providerId: 'prov_openai', platform: 'chatgpt', handle: 'n' } },
    { op: 'upsert', c: 'usageObs', id: 'uo_c', set: { accountId: 'acct_c', observedAt: '2026-12-06T09:00:00+07:00', weekPct: 40, resetWeekday: 4, resetTime: '10:00' } },
    { op: 'upsert', c: 'usageObs', id: 'uo_g', set: { accountId: 'acct_g', observedAt: '2026-12-06T09:00:00+07:00', weekPct: 95, resetWeekday: 4, resetTime: '10:00' } },
  ], 't').db;
  const now = T('2026-12-07T08:00:00+07:00'), later = T('2026-12-08T12:00:00+07:00');
  const c = core.usageStatus(db, 'acct_c', now), g = core.usageStatus(db, 'acct_g', now);
  assert.equal(c.state, 'ready'); assert.equal(c.pct, 40);
  assert.equal(core.isoVN(c.resetAt), '2026-12-10T10:00:00+07:00');
  assert.equal(core.isoVN(c.observedAt), '2026-12-06T09:00:00+07:00');
  assert.equal(g.state, 'limit'); assert.equal(g.detail, 'limited');
  assert.equal(core.claudeStatus(db, 'acct_g', now).state, 'limited', 'the alias keeps the old name');
  const oldC = core.usageStatus(db, 'acct_c', later), oldG = core.usageStatus(db, 'acct_g', later);
  assert.equal(oldC.state, 'unknown', 'an old reading never says ready'); assert.equal(oldC.stale, true); assert.equal(oldC.pct, 40);
  assert.equal(oldG.state, 'limit', 'at the limit stays at the limit until the reset'); assert.equal(oldG.stale, true);
  db.settings.usageLowPct = 30;
  assert.equal(core.usageStatus(db, 'acct_c', now).state, 'low');
  const none = core.usageStatus(db, 'acct_n', now);
  assert.equal(none.state, 'unknown'); assert.equal(none.pct, null); assert.equal(none.resetAt, null);
  assert.equal(core.usageStatus(db, 'acct_c', T('2026-12-10T10:05:00+07:00')).state, 'unknown', 'past the reset: nothing is known until a new reading');
  assert.equal(core.usageStatus(db, 'acct_c', T('2026-12-10T10:05:00+07:00')).detail, 'likely_reset');
  assert.deepEqual(core.usageAccounts(db).map((a) => a.id), ['acct_c', 'acct_g']);
});

test('fitCount: keeps as many rows as fit under the target, drops from the end', async () => {
  const { fitCount } = await import('../ui/lib/layout.js');
  assert.equal(fitCount([50, 50, 50], 400, 500), 3, 'already short enough: keep all');
  assert.equal(fitCount([50, 50, 50], 400, 320), 1, '400 -> 350 -> 300: two rows dropped');
  assert.equal(fitCount([50, 50, 50], 400, 350), 2);
  assert.equal(fitCount([50, 50, 50], 400, 200), 0, 'even with no row the block is taller: none');
  assert.equal(fitCount([], 400, 300), 0);
  assert.equal(fitCount([60, 30, 30], 300, 240), 1, 'rows of different height: 300 -> 270 -> 240');
});

test('withWidth: the first column class (s1, s2, s3) of a finished block is swapped for the saved width', async () => {
  const { withWidth } = await import('../ui/lib/layout.js');
  assert.equal(withWidth('<section class="blk s2 cal">', 3), '<section class="blk s3 cal">');
  assert.equal(withWidth('<div class="kpi s1 red" data-x="s1">', 2), '<div class="kpi s2 red" data-x="s1">');
  assert.equal(withWidth('<section class="blk fs2 s1 ">', 3), '<section class="blk fs2 s3 ">', 'a class that only ends in s2 is not the column class');
  assert.equal(withWidth('<section class="blk s1">', 7), '<section class="blk s3">', 'a width out of range falls back to 3');
});
