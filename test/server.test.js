// Local server: guards, single writer, conflicts, broken file, busy port, second instance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { createServer, findRunning } from '../src/server/server.js';
import { paths } from '../src/server/store.js';

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-test-')); }
async function boot(dir, port = 0) { const s = createServer(dir); const p = await s.start(port); return { s, p, url: `http://127.0.0.1:${p}` }; }
const close = (s) => new Promise((r) => s.close(r));
const upsert = (id, name) => [{ op: 'upsert', c: 'providers', id, set: { name, kind: 'saas' } }];

test('serves the app, sets an HttpOnly session cookie, refuses foreign Host and Origin', async () => {
  const dir = tmpDir(), { s, url, p } = await boot(dir);
  try {
    const r = await fetch(url + '/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('set-cookie'), /st_token=[a-f0-9]+; HttpOnly; SameSite=Strict/);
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
    const r = await fetch(url + '/api/db'), j = await r.json();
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
