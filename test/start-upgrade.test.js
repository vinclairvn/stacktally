import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/stacktally.js', import.meta.url));
for (const scenario of ['default', 'nested', 'junction']) {
  test('start opens a missing workspace through ' + scenario, async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-start-'));
    const env = { ...process.env, LOCALAPPDATA: home, HOME: home, USERPROFILE: home,
      TMP: home, TEMP: home, TMPDIR: home, STACKTALLY_LANG: 'en', STACKTALLY_DATA: '' };
    const args = [cli, 'start', '--port', '0', '--no-open'];
    let dir = path.join(home, process.platform === 'win32' ? 'StackTally' : '.stacktally');
    if (scenario !== 'default') {
      let parent = home;
      if (scenario === 'junction') {
        parent = path.join(home, 'alias');
        const real = path.join(home, 'physical');
        fs.mkdirSync(real);
        fs.symlinkSync(real, parent, 'junction');
      }
      dir = path.join(parent, 'new', 'nested');
      args.push('--data', dir);
    }
    const child = spawn(process.execPath, args, { env });
    const closed = once(child, 'close');
    t.after(async () => {
      child.kill();
      await closed;
      fs.rmSync(home, { recursive: true, force: true });
    });
    let out = '', err = '';
    child.stderr.on('data', data => { err += data; });
    const ready = new Promise(resolve => child.stdout.on('data', data => {
      out += data;
      if (out.includes('#pair=')) resolve(true);
    }));
    const timeout = setTimeout(() => child.kill(), 60000);
    t.after(() => clearTimeout(timeout));
    assert.ok(await Promise.race([ready, closed.then(() => false)]), err);
    assert.ok(fs.statSync(path.join(dir, 'data', 'stacktally.json')).isFile());
  });
}
