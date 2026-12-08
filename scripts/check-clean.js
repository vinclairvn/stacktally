// Run with node scripts/check-clean.js. Without flags, scan tracked and nonignored working files.
// --repo DIR selects a repository. --history checks HEAD and all local heads/tags, including
// file versions, identities, messages and ref names (remote-tracking names included).
// --refs LIST selects exact comma-separated ref names for history; HEAD and object IDs also work.
// --release requires complete history, real inputs and approved hashes for every binary exclusion.
// --artifact ZIP|TGZ|DIR checks a built payload instead of the working files.
// --private DIR (or STACKTALLY_PRIVATE_DATA) reads workspace identifiers locally.
// --private-list FILE adds literal identifiers, one per line. --require-private requires terms.
// --identity checks effective Git identities. --range A..B checks identities/messages of outgoing
// commits; a single tip checks all ancestors (new ref). --push-ref NAME checks a proposed ref.
// Exit 0 on pass, 1 on findings, 2 on incomplete scans. Errors never relay raw Git or input text.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { translator, pickLang } from '../src/i18n/cli.js';
import { checkArchiveName, crc32, regularPath } from './build-release.js';

const t = translator(pickLang());
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const binaryExt = /\.(?:png|jpe?g|ttf|woff2?|ico|webp|zip)$/i;
const maxText = 4 * 1024 * 1024;
const archiveLimit = 128 * 1024 * 1024;
const envFile = /(?:^|\/)(?:\.env[^/]*|[^/]*\.env)(?:\/|$)/i;
const digest = data => createHash('sha256').update(data).digest('hex');
class Incomplete extends Error {}
function requireScan(condition, reason = 'unsupported or incomplete input') {
  if (!condition) throw new Incomplete(reason);
}
function fields(buffer) {
  if (!buffer.length) return [];
  requireScan(buffer.at(-1) === 0);
  return utf8.decode(buffer.subarray(0, -1)).split('\0');
}
const basic = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bAKIA[0-9A-Z]{16}\b/, /\bAIza[0-9A-Za-z_-]{35}\b/,
  new RegExp('[' + String.fromCharCode(0x200b, 0x200c, 0x200d, 0x2060, 0xfeff) + ']'),
];
const escape = word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function privateRules(options) {
  const words = new Set(), cards = new Set();
  const dir = options.private || process.env.STACKTALLY_PRIVATE_DATA;
  if (dir) {
    const files = fs.readdirSync(path.join(dir, 'data'));
    const name = ['stacktally.json', 'acc.json'].find(f => files.includes(f));
    requireScan(name, 'private input missing');
    let db;
    try { db = JSON.parse(fs.readFileSync(regularPath(dir, 'data/' + name), 'utf8')); }
    catch { throw new Incomplete(t('ccBadPrivate')); }
    requireScan(db && typeof db === 'object' && !Array.isArray(db), 'invalid private input');
    const add = word => {
      const lower = word.toLowerCase();
      if (lower.length >= 5 && !['admin', 'support', 'contact', 'hello', 'info', 'vinclair.cloud', 'vinclair.93'].includes(lower)) words.add(lower);
    };
    for (const { address } of db.emails || []) if (address) { add(address); add(address.split('@')[0]); }
    for (const { handle } of db.accounts || []) if (handle) add(handle);
    for (const { name } of db.domains || []) if (name) add(name);
    for (const { url } of db.websites || []) if (url) add(url.replace(/^https?:\/\//, '').replace(/\/$/, ''));
    for (const { last4 } of db.paymentMethods || []) if (last4) cards.add(String(last4));
  }
  if (options['private-list']) {
    const file = path.resolve(options['private-list']);
    requireScan(!envFile.test(file.replaceAll('\\', '/')) && !fs.lstatSync(file).isSymbolicLink(), 'invalid private list');
    for (const word of utf8.decode(fs.readFileSync(file)).split(/\r?\n/)) if (word.trim()) words.add(word.trim());
  }
  const count = words.size + cards.size;
  if (options['require-private'] || (options.release && (dir || options['private-list']))) requireScan(count, 'private identifiers: not checked (usable input required)');
  const pattern = values => [...values].sort((a, b) => b.length - a.length).map(escape).join('|');
  return {
    count, words: words.size && new RegExp(pattern(words), 'i'),
    cards: cards.size && new RegExp('(?:[•*x#]\\s?|ending\\s|last4\\W{0,4})(?:' + pattern(cards) + ')\\b', 'i'),
    redact: count && new RegExp(pattern([...words, ...cards]), 'gi'),
  };
}

function run() {
  const options = Object.fromEntries(['repo', 'private', 'private-list', 'refs', 'artifact', 'range', 'push-ref'].map(k => [k, { type: 'string' }]));
  for (const key of ['history', 'release', 'require-private', 'identity']) options[key] = { type: 'boolean' };
  const { values: opt } = parseArgs({ options });
  for (const [k, v] of Object.entries(opt)) if (options[k].type === 'string') requireScan(v.length && !v.startsWith('--'), 'missing option value');
  requireScan(!opt.refs || opt.history, '--refs requires --history');
  const root = path.resolve(opt.repo || fileURLToPath(new URL('..', import.meta.url)));
  const privateData = privateRules(opt);
  const redact = label => {
    if (privateData.redact) label = label.replace(privateData.redact, '[redacted]');
    for (const rx of basic) label = label.replace(new RegExp(rx, 'g'), '[redacted]');
    return label.replace(/[\x00-\x1f\x7f]/g, '?');
  };
  let hits = 0, basicHits = 0, pathCount = 0, fileCount = 0, refCount = 0, commitCount = 0, tagCount = 0;
  const excluded = new Set(), blobs = new Set();
  let allow;
  const git = (args, input, statuses = [0]) => {
    const r = spawnSync('git', ['--no-replace-objects', ...args], { cwd: root, input, maxBuffer: 256 * 1024 * 1024 });
    requireScan(!r.error && statuses.includes(r.status) && !r.stderr?.length, 'Git command or object read failed (' + args[0] + ')');
    return r.stdout;
  };
  const resolve = expr => {
    const id = git(['rev-parse', '--verify', '--end-of-options', expr]).toString().trim();
    requireScan(oid.test(id));
    return id;
  };
  if (opt.release) {
    requireScan(git(['rev-parse', '--is-shallow-repository']).toString().trim() === 'false', 'shallow repository');
    resolve('HEAD^{commit}');
  }
  const hit = (kind, label, reason) => {
    hits++;
    console.log(kind + ' ' + redact(label) + '  ' + reason);
  };
  function scan(kind, label, value) {
    let n = 0;
    for (const line of value.split('\n')) {
      n++;
      const where = label + ':' + n;
      if (basic.some(rx => rx.test(line))) {
        basicHits++;
        hit(kind, where, 'basic pattern check');
      }
      if (privateData.words && privateData.words.test(line) || privateData.cards && privateData.cards.test(line)) hit(kind, where, t('ccRulePrivate'));
    }
  }
  function scanPath(name, label = name) {
    pathCount++;
    scan('path', label, name);
    requireScan(!envFile.test(name), 'forbidden environment file path');
  }
  function content(name, label, data, id = digest(data), seenText) {
    fileCount++;
    blobs.add(id);
    if (binaryExt.test(name) || data.length > maxText || data.includes(0)) {
      const hash = digest(data);
      excluded.add(name + ' ' + hash);
      if (opt.release) {
        allow ??= JSON.parse(fs.readFileSync(regularPath(root, 'scripts/binary-allowlist.json'), 'utf8'));
        if (!Object.hasOwn(allow, name) || !Array.isArray(allow[name]) || !allow[name].includes(hash)) hit('content', label, 'unapproved binary digest');
      }
    } else if (!seenText?.has(id)) {
      scan('content', label, utf8.decode(data));
      seenText?.add(id);
    }
  }
  function ident(value, kind, label, policy) {
    const m = /^(.+) <([^<>\r\n]+)> -?\d+ [+-]\d{4}$/.exec(value);
    requireScan(m, 'invalid Git identity');
    scan(kind, label, value);
    if (policy && !/^[^@\s]+@users\.noreply\.github\.com$/i.test(m[2])) hit(kind, label, 'GitHub noreply identity required');
  }
  function objectMetadata(id, type, policy) {
    const raw = utf8.decode(git(['cat-file', type, id]));
    const split = raw.indexOf('\n\n');
    requireScan(split >= 0, 'malformed Git object');
    const headers = raw.slice(0, split).split('\n'), message = raw.slice(split + 2);
    const label = id.slice(0, 10);
    for (const kind of type === 'tag' ? ['tagger'] : ['author', 'committer']) {
      const lines = headers.filter(v => v.startsWith(kind + ' '));
      requireScan(lines.length === 1, 'missing or duplicate Git identity');
      ident(lines[0].slice(kind.length + 1), kind, label, policy);
    }
    scan('message', label + ':(' + type + ' message)', message);
    if (policy && /\b(?:co-authored-by\s*:|generated with\b)/i.test(message)) hit('message', label, 'outgoing commit attribution');
    return headers;
  }
  const commitsFor = tips => {
    const output = git(['rev-list', '--stdin'], tips.join('\n') + '\n').toString().trim();
    const commits = output ? output.split('\n') : [];
    requireScan(commits.every(c => oid.test(c)));
    return commits;
  };
  function history() {
    // for-each-ref has no -z option. %00 terminates each record before Git's newline.
    const raw = utf8.decode(git(['for-each-ref', '--format=%(objectname)%09%(refname)%00', 'refs/heads/', 'refs/tags/', 'refs/remotes/']));
    const records = raw.split('\0\n');
    requireScan(records.pop() === '');
    const chosen = opt.refs?.split(',');
    const pending = new Set(chosen), tips = new Set(), tags = new Set();
    function addTip(id) {
      while (!tags.has(id) && git(['cat-file', '-t', id]).toString().trim() === 'tag') {
        tags.add(id);
        tagCount++;
        const headers = objectMetadata(id, 'tag', false);
        const target = headers[0].slice(7);
        requireScan(headers[0].startsWith('object ') && oid.test(target));
        const tag = headers.find(line => line.startsWith('tag '));
        requireScan(tag);
        scan('ref', id.slice(0, 10), tag.slice(4));
        id = target;
      }
      if (!tags.has(id)) tips.add(resolve(id + '^{commit}'));
    }
    for (const record of records) {
      const [id, ref] = record.split('\t');
      requireScan(oid.test(id) && ref);
      if (chosen && !pending.delete(ref)) continue;
      refCount++;
      scan('ref', ref, ref);
      if (chosen || !ref.startsWith('refs/remotes/')) addTip(id);
    }
    if (!chosen) tips.add(resolve('HEAD^{commit}'));
    for (const ref of pending) {
      requireScan(ref === 'HEAD' || oid.test(ref), 'unknown history ref');
      addTip(resolve(ref));
    }
    const commits = commitsFor([...tips]);
    commitCount += commits.length;
    const byBlob = new Map();
    for (const c of commits) {
      objectMetadata(c, 'commit', false);
      for (const line of fields(git(['ls-tree', '-rz', c]))) {
        const m = /^(?:100644|100755) blob ([0-9a-f]+)\t(.+)$/s.exec(line);
        requireScan(m && oid.test(m[1]), 'unsupported Git tree entry');
        const [, id, name] = m;
        let paths = byBlob.get(id);
        if (!paths) byBlob.set(id, paths = new Map());
        if (paths.has(name)) continue;
        const label = c.slice(0, 10) + ':' + name;
        scanPath(name, label);
        paths.set(name, label);
      }
    }
    const ids = [...byBlob.keys()], seenText = new Set();
    for (let i = 0; i < ids.length; i += 32) {
      const batch = ids.slice(i, i + 32);
      const data = git(['cat-file', '--batch'], batch.join('\n') + '\n');
      let pos = 0;
      for (const id of batch) {
        const end = data.indexOf(10, pos);
        requireScan(end >= pos);
        const header = /^(\w+) blob (\d+)$/.exec(data.toString('ascii', pos, end));
        requireScan(header && header[1] === id, 'missing or invalid Git blob');
        const body = data.subarray(end + 1, end + 1 + Number(header[2]));
        pos = end + 1 + body.length;
        requireScan(body.length === Number(header[2]) && data[pos++] === 10);
        for (const [name, label] of byBlob.get(id)) content(name, label, body, id, seenText);
      }
      requireScan(pos === data.length);
    }
    requireScan(commits.length && ids.length, 'no history to scan');
  }
  if (opt.identity) for (const kind of ['author', 'committer']) {
    ident(utf8.decode(git(['var', 'GIT_' + kind.toUpperCase() + '_IDENT'])).trimEnd(), kind, 'effective identity', true);
  }
  if (opt['push-ref']) scan('ref', opt['push-ref'], opt['push-ref']);
  if (opt.range) {
    const parts = opt.range.split('..');
    requireScan(parts.length <= 2 && parts.every(s => s && !s.startsWith('-') && !s.startsWith('.')), 'invalid range');
    const commits = commitsFor(parts.map(s => resolve(s + '^{commit}')).reverse().map((s, i) => i ? '^' + s : s));
    for (const c of commits) objectMetadata(c, 'commit', true);
    if (!opt.history) commitCount = commits.length;
  }
  if (opt.history) history();
  if (opt.artifact) {
    const names = [];
    const before = fileCount;
    scanArtifact(path.resolve(opt.artifact), (name, data, wrapped) => {
      scanPath(name);
      checkArchiveName(name);
      const rel = wrapped ? name.replace(/^(?:package|stacktally-[^/]+)\//, '') : name;
      names.push(rel, name);
      if (data !== null) content(rel, name, data);
    });
    // Match the repository's ignore rules even if a packager included an ignored entry.
    const ignored = git(['check-ignore', '--no-index', '-z', '--stdin'], Buffer.from(names.join('\0') + '\0'), [0, 1]);
    for (const name of fields(ignored)) hit('path', name, 'ignored artifact entry');
    requireScan(fileCount > before, 'empty artifact');
  } else if (!opt.history && (!opt.identity && !opt.range || opt.release)) {
    for (const name of fields(git(['ls-files', '-coz', '--exclude-standard']))) {
      scanPath(name);
      content(name, name, fs.readFileSync(regularPath(root, name)));
    }
    requireScan(fileCount, 'no files scanned');
  }
  for (const name of excluded) console.log('excluded ' + redact(name));
  console.log(refCount + ' refs, ' + commitCount + ' commits, ' + blobs.size + ' unique blobs, ' + pathCount + ' paths, ' + tagCount + ' annotated tags, ' + excluded.size + ' binary versions excluded');
  console.log('private identifiers: ' + (privateData.count ? privateData.count + ' private words checked' : 'not checked'));
  console.log('basic pattern check: ' + (basicHits ? t('ccDirty', { n: basicHits }) : t('ccClean')));
  if (hits) console.log(t('ccDirty', { n: hits }));
  process.exitCode = hits ? 1 : 0;
}

function zipEntries(buf, entry) {
  const end = buf.length - 22;
  const u16 = pos => buf.readUInt16LE(pos);
  const u32 = pos => buf.readUInt32LE(pos);
  // Info-ZIP stores timestamps and numeric Unix ownership here. Reject extensions that
  // could override the entry name, file type or sizes seen by a different extractor.
  function checkExtra(pos, length) {
    const end = pos + length;
    requireScan(end <= buf.length);
    while (pos < end) {
      const type = u16(pos), size = u16(pos + 2);
      pos += 4;
      requireScan(pos + size <= end);
      if (type === 0x5455) {
        requireScan([1, 5, 9, 13].includes(size) && !(buf[pos] & ~7));
      } else if (type === 0x7875) {
        const uid = buf[pos + 1], gid = buf[pos + 2 + uid];
        requireScan(buf[pos] === 1 && uid >= 1 && uid <= 8 && gid >= 1 && gid <= 8 && size === 3 + uid + gid);
      } else throw new Incomplete('unsupported ZIP metadata');
      pos += size;
    }
  }
  requireScan(end >= 0 && u32(end) === 0x06054b50 && u32(end + 4) === 0 && u16(end + 20) === 0, 'unsupported ZIP trailer');
  const count = u16(end + 10), central = u32(end + 16);
  requireScan(count > 0 && u16(end + 8) === count && central + u32(end + 12) === end);
  const localRanges = [], names = new Set();
  let p = central, total = 0;
  for (let i = 0; i < count; i++) {
    requireScan(p + 46 <= end && u32(p) === 0x02014b50);
    const flags = u16(p + 8), method = u16(p + 10), crc = u32(p + 16);
    const packed = u32(p + 20), size = u32(p + 24), len = u16(p + 28);
    const local = u32(p + 42), type = (u32(p + 38) >>> 16) & 0o170000;
    requireScan(!(flags & ~(method === 8 ? 0x080e : 0x0808)) && [0, 8].includes(method) && [0, 0o100000, 0o040000].includes(type), 'unsupported ZIP entry or link');
    requireScan(u16(p + 32) === 0 && u16(p + 34) === 0, 'unsupported ZIP metadata');
    const centralExtra = u16(p + 30);
    checkExtra(p + 46 + len, centralExtra);
    requireScan(local + 30 <= central && u32(local) === 0x04034b50 && u16(local + 6) === flags && u16(local + 8) === method);
    const nameBytes = buf.subarray(p + 46, p + 46 + len);
    requireScan(u16(local + 26) === len && buf.subarray(local + 30, local + 30 + len).equals(nameBytes));
    const localExtra = u16(local + 28);
    checkExtra(local + 30 + len, localExtra);
    const archiveName = utf8.decode(nameBytes);
    const dir = archiveName.endsWith('/'), name = checkArchiveName(dir ? archiveName.slice(0, -1) : archiveName);
    requireScan(!envFile.test(name), 'forbidden environment file path');
    requireScan(!names.has(name.toLowerCase()) && (!dir || size === 0) && (type !== 0o040000 || dir));
    names.add(name.toLowerCase());
    total += size;
    const start = local + 30 + len + localExtra;
    let stop = start + packed;
    requireScan(stop <= central && total <= archiveLimit, 'ZIP size limit or truncation');
    if (flags & 8) {
      if (u32(stop) === 0x08074b50) stop += 4;
      requireScan(u32(stop) === crc && u32(stop + 4) === packed && u32(stop + 8) === size);
      stop += 12;
    } else requireScan(u32(local + 14) === crc && u32(local + 18) === packed && u32(local + 22) === size);
    localRanges.push([local, stop]);
    const compressed = buf.subarray(start, start + packed);
    let data = compressed;
    if (method === 8) {
      const result = zlib.inflateRawSync(compressed, { info: true, maxOutputLength: Math.max(size, 1) });
      requireScan(result.engine.bytesWritten === packed, 'trailing deflate data');
      data = result.buffer;
    }
    requireScan(data.length === size && crc32(data) === crc, 'ZIP integrity check failed');
    entry(name, dir ? null : data, true);
    p += 46 + len + centralExtra;
  }
  let next = 0;
  for (const [start, stop] of localRanges.sort((a, b) => a[0] - b[0])) {
    requireScan(start === next, 'unreferenced or overlapping ZIP data');
    next = stop;
  }
  requireScan(p === end && next === central);
}

function tarEntries(compressed, entry) {
  const tar = zlib.gunzipSync(compressed, { maxOutputLength: archiveLimit });
  const names = new Set();
  const field = bytes => {
    const end = bytes.indexOf(0);
    if (end < 0) return utf8.decode(bytes);
    requireScan(bytes.subarray(end).every(b => b === 0));
    return utf8.decode(bytes.subarray(0, end));
  };
  function octal(bytes) {
    const s = bytes.toString('ascii').replace(/[\0 ]+$/g, '').trim();
    requireScan(/^[0-7]+$/.test(s));
    return parseInt(s, 8);
  }
  let pos = 0;
  while (pos + 512 <= tar.length) {
    const h = tar.subarray(pos, pos + 512);
    if (h.every(b => b === 0)) {
      requireScan(pos + 1024 <= tar.length && tar.subarray(pos).every(b => b === 0), 'invalid tar trailer');
      return;
    }
    const checksum = h.reduce((sum, b, i) => sum + (i >= 148 && i < 156 ? 32 : b), 0);
    requireScan(octal(h.subarray(148, 156)) === checksum, 'invalid tar checksum');
    requireScan([0, 48, 53].includes(h[156]) && h.subarray(157, 257).every(b => !b), 'unsupported tar entry or link');
    const prefix = field(h.subarray(345, 500)), base = field(h.subarray(0, 100));
    const dir = h[156] === 53;
    const name = checkArchiveName((prefix ? prefix + '/' : '') + (dir ? base.replace(/\/$/, '') : base));
    requireScan(!envFile.test(name), 'forbidden environment file path');
    requireScan(!names.has(name.toLowerCase()));
    names.add(name.toLowerCase());
    const size = octal(h.subarray(124, 136)), start = pos + 512;
    pos = start + Math.ceil(size / 512) * 512;
    requireScan(pos <= tar.length && (!dir || !size) && tar.subarray(start + size, pos).every(b => b === 0));
    entry(name, dir ? null : tar.subarray(start, start + size), true);
  }
  throw new Incomplete('missing tar trailer');
}

function scanArtifact(file, entry) {
  const stat = fs.lstatSync(file);
  requireScan(!stat.isSymbolicLink(), 'artifact link');
  function archive(name, bytes) {
    if (/\.zip$/i.test(name)) zipEntries(bytes, entry);
    else if (/\.(?:tgz|tar\.gz)$/i.test(name)) tarEntries(bytes, entry);
    else return false;
    return true;
  }
  function walk(dir) {
    for (const bytes of fs.readdirSync(dir, { encoding: 'buffer' })) {
      const name = utf8.decode(bytes);
      const abs = path.join(dir, name), rel = path.relative(file, abs).split(path.sep).join('/');
      checkArchiveName(rel);
      requireScan(!envFile.test(rel), 'forbidden environment file path');
      const st = fs.lstatSync(abs);
      if (st.isDirectory()) { entry(rel, null, false); walk(abs); }
      else {
        requireScan(st.isFile() && st.size <= archiveLimit, 'unsupported artifact input or link');
        const data = fs.readFileSync(abs);
        if (/\.(?:zip|tgz|tar\.gz)$/i.test(name)) { entry(rel, null, false); archive(name, data); }
        else entry(rel, data, false);
      }
    }
  }
  if (stat.isDirectory()) walk(file);
  else {
    requireScan(stat.isFile() && stat.size <= archiveLimit && !envFile.test(file.replaceAll('\\', '/')), 'invalid artifact');
    requireScan(archive(file, fs.readFileSync(file)), 'unsupported artifact format');
  }
}
try { run(); }
catch (error) {
  console.error('Scan incomplete. ' + (error instanceof Incomplete ? error.message : 'Invalid option, unreadable input or malformed data.'));
  process.exitCode = 2;
}
