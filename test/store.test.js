// Store and CLI safety: lock ownership, backup rotation, wrong-type collections, export destinations.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureWorkspace, applyAndWrite, listBackups, backupInfo, backupsToKeep, restoreBackup, wipeData, readDb, acquireLock, releaseLock, paths, migrateLegacy, KEEP_BACKUPS, KEEP_DAYS, KEEP_WEEKS } from '../src/server/store.js';
import { core } from '../src/core/index.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-store-')); ensureWorkspace(d); return d; }
const upsert = (id, name) => [{ op: 'upsert', c: 'providers', id, set: { name, kind: 'saas' } }];
const deadPid = () => spawnSync(process.execPath, ['-e', '0']).pid;
const age = (file, ms) => { const t = new Date(Date.now() - ms); fs.utimesSync(file, t, t); };

test('only collector writes consisting entirely of usage changes skip backups', t => {
  const dir = tmpDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  applyAndWrite(dir, [...upsert('prov_ai', 'Demo'),
    { op: 'upsert', c: 'accounts', id: 'acct_demo', set: { providerId: 'prov_ai' } }], 'ui');
  const before = listBackups(dir);
  const usage = value => ({ op: 'upsert', c: 'usageObs', id: 'uo_demo', set: {
    accountId: 'acct_demo', observedAt: '2026-01-01T00:00:00Z', source: 'codex',
    windows: [{ key: '5h', unit: 'percent', value, minutes: 300, resetsAt: null }]
  } });
  const saved = applyAndWrite(dir, [usage(20)], 'collector');
  assert.deepEqual(listBackups(dir), before);
  assert.equal(saved.db.audit.at(-1).after, undefined);
  const mixed = applyAndWrite(dir, [usage(30), ...upsert('prov_ai', 'Updated')], 'collector');
  assert.equal(listBackups(dir).length, before.length + 1);
  assert.equal(mixed.db.audit.at(-1).after.name, 'Updated');
  const ordinary = applyAndWrite(dir, [{ ...usage(40), by: 'collector' }], 'ui');
  assert.equal(ordinary.db.audit.at(-1).by, 'ui');
  assert.equal(ordinary.db.audit.at(-1).before.windows[0].value, 30);
  assert.equal(listBackups(dir).length, before.length + 2);
  assert.throws(() => applyAndWrite(dir, [{ op: 'upsert', c: 'usageObs', id: 'uo_bad',
    set: { accountId: 'acct_demo', observedAt: '2026-01-01T00:00:00Z', weekPct: 101 } }], 'ui'),
    e => e.code === 'invalid' && e.errors[0].code === 'bad_week_pct');
});

test('migrate keeps a wrong-type collection and validate rejects it', () => {
  const raw = core.emptyDb(); raw.accounts = { not: 'an array' }; raw.emails = null;
  const db = core.migrate(raw);
  assert.deepEqual(db.accounts, { not: 'an array' });
  assert.equal(db.emails, null);
  assert.equal(Array.isArray(db.domains), true);
  const v = core.validate(db);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.code === 'not_array' && e.at === 'accounts'));
  assert.ok(v.errors.some((e) => e.code === 'not_array' && e.at === 'emails'));
});

test('a file with a wrong-type collection is refused and left untouched', () => {
  const dir = tmpDir(), p = paths(dir);
  const raw = JSON.parse(fs.readFileSync(p.data, 'utf8')); raw.accounts = { x: 1 };
  const text = JSON.stringify(raw); fs.writeFileSync(p.data, text);
  assert.throws(() => applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0), (e) => e.code === 'invalid' && /accounts/.test(e.message));
  assert.equal(fs.readFileSync(p.data, 'utf8'), text);
  assert.equal(listBackups(dir).length, 0);
});

