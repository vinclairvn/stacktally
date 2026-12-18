import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { core } from '../src/core/index.js';
import { createServer, requestControl } from '../src/server/server.js';
import { usageService } from '../src/server/usage.js';
import { binding, changeSidecar, restoreBackup, replaceImport, wipeData, acquireLock, releaseLock, ensureWorkspace, applyAndWrite, readDb } from '../src/server/store.js';
import { claudeCode } from '../src/adapters/index.js';

const fixture = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
const cli = fileURLToPath(new URL('../bin/stacktally.js', import.meta.url));
const tool = mode => ({ file: process.execPath, args: [fixture, mode] });
const exec = promisify(execFile);
const accounts = ['acct_a', 'acct_b', 'acct_c'];
const seed = [{ op: 'upsert', c: 'providers', id: 'prov_ai', set: { name: 'Demo', kind: 'ai' } },
  ...accounts.map(id => ({ op: 'upsert', c: 'accounts', id, set: { providerId: 'prov_ai' } }))];
const payload = reset => JSON.stringify({ session_id: 'ignored', rate_limits: { seven_day: { used_percentage: 30, resets_at: reset } } });
const close = server => new Promise(resolve => server.close(resolve));

test('chat observations share live usage across restarts and preserve identity errors', async t => {
  const { dir, options, db, backups } = workspace(t);
  let clock = Date.now();
  options.now = () => clock;
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const preview = await svc.preview('claude-code');
  assert.deepEqual(preview.display, { email: 'fake@example.invalid', plan: 'pro' });
  const { source } = svc.link(preview.previewId, accounts[0], 1);
  const { identity } = svc.connection(source);
  const sample = (pct, at = clock) => ({ ...claudeCode.collect({ input: payload(1900000000) }).reading,
    observedAt: new Date(at).toISOString(), identity, windows: [{ key: 'week', unit: 'percent', minutes: 10080, value: pct, resetsAt: null }] });
  assert.equal(svc.observe(source, sample(40)).code, 'new');
  const rev = db().meta.revision, files = fs.readdirSync(backups);
  clock += 60000;
  assert.equal(svc.observe(source, sample(44)).code, 'duplicate');
  const again = usageService(dir, options);
  t.after(() => again.close());
  const { live } = await again.status();
  assert.equal(core.usageStatus(db(), accounts[0], clock, live).pct, 44);
  assert.equal(again.observe(source, sample(98, clock - 1)).code, 'stale');
  assert.equal(again.observe(source, { ...sample(98, clock - 1), identity: 'other' }).code, 'identity_changed');
  assert.equal(again.observe(source, sample(99)).code, 'conflict');
  assert.equal(core.usageStatus(db(), accounts[0], clock, (await again.status()).live).pct, 44);
  clock += 60000;
  const partial = sample(10);
  partial.windows = [{ ...partial.windows[0], key: '5h', minutes: 300 }];
  assert.equal(again.observe(source, partial).code, 'newer');
  const windows = core.usageStatus(db(), accounts[0], clock, (await again.status()).live).windows;
  assert.equal(windows.find(w => w.key === 'week').value, 44);
  assert.equal(db().meta.revision, rev + 1);
  assert.deepEqual(fs.readdirSync(backups), files);
});

test('Claude inbox needs two matching checks around the observation', async t => {
  const { dir, state, options, db } = workspace(t);
  let clock = Date.UTC(2026, 0, 1);
  options.now = () => clock;
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const { source } = svc.link((await svc.preview('claude-code')).previewId, accounts[0], 1);
  const folder = path.join(state, 'usage-inbox');
  fs.mkdirSync(folder, { recursive: true });
  const push = (at, reset = 1900000000) => fs.writeFileSync(path.join(folder, source + '.json'), JSON.stringify({ sourceId: source,
    reading: { ...claudeCode.collect({ input: payload(reset) }).reading, observedAt: new Date(at).toISOString() } }));
  const check = async () => (await svc.refresh(source))[0].code;
  const tool = options.tools['claude-code'];
  clock += 12000;
  push(clock - 100);
  options.tools['claude-code'] = { ...tool, args: tool.args.map(a => a.replace('fake@example.invalid', 'other@example.invalid')) };
  assert.equal(await check(), 'identity_changed');
  options.tools['claude-code'] = tool;
  clock += 12000;
  push(clock - 100);
  assert.equal(await check(), 'account_unsure');
  assert.equal(db().usageObs.length, 0);
  const [question] = (await svc.status()).unsure;
  assert.deepEqual(question.accountIds, accounts);
  assert.equal(svc.assign(question.id, accounts[1], db().meta.revision).accountId, accounts[1]);
  clock += 12000;
  push(clock - 100, 1900200000); // not the reset of the account chosen above
  assert.equal(await check(), 'new');
  assert.equal(db().usageObs.at(-1).accountId, accounts[0]);
});

test('one status line follows the Claude login: each account gets its own number, and a number that does not fit is asked about', async t => {
  const { dir, state, options, db } = workspace(t);
  const mail = id => id + '@example.invalid';
  applyAndWrite(dir, accounts.slice(0, 2).flatMap(id => [{ op: 'upsert', c: 'emails', id: 'em' + id.slice(4), set: { address: mail(id) } },
    { op: 'upsert', c: 'accounts', id, set: { loginEmailId: 'em' + id.slice(4) } }]), 'test', 1);
  let clock = Date.UTC(2026, 0, 1);
  options.now = () => clock;
  const base = options.tools['claude-code'];
  const login = who => { options.tools['claude-code'] = { ...base, args: base.args.map(a => a.replace('fake@example.invalid', who)) }; };
  login(mail('acct_a'));
  const svc = usageService(dir, options); t.after(() => svc.close());
  const { source } = svc.link((await svc.preview('claude-code')).previewId, 'acct_a', db().meta.revision);
  const folder = path.join(state, 'usage-inbox'); fs.mkdirSync(folder, { recursive: true });
  const day = 86400, A = 1900000000, B = A + 2 * day;
  const check = async reset => {
    clock += 12000;
    fs.writeFileSync(path.join(folder, source + '.json'), JSON.stringify({ sourceId: source,
      reading: { ...claudeCode.collect({ input: payload(reset) }).reading, observedAt: new Date(clock - 100).toISOString() } }));
    const [r] = await svc.refresh(source); return [r.code, r.accountId];
  };
  assert.deepEqual(await check(A), ['new', 'acct_a']);
  login(mail('acct_b'));
  assert.deepEqual(await check(B), ['waiting', undefined], 'the number may be from before the switch');
  assert.deepEqual(await check(B), ['new', 'acct_b']);
  assert.equal((await check(A))[0], 'account_unsure', 'a window still open on the first login');
  const [question] = (await svc.status()).unsure;
  assert.equal(svc.assign(question.id, 'acct_a', db().meta.revision).accountId, 'acct_a');
  login(mail('acct_a'));
  assert.equal((await check(A))[0], 'account_unsure', 'this login has not been seen before the number');
  login('stranger@example.invalid');
  assert.deepEqual(await check(B), ['identity_changed', undefined]);
  assert.deepEqual([...new Set(db().usageObs.map(o => o.accountId))].sort(), ['acct_a', 'acct_b']);
});

