import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { core } from '../src/core/index.js';
import { ensureWorkspace, applyAndWrite } from '../src/server/store.js';

function prefs() {
  return { os: false, ntfy: { on: false, url: '' }, webhook: { on: false, url: '' }, updateCheck: false };
}
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-reminders-'));
  ensureWorkspace(dir);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const now = Date.UTC(2026, 8, 1);
const plan = { name: 'Example member@example.test 4321', providerId: 'prov_demo', status: 'active',
  cycle: 'one-time', nextRenewalAt: '2026-09-05', price: { amount: 12, currency: 'USD' } };
const ops = [{ op: 'upsert', c: 'providers', id: 'prov_demo', set: { name: 'Demo', kind: 'saas' } },
  { op: 'upsert', c: 'subscriptions', id: 'sub_demo', set: plan }];
const setting = value => ({ op: 'setting', key: 'notifications', value });

test('notification URLs are HTTPS-only and private across validation, audit, import and export', () => {
  const n = prefs(), privatePart = 'ghp_' + 'x'.repeat(22);
  n.webhook = { on: true, url: 'https://example.test/' + privatePart };
  const { db } = core.applyOps(core.emptyDb(), [setting(n)], 'ui');
  assert.equal(core.validate(db).ok, true);
  assert.ok(!JSON.stringify(db.audit).includes(privatePart));
  assert.ok(!core.exportJson(db).includes(privatePart));
  // Older versions allowed arbitrary settings and copied their values into the audit.
  const legacy = structuredClone(db);
  Object.assign(legacy.audit.at(-1), { before: n, after: n, note: n.webhook.url });
  assert.ok(!core.exportJson(legacy).includes(privatePart));
  assert.ok(!JSON.stringify(core.migrate(legacy).audit).includes(privatePart));
  assert.ok(!core.mergeOps(core.emptyDb(), db, true).replacement.settings.notifications?.webhook.on);
  db.settings.notifications.webhook.url = 'http://example.test/' + privatePart;
  assert.equal(core.validate(db).ok, false);
  assert.ok(!JSON.stringify(core.validate(db)).includes(privatePart));
  db.settings.notifications.webhook.url = '';
  assert.equal(core.validate(db).ok, false);
});

test('disabled channels do nothing, a restart and concurrent ticks do not repeat a claimed reminder', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  const dir = workspace(t), calls = [], native = [];
  const deps = { now: () => now, fetch: async (url, init) => { calls.push([url, init]); return new Response(); },
    notify: async msg => { native.push(msg); } };
  applyAndWrite(dir, ops, 'cli', 0);
  const service = reminderService(dir, '1.0.0', deps);
  await service.tick();
  assert.deepEqual(service.sent(), []);
  assert.deepEqual(calls, []);
  const n = prefs();
  n.os = true;
  for (const channel of ['webhook', 'ntfy']) n[channel] = { on: true, url: 'https://example.test/' + channel };
  applyAndWrite(dir, [setting(n)], 'cli', 1);
  await Promise.all([service.tick(), service.tick()]);
  await reminderService(dir, '1.0.0', deps).tick();
  assert.equal(native.length, 1);
  assert.equal(calls.length, 2);
  for (const [, init] of calls) {
    assert.doesNotMatch(init.body, /@|4321/);
    assert.match(init.body, /12/);
    assert.equal(init.redirect, 'error');
  }
  const payload = JSON.parse(calls.find(([url]) => url.endsWith('/webhook'))[1].body);
  assert.deepEqual(Object.keys(payload).sort(), ['at', 'body', 'kind', 'title']);
  assert.equal(service.sent().length, 1);
});

test('OS commands keep notification text out of executable scripts', async () => {
  const { osCommand } = await import('../src/server/reminders.js');
  const title = 'literal "$name" & <angle>', body = "text ' body";
  for (const platform of ['win32', 'darwin', 'linux']) {
    const cmd = osCommand(platform, { title, body });
    const other = osCommand(platform, { title: 'other', body: 'message' });
    assert.equal(cmd.file, other.file);
    assert.deepEqual(cmd.args.filter(x => x !== title && x !== body), other.args.filter(x => x !== 'other' && x !== 'message'));
    assert.ok(cmd.input ? JSON.parse(cmd.input).title === title : cmd.args.includes(title));
  }
});