test('lock: a live owner is never taken over, a dead owner is, and release only removes our own lock', () => {
  const dir = tmpDir(), lock = paths(dir).lock;
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: 'other' })); age(lock, 120000);
  assert.throws(() => acquireLock(lock), (e) => e.code === 'locked'); // old, but the owner is alive
  fs.writeFileSync(lock, JSON.stringify({ pid: deadPid(), token: 'gone' })); // dead owner, still fresh
  assert.throws(() => acquireLock(lock), (e) => e.code === 'locked');
  age(lock, 120000); // dead owner and old
  const token = acquireLock(lock);
  assert.equal(JSON.parse(fs.readFileSync(lock, 'utf8')).token, token);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: 'someone-else' })); // our lock was taken over
  releaseLock(lock, token);
  assert.equal(fs.existsSync(lock), true);
  releaseLock(lock, 'someone-else');
  assert.equal(fs.existsSync(lock), false);
});

test('a write releases its lock and leaves no temp file', () => {
  const dir = tmpDir(), p = paths(dir);
  applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0);
  assert.equal(fs.existsSync(p.lock), false);
  assert.deepEqual(fs.readdirSync(path.dirname(p.data)).sort(), ['stacktally.json']);
});

function runCli(dir, args) { return spawnSync(process.execPath, [CLI, ...args, '--data', dir], { encoding: 'utf8' }); }

function runCliAsync(dir, args) {
  return new Promise((resolve) => { const c = spawn(process.execPath, [CLI, ...args, '--data', dir]); let out = '', err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (status) => resolve({ status, stdout: out, stderr: err })); });
}
const stampOf = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };
const bname = (d, rev) => `stacktally.${stampOf(d)}.r${rev}.json`;

test('backups: only generated names count; they sort by time, not by revision number', () => {
  const dir = tmpDir(), b = paths(dir).backups;
  const mine = (day, rev) => `stacktally.202601${day}-000000.r${rev}.json`;
  [[3, 9], [1, 100], [2, 10], [4, 2]].forEach(([d, r]) => fs.writeFileSync(path.join(b, mine('0' + d, r)), '{}'));
  ['acc.manual.json', 'acc.20260101-000000.r5.json.bak', 'acc.notes.r7.json'].forEach((f) => fs.writeFileSync(path.join(b, f), 'keep me'));
  assert.deepEqual(listBackups(dir), [mine('01', 100), mine('02', 10), mine('03', 9), mine('04', 2)]);
  const info = backupInfo(dir);
  assert.deepEqual(info.map((x) => x.revision), [100, 10, 9, 2]);
  assert.equal(info[0].at, new Date(2026, 0, 1, 0, 0, 0).getTime());
  for (const f of ['acc.manual.json', 'acc.20260101-000000.r5.json.bak', 'acc.notes.r7.json']) assert.equal(fs.readFileSync(path.join(b, f), 'utf8'), 'keep me');
});

test('backup rotation: the newest 30, the newest of each of the last 14 days, the newest of each of the last 8 weeks', () => {
  const now = new Date(2026, 11, 7, 12, 0, 0).getTime(), DAY = 86400000;
  const list = [];
  for (let ago = 119; ago >= 0; ago--) for (const h of [8, 12, 18]) {
    const at = new Date(2026, 11, 7 - ago, h, 0, 0).getTime();
    if (at <= now) list.push({ file: bname(new Date(at), 500 - ago), at, revision: 500 - ago, bytes: 1 });
  }
  list.sort((x, y) => x.at - y.at);
  const keep = backupsToKeep(list, now), kept = list.filter((x) => keep.has(x.file));
  for (const x of list.slice(-KEEP_BACKUPS)) assert.ok(keep.has(x.file), 'the newest ' + KEEP_BACKUPS);
  const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  for (let ago = 0; ago < KEEP_DAYS; ago++) {
    const key = dayOf(new Date(2026, 11, 7 - ago, 12).getTime()), ofDay = list.filter((x) => dayOf(x.at) === key);
    assert.ok(keep.has(ofDay[ofDay.length - 1].file), 'the last write of day -' + ago);
  }
  // one per calendar week for 8 weeks (this week and the 7 before it)
  const weekOf = (ms) => Math.floor((Math.floor(Date.UTC(new Date(ms).getFullYear(), new Date(ms).getMonth(), new Date(ms).getDate()) / DAY) + 3) / 7);
  const thisWeek = weekOf(now);
  for (let w = 0; w < KEEP_WEEKS; w++) assert.ok(kept.some((x) => weekOf(x.at) === thisWeek - w), 'week -' + w);
  assert.ok(!kept.some((x) => weekOf(x.at) <= thisWeek - KEEP_WEEKS), 'nothing from before the 8 weeks');
  assert.ok(kept.length <= KEEP_BACKUPS + KEEP_DAYS + KEEP_WEEKS, 'at most ' + kept.length);
  assert.ok(kept.length > KEEP_BACKUPS, 'the day and week tiers add to the newest 30');
});

