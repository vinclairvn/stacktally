// Local server: the only writer of a data workspace. Listens on 127.0.0.1 only.
// Workspace requests require an explicit browser or CLI credential. Writes also require the x-stacktally header.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ensureWorkspace, workspaceRoot, pidAlive, langOf, readText, readDb, applyAndWrite, workspaceInfo, paths, tFor, StoreError, backupInfo, restoreBackup, replaceImport, wipeData, KEEP_BACKUPS, KEEP_DAYS, KEEP_WEEKS } from './store.js';
import { translator } from '../i18n/cli.js';
import { reminderService } from './reminders.js';
import { usageService } from './usage.js';
import { chatService } from './chat.js';
import { shortcutService } from './shortcut.js';
import { core } from '../core/index.js';
import { findLogo, listLogos, validateSvg } from './logos.js';
import { protectEntry, readPrivateFile, removePrivateFile, writePrivateFile } from './private-fs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_PORT = 7979;
// An SVG shown as a document by itself still runs no script and loads nothing.
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ttf': 'font/ttf', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const STATIC = { '/': 'ui/index.html', '/index.html': 'ui/index.html', '/app.js': 'ui/app.js', '/boot.js': 'ui/boot.js', '/app.css': 'ui/app.css', '/core.js': 'src/core/index.js', '/manifest.webmanifest': 'ui/manifest.webmanifest' };
// UI modules: ui/<name>.js, ui/lib/<name>.js, ui/views/<name>.js, ui/i18n/<name>.js. The name pattern allows no dot and no extra slash, so no path can leave ui/.
const UI_MODULE = /^\/(?:(?:lib|views|i18n)\/)?[a-z0-9-]+\.js$/;
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

export function serverFile(dir) { return path.join(paths(dir).state, 'server.json'); }

export function validPort(port) { return Number.isInteger(port) && port >= 1 && port <= 65535; }
const proof = (token, nonce) => crypto.createHmac('sha256', token).update(nonce).digest('hex');
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

// Authenticate the listener on the same TCP connection that will carry the privileged request.
// Node's http client does not follow redirects. Only the challenge can open a connection.
export async function requestControl(dir, route, body) {
  const file = serverFile(dir);
  protectEntry(path.dirname(file));
  protectEntry(file);
  let info; try { info = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT' || e instanceof SyntaxError) return null; throw e; }
  if (!pidAlive(info?.pid)) return null;
  function blocked(kind, version) {
    const message = translator(langOf(dir, { discovery: true }))(kind === 'legacy' ? 'legacyServer' : 'unknownServer', { running: version, pid: info.pid });
    if (route !== '/api/control' && route !== '/api/shutdown') throw new StoreError(kind, message);
    return { kind, message, port: validPort(info.port) ? info.port : null, data: { pid: info.pid, version } };
  }
  if (!validPort(info.port) || typeof info.token !== 'string' || !/^([0-9a-f]{48}|[0-9a-f]{64}|[A-Za-z0-9_-]{43})$/.test(info.token)) return blocked('unverified');
  // Health is public. Only compare with paths supplied by the workspace owner.
  const matchesDir = candidate => typeof candidate === 'string' && path.isAbsolute(candidate) &&
    [path.resolve(dir), workspaceRoot(dir)].some(root => path.relative(root, candidate) === '');
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  function request(path, options, payload) {
    return new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port: info.port, path, agent, ...options }, res => {
        const chunks = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', chunk => {
          size += chunk.length;
          if (!options.headers && size > 1024) req.destroy(new Error('Invalid health response'));
          else chunks.push(chunk);
        });
        res.on('end', () => {
          try { resolve({ port: info.port, status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString()) }); }
          catch (e) { reject(e); }
        });
      });
      req.on('error', reject);
      req.end(payload);
    });
  }
  async function probeLegacy() {
    let r;
    try { r = await request('/api/health', { signal: AbortSignal.timeout(1500) }); } catch { /* A live marker still reserves this workspace. */ }
    const data = r?.data;
    if (r?.status === 200 && data?.name === 'stacktally' && typeof data.version === 'string' &&
        /^[0-9][0-9A-Za-z.+-]{0,63}$/.test(data.version) && matchesDir(data.dataDir)) {
      return blocked('legacy', data.version);
    }
    return blocked('unverified');
  }
  try {
    if (info.token.length === 48) return await probeLegacy();
    const nonce = crypto.randomBytes(16).toString('hex');
    let health;
    try { health = await request('/api/health?nonce=' + nonce, { signal: AbortSignal.timeout(1500) }); }
    catch { return await probeLegacy(); }
    if (health.status !== 200 || health.data?.name !== 'stacktally' || !same(health.data.proof, proof(info.token, nonce))) return await probeLegacy();
    agent.createConnection = (_opts, cb) => cb(new Error(tFor(dir)('notRunning')));
    const headers = { 'x-stacktally-token': info.token, 'x-stacktally': '1', 'content-type': 'application/json' };
    let meta;
    try { meta = await request('/api/control', { headers, signal: AbortSignal.timeout(1500) }); } catch { return blocked('unverified'); }
    if (meta.status !== 200 || !matchesDir(meta.data?.dataDir) || meta.data.pid !== info.pid) return blocked('unverified');
    if (route === '/api/control') return meta;
    return await request(route, { headers, method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(30000) }, JSON.stringify(body));
  } finally { agent.destroy(); }
}

