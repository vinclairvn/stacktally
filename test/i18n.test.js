// CLI and server text: language order (settings.lang, STACKTALLY_LANG, en), table parity, and the setting itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MESSAGES, pickLang, translator, fmtMoney, fmtError, fmtWhy } from '../src/i18n/cli.js';
import { core } from '../src/core/index.js';
import { ensureWorkspace, applyAndWrite, tFor, paths } from '../src/server/store.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-i18n-')); ensureWorkspace(d); return d; };
const run = (dir, args, env = {}) => spawnSync(process.execPath, [CLI, ...args, '--data', dir], { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: '', ...env } });

test('language order: settings.lang, then STACKTALLY_LANG, then en; other values are skipped', () => {
  assert.equal(pickLang(undefined, {}), 'en');
  assert.equal(pickLang(undefined, { STACKTALLY_LANG: 'vi' }), 'vi');
  assert.equal(pickLang('en', { STACKTALLY_LANG: 'vi' }), 'en');
  assert.equal(pickLang('vi', { STACKTALLY_LANG: 'en' }), 'vi');
  assert.equal(pickLang('fr', { STACKTALLY_LANG: 'vi' }), 'vi', 'an unknown settings.lang falls through to the environment');
  assert.equal(pickLang('fr', { STACKTALLY_LANG: 'de' }), 'en');
  assert.equal(pickLang(null, { STACKTALLY_LANG: ' VI ' }), 'vi');
});

test('en and vi have the same keys; placeholders are filled; a missing key shows the key', () => {
  assert.deepEqual(Object.keys(MESSAGES.vi).sort(), Object.keys(MESSAGES.en).sort());
  for (const k of Object.keys(MESSAGES.en)) assert.deepEqual((MESSAGES.vi[k].match(/\{\w+\}/g) || []).sort(), (MESSAGES.en[k].match(/\{\w+\}/g) || []).sort(), 'placeholders of ' + k);
  assert.equal(translator('en')('noData', { dir: 'X' }), 'No data in X. Run "stacktally" once to create it, or pass --data <folder>.');
  assert.match(translator('vi')('noData', { dir: 'X' }), /^Chưa có dữ liệu ở X/);
  assert.equal(translator('xx')('notRunning'), MESSAGES.en.notRunning);
  assert.equal(translator('en')('no.such.key'), 'no.such.key');
  assert.equal(fmtMoney('en', 1234567, 'VND'), '₫1,234,567'); assert.equal(fmtMoney('en', 1234.5, 'USD'), '$1,234.50');
  assert.equal(fmtMoney('vi', 1234567, 'VND'), '1.234.567 ₫');
  assert.equal(fmtMoney('en', null, 'VND'), '—');
});

test('settings.lang is validated: en and vi are accepted, anything else is refused, unset is fine', () => {
  const db = core.emptyDb();
  assert.equal(core.validate(db).ok, true);
  for (const lang of ['en', 'vi']) assert.equal(core.validate(core.applyOps(db, [{ op: 'setting', key: 'lang', value: lang }], 't', Date.now()).db).ok, true);
  const bad = core.validate(core.applyOps(db, [{ op: 'setting', key: 'lang', value: 'fr' }], 't', Date.now()).db);
  assert.equal(bad.ok, false); assert.ok(bad.errors.some((e) => e.code === 'bad_setting' && e.at === 'settings.lang'));
});

test('the CLI is English by default, follows STACKTALLY_LANG, and settings.lang wins over it', () => {
  const dir = tmp();
  let r = run(dir, ['--help']);
  assert.equal(r.status, 0); assert.match(r.stdout, /Usage: stacktally/); assert.doesNotMatch(r.stdout, /Dùng:/);
  r = run(dir, ['status']);
  assert.match(r.stdout, /Not running/);
  r = run(dir, ['status'], { STACKTALLY_LANG: 'vi' });
  assert.match(r.stdout, /Không chạy/);
  applyAndWrite(dir, [{ op: 'setting', key: 'lang', value: 'en' }], 'test', 0);
  r = run(dir, ['status'], { STACKTALLY_LANG: 'vi' });
  assert.match(r.stdout, /Not running/, 'settings.lang = en beats STACKTALLY_LANG = vi');
  applyAndWrite(dir, [{ op: 'setting', key: 'lang', value: 'vi' }], 'test', 1);
  assert.equal(tFor(dir)('notRunning'), 'stacktally không chạy.');
  r = run(dir, ['status'], { STACKTALLY_LANG: 'en' });
  assert.match(r.stdout, /Không chạy/, 'settings.lang = vi beats STACKTALLY_LANG = en');
});