test('backup rotation: 33 writes keep the newest 30 copies', () => {
  const dir = tmpDir();
  for (let i = 0; i < KEEP_BACKUPS + 3; i++) applyAndWrite(dir, upsert('prov_a', 'N' + i), 'test', i);
  assert.equal(listBackups(dir).length, KEEP_BACKUPS);
  assert.ok(listBackups(dir).some((f) => f.endsWith(`.r${KEEP_BACKUPS + 2}.json`)), 'the newest copy is there');
  assert.ok(!listBackups(dir).some((f) => f.endsWith('.r0.json')), 'the oldest is gone');
});

test('backup rotation: after a restore to an older revision, the backups of the new writes are kept', () => {
  const dir = tmpDir(), p = paths(dir), b = p.backups;
  // 35 copies from a long timeline (revisions 100..134), made in the last hour
  const t0 = Date.now() - 3600000;
  for (let i = 0; i < 35; i++) fs.writeFileSync(path.join(b, bname(new Date(t0 + i * 60000), 100 + i)), '{}');
  // the current file goes back to revision 3: the revision numbers of the new writes are all lower than the old copies
  const older = core.emptyDb(); older.meta.revision = 3; older.providers.push({ id: 'prov_old', name: 'Old', kind: 'saas' });
  fs.writeFileSync(p.data, core.serialize(older));
  for (let i = 0; i < 5; i++) applyAndWrite(dir, upsert('prov_n' + i, 'New' + i), 'test', 3 + i);
  const left = listBackups(dir);
  for (let rev = 3; rev < 8; rev++) assert.ok(left.some((f) => f.endsWith(`.r${rev}.json`)), 'the copy of revision ' + rev + ' is kept');
  assert.ok(left.length < 40, 'the oldest copies of the long timeline went instead');
});

const sampleWorkspace = () => {
  const dir = tmpDir();
  applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0);
  applyAndWrite(dir, upsert('prov_b', 'B'), 'test', 1);
  applyAndWrite(dir, upsert('prov_c', 'C'), 'test', 2);
  return dir;
};
const names = (dir) => JSON.parse(fs.readFileSync(paths(dir).data, 'utf8')).providers.map((x) => x.id);

test('restore: a backup goes back as the data file; the current file is saved first; the revision keeps going up', () => {
  const dir = sampleWorkspace(), p = paths(dir), before = fs.readFileSync(p.data, 'utf8');
  const target = listBackups(dir).find((f) => f.endsWith('.r1.json')); // the file as it was at revision 1: only prov_a
  const r = restoreBackup(dir, target);
  assert.equal(r.revision, 1); assert.equal(r.newRevision, 4);
  assert.deepEqual(names(dir), ['prov_a']);
  const now = JSON.parse(fs.readFileSync(p.data, 'utf8'));
  assert.equal(now.meta.revision, 4); assert.equal(now.meta.updatedBy, 'restore');
  const last = now.audit[now.audit.length - 1];
  assert.equal(last.op, 'restore'); assert.equal(last.ref, target); assert.equal(last.id, 'au_4_1');
  assert.equal(core.validate(core.migrate(now)).ok, true);
  assert.equal(fs.readFileSync(path.join(p.backups, r.saved), 'utf8'), before, 'the file you had is saved byte for byte');
  assert.match(r.saved, /\.r3\.json$/);
  assert.equal(fs.existsSync(p.lock), false, 'the lock is released');
  assert.deepEqual(fs.readdirSync(path.dirname(p.data)).sort(), ['stacktally.json']);
  // the next write continues from revision 4 and backs up the restored file
  const w = applyAndWrite(dir, upsert('prov_z', 'Z'), 'test', 4);
  assert.equal(w.db.meta.revision, 5);
});

