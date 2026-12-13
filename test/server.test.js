// Local server: guards, single writer, conflicts, broken file, busy port, second instance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer, findRunning } from '../src/server/server.js';
import { paths, ensureWorkspace, readText } from '../src/server/store.js';
import { core } from '../src/core/index.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-test-')); }
async function boot(dir, port = 0) { const s = createServer(dir); const p = await s.start(port); return { s, p, url: `http://127.0.0.1:${p}` }; }
const close = (s) => new Promise((r) => s.close(r));
const upsert = (id, name) => [{ op: 'upsert', c: 'providers', id, set: { name, kind: 'saas' } }];

test('an HTTP caller cannot claim collector audit and backup privileges', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const headers = { 'x-stacktally-token': s.token, 'x-stacktally': '1', 'content-type': 'application/json' };
    const post = async (baseRev, ops) => {
      const r = await fetch(url + '/api/ops', { method: 'POST', headers, body: JSON.stringify({ baseRev, ops, by: 'collector' }) });
      assert.equal(r.status, 200);
      return JSON.parse((await r.json()).text);
    };
    await post(0, [...upsert('prov_ai', 'Demo'), { op: 'upsert', c: 'accounts', id: 'acct_a', set: { providerId: 'prov_ai' } }]);
    const db = await post(1, [{ op: 'upsert', c: 'usageObs', id: 'uo_a', set: {
      accountId: 'acct_a', observedAt: '2026-01-01T00:00:00Z', weekPct: 20
    } }]);
    assert.equal(db.audit.at(-1).by, 'ui');
    assert.equal(db.audit.at(-1).after.weekPct, 20);
    assert.equal(fs.readdirSync(paths(dir).backups).length, 2);
  } finally { await close(s); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('sent claims use the session, write header and one atomic winner across tabs', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const headers = { 'x-stacktally-token': s.token, 'x-stacktally': '1', 'content-type': 'application/json' };
    const target = url + '/api/reminders/sent';
    assert.equal((await fetch(target)).status, 401);
    assert.deepEqual(await (await fetch(target, { headers })).json(), { sent: [] });
    const ops = [...upsert('prov_a', 'Sample'), { op: 'upsert', c: 'subscriptions', id: 'sub_test',
      set: { name: 'Example', providerId: 'prov_a', status: 'active', nextRenewalAt: core.dayKey(Date.now() + core.DAY) } }];
    const save = await fetch(url + '/api/ops', { method: 'POST', headers, body: JSON.stringify({ baseRev: 0, ops }) });
    const db = JSON.parse((await save.json()).text);
    const [{ key }] = core.dueReminders(db, Date.now());
    const post = h => fetch(target, { method: 'POST', headers: h, body: JSON.stringify({ key }) });
    assert.equal((await post({ ...headers, 'x-stacktally': '' })).status, 403);
    const replies = await Promise.all([post(headers), post(headers)]);
    assert.deepEqual((await Promise.all(replies.map(r => r.json()))).map(x => x.claimed).sort(), [false, true]);
    const wipe = await fetch(url + '/api/wipe', { method: 'POST', headers, body: JSON.stringify({ confirm: 'delete', baseRev: db.meta.revision }) });
    assert.equal(wipe.status, 200);
    assert.deepEqual(await (await fetch(target, { headers })).json(), { sent: [] });
  } finally { await close(s); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replace import shares restore validation, safety copy and revision guard', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const headers = { 'content-type': 'application/json', 'x-stacktally': '1', 'x-stacktally-token': s.token };
    const post = (route, body, extra) => fetch(url + route, { method: 'POST',
      headers: { ...headers, ...extra }, body: JSON.stringify(body) });
    const target = '/api/import/replace';
    const data = core.applyOps(core.emptyDb(), upsert('prov_import', 'Sample import'), 'test').db;
    const body = { data, confirm: 'replace', baseRev: 0 };
    assert.equal((await post(target, body, { 'x-stacktally-token': '' })).status, 401);
    assert.equal((await post(target, body, { 'x-stacktally': '' })).status, 403);
    assert.equal((await post(target, body, { origin: 'https://sample.example' })).status, 403);
    assert.equal((await post(target, { ...body, confirm: false })).status, 400);
    const before = readText(dir);
    const newer = structuredClone(data);
    newer.meta.schemaVersion = core.SCHEMA_VERSION + 1;
    assert.equal((await post(target, { ...body, data: newer })).status, 422);
    const invalid = structuredClone(data);
    delete invalid.providers[0].name;
    assert.equal((await post(target, { ...body, data: invalid })).status, 422);
    assert.equal(readText(dir), before);
    assert.equal(fs.readdirSync(paths(dir).backups).length, 0);
    assert.equal((await post('/api/ops', { ops: upsert('prov_other', 'Current draft'), baseRev: 0 })).status, 200);
    const latest = readText(dir);
    assert.equal((await post(target, body)).status, 409);
    assert.equal(readText(dir), latest);
    const ok = await post(target, { ...body, baseRev: 1 });
    assert.equal(ok.status, 200);
    const { saved, rev } = await ok.json();
    assert.equal(rev, 2);
    assert.equal(fs.readFileSync(path.join(paths(dir).backups, saved), 'utf8'), latest);
    const loaded = JSON.parse(readText(dir));
    assert.deepEqual(loaded.providers, data.providers);
    assert.equal(loaded.audit.at(-1).op, 'restore');
  } finally { await close(s); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('serves the app without credentials and refuses foreign Host and Origin', async () => {
  const dir = tmpDir(), { s, url, p } = await boot(dir);
  try {
    const r = await fetch(url + '/');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('set-cookie'), null);
    assert.equal((await fetch(url + '/api/info', { headers: { origin: 'https://evil.example' } })).status, 403);
    const res = await new Promise((resolve) => { const sock = net.connect(p, '127.0.0.1', () => sock.write('GET /api/info HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n')); let d = ''; sock.on('data', (c) => { d += c; }); sock.on('end', () => resolve(d)); });
    assert.match(res, /^HTTP\/1\.1 421/);
    assert.equal((await fetch(url + '/assets/../package.json')).status, 404);
  } finally { await close(s); }
});

test('writes need the token and the x-stacktally header; a stale revision gets 409 with the current file', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const post = (body, headers) => fetch(url + '/api/ops', { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(body) });
    assert.equal((await post({ ops: upsert('prov_a', 'A'), baseRev: 0 }, { 'x-stacktally': '1' })).status, 401);
    assert.equal((await post({ ops: upsert('prov_a', 'A'), baseRev: 0 }, { 'x-stacktally-token': s.token })).status, 403);
    const ok = await post({ ops: upsert('prov_a', 'A'), baseRev: 0 }, { 'x-stacktally': '1', 'x-stacktally-token': s.token });
    assert.equal(ok.status, 200); assert.equal((await ok.json()).rev, 1);
    const stale = await post({ ops: upsert('prov_b', 'B'), baseRev: 0 }, { 'x-stacktally': '1', 'x-stacktally-token': s.token });
    assert.equal(stale.status, 409); assert.equal((await stale.json()).rev, 1);
    const bad = await post({ ops: [{ op: 'upsert', c: 'providers', id: 'prov_c', set: { name: 'C', password: 'hunter2' } }], baseRev: 1 }, { 'x-stacktally': '1', 'x-stacktally-token': s.token });
    assert.equal(bad.status, 422);
    assert.equal(fs.readdirSync(paths(dir).backups).length, 1); // one backup per real write
  } finally { await close(s); }
});

