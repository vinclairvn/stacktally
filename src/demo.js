// The fictional demo workspace: every name, email and number here is made up. Used by `stacktally demo`, the tests and the screenshots.
// buildDemo refuses to write into a folder that holds data that is not a demo (meta.demo).
import fs from 'node:fs';
import path from 'node:path';
import { core } from './core/index.js';
import { paths, userDataDir, ensureWorkspaceRoot, protectWorkspace } from './server/store.js';
import { ensurePrivateDir, safeStat, writePrivateFile } from './server/private-fs.js';
import { fmtError, pickLang, translator } from './i18n/cli.js';

// A per-user folder next to the real data folder (never inside it): %LOCALAPPDATA%\StackTally-demo, or ~/.stacktally-demo.
export const demoDir = () => userDataDir() + '-demo';

export class DemoError extends Error { constructor(msg) { super(msg); this.name = 'DemoError'; } }

// Is there a data file in this workspace that is marked meta.demo === true? Anything else (no file, unreadable, real data) is false.
export function isDemoWorkspace(dir) {
  const p = paths(dir), files = [p.data, p.legacy].filter((f) => safeStat(f));
  if (!files.length) return false;
  protectWorkspace(dir);
  return files.every((f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).meta.demo === true; } catch { return false; } });
}

// Refuse a folder that is a symlink, belongs to another user, or holds something that is not a demo. A missing or empty folder is fine.
function checkDemoFolder(dir, p, t) {
  for (const f of [dir, path.dirname(p.data), p.data, p.legacy]) {
    let st; try { st = fs.lstatSync(f); } catch { continue; }
    if (st.isSymbolicLink()) throw new DemoError(t('demoLink', { dir }));
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw new DemoError(t('demoOwner', { dir }));
  }
  let names = []; try { names = fs.readdirSync(dir); } catch { }
  if (names.length && !isDemoWorkspace(dir)) throw new DemoError(t('demoReal', { dir }));
}

