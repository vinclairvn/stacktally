// Single-writer JSON store. One data workspace = <dir>/data/stacktally.json + <dir>/backups/ + <dir>/imports/.
// Lock, re-read the revision, validate, back up (except collector-only usage), write a temp file, rename.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { core } from '../core/index.js';
import { ensurePrivateDir, protectEntry, protectTree, readPrivateFile, registerWorkspaceRoot, removePrivateFile, safeStat, StoreError, writePrivateFile } from './private-fs.js';
export { StoreError };
import { fmtError, fmtImportError, pickLang, translator } from '../i18n/cli.js';

// Backups are kept by time, never by revision number (a restore makes the numbers go back): the newest KEEP_BACKUPS writes, then the newest
// of each of the last KEEP_DAYS days, then the newest of each of the last KEEP_WEEKS weeks.
export const KEEP_BACKUPS = 30, KEEP_DAYS = 14, KEEP_WEEKS = 8;
const LOCK_STALE_MS = 30000;

// The per-user data folder, ignoring STACKTALLY_DATA: %LOCALAPPDATA%\StackTally on Windows, ~/.stacktally elsewhere.
export function userDataDir() {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'StackTally');
  return path.join(os.homedir(), '.stacktally');
}

export function defaultDataDir() {
  if (process.env.STACKTALLY_DATA) return path.resolve(process.env.STACKTALLY_DATA);
  return userDataDir();
}

export const DATA_FILE = 'stacktally.json';
export const LEGACY_DATA_FILE = 'acc.json'; // the name used before 0.1.0 was published

// Pin the selected root (including an alias in an existing ancestor) before
// constructing any app-owned paths. Missing suffixes are created only on start.
const roots = new Map(), privateRoots = new Set();
export function workspaceRoot(dir) {
  const selected = path.resolve(dir);
  if (roots.has(selected)) return roots.get(selected);
  let physical;
  try { physical = fs.realpathSync.native(selected); }
  catch (e) {
    const parent = path.dirname(selected);
    if (e.code !== 'ENOENT' || parent === selected || fs.lstatSync(selected, { throwIfNoEntry: false })) throw e;
    physical = path.join(workspaceRoot(parent), path.basename(selected));
  }
  roots.set(selected, physical);
  if (selected === userDataDir() || selected === userDataDir() + '-demo') privateRoots.add(physical);
  return physical;
}

export function paths(dir) {
  dir = workspaceRoot(dir);
  registerWorkspaceRoot(dir);
  return { dir, data: path.join(dir, 'data', DATA_FILE), sent: path.join(dir, 'data', 'reminders-sent.json'), legacy: path.join(dir, 'data', LEGACY_DATA_FILE), backups: path.join(dir, 'backups'), imports: path.join(dir, 'imports'), state: path.join(dir, '.stacktally'), lock: path.join(dir, 'data', DATA_FILE + '.lock') };
}

// A chosen root may contain unrelated files. Traverse only the named workspace
// directories. Language lookup is also a first read (including CLI dry runs).
const opened = new Map(), announced = new Set();
function announceUpgrade(dir) {
  if (announced.has(dir)) return;
  announced.add(dir);
  console.error(translator(pickLang())('stSecuring'));
}
export function protectWorkspace(dir) {
  const p = paths(dir);
  if (!safeStat(p.dir)) return;
  ensureWorkspaceRoot(dir);
  let seen = opened.get(p.dir);
  const first = !seen;
  if (first) seen = new Map();
  const upgrading = () => announceUpgrade(p.dir);
  for (const folder of [path.dirname(p.data), p.state, p.backups, p.imports, path.join(p.dir, 'logos'), path.join(p.dir, 'exports')]) {
    const st = safeStat(folder);
    if (!st) { seen.delete(folder); continue; }
    const fingerprint = [st.dev, st.ino, st.mtimeNs, st.ctimeNs].join(':');
    if (seen.get(folder) !== fingerprint) {
      if (first || folder === path.dirname(p.data) || folder === p.state) protectTree(folder, upgrading);
      else protectEntry(folder);
      seen.set(folder, fingerprint);
    }
  }
  // File contents and ACLs can change without touching directory timestamps.
  for (const file of [p.data, p.legacy, p.lock, p.sent, path.join(p.state, 'server.json')]) protectEntry(file);
  if (first) opened.set(p.dir, seen);
}

