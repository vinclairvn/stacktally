import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, createHmac } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { applyAndWrite, ensureWorkspace } from '../src/server/store.js';
import { addLogo } from '../src/server/logos.js';
import { createServer } from '../src/server/server.js';

const windows = process.platform === 'win32';
const user = process.env.STACKTALLY_OTHER_USER;
const skip = process.platform === 'darwin' ? 'macOS CI does not provision a second account'
  : process.env.STACKTALLY_CROSS_USER !== '1' ? 'requires STACKTALLY_CROSS_USER=1 on a disposable runner'
  : false;
// With the flag on (CI), a missing account is a failure, not a skip: a green run must mean the check ran.
if (!skip && (!user || (windows && !process.env.STACKTALLY_OTHER_PASSWORD)))
  test('cross-user prerequisites are present when STACKTALLY_CROSS_USER=1', () => { assert.fail('STACKTALLY_OTHER_USER' + (windows ? ' and STACKTALLY_OTHER_PASSWORD' : '') + ' must be set'); });

// This function runs in a standalone Node process. Return only a case number,
// including on unexpected success. Never transfer file contents or response bodies.
async function probe({ user, dir, entries, wide, port, htmlHash, healthProof }) {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const crypto = require('node:crypto');
  if (os.userInfo().username.toLowerCase() !== user.toLowerCase()) return 10;
  if (process.platform === 'win32') {
    const groups = require('node:child_process').execFileSync('whoami.exe', ['/groups', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
    if (!groups.includes('"S-1-5-32-545"') || groups.includes('"S-1-5-32-544"')) return 10;
  } else if (process.getuid() === 0) return 10;
  if (fs.readFileSync(path.join(dir, 'sample.svg'), 'utf8') !== '<svg></svg>') return 11;
  for (const [i, entry] of entries.entries()) {
    try {
      const target = path.join(dir, entry);
      if (entry === 'data') fs.readdirSync(target);
      else fs.readFileSync(target);
      if (!wide) return 20 + i;
    } catch (error) {
      if (wide || !['EACCES', 'EPERM'].includes(error.code)) return 20 + i;
    }
  }
  if (wide) return 0;

  const get = (route, init) => fetch('http://127.0.0.1:' + port + route,
    { redirect: 'error', signal: AbortSignal.timeout(10000), ...init });
  const publicHeaders = response => [...response.headers].every(([name, value]) =>
    !/cookie|authorization|token|credential|stacktally/i.test(name) && !/[A-Za-z0-9_-]{43,}/.test(value));
  const page = await get('/');
  if (page.status !== 200 || !publicHeaders(page) ||
      crypto.createHash('sha256').update(Buffer.from(await page.arrayBuffer())).digest('hex') !== htmlHash) return 12;
  const health = await get('/api/health');
  const data = await health.json();
  if (health.status !== 200 || !publicHeaders(health) || Object.keys(data).sort().join(',') !== 'name,proof' ||
      data.name !== 'stacktally' || data.proof !== healthProof) return 13;
  const routes = ['/api/db', '/api/info', '/api/logos/sample.svg', '/api/pair/new'];
  for (const [i, route] of routes.entries()) {
    const init = route.endsWith('/new') ? { method: 'POST', headers: { 'x-stacktally': '1' }, body: '{}' } : {};
    const response = await get(route, init);
    if (response.status !== 401) return 14 + i;
    await response.body.cancel();
  }
  return 0;
}

// Windows PowerShell 5.1 must load its own modules: a PSModulePath inherited from pwsh (as on CI) hides
// Microsoft.PowerShell.Security, so ConvertTo-SecureString is not found.
function windowsPowerShellEnv() {
  const env = { ...process.env, PROBE_NODE: process.execPath };
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
  return env;
}

async function asOther(scratch, args) {
  const script = 'probe.cjs';
  fs.writeFileSync(path.join(scratch, script),
    '(' + probe.toString() + ')(' + JSON.stringify({ user, ...args }) +
    ').catch(() => 99).then(code => {' + // on Windows the result waits until the launcher holds this process: Start-Process fails on one that has already exited
    (windows ? ' const fs = require("node:fs"), end = Date.now() + 60000; while (!fs.existsSync("held") && Date.now() < end) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);' : '') +
    ' process.exitCode = code; });');
  if (windows) fs.rmSync(path.join(scratch, 'held'), { force: true });
  if (!windows) fs.chmodSync(path.join(scratch, script), 0o644);
  const run = promisify(execFile);
  try {
    if (windows) {
      const command = [
        "$ErrorActionPreference = 'Stop'",
        '$secret = ConvertTo-SecureString $env:STACKTALLY_OTHER_PASSWORD -AsPlainText -Force',
        "$credential = [PSCredential]::new(($env:COMPUTERNAME + '\\' + $env:STACKTALLY_OTHER_USER), $secret)",
        'Remove-Item Env:STACKTALLY_OTHER_PASSWORD',
        "$child = Start-Process -Credential $credential -FilePath $env:PROBE_NODE -WorkingDirectory (Get-Location).Path -ArgumentList 'probe.cjs' -WindowStyle Hidden -PassThru",
        '$null = $child.Handle', // without it the exit code is lost
        "New-Item -ItemType File -Path held | Out-Null",
        '$child.WaitForExit()',
        'exit $child.ExitCode',
      ].join('\n');
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
        { cwd: scratch, windowsHide: true, env: windowsPowerShellEnv() });
    } else {
      await run('sudo', ['-n', '-u', user, '--', process.execPath, script], { cwd: scratch });
    }
  } catch (error) {
    const cases = { 10: 'OS identity', 11: 'public fixture', 12: 'public HTML', 13: 'public health',
      14: '/api/db', 15: '/api/info', 16: 'logo endpoint', 17: 'pair creation', 99: 'probe I/O' };
    // The launcher's own first error line helps diagnose a failed launch; it never holds the password (removed from env above).
    const known = cases[error.code] || args.entries[error.code - 20];
    const why = known ? '' : ': ' + (String(error.stderr || error.message).split(String.fromCharCode(10)).map(l => l.trim()).find(Boolean) || '');
    assert.fail('Second-account check failed at ' + (cases[error.code] || args.entries[error.code - 20] || 'process launch') +
      ' (exit ' + error.code + ')' + (why || ''));
  }
}

async function seed(dir) {
  ensureWorkspace(dir);
  applyAndWrite(dir, [{ op: 'upsert', c: 'providers', id: 'prov_sample', set: { name: 'Sample', kind: 'saas' } }], 'test', 0);
  await addLogo({ dir, name: 'Sample', file: path.join(dir, 'sample.svg') });
}

function entries(dir) {
  const backups = fs.readdirSync(path.join(dir, 'backups'));
  assert.ok(backups.length > 0);
  return ['data', 'data/stacktally.json', '.stacktally/server.json', 'logos/sample.svg', ...backups.map(n => 'backups/' + n)];
}

function grantUsersRead(dir) {
  execFileSync('icacls.exe', [dir, '/grant:r', '*S-1-5-32-545:(OI)(CI)RX'], { stdio: 'ignore' });
}

for (const kind of ['new', 'upgraded']) {
  test('second OS account cannot access workspace (' + kind + ')', { skip }, async t => {
    assert.notEqual(os.userInfo().username.toLowerCase(), user.toLowerCase());
    const scratch = fs.mkdtempSync(path.join(windows ? (process.env.PUBLIC || 'C:/Users/Public') : '/tmp', 'stacktally-cross-user-'));
    t.after(() => fs.rmSync(scratch, { recursive: true, force: true }));
    if (windows) grantUsersRead(scratch);
    else fs.chmodSync(scratch, 0o755);

    const dir = path.join(scratch, 'workspace');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'sample.svg'), '<svg></svg>');
    if (!windows) {
      fs.chmodSync(dir, 0o755);
      fs.chmodSync(path.join(dir, 'sample.svg'), 0o644);
    }
    if (kind === 'new') {
      await seed(dir);
    } else {
      // Copy data from the normal write path into a root the app has never opened.
      const original = path.join(scratch, 'original');
      fs.mkdirSync(original);
      fs.copyFileSync(path.join(dir, 'sample.svg'), path.join(original, 'sample.svg'));
      await seed(original);
      for (const folder of ['data', 'backups', '.stacktally', 'logos']) {
        fs.cpSync(path.join(original, folder), path.join(dir, folder), { recursive: true });
      }
      fs.writeFileSync(path.join(dir, '.stacktally/server.json'), '{}');
      if (windows) {
        grantUsersRead(dir);
        // Replace copied DACLs with inherited permissions, including on the children.
        execFileSync('icacls.exe', [path.join(dir, '*'), '/reset', '/T'], { stdio: 'ignore' });
      } else {
        fs.chmodSync(dir, 0o777);
        for (const name of fs.readdirSync(dir, { recursive: true })) {
          const file = path.join(dir, name);
          fs.chmodSync(file, fs.statSync(file).isDirectory() ? 0o777 : 0o666);
        }
      }
      await asOther(scratch, { dir, entries: entries(dir), wide: true });
    }

    const server = createServer(dir);
    const port = await server.start(0);
    try {
      const targets = entries(dir);
      // A missing target must never count as a successful denial.
      for (const file of targets.slice(1)) assert.ok(fs.statSync(path.join(dir, file)).size > 0);
      const html = fs.readFileSync(new URL('../ui/index.html', import.meta.url));
      const htmlHash = createHash('sha256').update(html).digest('hex');
      const healthProof = createHmac('sha256', server.token).update('').digest('hex');
      await asOther(scratch, { dir, entries: targets, port, htmlHash, healthProof });
      // The owner still has full access: files read, and the API answers with the owner's credential.
      for (const file of targets.slice(1)) assert.ok(fs.readFileSync(path.join(dir, file)).length > 0);
      const own = await fetch('http://127.0.0.1:' + port + '/api/db', { headers: { 'x-stacktally-token': server.token } });
      assert.equal(own.status, 200, 'the owner can still read the workspace through the API');
      assert.equal(typeof (await own.json()).text, 'string');
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  });
}
