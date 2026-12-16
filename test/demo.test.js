// The demo workspace: where it is built, what it refuses to overwrite, and `stacktally demo` end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildDemo, demoDir, DemoError } from '../src/demo.js';
import { userDataDir } from '../src/server/store.js';
import { createServer } from '../src/server/server.js';
import { core } from '../src/core/index.js';
import { paths, ensureWorkspace, applyAndWrite } from '../src/server/store.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-demo-test-'));

test('the default demo folder is per user, next to the data folder and not in the shared temp folder', () => {
  assert.equal(demoDir(), userDataDir() + '-demo');
  assert.match(path.basename(demoDir()), /^\.?[Ss]tack[Tt]ally-demo$/);
  assert.notEqual(path.dirname(demoDir()), os.tmpdir());
  assert.ok(!demoDir().startsWith(userDataDir() + path.sep), 'not inside the real data folder');
});

test('buildDemo refuses a folder that is a symlink, and leaves the target alone', (t) => {
  const target = tmp(), link = path.join(tmp(), 'demo');
  try { fs.symlinkSync(target, link, 'junction'); } catch { t.skip('symlinks are not permitted here'); return; }
  assert.throws(() => buildDemo(link), (e) => e instanceof DemoError && /link|symlink/.test(e.message));
  assert.deepEqual(fs.readdirSync(target), []);
});

test('buildDemo refuses an existing folder that holds something that is not a demo', () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine');
  assert.throws(() => buildDemo(dir), DemoError);
  assert.deepEqual(fs.readdirSync(dir), ['notes.txt']);
});

test('buildDemo writes a valid, marked workspace and can rebuild over its own demo', () => {
  const dir = path.join(tmp(), 'w'), r = buildDemo(dir);
  assert.equal(r.file, paths(dir).data);
  const db = JSON.parse(fs.readFileSync(r.file, 'utf8'));
  assert.equal(db.meta.demo, true); assert.equal(core.validate(db).ok, true); assert.ok(r.records > 40);
  assert.ok(db.subscriptions.length >= 5);
  assert.doesNotThrow(() => buildDemo(dir));
});

test('buildDemo never overwrites a workspace that is not a demo, with either file name', () => {
  const dir = tmp(); ensureWorkspace(dir);
  applyAndWrite(dir, [{ op: 'upsert', c: 'providers', id: 'prov_mine', set: { name: 'Mine', kind: 'saas' } }], 'test', 0);
  const before = fs.readFileSync(paths(dir).data, 'utf8');
  assert.throws(() => buildDemo(dir), DemoError);
  assert.equal(fs.readFileSync(paths(dir).data, 'utf8'), before);
  const old = tmp(); fs.mkdirSync(path.join(old, 'data')); fs.writeFileSync(paths(old).legacy, JSON.stringify(core.emptyDb()));
  assert.throws(() => buildDemo(old), DemoError);
  assert.equal(fs.existsSync(paths(old).legacy), true);
  const broken = tmp(); fs.mkdirSync(path.join(broken, 'data')); fs.writeFileSync(paths(broken).data, '{ nope');
  assert.throws(() => buildDemo(broken), DemoError);
  assert.equal(fs.readFileSync(paths(broken).data, 'utf8'), '{ nope');
});

test('`stacktally demo --no-open` builds the demo, serves it, and stop shuts it down', async () => {
  const dir = path.join(tmp(), 'demo');
  const child = spawn(process.execPath, [CLI, 'demo', '--no-open', '--port', '0', '--data', dir], { env: { ...process.env, STACKTALLY_LANG: '' } });
  let out = ''; child.stdout.on('data', (c) => { out += c; });
  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('no start line: ' + out)), 15000);
      const poll = setInterval(() => { const m = /running at (http:\/\/127\.0\.0\.1:\d+\/)/.exec(out); if (m) { clearTimeout(timer); clearInterval(poll); resolve(m[1]); } }, 50);
      child.on('exit', () => { clearTimeout(timer); clearInterval(poll); reject(new Error('exited early: ' + out)); });
    });
    assert.match(out, /Demo workspace/);
    const health = await (await fetch(url + 'api/health')).json();
    assert.equal(health.name, 'stacktally'); assert.equal(health.dataDir, undefined, 'public health does not reveal the workspace path');
    assert.equal((await fetch(url + 'api/db')).status, 401, 'the demo API needs pairing too');
    assert.equal((await fetch(url)).status, 200);
    const db = JSON.parse(fs.readFileSync(paths(dir).data, 'utf8'));
    assert.equal(db.meta.demo, true);
  } finally {
    const stop = spawnSync(process.execPath, [CLI, 'stop', '--data', dir], { encoding: 'utf8' });
    await new Promise((r) => { if (child.exitCode != null) r(); else { child.on('exit', r); setTimeout(() => { child.kill(); r(); }, 5000); } });
    assert.match(stop.stdout, /Stopped stacktally/);
  }
});

