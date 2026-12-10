// Brand logos: the SVG checker, colour baking, the bundled set, `logo add`, and serving workspace logos.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateSvg, bakeColor, inkFor, luminance, contrastOnWhite, addLogo, findLogo, listLogos, slugOf, LogoError, BUNDLED_DIR, MAX_SVG_BYTES } from '../src/server/logos.js';
import { createServer } from '../src/server/server.js';
import { ensureWorkspace, applyAndWrite, readDb, paths } from '../src/server/store.js';
import { core } from '../src/core/index.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-logo-'));
const ws = () => { const d = tmp(); ensureWorkspace(d); return d; };
const GOOD = '<svg role="img" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><title>Acme</title><path d="M0 0h24v24H0z"/></svg>';
const wrap = (inner, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"${attrs}>${inner}</svg>`;
const close = (s) => new Promise((r) => s.close(r));

test('validateSvg accepts a plain drawing and rejects script, events, external links, foreignObject and oversize files', () => {
  assert.equal(validateSvg(GOOD).ok, true);
  assert.equal(validateSvg('<?xml version="1.0"?>\n' + GOOD + '\n').ok, true);
  assert.equal(validateSvg(wrap('<defs><linearGradient id="g"/></defs><use href="#g"/><path fill="url(#g)" d="M0 0"/>')).ok, true);
  const bad = {
    'not svg': '<html></html>',
    'script tag': wrap('<script>alert(1)</script>'),
    'script, odd case': wrap('<ScRiPt >alert(1)</ScRiPt>'),
    'onload': wrap('<path d="M0 0"/>', ' onload="alert(1)"'),
    'onclick on a shape': wrap('<path onclick = "x()" d="M0 0"/>'),
    'external href': wrap('<image href="https://evil.example/x.png"/>'),
    'external xlink:href': wrap('<use xlink:href="https://evil.example/a.svg#x"/>'),
    'data: href': wrap('<image href="data:image/svg+xml;base64,AAAA"/>'),
    'javascript: link': wrap('<a href="javascript:alert(1)"><path d="M0 0"/></a>'),
    'foreignObject': wrap('<foreignObject><div>hi</div></foreignObject>'),
    'iframe': wrap('<iframe src="x"/>'),
    'doctype': '<!DOCTYPE svg [<!ENTITY a "b">]>' + GOOD,
    'external url()': wrap('<path fill="url(https://evil.example/p)" d="M0 0"/>'),
    '@import': wrap('<style>@import "https://evil.example/a.css";</style>'),
    'animate href': wrap('<a><animate attributeName="href" values="javascript:alert(1)"/></a>'),
    'processing instruction': '<?xml-stylesheet href="a.css"?>' + GOOD,
    'text after the svg': GOOD + '<script/>',
    'too big': wrap('<path d="' + 'M0 0'.repeat(MAX_SVG_BYTES / 4) + '"/>'),
  };
  for (const [what, text] of Object.entries(bad)) { const r = validateSvg(text); assert.equal(r.ok, false, what + ' must be rejected'); assert.ok(r.error, what + ' needs a reason'); }
  assert.equal(validateSvg(null).ok, false);
});

test('bakeColor puts the colour on the root, replaces an old root fill, keeps multi-colour drawings, adds xmlns', () => {
  assert.match(bakeColor(GOOD, '#112233'), /^<svg fill="#112233" role="img"/);
  assert.match(bakeColor(wrap('<path d="M0 0"/>', ' fill="currentColor"'), '#112233'), /fill="#112233"/);
  assert.equal((bakeColor(wrap('<path d="M0 0"/>', ' fill="currentColor"'), '#112233').match(/fill=/g) || []).length, 1);
  const multi = wrap('<path fill="#ff0000" d="M0 0"/><path fill="#00ff00" d="M1 1"/>');
  assert.equal(bakeColor(multi, '#112233'), multi);
  assert.match(bakeColor('<svg viewBox="0 0 1 1"><path d="M0 0"/></svg>', '#112233'), /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
});

test('inkFor keeps a brand colour with 3:1 contrast on white, darkens a paler one keeping its hue, and uses navy for white or grey', () => {
  assert.equal(inkFor('1a1f71'), '#1A1F71');
  assert.equal(inkFor('#EB001B'), '#EB001B');
  assert.equal(inkFor('fff'), '#14213D');
  for (const pale of ['EF7878', 'FFFF00', 'F38020', 'FF6900', '9FD3FF']) { const c = inkFor(pale); assert.ok(contrastOnWhite(c) >= 3, pale + ' -> ' + c); assert.notEqual(c, '#14213D'); }
  assert.equal(inkFor('CCCCCC'), '#14213D');
  assert.equal(inkFor(null), '#14213D');
  assert.ok(luminance('#ffffff') > 0.99 && luminance('#000000') === 0 && luminance('xyz') === null);
});

test('every bundled logo is a safe SVG with a baked colour and a recorded licence', () => {
  const src = JSON.parse(fs.readFileSync(path.join(BUNDLED_DIR, 'sources.json'), 'utf8')).files;
  const files = fs.readdirSync(BUNDLED_DIR).filter((f) => f.endsWith('.svg'));
  assert.ok(files.length >= 25);
  for (const f of files) {
    const text = fs.readFileSync(path.join(BUNDLED_DIR, f), 'utf8');
    assert.equal(validateSvg(text).ok, true, f);
    assert.match(text, /^<svg[^>]* fill="#[0-9A-F]{6}"/, f + ' needs a baked colour');
    assert.ok(src[f] && ['CC0-1.0', 'MIT'].includes(src[f].license), f + ' needs a CC0-1.0 or MIT entry in sources.json');
  }
  for (const f of Object.keys(src)) assert.ok(files.includes(f), f + ' is listed in sources.json but missing');
});

test('slugOf turns a brand name into a file name', () => {
  assert.equal(slugOf('WP Rocket'), 'wprocket');
  assert.equal(slugOf('Đà Lạt Pay'), 'dalatpay');
});

test('addLogo downloads through the fetcher, checks, bakes the brand colour and saves under logos/', async () => {
  const dir = tmp(), urls = [];
  const fetcher = async (url) => { urls.push(url); return url.endsWith('simple-icons.json') ? JSON.stringify([{ title: 'Acme', slug: 'acme', hex: '00AA44' }]) : GOOD; };
  const res = await addLogo({ dir, name: 'Acme', fetcher });
  assert.equal(res.slug, 'acme'); assert.equal(res.color, '#00AA44');
  assert.equal(urls.length, 2); assert.match(urls[0], /^https:\/\/cdn\.jsdelivr\.net\/npm\/simple-icons@\d+\.\d+\.\d+\/icons\/acme\.svg$/);
  const out = fs.readFileSync(path.join(dir, 'logos', 'acme.svg'), 'utf8');
  assert.match(out, /^<svg fill="#00AA44"/); assert.equal(validateSvg(out).ok, true);
  await assert.rejects(() => addLogo({ dir, name: 'Acme', fetcher }), /--force/);
  await addLogo({ dir, name: 'Acme', fetcher, force: true });
  // a light brand colour becomes navy
  const light = await addLogo({ dir, name: 'Pale', fetcher: async (u) => (u.endsWith('.json') ? JSON.stringify([{ title: 'Pale', slug: 'pale', hex: 'FFFFFF' }]) : GOOD) });
  assert.equal(light.color, '#14213D');
});

test('addLogo: theSVG source, a missing icon, a hostile file and a bad slug leave nothing behind', async () => {
  const dir = tmp(), seen = [];
  const r = await addLogo({ dir, name: 'Zed', slug: 'zed-app', from: 'thesvg', fetcher: async (u) => { seen.push(u); return u.endsWith('/default.svg') ? null : GOOD; } });
  assert.deepEqual(seen.map((u) => u.split('/').slice(-2).join('/')), ['zed-app/default.svg', 'zed-app/mono.svg']);
  assert.equal(r.color, '#14213D');
  await assert.rejects(() => addLogo({ dir, name: 'Nope', fetcher: async () => null }), /has no/);
  await assert.rejects(() => addLogo({ dir, name: 'Evil', fetcher: async () => wrap('<script>1</script>') }), LogoError);
  await assert.rejects(() => addLogo({ dir, name: 'x', slug: '../etc/passwd', fetcher: async () => GOOD }), /cannot be used/);
  await assert.rejects(() => addLogo({ dir, name: 'x', from: 'somewhere', fetcher: async () => GOOD }), /--from/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'logos')).sort(), ['zed-app.svg']);
});

