// Synchronous like the store. Only directories explicitly claimed by ensurePrivateDir
// may supply inherited permissions to a newly created file.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import childProcess from 'node:child_process';
import { translator, pickLang } from '../i18n/cli.js';

const windows = process.platform === 'win32';
const mac = process.platform === 'darwin';
const aclPlatform = windows || mac;
const directories = new Map(), files = new Map();
export class StoreError extends Error {
  constructor(code, msg, extra) { super(msg); this.code = code; Object.assign(this, extra); }
}
const fail = details => new StoreError('private_permissions', translator(pickLang())('stPrivate'), details);
let principals, scratch;

function systemTool(name, args, input) {
  const exe = path.join(process.env.SystemRoot, 'System32', name);
  const result = childProcess.spawnSync(exe, args, { shell: false, windowsHide: true, encoding: 'utf8', input });
  if (result.error || result.status !== 0) throw fail({ tool: path.basename(name), status: result.status, systemCode: result.error?.code });
  return result.stdout;
}

function allowed() {
  if (!principals) {
    const m = /,"(S-1-[\d-]+)"\s*$/i.exec(systemTool('whoami.exe', ['/user', '/fo', 'csv', '/nh']));
    if (!m) throw fail();
    principals = [...new Set([m[1], 'S-1-5-18', 'S-1-5-32-544'])];
  }
  return principals;
}

function grant(p, dir) {
  const rights = dir ? '(OI)(CI)F' : 'F';
  systemTool('icacls.exe', [p, '/inheritance:r', '/grant:r', ...allowed().map(s => '*' + s + ':' + rights), '/L']);
}

function readAcl(p) {
  if (!scratch) {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-acl-'));
    try { grant(d, true); } catch (e) { fs.rmdirSync(d); throw e; }
    scratch = d;
    try {
      if (!validAcl(readAcl(d), true, false)) throw fail();
    } catch (e) { scratch = undefined; fs.rmdirSync(d); throw e; }
    process.once('exit', () => fs.rmdirSync(d));
  }
  const out = path.join(scratch, crypto.randomUUID());
  try {
    systemTool('icacls.exe', [p, '/save', out, '/L', '/Q']);
    const [name, acl, ...rest] = fs.readFileSync(out, 'utf16le').trimEnd().split(/\r?\n/);
    if (name.toLowerCase() !== path.basename(p).toLowerCase() || !acl?.startsWith('D:') || rest.length) throw fail();
    return acl;
  } finally { fs.rmSync(out, { force: true }); }
}

function validAcl(acl, dir, inherited) {
  const m = /^D:(P)?(?:AI)?((?:\([^()]+\))+)$/.exec(acl);
  if (!m || (!m[1] && !inherited)) return false;
  const remaining = new Set(allowed());
  for (const ace of m[2].matchAll(/\(([^()]+)\)/g)) {
    const [type, flags, rights, obj, child, sid, ...extra] = ace[1].split(';');
    const expectedFlags = dir ? 'OICI' : m[1] ? '' : 'ID';
    const numeric = { BA: 'S-1-5-32-544', SY: 'S-1-5-18' }[sid] || sid;
    if (type !== 'A' || flags !== expectedFlags || rights !== 'FA' || obj || child || extra.length || !remaining.delete(numeric)) return false;
  }
  return remaining.size === 0;
}