test('`stacktally demo --data <real workspace>` refuses and leaves it alone', () => {
  const dir = tmp(); ensureWorkspace(dir);
  applyAndWrite(dir, [{ op: 'upsert', c: 'providers', id: 'prov_mine', set: { name: 'Mine', kind: 'saas' } }], 'test', 0);
  const before = fs.readFileSync(paths(dir).data, 'utf8');
  const r = spawnSync(process.execPath, [CLI, 'demo', '--no-open', '--data', dir], { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: '' } });
  assert.equal(r.status, 1); assert.match(r.stderr, /real data/);
  assert.equal(fs.readFileSync(paths(dir).data, 'utf8'), before);
});

test('`stacktally demo --data <running real workspace>` refuses instead of reusing it', async () => {
  const dir = tmp(); ensureWorkspace(dir);
  applyAndWrite(dir, [{ op: 'upsert', c: 'providers', id: 'prov_mine', set: { name: 'Mine', kind: 'saas' } }], 'test', 0);
  const s = createServer(dir); await s.start(0);
  try {
    const r = spawnSync(process.execPath, [CLI, 'demo', '--no-open', '--data', dir], { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: '' } });
    assert.equal(r.status, 1); assert.match(r.stderr, /real data/); assert.doesNotMatch(r.stdout, /already running/);
  } finally { await new Promise((res) => s.close(res)); }
});

test('the demo has usage readings for Claude and for another provider, and `summary --json` lists both through usageStatus', (t) => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  buildDemo(dir, { lang: 'en' });
  const r = spawnSync(process.execPath, [CLI, 'summary', '--json', '--data', dir], { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: 'en' } });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const providers = new Set(out.usage.map((u) => u.provider));
  assert.ok(providers.has('Anthropic') && providers.has('OpenAI'), 'both providers are listed: ' + [...providers]);
  assert.ok(out.usage.every((u) => ['ready', 'low', 'limit', 'unknown'].includes(u.state) && u.observedAt != null));
  assert.ok(out.claude.length >= 1 && out.claude.every((c) => /^(ready|low|limited|no_pct|no_data|likely_reset)$/.test(c.state)), 'the old claude key keeps the old state names for one release');
});

test('summary JSON preserves Claude membership and legacy quota states', (t) => {
  const dir = tmp(); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ensureWorkspace(dir);
  const ops = [];
  function add(c, id, set) { ops.push({ op: 'upsert', c, id, set }); }
  add('providers', 'prov_anthropic', { name: 'Renamed', kind: 'ai' });
  add('providers', 'prov_other', { name: 'Claude tools', kind: 'ai' });
  const now = Date.now();
  for (const state of ['no_data', 'limited', 'no_pct', 'likely_reset', 'other']) {
    const id = 'acct_' + state;
    add('accounts', id, state === 'no_data' ? { providerId: 'prov_other', platform: 'claude' }
      : { providerId: state === 'other' ? 'prov_other' : 'prov_anthropic' });
    if (state === 'no_data') continue;
    add('usageObs', 'uo_' + state, { accountId: id, observedAt: core.isoVN(now - (state === 'likely_reset' ? 10 * core.DAY : 0)),
      resetWeekday: (core.vn(now).wd + 2) % 7, weekPct: state === 'no_pct' ? null : 100 });
  }
  applyAndWrite(dir, ops, 'test', 0);
  const r = spawnSync(process.execPath, [CLI, 'summary', '--json', '--data', dir], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const { claude, usage } = JSON.parse(r.stdout);
  const states = rows => Object.fromEntries(rows.map(row => [row.who, row.state]));
  assert.deepEqual(states(claude), { acct_no_data: 'no_data', acct_limited: 'limited', acct_no_pct: 'no_pct', acct_likely_reset: 'likely_reset' });
  assert.deepEqual(states(usage), { acct_limited: 'limit', acct_no_pct: 'unknown', acct_likely_reset: 'unknown', acct_other: 'limit' });
});