export async function findRunning(dir) {
  const r = await requestControl(dir, '/api/control');
  if (!r) return null;
  if (r.kind) return { kind: r.kind, message: r.message, port: r.port, ...r.data };
  return { port: r.port, version: r.data.version, pid: r.data.pid };
}

function send(res, code, body, headers) {
  const isStr = typeof body === 'string' || Buffer.isBuffer(body);
  res.writeHead(code, Object.assign({ 'content-type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' }, headers || {}));
  res.end(isStr ? body : JSON.stringify(body));
}

// Past the limit the body is no longer kept, but it is still read to the end (and thrown away) before the 413 goes out: a server that answers and
// closes while the client is still sending makes the client see a reset instead of the answer. Beyond DRAIN_MAX the connection is cut.
const BODY_LIMIT = 5 * 1024 * 1024, DRAIN_MAX = 64 * 1024 * 1024;
function readBody(req, t, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    let n = 0, over = false; const chunks = [];
    req.on('data', (c) => { n += c.length; if (n > limit) { over = true; chunks.length = 0; } else chunks.push(c); if (n > DRAIN_MAX) { reject(new StoreError('too_big', t('srvTooBig'))); req.destroy(); } });
    req.on('end', () => (over ? reject(new StoreError('too_big', t('srvTooBig'))) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

export function createServer(dir, opts = {}) {
  dir = ensureWorkspace(dir).dir;
  let token, browser, startedAt;
  const codes = new Map(), now = opts.now || Date.now;
  const state = paths(dir).state;
  const redirects = new Map();
  function clearRedirects() {
    for (const name of fs.readdirSync(state)) {
      if (!/^pair-[a-f0-9]{32}\.html$/.test(name)) continue;
      removePrivateFile(path.join(state, name));
    }
    for (const timer of redirects.values()) clearTimeout(timer);
    redirects.clear();
  }
  let published = false;
  const usage = usageService(dir, opts.usage);
  const reminders = reminderService(dir, VERSION, { live: usage.live, ...opts.reminders });
  const chat = chatService(dir, usage, opts.chat);
  const shortcut = shortcutService(dir, opts.shortcut);
  let port = null;
  const okHost = (h) => h === `127.0.0.1:${port}` || h === `localhost:${port}`;

  const server = http.createServer(async (req, res) => {
    try {
      const t = (k, prm) => tFor(dir)(k, prm); // read the language only when a message is needed
      if (!okHost(req.headers.host)) return send(res, 421, t('srvHost'));
      if (req.headers.origin !== undefined && req.headers.origin !== 'http://' + req.headers.host) return send(res, 403, { error: t('srvOrigin') });
      const url = new URL(req.url, `http://127.0.0.1:${port}`), p = url.pathname;
      if (p.startsWith('/api/')) {
        if (p === '/api/health' && req.method === 'GET') return send(res, 200, { name: 'stacktally', proof: proof(token, url.searchParams.get('nonce') || '') });
        const control = same(req.headers['x-stacktally-token'], token);
        const controlOnly = ['/api/control', '/api/pair/new'].includes(p);
        const exchange = p === '/api/pair' && req.method === 'POST';
        if (!exchange && !control && (controlOnly || !same(req.headers['x-stacktally-auth'], browser))) return send(res, 401, { error: t('srvSession') });
        if (req.method !== 'GET' && req.headers['x-stacktally'] !== '1') return send(res, 403, { error: t('srvHeader') });
        if (p === '/api/control' && req.method === 'GET') return send(res, 200, { pid: process.pid, version: VERSION, dataDir: path.resolve(dir) });
        if (p === '/api/pair/new' && req.method === 'POST') {
          const options = JSON.parse(await readBody(req, t, 1024) || '{}');
          const time = now();
          for (const [code, expires] of codes) if (expires <= time) codes.delete(code);
          const code = crypto.randomBytes(32).toString('base64url');
          codes.set(code, time + 60000);
          if (process.platform !== 'win32' || options?.redirect || redirects.size) {
            protectEntry(state);
            clearRedirects();
            if (options?.redirect) {
              const name = 'pair-' + crypto.randomBytes(16).toString('hex') + '.html';
              const file = path.join(state, name);
              const link = `http://127.0.0.1:${port}/#pair=${code}`;
              writePrivateFile(file, '<!doctype html><meta name="referrer" content="no-referrer"><script>location.replace(' + JSON.stringify(link) + ')</script>', { exclusive: true });
              const timer = setTimeout(() => {
                try { removePrivateFile(file); } catch (e) { if (e.code !== 'ENOENT') console.error(e.message); }
                redirects.delete(name);
              }, 60000);
              redirects.set(name, timer.unref());
              return send(res, 200, { code, name });
            }
          }
          return send(res, 200, { code });
        }
        if (exchange) {
          let code;
          try { code = JSON.parse(await readBody(req, t, 1024))?.code; } catch { /* Missing or invalid code. */ }
          const expires = codes.get(code);
          if (!codes.delete(code) || expires <= now()) return send(res, 401, { error: t('srvSession') });
          return send(res, 200, { credential: browser });
        }
        const lg = /^\/api\/logos\/([a-z0-9][a-z0-9-]{0,63})\.svg$/.exec(p);
        if (lg && req.method === 'GET') {
          const logo = findLogo(dir, lg[1]);
          if (logo?.where !== 'workspace') return send(res, 404, t('srvNotFound'));
          protectEntry(path.dirname(logo.file));
          const svg = readPrivateFile(logo.file);
          if (!validateSvg(svg).ok) return send(res, 404, t('srvNotFound'));
          return send(res, 200, svg, { 'content-type': MIME['.svg'], 'content-security-policy': SVG_CSP });
        }
        if (p === '/api/reminders/sent' && req.method === 'GET') return send(res, 200, { sent: reminders.sent() });
        if (p === '/api/reminders/status' && req.method === 'GET') {
          const { db } = readDb(dir);
          return send(res, 200, { example: reminders.example(db), update: await reminders.update(), rev: db.meta.revision });
        }
        if ((p === '/api/reminders/sent' || p === '/api/reminders/test') && req.method === 'POST') {
          let body;
          try { body = JSON.parse(await readBody(req, t, 8192)); }
          catch (e) { return send(res, e.code === 'too_big' ? 413 : 400, { error: t('srvBadJson') }); }
          if (p === '/api/reminders/sent') {
            if (typeof body?.key !== 'string') return send(res, 400, { error: t('srvBadJson') });
            return send(res, 200, { claimed: reminders.browserClaim(body.key) });
          }
          if (!Number.isSafeInteger(body?.baseRev)) return send(res, 422, { error: t('srvNeedRev') });
          const result = await reminders.testSend(body.baseRev);
          if (result === 'stale') return send(res, 409, { error: t('stConflict', { rev: readDb(dir).db.meta.revision }) });
          return send(res, result ? 200 : 422, { ok: result });
        }
        if (p === '/api/info' && req.method === 'GET') {
          const logos = listLogos(dir), workspaceLogos = logos.filter(slug => findLogo(dir, slug)?.where === 'workspace');
          return send(res, 200, { name: 'stacktally', version: VERSION, startedAt, ...workspaceInfo(dir), logos, workspaceLogos });
        }
        if (p === '/api/rev' && req.method === 'GET') { try { return send(res, 200, { rev: core.migrate(JSON.parse(readText(dir))).meta.revision }); } catch { return send(res, 500, { error: t('srvDataBroken') }); } }
        if (p === '/api/db' && req.method === 'GET') { const r = readDb(dir); return send(res, 200, { text: readText(dir), rev: r.db.meta.revision, ok: r.ok, errors: r.errors.slice(0, 20) }); }
        if (p === '/api/import/replace' && req.method === 'POST') {
          if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: t('srvNeedJson') });
          let body;
          try { body = JSON.parse(await readBody(req, t)); }
          catch (e) { return send(res, e.code === 'too_big' ? 413 : 400, { error: e.code === 'too_big' ? e.message : t('srvBadJson') }); }
          if (body?.confirm !== 'replace') return send(res, 400, { error: t('importConfirm') });
          if (!Number.isSafeInteger(body.baseRev) || body.baseRev < 0) return send(res, 422, { error: t('srvNeedRev') });
          try {
            const out = replaceImport(dir, body.data, body.baseRev);
            return send(res, 200, { rev: out.newRevision, saved: out.saved });
          } catch (e) {
            if (e.code === 'conflict') return send(res, 409, { error: e.message });
            if (e.code === 'locked') return send(res, 423, { error: e.message });
            if (['import_format', 'import_shape', 'import_invalid', 'newer_schema', 'bad_schema_version', 'restore_invalid'].includes(e.code)) {
              return send(res, 422, { error: e.message });
            }
            throw e;
          }
        }
        if (p === '/api/ops' && req.method === 'POST') {
          if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: t('srvNeedJson') });
          let body;
          try { body = JSON.parse(await readBody(req, t)); }
          catch (e) {
            if (e instanceof StoreError && e.code === 'too_big') return send(res, 413, { error: e.message }, { connection: 'close' });
            return send(res, 400, { error: t('srvBadJson') });
          }
          if (!Array.isArray(body.ops)) return send(res, 400, { error: t('srvNeedOps') });
          if (!Number.isInteger(body.baseRev) || body.baseRev < 0) return send(res, 422, { error: t('srvNeedRev') });
          try {
            const out = applyAndWrite(dir, body.ops, body.by === 'cli' ? 'cli' : 'ui', body.baseRev);
            return send(res, 200, { text: out.text, rev: out.db.meta.revision, changes: out.changes.length });
          } catch (e) {
            if (e.code === 'conflict') return send(res, 409, { error: e.message, text: e.text, rev: e.rev });
            if (e.code === 'locked') return send(res, 423, { error: e.message });
            if (e.code === 'invalid') return send(res, 422, { error: e.message, errors: e.errors });
            throw e;
          }
        }
        // Backups (Settings page): list them, put one back, delete all data. Restore and wipe save the current file to backups/ first.
        if (p === '/api/backups' && req.method === 'GET') {
          const list = backupInfo(dir).reverse().map((x) => ({ file: x.file, at: x.at, revision: x.revision, bytes: x.bytes }));
          return send(res, 200, { backups: list, keep: { backups: KEEP_BACKUPS, days: KEEP_DAYS, weeks: KEEP_WEEKS } });
        }
        if ((p === '/api/restore' || p === '/api/wipe') && req.method === 'POST') {
          let body;
          try { body = JSON.parse(await readBody(req, t, 4096)); } catch (e) { return send(res, e instanceof StoreError ? 413 : 400, { error: e instanceof StoreError ? e.message : t('srvBadJson') }); }
          try {
            if (p === '/api/wipe') {
              if (!body || body.confirm !== 'delete') return send(res, 400, { error: t('srvNeedConfirm') });
              if (!Number.isSafeInteger(body.baseRev) || body.baseRev < 0) return send(res, 422, { error: t('srvNeedRev') });
              const out = wipeData(dir, { baseRev: body.baseRev });
              return send(res, 200, { rev: out.newRevision, saved: out.saved });
            }
            const name = body && body.file;
            if (typeof name !== 'string' || !backupInfo(dir).some((x) => x.file === name)) return send(res, 404, { error: t('srvNoBackup') });
            if (!Number.isSafeInteger(body.baseRev) || body.baseRev < 0) return send(res, 422, { error: t('srvNeedRev') });
            const out = restoreBackup(dir, name, { baseRev: body.baseRev });
            return send(res, 200, { rev: out.newRevision, saved: out.saved, from: out.revision });
          } catch (e) {
            if (e.code === 'locked') return send(res, 423, { error: e.message });
            if (e.code === 'conflict') return send(res, 409, { error: e.message, rev: e.rev });
            if (e.code === 'restore_invalid' || e.code === 'invalid') return send(res, 422, { error: e.message });
            if (e.code === 'restore_missing') return send(res, 404, { error: e.message });
            throw e;
          }
        }
        const usageRoute = /^\/api\/usage\/(preview|signin|link|refresh|unlink|pause|assign|statusline)$/.exec(p);
        if ((p === '/api/usage' && req.method === 'GET') || (usageRoute && req.method === 'POST')) {
          let body;
          if (usageRoute) {
            if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return send(res, 415, { error: t('srvNeedJson') });
            try { body = JSON.parse(await readBody(req, t, 8192)); }
            catch (e) { return send(res, e.code === 'too_big' ? 413 : 400, { error: t('srvBadJson') }); }
          }
          try { return send(res, 200, await usage.request(usageRoute?.[1] || 'status', body)); }
          catch (e) {
            const code = e instanceof StoreError ? e.code : 'invalid';
            const status = code === 'locked' ? 423 : ['conflict', 'need_preview', 'config_changed'].includes(code) ? 409 : 422;
            return send(res, status, { code, error: t('usageError', { code }) });
          }
        }
        const chatRoute = /^\/api\/chat\/(open|send|stream|stop|close|share)$/.exec(p);
        if (chatRoute && req.method === 'POST') {
          if (control) return send(res, 403, { error: t('srvSession') }); // a conversation belongs to a browser tab, never to the CLI credential
          if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return send(res, 415, { error: t('srvNeedJson') });
          let body;
          try { body = JSON.parse(await readBody(req, t, 256 * 1024)); }
          catch (e) { return send(res, e.code === 'too_big' ? 413 : 400, { error: t('srvBadJson') }); }
          try {
            if (chatRoute[1] === 'stream') return chat.stream(body ?? {}, res);
            return send(res, 200, await chat.request(chatRoute[1], body));
          } catch (e) {
            const code = e instanceof StoreError ? e.code : 'invalid';
            return send(res, code === 'chat_gone' ? 404 : ['busy', 'share_changed', 'link_changed', 'identity_changed'].includes(code) ? 409 : 422, { code });
          }
        }
        // The desktop icon: whether one is there, and make it. Only a browser tab asks; the CLI has `stacktally shortcut`.
        if (p === '/api/shortcut' && req.method === 'GET') return send(res, 200, await shortcut.status());
        if (p === '/api/shortcut' && req.method === 'POST') {
          if (control) return send(res, 403, { error: t('srvSession') });
          try { return send(res, 200, await shortcut.make()); }
          catch (e) { return send(res, 422, { code: e.code || 'failed', error: t('shortcutFailed') }); }
        }
        if (p === '/api/shutdown' && req.method === 'POST') {
          if (!control) {
            let body;
            try { body = JSON.parse(await readBody(req, t, 8192)); }
            catch (e) { return send(res, e.code === 'too_big' ? 413 : 400, { error: t('srvBadJson') }); }
            if (body?.confirm !== 'stop' || Object.keys(body).length !== 1) return send(res, 400, { error: t('srvStopConfirm') });
          }
          res.once('finish', () => server.close());
          return send(res, 200, { ok: true });
        }
        return send(res, 404, { error: t('srvNoRoute') });
      }
      if (req.method !== 'GET') return send(res, 405, t('srvReadOnly'));
      const lg = /^\/logos\/([a-z0-9][a-z0-9-]{0,63})\.svg$/.exec(p);
      let rel = lg ? 'assets/logos/' + lg[1] + '.svg' : STATIC[p];
      if (!rel && UI_MODULE.test(p)) rel = 'ui' + p;
      if (!rel && p.startsWith('/assets/')) rel = path.posix.normalize(p.slice(1));
      if (!rel || rel.includes('..')) return send(res, 404, t('srvNotFound'));
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, t('srvNotFound'));
      const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
      if (path.extname(file) === '.svg') headers['content-security-policy'] = SVG_CSP;
      if (rel === 'ui/index.html') {
        headers['content-security-policy'] = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
      }
      res.writeHead(200, headers); fs.createReadStream(file).pipe(res);
    } catch (e) {
      if (e instanceof StoreError) return send(res, 500, { error: e.message });
      send(res, 500, { error: tFor(dir)('srvError', { msg: e.message }) });
    }
  });

  // Try the preferred port, then the next ones; a busy port belongs to someone else and is left alone.
  server.start = (preferred = DEFAULT_PORT, tries = 20) => new Promise((resolve, reject) => {
    let cur = preferred;
    const attempt = () => {
      function onError(e) {
        server.off('listening', onListen);
        if (e.code === 'EADDRINUSE' && cur < Math.min(65535, preferred + tries - 1)) { cur++; attempt(); } else reject(e);
      }
      function onListen() {
        server.off('error', onError);
        port = server.address().port;
        token = crypto.randomBytes(32).toString('hex');
        browser = crypto.randomBytes(32).toString('base64url');
        codes.clear();
        published = false;
        try {
          startedAt = new Date().toISOString();
          writePrivateFile(serverFile(dir), JSON.stringify({ pid: process.pid, port, token, startedAt }), { exclusive: false });
          published = true;
        } catch (e) {
          server.close(() => reject(e));
          return;
        }
        reminders.start();
        usage.start();
        resolve(port);
      }
      server.once('error', onError);
      server.once('listening', onListen);
      server.listen(cur, '127.0.0.1');
    };
    attempt();
  });
  // Abort children before waiting for HTTP requests that are awaiting them.
  const close = server.close.bind(server);
  server.close = callback => {
    const stopped = Promise.all([chat.close(), usage.close()]);
    return close(callback && (error => stopped.then(() => callback(error))));
  };
  server.on('close', () => {
    reminders.close();
    for (const [name, timer] of redirects) {
      clearTimeout(timer);
      try { removePrivateFile(path.join(state, name)); } catch (e) { if (e.code !== 'ENOENT') console.error(e.message); }
    }
    if (!published) return;
    try { const s = JSON.parse(fs.readFileSync(serverFile(dir), 'utf8')); if (s.token === token) fs.unlinkSync(serverFile(dir)); } catch { }
  });
  Object.defineProperty(server, 'token', { get: () => token });
  return server;
}
