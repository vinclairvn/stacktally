// Single-writer JSON store. One data workspace = <dir>/data/stacktally.json + <dir>/backups/ + <dir>/imports/.
// Every write: take the lock file, re-read the revision, validate, back up the old file, write a temp file, rename.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { core } from '../core/index.js';
import { fmtError, pickLang, translator } from '../i18n/cli.js';

export const KEEP_BACKUPS = 30;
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

export function paths(dir) {
  return { dir, data: path.join(dir, 'data', DATA_FILE), legacy: path.join(dir, 'data', LEGACY_DATA_FILE), backups: path.join(dir, 'backups'), imports: path.join(dir, 'imports'), state: path.join(dir, '.stacktally'), lock: path.join(dir, 'data', DATA_FILE + '.lock') };
}

// Language of a workspace: settings.lang if the file has one, else STACKTALLY_LANG, else en. Reads the file only when asked.
export function langOf(dir) {
  const p = paths(dir); let lang;
  for (const f of [p.data, p.legacy]) { try { lang = JSON.parse(fs.readFileSync(f, 'utf8')).settings.lang; break; } catch { } }
  return pickLang(lang);
}
export const tFor = (dir) => translator(langOf(dir));

// Is a program of the old version still using this workspace? A live pid in .stacktally/server.json, or a fresh data/acc.json.lock.
function legacyInUse(p) {
  try { const pid = JSON.parse(fs.readFileSync(path.join(p.state, 'server.json'), 'utf8')).pid; if (pid !== process.pid && pidAlive(pid)) return true; } catch { }
  try {
    const lock = p.legacy + '.lock', age = Date.now() - fs.statSync(lock).mtimeMs, seen = readLock(lock);
    if (age <= LOCK_STALE_MS || (seen && pidAlive(seen.pid))) return true;
  } catch { }
  return false;
}

// A workspace made before the rename holds data/acc.json. Copy it into backups/, then rename it (atomic). If both files exist, change nothing.
// Refuses while a program of the old version is running on the workspace. Holds the write lock for the whole move.
export function migrateLegacy(dir, log = (m) => console.error(m)) {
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
    fs.mkdirSync(p.backups, { recursive: true });
    writeDurable(path.join(p.backups, name), text, { exclusive: true });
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
  fs.mkdirSync(path.dirname(p.data), { recursive: true });
  migrateLegacy(dir);
  fs.mkdirSync(p.backups, { recursive: true });
  fs.mkdirSync(p.state, { recursive: true });
  if (!fs.existsSync(p.data)) fs.writeFileSync(p.data, core.serialize(core.emptyDb()), { flag: 'wx' });
  return p;
}

export class StoreError extends Error { constructor(code, msg, extra) { super(msg); this.code = code; Object.assign(this, extra || {}); } }

export function readText(dir) { return fs.readFileSync(paths(dir).data, 'utf8'); }

