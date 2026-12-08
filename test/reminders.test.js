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