test('the quota Claude Code saved is used as is for the account it names, without a status line or a question', async t => {
  const { dir, options, db } = workspace(t), file = path.join(options.home, '.claude.json');
  applyAndWrite(dir, accounts.slice(0, 2).flatMap(id => [{ op: 'upsert', c: 'emails', id: 'em' + id.slice(4), set: { address: id + '@example.invalid' } },
    { op: 'upsert', c: 'accounts', id, set: { loginEmailId: 'em' + id.slice(4) } }]), 'test', 1);
  let clock = Date.UTC(2026, 0, 1);
  options.now = () => clock;
  const svc = usageService(dir, options); t.after(() => svc.close());
  const { source } = svc.link((await svc.preview('claude-code')).previewId, 'acct_a', db().meta.revision);
  const save = (who, used, over = {}) => fs.writeFileSync(file, JSON.stringify({ oauthAccount: { accountUuid: who, emailAddress: who + '@example.invalid' },
    cachedUsageUtilization: { fetchedAtMs: clock - 1000, accountUuid: who, utilization: { five_hour: { utilization: 0, resets_at: null },
      seven_day: { utilization: used, resets_at: '2026-01-05T06:59:59.726529+00:00' } }, ...over } }));
  const check = async () => { clock += 12000; const [r] = await svc.refresh(source); return [r.code, r.accountId]; };
  save('acct_a', 76);
  assert.deepEqual(await check(), ['new', 'acct_a']);
  const week = core.usageStatus(db(), 'acct_a', clock).windows.find(w => w.key === 'week');
  assert.deepEqual([week.value, week.resetsAt], [76, Date.UTC(2026, 0, 5, 7)]);
  save('acct_b', 12);
  assert.deepEqual(await check(), ['new', 'acct_b'], 'the same weekly reset as another account is no reason to ask: the number names its account');
  save('acct_b', 99, { accountUuid: 'acct_a' });
  await check();
  assert.equal(core.usageStatus(db(), 'acct_b', clock).windows.find(w => w.key === 'week').value, 12, 'a number left by the previous login is not used');
  for (const bad of ['{', '{}', JSON.stringify({ oauthAccount: { accountUuid: 'x', emailAddress: 'x' }, cachedUsageUtilization: { fetchedAtMs: 1, accountUuid: 'x', utilization: { seven_day: { utilization: 'a' } } } })]) {
    fs.writeFileSync(file, bad); assert.equal(claudeCode.cached(file).ok, false);
  }
  assert.equal((await svc.status()).unsure.length, 0);
});

test('Claude Code is asked for the current quota, stopped as soon as it is saved, and not asked again for a minute', async t => {
  const { dir, options, db } = workspace(t), file = path.join(options.home, '.claude.json'), asked = path.join(options.home, 'asked');
  applyAndWrite(dir, [{ op: 'upsert', c: 'emails', id: 'em_a', set: { address: 'acct_a@example.invalid' } },
    { op: 'upsert', c: 'accounts', id: 'acct_a', set: { loginEmailId: 'em_a' } }], 'test', 1);
  let clock = Date.UTC(2026, 0, 1);
  options.now = () => clock;
  const saved = used => JSON.stringify({ oauthAccount: { accountUuid: 'a', emailAddress: 'acct_a@example.invalid' },
    cachedUsageUtilization: { fetchedAtMs: clock, accountUuid: 'a', utilization: { seven_day: { utilization: used, resets_at: '2026-01-05T07:00:00Z' } } } });
  // Saves the number like Claude Code does, then keeps running: only being stopped ends it in time.
  const answers = next => { options.tools['claude-code'] = { file: process.execPath, args: ['-e', `
    const fs = require('fs'), a = process.argv.slice(1);
    if (a.includes('--version')) console.log('2.1.337');
    else if (a[0] === 'auth') console.log(JSON.stringify({ loggedIn: true, orgId: 'demo', email: 'acct_a@example.invalid', subscriptionType: 'pro' }));
    else { fs.appendFileSync(${JSON.stringify(asked)}, a.join(' ') + '\\n'); const next = ${JSON.stringify(next)}; if (next) { fs.writeFileSync(${JSON.stringify(file)}, next); setTimeout(() => {}, 60000); } }`, '--'] }; };
  const times = () => fs.existsSync(asked) ? fs.readFileSync(asked, 'utf8').trim().split('\n') : [];
  const week = () => core.usageStatus(db(), 'acct_a', clock).windows.find(w => w.key === 'week').value;
  answers(null);
  const svc = usageService(dir, options); t.after(() => svc.close());
  const { source } = svc.link((await svc.preview('claude-code')).previewId, 'acct_a', db().meta.revision);
  fs.writeFileSync(file, saved(76));
  clock += 3600000;
  answers(saved(80));
  const started = Date.now();
  assert.equal((await svc.refresh(source))[0].accountId, 'acct_a');
  assert.ok(Date.now() - started < 10000, 'the long part of the command is not waited for');
  assert.equal(week(), 80);
  assert.equal(times().length, 1);
  assert.match(times()[0], /^-p \/usage .*--strict-mcp-config/);
  clock += 30000;
  await svc.refresh(source);
  assert.equal(times().length, 1, 'a number this new is not fetched again');
  clock += 3600000;
  answers(null);
  await svc.tick();
  assert.equal(times().length, 2);
  assert.equal(week(), 80, 'nothing new arrived: the last number stays, with its own time');
  clock += 15 * 60000;
  await svc.tick();
  assert.equal(times().length, 2, 'the timer waits after a try that brought nothing');
  clock += 12000;
  await svc.refresh(source);
  assert.equal(times().length, 3, 'a person does not wait');
});

