import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import { translator } from '../src/i18n/cli.js';

const start = Date.UTC(2026, 0, 1), hour = 3600000, iso = ms => new Date(ms).toISOString();
const source = (i = 0) => ({ id: 'src_' + i, accountId: 'acct_' + i, adapter: 'codex', identity: 'local_' + i, on: true, linkedAt: iso(start) });
const win = (value, minutes = 300, reset = start + minutes * 60000) => ({
  key: minutes === 300 ? '5h' : minutes === 10080 ? 'week' : 'm' + minutes,
  unit: 'percent', value, minutes, resetsAt: reset === null ? null : iso(reset)
});
const reading = (at, windows, extra = {}) => ({
  v: 1, kind: 'usage', adapter: 'codex', identity: 'local_0', observedAt: iso(at), windows, allowed: true, ...extra
});
function fixture(n = 1) {
  const sources = Array.from({ length: n }, (_, i) => source(i));
  const ops = [{ op: 'upsert', c: 'providers', id: 'prov_ai', set: { name: 'Demo', kind: 'ai' } },
    ...sources.map(s => ({ op: 'upsert', c: 'accounts', id: s.accountId, set: { providerId: 'prov_ai', handle: 'private' } }))];
  let db = core.applyOps(core.emptyDb(), ops, 'test', start).db;
  for (const s of sources) db = core.applyOps(db, core.linkSourceOps(db, s), 'ui', start).db;
  assert.deepEqual(core.validate(db).errors, []);
  return db;
}
const plan = (db, rows, now = start, sourceId = 'src_0') => core.reconcile(db, rows, { now, sourceId });
const apply = (db, rows, now = start) => core.applyOps(db, plan(db, rows, now).ops, 'collector', now).db;
const status = (db, now = start) => core.usageStatus(db, 'acct_0', now);

test('readings and stored windows reject malformed data, secrets, extra fields and future clocks', () => {
  const db = fixture(), w = win(70), r = reading(start, [w]), before = core.serialize(db);
  const rows = [null, ...[{ v: 2 }, { kind: 'invoice' }, { adapter: 'other' }, { allowed: 0 }, { raw: 'private' },
    { identity: 'x@example.test' }, { observedAt: iso(start + 300001) }, { observedAt: '2026-02-30T00:00:00Z' },
    { observedAt: '2026-01-01' }, { windows: [w, w] }, { windows: [], allowed: null }].map(x => ({ ...r, ...x }))];
  for (const change of [{ unit: 'bytes' }, { value: -1 }, { value: 101 }, { value: '5' }, { value: NaN },
    { key: 'bad' }, { minutes: 0 }, { resetsAt: 'next' }, { model: 'folder/name' }, { raw: 'private' }]) {
    const windows = [{ ...w, ...change }];
    rows.push({ ...r, windows });
    const o = { id: 'uo_bad', accountId: 'acct_0', source: 'codex', observedAt: r.observedAt, windows };
    assert.equal(core.validate({ ...db, usageObs: [o] }).ok, false);
  }
  const p = plan(db, rows);
  assert.deepEqual(p.ops, []);
  assert.deepEqual(p.outcomes, rows.map(() => ({ code: 'invalid' })));
  assert.equal(plan(db, [reading(start + 300000, [w])]).outcomes[0].code, 'new');
  assert.equal(core.serialize(db), before);
  const stored = apply(db, [r]);
  assert.deepEqual(core.validate(stored).errors, []);
  assert.equal(stored.usageObs[0].weekPct, undefined);
  stored.usageObs[0].note = 'typed';
  assert.equal(core.validate(stored).ok, false);
});