test('addLogo --file reads a local SVG without any network call', async () => {
  const dir = tmp(), f = path.join(dir, 'mine.svg'); fs.writeFileSync(f, GOOD);
  const res = await addLogo({ dir, name: 'Mine', file: f, color: '#AA0000', fetcher: async () => { throw new Error('network must not be used'); } });
  assert.match(fs.readFileSync(res.file, 'utf8'), /^<svg fill="#AA0000"/);
});

test('findLogo prefers the workspace file, falls back to the bundled one, refuses odd slugs', async () => {
  const dir = ws();
  assert.equal(findLogo(dir, 'visa').where, 'bundled');
  assert.equal(findLogo(dir, 'acme'), null);
  fs.mkdirSync(path.join(dir, 'logos')); fs.writeFileSync(path.join(dir, 'logos', 'visa.svg'), GOOD);
  assert.equal(findLogo(dir, 'visa').where, 'workspace');
  for (const s of ['../visa', 'Visa', 'visa.svg', '', null, 'a/b', '-x']) assert.equal(findLogo(dir, s), null, String(s));
});

test('listLogos lists the workspace and bundled slugs once each, and skips files that are not slugs', () => {
  const dir = ws();
  fs.mkdirSync(path.join(dir, 'logos')); fs.writeFileSync(path.join(dir, 'logos', 'visa.svg'), GOOD); fs.writeFileSync(path.join(dir, 'logos', 'mine.svg'), GOOD); fs.writeFileSync(path.join(dir, 'logos', 'Bad Name.svg'), GOOD); fs.writeFileSync(path.join(dir, 'logos', 'note.txt'), 'x');
  const list = listLogos(dir);
  assert.ok(list.includes('mine') && list.includes('visa') && list.includes('claude'));
  assert.equal(list.filter((x) => x === 'visa').length, 1);
  assert.ok(!list.includes('openai') && !list.includes('Bad Name') && !list.includes('note'));
});