test('a Claude account in a folder of its own is linked and read there, beside the usual login', async t => {
  const { dir, options, db } = workspace(t), extra = path.join(options.home, '.claude-work');
  applyAndWrite(dir, accounts.slice(0, 2).flatMap(id => [{ op: 'upsert', c: 'emails', id: 'em' + id.slice(4), set: { address: id + '@example.invalid' } },
    { op: 'upsert', c: 'accounts', id, set: { loginEmailId: 'em' + id.slice(4) } }]), 'test', 1);
  for (const name of ['.claude-work', '.claude-other-tool']) fs.mkdirSync(path.join(options.home, name));
  fs.writeFileSync(path.join(extra, '.claude.json'), '{}');
  // Like Claude Code: who answers, and which file gets the number, follows CLAUDE_CONFIG_DIR.
  options.tools['claude-code'] = { file: process.execPath, args: ['-e', `
    const fs = require('fs'), a = process.argv.slice(1), own = process.env.CLAUDE_CONFIG_DIR, who = own ? 'acct_b' : 'acct_a', email = who + '@example.invalid';
    if (a.includes('--version')) console.log('2.1.337');
    else if (a[0] === 'auth') console.log(JSON.stringify({ loggedIn: true, orgId: who, email, subscriptionType: 'max' }));
    else fs.writeFileSync((own || ${JSON.stringify(options.home)}) + '/.claude.json', JSON.stringify({ oauthAccount: { accountUuid: who, emailAddress: email },
      cachedUsageUtilization: { fetchedAtMs: Date.now(), accountUuid: who, utilization: { five_hour: { utilization: own ? 7 : 3, resets_at: null }, seven_day: { utilization: own ? 70 : 30, resets_at: new Date(Date.now() + 864e5).toISOString() } } } }));`, '--'] };
  const svc = usageService(dir, options); t.after(() => svc.close());
  const claude = async () => (await svc.status()).tools[1].candidates;
  const [usual, own, ...rest] = await claude();
  assert.deepEqual([usual.name, own.name, rest.length], ['.claude', '.claude-work', 0], 'a folder Claude Code never used is not offered');
  await assert.rejects(svc.preview('codex', own.id), { code: 'invalid_candidate' });
  const a = svc.link((await svc.preview('claude-code')).previewId, 'acct_a', db().meta.revision);
  assert.deepEqual((await claude()).map(c => c.linked), [true, false]);
  const preview = await svc.preview('claude-code', own.id);
  assert.equal(preview.display.email, 'acct_b@example.invalid');
  const b = svc.link(preview.previewId, 'acct_b', db().meta.revision);
  assert.deepEqual((await claude()).map(c => c.linked), [true, true]);
  assert.deepEqual((await svc.refresh()).map(r => [r.source, r.accountId]), [[a.source, 'acct_a'], [b.source, 'acct_b']]);
  const used = id => Object.fromEntries(core.usageStatus(db(), id, Date.now()).windows.map(w => [w.key, w.value]));
  assert.deepEqual([used('acct_a'), used('acct_b')], [{ week: 30, '5h': 3 }, { week: 70, '5h': 7 }]);
  const links = (await svc.status()).sources;
  assert.deepEqual(links.map(s => 'statusLineInstalled' in s), [true, false], 'only the usual folder has a status line to set up');
  assert.equal(JSON.stringify(await svc.status()).includes(JSON.stringify(extra).slice(1, -1)), false, 'the page never sees the whole path');
});

test('signing in to one more Claude account: a folder of its own, the right person only, and nothing left behind otherwise', async t => {
  const { dir, options } = workspace(t), made = () => fs.readdirSync(options.home).filter(f => f.startsWith('.claude-'));
  const as = (who, wait = 0) => { options.tools['claude-code'] = { file: process.execPath, args: ['-e', `
    const fs = require('fs'), a = process.argv.slice(1), own = process.env.CLAUDE_CONFIG_DIR, file = own + '/.claude.json';
    if (a.includes('--version')) console.log('2.1.337');
    else if (a[1] === 'login') { if (a[2] !== '--claudeai' || a[3] !== '--email') process.exit(2); setTimeout(() => fs.writeFileSync(file, JSON.stringify({ oauthAccount: { accountUuid: 'u', emailAddress: ${JSON.stringify(who)} } })), ${wait}); }
    else if (a[1] === 'logout') fs.writeFileSync(own + '/../signed-out', '');
    else if (!fs.existsSync(file)) console.log(JSON.stringify({ loggedIn: false }));
    else console.log(JSON.stringify({ loggedIn: true, orgId: 'o', email: JSON.parse(fs.readFileSync(file)).oauthAccount.emailAddress, subscriptionType: 'max' }));`, '--'] }; };
  const svc = usageService(dir, options); t.after(() => svc.close());
  const run = async email => {
    const { id } = await svc.request('signin', { adapter: 'claude-code', email });
    for (;;) { const { signin } = await svc.status(); assert.equal(signin.id, id); if (signin.state !== 'waiting') return signin; await new Promise(r => setTimeout(r, 50)); }
  };
  const settled = async () => { for (let i = 0; made().length && i < 60; i++) await new Promise(r => setTimeout(r, 50)); return made(); };
  for (const email of ['', 'no-at', '--help@example.invalid', 'a b@example.invalid', 'a"&calc@example.invalid', null]) await assert.rejects(svc.request('signin', { adapter: 'claude-code', email }), { code: 'invalid_email' });
  as('someone@example.invalid');
  const other = await run('work@example.invalid');
  assert.deepEqual([other.state, other.got, other.candidate], ['other', 'someone@example.invalid', undefined]);
  assert.ok(fs.existsSync(path.join(options.home, 'signed-out')));
  assert.deepEqual(await settled(), []);
  as('work@example.invalid', 60000);
  const { id } = await svc.request('signin', { adapter: 'claude-code', email: 'work@example.invalid' });
  assert.equal((await svc.status()).signin.state, 'waiting');
  await svc.request('signin', { cancel: id });
  assert.deepEqual(await settled(), []);
  as('work@example.invalid');
  const done = await run('Work@example.invalid');
  assert.equal(done.state, 'done');
  assert.deepEqual(made(), ['.claude-work']);
  assert.equal((await svc.preview('claude-code', done.candidate)).display.email, 'work@example.invalid');
  as('work@second.example');
  assert.equal((await run('work@second.example')).state, 'done');
  assert.deepEqual(made(), ['.claude-work', '.claude-work-second.example'], 'two logins with one short name do not share a folder');
  // Codex: already signed in somewhere on this computer, so no page opens and no folder is made.
  const before = fs.readdirSync(options.home), login = (await svc.preview('codex', svc.candidates()[0].id)).display.email;
  const { id: again } = await svc.request('signin', { adapter: 'codex', email: login.toUpperCase() });
  let found; do { await new Promise(r => setTimeout(r, 50)); found = (await svc.status()).signin; } while (found.state === 'waiting');
  assert.deepEqual([found.id, found.state, found.candidate], [again, 'done', svc.candidates()[0].id]);
  assert.deepEqual(fs.readdirSync(options.home), before);
  await assert.rejects(svc.request('signin', { adapter: 'manual', email: login }), { code: 'invalid_candidate' });
});

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-usage-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  const p = ensureWorkspace(dir);
  applyAndWrite(dir, seed, 'test', 0);
  const home = path.join(dir, 'home'), codexHome = path.join(home, '.codex');
  fs.mkdirSync(codexHome, { recursive: true });
  fs.mkdirSync(path.join(home, '.codex-work'));
  fs.mkdirSync(path.join(home, '.codexother'));
  const configFile = path.join(home, 'settings.json');
  const options = { home, codexHome, configFile, tools: { codex: tool('multi'), 'claude-code': { file: process.execPath, args: ['-e', 'console.log(process.argv.includes("--version") ? "2.1.337" : JSON.stringify({ loggedIn: true, orgId: "demo", email: "fake@example.invalid", subscriptionType: "pro" }))', '--'] } } };
  const env = { ...process.env, USERPROFILE: home, HOME: home, LOCALAPPDATA: home, CODEX_HOME: codexHome };
  // Offline CLI tests get a disposable version probe ahead of every other tool.
  if (process.platform === 'win32') {
    fs.mkdirSync(path.join(home, 'node_modules'));
    fs.writeFileSync(path.join(home, 'node_modules', 'version.js'), 'console.log(process.argv.includes("--version") ? "2.1.337" : JSON.stringify({ loggedIn: true, orgId: "demo", email: "fake@example.invalid", subscriptionType: "pro" }))');
    fs.writeFileSync(path.join(home, 'claude.cmd'), '"%dp0%\\node_modules\\version.js" %*');
  } else fs.writeFileSync(path.join(home, 'claude'), '#!/bin/sh\nif [ "$1" = "--version" ]; then echo 2.1.337; else echo \'{"loggedIn":true,"orgId":"demo","email":"fake@example.invalid","subscriptionType":"pro"}\'; fi\n', { mode: 0o700 });
  const search = Object.keys(env).find(key => key.toLowerCase() === 'path');
  env[search] = home + path.delimiter + env[search];
  const run = async (...args) => JSON.parse((await exec(process.execPath, [cli, 'usage', ...args, '--json', '--data', dir], { env })).stdout);
  return { ...p, options, env, run, configFile, db: () => readDb(dir).db };
}

