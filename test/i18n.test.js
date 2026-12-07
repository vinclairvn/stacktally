// CLI and server text: language order (settings.lang, STACKTALLY_LANG, en), table parity, and the setting itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MESSAGES, pickLang, translator, fmtVND } from '../src/i18n/cli.js';
import { core } from '../src/core/index.js';
import { ensureWorkspace, applyAndWrite, tFor } from '../src/server/store.js';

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
  assert.equal(fmtVND('en', 1234567), '1,234,567 VND');
  assert.equal(fmtVND('vi', 1234567), (1234567).toLocaleString('vi-VN') + 'đ');
  assert.equal(fmtVND('en', null), '—');
});

test('settings.lang is validated: en and vi are accepted, anything else is refused, unset is fine', () => {
  const db = core.emptyDb();
  assert.equal(core.validate(db).ok, true);
  for (const lang of ['en', 'vi']) assert.equal(core.validate(core.applyOps(db, [{ op: 'setting', key: 'lang', value: lang }], 't', Date.now()).db).ok, true);
  const bad = core.validate(core.applyOps(db, [{ op: 'setting', key: 'lang', value: 'fr' }], 't', Date.now()).db);
  assert.equal(bad.ok, false); assert.ok(bad.errors.some((e) => /settings\.lang/.test(e)));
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