test('only an active, unambiguous link with matching adapter and identity accepts a reading', () => {
  const db = fixture(2), r = reading(start, [win(25)]);
  const check = (d, row, code) => {
    const p = plan(d, [row]);
    assert.equal(p.outcomes[0].code, code);
    assert.deepEqual(p.ops, []);
  };
  check(db, { ...r, identity: null }, 'identity_changed');
  check(db, { ...r, identity: 'local_1' }, 'identity_changed');
  check(db, { ...r, adapter: 'claude-code' }, 'unknown_account');
  for (const x of [{ id: 'src_1' }, { accountId: 'acct_missing' }, { identity: 'local_1' }, { identity: 'a@example.test' },
    { id: 'C:/folder' }, { path: 'folder' }, { on: 1 }, { linkedAt: 'bad' }]) {
    const settings = { sources: [{ ...source(), ...x }, source(1)] };
    assert.equal(core.validate({ ...db, settings }).ok, false);
  }
  const update = ops => core.applyOps(db, ops, 'ui', start).db;
  const closed = update([{ op: 'upsert', c: 'accounts', id: 'acct_0', set: { status: 'closed' } }]);
  assert.equal(closed.settings.sources[0].on, false);
  check(closed, r, 'unknown_account');
  const undo = core.invertOps(db, [{ op: 'upsert', c: 'accounts', id: 'acct_0', set: { status: 'closed' } }]);
  assert.deepEqual(core.applyOps(closed, undo, 'ui').db.settings.sources, db.settings.sources);
  const deleted = update([{ op: 'delete', c: 'accounts', id: 'acct_0' }]);
  assert.equal(core.validate(deleted).ok, true);
  check(deleted, r, 'unknown_account');
  check(update(core.unlinkSourceOps(db, 'src_0')), r, 'unknown_account');
});

test('replay, conflict, out-of-order batches and independent partial windows', () => {
  const db = fixture(), now = start + hour, week = win(100, 10080);
  const a = reading(start, [week, win(20)]), b = reading(now, [win(30)]);
  const p = plan(db, [b, a, b], now);
  assert.deepEqual(p.outcomes.map(x => x.code), ['newer', 'new', 'duplicate']);
  const normal = apply(db, [a, b], now), reverse = apply(apply(db, [b], now), [a], now);
  assert.deepEqual(status(normal, now), status(reverse, now));
  assert.deepEqual(plan(normal, [a, b], now).ops, []);
  assert.deepEqual(plan(normal, [a, reading(now, [win(31)]), reading(start, [win(10)])], now).outcomes.map(x => x.code),
    ['stale', 'conflict', 'stale']);
  const st = status(normal, now);
  assert.equal(st.state, 'limit');
  assert.equal(st.source, 'codex');
  assert.equal(st.observedAt, start);
  assert.deepEqual(st.windows.map(w => [w.key, w.value, w.observedAt]), [['week', 100, start], ['5h', 30, now]]);
  assert.equal(status(normal, start + 6 * hour + 1).windows.find(w => w.key === '5h').stale, true);
  assert.equal(status(normal, start + 25 * hour).stale, true);
  normal.settings.usageStaleHours = 1;
  assert.equal(status(normal, start + 2 * hour).stale, true);
  const denied = apply(db, [reading(start, [win(10)], { allowed: false })]);
  assert.equal(status(denied).state, 'limit');
  assert.equal(status(denied, start + 5 * hour).detail, 'likely_reset');
  assert.equal(status(denied, start + 5 * hour).windows[0].expected, true);
  const alone = apply(normal, [reading(now + hour, [], { allowed: false })], now + hour);
  const blocked = status(alone, now + hour);
  assert.equal(blocked.state, 'limit');
  assert.equal(blocked.pct, null);
  assert.equal(blocked.observedAt, now + hour);
  assert.equal(blocked.windows.length, 2);
});

test('coalescing measures cumulative movement, state, time, and reset drift against storage', () => {
  const db = apply(fixture(), [reading(start, [win(70, 10080)])]);
  const count = (v, drift = 0, time = hour, allowed = true) => {
    const w = win(v, 10080, start + 7 * core.DAY + drift);
    return plan(db, [reading(start + time, [w], { allowed })], start + time).ops.length;
  };
  assert.equal(count(74, 120000), 0);
  assert.equal(count(70, 120001), 1);
  assert.equal(count(65), 1);
  assert.equal(count(70, 0, 6 * hour), 1);
  assert.equal(count(70, 0, hour, false), 1);
  db.settings.usageLowPct = 71;
  assert.equal(count(71), 1);
});