test('a matching typed reset cannot identify one of three accounts', () => {
  const db = core.applyOps(core.emptyDb(), seed, 'test').db;
  const now = Date.UTC(2026, 1, 1);
  db.settings.sources = [{ id: 'src', accountId: accounts[0], adapter: 'claude-code', on: true, identity: null, linkedAt: new Date(now).toISOString() }];
  const read = (reset, at = now) => ({ ...claudeCode.collect({ input: payload(reset / 1000) }).reading, observedAt: new Date(at).toISOString() });
  const plan = (r, assignedAccountId) => core.reconcile(db, [r], { now, sourceId: 'src', assignedAccountId });
  db.usageObs.push({ id: 'uo_typed', accountId: accounts[1], observedAt: new Date(now - core.DAY).toISOString(),
    resetWeekday: 3, resetTime: '14:00', weekPct: 10 });
  const typed = core.usageStatus(db, accounts[1], now).resetAt;
  assert.deepEqual(plan(read(typed)).outcomes[0], { code: 'account_unsure', accountIds: accounts });
  assert.equal(plan(read(typed), accounts[2]).ops[0].set.accountId, accounts[2]);
});

test('paired usage API, two homes, duplicate refresh, CLI, restart, switched identity and deletion', async t => {
  const { dir, options, state, db, run } = workspace(t);
  let server;
  const start = async () => {
    options.now = () => Date.now() + (options.tools.codex.args.includes('missing') ? 11000 : 0);
    server = createServer(dir, { usage: options });
    return 'http://127.0.0.1:' + await server.start(0);
  };
  const url = await start();
  t.after(async () => { if (server.listening) await close(server); });
  const call = (action, body) => requestControl(dir, '/api/usage' + (action ? '/' + action : ''), body);
  const post = (body, auth) => fetch(url + '/api/usage/preview', { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-stacktally': '1', ...auth } });
  assert.equal((await fetch(url + '/api/usage')).status, 401);
  assert.equal((await post({})).status, 401);
  const { code } = (await requestControl(dir, '/api/pair/new', {})).data;
  const pair = await fetch(url + '/api/pair', { method: 'POST', body: JSON.stringify({ code }), headers: { 'x-stacktally': '1' } });
  const headers = { 'x-stacktally-auth': (await pair.json()).credential };
  const info = await (await fetch(url + '/api/usage', { headers })).json();
  const [{ candidates }] = info.tools;
  assert.deepEqual(candidates.map(c => c.name), ['.codex', '.codex-work']);
  assert.equal(JSON.stringify(info).includes(JSON.stringify(options.home)), false);
  assert.equal((await post({ candidate: 'x'.repeat(8192) }, headers)).status, 413);
  const invented = await post({ adapter: 'codex', candidate: options.home }, headers);
  assert.equal(invented.status, 422);
  assert.equal((await invented.text()).includes('home'), false);
  const preview = await (await post({ adapter: 'codex', candidate: candidates[1].id }, headers)).json();
  assert.equal(preview.display.plan, 'plus');
  assert.equal(fs.existsSync(path.join(state, 'usage.json')), false);
  assert.equal((await call('link', { previewId: preview.previewId, accountId: accounts[0], baseRev: 0 })).status, 409);
  const linked = await call('link', { previewId: preview.previewId, accountId: accounts[0], baseRev: 1 });
  assert.equal(linked.status, 200, JSON.stringify(linked.data));
  const { source, rev } = linked.data;
  assert.equal(rev, 2);
  const sidecar = () => fs.readFileSync(path.join(state, 'usage.json'), 'utf8');
  assert.equal(JSON.parse(sidecar())[source].home, path.join(options.home, '.codex-work'));
  assert.doesNotMatch(sidecar() + JSON.stringify(db()), /fake@example|plus/);
  assert.doesNotMatch(JSON.stringify(db()), /codex-work|checkedAt/);
  for (let i = 0; i < 2; i++) assert.equal((await call('refresh', { source })).data.results[0].code, 'new');
  assert.equal(db().usageObs.length, 1);
  assert.equal(db().meta.revision, rev);
  assert.equal((await run())[0].windows.length, 4);
  await close(server);
  await start();
  assert.equal((await call()).data.sources[0].code, 'new');
  options.tools.codex = tool('missing');
  assert.equal((await run('refresh', '--source', source)).results[0].code, 'identity_changed');
  assert.equal(db().usageObs.length, 1);
  assert.equal((await call('pause', { source, on: false, baseRev: rev })).status, 200);
  assert.deepEqual((await call('refresh', {})).data.results, []);
  await call('pause', { source, on: true, baseRev: rev + 1 });
  applyAndWrite(dir, [{ op: 'delete', c: 'usageObs', id: db().usageObs[0].id },
    { op: 'delete', c: 'accounts', id: accounts[0] }], 'test', rev + 2);
  assert.equal((await call('refresh', { source })).status, 422);
  assert.deepEqual(db().settings.sources, []);
});

test('shared collection retries a revision race once, then backs off after three failures', async t => {
  const { dir, options, db } = workspace(t);
  let now = Date.now(), attempts = 0;
  options.now = () => now;
  options.write = (dir, ops, by, rev) => {
    if (ops[0].c === 'usageObs' && ++attempts === 1) applyAndWrite(dir, [{ op: 'setting', key: 'lang', value: 'vi' }], 'test', rev);
    return applyAndWrite(dir, ops, by, rev);
  };
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const candidate = svc.candidates()[0].id;
  const preview = await svc.preview('codex', candidate);
  now += 300001;
  assert.throws(() => svc.link(preview.previewId, accounts[0], 1), { code: 'expired_preview' });
  now = Date.now();
  const { source } = svc.link((await svc.preview('codex', candidate)).previewId, accounts[0], 1);
  now += 10000;
  options.tools.codex = tool('over');
  const [first, second] = await Promise.all([svc.refresh(source), svc.refresh()]);
  assert.equal(first[0].code, 'newer');
  assert.equal(first[0], second[0]);
  assert.deepEqual(await svc.refresh(source), first);
  assert.equal(svc.connection(source).accountId, accounts[0]);
  assert.equal(typeof svc.observe, 'function');
  assert.equal(attempts, 2);
  assert.equal(db().settings.lang, 'vi');
  // The previous collection finished partway through the server's poll interval.
  now += 899500;
  assert.equal((await svc.tick())[0].code, 'duplicate');
  options.tools.codex = tool('out');
  for (let n = 0; n < 3; n++) {
    now += 900000;
    assert.equal((await svc.tick())[0].code, 'logged_out');
  }
  now += 900000;
  assert.deepEqual(await svc.tick(), []);
  now += 2700000;
  assert.equal((await svc.tick())[0].code, 'logged_out');
  const changed = { ...db().settings.sources[0], accountId: accounts[1] };
  applyAndWrite(dir, core.linkSourceOps(db(), changed), 'test', db().meta.revision);
  assert.equal((await svc.refresh(source))[0].code, 'unlinked');
  await svc.request('unlink', { source, baseRev: db().meta.revision });
  assert.deepEqual(await svc.tick(), []);
});

test('server shutdown interrupts a hanging collector before the adapter timeout', async t => {
  const { dir, options } = workspace(t);
  options.now = () => Date.now() + (options.tools.codex.args.includes('hang') ? 11000 : 0);
  const server = createServer(dir, { usage: options });
  await server.start(0);
  t.after(async () => { if (server.listening) await close(server); });
  const call = (route, body) => requestControl(dir, '/api/usage' + route, body);
  const candidate = (await call('')).data.tools[0].candidates[0].id;
  const { previewId } = (await call('/preview', { adapter: 'codex', candidate })).data;
  const { source } = (await call('/link', { previewId, accountId: accounts[0], baseRev: 1 })).data;
  options.tools.codex = tool('hang');
  const job = call('/refresh', { source });
  const mark = path.join(options.codexHome, 'started');
  for (let i = 0; i < 400 && !fs.existsSync(mark); i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(fs.existsSync(mark), 'the collector is running');
  const start = Date.now();
  const closed = new Promise(resolve => server.once('close', resolve));
  assert.equal((await requestControl(dir, '/api/shutdown', {})).status, 200);
  assert.equal((await job).data.results[0].code, 'cancelled');
  await closed;
  assert.ok(Date.now() - start < 10000);
});

function wrapper(dir, env, source, input, installed) {
  const args = [cli, 'usage', 'statusline', '--source', source, '--data', dir, '--', process.execPath, fixture, 'echo'];
  return new Promise((resolve, reject) => {
    const powershell = installed && process.platform === 'win32';
    const child = powershell ? spawn(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', installed], { env: { ...env, MSYSTEM: '' } })
      : installed ? spawn('/bin/sh', ['-c', installed], { env }) : spawn(process.execPath, args, { env });
    const stdout = [], stderr = [];
    child.on('error', reject);
    child.stdout.on('data', chunk => stdout.push(chunk));
    child.stderr.on('data', chunk => stderr.push(chunk));
    child.on('close', code => resolve({ code, stdout: Buffer.concat(stdout).toString(), stderr: Buffer.concat(stderr).toString() }));
    child.stdin.end(input);
  });
}

test('status line preserves output and exit with no workspace or a held lock, inbox attribution and assignment', async t => {
  const { dir, state, lock, options, env, run, db } = workspace(t);
  const input = payload(1900000000), expected = { code: 7, stdout: input, stderr: '' };
  const missing = path.join(dir, 'missing');
  assert.deepEqual(await wrapper(missing, env, 'src_a', input), expected);
  assert.equal(fs.existsSync(missing), false);
  // A workspace linked before Claude login fingerprints were supported.
  const legacy = { id: 'src_old', adapter: 'claude-code', identity: null, accountId: accounts[0], on: true, linkedAt: new Date().toISOString() };
  applyAndWrite(dir, core.linkSourceOps(db(), legacy), 'test', db().meta.revision);
  const source = legacy.id;
  changeSidecar(path.join(state, 'usage.json'), {}, () => ({ [source]: { binding: binding(legacy), push: true } }));
  const token = acquireLock(lock);
  try { assert.deepEqual(await wrapper(dir, env, source, input), expected); }
  finally { releaseLock(lock, token); }
  const inbox = path.join(state, 'usage-inbox', source + '.json');
  fs.unlinkSync(inbox);
  const sideLock = path.join(state, 'usage.json.lock'), side = acquireLock(sideLock);
  try { assert.deepEqual(await wrapper(dir, env, source, input), expected); }
  finally { releaseLock(sideLock, side); }
  assert.equal(fs.existsSync(inbox), false);
  assert.deepEqual(await wrapper(dir, env, source, input), expected);
  const original = fs.readFileSync(inbox, 'utf8');
  assert.doesNotMatch(original, /session_id|ignored/);
  let clock = Date.now();
  options.now = () => clock;
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  for (const data of ['broken', JSON.stringify({ ...JSON.parse(original), sourceId: 'other' }),
    JSON.stringify({ sourceId: source, reading: { ...JSON.parse(original).reading, raw: 'extra' } })]) {
    fs.writeFileSync(inbox, data);
    clock += 10000;
    assert.equal((await svc.refresh(source))[0].code, 'invalid');
    assert.equal(db().usageObs.length, 0);
  }
  fs.writeFileSync(inbox, original);
  assert.equal((await svc.refresh(source))[0].code, 'invalid');
  assert.ok(fs.existsSync(inbox));
  assert.equal((await svc.tick())[0].code, 'account_unsure');
  svc.assign((await svc.status()).unsure[0].id, accounts[0], db().meta.revision);
  assert.equal(db().usageObs.length, 1);
  const changed = payload(1900003600);
  await wrapper(dir, env, source, input);
  await wrapper(dir, env, source, changed);
  assert.equal((await run('refresh')).results[0].code, 'account_unsure');
  clock += 10000;
  assert.equal((await svc.refresh())[0].code, 'account_unsure');
  assert.equal(db().usageObs.length, 1);
  const { unsure: [question] } = await svc.status();
  assert.deepEqual(question.accountIds, accounts);
  assert.throws(() => svc.assign(question.id, 'missing', db().meta.revision), { code: 'invalid_account' });
  assert.equal(svc.assign(question.id, accounts[1], db().meta.revision).accountId, accounts[1]);
  assert.equal(db().usageObs.length, 2);
  await wrapper(dir, env, source, changed);
  clock += 10000;
  assert.equal((await svc.refresh())[0].code, 'account_unsure');
  await run('unlink', source);
  assert.deepEqual(db().settings.sources, []);
});

const linePreview = (run, source) => run('statusline', 'preview', '--source', source);
const confirmLine = (run, source, preview) => run('statusline', preview.action, '--source', source, '--preview', preview.previewId, '--yes');

test('offline link creates missing settings only after confirmation and collects without a visible line', async t => {
  const { options, dir, run, env, state } = workspace(t);
  const folder = path.join(options.home, '.claude'), file = path.join(folder, 'settings.json');
  fs.mkdirSync(folder);
  const { source } = await run('link', 'claude-code', accounts[0]);
  const preview = await linePreview(run, source);
  assert.equal(preview.before, null);
  assert.equal(fs.existsSync(file), false);
  assert.match(preview.notice, /private copy|Bản sao riêng/);
  await assert.rejects(run('statusline', 'install', '--source', source, '--yes'), e => e.stdout.includes('need_preview'));
  assert.deepEqual(await confirmLine(run, source, preview), { action: 'install', before: null, after: preview.after });
  const input = payload(1900000000);
  assert.deepEqual(await wrapper(dir, env, source, input, preview.after), { code: 0, stdout: '', stderr: '' });
  const inbox = fs.readFileSync(path.join(state, 'usage-inbox', source + '.json'), 'utf8');
  assert.doesNotMatch(inbox, /session_id|ignored/);
  assert.equal(JSON.parse(inbox).reading.windows[0].value, 30);
  assert.equal((await confirmLine(run, source, await linePreview(run, source))).after, null);
  assert.equal(fs.readFileSync(file, 'utf8'), '{}');
});

test('Claude settings require preview and confirmation, reject stale or invalid JSON, restore exact bytes', async t => {
  const { dir, configFile, state, env, options, run } = workspace(t);
  const { source } = await run('link', 'claude-code', accounts[0]);
  const command = '"' + process.execPath + '" "' + fixture + '" echo';
  const original = '{ "nested": {"command": "other"},\r\n "statusLine" : {"type":"command", "command" : ' +
    JSON.stringify(command).replace('echo', '\\u0065cho') + ', "padding": 1} }\r\n';
  fs.writeFileSync(configFile, original);
  options.now = () => Date.now() + (options.tools.codex.args.includes('hang') ? 11000 : 0);
  const server = createServer(dir, { usage: options });
  await server.start(0);
  try {
    const edit = (action, confirm, previewId) => requestControl(dir, '/api/usage/statusline', { source, action, confirm, previewId });
    assert.equal((await edit('install', 'install')).status, 409);
    const first = (await edit('preview')).data;
    assert.equal(first.before, command);
    assert.equal((await edit('install')).status, 422);
    fs.writeFileSync(configFile, original + ' ');
    assert.equal((await edit('install', 'install', first.previewId)).data.code, 'config_changed');
    await assert.rejects(confirmLine(run, source, first), e => e.stdout.includes('need_preview'));
    assert.equal(fs.readFileSync(configFile, 'utf8'), original + ' ');
    fs.writeFileSync(configFile, '{broken');
    assert.equal((await edit('preview')).status, 422);
    fs.writeFileSync(configFile, original);
    const preview = await run('statusline', 'install', '--source', source);
    assert.equal(fs.readFileSync(configFile, 'utf8'), original);
    const installed = await confirmLine(run, source, preview);
    assert.deepEqual(installed, { action: 'install', before: preview.before, after: preview.after });
    const config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    assert.equal(config.statusLine.command, installed.after);
    assert.equal(config.statusLine.padding, 1);
    assert.equal(config.nested.command, 'other');
    const input = payload(1900000000);
    assert.deepEqual(await wrapper(dir, env, source, input, installed.after), { code: 7, stdout: input, stderr: '' });
    assert.ok(fs.existsSync(path.join(state, 'usage-inbox', source + '.json')));
    const copies = fs.readdirSync(options.home).filter(name => name.startsWith('settings.json.stacktally-'));
    assert.equal(copies.length, 1);
    assert.equal(fs.readFileSync(path.join(options.home, copies[0]), 'utf8'), original);
    assert.equal((await confirmLine(run, source, await linePreview(run, source))).after, command);
    assert.deepEqual(fs.readFileSync(configFile), Buffer.from(original));
  } finally { await close(server); }
});

test('a failure right after Claude settings are written keeps the link able to take its line out again', async t => {
  const { dir, options, configFile, state } = workspace(t);
  const original = JSON.stringify({ statusLine: { command: 'echo synthetic' } }), sidecar = path.join(state, 'usage.json');
  fs.writeFileSync(configFile, original);
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const { previewId } = await svc.preview('claude-code', null);
  const { source } = svc.link(previewId, accounts[0], 1);
  const edit = (action, previewId) => svc.request('statusline', { action, source, confirm: 'install', previewId });
  const first = await edit('preview'), rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === sidecar && fs.readFileSync(configFile, 'utf8') !== original) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    return rename(from, to);
  });
  await assert.rejects(edit('install', first.previewId), { code: 'ENOSPC' });
  t.mock.restoreAll();
  assert.notEqual(fs.readFileSync(configFile, 'utf8'), original);
  assert.equal((await svc.status()).sources[0].statusLineInstalled, true);
  const back = await edit('preview');
  assert.equal(back.action, 'remove');
  await edit('remove', back.previewId);
  assert.equal(fs.readFileSync(configFile, 'utf8'), original);
  assert.equal((await svc.status()).sources[0].statusLineInstalled, false);
});

test('a removal or a link interrupted halfway is recognised afterwards', async t => {
  const { dir, options, configFile, state, db } = workspace(t);
  const original = JSON.stringify({ statusLine: { command: 'echo synthetic' } }), sidecar = path.join(state, 'usage.json');
  fs.writeFileSync(configFile, original);
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const rename = fs.renameSync;
  const failWhen = when => t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === sidecar && when()) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    return rename(from, to);
  });
  // the database holds the link, the last write beside it fails
  const { previewId } = await svc.preview('claude-code', null);
  failWhen(() => db().settings.sources?.length);
  assert.throws(() => svc.link(previewId, accounts[0], 1), { code: 'ENOSPC' });
  t.mock.restoreAll();
  const [{ id: source, code }] = (await svc.status()).sources;
  assert.equal(code, 'waiting');
  const edit = (action, previewId, expect) => svc.request('statusline', { action, source, confirm: 'install', previewId, expect });
  await edit('install', (await edit('preview')).previewId);
  const last = await edit('preview');
  await assert.rejects(edit('preview', undefined, 'install'), { code: 'invalid_command' });
  failWhen(() => fs.readFileSync(configFile, 'utf8') === original);
  await assert.rejects(edit('remove', last.previewId), { code: 'ENOSPC' });
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(configFile, 'utf8'), original);
  assert.equal((await svc.status()).sources[0].statusLineInstalled, false);
  assert.equal((await edit('preview')).action, 'install');
});

