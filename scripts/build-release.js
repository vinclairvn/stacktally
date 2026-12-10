// Build the release zip: stacktally-<version>.zip with only what a user needs to run the app.
//   node scripts/build-release.js [--out <folder>] [--notes <file>]
// Contents (inside a folder named stacktally-<version>/): bin, src, ui, assets, package.json, README.md, LICENSE, CHANGELOG.md,
// .github/SECURITY.md (the privacy contract README links to),
// and the launchers from scripts/launch/ (start.cmd, stop.cmd, start.sh, stop.sh) at the top, next to bin/.
// --notes writes the CHANGELOG section of this version (what the GitHub Release shows as its notes).
// No dependencies: a small zip writer (deflate, unix file modes kept so start.sh stays executable).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const flag = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const version = JSON.parse(fs.readFileSync(regularPath(ROOT, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(version)) throw new Error('Invalid package version');
const top = `stacktally-${version}`;

export const INCLUDE_DIRS = ['bin', 'src', 'ui', 'assets'];
// package.json is required: "type": "module" makes the .js files ES modules, and the CLI reads its version.
export const INCLUDE_FILES = ['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', '.github/SECURITY.md'];
export const LAUNCHERS = ['start.cmd', 'stop.cmd', 'start.sh', 'stop.sh'];

// Only plain files go into the zip. A symlink could pull in a file from outside the repo, so it stops the build.
function assertRegular(file) {
  const st = fs.lstatSync(file);
  if (st.isSymbolicLink()) throw new Error(`Release build refuses a symlink: ${file}`);
  if (!st.isFile()) throw new Error(`Release build accepts regular files only: ${file}`);
}

// A name inside the zip is relative, uses "/" only and never climbs out of the top folder.
export function checkArchiveName(name) {
  if (typeof name !== 'string' || /[\\:\x00-\x1f]/.test(name) || name.split('/').some((seg) => !seg || seg === '.' || seg === '..' || /[. ]$/.test(seg))) {
    throw new Error('Release build refuses the archive name');
  }
  return name;
}

export function regularPath(root, name) {
  checkArchiveName(name);
  let file = root;
  for (const part of name.split('/')) {
    file = path.join(file, part);
    if (fs.lstatSync(file).isSymbolicLink()) throw new Error('Release build refuses a symlink');
  }
  assertRegular(file);
  return file;
}

// [{ name (inside the zip), file (on disk), exec }]. `root` is the repository folder (a parameter so the tests can use a temp tree).
export function listEntries(root = ROOT) {
  const required = [...INCLUDE_FILES, ...LAUNCHERS.map(f => 'scripts/launch/' + f)];
  const index = execFileSync('git', ['ls-files', '--stage', '-z', '--', ...INCLUDE_DIRS, ...required], { cwd: root });
  const names = new Set();
  const entries = new TextDecoder('utf-8', { fatal: true }).decode(index).split('\0').filter(Boolean).map(record => {
    const match = /^(100644|100755) [0-9a-f]+ 0\t(.+)$/s.exec(record);
    if (!match) throw new Error('Release build refuses a symlink, submodule or unresolved index');
    const rel = match[2];
    if (/(^|\/)\.env[^/]*($|\/)|\.env$/i.test(rel)) throw new Error('Forbidden release input');
    names.add(rel);
    const name = rel.startsWith('scripts/launch/') ? path.posix.basename(rel) : rel;
    return { name: checkArchiveName(`${top}/${name}`), file: regularPath(root, rel), exec: name === 'bin/stacktally.js' || LAUNCHERS.includes(name) && name.endsWith('.sh') };
  });
  if (![...required, 'bin/stacktally.js'].every(f => names.has(f)) || !INCLUDE_DIRS.every(dir => entries.some(e => e.name.startsWith(`${top}/${dir}/`)))) {
    throw new Error('Missing tracked release input');
  }
  return entries;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function makeZip(entries, files = []) {
  const DOS_TIME = 0, DOS_DATE = ((2000 - 1980) << 9) | (1 << 5) | 1; // fixed stamp: the same input gives the same zip
  const chunks = [], central = []; let offset = 0;
  for (const e of entries) {
    checkArchiveName(e.name); assertRegular(e.file);
    const raw = fs.readFileSync(e.file), data = zlib.deflateRawSync(raw, { level: 9 }), name = Buffer.from(e.name, 'utf8'), crc = crc32(raw);
    files.push({ path: e.name, sha256: createHash('sha256').update(raw).digest('hex'), size: raw.length });
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE((3 << 8) | 20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(DOS_TIME, 12); cen.writeUInt16LE(DOS_DATE, 14); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(raw.length, 24); cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(((e.exec ? 0o100755 : 0o100644) << 16) >>> 0, 38); cen.writeUInt32LE(offset, 42);
    central.push(cen, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, cd, end]);
}

// The CHANGELOG section "## [version] ..." up to the next "## [".
export function changelogSection(text, ver) {
  const lines = text.split(/\r?\n/), start = lines.findIndex((l) => l.startsWith(`## [${ver}]`));
  if (start < 0) return null;
  let end = lines.findIndex((l, i) => i > start && l.startsWith('## ['));
  if (end < 0) end = lines.findIndex((l, i) => i > start && /^\[[^\]]+\]: /.test(l));
  return lines.slice(start + 1, end < 0 ? lines.length : end).join('\n').trim() + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = path.resolve(flag('--out') || 'dist'), zipFile = path.join(outDir, checkArchiveName(`${top}.zip`));
  fs.mkdirSync(outDir, { recursive: true });
  const entries = listEntries();
  const files = [];
  fs.writeFileSync(zipFile, makeZip(entries, files));
  const gitSha = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(outDir, 'MANIFEST.json'), JSON.stringify({ version, gitSha, files, totalSize: files.reduce((n, f) => n + f.size, 0) }, null, 2) + '\n');
  console.log(`${zipFile} (${entries.length} files)`);
  const notes = flag('--notes');
  if (notes) {
    const section = changelogSection(fs.readFileSync(regularPath(ROOT, 'CHANGELOG.md'), 'utf8'), version);
    if (!section?.trim()) { console.error(`CHANGELOG.md has no release notes for ${version}`); process.exit(1); }
    fs.mkdirSync(path.dirname(path.resolve(notes)), { recursive: true });
    fs.writeFileSync(notes, section);
    console.log(`${path.resolve(notes)} (CHANGELOG ${version})`);
  }
}