test('legacy weekly records remain readable, even with a bad old percentage', () => {
  const db = fixture();
  const o = { id: 'uo_old', accountId: 'acct_0', observedAt: iso(start), weekPct: -5, resetWeekday: 6 };
  db.usageObs.push(o);
  const v = core.validate(core.migrate(db));
  assert.ok(v.ok && v.warnings.some(w => w.code === 'bad_week_pct'));
  assert.equal(status(db).state, 'unknown');
  const trial = core.applyOps(db, [{ op: 'upsert', c: 'usageObs', id: o.id, set: { weekPct: 110 } }], 'ui');
  assert.equal(core.validate(trial.db).errors[0].code, 'bad_week_pct');
  o.weekPct = 85;
  const after = apply(db, [reading(start + hour, [win(8)])], start + hour);
  assert.equal(status(after, start + hour).pct, 85);
  assert.equal(status(after, start + hour).source, 'manual');
  assert.equal(core.migrate(JSON.parse(core.serialize(after))).meta.schemaVersion, 2);
});

test('retention keeps recent samples, the last per older day and all manual records', () => {
  const db = fixture(), now = start + 500 * core.DAY;
  for (const [id, days, offset, adapter] of [
    ['first', 4, 0], ['second', 4, hour], ['recent', 3, 0], ['later', 3, hour],
    ['expired', 401, 0], ['boundary', 400, 0], ['typed', 499, 0, 'manual']
  ]) db.usageObs.push({ id: 'uo_' + id, accountId: 'acct_0', observedAt: iso(now - days * core.DAY + offset),
    windows: [win(10)], source: adapter || 'codex' });
  const r = reading(now, [win(40, 300, now + 5 * hour)]);
  const p = plan(db, [r], now);
  assert.deepEqual(p.ops.filter(o => o.op === 'delete').map(o => o.id), ['uo_first', 'uo_expired']);
  const after = apply(db, [r], now);
  assert.equal(core.validate(after).ok, true);
  assert.deepEqual(plan(after, [r], now).ops, []);
  const archive = [reading(start, [win(30, 10080)]), reading(start + hour, [win(20)])];
  const later = start + 20 * core.DAY;
  const compacted = apply(fixture(), archive, later);
  assert.equal(compacted.usageObs.length, 2, 'the weekly number is in no later reading, so it stays');
  assert.deepEqual(status(compacted, later).windows.map(w => [w.key, w.value]).sort(), [['5h', 20], ['week', 30]]);
  assert.deepEqual(plan(compacted, archive, later).ops, []);
  const whole = apply(fixture(), [archive[0], reading(start + hour, [win(20), win(31, 10080)])], later);
  assert.equal(whole.usageObs.length, 1);
});

test('an unchanged short window is stored again once the old reading is no longer current', () => {
  const r = at => reading(at, [win(40, 300, null)]);
  let db = apply(fixture(), [r(start)]);
  assert.equal(plan(db, [r(start + 4 * hour)], start + 4 * hour).ops.length, 0);
  const now = start + 5.25 * hour;
  db = apply(db, [r(now)], now);
  assert.equal(status(db, now).stale, undefined);
  db.settings.usageStaleHours = 1;
  const week = at => reading(at, [win(40, 10080, null)]);
  db = apply(db, [week(now)], now);
  assert.equal(plan(db, [week(now + 2 * hour)], now + 2 * hour).ops.length, 1);
});

test('typed entries of older versions keep any source text', () => {
  for (const label of ['screenshot', 'codex']) {
    const db = fixture();
    db.usageObs.push({ id: 'uo_old', accountId: 'acct_0', observedAt: iso(start), weekPct: 40, resetWeekday: 6, source: label });
    assert.deepEqual(core.validate(db).errors, [], label);
    assert.equal(status(db).source, 'manual');
    assert.equal(core.applyOps(db, [{ op: 'setting', key: 'lang', value: 'vi' }], 'ui').db.usageObs[0].source, label);
  }
  assert.equal(plan(fixture(), [reading(start, [win(5)], { adapter: 'screenshot' })]).outcomes[0].code, 'invalid');
});