test('providers.logo must be a plain file name', () => {
  const db = core.emptyDb();
  const ok = core.applyOps(db, [{ op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'A', kind: 'saas', logo: 'wp-rocket' } }], 't', Date.now()).db;
  assert.equal(core.validate(ok).errors.length, 0);
  for (const logo of ['../x', 'A B', 'x.svg', 7, 'a'.repeat(65)]) {
    const v = core.validate(core.applyOps(db, [{ op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'A', kind: 'saas', logo } }], 't', Date.now()).db);
    assert.ok(v.errors.some((e) => e.code === 'bad_pattern' && e.params.field === 'logo'), 'logo ' + logo + ' must be refused');
  }
});

test('workspace logos need a credential (/api/logos/<slug>.svg); public /logos/ serves bundled files only; svg only, locked-down CSP, no traversal', async () => {
  const dir = ws(); fs.mkdirSync(path.join(dir, 'logos'));
  fs.writeFileSync(path.join(dir, 'logos', 'acme.svg'), GOOD);
  fs.writeFileSync(path.join(dir, 'logos', 'evil.svg'), wrap('<script>alert(1)</script>'));
  fs.writeFileSync(path.join(dir, 'logos', 'notes.txt'), 'hi');
  fs.writeFileSync(path.join(dir, 'logos', 'visa.svg'), GOOD.replace('Acme', 'MyVisa'));
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'secret');
  const s = createServer(dir), port = await s.start(0), url = `http://127.0.0.1:${port}`;
  const auth = { headers: { 'x-stacktally-token': s.token } };
  try {
    assert.equal((await fetch(url + '/logos/acme.svg')).status, 404, 'a workspace logo is not public');
    assert.equal((await fetch(url + '/api/logos/acme.svg')).status, 401, 'no credential, no workspace logo');
    const r = await fetch(url + '/api/logos/acme.svg', auth);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'image/svg+xml');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /default-src 'none'.*sandbox/);
    assert.equal(await r.text(), GOOD);
    assert.doesNotMatch(await (await fetch(url + '/logos/visa.svg')).text(), /MyVisa/, 'the public route never serves the workspace file');
    assert.match(await (await fetch(url + '/api/logos/visa.svg', auth)).text(), /MyVisa/);
    const bundled = await fetch(url + '/logos/mastercard.svg');
    assert.equal(bundled.status, 200); assert.match(await bundled.text(), /<svg/);
    for (const p of ['/api/logos/evil.svg', '/api/logos/missing.svg', '/api/logos/notes.svg', '/api/logos/mastercard.svg'])
      assert.equal((await fetch(url + p, auth)).status, 404, p);
    for (const p of ['/logos/evil.svg', '/logos/missing.svg', '/logos/notes.txt', '/logos/notes.svg', '/logos/../secret.txt', '/logos/%2e%2e/secret.txt', '/logos/..%2fsecret.txt', '/logos/acme.svg/', '/logos/ACME.svg', '/logos/acme.SVG', '/logos//acme.svg', '/logos/..%5csecret.txt'])
      assert.equal((await fetch(url + p)).status, 404, p);
    assert.equal((await fetch(url + '/logos/mastercard.svg', { method: 'POST' })).status, 405);
    assert.equal((await fetch(url + '/assets/logos/visa.svg')).headers.get('content-security-policy') !== null, true);
  } finally { await close(s); }
});

const cli = (dir, ...args) => spawnSync(process.execPath, [CLI, ...args, '--data', dir], { encoding: 'utf8' });

