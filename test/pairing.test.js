import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createServer, findRunning, serverFile } from '../src/server/server.js';
import { ensureWorkspace } from '../src/server/store.js';
import { core } from '../src/core/index.js';
import { browserCommand } from '../src/browser.js';

const cli = fileURLToPath(new URL('../bin/stacktally.js', import.meta.url));
const exec = promisify(execFile);
const run = (dir, ...args) => exec(process.execPath, [cli, ...args, '--data', dir], {
  timeout: 15000, env: { ...process.env, LOCALAPPDATA: dir, HOME: dir, USERPROFILE: dir, STACKTALLY_LANG: 'en' }
});
const close = s => new Promise(resolve => s.close(resolve));
const headers = { 'x-stacktally': '1', 'content-type': 'application/json' };
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-pair-'));
  const servers = [];
  t.after(async () => {
    for (const s of servers) if (s.listening) await close(s);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, async start(opts) {
    const s = createServer(dir, opts);
    servers.push(s);
    const port = await s.start(0);
    return { s, port, url: 'http://127.0.0.1:' + port };
  } };
}
async function listener(t, handle) {
  const s = http.createServer(handle);
  await new Promise(resolve => s.listen(0, '127.0.0.1', resolve));
  t.after(() => close(s));
  return 'http://127.0.0.1:' + s.address().port;
}
function post(url, route, body, auth) {
  return fetch(url + route, { method: 'POST', headers: { ...headers, ...auth }, body: JSON.stringify(body) });
}
async function issue({ s, url }) {
  const r = await post(url, '/api/pair/new', {}, { 'x-stacktally-token': s.token });
  assert.equal(r.status, 200);
  const { code } = await r.json();
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  return code;
}
const exchange = (url, code) => post(url, '/api/pair', { code });

test('public files and health issue no credentials, workspace data and custom logos require pairing', async t => {
  const ws = workspace(t), server = await ws.start(), { s, url } = server;
  const code = await issue(server);
  const { credential } = await (await exchange(url, code)).json();
  assert.match(credential, /^[A-Za-z0-9_-]{43}$/);
  const logo = '<svg xmlns="http://www.w3.org/2000/svg"><title>Workspace Visa</title></svg>';
  fs.mkdirSync(path.join(ws.dir, 'logos'));
  fs.writeFileSync(path.join(ws.dir, 'logos', 'visa.svg'), logo);
  for (const route of ['/', '/index.html', '/app.js', '/assets/brand/stacktally-icon.svg', '/logos/visa.svg', '/api/health']) {
    const r = await fetch(url + route);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('set-cookie'), null);
    const content = JSON.stringify([...r.headers]) + await r.text();
    for (const secret of [code, credential, s.token, logo]) assert.equal(content.includes(secret), false, route);
  }
  for (const route of ['/api/db', '/api/info', '/api/logos/visa.svg']) {
    assert.equal((await fetch(url + route)).status, 401);
    assert.equal((await fetch(url + route, { headers: { cookie: 'st_token=' + credential } })).status, 401);
  }
  assert.equal((await post(url, '/api/ops', {})).status, 401);
  const browser = { 'x-stacktally-auth': credential };
  assert.equal((await fetch(url + '/api/control', { headers: browser })).status, 401);
  assert.equal((await post(url, '/api/pair/new', {}, browser)).status, 401);
  assert.equal((await post(url, '/api/shutdown', {}, browser)).status, 400);
  const info = await (await fetch(url + '/api/info', { headers: browser })).json();
  assert.deepEqual(info.workspaceLogos, ['visa']);
  assert.equal(await (await fetch(url + '/api/logos/visa.svg', { headers: browser })).text(), logo);
  fs.linkSync(path.join(ws.dir, 'logos', 'visa.svg'), path.join(ws.dir, 'other-name'));
  assert.equal((await fetch(url + '/api/logos/visa.svg', { headers: browser })).status, 404);
  assert.deepEqual((await (await fetch(url + '/api/info', { headers: browser })).json()).workspaceLogos, []);
});

