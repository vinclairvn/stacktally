// The desktop icon opens this copy with this data folder, and is made only from a real folder (not npx's temporary one).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shortcutService } from '../src/server/shortcut.js';
import { defaultDataDir } from '../src/server/store.js';

function place(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'st-icon-')), root = path.join(base, 'stacktally'), desktop = path.join(base, 'Desktop');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  fs.mkdirSync(root); fs.mkdirSync(desktop);
  for (const f of ['start.cmd', 'start.sh']) fs.writeFileSync(path.join(root, f), 'x');
  return { base, root, desktop };
}

test('Windows: one PowerShell call, the paths in its environment only, --data only for a folder other than the usual one', async (t) => {
  const { base, root, desktop } = place(t), calls = [];
  const run = async (file, args, env) => { calls.push({ file, args, env }); fs.writeFileSync(env.ST_LNK, 'lnk'); return { stdout: '' }; };
  const own = shortcutService(defaultDataDir(), { platform: 'win32', root, desktop, run });
  assert.deepEqual(await own.status(), { can: true, made: false });
  await own.make();
  assert.equal(calls[0].env.ST_ARGS, '--background', 'no window; the usual data folder needs no flag');
  assert.equal(calls[0].env.ST_TARGET, path.join(root, 'start.cmd'));
  assert.equal(calls[0].env.ST_LNK, path.join(desktop, 'StackTally.lnk'));
  assert.ok(!calls[0].args.join(' ').includes(root), 'no path inside the script');
  assert.deepEqual(await own.status(), { can: true, made: true });
  const other = path.join(base, 'my data & co');
  await shortcutService(other, { platform: 'win32', root, desktop, run }).make();
  assert.equal(calls[1].env.ST_ARGS, '--background --data "' + other + '"');
});

test('macOS and Linux: a file that starts start.sh with the data folder', async (t) => {
  const { base, root, desktop } = place(t), data = path.join(base, 'data');
  await shortcutService(data, { platform: 'darwin', root, desktop }).make();
  assert.equal(fs.readFileSync(path.join(desktop, 'StackTally.command'), 'utf8'), '#!/bin/sh\nexec "' + path.join(root, 'start.sh') + '" --background --data "' + data + '"\n');
  await shortcutService(data, { platform: 'linux', root, desktop }).make();
  assert.match(fs.readFileSync(path.join(desktop, 'stacktally.desktop'), 'utf8'), /^\[Desktop Entry\][\s\S]*Exec=".*start\.sh" --background --data "/);
});

test('no icon from npx or from a folder without the launcher', async (t) => {
  const { root, desktop } = place(t);
  for (const where of [path.join(os.tmpdir(), '_npx', 'abc'), path.join(root, 'nothing')]) {
    const s = shortcutService(defaultDataDir(), { platform: 'win32', root: where, desktop, run: async () => assert.fail('nothing runs') });
    assert.deepEqual(await s.status(), { can: false, made: false });
    await assert.rejects(s.make(), { code: 'temporary_install' });
  }
});