// /grant:r replaces explicit allows for the named SIDs. An old explicit grant
// to another principal survives that command. Resolve SDDL aliases via Windows
// itself, then remove the remaining entries by numeric SID and read back again.
function setWindows(p, dir) {
  grant(p, dir);
  const acl = readAcl(p);
  if (validAcl(acl, dir, false)) return;
  const script = "$ErrorActionPreference='Stop'; $sd=[Security.AccessControl.RawSecurityDescriptor]::new([Console]::In.ReadToEnd()); $sd.DiscretionaryAcl | ForEach-Object { $_.SecurityIdentifier.Value }";
  const sids = systemTool('WindowsPowerShell/v1.0/powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], acl).trim().split(/\s+/);
  if (!sids.every(s => /^S-1-(?:\d+-)*\d+$/.test(s))) throw fail();
  for (const sid of new Set(sids)) systemTool('icacls.exe', [p, allowed().includes(sid) ? '/remove:d' : '/remove', '*' + sid, '/L']);
  if (!validAcl(readAcl(p), dir, false)) throw fail();
}

function checked(action) {
  try { return action(); } catch (e) { if (e.code === 'private_permissions') throw e; throw fail({ systemCode: e.code }); }
}

// Inspect every existing component before creating, traversing or opening it.
// macOS exposes its system temp directories via /tmp and /var aliases.
function inspectPath(p) {
  const full = path.resolve(p), parent = path.dirname(full);
  if (parent !== full && !inspectPath(parent)?.isDirectory()) return undefined;
  const st = checked(() => fs.lstatSync(full, { bigint: true, throwIfNoEntry: false }));
  if (st?.isSymbolicLink()) {
    if (process.platform === 'darwin' && ['/tmp', '/var'].includes(full) && st.uid === 0n &&
        fs.realpathSync(full) === '/private' + full) return fs.statSync(full, { bigint: true });
    throw fail();
  }
  if (st && !st.isDirectory() && (!st.isFile() || st.nlink !== 1n)) throw fail();
  return st;
}

export function safeStat(p) {
  const st = inspectPath(p);
  if (windows && st && path.relative(path.resolve(p), checked(() => fs.realpathSync.native(p))) !== '') throw fail();
  return st;
}

function identity(st) { if (!st) throw fail(); return [st.dev, st.ino, st.birthtimeNs].join(':'); }
function version(st) { return identity(st) + ':' + st.ctimeNs; }

function cachedDirectory(dir) {
  const st = safeStat(dir);
  return st?.isDirectory() && directories.get(path.resolve(dir)) === version(st);
}

function posixPrivate(st) {
  return st.uid === BigInt(process.getuid()) && (st.mode & 0o7777n) === (st.isDirectory() ? 0o700n : 0o600n);
}

// macOS ACLs may grant access independently of mode bits. -b escapes embedded
// newlines in names, -d inspects the object, and -e prints each ACE on its own line.
function hasMacAcl(p) {
  const result = childProcess.spawnSync('/bin/ls', ['-bldne', path.resolve(p)], { encoding: 'utf8', env: { LC_ALL: 'C' } });
  if (result.status !== 0 || result.stderr || !/^[-d][rwx-]{9}/.test(result.stdout)) throw fail();
  return result.stdout.trimEnd().includes('\n') || /^.{10}\+/.test(result.stdout);
}

export function assertPrivate(p) {
  const st = safeStat(p);
  if (!st) throw fail();
  if (windows) {
    const acl = checked(() => readAcl(path.resolve(p)));
    if (st.isFile() && !acl.startsWith('D:P')) assertPrivate(path.dirname(p));
    if (!validAcl(acl, st.isDirectory(), st.isFile())) throw fail();
  } else if (!posixPrivate(st) || (mac && hasMacAcl(p))) throw fail();
}

function protect(p, st, fresh = false, inspected = false) {
  const dir = st.isDirectory(), cache = dir ? directories : files, key = path.resolve(p);
  const known = cache.get(key);
  if (aclPlatform && known === version(st)) return;
  if (windows) {
    const inherited = !dir && cachedDirectory(path.dirname(p));
    if (fresh || !validAcl(checked(() => readAcl(key)), dir, inherited)) {
      if (dir && !fresh && !inspected) inspectTree(key);
      checked(() => setWindows(key, dir));
    }
    // An object's owner can rewrite its DACL. Claim existing objects the first
    // time we verify them, even when their ACEs already look correct.
    if (!fresh && !known?.startsWith(identity(st) + ':')) checked(() => systemTool('icacls.exe', [key, '/setowner', '*' + allowed()[0], '/L']));
  } else if (!posixPrivate(st)) {
    checked(() => {
      if (st.uid !== BigInt(process.getuid())) throw fail();
      const fd = fs.openSync(p, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      try {
        if (identity(fs.fstatSync(fd, { bigint: true })) !== identity(st)) throw fail();
        fs.fchmodSync(fd, dir ? 0o700 : 0o600);
        if (!posixPrivate(fs.fstatSync(fd, { bigint: true }))) throw fail();
      } finally { fs.closeSync(fd); }
    });
  }
  if (mac && hasMacAcl(p)) {
    checked(() => childProcess.execFileSync('/bin/chmod', ['-N', key], { stdio: 'ignore' }));
    if (hasMacAcl(p)) throw fail();
  }
  const after = safeStat(p);
  if (!after || identity(after) !== identity(st)) throw fail();
  if (dir || aclPlatform) cache.set(key, version(after));
}

export function ensurePrivateDir(dir) {
  let st = safeStat(dir), fresh = false;
  if (!st) {
    const parent = path.dirname(path.resolve(dir));
    if (!safeStat(parent)) {
      let ancestor = path.dirname(parent);
      while (!safeStat(ancestor)) {
        const next = path.dirname(ancestor);
        if (next === ancestor) throw fail();
        ancestor = next;
      }
      if (!directories.has(ancestor)) throw fail();
      ensurePrivateDir(parent);
    }
    try { fs.mkdirSync(dir, { mode: 0o700 }); fresh = true; }
    catch (e) { if (e.code !== 'EEXIST') throw fail(); }
    st = safeStat(dir);
  }
  if (!st?.isDirectory()) throw fail();
  protect(dir, st, fresh);
}

// Check the complete tree before changing inheritable ACEs on a directory.
// The caller passes only app-owned directories. Never enumerate a chosen root.
function inspectTree(dir) {
  const entries = [];
  function inspect(p) {
    const st = safeStat(p);
    if (!st) return; // another writer can finish and remove its lock or temp
    if (entries.length && st.dev !== entries[0][1].dev) throw fail();
    entries.push([p, st]);
    if (st.isDirectory()) for (const name of checked(() => fs.readdirSync(p))) inspect(path.join(p, name));
  }
  if (!safeStat(dir)?.isDirectory()) throw fail();
  inspect(dir);
  return entries;
}

export function protectTree(dir) {
  for (const [p, before] of inspectTree(dir)) {
    const st = safeStat(p);
    if (!st) continue;
    if (identity(st) !== identity(before)) throw fail();
    protect(p, st, false, true);
  }
}

export function writePrivateFile(file, text, { exclusive = false } = {}) {
  const dir = path.dirname(file), target = safeStat(file);
  if (target && !target.isFile()) throw fail();
  const parentId = identity(safeStat(dir)), known = directories.get(path.resolve(dir));
  if (aclPlatform && known?.startsWith(parentId + ':')) ensurePrivateDir(dir);
  const inherited = aclPlatform && cachedDirectory(dir);
  // A wide export folder could let another account open an empty file and
  // retain that handle across its DACL change. Stage it in a private directory
  // on the destination volume, then publish the already protected file.
  const stage = aclPlatform && !inherited ? checked(() => fs.mkdtempSync(path.join(dir, '.stacktally-'))) : null;
  const dest = stage ? path.join(stage, 'export') : exclusive ? file : path.join(dir, '.stacktally-' + crypto.randomUUID() + '.tmp');
  let createdId;
  try {
    if (stage) ensurePrivateDir(stage);
    const fd = fs.openSync(dest, 'wx', 0o600);
    try {
      const st = fs.fstatSync(fd, { bigint: true });
      createdId = identity(st);
      if (windows) {
        if (!inherited) checked(() => setWindows(path.resolve(dest), false));
      } else if (!posixPrivate(st)) {
        checked(() => fs.fchmodSync(fd, 0o600));
        if (!posixPrivate(fs.fstatSync(fd, { bigint: true }))) throw fail();
      }
      if (identity(safeStat(dir)) !== parentId || identity(safeStat(dest)) !== identity(st)) throw fail();
      fs.writeFileSync(fd, text);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (identity(safeStat(dir)) !== parentId) throw fail();
    if (stage && exclusive) fs.linkSync(dest, file); // atomic no-overwrite publication
    else if (!exclusive) fs.renameSync(dest, file);
    if (!stage || !exclusive) createdId = undefined;
  } finally {
    // After publication via a hard link the staging inode has two names.
    // Inspect the parent before unlinking only the inode we created.
    if (createdId && identity(safeStat(dir)) === parentId) {
      const st = fs.lstatSync(dest, { bigint: true, throwIfNoEntry: false });
      if (st && identity(st) === createdId) fs.unlinkSync(dest);
    }
    if (stage) { directories.delete(path.resolve(stage)); fs.rmdirSync(stage); }
  }
  if (aclPlatform) {
    if (files.size >= 2048) files.clear();
    files.set(path.resolve(file), version(safeStat(file)));
    if (inherited) directories.set(path.resolve(dir), version(safeStat(dir)));
  }
}

export function removePrivateFile(file) {
  const dir = path.dirname(file);
  const inherited = aclPlatform && cachedDirectory(dir);
  safeStat(file);
  fs.unlinkSync(file);
  files.delete(path.resolve(file));
  if (inherited) directories.set(path.resolve(dir), version(safeStat(dir)));
}