test('linking Codex from the command line needs a yes, and a flag needs its value', async t => {
  const { dir, options, run, db, state } = workspace(t);
  options.now = () => Date.now() + (options.tools.codex.args.includes('hang') ? 11000 : 0);
  const server = createServer(dir, { usage: options });
  await server.start(0);
  t.after(async () => { if (server.listening) await close(server); });
  await assert.rejects(run('link', 'codex', accounts[0]), e => e.stdout.includes('need_confirm') && e.stderr.includes('fake@example.invalid') && e.stderr.includes('week 90%'));
  assert.equal(db().settings.sources, undefined);
  const { source } = await run('link', 'codex', accounts[0], '--yes');
  assert.equal(db().settings.sources[0].id, source);
  assert.deepEqual((await requestControl(dir, '/api/usage')).data.tools[0].candidates.map(c => c.linked), [true, false]);
  await assert.rejects(run('refresh', '--source'), e => e.stdout.includes('missing_value'));
  await close(server);
  fs.copyFileSync(path.join(dir, 'data', 'stacktally.json'), path.join(dir, 'data', 'acc.json'));
  await assert.rejects(run('unlink', source), e => /acc\.json/.test(e.stderr));
  assert.equal(db().settings.sources.length, 1);
});

test('status line checks the linked source and sidecar lock before editing, and survives a restart', async t => {
  const { dir, options, configFile, state } = workspace(t);
  const original = JSON.stringify({ statusLine: { command: 'echo synthetic' } });
  fs.writeFileSync(configFile, original);
  let svc = usageService(dir, options);
  t.after(() => svc.close());
  const { previewId } = await svc.preview('claude-code', null);
  assert.throws(() => svc.link(previewId, 'missing', 1), { code: 'invalid_account' });
  const { source } = svc.link(previewId, accounts[0], 1);
  let current;
  const edit = async action => {
    const result = await svc.request('statusline', { action, source, confirm: 'install', previewId: current });
    current = result.previewId;
    return result;
  };
  await assert.rejects(svc.request('statusline', { action: 'preview', source: 'another' }), { code: 'invalid_source' });
  await edit('preview');
  const lock = path.join(state, 'usage.json.lock'), token = acquireLock(lock);
  try { await assert.rejects(edit('install'), { code: 'locked' }); }
  finally { releaseLock(lock, token); }
  assert.equal(fs.readFileSync(configFile, 'utf8'), original);
  assert.equal((await svc.status()).sources[0].statusLineInstalled, false);
  await edit('install');
  await svc.close();
  svc = usageService(dir, options);
  assert.equal((await svc.status()).sources[0].statusLineInstalled, true);
  assert.doesNotMatch(fs.readFileSync(path.join(state, 'usage.json'), 'utf8'), /synthetic|--stacktally-command/);
  assert.equal((await edit('preview')).action, 'remove');
  fs.writeFileSync(configFile, '{broken');
  await assert.rejects(edit('remove'), { code: 'invalid_config' });
  assert.equal(fs.readFileSync(configFile, 'utf8'), '{broken');
});

