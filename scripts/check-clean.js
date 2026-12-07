// Release guard: scan for private data and secrets.
//   node scripts/check-clean.js                              files git would commit (and npm would pack), generic key and token rules
//   node scripts/check-clean.js --private <data-folder>      also the identifiers of a real workspace (read at run time, never written anywhere)
//   node scripts/check-clean.js --history                    every file version in every commit, and every commit message
//   node scripts/check-clean.js --repo <folder>              scan another git repository (default: this one; used by the tests)
// --private can also come from STACKTALLY_PRIVATE_DATA. Exit 1 on any hit.
// Hits print as a location only (file:line, or commit:file:line with --history), never the matched text.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pickLang, translator } from '../src/i18n/cli.js';

const t = translator(pickLang());
const flag = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const ROOT = path.resolve(flag('--repo') || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const priv = flag('--private') || process.env.STACKTALLY_PRIVATE_DATA;
const history = process.argv.includes('--history');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const git = (args, opts = {}) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 30, ...opts });
const BINARY = /\.(png|jpe?g|ttf|woff2?|ico|webp|zip)$/i;

try { git(['rev-parse', '--git-dir'], { stdio: 'pipe' }); } catch { console.error(t('ccNoGit', { dir: ROOT })); process.exit(2); }

const rules = [
  [t('ccRuleKey'), /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  [t('ccRuleApi'), /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/],
  [t('ccRuleGh'), /\bgh[pousr]_[A-Za-z0-9]{30,}/],
  [t('ccRuleAws'), /\bAKIA[0-9A-Z]{16}\b/],
  [t('ccRuleGoogle'), /\bAIza[0-9A-Za-z_-]{35}\b/],
  [t('ccRuleInvisible'), new RegExp('[' + String.fromCharCode(0x200b, 0x200c, 0x200d, 0x2060, 0xfeff) + ']')],
];
let privCount = 0, redactRx = null;
// A private word that sits in a file name must not be printed either: it is replaced by *** in every location.
const redact = (s) => (redactRx ? s.replace(redactRx, '***') : s);
if (priv) {
  const file = ['stacktally.json', 'acc.json'].map((f) => path.join(priv, 'data', f)).find((f) => fs.existsSync(f));
  if (!file) { console.error(t('ccNoData', { dir: priv })); process.exit(2); }
  let db;
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); if (!db || typeof db !== 'object') throw 0; } catch { console.error(t('ccBadPrivate')); process.exit(2); }
  const words = new Set();
  (db.emails || []).forEach((e) => { if (e.address) { words.add(e.address.toLowerCase()); words.add(e.address.split('@')[0].toLowerCase()); } });
  (db.accounts || []).forEach((a) => { if (a.handle && a.handle.length >= 5) words.add(a.handle.toLowerCase()); });
  (db.domains || []).forEach((d) => { if (d.name) words.add(d.name.toLowerCase()); });
  (db.websites || []).forEach((w) => { if (w.url) words.add(w.url.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase()); });
  const generic = new Set(['admin', 'support', 'contact', 'hello', 'info']);
  // Identifiers the maintainer publishes on purpose (README "By VINCLAIR" links). Exact words only:
  // an email or subdomain that contains one of these is still a separate word and still flagged.
  const PUBLIC = new Set(['vinclair.cloud', 'vinclair.93']);
  const list = [...words].filter((w) => w.length >= 5 && !generic.has(w) && !PUBLIC.has(w));
  privCount = list.length;
  if (list.length) redactRx = new RegExp([...list].sort((a, b) => b.length - a.length).map(esc).join('|'), 'gi');
  list.forEach((w) => rules.push([t('ccRulePrivate'), new RegExp(esc(w), 'i')]));
  (db.paymentMethods || []).forEach((p) => { if (p.last4) rules.push([t('ccRuleCard'), new RegExp('(?:[•*x#]\\s?|ending\\s|last4\\W{0,4})' + esc(String(p.last4)) + '\\b', 'i')]); });
} else console.log(t('ccNoPrivate'));

let hits = 0;
const scan = (label, text, ruleSuffix = '') => text.split('\n').forEach((line, i) => {
  for (const [name, rx] of rules) if (rx.test(line)) { hits++; console.log(t('ccHit', { loc: `${label}:${i + 1}`, rule: name + ruleSuffix })); }
});
const privNote = priv ? t('ccDonePriv', { n: privCount }) : '';
const result = () => (hits ? t('ccDirty', { n: hits }) : t('ccClean'));

if (!history) {
  const files = git(['ls-files', '-co', '--exclude-standard']).split('\n').filter(Boolean).filter((f) => !BINARY.test(f));
  for (const f of files) { let text; try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; } scan(redact(f), text); }
  console.log(t('ccDone', { files: files.length, priv: privNote, result: result() }));
} else {
  // Every distinct file version in every commit, read once through one `git cat-file --batch`. A version is reported with
  // the first (newest first) commit that holds it: short commit id, then the path in that commit.
  const commits = git(['rev-list', '--all']).split('\n').filter(Boolean);
  const seen = new Map(); // blob id -> `${commit}:${path}`
  for (const c of commits) {
    for (const line of git(['ls-tree', '-r', '-z', c]).split('\0').filter(Boolean)) {
      const m = /^\d+ blob ([0-9a-f]+)\t(.*)$/s.exec(line);
      if (m && !BINARY.test(m[2]) && !seen.has(m[1])) seen.set(m[1], `${c.slice(0, 10)}:${redact(m[2])}`);
    }
  }
  const ids = [...seen.keys()];
  if (ids.length) {
    const out = execFileSync('git', ['cat-file', '--batch'], { cwd: ROOT, input: ids.join('\n') + '\n', maxBuffer: 1 << 30 });
    let pos = 0;
    for (const id of ids) {
      const eol = out.indexOf(10, pos), size = Number(out.subarray(pos, eol).toString().split(' ')[2]);
      const body = out.subarray(eol + 1, eol + 1 + size); pos = eol + 1 + size + 1;
      if (!body.includes(0)) scan(seen.get(id), body.toString('utf8'));
    }
  }
  for (const c of commits) scan(`${c.slice(0, 10)}:(commit message)`, git(['log', '-1', '--format=%B', c]));
  console.log(t('ccHistoryDone', { commits: commits.length, blobs: ids.length, priv: privNote, result: result() }));
}
process.exitCode = hits ? 1 : 0;
