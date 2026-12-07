// The release zip builder: only regular files, and only safe names inside the archive.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listEntries, makeZip, checkArchiveName } from '../scripts/build-release.js';

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-rel-'));
  for (const d of ['bin', 'src', 'ui', 'assets', 'scripts/launch']) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const f of ['bin/stacktally.js', 'src/a.js', 'ui/index.html', 'assets/x.svg', 'package.json', 'README.md', 'LICENSE', 'CHANGELOG.md', 'scripts/launch/start.cmd', 'scripts/launch/stop.cmd', 'scripts/launch/start.sh', 'scripts/launch/stop.sh']) fs.writeFileSync(path.join(root, f), 'x');
  return root;
}

test('listEntries takes every regular file of a clean tree', () => {
  const entries = listEntries(tree());
  assert.equal(entries.length, 12);
  assert.ok(entries.every((e) => /^stacktally-[^/]+\/[^/]/.test(e.name)));
  assert.ok(makeZip(entries).length > 100);
});

test('a symlink inside an included folder stops the build with a clear error', (t) => {
  const root = tree(), outside = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-rel-outside-')); fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
  let made = false;
  try { fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'src', 'link.js'), 'file'); made = true; } catch { }
  if (!made) { try { fs.symlinkSync(outside, path.join(root, 'src', 'linkdir'), 'junction'); made = true; } catch { } }
  if (!made) { t.skip('symlinks are not permitted here'); return; }
  assert.throws(() => listEntries(root), /refuses a symlink/);
});

test('a symlinked top-level file stops the build too', (t) => {
  const root = tree(), outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-rel-outside-')), 'license.txt'); fs.writeFileSync(outside, 'x');
  fs.rmSync(path.join(root, 'LICENSE'));
  try { fs.symlinkSync(outside, path.join(root, 'LICENSE'), 'file'); } catch { t.skip('symlinks are not permitted here'); return; }
  assert.throws(() => listEntries(root), /refuses a symlink/);
});

test('archive names: relative, forward slashes, no .. segments', () => {
  assert.equal(checkArchiveName('stacktally-0.1.0/bin/stacktally.js'), 'stacktally-0.1.0/bin/stacktally.js');
  for (const bad of ['../x', 'a/../b', '/etc/passwd', 'C:/x', 'C:\\x', 'a\\b', 'a//b', 'a/', '', 'a\0b']) assert.throws(() => checkArchiveName(bad), /refuses the archive name/, JSON.stringify(bad));
  assert.throws(() => makeZip([{ name: '../evil', file: __filename_for_test(), exec: false }]), /refuses the archive name/);
});
function __filename_for_test() { return new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'); }
