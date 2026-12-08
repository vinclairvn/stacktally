// Local server: the only writer of a data workspace. Listens on 127.0.0.1 only.
// Guards: Host and Origin must be this server (blocks DNS rebinding and other sites); writes need the session token
// (HttpOnly cookie for the browser, header for the CLI) plus the x-stacktally header. No CORS, no default password.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ensureWorkspace, readText, readDb, applyAndWrite, workspaceInfo, paths, tFor, StoreError, backupInfo, restoreBackup, replaceImport, wipeData, KEEP_BACKUPS, KEEP_DAYS, KEEP_WEEKS } from './store.js';
import { reminderService } from './reminders.js';
import { core } from '../core/index.js';
import { listLogos, readLogo } from './logos.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DEFAULT_PORT = 4747;
// An SVG shown as a document by itself still runs no script and loads nothing.
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const STATIC = { '/': 'ui/index.html', '/index.html': 'ui/index.html', '/app.js': 'ui/app.js', '/boot.js': 'ui/boot.js', '/app.css': 'ui/app.css', '/core.js': 'src/core/index.js', '/manifest.webmanifest': 'ui/manifest.webmanifest' };
// UI modules: ui/<name>.js, ui/lib/<name>.js, ui/views/<name>.js, ui/i18n/<name>.js. The name pattern allows no dot and no extra slash, so no path can leave ui/.
const UI_MODULE = /^\/(?:(?:lib|views|i18n)\/)?[a-z0-9-]+\.js$/;
export const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

export function serverFile(dir) { return path.join(paths(dir).state, 'server.json'); }

// The running server for this workspace, if any (pid file + health check). Never touches another program's port.
export async function findRunning(dir) {
  let info; try { info = JSON.parse(fs.readFileSync(serverFile(dir), 'utf8')); } catch { return null; }
  try {
    const r = await fetch(`http://127.0.0.1:${info.port}/api/health`, { signal: AbortSignal.timeout(1500) });
    const j = await r.json();
    if (j.name === 'stacktally' && path.resolve(j.dataDir) === path.resolve(dir)) return Object.assign({}, info, { version: j.version || null });
  } catch { }
  return null;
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

function cookieToken(req) { const m = /(?:^|;\s*)st_token=([a-f0-9]+)/.exec(req.headers.cookie || ''); return m ? m[1] : null; }
function same(a, b) { return !!a && !!b && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); }

export function createServer(dir, opts = {}) {
  ensureWorkspace(dir);
  const token = opts.token || crypto.randomBytes(24).toString('hex');
  const reminders = reminderService(dir, VERSION, opts.reminders);
  let port = null;
  const okHost = (h) => h === `127.0.0.1:${port}` || h === `localhost:${port}`;
  const okOrigin = (o) => !o || o === `http://127.0.0.1:${port}` || o === `http://localhost:${port}`;

  const server = http.createServer(async (req, res) => {
    try {
      const t = (k, prm) => tFor(dir)(k, prm); // read the language only when a message is needed
      if (!okHost(req.headers.host)) return send(res, 421, t('srvHost'));
      if (!okOrigin(req.headers.origin)) return send(res, 403, { error: t('srvOrigin') });
      const url = new URL(req.url, `http://127.0.0.1:${port}`), p = url.pathname;
      if (p.startsWith('/api/')) {
        // The health check is the one open route (the CLI uses it to find the server). Every other route, reads included, needs the session token.
        if (p === '/api/health' && req.method === 'GET') return send(res, 200, { name: 'stacktally', version: VERSION, pid: process.pid, dataDir: dir });
        if (!same(cookieToken(req), token) && !same(req.headers['x-stacktally-token'], token)) return send(res, 401, { error: t('srvSession') });
        if (req.method !== 'GET' && req.headers['x-stacktally'] !== '1') return send(res, 403, { error: t('srvHeader') });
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
        if (p === '/api/info' && req.method === 'GET') return send(res, 200, Object.assign({ name: 'stacktally', version: VERSION }, workspaceInfo(dir), { logos: listLogos(dir) }));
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
        if (p === '/api/shutdown' && req.method === 'POST') { send(res, 200, { ok: true }); setTimeout(() => server.close(), 50); return; }
        return send(res, 404, { error: t('srvNoRoute') });
      }
      if (req.method !== 'GET') return send(res, 405, t('srvReadOnly'));
      // /logos/<slug>.svg: the workspace's own logo first, then the bundled one. Slug is a-z 0-9 "-" only; the file is checked again before it is sent.
      const lg = /^\/logos\/([a-z0-9][a-z0-9-]{0,63})\.svg$/.exec(p);
      if (lg) {
        const logo = readLogo(dir, lg[1]);
        if (!logo) return send(res, 404, t('srvNotFound'));
        res.writeHead(200, { 'content-type': MIME['.svg'], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': SVG_CSP });
        return res.end(logo.text);
      }
      let rel = STATIC[p];
      if (!rel && UI_MODULE.test(p)) rel = 'ui' + p;
      if (!rel && p.startsWith('/assets/')) rel = path.posix.normalize(p.slice(1));
      if (!rel || rel.includes('..')) return send(res, 404, t('srvNotFound'));
      const file = path.join(ROOT, rel);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, t('srvNotFound'));
      const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
      if (path.extname(file) === '.svg') headers['content-security-policy'] = SVG_CSP;
      if (rel === 'ui/index.html') {
        headers['set-cookie'] = `st_token=${token}; HttpOnly; SameSite=Strict; Path=/`;
        headers['content-security-policy'] = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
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
      server.once('error', (e) => { if (e.code === 'EADDRINUSE' && cur < preferred + tries - 1) { cur++; attempt(); } else reject(e); });
      server.listen(cur, '127.0.0.1', () => {
        port = server.address().port;
        fs.writeFileSync(serverFile(dir), JSON.stringify({ pid: process.pid, port, token, startedAt: new Date().toISOString() }));
        reminders.start();
        resolve(port);
      });
    };
    attempt();
  });
  server.on('close', () => { reminders.close(); try { const s = JSON.parse(fs.readFileSync(serverFile(dir), 'utf8')); if (s.pid === process.pid) fs.unlinkSync(serverFile(dir)); } catch { } });
  server.token = token;
  return server;
}
