import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveTool, run, runCommand } from '../src/adapters/run.js';

test('skip planted executable in cwd, including an absolute PATH entry', () => {
  const old = process.cwd();
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-tool-'));
  try {
    process.chdir(dir);
    writeFileSync(process.platform === 'win32' ? 'fake.exe' : 'fake', '', { mode: 0o700 });
    assert.equal(resolveTool('fake', ['', '.', dir].join(path.delimiter)), null);
  } finally {
    process.chdir(old);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('resolve only a recognized npm shim target', { skip: process.platform !== 'win32' }, t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fake-shim-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const shim = path.join(dir, 'fake.cmd');
  writeFileSync(shim, 'echo invalid');
  assert.equal(resolveTool('fake', dir), null);
  const script = path.join(dir, 'node_modules', 'fake', 'cli.js');
  mkdirSync(path.dirname(script), { recursive: true });
  writeFileSync(script, '');
  writeFileSync(shim, '"%_prog%" "%dp0%\\node_modules\\fake\\cli.js" %*');
  assert.deepEqual(resolveTool('fake', dir), { file: process.execPath, args: [script] });
  // npm's shim for a package that ships a native program, as Claude Code does
  const native = path.join(dir, 'node_modules', 'fake', 'bin', 'fake.exe');
  mkdirSync(path.dirname(native), { recursive: true });
  writeFileSync(native, '');
  writeFileSync(shim, '"%dp0%\\node_modules\\fake\\bin\\fake.exe"   %*');
  assert.deepEqual(resolveTool('fake', dir), { file: native, args: [] });
});

const file = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a running program ends together with what it started', async () => {
  const tool = { file: process.execPath, args: [file, 'tree'] };
  const result = await run(tool, [], { protocol: message => message && { ok: true, pid: message } });
  assert.ok(result.pid > 0);
  for (let i = 0; i < 40 && alive(result.pid); i++) await new Promise(done => setTimeout(done, 50));
  assert.equal(alive(result.pid), false);
});

test("the user's own status line keeps its environment, folder and background work", async t => {
  process.env.STACKTALLY_TEST_PRIVATE = 'kept';
  t.after(() => { delete process.env.STACKTALLY_TEST_PRIVATE; });
  const result = await runCommand('"' + process.execPath + '" "' + file + '" status', '');
  const seen = JSON.parse(result.stdout.toString());
  t.after(() => { try { process.kill(seen.pid, 'SIGKILL'); } catch { /* already gone */ } });
  assert.equal(seen.value, 'kept');
  assert.equal(seen.cwd, process.cwd());
  assert.equal(alive(seen.pid), true);
});