// Returns { dir, file, records }. Throws DemoError when the folder holds a real workspace.
export function buildDemo(dir = demoDir(), { lang } = {}) {
  const t = translator(lang || pickLang()), p = paths(dir);
  checkDemoFolder(dir, p, t);
  const now = Date.now(), day = core.DAY, iso = (ms) => core.isoVN(ms).slice(0, 10), inDays = (n) => iso(now + n * day);
  const ev = 'ev_demo';
  const ops = [
    { op: 'setting', key: 'fx', value: [{ date: iso(now - 30 * day), EUR_USD: 1.08, GBP_USD: 1.27, source: 'demo' }] },
    { op: 'setting', key: 'reportCurrency', value: 'USD' },
    { op: 'upsert', c: 'evidence', id: ev, set: { type: 'manual', ref: t('demoRef'), capturedAt: iso(now) } },
    // providers
    ...[['prov_openai', 'OpenAI', 'ai', 'openai'], ['prov_anthropic', 'Anthropic', 'ai', 'anthropic'], ['prov_elevenlabs', 'ElevenLabs', 'ai', 'elevenlabs'], ['prov_ideogram', 'Ideogram', 'ai', 'ideogram'],
      ['prov_cloudflare', 'Cloudflare', 'registrar', 'cloudflare'], ['prov_namecheap', 'Namecheap', 'registrar', 'namecheap'], ['prov_porkbun', 'Porkbun', 'registrar', 'porkbun'],
      ['prov_hostinger', 'Hostinger', 'hosting', 'hostinger'], ['prov_wp_rocket', 'WP Rocket', 'saas', 'wp-rocket'], ['prov_buffer', 'Buffer', 'saas', 'buffer'], ['prov_google', 'Google', 'email', 'google']]
      .map(([id, name, kind, logo]) => ({ op: 'upsert', c: 'providers', id, set: { name, kind, logo }, ev, status: 'verified' })),
    // people side: two emails, two cards
    { op: 'upsert', c: 'emails', id: 'em_work', set: { address: 'linh.work@example.com', providerId: 'prov_google', twoFA: 'on', status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'emails', id: 'em_home', set: { address: 'linh.home@example.com', providerId: 'prov_google', twoFA: 'off', status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_visa', set: { label: 'Visa •4242', bank: 'Demo Bank', network: 'visa', last4: '4242', expMonth: 3, expYear: new Date(now).getFullYear() + 2, statementCloseDay: 20, status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_mc', set: { label: 'Mastercard •5454', bank: 'Demo Card', network: 'mastercard', last4: '5454', expMonth: new Date(now + 60 * day).getMonth() + 1, expYear: new Date(now + 60 * day).getFullYear(), status: 'active' }, ev, status: 'verified' },
    ...[['acct_chatgpt', 'prov_openai', 'chatgpt', 'em_home'], ['acct_claude', 'prov_anthropic', 'claude', 'em_work'], ['acct_eleven', 'prov_elevenlabs', null, 'em_home'], ['acct_ideo', 'prov_ideogram', null, 'em_home'],
      ['acct_cf', 'prov_cloudflare', null, 'em_home'], ['acct_nc', 'prov_namecheap', null, 'em_home'], ['acct_host', 'prov_hostinger', null, 'em_work'], ['acct_buffer', 'prov_buffer', null, 'em_work']]
      .map(([id, prov, platform, em]) => ({ op: 'upsert', c: 'accounts', id, set: { providerId: prov, platform, handle: 'linh', loginEmailId: em, status: 'active', twoFA: em === 'em_work' ? 'on' : 'unknown' }, ev, status: 'verified' })),
    // plans
    ...[['sub_chatgpt', 'ChatGPT Plus', 'prov_openai', 'acct_chatgpt', 'ai', 'monthly', 20, 'USD', 3, 'pm_mc'],
      ['sub_claude', 'Claude Pro', 'prov_anthropic', 'acct_claude', 'ai', 'monthly', 20, 'USD', 11, 'pm_visa'],
      ['sub_eleven', 'ElevenLabs Creator', 'prov_elevenlabs', 'acct_eleven', 'ai', 'monthly', 22, 'USD', 6, 'pm_mc'],
      ['sub_ideo', 'Ideogram Plus', 'prov_ideogram', 'acct_ideo', 'ai', 'yearly', 168, 'USD', 24, 'pm_mc'],
      ['sub_host', 'Hostinger Business', 'prov_hostinger', 'acct_host', 'hosting', 'yearly', 139.88, 'USD', 48, 'pm_mc'],
      ['sub_rocket', 'WP Rocket Single', 'prov_wp_rocket', null, 'wp-license', 'yearly', 59, 'USD', 19, 'pm_mc'],
      ['sub_buffer', 'Buffer Essentials', 'prov_buffer', 'acct_buffer', 'social', 'monthly', 6, 'USD', 15, 'pm_visa']]
      .map(([id, name, prov, acct, cat, cycle, amount, currency, due, pm]) => ({ op: 'upsert', c: 'subscriptions', id, set: { name, providerId: prov, accountId: acct, category: cat, scope: 'business', status: 'active', cycle, price: { amount, currency }, autoRenew: true, nextRenewalAt: inDays(due), paymentMethodId: pm }, ev, status: 'verified' })),
    // domains
    ...[['dom_luna', 'lunabakery.example', 'prov_cloudflare', 'acct_cf', 12, true, 10.44], ['dom_river', 'riverbikes.example', 'prov_namecheap', 'acct_nc', 41, false, 15.98],
      ['dom_tea', 'quietteahouse.example', 'prov_porkbun', null, 75, true, 11.08], ['dom_note', 'fieldnotes.example', 'prov_cloudflare', 'acct_cf', 160, true, 10.44]]
      .map(([id, name, reg, acct, exp, auto, price]) => ({ op: 'upsert', c: 'domains', id, set: { name, registrarId: reg, registrarAccountId: acct, expiresAt: inDays(exp), autoRenew: auto, renewalPrice: { amount: price, currency: 'USD' }, paymentMethodId: 'pm_mc', status: 'active' }, ev, status: 'verified' })),
    // AI quota readings so the usage card is not empty: two Claude accounts (one ready, one close to its weekly limit) and a ChatGPT account at its limit
    { op: 'upsert', c: 'accounts', id: 'acct_claude2', set: { providerId: 'prov_anthropic', platform: 'claude', handle: 'linh.studio', loginEmailId: 'em_home', status: 'active', twoFA: 'unknown' }, ev, status: 'verified' },
    ...[['uo_claude_1', 'acct_claude', 38, 2], ['uo_claude_2', 'acct_claude2', 84, 5], ['uo_chatgpt_1', 'acct_chatgpt', 100, 3]]
      .map(([id, acct, pct, hoursAgo]) => ({ op: 'upsert', c: 'usageObs', id, set: { accountId: acct, observedAt: new Date(now - hoursAgo * 3600e3).toISOString(), weekPct: pct, resetWeekday: (new Date(now).getDay() + 3) % 7, resetTime: '09:00' }, ev, status: 'verified' })),
    { op: 'upsert', c: 'websites', id: 'web_luna', set: { name: 'Luna Bakery', url: 'https://lunabakery.example', domainId: 'dom_luna', cms: 'WordPress', status: 'active' }, ev, status: 'verified' },
  ];
  // six months of invoices so the chart has history
  const monthly = [['sub_chatgpt', 20], ['sub_claude', 20], ['sub_eleven', 22], ['sub_buffer', 6]];
  for (let m = 1; m <= 6; m++) monthly.forEach(([sub, amt]) => ops.push({ op: 'upsert', c: 'invoices', id: `inv_${sub}_${m}`, set: { subscriptionId: sub, date: inDays(-30 * m + 3), total: { amount: amt, currency: 'USD' }, status: 'paid' }, ev, status: 'verified' }));
  ops.push({ op: 'upsert', c: 'transactions', id: 'txn_demo_1', set: { type: 'charge', txnAt: inDays(-2), merchant: 'OPENAI *CHATGPT SUBSCR', original: { amount: 20, currency: 'USD' }, paymentMethodId: 'pm_mc', recon: 'unmatched' }, ev, status: 'verified' });
  const res = core.applyOps(core.emptyDb(), ops, 'demo');
  const v = core.validate(res.db);
  if (!v.ok) throw new DemoError(v.errors.map((e) => fmtError(t, e)).join('; '));
  res.db.meta.demo = true;
  protectWorkspace(dir);
  ensureWorkspaceRoot(dir);
  ensurePrivateDir(path.dirname(p.data));
  writePrivateFile(p.data, core.serialize(res.db));
  if (fs.existsSync(p.legacy)) fs.unlinkSync(p.legacy); // an old demo file; a demo is disposable
  return { dir, file: p.data, records: res.changes.length };
}