test('offline CLI checks the settings digest from an earlier preview without persisting command text', async t => {
  const { options, run, state } = workspace(t);
  const folder = path.join(options.home, '.claude'), file = path.join(folder, 'settings.json');
  fs.mkdirSync(folder);
  const original = JSON.stringify({ statusLine: { command: 'echo fictional' } });
  fs.writeFileSync(file, original);
  const { source } = await run('link', 'claude-code', accounts[0]);
  const preview = await linePreview(run, source);
  assert.doesNotMatch(fs.readFileSync(path.join(state, 'usage.json'), 'utf8'), /fictional/);
  fs.writeFileSync(file, original + ' ');
  await assert.rejects(confirmLine(run, source, preview), e => e.stdout.includes('config_changed'));
  assert.equal(fs.readFileSync(file, 'utf8'), original + ' ');
  await confirmLine(run, source, await linePreview(run, source));
  await confirmLine(run, source, await linePreview(run, source));
  assert.equal(fs.readFileSync(file, 'utf8'), original + ' ');
});

test('F2 paused and unlinked wrappers only pass through output', async t => {
  const { dir, env, options, state, run, db } = workspace(t);
  const { source } = await run('link', 'claude-code', accounts[0]);
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const input = payload(1900000000), inbox = path.join(state, 'usage-inbox', source + '.json');
  for (const on of [false, true, null]) {
    if (on === null) await run('unlink', source);
    else await svc.request('pause', { source, on, baseRev: db().meta.revision });
    assert.deepEqual(await wrapper(dir, env, source, input), { code: 7, stdout: input, stderr: '' });
    assert.equal(fs.existsSync(inbox), !!on);
    if (on) fs.unlinkSync(inbox);
  }
});