test('CLI: logo add --file saves into logos/ and sets providers.logo; logo list shows who has none', () => {
  const dir = ws();
  applyAndWrite(dir, [{ op: 'upsert', c: 'providers', id: 'prov_acme', set: { name: 'Acme Co', kind: 'saas' } }, { op: 'upsert', c: 'providers', id: 'prov_visa', set: { name: 'Visa', kind: 'payment' } }, { op: 'upsert', c: 'providers', id: 'prov_nologo', set: { name: 'Nologo', kind: 'saas' } }], 'test', 0);
  const f = path.join(tmp(), 'acme.svg'); fs.writeFileSync(f, GOOD);
  let r = cli(dir, 'logo', 'add', 'acme co', '--file', f, '--slug', 'acme-co', '--color', '#336699');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.match(fs.readFileSync(path.join(dir, 'logos', 'acme-co.svg'), 'utf8'), /^<svg fill="#336699"/);
  assert.equal(readDb(dir).db.providers.find((p) => p.id === 'prov_acme').logo, 'acme-co');
  assert.equal(readDb(dir).ok, true);
  r = cli(dir, 'logo', 'list', '--json');
  const rows = JSON.parse(r.stdout);
  assert.deepEqual(Object.fromEntries(rows.map((x) => [x.id, x.status])), { prov_acme: 'workspace', prov_visa: 'unlinked', prov_nologo: 'none' });
  // a second add without --force is refused and changes nothing
  r = cli(dir, 'logo', 'add', 'prov_acme', '--file', f, '--slug', 'acme-co');
  assert.equal(r.status, 1); assert.match(r.stderr, /--force/);
});

test('CLI: logo add refuses a hostile file, an unknown provider name still saves, nothing is written to the data on failure', () => {
  const dir = ws(), before = fs.readFileSync(paths(dir).data, 'utf8');
  const evil = path.join(tmp(), 'evil.svg'); fs.writeFileSync(evil, wrap('<script>alert(1)</script>'));
  let r = cli(dir, 'logo', 'add', 'Evil', '--file', evil);
  assert.equal(r.status, 1); assert.match(r.stderr, /script/);
  assert.equal(fs.existsSync(path.join(dir, 'logos', 'evil.svg')), false);
  const ok = path.join(tmp(), 'ok.svg'); fs.writeFileSync(ok, GOOD);
  r = cli(dir, 'logo', 'add', 'Brand New', '--file', ok);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /no provider/);
  assert.equal(fs.existsSync(path.join(dir, 'logos', 'brandnew.svg')), true);
  assert.equal(fs.readFileSync(paths(dir).data, 'utf8'), before);
});

test('defaultFetcher checks every redirect before following it and stops reading at the size limit', async () => {
  const { defaultFetcher } = await import('../src/server/logos.js');
  const start = 'https://cdn.jsdelivr.net/npm/simple-icons@1/icons/acme.svg';
  const run = async (responses, opts = {}) => {
    const urls = [];
    const fetch = async (url, init) => { urls.push(url); assert.equal(init.redirect, 'manual'); return responses[urls.length - 1](); };
    try { return { urls, value: await defaultFetcher(start, { fetch, ...opts }) }; }
    catch (error) { return { urls, error }; }
  };
  const moved = (location) => () => new Response(null, { status: 302, headers: location ? { location } : {} });
  // Off the allowlist: refused before the second request.
  let r = await run([moved('https://example.test/acme.svg')]);
  assert.ok(r.error instanceof LogoError);
  assert.deepEqual(r.urls, [start]);
  r = await run([moved('http://thesvg.org/icons/acme/default.svg')]);
  assert.ok(r.error instanceof LogoError);
  assert.equal(r.urls.length, 1);
  r = await run([moved(null)]);
  assert.ok(r.error instanceof LogoError);
  // On the allowlist: followed, at most three times.
  r = await run([moved('/npm/simple-icons@1/icons/other.svg'), () => new Response(GOOD)]);
  assert.equal(r.value, GOOD);
  assert.deepEqual(r.urls, [start, 'https://cdn.jsdelivr.net/npm/simple-icons@1/icons/other.svg']);
  r = await run([moved(start), moved(start), moved(start), moved(start), () => new Response(GOOD)]);
  assert.ok(r.error instanceof LogoError);
  assert.equal(r.urls.length, 4);
  assert.equal((await run([() => new Response(null, { status: 404 })])).value, null);
  // A declared size over the limit is refused without reading; an undeclared one stops once it passes the limit.
  r = await run([() => new Response('x'.repeat(20), { headers: { 'content-length': '20' } })], { maxBytes: 10 });
  assert.ok(r.error instanceof LogoError);
  let pulled = 0, cancelled = false;
  const endless = new ReadableStream({ pull(c) { pulled++; c.enqueue(new Uint8Array(4)); }, cancel() { cancelled = true; } });
  r = await run([() => new Response(endless)], { maxBytes: 10 });
  assert.ok(r.error instanceof LogoError);
  assert.ok(pulled <= 5, 'read past the limit');
  assert.equal(cancelled, true);
  assert.equal((await run([() => new Response('x'.repeat(10))], { maxBytes: 10 })).value, 'x'.repeat(10));
});
