import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import child from 'node:child_process';
import { assertPrivate, ensurePrivateDir, writePrivateFile } from '../src/server/private-fs.js';
import { ensureWorkspace, paths, readDb, listBackups, applyAndWrite, changeSidecar, restoreBackup, replaceImport, wipeData, KEEP_BACKUPS } from '../src/server/store.js';
import { addLogo } from '../src/server/logos.js';
import { buildDemo } from '../src/demo.js';
import { core } from '../src/core/index.js';

const windows = process.platform === 'win32';
const privacy = { code: 'private_permissions' };
const ops = i => [{ op: 'upsert', c: 'providers', id: 'prov_sample', set: { name: 'Example ' + i, kind: 'saas' } }];
function temp(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-private-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}
function icacls(...args) {
  return child.execFileSync(path.join(process.env.SystemRoot, 'System32', 'icacls.exe'), args, { windowsHide: true });
}
function permissions(p, scratch) {
  if (!windows) return fs.statSync(p).mode & 0o777;
  const acl = path.join(scratch, 'acl.txt');
  icacls(p, '/save', acl);
  try { return fs.readFileSync(acl, 'utf16le').trim().split(/\r?\n/)[1]; }
  finally { fs.unlinkSync(acl); }
}
function oldWorkspace(t) {
  const dir = temp(t), scratch = temp(t), p = paths(dir);
  const folders = ['data', 'backups', '.stacktally', 'logos', 'imports', 'imports/inbox', 'exports'];
  if (windows) icacls(dir, '/grant', '*S-1-5-32-545:(OI)(CI)M');
  else fs.chmodSync(dir, 0o777);
  const rootPerm = permissions(dir, scratch);
  for (const name of folders) {
    const d = path.join(dir, name);
    fs.mkdirSync(d);
    if (!windows) fs.chmodSync(d, 0o777);
  }
  const db = core.emptyDb(); db.meta.revision = 17;
  const data = new Map([[p.data, JSON.stringify(db)], [path.join(p.backups, 'acc.20240101-000000.r8.json'), '{}'],
    [path.join(p.state, 'server.json'), '{}'], [path.join(dir, 'logos/example.svg'), '<svg/>'],
    [path.join(p.imports, 'inbox/example.csv'), 'sample'], [path.join(dir, 'exports/example.csv'), 'copy']]);
  for (const [f, s] of data) {
    fs.writeFileSync(f, s);
    if (!windows) fs.chmodSync(f, 0o666);
  }
  // Exercise explicit grants too. Removing inheritance alone would leave this ACE.
  if (windows) icacls(p.data, '/grant', '*S-1-5-32-545:R');
  assert.throws(() => assertPrivate(p.data), privacy);
  ensureWorkspace(dir);
  assert.equal(readDb(dir).db.meta.revision, 17);
  assert.deepEqual(listBackups(dir), ['acc.20240101-000000.r8.json']);
  for (const [f, s] of data) {
    assertPrivate(f); assert.equal(fs.readFileSync(f, 'utf8'), s);
    if (windows) assert.doesNotMatch(permissions(f, scratch), /;;;(?:WD|BU|AU|IU|S-1-5-32-545)\)/);
    else assert.equal(permissions(f), 0o600);
  }
  for (const name of folders) {
    const d = path.join(dir, name);
    assertPrivate(d);
    if (windows) assert.match(permissions(d, scratch), /^D:P/);
    else assert.equal(permissions(d), 0o700);
  }
  assert.equal(permissions(dir, scratch), rootPerm);
}
test('Windows upgrades inherited and explicit wide DACLs without changing workspace data', { skip: !windows && 'requires Windows DACLs' }, oldWorkspace);
test('POSIX upgrades world-writable directories and files without changing workspace data', { skip: windows && 'requires POSIX modes' }, t => {
  const mask = process.umask(0);
  try { oldWorkspace(t); } finally { process.umask(mask); }
});

test('macOS clears an extended ACL even when mode bits already look private', { skip: process.platform !== 'darwin' && 'requires macOS file ACLs' }, t => {
  const dir = temp(t), p = ensureWorkspace(dir);
  child.execFileSync('/bin/chmod', ['+a', 'everyone allow read', p.data]);
  assert.throws(() => assertPrivate(p.data), privacy);
  ensureWorkspace(dir);
  assertPrivate(p.data);
});