test('F4 no workspace link cannot remove a foreign wrapper', async t => {
  const { options, configFile, dir } = workspace(t);
  const text = JSON.stringify({ statusLine: { command: 'edited -- --stacktally-command ' + Buffer.from('"old"').toString('base64url') } });
  fs.writeFileSync(configFile, text);
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  for (const action of ['preview', 'remove']) {
    await assert.rejects(svc.request('statusline', { action, confirm: 'install' }), { code: 'no_local_link' });
    assert.equal(fs.readFileSync(configFile, 'utf8'), text);
  }
});

test('F5 status only looks for files and connect checks the selected version', async t => {
  const { dir, options } = workspace(t);
  const mark = path.join(dir, 'started');
  options.tools['claude-code'] = { file: process.execPath, args: ['-e',
    'require("fs").appendFileSync(' + JSON.stringify(mark) + ',"x"); console.log("1.0.0")', '--'] };
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  const { tools } = await svc.status();
  assert.equal(fs.existsSync(mark), false);
  assert.ok(tools.every(tool => tool.installed && !('version' in tool) && !('supported' in tool)));
  assert.equal((await svc.preview('claude-code')).code, 'unsupported_version');
  assert.equal(fs.readFileSync(mark, 'utf8'), 'x');
});

test('F6 confirmation belongs to one source and one unexpired preview', async t => {
  const { dir, options, configFile } = workspace(t);
  let now = Date.now();
  const svc = usageService(dir, { ...options, now: () => now });
  t.after(() => svc.close());
  const { source } = svc.link((await svc.preview('claude-code')).previewId, accounts[0], 1);
  const edit = (action, previewId) => svc.request('statusline', { action, source, previewId, confirm: 'install' });
  const set = command => fs.writeFileSync(configFile, JSON.stringify({ statusLine: { command } }));
  set('first');
  const a = await edit('preview');
  set('second');
  const b = await edit('preview');
  await assert.rejects(edit('install', a.previewId));
  assert.equal(JSON.parse(fs.readFileSync(configFile)).statusLine.command, 'second');
  await assert.rejects(edit('install'));
  await assert.rejects(svc.request('statusline', { action: 'install', confirm: 'install', previewId: b.previewId }));
  now += 300001;
  await assert.rejects(edit('install', b.previewId), { code: 'expired_preview' });
  const c = await edit('preview');
  assert.equal((await edit('install', c.previewId)).before, 'second');
  await assert.rejects(edit('install', c.previewId), { code: 'need_preview' });
  const d = await edit('preview');
  await assert.rejects(edit('remove'));
  assert.equal((await edit('remove', d.previewId)).after, 'second');
});