export function ensureWorkspaceRoot(dir) {
  const root = workspaceRoot(dir);
  if (!safeStat(root)) fs.mkdirSync(path.dirname(root), { recursive: true, mode: 0o700 });
  if (!safeStat(root)?.isDirectory() || privateRoots.has(root)) ensurePrivateDir(root, () => announceUpgrade(root));
}

// Language of a workspace: settings.lang if the file has one, else STACKTALLY_LANG, else en. Reads the file only when asked.
export function langOf(dir, { discovery = false } = {}) {
  const p = paths(dir);
  const upgrading = () => announceUpgrade(p.dir);
  if (discovery) protectEntry(path.dirname(p.data), upgrading);
  else protectWorkspace(dir);
  let lang;
  for (const f of [p.data, p.legacy]) {
    if (discovery) protectEntry(f, upgrading);
    try { lang = JSON.parse(fs.readFileSync(f, 'utf8')).settings.lang; break; } catch { }
  }
  return pickLang(lang);
}
export const tFor = (dir) => translator(langOf(dir));

// Is a program of the old version still using this workspace? A live pid in .stacktally/server.json, or a fresh data/acc.json.lock.
function legacyInUse(p) {
  const marker = path.join(p.state, 'server.json');
  if (safeStat(marker)) {
    let pid;
    try { pid = JSON.parse(fs.readFileSync(marker, 'utf8')).pid; }
    catch (e) { if (!(e instanceof SyntaxError) && e.code !== 'ENOENT') throw e; }
    if (pid !== process.pid && pidAlive(pid)) return true;
  }
  const lock = p.legacy + '.lock', st = safeStat(lock);
  return !!st && (Date.now() - Number(st.mtimeMs) <= LOCK_STALE_MS || pidAlive(readLock(lock)?.pid));
}

// A workspace made before the rename holds data/acc.json. Copy it into backups/, then rename it (atomic). If both files exist, change nothing.
// Refuses while a program of the old version is running on the workspace. Holds the write lock for the whole move.
export function migrateLegacy(dir, log = (m) => console.error(m)) {
  protectWorkspace(dir);
  const p = paths(dir);
  if (!fs.existsSync(p.legacy)) return false;
  if (fs.existsSync(p.data)) throw new StoreError('legacy_both', tFor(dir)('stLegacyBoth', { dir }));
  const token = acquireLock(p.lock);
  try {
    if (!fs.existsSync(p.legacy) || fs.existsSync(p.data)) return false;
    if (legacyInUse(p)) throw new StoreError('legacy_running', tFor(dir)('stLegacyRunning', { dir }));
    const text = fs.readFileSync(p.legacy, 'utf8');
    let rev = 0; try { rev = Number(JSON.parse(text).meta.revision) || 0; } catch { }
    const name = `stacktally.${stamp()}.r${rev}.json`;
    ensurePrivateDir(p.backups);
    writePrivateFile(path.join(p.backups, name), text, { exclusive: true });
    syncDir(p.backups);
    fs.renameSync(p.legacy, p.data);
    syncDir(path.dirname(p.data));
    log(tFor(dir)('stMigrated', { name }));
    return true;
  } finally { releaseLock(p.lock, token); }
}