test('a broken data file gives a plain error, not a crash', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    fs.writeFileSync(paths(dir).data, '{ not json');
    const r = await fetch(url + '/api/db', { headers: { 'x-stacktally-token': s.token } }), j = await r.json();
    assert.equal(r.status, 500); assert.match(j.error, /damaged/);
  } finally { await close(s); }
});

test('a busy port moves to the next one, and a second start finds the running server', async () => {
  const blocker = net.createServer().listen(0, '127.0.0.1'); await new Promise((r) => blocker.once('listening', r));
  const busy = blocker.address().port, dir = tmpDir();
  const s = createServer(dir);
  try {
    const p = await s.start(busy);
    assert.notEqual(p, busy);
    const run = await findRunning(dir);
    assert.equal(run.port, p);
    assert.equal(await findRunning(tmpDir()), null);
  } finally { await close(s); blocker.close(); }
});

test('every write must state the revision it is based on', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const hdr = { 'content-type': 'application/json', 'x-stacktally': '1', 'x-stacktally-token': s.token };
    const post = (body) => fetch(url + '/api/ops', { method: 'POST', headers: hdr, body: JSON.stringify(body) });
    for (const baseRev of [undefined, null, -1, 1.5, '0']) {
      const r = await post({ ops: upsert('prov_a', 'A'), baseRev });
      assert.equal(r.status, 422, 'baseRev=' + JSON.stringify(baseRev));
    }
    assert.equal(JSON.parse(fs.readFileSync(paths(dir).data, 'utf8')).meta.revision, 0);
    assert.equal((await post({ ops: upsert('prov_a', 'A'), baseRev: 0 })).status, 200);
  } finally { await close(s); }
});