test('private creation, locks, backups, rotation, atomic replace, restore, import, wipe and sidecars', t => {
  const dir = path.join(temp(t), 'workspace'), p = ensureWorkspace(dir);
  for (const d of [dir, path.dirname(p.data), p.state, p.backups, p.imports, p.data]) assertPrivate(d);
  const rename = fs.renameSync, observed = new Set();
  t.mock.method(fs, 'renameSync', (from, to) => {
    assertPrivate(from);
    if (to === p.data) { assertPrivate(p.lock); observed.add('lock'); }
    observed.add(to);
    return rename(from, to);
  });
  for (let i = 0; i <= KEEP_BACKUPS; i++) applyAndWrite(dir, ops(i), 'test', i);
  assert.equal(listBackups(dir).length, KEEP_BACKUPS);
  const dry = restoreBackup(dir, 'latest', { dry: true });
  assert.equal(dry.dry, true);
  const restored = restoreBackup(dir, dry.name);
  assertPrivate(path.join(p.backups, restored.saved));
  const imported = replaceImport(dir, core.emptyDb(), restored.newRevision);
  assertPrivate(path.join(p.backups, imported.saved));
  changeSidecar(p.sent, [], () => ['example']);
  const wiped = wipeData(dir, { baseRev: imported.newRevision });
  assertPrivate(path.join(p.backups, wiped.saved));
  for (const n of listBackups(dir)) assertPrivate(path.join(p.backups, n));
  assertPrivate(p.data); assertPrivate(p.sent);
  assert.deepEqual(observed, new Set(['lock', p.data, p.sent]));
});

test('demo, local logos and a chosen export file are private, export parent keeps its permissions', async t => {
  const root = temp(t), scratch = temp(t), dir = path.join(root, 'demo'), { file } = buildDemo(dir);
  assertPrivate(file);
  const src = path.join(root, 'drawing.svg');
  fs.writeFileSync(src, '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>');
  const logo = await addLogo({ dir, name: 'Example', file: src });
  assertPrivate(path.dirname(logo.file)); assertPrivate(logo.file);
  const out = path.join(root, 'export.csv'), before = permissions(root, scratch);
  writePrivateFile(out, 'one', { exclusive: true });
  assert.throws(() => writePrivateFile(out, 'two', { exclusive: true }), { code: 'EEXIST' });
  assertPrivate(out);
  assert.equal(fs.readFileSync(out, 'utf8'), 'one');
  assert.equal(permissions(root, scratch), before);
});

test('a replaced data or backup directory is refused before reads and writes', t => {
  for (const which of ['data', 'backups']) {
    const dir = temp(t), outside = temp(t);
    ensureWorkspace(dir);
    const target = path.join(dir, which);
    fs.renameSync(target, target + '-saved');
    fs.symlinkSync(outside, target, windows ? 'junction' : 'dir');
    for (const act of [() => ensureWorkspace(dir), () => readDb(dir), () => applyAndWrite(dir, ops(0)), () => restoreBackup(dir, 'latest')]) assert.throws(act, privacy);
    assert.deepEqual(fs.readdirSync(outside), []);
  }
});

test('a failed permission upgrade aborts a save before writing data or backups', t => {
  const dir = temp(t), p = ensureWorkspace(dir), before = fs.readFileSync(p.data);
  if (windows) {
    icacls(p.backups, '/grant', '*S-1-5-32-545:R');
    const run = child.spawnSync;
    t.mock.method(child, 'spawnSync', (exe, args, opts) => args.includes('/grant:r') ? { status: 5 } : run(exe, args, opts));
  } else {
    fs.chmodSync(p.backups, 0o777);
    t.mock.method(fs, 'fchmodSync', () => { throw new Error('injected'); });
  }
  assert.throws(() => applyAndWrite(dir, ops(0), 'test', 0), privacy);
  assert.deepEqual(fs.readFileSync(p.data), before);
  assert.deepEqual(fs.readdirSync(p.backups), []);
});

test('migration refuses a multiply linked file before changing access outside the workspace', t => {
  const dir = temp(t), outside = temp(t), scratch = temp(t);
  const data = path.join(dir, 'data'), target = path.join(outside, 'sample');
  fs.mkdirSync(data); fs.writeFileSync(target, 'example');
  fs.linkSync(target, path.join(data, 'sample'));
  const before = permissions(target, scratch);
  assert.throws(() => ensureWorkspace(dir), privacy);
  assert.equal(permissions(target, scratch), before);
  assert.equal(fs.readFileSync(target, 'utf8'), 'example');
});

test('verified private directory supplies inheritable permissions on ordinary saves', { skip: !windows && 'requires Windows DACLs' }, t => {
  const d = temp(t); ensurePrivateDir(d);
  const spawn = t.mock.method(child, 'spawnSync');
  const f = path.join(d, 'sample');
  writePrivateFile(f, 'a'); writePrivateFile(f, 'b');
  assert.equal(spawn.mock.callCount(), 0);
  assertPrivate(f);
});
