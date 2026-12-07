// Store and CLI safety: lock ownership, backup rotation, wrong-type collections, export destinations.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensureWorkspace, applyAndWrite, listBackups, acquireLock, releaseLock, paths, migrateLegacy, KEEP_BACKUPS } from '../src/server/store.js';
import { core } from '../src/core/index.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
function tmpDir() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-store-')); ensureWorkspace(d); return d; }
const upsert = (id, name) => [{ op: 'upsert', c: 'providers', id, set: { name, kind: 'saas' } }];
const deadPid = () => spawnSync(process.execPath, ['-e', '0']).pid;
const age = (file, ms) => { const t = new Date(Date.now() - ms); fs.utimesSync(file, t, t); };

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

test('backups: only generated names count, they sort by revision number, rotation keeps the newest', () => {
  const dir = tmpDir(), b = paths(dir).backups;
  const mine = (rev) => `stacktally.20260101-000000.r${rev}.json`;
  [9, 10, 100, 2].forEach((r) => fs.writeFileSync(path.join(b, mine(r)), '{}'));
  ['acc.manual.json', 'acc.20260101-000000.r5.json.bak', 'acc.notes.r7.json'].forEach((f) => fs.writeFileSync(path.join(b, f), 'keep me'));
  assert.deepEqual(listBackups(dir), [mine(2), mine(9), mine(10), mine(100)]);
  for (let i = 0; i < KEEP_BACKUPS + 3; i++) applyAndWrite(dir, upsert('prov_a', 'N' + i), 'test', i);
  const left = listBackups(dir);
  assert.equal(left.length, KEEP_BACKUPS);
  assert.ok(left.includes(mine(100)), 'the highest revision survives');
  assert.ok(!left.includes(mine(2)));
  for (const f of ['acc.manual.json', 'acc.20260101-000000.r5.json.bak', 'acc.notes.r7.json']) assert.equal(fs.readFileSync(path.join(b, f), 'utf8'), 'keep me');
});

function runCli(dir, args) { return spawnSync(process.execPath, [CLI, ...args, '--data', dir], { encoding: 'utf8' }); }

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