// Create an empty workspace the first time; never overwrite an existing file.
export function ensureWorkspace(dir) {
  const p = paths(dir);
  ensureWorkspaceRoot(dir);
  migrateLegacy(dir);
  ensurePrivateDir(path.dirname(p.data));
  ensurePrivateDir(p.backups);
  ensurePrivateDir(p.state);
  ensurePrivateDir(p.imports);
  if (!safeStat(p.data)) {
    try { writePrivateFile(p.data, core.serialize(core.emptyDb()), { exclusive: true }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
  return p;
}

export function readText(dir) { protectWorkspace(dir); return fs.readFileSync(paths(dir).data, 'utf8'); }

// Parse + migrate + validate. Broken JSON throws a plain-language error; invalid data loads with ok=false.
export function readDb(dir) {
  let raw;
  try { raw = JSON.parse(readText(dir)); }
  catch (e) { if (e.code === 'private_permissions') throw e; throw new StoreError('corrupt', tFor(dir)('stCorrupt', { msg: e.message })); }
  const db = migrateChecked(raw, tFor(dir));
  core.configure(db.settings || {});
  const v = core.validate(db);
  return { db, ok: v.ok, errors: v.errors };
}

// core.migrate refuses a file made by a newer stacktally or with a bad format number; here that becomes a StoreError with a sentence.
// Nothing is written on this path: a file we cannot read is left exactly as it is.
export function migrateChecked(raw, t) {
  try { return core.migrate(raw); }
  catch (e) {
    if (e.code === 'newer_schema') throw new StoreError('newer_schema', t('stNewer', e.params));
    if (e.code === 'bad_schema_version') throw new StoreError('bad_schema_version', t('stBadVersion', e.params));
    throw e;
  }
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function readLock(lock) { if (!safeStat(lock)) return null; try { const t = fs.readFileSync(lock, 'utf8'); let j = null; try { j = JSON.parse(t); } catch { } return { text: t, token: j && j.token, pid: j && j.pid }; } catch { return null; } }

// The lock file carries { pid, token }. It is taken over only when its age passes the threshold AND its owner process is gone.
export function acquireLock(lock, t = translator(pickLang())) {
  ensurePrivateDir(path.dirname(lock));
  const mine = { pid: process.pid, token: crypto.randomBytes(12).toString('hex') };
  for (let i = 0; i < 3; i++) {
    try { writePrivateFile(lock, JSON.stringify(mine), { exclusive: true }); return mine.token; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const st = safeStat(lock);
      if (!st) continue;
      const age = Date.now() - Number(st.mtimeMs);
      const seen = readLock(lock);
      if (!seen) continue;
      if (age > LOCK_STALE_MS && !pidAlive(seen.pid)) {
        const again = readLock(lock);
        if (again && again.text === seen.text) { try { removePrivateFile(lock); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
        continue;
      }
      throw new StoreError('locked', t('stLocked'));
    }
  }
  throw new StoreError('locked', t('stLockFail'));
}

// Delete the lock only if it is still ours.
export function releaseLock(lock, token) {
  const cur = readLock(lock);
  if (cur && cur.token === token) { try { removePrivateFile(lock); } catch (e) { if (e.code !== 'ENOENT') throw e; } }
}

// Flush the directory entry after a rename. Not supported on every platform, so failures are ignored.
function syncDir(dir, required = false) {
  try { const fd = fs.openSync(dir, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch (e) { if (required && (process.platform !== 'win32' || !['EPERM', 'EISDIR', 'EACCES', 'EINVAL'].includes(e.code))) throw e; }
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const BACKUP_RE = /^(?:stacktally|acc)\.(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.r(\d+)\.json$/; // "acc." = names written before the rename

// Only files this store generated, as { file, at (ms, from the name), revision, bytes }, oldest first: by time, then by revision.
export function backupInfo(dir) {
  const b = paths(dir).backups;
  if (!safeStat(b)) return [];
  protectTree(b);
  return fs.readdirSync(b).map((file) => ({ file, m: BACKUP_RE.exec(file) })).filter((x) => x.m).map(({ file, m }) => {
    const st = safeStat(path.join(b, file));
    if (!st?.isFile()) return null;
    return { file, at: new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime(), revision: Number(m[7]), bytes: Number(st.size) };
  }).filter(Boolean).sort((x, y) => (x.at - y.at) || (x.revision - y.revision) || (x.file < y.file ? -1 : x.file > y.file ? 1 : 0));
}
export function listBackups(dir) { return backupInfo(dir).map((x) => x.file); }

// Which backups survive. list = backupInfo() order. The newest KEEP_BACKUPS; the newest of each of the last KEEP_DAYS calendar days;
// the newest of each of the last KEEP_WEEKS calendar weeks (Monday to Sunday). Pure: it only reads the list and the clock.
export function backupsToKeep(list, nowMs = Date.now()) {
  const day = (ms) => { const d = new Date(ms); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000); };
  const week = (n) => Math.floor((n + 3) / 7); // 1970-01-01 was a Thursday
  const today = day(nowMs), keep = new Set(list.slice(-KEEP_BACKUPS).map((x) => x.file)), days = new Set(), weeks = new Set();
  for (let i = list.length - 1; i >= 0; i--) { // newest first, so the first one seen in a day or a week is its newest
    const x = list[i], n = Math.min(day(x.at), today), w = week(n);
    if (today - n < KEEP_DAYS && !days.has(n)) { days.add(n); keep.add(x.file); }
    if (week(today) - w < KEEP_WEEKS && !weeks.has(w)) { weeks.add(w); keep.add(x.file); }
  }
  return keep;
}

function rotateBackups(dir, nowMs = Date.now()) {
  const p = paths(dir), list = backupInfo(dir), keep = backupsToKeep(list, nowMs);
  list.forEach((x) => { if (!keep.has(x.file)) removePrivateFile(path.join(p.backups, x.file)); });
}

// Replace the data file: a temp file in the same folder, flushed, then renamed over it.
// Sibling state files use the same exclusive lock, flush and atomic rename as the database.
export function changeSidecar(file, fallback, change) {
  if (safeStat(path.dirname(file))) protectTree(path.dirname(file));
  const lock = file + '.lock', token = acquireLock(lock);
  try {
    let state;
    try { state = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; state = fallback; }
    const save = next => replaceData({ data: file }, JSON.stringify(next));
    const next = change(state, save); // a change that also edits another file saves its intent first
    if (next !== undefined) save(next);
  } finally { releaseLock(lock, token); }
}

function replaceData(p, text) {
  writePrivateFile(p.data, text);
  syncDir(path.dirname(p.data));
}

// Check a backup (or any copy of the data file) is safe to put back: JSON, a format this version understands, valid data.
function checkBackupText(text, name, t) {
  let raw;
  try { raw = JSON.parse(text); } catch (e) { throw new StoreError('restore_invalid', t('stRestoreInvalid', { file: name, list: e.message })); }
  const db = migrateChecked(raw, t), v = core.validate(db);
  if (!v.ok) throw new StoreError('restore_invalid', t('stRestoreInvalid', { file: name, list: v.errors.slice(0, 5).map((e) => fmtError(t, e)).join('; ') }), { errors: v.errors });
  return db;
}

// Save the current file into backups/ before a restore or a wipe. Two in one second must not share a name, so the stamp moves on by a second until it is free.
function saveCopy(p, text, rev) {
  for (let k = 0; ; k++) {
    const n = `stacktally.${stamp(new Date(Date.now() + k * 1000))}.r${rev}.json`;
    if (!fs.existsSync(path.join(p.backups, n))) { writePrivateFile(path.join(p.backups, n), text, { exclusive: true }); syncDir(p.backups, true); return n; }
  }
}

// Called with the write lock held. Keep the original bytes even for CLI recovery of broken JSON.
function currentForReplacement(p, baseRev, t) {
  let bytes = null, current;
  try { bytes = fs.readFileSync(p.data); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (bytes !== null) {
    try { current = JSON.parse(bytes); } catch (e) {
      if (baseRev !== undefined) throw new StoreError('corrupt', t('stCorrupt', { msg: e.message }));
    }
  }
  const rev = current?.meta?.revision ?? 0;
  if (baseRev !== undefined && rev !== baseRev) throw new StoreError('conflict', t('stConflict', { rev }), { rev });
  ensurePrivateDir(p.backups);
  const saved = bytes === null ? null : saveCopy(p, bytes, rev);
  return { rev, saved, lang: current?.settings?.lang };
}

// Put a backup back as the data file. ref = 'latest' (the newest backup that is valid) | a file name in backups/ | a path to a file.
// The current file is saved to backups/ first, the revision goes up (never back), and one audit entry says what happened. dry = check only.
// It takes the same write lock as every other write; the caller refuses while a server is running.
export function restoreBackup(dir, ref, { dry = false, baseRev } = {}) {
  const p = paths(dir), t = tFor(dir);
  let file = null, name = null, db = null;
  if (ref === 'latest') {
    const list = backupInfo(dir);
    for (let i = list.length - 1; i >= 0 && !db; i--) {
      const f = path.join(p.backups, list[i].file);
      try { db = checkBackupText(readPrivateFile(f), list[i].file, t); file = f; name = list[i].file; } catch (e) { if (!(e instanceof StoreError)) throw e; }
    }
    if (!db) throw new StoreError('restore_none', t('stRestoreNone'));
  } else {
    file = /[\\/]/.test(ref) || path.isAbsolute(ref) ? path.resolve(ref) : path.join(p.backups, ref);
    name = path.basename(file);
    const st = safeStat(file);
    if (!st || !st.isFile()) throw new StoreError('restore_missing', t('stRestoreMissing', { file }));
    const text = path.dirname(file) === p.backups ? readPrivateFile(file) : fs.readFileSync(file, 'utf8');
    db = checkBackupText(text, name, t);
  }
  const info = { file, name, revision: db.meta.revision, dry: !!dry };
  if (dry) return info;
  return Object.assign(info, replaceWorkspace(dir, db, name, baseRev));
}

export function replaceImport(dir, raw, baseRev) {
  const t = tFor(dir);
  let db;
  try { db = core.mergeOps(core.emptyDb(), raw, true).replacement; }
  catch (e) { throw new StoreError(e.code || 'import_shape', fmtImportError(t, e)); }
  return replaceWorkspace(dir, db, 'import', baseRev);
}

function replaceWorkspace(dir, db, name, baseRev) {
  const p = paths(dir), t = tFor(dir);
  const token = acquireLock(p.lock, t);
  try {
    const { rev: curRev, saved } = currentForReplacement(p, baseRev == null ? undefined : baseRev, t);
    const out = JSON.parse(JSON.stringify(db)), rev = Math.max(curRev, db.meta.revision || 0) + 1, at = core.isoVN(Date.now());
    // Opening a backup must not silently turn an old network destination back on.
    delete out.settings.notifications;
    for (const source of out.settings.sources || []) source.on = false;
    out.meta.revision = rev; out.meta.updatedAt = at; out.meta.updatedBy = 'restore';
    const ids = new Set(out.audit.map((entry) => entry.id));
    let seq = 1;
    while (ids.has(`au_${rev}_${seq}`)) seq++;
    out.audit.push({ id: `au_${rev}_${seq}`, at, by: 'restore', op: 'restore', entity: 'workspace', ref: name, before: null, after: { revision: db.meta.revision }, note: null });
    const v = core.validate(out);
    if (!v.ok) throw new StoreError('restore_invalid', t('stRestoreInvalid', { file: name, list: v.errors.slice(0, 5).map((e) => fmtError(t, e)).join('; ') }), { errors: v.errors });
    if (saved) syncDir(p.backups);
    saveWithSources(p, core.serialize(out));
    rotateBackups(dir);
    return { newRevision: rev, saved };
  } finally { releaseLock(p.lock, token); }
}

// Delete all data: the current file is saved to backups/ first, then the file becomes an empty workspace (only the language is kept).
// The revision goes up (never back), so other open tabs see a new revision. Takes the write lock like every other write.
export function wipeData(dir, { baseRev } = {}) {
  const p = paths(dir), t = tFor(dir), token = acquireLock(p.lock, t);
  try {
    const { rev: curRev, saved, lang } = currentForReplacement(p, baseRev, t);
    const out = core.emptyDb(), rev = curRev + 1, at = core.isoVN(Date.now());
    if (lang) out.settings.lang = lang;
    out.meta.revision = rev; out.meta.updatedAt = at; out.meta.updatedBy = 'wipe';
    out.audit.push({ id: `au_${rev}_1`, at, by: 'wipe', op: 'wipe', entity: 'workspace', ref: saved, before: null, after: null, note: null });
    const v = core.validate(out);
    if (!v.ok) throw new StoreError('invalid', t('stInvalid', { list: v.errors.slice(0, 5).map((e) => fmtError(t, e)).join('; ') }), { errors: v.errors });
    saveWithSources(p, core.serialize(out));
    if (fs.existsSync(p.sent)) changeSidecar(p.sent, [], () => []);
    rotateBackups(dir);
    return { saved, newRevision: rev };
  } finally { releaseLock(p.lock, token); }
}

// Consent is tied to this link, even when a replacement reuses a source id.
export const binding = s => crypto.createHash('sha256').update(JSON.stringify([s.id, s.adapter, s.accountId, s.identity, s.linkedAt])).digest('hex');

// The wrapper reads only this small sidecar. Serialize changes with inbox delivery.
// Revoke before replacing the database, enable only after the database is saved.
function saveWithSources(p, text, sources = []) {
  const file = path.join(p.state, 'usage.json');
  if (!safeStat(file)) return replaceData(p, text);
  changeSidecar(file, {}, entries => {
    const source = sources.find(s => s.adapter === 'claude-code' && s.on);
    const enabled = source && entries[source.id]?.binding === binding(source) ? entries[source.id] : null;
    let revoked = false;
    for (const entry of Object.values(entries)) {
      if (entry?.push && entry !== enabled) { delete entry.push; revoked = true; }
      if (entry?.preview) { delete entry.preview; revoked = true; }
    }
    if (revoked) replaceData({ data: file }, JSON.stringify(entries));
    replaceData(p, text);
    if (enabled && !enabled.push) {
      enabled.push = true;
      return entries;
    }
  });
}

// Apply ops on top of the current file. expectRevision mismatch -> StoreError('conflict') carrying the current text.
export function applyAndWrite(dir, ops, by, expectRevision) {
  const p = paths(dir);
  const t = tFor(dir), token = acquireLock(p.lock, t);
  try {
    const curText = fs.readFileSync(p.data, 'utf8');
    let raw; try { raw = JSON.parse(curText); } catch (e) { throw new StoreError('corrupt', t('stCorruptShort', { msg: e.message })); }
    const cur = migrateChecked(raw, t);
    const wrong = core.COLLECTIONS.filter((c) => !Array.isArray(cur[c]));
    if (wrong.length) throw new StoreError('invalid', t('stInvalid', { list: wrong.map((c) => t('notArray', { c })).join('; ') }), { errors: wrong.map((c) => ({ code: 'not_array', at: c, params: {} })) });
    if (expectRevision != null && cur.meta.revision !== expectRevision) throw new StoreError('conflict', t('stConflict', { rev: cur.meta.revision }), { text: curText, rev: cur.meta.revision });
    const res = core.applyOps(cur, ops, by || 'ui');
    const v = core.validate(res.db);
    if (!v.ok) throw new StoreError('invalid', t('stInvalid', { list: v.errors.slice(0, 5).map((e) => fmtError(t, e)).join('; ') }), { errors: v.errors });
    if (!res.changes.length) return { db: cur, text: curText, changes: [] };
    const backup = by !== 'collector' || res.changes.some(change => change.c !== 'usageObs');
    if (backup) {
      ensurePrivateDir(p.backups);
      saveCopy(p, curText, cur.meta.revision);
    }
    const text = core.serialize(res.db);
    if (res.changes.some(c => c.op === 'setting' && c.key === 'sources')) saveWithSources(p, text, res.db.settings.sources);
    else replaceData(p, text);
    if (backup) rotateBackups(dir); // only after the new file is in place
    return { db: res.db, text, changes: res.changes };
  } finally {
    releaseLock(p.lock, token);
  }
}

// Facts about the workspace for the risk checks. Existence only: secret files are never opened.
export function workspaceInfo(dir) {
  const p = paths(dir);
  const backupsOutsideData = false; // off-disk backup is not built yet
  return { dataDir: dir, hasEnvFile: fs.existsSync(path.join(dir, '.env')), backupsOutsideData, backups: listBackups(dir).length };
}