test('one limit reminder while the reset drifts in small steps, and the weekly reset of every model is announced', () => {
  const now = start + 3 * hour, end = start + 7 * core.DAY, db = fixture();
  const key = (at) => core.dueReminders(db, at).filter(e => e.kind === 'usage_limit').map(e => e.key);
  const seen = new Set();
  [91, 96, 100].forEach((value, i) => {
    db.usageObs.push({ id: 'uo_' + i, accountId: 'acct_0', observedAt: iso(start + i * hour), source: 'codex', allowed: true, windows: [win(value, 10080, end + i * 90000)] });
    key(now).forEach(k => seen.add(k));
  });
  assert.equal(seen.size, 1);
  db.usageObs.push({ id: 'uo_next', accountId: 'acct_0', observedAt: iso(end + hour), source: 'codex', allowed: true, windows: [win(95, 10080, end + 7 * core.DAY)] });
  key(end + 2 * hour).forEach(k => seen.add(k));
  assert.equal(seen.size, 2, 'a new cycle is a new reminder');
  const other = fixture();
  other.usageObs.push({ id: 'uo_x', accountId: 'acct_0', observedAt: iso(start), source: 'codex', allowed: true,
    windows: [{ ...win(30, 10080, start + hour), key: 'extra:week' }, win(30, 300, start + 2 * hour)] });
  assert.deepEqual(core.dueReminders(other, now).map(e => e.at), [start + hour]);
});

test('a window without a length is kept', () => {
  const r = reading(start, [{ key: 'extra:mnull', unit: 'percent', value: 5, minutes: null, resetsAt: null }]);
  const db = apply(fixture(), [r]);
  assert.deepEqual(core.validate(db).errors, []);
  assert.equal(status(db).windows[0].value, 5);
});

test('30 days of 15-minute readings for six accounts, four rising windows with resets', t => {
  let db = fixture(6), writes = 0;
  const bytes = () => Buffer.byteLength(core.serialize(db));
  const baseline = bytes(), audit = db.audit;
  for (let step = 0; step < 30 * 96; step++) {
    const now = start + step * 15 * 60000;
    const windows = [300, 1440, 10080, 10080].map((minutes, j) => {
      const ticks = minutes / 15, elapsed = step % ticks;
      const w = win(Math.floor(elapsed * [18, 38, 98, 80][j] / ticks), minutes, now + (ticks - elapsed) * 15 * 60000);
      return j === 3 ? { ...w, key: 'extra:week', model: 'small' } : w;
    });
    const ops = new Map();
    for (const s of db.settings.sources) {
      const r = reading(now, windows, { identity: s.identity });
      const p = plan(db, [r], now, s.id);
      assert.ok(['new', 'newer', 'duplicate'].includes(p.outcomes[0].code));
      // Each plan includes workspace retention. A shared delete is applied once.
      for (const op of p.ops) ops.set(op.id, op);
    }
    if (ops.size) {
      db = core.applyOps(db, [...ops.values()], 'collector', now).db;
      writes++;
    }
  }
  t.diagnostic('usage records=' + db.usageObs.length + ', serialized growth=' + (bytes() - baseline) + ' bytes, batch writes=' + writes);
  assert.ok(writes > 0 && writes < 30 * 96);
  assert.equal(db.meta.revision, writes + 7);
  assert.deepEqual(db.audit.slice(0, audit.length), audit);
  assert.equal(db.audit.length, audit.length + 200);
  assert.ok(db.audit.slice(audit.length).every(e => e.by === 'collector' && !('before' in e) && !('after' in e)));
  assert.deepEqual(core.validate(JSON.parse(core.serialize(db))).errors, []);
});