// Parse + migrate + validate. Broken JSON throws a plain-language error; invalid data loads with ok=false.
export function readDb(dir) {
  let raw;
  try { raw = JSON.parse(readText(dir)); }
  catch (e) { throw new StoreError('corrupt', tFor(dir)('stCorrupt', { msg: e.message })); }
  const db = core.migrate(raw);
  core.configure(db.settings || {});
  const v = core.validate(db);
  return { db, ok: v.ok, errors: v.errors };
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function readLock(lock) { try { const t = fs.readFileSync(lock, 'utf8'); let j = null; try { j = JSON.parse(t); } catch { } return { text: t, token: j && j.token, pid: j && j.pid }; } catch { return null; } }

// The lock file carries { pid, token }. It is taken over only when its age passes the threshold AND its owner process is gone.
export function acquireLock(lock, t = translator(pickLang())) {
  const mine = { pid: process.pid, token: crypto.randomBytes(12).toString('hex') };
  for (let i = 0; i < 3; i++) {
    try { const fd = fs.openSync(lock, 'wx'); try { fs.writeSync(fd, JSON.stringify(mine)); } finally { fs.closeSync(fd); } return mine.token; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age; try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
      const seen = readLock(lock);
      if (!seen) continue;
      if (age > LOCK_STALE_MS && !pidAlive(seen.pid)) {
        const again = readLock(lock);
        if (again && again.text === seen.text) { try { fs.unlinkSync(lock); } catch { } }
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
  if (cur && cur.token === token) { try { fs.unlinkSync(lock); } catch { } }
}

// Write a file so it survives a crash: data is flushed before the caller renames or relies on it.
// exclusive: create the file new (never follow or replace an existing one), owner-only mode.
function writeDurable(file, text, { exclusive = false } = {}) {
  const fd = exclusive ? fs.openSync(file, 'wx', 0o600) : fs.openSync(file, 'w');
  try {
    fs.writeFileSync(fd, text, 'utf8');
    if (exclusive) { try { fs.fchmodSync(fd, 0o600); } catch { } }
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
}

// Flush the directory entry after a rename. Not supported on every platform, so failures are ignored.
function syncDir(dir) {
  try { const fd = fs.openSync(dir, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch { }
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const BACKUP_RE = /^(?:stacktally|acc)\.(\d{8}-\d{6})\.r(\d+)\.json$/; // "acc." = names written before the rename

// Only files this store generated, oldest first: by revision number, then by timestamp.
export function listBackups(dir) {
  const b = paths(dir).backups;
  if (!fs.existsSync(b)) return [];
  return fs.readdirSync(b).map((f) => ({ f, m: BACKUP_RE.exec(f) })).filter((x) => x.m)
    .sort((x, y) => (Number(x.m[2]) - Number(y.m[2])) || (x.m[1] < y.m[1] ? -1 : x.m[1] > y.m[1] ? 1 : 0)).map((x) => x.f);
}

// Apply ops on top of the current file. expectRevision mismatch -> StoreError('conflict') carrying the current text.
export function applyAndWrite(dir, ops, by, expectRevision) {
  const p = paths(dir);
  const t = tFor(dir), token = acquireLock(p.lock, t);
  try {
    const curText = fs.readFileSync(p.data, 'utf8');
    let cur;
    try { cur = core.migrate(JSON.parse(curText)); } catch (e) { throw new StoreError('corrupt', t('stCorruptShort', { msg: e.message })); }
    const wrong = core.COLLECTIONS.filter((c) => !Array.isArray(cur[c]));
    if (wrong.length) throw new StoreError('invalid', t('stInvalid', { list: wrong.map((c) => t('notArray', { c })).join('; ') }), { errors: wrong.map((c) => ({ code: 'not_array', at: c, params: {} })) });
    if (expectRevision != null && cur.meta.revision !== expectRevision) throw new StoreError('conflict', t('stConflict', { rev: cur.meta.revision }), { text: curText, rev: cur.meta.revision });
    const res = core.applyOps(cur, ops, by || 'ui');
    const v = core.validate(res.db);
    if (!v.ok) throw new StoreError('invalid', t('stInvalid', { list: v.errors.slice(0, 5).map((e) => fmtError(t, e)).join('; ') }), { errors: v.errors });
    if (!res.changes.length) return { db: cur, text: curText, changes: [] };
    fs.mkdirSync(p.backups, { recursive: true });
    writeDurable(path.join(p.backups, `stacktally.${stamp()}.r${cur.meta.revision}.json`), curText);
    const text = core.serialize(res.db), tmp = `${p.data}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try { writeDurable(tmp, text); fs.renameSync(tmp, p.data); }
    catch (e) { try { fs.unlinkSync(tmp); } catch { } throw e; }
    syncDir(path.dirname(p.data));
    // rotate only after the new file is in place
    const old = listBackups(dir);
    old.slice(0, Math.max(0, old.length - KEEP_BACKUPS)).forEach((f) => { try { fs.unlinkSync(path.join(p.backups, f)); } catch { } });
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
