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
  // The same day of the month, m months earlier (the last day of a shorter month).
  const monthsBefore = (ymd, m) => { const [y, mo, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 - m, Math.min(d, new Date(Date.UTC(y, mo - m, 0)).getUTCDate()))).toISOString().slice(0, 10); };
  const address = { em_home: 'linh', em_work: 'studio', em_lab: 'lab' };
  // id, name, provider, account, category, cycle, price in USD, days until the next charge, card, projects (none = personal), months already paid
  const plans = [
    ['sub_chatgpt', 'ChatGPT Plus', 'prov_openai', 'acct_chatgpt', 'ai', 'monthly', 20, 11, 'pm_mc', null, 7],
    ['sub_claude', 'Claude Pro', 'prov_anthropic', 'acct_claude', 'ai', 'monthly', 20, 3, 'pm_visa', ['proj_luna', 'proj_river'], 7],
    ['sub_claude2', 'Claude Pro', 'prov_anthropic', 'acct_claude2', 'ai', 'monthly', 20, 18, 'pm_visa', ['proj_tea'], 2],
    ['sub_eleven', 'ElevenLabs Creator', 'prov_elevenlabs', 'acct_eleven', 'ai', 'monthly', 22, 6, 'pm_mc', ['proj_river'], 4],
    ['sub_ideo', 'Ideogram Plus', 'prov_ideogram', 'acct_ideo', 'ai', 'yearly', 168, 24, 'pm_mc', ['proj_luna', 'proj_tea']],
    ['sub_figma', 'Figma', 'prov_figma', 'acct_figma', 'saas', 'monthly', 15, 25, 'pm_visa', ['proj_luna', 'proj_river', 'proj_tea'], 5],
    ['sub_notion', 'Notion', 'prov_notion', 'acct_notion', 'saas', 'monthly', 10, 10, 'pm_visa', ['proj_luna', 'proj_river', 'proj_tea'], 7],
    ['sub_canva', 'Canva Pro', 'prov_canva', 'acct_canva', 'saas', 'monthly', 15, 16, 'pm_mc', ['proj_luna'], 3],
    ['sub_spotify', 'Spotify', 'prov_spotify', 'acct_spotify', 'saas', 'monthly', 11.99, 14, 'pm_visa', null, 7],
    ['sub_m365', 'Microsoft 365', 'prov_microsoft', null, 'saas', 'yearly', 99.99, 130, 'pm_visa', null],
    ['sub_host', 'Hostinger Business', 'prov_hostinger', 'acct_host', 'hosting', 'yearly', 139.88, 48, 'pm_mc', ['proj_luna', 'proj_river', 'proj_tea']],
    ['sub_rocket', 'WP Rocket Single', 'prov_wp_rocket', null, 'wp-license', 'yearly', 59, 19, 'pm_mc', ['proj_river']],
    ['sub_buffer', 'Buffer Essentials', 'prov_buffer', 'acct_buffer', 'social', 'monthly', 6, 15, 'pm_visa', ['proj_notes'], 6],
  ];
  const ops = [
    { op: 'setting', key: 'fx', value: [{ date: iso(now - 30 * day), EUR_USD: 1.08, GBP_USD: 1.27, source: 'demo' }] },
    { op: 'setting', key: 'reportCurrency', value: 'USD' },
    { op: 'upsert', c: 'evidence', id: ev, set: { type: 'manual', ref: t('demoRef'), capturedAt: iso(now) } },
    // providers
    ...[['prov_openai', 'OpenAI', 'ai', 'openai'], ['prov_anthropic', 'Anthropic', 'ai', 'anthropic'], ['prov_elevenlabs', 'ElevenLabs', 'ai', 'elevenlabs'], ['prov_ideogram', 'Ideogram', 'ai', 'ideogram'],
      ['prov_cloudflare', 'Cloudflare', 'registrar', 'cloudflare'], ['prov_namecheap', 'Namecheap', 'registrar', 'namecheap'], ['prov_porkbun', 'Porkbun', 'registrar', 'porkbun'],
      ['prov_hostinger', 'Hostinger', 'hosting', 'hostinger'], ['prov_wp_rocket', 'WP Rocket', 'saas', 'wp-rocket'], ['prov_buffer', 'Buffer', 'saas', 'buffer'], ['prov_google', 'Google', 'email', 'google'],
      ['prov_figma', 'Figma', 'saas', 'figma'], ['prov_notion', 'Notion', 'saas', 'notion'], ['prov_canva', 'Canva', 'saas', 'canva'], ['prov_spotify', 'Spotify', 'saas', 'spotify'], ['prov_microsoft', 'Microsoft', 'saas', 'microsoft']]
      .map(([id, name, kind, logo]) => ({ op: 'upsert', c: 'providers', id, set: { name, kind, logo }, ev, status: 'verified' })),
    // people side: three emails, two cards
    { op: 'upsert', c: 'emails', id: 'em_home', set: { address: 'linh@example.com', providerId: 'prov_google', twoFA: 'off', status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'emails', id: 'em_work', set: { address: 'studio@example.com', providerId: 'prov_google', twoFA: 'on', status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'emails', id: 'em_lab', set: { address: 'lab@example.com', providerId: 'prov_google', twoFA: 'on', status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_visa', set: { label: 'Visa •4242', bank: 'Demo Bank', network: 'visa', last4: '4242', expMonth: 3, expYear: new Date(now).getFullYear() + 2, statementCloseDay: 20, status: 'active' }, ev, status: 'verified' },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_mc', set: { label: 'Mastercard •5454', bank: 'Demo Card', network: 'mastercard', last4: '5454', expMonth: new Date(now + 60 * day).getMonth() + 1, expYear: new Date(now + 60 * day).getFullYear(), status: 'active' }, ev, status: 'verified' },
    // a small web studio: two live client sites, one being built, one paused
    ...[['proj_luna', 'Luna Bakery', 'active'], ['proj_river', 'River Bikes', 'active'], ['proj_tea', 'Quiet Tea House', 'building'], ['proj_notes', 'Field Notes', 'paused']]
      .map(([id, name, status]) => ({ op: 'upsert', c: 'projects', id, set: { name, status, scope: 'business' }, ev, status: 'verified' })),
    ...[['acct_chatgpt', 'prov_openai', 'chatgpt', 'em_home'], ['acct_claude', 'prov_anthropic', 'claude', 'em_work'], ['acct_claude2', 'prov_anthropic', 'claude', 'em_lab'],
      ['acct_eleven', 'prov_elevenlabs', null, 'em_work'], ['acct_ideo', 'prov_ideogram', null, 'em_work'],
      ['acct_cf', 'prov_cloudflare', null, 'em_home'], ['acct_nc', 'prov_namecheap', null, 'em_home'], ['acct_pork', 'prov_porkbun', null, 'em_work'],
      ['acct_host', 'prov_hostinger', null, 'em_work'], ['acct_buffer', 'prov_buffer', null, 'em_work'], ['acct_figma', 'prov_figma', null, 'em_work'],
      ['acct_notion', 'prov_notion', null, 'em_work'], ['acct_canva', 'prov_canva', null, 'em_work'], ['acct_spotify', 'prov_spotify', null, 'em_home']]
      .map(([id, prov, platform, em]) => ({ op: 'upsert', c: 'accounts', id, set: { providerId: prov, platform, handle: address[em], loginEmailId: em, status: 'active', twoFA: em === 'em_home' ? 'unknown' : 'on', projectIds: plans.find((p) => p[3] === id)?.[9] || [] }, ev, status: 'verified' })),
    // plans
    ...plans.map(([id, name, prov, acct, cat, cycle, amount, due, pm, projects]) => ({ op: 'upsert', c: 'subscriptions', id, set: { name, providerId: prov, accountId: acct, category: cat, scope: projects ? 'business' : 'personal', status: 'active', cycle, price: { amount, currency: 'USD' }, autoRenew: true, nextRenewalAt: inDays(due), paymentMethodId: pm, projectIds: projects || [] }, ev, status: 'verified' })),
    // domains and the sites on them; one has no site and one does not renew by itself
    ...[['dom_luna', 'lunabakery.example', 'prov_cloudflare', 'acct_cf', 12, true, 10.44, 'proj_luna'], ['dom_river', 'riverbikes.example', 'prov_namecheap', 'acct_nc', 41, false, 15.98, 'proj_river'],
      ['dom_tea', 'quietteahouse.example', 'prov_porkbun', 'acct_pork', 75, true, 11.08, 'proj_tea'], ['dom_note', 'fieldnotes.example', 'prov_cloudflare', 'acct_cf', 160, true, 10.44, 'proj_notes'],
      ['dom_linh', 'linhstudio.example', 'prov_porkbun', 'acct_pork', 210, true, 11.08, null], ['dom_old', 'cornercafe.example', 'prov_namecheap', 'acct_nc', 96, true, 15.98, null]]
      .map(([id, name, reg, acct, exp, auto, price, proj]) => ({ op: 'upsert', c: 'domains', id, set: { name, registrarId: reg, registrarAccountId: acct, expiresAt: inDays(exp), autoRenew: auto, renewalPrice: { amount: price, currency: 'USD' }, paymentMethodId: 'pm_mc', status: 'active', projectId: proj }, ev, status: 'verified' })),
    { op: 'upsert', c: 'hostings', id: 'host_main', set: { providerId: 'prov_hostinger', name: 'Hostinger Business', accountId: 'acct_host', subscriptionId: 'sub_host' }, ev, status: 'verified' },
    ...[['web_luna', 'Luna Bakery', 'lunabakery.example', 'dom_luna', 'proj_luna', 'active'], ['web_river', 'River Bikes', 'riverbikes.example', 'dom_river', 'proj_river', 'active'],
      ['web_tea', 'Quiet Tea House', 'quietteahouse.example', 'dom_tea', 'proj_tea', 'building'], ['web_note', 'Field Notes', 'fieldnotes.example', 'dom_note', 'proj_notes', 'paused'],
      ['web_linh', 'Linh Studio', 'linhstudio.example', 'dom_linh', null, 'active']]
      .map(([id, name, host, dom, proj, status]) => ({ op: 'upsert', c: 'websites', id, set: { name, url: 'https://' + host, domainId: dom, hostingId: 'host_main', projectId: proj, cms: 'WordPress', status }, ev, status: 'verified' })),
    // AI quota readings so the usage card is not empty: one account ready, one close to its weekly limit, one at its limit. Each has a 5-hour and a weekly number.
    ...[['uo_claude_1', 'acct_claude', 12, [22, 2.6], [38, 75]], ['uo_claude_2', 'acct_claude2', 25, [61, 1.4], [84, 30]], ['uo_chatgpt_1', 'acct_chatgpt', 40, [40, 3.5], [100, 59]]]
      .map(([id, acct, minutesAgo, short, week]) => ({ op: 'upsert', c: 'usageObs', id, set: { accountId: acct, observedAt: new Date(now - minutesAgo * 60e3).toISOString(),
        windows: [['5h', 300, short], ['week', 10080, week]].map(([key, minutes, [value, hours]]) => ({ key, unit: 'percent', value, minutes, resetsAt: new Date(now + hours * 3600e3).toISOString() })) }, ev, status: 'verified' })),
  ];
  // Paid bills, so that the months differ as they do in life: each monthly plan started some months ago, and yearly bills fall where they were due.
  const bill = (id, set) => ops.push({ op: 'upsert', c: 'invoices', id, set: { status: 'paid', ...set }, ev, status: 'verified' });
  plans.filter((p) => p[5] === 'monthly').forEach(([id, , , , , , amount, due, pm, , months]) => {
    for (let m = id === 'sub_figma' ? 2 : 1; m <= months; m++) bill(`inv_${id}_${m}`, { subscriptionId: id, date: monthsBefore(inDays(due), m), total: { amount, currency: 'USD' }, paymentMethodId: pm });
  });
  bill('inv_m365', { subscriptionId: 'sub_m365', date: monthsBefore(inDays(130), 12), total: { amount: 99.99, currency: 'USD' }, paymentMethodId: 'pm_visa' });
  bill('inv_dom_note', { domainId: 'dom_note', date: monthsBefore(inDays(160), 12), total: { amount: 10.44, currency: 'USD' }, paymentMethodId: 'pm_mc' });
  bill('inv_dom_linh', { domainId: 'dom_linh', date: monthsBefore(inDays(210), 12), total: { amount: 11.08, currency: 'USD' }, paymentMethodId: 'pm_mc' });
  bill('inv_dom_tea', { domainId: 'dom_tea', date: monthsBefore(inDays(75), 12), total: { amount: 7.98, currency: 'USD' }, paymentMethodId: 'pm_mc' }); // first year on offer, so the renewal costs more
  // one bank line that still waits to be matched to its plan
  ops.push({ op: 'upsert', c: 'transactions', id: 'txn_demo_1', set: { type: 'charge', txnAt: monthsBefore(inDays(25), 1), merchant: 'FIGMA MONTHLY RENEWAL', original: { amount: 15, currency: 'USD' }, paymentMethodId: 'pm_visa', recon: 'unmatched' }, ev, status: 'verified' });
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