test('F11 wipe, restore and replace never restart collection', async t => {
  const { dir, db, options, env, state } = workspace(t);
  const svc = usageService(dir, options);
  t.after(() => svc.close());
  svc.link((await svc.preview('codex', svc.candidates()[0].id)).previewId, accounts[0], 1);
  const { source } = svc.link((await svc.preview('claude-code')).previewId, accounts[1], 2);
  const before = db();
  const replacement = core.mergeOps(core.emptyDb(), before, true).replacement;
  assert.deepEqual(replacement.settings.sources.map(s => s.on), [false, false]);
  assert.deepEqual(before.settings.sources.map(s => s.on), [true, true]);
  const { saved } = wipeData(dir, { baseRev: 3 });
  const check = async () => {
    await wrapper(dir, env, source, payload(1900000000));
    assert.equal(fs.existsSync(path.join(state, 'usage-inbox', source + '.json')), false);
    assert.deepEqual(await svc.refresh(), []);
  };
  await check();
  restoreBackup(dir, saved);
  for (const replace of [false, true]) {
    if (replace) replaceImport(dir, before, db().meta.revision);
    assert.deepEqual(db().settings.sources.map(s => s.on), [false, false]);
    await check();
    await svc.request('pause', { source, on: true, baseRev: db().meta.revision });
    assert.equal((await svc.refresh(source))[0].code, 'waiting');
  }
});

test('while a sign-in waits, the page gets the sign-in link the program printed, and only a link on the provider\'s sign-in host', async t => {
  const { dir, options } = workspace(t);
  const printing = lines => { options.tools['claude-code'] = { file: process.execPath, args: ['-e', `
    const a = process.argv.slice(1);
    if (a.includes('--version')) console.log('2.1.337');
    else if (a[1] === 'login') { process.stdout.write(${JSON.stringify(lines)}); setTimeout(() => {}, 60000); }
    else console.log(JSON.stringify({ loggedIn: false }));`, '--'] }; };
  const svc = usageService(dir, options); t.after(() => svc.close());
  const wait = async id => { for (let i = 0; i < 100; i++) { const { signin } = await svc.status(); if (signin.id === id && signin.url) return signin; await new Promise(r => setTimeout(r, 50)); } return (await svc.status()).signin; };
  printing('Opening browser to sign in…\nIf the browser didn\'t open, visit:\nhttps://evil.example/oauth?x=1\nhttps://claude.ai/oauth/authorize?code=true&login_hint=a%40example.invalid\nPaste code here if prompted > ');
  const { id } = await svc.request('signin', { adapter: 'claude-code', email: 'a@example.invalid' });
  const seen = await wait(id);
  assert.equal(seen.state, 'waiting');
  assert.equal(seen.url, 'https://claude.ai/oauth/authorize?code=true&login_hint=a%40example.invalid');
  await svc.request('signin', { cancel: id });
  for (let i = 0; i < 100 && (await svc.status()).signin.state === 'waiting'; i++) await new Promise(r => setTimeout(r, 50));
  assert.equal((await svc.status()).signin.url, null, 'the link goes away with the wait');
  printing('visit http://claude.ai/x\nhttps://user:pw@claude.ai/x\nhttps://claude.ai.evil.example/x\n');
  const other = await svc.request('signin', { adapter: 'claude-code', email: 'a@example.invalid' });
  await new Promise(r => setTimeout(r, 600));
  assert.equal((await svc.status()).signin.url, null, 'no plain http, no login in the link, no look-alike host');
  await svc.request('signin', { cancel: other.id });
});