test('help lists every command the CLI has', () => {
  for (const lang of ['en', 'vi']) {
    const help = MESSAGES[lang].help;
    for (const c of ['open', 'start', 'stop', 'status', 'doctor', 'demo', 'validate', 'apply', 'find', 'risks', 'summary', 'import-csv', 'match', 'export', 'inbox', 'backups', 'logo list', 'logo add', 'help'])
      assert.match(help, new RegExp('^  ' + c + '[ \\n]', 'm'), lang + ': ' + c);
  }
});

test('validate returns codes with params; the CLI writes them in the workspace language and --json keeps the codes', () => {
  const dir = tmp();
  const file = paths(dir).data, raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  raw.accounts.push({ id: 'acct_bad' });
  fs.writeFileSync(file, JSON.stringify(raw));
  let r = run(dir, ['validate'], { STACKTALLY_LANG: 'en' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /ERROR\s+accounts\[0\] acct_bad: missing providerId/, 'an English CLI prints an English validation message');
  assert.doesNotMatch(r.stdout, /thiếu/);
  r = run(dir, ['validate'], { STACKTALLY_LANG: 'vi' });
  assert.match(r.stdout, /accounts\[0\] acct_bad: thiếu providerId/);
  r = run(dir, ['validate', '--json']);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.errors[0], { code: 'missing_field', at: 'accounts[0] acct_bad', params: { field: 'providerId' } });
  assert.deepEqual(core.validate(core.migrate(raw)).errors[0], j.errors[0]);
});

test('every validate code has a sentence in the CLI table and the UI table, in both languages', () => {
  assert.ok(core.ERROR_CODES.length >= 19);
  for (const lang of ['en', 'vi']) {
    for (const code of core.ERROR_CODES) {
      assert.ok(MESSAGES[lang]['err.' + code], 'cli ' + lang + ' err.' + code);
      assert.ok(UI[lang]['err.' + code], 'ui ' + lang + ' err.' + code);
    }
    for (const what of ['card', 'api_key', 'token', 'private_key']) { assert.ok(MESSAGES[lang]['errwhat.' + what]); assert.ok(UI[lang]['errwhat.' + what]); }
  }
  const sec = core.validate(core.applyOps(core.emptyDb(), [{ op: 'upsert', c: 'evidence', id: 'ev_x', set: { type: 'manual', note: 'card 4111 1111 1111 1111' } }], 't', Date.now()).db).errors[0];
  assert.equal(sec.code, 'secret_value'); assert.equal(sec.params.what, 'card');
  assert.match(fmtError(translator('en'), sec), /looks like a full card number/);
  assert.match(fmtError(translator('vi'), sec), /giống số thẻ đầy đủ/);
});

test('match hints and CSV headers are codes in the core and words in the CLI', () => {
  for (const lang of ['en', 'vi']) for (const w of ['merchant', 'matched_before', 'same_card', 'orig_amount', 'amount_close', 'amount_off', 'renewal_date']) assert.ok(MESSAGES[lang]['why.' + w]);
  assert.equal(fmtWhy(translator('en'), ['same_card', 'merchant']), 'same card, merchant name');
  const db = core.emptyDb();
  assert.equal(core.exportCols(db, 'subscriptions', translator('en'))[0].h, 'Plan');
  assert.equal(core.exportCols(db, 'subscriptions', translator('vi'))[0].h, 'Gói');
  assert.equal(core.exportCols(db, 'subscriptions')[0].h, 'csv.plan', 'no translator: the key itself');
  for (const view of ['ledger', 'subscriptions', 'domains', 'accounts', 'websites'])
    for (const lang of ['en', 'vi']) core.exportCols(db, view, translator(lang)).forEach((c) => assert.ok(!c.h.startsWith('csv.'), view + ' ' + lang + ': ' + c.h));
});