test('browser shutdown requires pairing, the write header and explicit confirmation', async t => {
  const server = await workspace(t).start(), { s, url } = server;
  const { credential } = await (await exchange(url, await issue(server))).json();
  const browser = { 'x-stacktally-auth': credential }, body = { confirm: 'stop' };
  assert.equal((await post(url, '/api/shutdown', body)).status, 401);
  assert.equal((await fetch(url + '/api/shutdown', { headers: browser, method: 'POST', body: JSON.stringify(body) })).status, 403);
  assert.equal((await post(url, '/api/shutdown', { confirm: 'delete' }, browser)).status, 400);
  const closed = new Promise(resolve => s.once('close', resolve));
  assert.deepEqual(await (await post(url, '/api/shutdown', body, browser)).json(), { ok: true });
  await closed;
});

test('exchange requires a live code and the write header, and has exactly one concurrent winner', async t => {
  let now = 100000;
  const server = await workspace(t).start({ now: () => now }), { url } = server;
  const old = await issue(server);
  now += 60000;
  for (const code of [old, undefined, null, 'incorrect']) {
    const r = await exchange(url, code);
    assert.equal(r.status, 401);
    assert.deepEqual(Object.keys(await r.json()), ['error']);
  }
  const code = await issue(server);
  assert.equal((await fetch(url + '/api/pair', { method: 'POST', body: JSON.stringify({ code }) })).status, 403);
  assert.equal((await post(url, '/api/pair', { code }, { origin: 'https://example.invalid' })).status, 403);
  const results = await Promise.all([exchange(url, code), exchange(url, code)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 401]);
  assert.equal((await exchange(url, code)).status, 401);
});

test('credentials and pending codes are scoped to one workspace and one server lifetime', async t => {
  const ws = workspace(t), first = await ws.start();
  const { credential } = await (await exchange(first.url, await issue(first))).json();
  const code = await issue(first);
  const other = await workspace(t).start();
  assert.notEqual(other.port, first.port);
  await close(first.s);
  const next = await ws.start();
  for (const { url } of [other, next]) {
    assert.equal((await exchange(url, code)).status, 401);
    assert.equal((await fetch(url + '/api/db', { headers: { 'x-stacktally-auth': credential } })).status, 401);
    assert.equal((await post(url, '/api/pair/new', {}, { 'x-stacktally-token': first.s.token })).status, 401);
  }
});

function opsFile(dir) {
  const file = path.join(dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify([{ op: 'upsert', c: 'providers', id: 'prov_demo', set: { name: 'Demo', kind: 'saas' } }]));
  return file;
}
test('a live legacy marker blocks a second start and shutdown uses no credentials', async t => {
  const { dir } = workspace(t);
  fs.mkdirSync(path.dirname(serverFile(dir)), { mode: 0o700 });
  let dataDir = dir;
  const requests = [];
  const url = await listener(t, (req, res) => {
    requests.push({ url: req.url, headers: req.headers });
    res.end(JSON.stringify({ name: 'stacktally', version: '0.2.1', dataDir }));
  });
  const marker = { pid: process.pid, port: Number(new URL(url).port), token: randomBytes(24).toString('hex') };
  fs.writeFileSync(serverFile(dir), JSON.stringify(marker));
  for (const kind of ['legacy', 'unverified']) {
    const status = JSON.parse((await run(dir, 'status', '--json')).stdout);
    assert.equal(status.kind, kind);
    assert.match((await run(dir, 'stop')).stdout, /close|stop the other process/i);
    await assert.rejects(run(dir, 'start', '--port', '0', '--no-open'), e => e.code === 1 && /close|stop the other process/i.test(e.stderr));
    assert.deepEqual(JSON.parse(fs.readFileSync(serverFile(dir))), marker);
    dataDir = path.join(dir, 'different');
  }
  assert.ok(requests.length > 0);
  for (const req of requests) {
    assert.equal(req.url, '/api/health');
    assert.equal(JSON.stringify(req).includes(marker.token), false);
  }
});
test('discovery sends only fresh nonces to a stale listener and rejects malformed state before connecting', async t => {
  const { dir } = workspace(t);
  ensureWorkspace(dir);
  const requests = [];
  const fake = await listener(t, async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push({ url: req.url, headers: req.headers, body });
    res.end(JSON.stringify({ name: 'stacktally' }));
  });
  const port = Number(new URL(fake).port), token = randomBytes(32).toString('hex');
  const state = values => fs.writeFileSync(serverFile(dir), JSON.stringify({ pid: process.pid, port, token, ...values }));
  for (const invalid of [{ port: String(port) }, { port: 65536 }, { port: 0 }, { token: 'incorrect' }]) {
    state(invalid);
    assert.equal((await findRunning(dir)).kind, 'unverified');
  }
  assert.equal(requests.length, 0);
  state({});
  assert.equal(JSON.parse((await run(dir, 'status', '--json')).stdout).kind, 'unverified');
  assert.match((await run(dir, 'stop')).stdout, /Stop the other process/);
  await assert.rejects(run(dir, 'apply', opsFile(dir)), e => /Stop the other process/.test(e.stderr));
  assert.equal(requests.filter(r => r.url === '/api/health').length, 3);
  const challenges = requests.filter(r => r.url !== '/api/health');
  assert.equal(challenges.length, 3);
  assert.equal(new Set(challenges.map(r => r.url)).size, 3);
  for (const r of requests) {
    assert.match(r.url, /^\/api\/health(?:\?nonce=[a-f0-9]{32})?$/);
    assert.equal(r.headers['x-stacktally-token'], undefined);
    assert.equal(r.headers['x-stacktally-auth'], undefined);
    assert.equal(r.body, '');
    assert.equal(JSON.stringify(r).includes(token), false);
  }
});