test('the page has no inline script: boot.js is served and the CSP script-src is self only', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const r = await fetch(url + '/'), html = await r.text(), csp = r.headers.get('content-security-policy');
    const script = /script-src ([^;]*)/.exec(csp)[1];
    assert.equal(script, "'self'");
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/i);
    assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
    const boot = await fetch(url + '/boot.js');
    assert.equal(boot.status, 200); assert.match(boot.headers.get('content-type'), /javascript/);
  } finally { await close(s); }
});

test('UI modules in lib/, views/ and i18n/ are served as JavaScript; paths that leave ui/ are refused', async () => {
  const dir = tmpDir(), { s, url, p } = await boot(dir);
  const raw = (target) => new Promise((resolve) => { const sock = net.connect(p, '127.0.0.1', () => sock.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${p}\r\nConnection: close\r\n\r\n`)); let d = ''; sock.on('data', (c) => { d += c; }); sock.on('end', () => resolve(d)); });
  try {
    // follow every import from /app.js: each module of the page is served with a JavaScript type
    const seen = new Set(), todo = ['/app.js'];
    while (todo.length) {
      const m = todo.pop(); if (seen.has(m)) continue; seen.add(m);
      const r = await fetch(url + m);
      assert.equal(r.status, 200, m); assert.match(r.headers.get('content-type'), /^text\/javascript/, m);
      for (const [, spec] of (await r.text()).matchAll(/from '(\.[^']+)'/g)) todo.push(path.posix.join(path.posix.dirname(m), spec));
    }
    assert.ok(seen.has('/lib/api.js') && seen.has('/views/today.js') && seen.has('/i18n/en.js') && seen.has('/i18n/vi.js'), 'nested modules were reached, with the language tables');
    for (const bad of ['/lib/../../package.json', '/lib/%2e%2e/%2e%2e/package.json', '/views/..%2f..%2fpackage.json', '/lib/..\..\package.json', '/lib/', '/lib/missing.js', '/views/today.json', '/lib/a.b.js', '/views/sub/x.js']) {
      assert.match(await raw(bad), /^HTTP\/1\.1 (404|400)/, bad);
    }
  } finally { await close(s); }
});

test('page metadata: head tags, web manifest as application/manifest+json, icons served, CSP lets the canvas favicon load', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const r = await fetch(url + '/'), html = await r.text(), csp = r.headers.get('content-security-policy');
    for (const re of [/<meta name="robots" content="noindex, nofollow">/, /<meta name="color-scheme" content="light dark">/, /<meta name="theme-color" content="#FFFAF2" media="\(prefers-color-scheme: light\)">/, /<meta name="theme-color" content="#0E1526" media="\(prefers-color-scheme: dark\)">/, /<link rel="manifest" href="manifest\.webmanifest">/, /<link rel="apple-touch-icon" href="assets\/brand\/apple-touch-icon\.png">/, /<meta name="description" content="[^"]+">/]) assert.match(html, re);
    assert.match(/img-src ([^;]*)/.exec(csp)[1], /'self' data:/);
    const m = await fetch(url + '/manifest.webmanifest');
    assert.equal(m.status, 200); assert.match(m.headers.get('content-type'), /^application\/manifest\+json/);
    const man = await m.json();
    assert.equal(man.name, 'stacktally'); assert.equal(man.display, 'standalone'); assert.equal(man.start_url, '/'); assert.equal(man.description, 'Know what renews.');
    assert.ok(man.icons.some((i) => i.sizes === '180x180') && man.icons.some((i) => i.sizes === '512x512') && man.icons.some((i) => i.sizes === 'any'));
    for (const i of man.icons) { const ir = await fetch(url + '/' + i.src); assert.equal(ir.status, 200, i.src); assert.equal(ir.headers.get('content-type').split(';')[0], i.type); }
    assert.equal((await fetch(url + '/assets/brand/favicon-32.png')).status, 200);
  } finally { await close(s); }
});

test('public health has only the discovery proof and reads ignore legacy cookies', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const health = await fetch(url + '/api/health'), hj = await health.json();
    assert.equal(health.status, 200); assert.deepEqual(hj, { name: 'stacktally', proof: createHmac('sha256', s.token).update('').digest('hex') });
    for (const route of ['/api/db', '/api/info', '/api/rev', '/api/nothing']) {
      const r = await fetch(url + route, { headers: { 'x-stacktally': '1' } });
      assert.equal(r.status, 401, route); assert.ok((await r.json()).error, route);
      assert.equal((await fetch(url + route, { headers: { 'x-stacktally-token': 'wrong' } })).status, 401, route + ' wrong token');
    }
    const viaHeader = await fetch(url + '/api/db', { headers: { 'x-stacktally-token': s.token } });
    assert.equal(viaHeader.status, 200); assert.equal((await viaHeader.json()).rev, 0);
    for (const route of ['/api/db', '/api/info', '/api/rev']) assert.equal((await fetch(url + route, { headers: { cookie: 'st_token=' + s.token, 'x-stacktally': '1' } })).status, 401, route);
    assert.equal((await fetch(url + '/app.js')).status, 200);
  } finally { await close(s); }
});

test('a body over the limit gets a 413 with a JSON error, not a reset connection', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  try {
    const hdr = { 'content-type': 'application/json', 'x-stacktally': '1', 'x-stacktally-token': s.token };
    for (let round = 0; round < 3; round++) {
      const big = JSON.stringify({ ops: [], baseRev: 0, pad: 'x'.repeat(6 * 1024 * 1024) });
      const r = await fetch(url + '/api/ops', { method: 'POST', headers: hdr, body: big });
      assert.equal(r.status, 413); const j = await r.json(); assert.match(j.error, /too big to save at once/);
    }
    // the server is still fine, and nothing was written
    const ok = await fetch(url + '/api/ops', { method: 'POST', headers: hdr, body: JSON.stringify({ ops: upsert('prov_a', 'A'), baseRev: 0 }) });
    assert.equal(ok.status, 200);
  } finally { await close(s); }
});

test('the CLI does not reuse a server of another version: it says to stop it', async () => {
  const dir = tmpDir(); ensureWorkspace(dir);
  const token = randomBytes(32).toString('hex');
  const fake = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/health') return res.end(JSON.stringify({ name: 'stacktally', proof: createHmac('sha256', token).update(url.searchParams.get('nonce')).digest('hex') }));
    assert.equal(url.pathname, '/api/control');
    assert.equal(req.headers['x-stacktally-token'], token);
    res.end(JSON.stringify({ version: '0.0.1', pid: process.pid, dataDir: dir }));
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const port = fake.address().port;
  fs.mkdirSync(paths(dir).state, { recursive: true });
  fs.writeFileSync(path.join(paths(dir).state, 'server.json'), JSON.stringify({ pid: process.pid, port, token }));
  try {
    const run = async (args) => new Promise((resolve) => { const c = spawn(process.execPath, [CLI, ...args, '--data', dir, '--no-open'], { env: Object.assign({}, process.env, { STACKTALLY_LANG: 'en' }) }); let err = '', out = ''; c.stderr.on('data', (d) => { err += d; }); c.stdout.on('data', (d) => { out += d; }); c.on('close', (status) => resolve({ status, err, out })); });
    const r = await run(['start', '--port', '0']);
    assert.equal(r.status, 1); assert.match(r.err, /^stacktally 0\.0\.1 is still running at http:\/\/127\.0\.0\.1:\d+\/, but this copy is version \d/); assert.match(r.err, /stacktally stop/);
    assert.doesNotMatch(r.out, /already running/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(paths(dir).state, 'server.json'), 'utf8')).port, port, 'the old server is left alone');
  } finally { fake.close(); }
});

test('the real server reports its version, and a second start of the same version still just finds it', async () => {
  const dir = tmpDir(), { s, p } = await boot(dir);
  try {
    const run = await findRunning(dir), pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
    assert.equal(run.port, p); assert.equal(run.version, pkg.version);
    const c = spawn(process.execPath, [CLI, 'start', '--data', dir, '--no-open', '--port', '0']); let out = ''; c.stdout.on('data', (d) => { out += d; });
    const code = await new Promise((r) => c.on('close', r));
    assert.equal(code, 0); assert.match(out, /already running|đang chạy/);
  } finally { await close(s); }
});

test('backups in Settings: the list needs the token; restore puts a copy back and saves the current file first; unknown or path-like names are refused', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir), auth = { 'x-stacktally': '1', 'x-stacktally-token': s.token, 'content-type': 'application/json' };
  const post = (route, body) => fetch(url + route, { method: 'POST', headers: auth, body: JSON.stringify(body) });
  try {
    assert.equal((await fetch(url + '/api/backups')).status, 401, 'no token, no list');
    assert.equal((await fetch(url + '/api/restore', { method: 'POST', headers: { 'x-stacktally': '1', 'content-type': 'application/json' }, body: '{}' })).status, 401);
    await post('/api/ops', { ops: upsert('prov_a', 'A'), baseRev: 0 });
    await post('/api/ops', { ops: upsert('prov_b', 'B'), baseRev: 1 });
    const list = await (await fetch(url + '/api/backups', { headers: auth })).json();
    assert.equal(list.backups.length, 2); assert.equal(list.keep.backups, 30); assert.equal(list.keep.days, 14); assert.equal(list.keep.weeks, 8);
    assert.ok(list.backups[0].revision >= list.backups[1].revision, 'newest first');
    assert.deepEqual(Object.keys(list.backups[0]).sort(), ['at', 'bytes', 'file', 'revision']);
    const old = list.backups.find((b) => b.revision === 1); // the file as it was after the first write: holds A only
    assert.equal((await post('/api/restore', { file: '../data/stacktally.json' })).status, 404, 'a path is not a backup name');
    assert.equal((await post('/api/restore', { file: 'stacktally.20200101-000000.r1.json' })).status, 404, 'a name that is not listed');
    assert.equal((await post('/api/restore', {})).status, 404);
    const before = fs.readdirSync(paths(dir).backups).length;
    const r = await post('/api/restore', { file: old.file, baseRev: 2 }), j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.rev, 3, 'the revision goes up, never back'); assert.ok(j.saved, 'the current file was saved first');
    assert.ok(fs.existsSync(path.join(paths(dir).backups, j.saved)));
    assert.equal(fs.readdirSync(paths(dir).backups).length, before + 1);
    const db = JSON.parse(fs.readFileSync(paths(dir).data, 'utf8'));
    assert.deepEqual(db.providers.map((x) => x.id), ['prov_a']); assert.equal(db.meta.revision, 3);
    assert.equal((await (await fetch(url + '/api/rev', { headers: auth })).json()).rev, 3, 'other tabs see the new revision through /api/rev');
  } finally { await close(s); }
});

test('delete all data needs the confirm word, saves the current file first, and keeps the revision going up', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir), auth = { 'x-stacktally': '1', 'x-stacktally-token': s.token, 'content-type': 'application/json' };
  const post = (route, body) => fetch(url + route, { method: 'POST', headers: auth, body: JSON.stringify(body) });
  try {
    await post('/api/ops', { ops: upsert('prov_a', 'A'), baseRev: 0 });
    assert.equal((await post('/api/wipe', {})).status, 400);
    assert.equal((await post('/api/wipe', { confirm: 'yes' })).status, 400);
    assert.equal(JSON.parse(fs.readFileSync(paths(dir).data, 'utf8')).providers.length, 1, 'nothing changed without the word');
    const before = fs.readdirSync(paths(dir).backups).length;
    const r = await post('/api/wipe', { confirm: 'delete', baseRev: 1 }), j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.rev, 2); assert.ok(j.saved);
    const saved = JSON.parse(fs.readFileSync(path.join(paths(dir).backups, j.saved), 'utf8'));
    assert.deepEqual(saved.providers.map((x) => x.id), ['prov_a'], 'the safety copy holds the data that was deleted');
    assert.equal(fs.readdirSync(paths(dir).backups).length, before + 1);
    const db = JSON.parse(fs.readFileSync(paths(dir).data, 'utf8'));
    assert.equal(db.providers.length, 0); assert.equal(db.meta.revision, 2); assert.equal(db.audit.at(-1).op, 'wipe');
    // the safety copy can be restored from the list
    const list = await (await fetch(url + '/api/backups', { headers: auth })).json();
    assert.equal((await post('/api/restore', { file: j.saved, baseRev: 2 })).status, 200);
    assert.equal(JSON.parse(fs.readFileSync(paths(dir).data, 'utf8')).providers.length, 1);
    assert.ok(list.backups.some((b) => b.file === j.saved));
  } finally { await close(s); }
});

test('restore and wipe reject stale and missing confirmations before replacing the live revision', async () => {
  const dir = tmpDir(), { s, url } = await boot(dir);
  const headers = { 'x-stacktally': '1', 'x-stacktally-token': s.token, 'content-type': 'application/json' };
  const post = (route, body) => fetch(url + route, { method: 'POST', headers, body: JSON.stringify(body) });
  try {
    await post('/api/ops', { baseRev: 0, ops: upsert('prov_a', 'A') });
    const p = paths(dir), copies = fs.readdirSync(p.backups), expected = fs.readFileSync(p.data);
    for (const [route, body] of [['/api/wipe', { confirm: 'delete' }], ['/api/restore', { file: copies[0] }]]) {
      assert.equal((await post(route, body)).status, 422);
      const stale = await post(route, { ...body, baseRev: 0 });
      assert.equal(stale.status, 409); assert.equal((await stale.json()).rev, 1);
      assert.deepEqual(fs.readdirSync(p.backups), copies); assert.deepEqual(fs.readFileSync(p.data), expected);
    }
  } finally { await close(s); }
});