test('restore latest picks the newest valid backup and skips a broken one; a dry run changes nothing', () => {
  const dir = sampleWorkspace(), p = paths(dir), before = fs.readFileSync(p.data, 'utf8');
  const newest = listBackups(dir).at(-1);
  fs.writeFileSync(path.join(p.backups, bname(new Date(Date.now() + 5000), 99)), '{ not json');
  const dry = restoreBackup(dir, 'latest', { dry: true });
  assert.equal(dry.name, newest); assert.equal(dry.dry, true);
  assert.equal(fs.readFileSync(p.data, 'utf8'), before); assert.equal(listBackups(dir).length, 4);
  const r = restoreBackup(dir, 'latest');
  assert.equal(r.name, newest); assert.deepEqual(names(dir), ['prov_a', 'prov_b']);
  assert.throws(() => restoreBackup(tmpDir(), 'latest'), (e) => e.code === 'restore_none');
});

test('restore refuses a backup that is damaged, invalid, from a newer version or missing, and changes nothing', () => {
  const dir = sampleWorkspace(), p = paths(dir), before = fs.readFileSync(p.data, 'utf8'), n = listBackups(dir).length;
  const put = (name, text) => { fs.writeFileSync(path.join(p.backups, name), text); return name; };
  const secret = JSON.parse(before); secret.providers[0].note = 'card 4111 1111 1111 1111';
  const newer = JSON.parse(before); newer.meta.schemaVersion = core.SCHEMA_VERSION + 1;
  const cases = [[put('stacktally.20200101-000000.r1.json', '{ not json'), 'restore_invalid'], [put('stacktally.20200101-000001.r1.json', JSON.stringify(secret)), 'restore_invalid'],
    [put('stacktally.20200101-000002.r1.json', JSON.stringify(newer)), 'newer_schema'], ['stacktally.19990101-000000.r1.json', 'restore_missing']];
  for (const [file, code] of cases) assert.throws(() => restoreBackup(dir, file), (e) => e.code === code, file);
  assert.equal(fs.readFileSync(p.data, 'utf8'), before);
  assert.equal(listBackups(dir).length, n + 3, 'no copy of the current file was made');
});

test('restore works when the current file is damaged, and takes a path outside backups/', () => {
  const dir = sampleWorkspace(), p = paths(dir), outside = path.join(os.tmpdir(), `st-outside-${process.pid}.json`);
  fs.copyFileSync(path.join(p.backups, listBackups(dir).find((f) => f.endsWith('.r2.json'))), outside);
  fs.writeFileSync(p.data, '{ broken');
  try {
    const r = restoreBackup(dir, outside);
    assert.deepEqual(names(dir), ['prov_a', 'prov_b']); assert.equal(r.revision, 2);
    assert.equal(fs.readFileSync(path.join(p.backups, r.saved), 'utf8'), '{ broken', 'the damaged file is kept too');
  } finally { fs.rmSync(outside, { force: true }); }
});