test('CLI status, open, start --no-open, apply and stop use the authenticated listener', async t => {
  const ws = workspace(t), { url, port, s } = await ws.start();
  assert.equal(JSON.parse((await run(ws.dir, 'status', '--json')).stdout).port, port);
  for (const command of ['open', 'start']) {
    const { stdout, stderr } = await run(ws.dir, command, '--no-open', '--port', '0');
    const [, code] = stdout.match(/Open this link within 60 seconds: http:\/\/127\.0\.0\.1:\d+\/#pair=([A-Za-z0-9_-]{43})\r?\n/);
    assert.ok(stdout.includes('New link: stacktally open --data "' + ws.dir + '"'));
    const { credential } = await (await exchange(url, code)).json();
    assert.ok(credential);
    for (const secret of [s.token, credential]) assert.equal((stdout + stderr).includes(secret), false);
  }
  assert.equal(JSON.parse((await run(ws.dir, 'apply', opsFile(ws.dir), '--json')).stdout).via, 'server');
  const stopped = new Promise(resolve => s.once('close', resolve));
  assert.match((await run(ws.dir, 'stop')).stdout, /Stopped/);
  await stopped;
  assert.equal(fs.existsSync(serverFile(ws.dir)), false);
});

test('failure to publish private state closes the listener and preserves the existing path', async t => {
  const { dir } = workspace(t);
  const s = createServer(dir);
  fs.mkdirSync(serverFile(dir));
  await assert.rejects(s.start(0));
  assert.equal(s.listening, false);
  assert.ok(fs.statSync(serverFile(dir)).isDirectory());
});

test('pairing redirect holds the code privately until expiry or the next open', async t => {
  const ws = workspace(t), { s, url } = await ws.start();
  const headers = { 'x-stacktally-token': s.token };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const expiry of [false, true]) {
    const r = await post(url, '/api/pair/new', { redirect: true }, headers);
    const { name, code } = await r.json();
    assert.match(name, /^pair-[a-f0-9]{32}\.html$/);
    const file = path.join(path.dirname(serverFile(ws.dir)), name);
    assert.ok(fs.readFileSync(file, 'utf8').includes(url + '/#pair=' + code));
    if (expiry) t.mock.timers.tick(60000);
    else await issue({ s, url });
    assert.equal(fs.existsSync(file), false);
  }
});