test('doctor and server share the daily release check including failed attempts', async t => {
  const { checkUpdate } = await import('../src/server/reminders.js');
  const dir = workspace(t), n = prefs(), calls = [];
  let tm = now;
  const deps = { now: () => tm, fetch: async (url, init) => {
    calls.push([url, init]);
    if (calls.length === 2) throw new Error('offline');
    return Response.json({ tag_name: 'v1.10.0', html_url: 'https://example.test/ignored' });
  } };
  assert.equal(await checkUpdate(dir, '1.2.0', deps), null);
  assert.equal(calls.length, 0);
  n.updateCheck = true;
  applyAndWrite(dir, [setting(n)], 'cli', 0);
  const update = await checkUpdate(dir, '1.2.0', deps);
  assert.equal(update.version, '1.10.0');
  assert.match(update.url, /^https:\/\/github\.com\/vinclairvn\/stacktally\/releases\//);
  assert.deepEqual(await checkUpdate(dir, '1.2.0', deps), update);
  assert.equal(calls[0][0], 'https://api.github.com/repos/vinclairvn/stacktally/releases/latest');
  assert.equal(calls[0][1].headers['User-Agent'], 'stacktally/1.2.0');
  tm += core.DAY - 1;
  await checkUpdate(dir, '1.2.0', deps);
  assert.equal(calls.length, 1);
  tm++;
  await checkUpdate(dir, '1.2.0', deps);
  await checkUpdate(dir, '1.2.0', deps);
  assert.equal(calls.length, 2);
});

test('the authenticated test sends the preview for the saved revision and leaves live claims alone', async t => {
  const { createServer } = await import('../src/server/server.js');
  const dir = workspace(t), sent = [];
  const server = createServer(dir, { reminders: { fetch: async (url, init) => {
    sent.push([url, init.body]); return new Response();
  } } });
  const port = await server.start(0), url = 'http://127.0.0.1:' + port;
  const headers = { 'x-stacktally-token': server.token, 'x-stacktally': '1', 'content-type': 'application/json' };
  const post = (route, body) => fetch(url + route, { headers, method: 'POST', body: JSON.stringify(body) });
  try {
    assert.equal((await post('/api/reminders/test', { baseRev: 0 })).status, 422);
    const n = prefs();
    for (const k of ['webhook', 'ntfy']) n[k] = { on: true, url: 'https://example.test/' + k };
    assert.equal((await post('/api/ops', { baseRev: 0, ops: [setting(n)] })).status, 200);
    const { example, rev } = await (await fetch(url + '/api/reminders/status', { headers })).json();
    assert.equal((await post('/api/reminders/test', { baseRev: 0 })).status, 409);
    assert.deepEqual(sent, []);
    assert.equal((await post('/api/reminders/test', { baseRev: rev })).status, 200);
    assert.deepEqual(JSON.parse(sent.find(([u]) => u.endsWith('/webhook'))[1]), example);
    assert.equal(sent.find(([u]) => u.endsWith('/ntfy'))[1], core.reminderText(example));
    assert.deepEqual((await (await fetch(url + '/api/reminders/sent', { headers })).json()).sent, []);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('a full sent log keeps live claims and drops entries at the retention boundary', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  const dir = workspace(t);
  applyAndWrite(dir, ops, 'cli', 0);
  const db = core.applyOps(core.emptyDb(), ops, 'test').db, [due] = core.dueReminders(db, now);
  const file = path.join(dir, 'data', 'reminders-sent.json');
  const rows = Array.from({ length: 500 }, (_, i) => ({ key: 'sample-' + i, time: now, until: now + core.DAY }));
  fs.writeFileSync(file, JSON.stringify(rows));
  const service = reminderService(dir, '1.0.0', { now: () => now });
  assert.equal(service.browserClaim(due.key), false);
  rows[0].time = now - 120 * core.DAY;
  fs.writeFileSync(file, JSON.stringify(rows));
  assert.equal(service.browserClaim(due.key), true);
  assert.equal(service.sent().length, 500);
  assert.equal(service.browserClaim(due.key), false);
});

test('a failed channel is retried a bounded number of times without repeating the channels that succeeded', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  const dir = workspace(t), calls = [], native = [];
  let webhook = 'refused';
  const deps = { now: () => now, notify: async msg => { native.push(msg); }, fetch: async url => {
    calls.push(url.split('/').pop());
    if (url.endsWith('/webhook') && webhook === 'refused') throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
    if (url.endsWith('/webhook') && webhook === 'busy') return new Response(null, { status: 503 });
    return new Response();
  } };
  applyAndWrite(dir, ops, 'cli', 0);
  const n = prefs();
  n.os = true;
  for (const channel of ['webhook', 'ntfy']) n[channel] = { on: true, url: 'https://example.test/' + channel };
  applyAndWrite(dir, [setting(n)], 'cli', 1);
  const service = reminderService(dir, '1.0.0', deps);
  await service.tick();
  assert.deepEqual(calls.sort(), ['ntfy', 'webhook']);
  assert.equal(native.length, 1);
  // A restart keeps the retry: only the webhook is sent again.
  webhook = 'busy';
  await reminderService(dir, '1.0.0', deps).tick();
  await service.tick();
  await service.tick();
  assert.deepEqual(calls.filter(c => c === 'webhook').length, 3);
  assert.deepEqual(calls.filter(c => c === 'ntfy').length, 1);
  assert.equal(native.length, 1);
  const [row] = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'reminders-sent.json'), 'utf8'));
  assert.deepEqual(row.ch, { os: { s: 'sent', n: 1 }, ntfy: { s: 'sent', n: 1 }, webhook: { s: 'failed', n: 3 } });
  assert.equal(service.sent().length, 1);
});