test('cli: backups lists date, revision and size; restore checks first and refuses while the server runs', async () => {
  const dir = sampleWorkspace(), p = paths(dir);
  const list = runCli(dir, ['backups', '--json']);
  assert.equal(list.status, 0, list.stderr);
  const rows = JSON.parse(list.stdout);
  assert.deepEqual(rows.map((x) => x.revision), [0, 1, 2]);
  assert.match(rows[0].date, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/); assert.ok(rows[0].bytes > 0); assert.match(rows[0].file, /^stacktally\./);
  assert.match(runCli(dir, ['backups']).stdout, /r2 .*KB  stacktally\.\d{8}-\d{6}\.r2\.json/);
  assert.notEqual(runCli(dir, ['restore']).status, 0);
  const dry = runCli(dir, ['restore', 'latest', '--dry']);
  assert.equal(dry.status, 0, dry.stderr); assert.match(dry.stdout, /Dry run/); assert.deepEqual(names(dir), ['prov_a', 'prov_b', 'prov_c']);
  const { createServer } = await import('../src/server/server.js');
  const srv = createServer(dir); await srv.start(0);
  try {
    const refused = await runCliAsync(dir, ['restore', 'latest']); // async: the server runs in this process
    assert.equal(refused.status, 1); assert.match(refused.stderr, /stacktally stop/); assert.deepEqual(names(dir), ['prov_a', 'prov_b', 'prov_c']);
    assert.equal((await runCliAsync(dir, ['restore', 'latest', '--dry'])).status, 0, 'a dry run only reads');
  } finally { await new Promise((r) => srv.close(r)); }
  const done = runCli(dir, ['restore', 'latest']);
  assert.equal(done.status, 0, done.stderr); assert.match(done.stdout, /Restored stacktally\..*as revision 4/); assert.deepEqual(names(dir), ['prov_a', 'prov_b']);
  assert.equal(runCli(dir, ['validate']).status, 0);
  // a damaged data file: validate fails, restore still works
  fs.writeFileSync(p.data, '{ broken');
  assert.equal(runCli(dir, ['validate']).status, 1);
  assert.equal(runCli(dir, ['restore', 'latest']).status, 0);
  assert.equal(runCli(dir, ['validate']).status, 0);
});

test('cli: restore speaks Vietnamese when the workspace language is vi', () => {
  const dir = sampleWorkspace(), p = paths(dir);
  applyAndWrite(dir, [{ op: 'setting', key: 'lang', value: 'vi' }], 'test', 3);
  assert.match(runCli(dir, ['restore', 'latest', '--dry']).stdout, /Chạy thử/);
  assert.match(runCli(dir, ['restore', 'nope.json']).stderr, /Không có file sao lưu/);
  assert.equal(fs.existsSync(p.data), true);
});

test('a data file from a newer stacktally is refused everywhere and never written', () => {
  const dir = tmpDir(), p = paths(dir);
  const raw = JSON.parse(fs.readFileSync(p.data, 'utf8')); raw.meta.schemaVersion = core.SCHEMA_VERSION + 1; raw.futureThings = [{ id: 'x' }];
  const text = JSON.stringify(raw); fs.writeFileSync(p.data, text);
  assert.throws(() => applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0), (e) => e.code === 'newer_schema' && /newer stacktally/.test(e.message));
  assert.throws(() => readDb(dir), (e) => e.code === 'newer_schema');
  assert.equal(fs.readFileSync(p.data, 'utf8'), text); assert.equal(listBackups(dir).length, 0);
  const r = runCli(dir, ['validate']);
  assert.equal(r.status, 1); assert.match(r.stderr, /made by a newer stacktally.*Update stacktally/);
  assert.equal(runCli(dir, ['apply', path.join(dir, 'none.json')]).status, 1);
  raw.settings.lang = 'vi'; fs.writeFileSync(p.data, JSON.stringify(raw));
  assert.match(runCli(dir, ['validate']).stderr, /bản stacktally mới hơn/);
  for (const v of [0, -1, 2.5, '2']) { raw.meta.schemaVersion = v; fs.writeFileSync(p.data, JSON.stringify(raw)); assert.throws(() => applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0), (e) => e.code === 'bad_schema_version', String(v)); }
  assert.equal(listBackups(dir).length, 0);
});