test('POSIX opener receives only a private redirect filename', { skip: process.platform === 'win32' && 'requires a POSIX opener' }, async t => {
  const ws = workspace(t);
  await ws.start();
  const opener = path.join(ws.dir, process.platform === 'darwin' ? 'open' : 'xdg-open');
  const capture = path.join(ws.dir, 'opener-argument');
  fs.writeFileSync(opener, '#!/bin/sh\nprintf "%s" "$1" > "$CAPTURE"\n', { mode: 0o700 });
  await exec(process.execPath, [cli, 'open', '--data', ws.dir], {
    env: { ...process.env, LOCALAPPDATA: ws.dir, HOME: ws.dir, PATH: ws.dir + ':' + process.env.PATH, CAPTURE: capture }
  });
  for (let i = 0; i < 100 && !fs.existsSync(capture); i++) await new Promise(resolve => setTimeout(resolve, 20));
  const file = fs.readFileSync(capture, 'utf8');
  assert.equal(path.dirname(file), path.dirname(serverFile(ws.dir)));
  assert.doesNotMatch(file, /#pair=/);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.match(fs.readFileSync(file, 'utf8'), /#pair=[A-Za-z0-9_-]{43}/);
  await run(ws.dir, 'open', '--no-open');
  assert.equal(fs.existsSync(file), false);
});

test('browser wrapper scrubs the fragment, scopes authentication to relative API calls and refuses redirects', async t => {
  const foreignRequests = [];
  const foreign = await listener(t, (req, res) => { foreignRequests.push(req.headers); res.end('{}'); });
  const ws = workspace(t), { url, s } = await ws.start();
  const code = await issue({ url, s });
  const storage = new Map(), events = new EventTarget();
  globalThis.core = core;
  globalThis.window = events;
  globalThis.document = { documentElement: {}, getElementById: () => new EventTarget(), querySelector: () => null, addEventListener() {} };
  globalThis.location = new URL(url + '/#pair=' + code);
  globalThis.history = { replaceState(_state, _title, path) { globalThis.location = new URL(path, url); } };
  globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) };
  const { apiRequest, connectBrowser } = await import('../ui/lib/api.js');
  const fetchUrl = globalThis.fetch;
  const mockFetch = t.mock.method(globalThis, 'fetch', (route, init) => {
    assert.equal(location.hash, '');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    return fetchUrl(new URL(route, url), init);
  });
  assert.equal(await connectBrowser(), true);
  const original = [...storage.entries()];
  for (const invalid of ['x', code]) {
    globalThis.location = new URL(url + '/#pair=' + invalid);
    assert.equal(await connectBrowser(), true, 'a bad or spent code keeps the paired session');
    assert.deepEqual([...storage.entries()], original);
  }
  assert.equal((await apiRequest('/api/db')).status, 200);
  for (const input of [foreign + '/api/db', '//' + new URL(foreign).host, '/api/../outside']) await assert.rejects(apiRequest(input));
  const [handle] = s.listeners('request');
  s.off('request', handle);
  s.on('request', (req, res) => {
    if (req.url !== '/api/test-redirect') return handle(req, res);
    res.writeHead(307, { location: foreign });
    res.end();
  });
  await assert.rejects(apiRequest('/api/test-redirect'));
  assert.deepEqual(foreignRequests, []);
  mockFetch.mock.mockImplementation(async () => new Response('{}', { status: 401 }));
  let disconnected = false;
  events.addEventListener('stacktally-disconnected', () => { disconnected = true; });
  await apiRequest('/api/db');
  assert.equal(disconnected, true);
  assert.equal(storage.size, 0);
});

test('the pairing link reaches the browser whole on every system', () => {
  const url = 'http://127.0.0.1:4747/#pair=abc';
  assert.deepEqual(browserCommand(url, 'win32', { SystemRoot: 'D:\\Win' }), ['D:\\Win\\System32\\rundll32.exe', ['url.dll,FileProtocolHandler', url]]);
  assert.equal(browserCommand(url, 'win32', {})[0], 'C:\\Windows\\System32\\rundll32.exe');
  assert.deepEqual(browserCommand(url, 'darwin'), ['open', [url]]);
  assert.deepEqual(browserCommand(url, 'linux'), ['xdg-open', [url]]);
});