test('a delivery that may have arrived, a refusal, a stopped run and an older log row are not sent again', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  const file = dir => path.join(dir, 'data', 'reminders-sent.json');
  const cases = {
    timeout: async () => { throw new DOMException('timed out', 'TimeoutError'); },
    reset: async () => { throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }); },
    refused: async () => new Response(null, { status: 404 }),
  };
  for (const [name, fail] of Object.entries(cases)) {
    const dir = workspace(t), calls = [];
    applyAndWrite(dir, ops, 'cli', 0);
    const n = prefs();
    n.webhook = { on: true, url: 'https://example.test/webhook' };
    applyAndWrite(dir, [setting(n)], 'cli', 1);
    const service = reminderService(dir, '1.0.0', { now: () => now, fetch: async (...a) => { calls.push(a); return fail(); } });
    await service.tick();
    await service.tick();
    assert.equal(calls.length, 1, name);
    assert.equal(JSON.parse(fs.readFileSync(file(dir), 'utf8'))[0].ch.webhook.s, name === 'refused' ? 'failed' : 'unknown', name);
  }
  // A run that stopped mid-delivery left "pending"; an older version wrote rows without channel states.
  const db = core.applyOps(core.emptyDb(), ops, 'test').db, [due] = core.dueReminders(db, now);
  for (const row of [{ ch: { webhook: { s: 'pending', n: 1 } } }, {}]) {
    const dir = workspace(t), calls = [];
    applyAndWrite(dir, ops, 'cli', 0);
    const n = prefs();
    n.webhook = { on: true, url: 'https://example.test/webhook' };
    applyAndWrite(dir, [setting(n)], 'cli', 1);
    fs.writeFileSync(file(dir), JSON.stringify([{ key: due.key, time: now, until: now + core.DAY, ...row }]));
    await reminderService(dir, '1.0.0', { now: () => now, fetch: async (...a) => { calls.push(a); return new Response(); } }).tick();
    assert.equal(calls.length, 0);
    if (row.ch) assert.equal(JSON.parse(fs.readFileSync(file(dir), 'utf8'))[0].ch.webhook.s, 'unknown');
  }
});

test('a desktop notification killed by the timeout is not shown twice; a failed launch is retried', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  for (const [shown, state, calls] of [['maybe', 'unknown', 1], ['no', 'retry', 2]]) {
    const dir = workspace(t);
    let n = 0;
    applyAndWrite(dir, ops, 'cli', 0);
    const p = prefs();
    p.os = true;
    applyAndWrite(dir, [setting(p)], 'cli', 1);
    const service = reminderService(dir, '1.0.0', { now: () => now, notify: async () => { n++; throw Object.assign(new Error(), { shown }); } });
    await service.tick();
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'reminders-sent.json'), 'utf8'))[0].ch.os.s, state === 'retry' ? 'retry' : 'unknown');
    await service.tick();
    assert.equal(n, calls, shown);
  }
});

test('every enabled tick drops log rows past the retention limit, even with nothing due', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  const dir = workspace(t), file = path.join(dir, 'data', 'reminders-sent.json');
  const p = prefs();
  p.os = true;
  applyAndWrite(dir, [setting(p)], 'cli', 0);
  fs.writeFileSync(file, JSON.stringify([{ key: 'sample-old', time: now - 121 * core.DAY, until: now - 100 * core.DAY },
    { key: 'sample-new', time: now, until: now + core.DAY }]));
  await reminderService(dir, '1.0.0', { now: () => now, notify: async () => {} }).tick();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).map((row) => row.key), ['sample-new']);
});

test('the HTTP status decides the outcome even when closing the response body fails', async t => {
  const { reminderService } = await import('../src/server/reminders.js');
  const dir = workspace(t), p = prefs();
  applyAndWrite(dir, ops, 'cli', 0);
  p.webhook = { on: true, url: 'https://example.test/webhook' };
  applyAndWrite(dir, [setting(p)], 'cli', 1);
  const broken = () => ({ ok: false, status: 503, body: { cancel: async () => { throw new Error('stream errored'); } } });
  await reminderService(dir, '1.0.0', { now: () => now, fetch: async () => broken() }).tick();
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'reminders-sent.json'), 'utf8'))[0].ch.webhook.s, 'retry');
});