test('keys this version does not know survive a write, a restore and a second write', () => {
  const dir = tmpDir(), p = paths(dir);
  const raw = JSON.parse(fs.readFileSync(p.data, 'utf8')); raw.futureThings = [{ id: 'x', n: 1 }]; raw.futureNote = 'kept'; fs.writeFileSync(p.data, JSON.stringify(raw));
  applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0);
  const kept = () => { const j = JSON.parse(fs.readFileSync(p.data, 'utf8')); return [j.futureThings, j.futureNote]; };
  assert.deepEqual(kept(), [[{ id: 'x', n: 1 }], 'kept']);
  restoreBackup(dir, 'latest');
  assert.deepEqual(kept(), [[{ id: 'x', n: 1 }], 'kept']);
  applyAndWrite(dir, upsert('prov_b', 'B'), 'test', 2);
  assert.deepEqual(kept(), [[{ id: 'x', n: 1 }], 'kept']);
});

test('export: refuses the data and backups folders, refuses an existing file, writes a new one', () => {
  const dir = tmpDir(), p = paths(dir), before = fs.readFileSync(p.data, 'utf8');
  let r = runCli(dir, ['export', 'subscriptions', '--out', p.data]);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /data folder/);
  assert.equal(fs.readFileSync(p.data, 'utf8'), before);
  r = runCli(dir, ['export', 'subscriptions', '--out', path.join(p.backups, 'x.csv')]);
  assert.notEqual(r.status, 0); assert.equal(fs.existsSync(path.join(p.backups, 'x.csv')), false);
  r = runCli(dir, ['export', 'subscriptions', '--out', path.join(path.dirname(p.data), 'sub', '..', 'stacktally.json')]);
  assert.notEqual(r.status, 0); assert.equal(fs.readFileSync(p.data, 'utf8'), before);
  const out = path.join(dir, 'exports', 'subs.csv');
  r = runCli(dir, ['export', 'subscriptions', '--out', out]);
  assert.equal(r.status, 0, r.stderr); assert.equal(fs.existsSync(out), true);
  fs.writeFileSync(out, 'precious');
  r = runCli(dir, ['export', 'subscriptions', '--out', out]);
  assert.notEqual(r.status, 0); assert.match(r.stderr, /not overwriting/);
  assert.equal(fs.readFileSync(out, 'utf8'), 'precious');
});

test('cli validate reports a wrong-type collection instead of crashing', () => {
  const dir = tmpDir(), p = paths(dir);
  const raw = JSON.parse(fs.readFileSync(p.data, 'utf8')); raw.accounts = {}; raw.emails = null;
  fs.writeFileSync(p.data, JSON.stringify(raw));
  const r = runCli(dir, ['validate']);
  assert.equal(r.status, 1); assert.match(r.stderr, /accounts is not an array/); assert.match(r.stderr, /emails is not an array/);
});

// ---- the data file was called acc.json before 0.1.0 was published ----
const oldWorkspace = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-old-')); const p = paths(d); fs.mkdirSync(path.dirname(p.data), { recursive: true }); return { d, p }; };
const oldDb = () => { const db = core.emptyDb(); db.meta.revision = 7; db.providers.push({ id: 'prov_old', name: 'Old', kind: 'saas' }); return JSON.stringify(db); };

test('migration: only acc.json -> copied to backups/, renamed to stacktally.json, one line logged', () => {
  const { d, p } = oldWorkspace(), text = oldDb(); fs.writeFileSync(p.legacy, text);
  const lines = [];
  assert.equal(migrateLegacy(d, (m) => lines.push(m)), true);
  assert.equal(fs.existsSync(p.legacy), false);
  assert.equal(fs.readFileSync(p.data, 'utf8'), text);
  const b = fs.readdirSync(p.backups);
  assert.equal(b.length, 1); assert.match(b[0], /^stacktally\.\d{8}-\d{6}\.r7\.json$/);
  assert.equal(fs.readFileSync(path.join(p.backups, b[0]), 'utf8'), text);
  assert.equal(lines.length, 1); assert.match(lines[0], /acc\.json to data\/stacktally\.json/);
  assert.equal(fs.existsSync(p.lock), false, 'the lock is released');
  assert.equal(migrateLegacy(d, (m) => lines.push(m)), false); assert.equal(lines.length, 1, 'a second call does nothing');
});