test('thresholds and resets are private, provider-independent and keyed once per reset cycle', () => {
  const db = fixture(), now = start + hour, at = start + 5 * hour;
  const pair = pct => [win(pct), { ...win(pct), key: 'extra:5h', model: 'small' }];
  const low = apply(db, [reading(start, pair(89))]);
  assert.deepEqual(core.dueReminders(low, start), []);
  const high = apply(low, [reading(now, pair(90))], now);
  const events = core.dueReminders(high, now);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, 'usage_limit');
  assert.equal(core.dueReminders(high, now + hour)[0].key, events[0].key);
  const drift = apply(high, [reading(now + hour, [win(98, 300, at + 60000)])], now + hour);
  assert.deepEqual(core.dueReminders(drift, now + hour).map(e => e.key), [events[0].key]);
  const unknown = apply(db, [reading(now, [win(99, 300, null)])], now);
  assert.equal(core.dueReminders(unknown, now)[0].kind, 'usage_limit');
  const resets = core.dueReminders(high, at);
  assert.deepEqual(core.dueReminders(low, at), [], 'a short window that never ran out resets in silence');
  assert.deepEqual(resets, [{ key: 'reset:acct_0:' + at, kind: 'reset', at }]);
  const payload = e => core.reminderPayload(e, translator('en'), 'en');
  assert.match(payload(resets[0]).title, /due to reset/);
  assert.match(payload(events[0]).title, /90%/);
  for (const e of [...events, ...resets]) {
    assert.ok(!Object.hasOwn(e, 'name'));
    assert.doesNotMatch(JSON.stringify(payload(e)), /private|acct_0|local_0/);
  }
});

test('F12 unidentified links reject newly identified readings', () => {
  const db = fixture();
  db.settings.sources[0].identity = null;
  const p = plan(db, [reading(start, [win(25)])]);
  assert.equal(p.outcomes[0].code, 'identity_changed');
  assert.deepEqual(p.ops, []);
});

test('live samples and partial freshness', () => {
  const db = apply(fixture(), [reading(start, [win(40), win(20, 10080)])]);
  const live = [{ accountId: 'acct_0', observedAt: iso(start + hour), source: 'codex', windows: [win(44)], allowed: true }];
  assert.equal(core.usageStatus(db, 'acct_0', start + hour, live).pct, 44);
  assert.equal(status(db, start + 5 * hour).state, 'unknown');
  const updated = apply(db, [reading(start + 6 * hour, [win(22, 10080)])], start + 6 * hour);
  assert.equal(status(updated, start + 6 * hour).state, 'ready');
});

test('a lone unidentified account asks when its known weekly reset disagrees', () => {
  const db = apply(fixture(), [reading(start, [win(20, 10080)])]);
  db.settings.sources[0].identity = null;
  const row = reading(start + hour, [win(23, 10080, start + 7 * core.DAY + hour)], { identity: null });
  assert.deepEqual(plan(db, [row], start + hour).outcomes, [{ code: 'account_unsure', accountIds: ['acct_0'] }]);
  const assigned = core.reconcile(db, [row], { now: start + hour, sourceId: 'src_0', assignedAccountId: 'acct_0' });
  assert.equal(assigned.ops[0].set.accountId, 'acct_0');
});

test('a newer empty update cannot resurrect a retired window', () => {
  const db = apply(fixture(), [reading(start, [win(45), win(20, 10080)])]);
  const later = start + 6 * hour;
  const updated = apply(db, [reading(later, [win(21, 10080)])], later);
  const allowed = apply(updated, [reading(later + 6 * hour, [], { allowed: true })], later + 6 * hour);
  assert.equal(status(allowed, later + 6 * hour).state, 'ready');
});

test('a coalesced reset shift changes reminder eligibility immediately', () => {
  const reset = start + 5 * hour;
  const db = apply(fixture(), [reading(start, [win(95)])]);
  const newer = reading(start + hour, [win(96, 300, reset + 60000)]);
  assert.deepEqual(plan(db, [newer], start + hour).ops, []);
  const live = [{ accountId: 'acct_0', source: 'codex', observedAt: newer.observedAt,
    windows: newer.windows, allowed: true }];
  assert.deepEqual(core.dueReminders(db, reset, live).map(x => x.kind), ['usage_limit']);
  assert.equal(core.dueReminders(db, reset + 60000, live)[0].at, reset + 60000);
});
