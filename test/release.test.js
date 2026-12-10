// The release zip builder: only regular files, and only safe names inside the archive.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { listEntries, makeZip, checkArchiveName, INCLUDE_FILES } from '../scripts/build-release.js';

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-rel-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function tree(t) {
  const root = temp(t);
  for (const d of ['bin', 'src', 'ui', 'assets', 'scripts/launch', '.github']) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const f of ['bin/stacktally.js', 'src/a.js', 'ui/index.html', 'assets/x.svg', 'package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', '.github/SECURITY.md', 'scripts/launch/start.cmd', 'scripts/launch/stop.cmd', 'scripts/launch/start.sh', 'scripts/launch/stop.sh']) fs.writeFileSync(path.join(root, f), 'x');
  execFileSync('git', ['init', '-q'], { cwd: root });
  fs.writeFileSync(path.join(root, '.gitignore'), '*.log\n');
  execFileSync('git', ['-c', 'core.autocrlf=false', 'add', '.'], { cwd: root });
  fs.writeFileSync(path.join(root, 'assets', 'ignored.log'), 'synthetic');
  return root;
}

test('listEntries takes only tracked release files, omitting ignored files', (t) => {
  const entries = listEntries(tree(t));
  assert.equal(entries.length, 13);
  assert.ok(entries.every((e) => /^stacktally-[^/]+\/[^/]/.test(e.name)));
  assert.ok(makeZip(entries).length > 100);
});

test('a symlink inside an included folder stops the build with a clear error', (t) => {
  const root = tree(t), outside = temp(t); fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  // Replace a tracked file, or its tracked parent directory on Windows.
  fs.unlinkSync(path.join(root, 'src', 'a.js'));
  let made = false;
  try { fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'src', 'a.js'), 'file'); made = true; } catch { }
  if (!made) { try { fs.rmdirSync(path.join(root, 'src')); fs.symlinkSync(outside, path.join(root, 'src'), 'junction'); made = true; } catch { } }
  if (!made) { t.skip('symlinks are not permitted here'); return; }
  assert.throws(() => listEntries(root), /refuses a symlink/);
});

test('a symlinked top-level file stops the build too', (t) => {
  const root = tree(t), outside = path.join(temp(t), 'license.txt'); fs.writeFileSync(outside, 'x');
  fs.rmSync(path.join(root, 'LICENSE'));
  try { fs.symlinkSync(outside, path.join(root, 'LICENSE'), 'file'); }
  catch (error) {
    if (!['EPERM', 'EACCES'].includes(error.code)) throw error;
    // A Windows checkout with core.symlinks=false materializes an indexed link as a text file.
    const target = path.relative(root, outside).split(path.sep).join('/');
    fs.writeFileSync(path.join(root, 'LICENSE'), target);
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: root, input: target, encoding: 'utf8' }).trim();
    execFileSync('git', ['update-index', '--cacheinfo', '120000,' + blob + ',LICENSE'], { cwd: root });
  }
  assert.throws(() => listEntries(root), /refuses a symlink/);
});

test('archive names: relative, forward slashes, no .. segments', () => {
  assert.equal(checkArchiveName('stacktally-0.1.0/bin/stacktally.js'), 'stacktally-0.1.0/bin/stacktally.js');
  for (const bad of ['../x', 'a/../b', '/etc/passwd', 'C:/x', 'C:\\x', 'a\\b', 'a//b', 'a/', '', 'a\0b']) assert.throws(() => checkArchiveName(bad), /refuses the archive name/, JSON.stringify(bad));
  assert.throws(() => makeZip([{ name: '../evil', file: __filename_for_test(), exec: false }]), /refuses the archive name/);
});
function __filename_for_test() { return new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'); }

test('every local file the README links to for privacy and licensing ships in the zip', () => {
  const readme = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const links = [...readme.matchAll(/\]\(([^)#\s]+\.md|LICENSE)(?:#[^)]*)?\)/g)].map((m) => m[1]).filter((l) => /SECURITY|LICENSE|CHANGELOG/.test(l));
  assert.ok(links.includes('.github/SECURITY.md'));
  for (const link of links) assert.ok(INCLUDE_FILES.includes(link), link + ' is linked from README but not packaged');
});