test('migration: both files exist -> refuse with a clear error and touch nothing', () => {
  const { d, p } = oldWorkspace(); fs.writeFileSync(p.legacy, oldDb()); fs.writeFileSync(p.data, JSON.stringify(core.emptyDb()));
  const before = [fs.readFileSync(p.legacy, 'utf8'), fs.readFileSync(p.data, 'utf8')];
  assert.throws(() => migrateLegacy(d), /Both data\/acc\.json and data\/stacktally\.json exist/);
  assert.throws(() => ensureWorkspace(d), /Nothing was changed/);
  assert.deepEqual([fs.readFileSync(p.legacy, 'utf8'), fs.readFileSync(p.data, 'utf8')], before);
  assert.equal(fs.existsSync(p.backups), false, 'no backup folder was created');
  const r = spawnSync(process.execPath, [CLI, 'validate', '--data', d], { encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /Both data\/acc\.json/);
});

test('migration: a normal workspace (only stacktally.json) is left alone and writes make stacktally.* backups', () => {
  const dir = tmpDir(), p = paths(dir);
  assert.equal(migrateLegacy(dir, () => assert.fail('must not log')), false);
  applyAndWrite(dir, upsert('prov_a', 'A'), 'test', 0);
  assert.deepEqual(fs.readdirSync(p.backups).map((f) => f.split('.')[0]), ['stacktally']);
  assert.equal(fs.existsSync(p.legacy), false);
});

test('migration: the CLI opens an acc.json-only workspace, migrates it and reads it; old backup names still count', () => {
  const { d, p } = oldWorkspace(); fs.writeFileSync(p.legacy, oldDb()); fs.mkdirSync(p.backups);
  fs.writeFileSync(path.join(p.backups, 'acc.20260101-000000.r3.json'), '{}');
  const r = spawnSync(process.execPath, [CLI, 'validate', '--data', d], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /OK revision=7/); assert.match(r.stderr, /Renamed data\/acc\.json/);
  assert.equal(fs.existsSync(p.data), true); assert.equal(fs.existsSync(p.legacy), false);
  assert.equal(listBackups(d).length, 2);
  assert.equal(listBackups(d)[0], 'acc.20260101-000000.r3.json');
});

test('migration: a live server marker (.stacktally/server.json) or a fresh legacy lock makes it refuse and change nothing', async () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  try {
    const { d, p } = oldWorkspace(), text = oldDb(); fs.writeFileSync(p.legacy, text);
    fs.mkdirSync(p.state); fs.writeFileSync(path.join(p.state, 'server.json'), JSON.stringify({ pid: child.pid, port: 1, token: 'x' }));
    assert.throws(() => migrateLegacy(d, () => assert.fail('must not log')), /still running/);
    assert.throws(() => ensureWorkspace(d), /Stop it first/);
    const r = spawnSync(process.execPath, [CLI, 'validate', '--data', d], { encoding: 'utf8' });
    assert.equal(r.status, 1); assert.match(r.stderr, /still running/);
    assert.equal(fs.readFileSync(p.legacy, 'utf8'), text); assert.equal(fs.existsSync(p.data), false);
    assert.equal(fs.existsSync(p.backups), false, 'no backup folder was created'); assert.equal(fs.existsSync(p.lock), false, 'the write lock is released');
    // a dead pid in the marker does not block
    fs.writeFileSync(path.join(p.state, 'server.json'), JSON.stringify({ pid: deadPid() }));
    // a fresh lock of the old version blocks too
    const oldLock = p.legacy + '.lock'; fs.writeFileSync(oldLock, JSON.stringify({ pid: deadPid(), token: 't' }));
    assert.throws(() => migrateLegacy(d), /still running/); assert.equal(fs.existsSync(p.data), false);
    age(oldLock, 120000); // stale and its owner is gone
    assert.equal(migrateLegacy(d, () => {}), true); assert.equal(fs.readFileSync(p.data, 'utf8'), text);
  } finally { child.kill(); }
});