// ---------- the web UI ----------
const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'ui');
const UI = { en: (await import(pathToFileURL(path.join(UI_DIR, 'i18n', 'en.js')).href)).default, vi: (await import(pathToFileURL(path.join(UI_DIR, 'i18n', 'vi.js')).href)).default };
const ph = (s) => (s.match(/\{\w+\}/g) || []).sort();

test('UI tables: every key in en exists in vi and the other way, no empty value, same placeholders', () => {
  const en = Object.keys(UI.en), vi = Object.keys(UI.vi);
  assert.ok(en.length > 600, 'the table is not tiny: ' + en.length);
  assert.deepEqual(vi.filter((k) => !(k in UI.en)), [], 'keys only in vi');
  assert.deepEqual(en.filter((k) => !(k in UI.vi)), [], 'keys only in en');
  for (const k of en) {
    assert.ok(typeof UI.en[k] === 'string' && UI.en[k].trim(), 'en ' + k + ' is empty');
    assert.ok(typeof UI.vi[k] === 'string' && UI.vi[k].trim(), 'vi ' + k + ' is empty');
    assert.deepEqual(ph(UI.vi[k]), ph(UI.en[k]), 'placeholders of ' + k);
  }
});

test('UI plurals come in pairs (.one and .other) and carry {n}', () => {
  for (const lang of ['en', 'vi']) for (const k of Object.keys(UI[lang])) {
    const m = /^(.*)\.(one|other)$/.exec(k);
    if (!m || /^l\./.test(k)) continue;
    assert.ok(UI[lang][m[1] + '.one'] && UI[lang][m[1] + '.other'], lang + ' ' + m[1] + ' needs .one and .other');
    assert.ok(UI[lang][k].includes('{n}'), lang + ' ' + k + ' has {n}');
  }
});

test('UI status labels cover every code the core knows; the CLI shares the same words', () => {
  const S = core.SPEC, groups = {
    sub: S.subscriptions.enums.status, acct: S.accounts.enums.status, proj: S.projects.enums.status, web: S.websites.enums.status, recon: S.transactions.enums.recon,
    cycle: S.subscriptions.enums.cycle, cat: S.subscriptions.enums.category, scope: S.subscriptions.enums.scope, twoFA: S.emails.enums.twoFA, inv: S.invoices.enums.status,
    type: S.transactions.enums.type, dom: S.domains.enums.status, kind: S.providers.enums.kind, net: S.paymentMethods.enums.network, pmst: S.paymentMethods.enums.status,
    meta: ['verified', 'unverified', 'inferred', 'superseded'], cl: ['ready', 'low', 'limited', 'likely_reset', 'no_pct', 'no_data'], wd: ['0', '1', '2', '3', '4', '5', '6']
  };
  for (const [g, codes] of Object.entries(groups)) for (const code of codes.filter((c) => c != null)) for (const lang of ['en', 'vi']) assert.ok(UI[lang]['l.' + g + '.' + code], lang + ' l.' + g + '.' + code);
  for (const lang of ['en', 'vi']) for (const k of Object.keys(MESSAGES[lang]).filter((x) => /^(l|csv|why|err|errwhat)\./.test(x))) assert.equal(UI[lang][k], MESSAGES[lang][k], lang + ' ' + k + ': UI and CLI say the same');
});

test('lib/i18n.js: language pick, params, plurals, label groups, fallback to the key', async () => {
  const m = await import(pathToFileURL(path.join(UI_DIR, 'lib', 'i18n.js')).href);
  assert.equal(m.pickLang('vi', 'en-US'), 'vi'); assert.equal(m.pickLang('en', 'vi-VN'), 'en');
  assert.equal(m.pickLang(undefined, 'vi-VN'), 'vi'); assert.equal(m.pickLang(null, 'vi'), 'vi');
  assert.equal(m.pickLang(undefined, 'en-GB'), 'en'); assert.equal(m.pickLang(undefined, 'fr'), 'en'); assert.equal(m.pickLang('de', ''), 'en');
  m.setLang('en');
  assert.equal(m.getLang(), 'en'); assert.equal(m.t('seg.keep'), 'Keep'); assert.equal(m.t('dom.copied', { v: 'x' }), 'Copied: x');
  assert.equal(m.tn('when.in', 1), 'in 1 day'); assert.equal(m.tn('when.in', 3), 'in 3 days');
  assert.equal(m.L.cat.ai, 'AI'); assert.equal(m.L.sub.nope, undefined); assert.ok('active' in m.L.sub);
  assert.deepEqual(Object.keys(m.L.scope), ['business', 'personal']);
  assert.equal(m.t('no.such.key'), 'no.such.key');
  assert.equal(m.errText({ code: 'missing_field', at: 'a[0]', params: { field: 'name' } }), 'a[0]: missing name');
  m.setLang('vi');
  assert.equal(m.t('seg.keep'), 'Giữ'); assert.equal(m.tn('when.in', 3), 'sau 3 ngày'); assert.equal(m.L.scope.business, 'Công việc');
  assert.equal(m.COLL_NAME.subscriptions, 'Gói dịch vụ'); assert.equal(m.coll1('paymentMethods'), 'thẻ');
  m.setLang('en');
});