test('migration: the backup copy is flushed, readable, and owner-only where the platform has modes', () => {
  const { d, p } = oldWorkspace(), text = oldDb(); fs.writeFileSync(p.legacy, text);
  migrateLegacy(d, () => {});
  const file = path.join(p.backups, listBackups(d)[0]);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
});

test('bin: a Node older than 22 gets a plain message and exit code 1, and the guard is in syntax an old Node can parse', () => {
  const src = fs.readFileSync(CLI, 'utf8').replace(/\r\n/g, '\n');
  const head = src.slice(0, src.indexOf('import('));
  assert.doesNotMatch(head.replace(/^\/\/.*$/gm, ''), /\b(const|let|class|async|await)\b|=>|`|\bimport\s|\?\?|\?\./, 'old syntax only up to the check');
  assert.match(src, /^#!\/usr\/bin\/env node/);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-guard-'));
  try {
    const fake = path.join(tmp, 'entry.js'); // the same file, told it runs on Node 18
    fs.writeFileSync(fake, src.replace(/process\.versions\.node/g, "'18.19.0'"));
    const r = spawnSync(process.execPath, [fake, 'help'], { encoding: 'utf8' });
    assert.equal(r.status, 1); assert.equal(r.stdout, '');
    assert.match(r.stderr, /needs Node\.js 22 or newer.*18\.19\.0.*https:\/\/nodejs\.org/);
    assert.match(r.stderr, /cần Node\.js 22/);
    const ok = spawnSync(process.execPath, [CLI, 'help'], { encoding: 'utf8' });
    assert.equal(ok.status, 0); assert.match(ok.stdout, /Know what renews/);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('launchers: start.cmd and start.sh check for Node 22 before they start the app', () => {
  const dir = path.resolve(path.dirname(CLI), '..');
  for (const f of ['start.cmd', 'start.sh']) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.match(text, /parseInt\(process\.versions\.node\)>=22/, f);
    assert.match(text, /https:\/\/nodejs\.org/, f);
    assert.ok(text.indexOf('>=22') < text.lastIndexOf('stacktally.js'), f);
  }
});

test('restore and wipe abort on live read or safety-copy flush errors', (t) => {
  const dir = tmpDir(), p = paths(dir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  applyAndWrite(dir, upsert('prov_demo', 'Demo'), 'test', 0);
  const expected = fs.readFileSync(p.data), backup = listBackups(dir)[0], read = fs.readFileSync;
  for (const replace of [() => restoreBackup(dir, backup), () => wipeData(dir)]) {
    const fault = Object.assign(new Error('injected failure'), { code: 'EIO' });
    const readMock = t.mock.method(fs, 'readFileSync', function (file, ...args) {
      if (file === p.data) throw fault;
      return read(file, ...args);
    });
    assert.throws(replace, { code: 'EIO' }); readMock.mock.restore();
    assert.deepEqual(read(p.data), expected);
    const flush = t.mock.method(fs, 'fsyncSync', () => { throw fault; });
    assert.throws(replace, { code: 'EIO' }); flush.mock.restore();
    assert.deepEqual(read(p.data), expected);
  }
});

test('open --background ends by itself and leaves a server that stop can stop', async () => {
  const dir = tmpDir();
  const r = await runCliAsync(dir, ['open', '--background', '--no-open', '--port', '0']);
  try {
    assert.equal(r.status, 0, r.stderr);
    assert.equal(JSON.parse(runCli(dir, ['status', '--json']).stdout).running, true);
  } finally { assert.equal(JSON.parse(runCli(dir, ['stop', '--json']).stdout).stopped, true); }
});