test('ui/lib/format.js: numbers and dates follow the language; money still goes through one helper', async () => {
  const i = await import(pathToFileURL(path.join(UI_DIR, 'lib', 'i18n.js')).href), f = await import(pathToFileURL(path.join(UI_DIR, 'lib', 'format.js')).href);
  globalThis.core = core;
  const ms = Date.parse('2026-12-07T12:00:00+07:00');
  f.setReportCurrency('VND'); i.setLang('vi');
  assert.equal(f.fmtRep(1234567), '1.234.567 ₫'); assert.equal(f.fmtDate(ms), '07/12/2026'); assert.equal(f.fmtDate(ms, false), '07/12');
  assert.equal(f.ymLabel('2026-12'), '12/2026'); assert.equal(f.fmtShort(2500000), '2,5 tr ₫'); assert.equal(f.fmtShort(522500), '522.500 ₫'); assert.equal(f.wdName(1), 'Thứ Hai');
  i.setLang('en');
  assert.equal(f.fmtRep(1234567), '₫1,234,567'); assert.equal(f.fmtDate(ms), 'Dec 7, 2026'); assert.equal(f.fmtDate(ms, false), 'Dec 7');
  assert.equal(f.ymLabel('2026-12'), 'Dec 2026'); assert.equal(f.fmtShort(2500000), '₫2.5M'); assert.equal(f.fmtAxis(2500000), '2.5M'); assert.equal(f.wdName(1), 'Monday');
  assert.equal(f.fmtMoney({ amount: 20, currency: 'USD' }), '$20.00', 'foreign money is unchanged');
  assert.equal(f.fmtRep(null), '—');
  f.setReportCurrency('USD'); assert.equal(f.fmtRep(1234.5), '$1,234.50'); assert.equal(f.fmtShort(25700), '$25.7K');
  delete globalThis.core;
});

// A word in the UI is data, not code: every Vietnamese letter belongs in ui/i18n/vi.js (comments too: write them in English).
test('no Vietnamese letters in ui/**/*.js or ui/index.html outside ui/i18n/vi.js, nor in the core', () => {
  const VI = /[À-ÖØ-öø-ɏḀ-ỿ]/;
  const files = [path.join(UI_DIR, '..', 'src', 'core', 'index.js')];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.js$|index\.html$/.test(e.name)) files.push(p); } })(UI_DIR);
  const viFile = path.join(UI_DIR, 'i18n', 'vi.js'), hits = [];
  assert.ok(files.length > 25, 'the scan found the UI files: ' + files.length);
  for (const f of files) {
    if (f === viFile) continue;
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => { if (VI.test(line)) hits.push(path.relative(path.join(UI_DIR, '..'), f) + ':' + (i + 1)); });
  }
  assert.deepEqual(hits, []);
  assert.ok(VI.test(fs.readFileSync(viFile, 'utf8')), 'the scanner does see Vietnamese in vi.js');
  assert.equal(/lang="en"/.test(fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8')), true);
});

test('no Vietnamese text has lost its accents to question marks', async () => {
  const ui = (await import(pathToFileURL(path.join(UI_DIR, 'i18n', 'vi.js')))).default;
  for (const [where, dict] of [['ui', ui], ['cli', MESSAGES.vi]]) {
    for (const [key, text] of Object.entries(dict)) if (typeof text === 'string') assert.doesNotMatch(text.replace(/https?:\S+/g, ''), /\p{L}\?\p{L}|\p{L}\? \p{Ll}/u, where + ' ' + key);
  }
});
