// Settings page: the exchange-rate form (date, switch warning, rate age) and the backups list with Restore and Delete all data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const els = {};
const el = (id) => ({ id, addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, removeAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [], disabled: false });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: (id) => els[id] || (els[id] = el(id)), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
const calls = [];
globalThis.fetch = async (url, init) => { calls.push({ url, method: init && init.method, body: init && init.body ? JSON.parse(init.body) : null }); return { status: 200, json: async () => ({ text: core.serialize(core.emptyDb()), rev: 7, backups: [], keep: { backups: 30, days: 14, weeks: 8 } }) }; };
globalThis.alert = () => { throw new Error('a native alert was used'); };
globalThis.confirm = () => { throw new Error('a native confirm was used'); };
globalThis.prompt = () => { throw new Error('a native prompt was used'); };

const { S } = await import('../ui/state.js');
const F = await import('../ui/lib/format.js');
const ST = await import('../ui/views/settings.js');
const { t, setLang } = await import('../ui/lib/i18n.js');

const EV = { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', ref: 'test', capturedAt: '2026-12-07' } };
const DAY = 86400000;
const ymd = (ms) => core.isoVN(ms).slice(0, 10);
// a plan priced in EUR, with an EUR to USD rate dated `ago` days back; the report currency is USD
function load(ago) {
  const ops = [EV, { op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Alpha', kind: 'saas' }, ev: 'ev_ui_manual' },
    { op: 'upsert', c: 'subscriptions', id: 'sub_a', set: { name: 'Alpha plan', providerId: 'prov_a', status: 'active', price: { amount: 10, currency: 'EUR' }, cycle: 'monthly' }, ev: 'ev_ui_manual' }];
  if (ago != null) ops.push({ op: 'setting', key: 'fx', value: [{ date: ymd(Date.now() - ago * DAY), source: 'test', EUR_USD: 1.1 }] });
  const db = core.applyOps(core.emptyDb(), ops, 'test').db;
  S.db = db; S.base = db; S.baseRev = db.meta.revision; S.mode = 'rw'; S.pending = []; S.view = 'settings'; S.fxForm = null; S.bk = null;
  S.bk = { list: [], keep: { backups: 30, days: 14, weeks: 8 }, rev: S.baseRev, loading: false, fail: false, confirm: null, err: null, wipe: '', busy: false };
  F.setReportCurrency('USD'); setLang('en');
}

test('the rate list says how old each rate is, in English and in Vietnamese', () => {
  load(63);
  let html = ST.vSettings();
  assert.match(html, /rate from 63 days ago/);
  assert.match(html, /1 EUR = 1\.1 USD/);
  load(1); assert.match(ST.vSettings(), /rate from 1 day ago/);
  load(0); assert.match(ST.vSettings(), /rate from today/);
  load(63); setLang('vi');
  assert.match(ST.vSettings(), /tỷ giá từ 63 ngày trước/);
  setLang('en');
});

test('a price in a currency with no rate says "No rate yet" and offers to add one', () => {
  load(null);
  const html = ST.vSettings();
  assert.match(html, /No rate yet/); assert.match(html, /data-act="fx-add-for" data-v="EUR"/);
  assert.equal(ST.trackAct('fx-add-for', { dataset: { v: 'EUR' } }), true);
  assert.equal(S.fxForm.from, 'EUR'); assert.equal(S.fxForm.to, 'USD'); assert.match(S.fxForm.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(ST.vSettings(), /type="date"/, 'the form has a date');
});

test('switching the report currency to one with no rate opens the form first; saving the rate switches in the same save', () => {
  load(5);
  const sel = { value: 'VND', dataset: { settingCur: 'reportCurrency' } };
  assert.equal(ST.fxField({ type: 'change', target: sel }), true, 'handled here, events.js must not switch');
  assert.equal(S.db.settings.reportCurrency, undefined, 'nothing switched yet');
  assert.equal(S.fxForm.from, 'EUR'); assert.equal(S.fxForm.to, 'VND'); assert.equal(S.fxForm.switchTo, 'VND');
  assert.match(ST.vSettings(), /no rate from EUR to VND/);
  S.fxForm.rate = '27,400'; S.fxForm.date = '2026-12-01'; ST.fxSubmit();
  assert.equal(S.fxForm, null);
  assert.equal(S.db.settings.reportCurrency, 'VND');
  const fx = S.db.settings.fx.at(-1); assert.equal(fx.EUR_VND, 27400); assert.equal(fx.date, '2026-12-01');
  F.setReportCurrency('USD');
});

test('switching to a currency that already has a rate is left to the normal handler; "switch without a rate" switches', () => {
  load(5);
  assert.equal(ST.fxField({ type: 'change', target: { value: 'USD', dataset: { settingCur: 'reportCurrency' } } }), false, 'same currency: nothing to ask');
  S.db.settings.fx.push({ date: ymd(Date.now()), EUR_GBP: 0.85, GBP_USD: 1.27 });
  assert.equal(ST.fxField({ type: 'change', target: { value: 'GBP', dataset: { settingCur: 'reportCurrency' } } }), false, 'EUR to GBP exists');
  ST.fxField({ type: 'change', target: { value: 'VND', dataset: { settingCur: 'reportCurrency' } } });
  assert.equal(S.fxForm.switchTo, 'VND');
  assert.equal(ST.trackAct('fx-skip', { dataset: {} }), true);
  assert.equal(S.fxForm, null); assert.equal(S.db.settings.reportCurrency, 'VND');
  F.setReportCurrency('USD');
});

test('a rate with no valid date stays in the form as an error', () => {
  load(5); ST.fxOpen('EUR'); S.fxForm.rate = '1.2'; S.fxForm.date = '';
  ST.fxSubmit(); assert.equal(S.fxForm.err, t('fx.err_date'));
});

test('backups block: Restore asks first (no native dialog), then posts the file; the old text about "last 30" is replaced by the tiers', async () => {
  load(5);
  S.bk.list = [{ file: 'stacktally.20261201-101500.r4.json', at: Date.now() - DAY, revision: 4, bytes: 2048 }, { file: 'stacktally.20261130-101500.r3.json', at: Date.now() - 2 * DAY, revision: 3, bytes: 900 }];
  let html = ST.vSettings();
  assert.match(html, /data-act="bk-restore" data-v="stacktally\.20261201-101500\.r4\.json"/);
  assert.match(html, /Revision 4/); assert.match(html, /2 KB/);
  assert.match(html, /the newest copy of each day for 14 days and of each week for 8 weeks/);
  assert.doesNotMatch(html, /bk-do/);
  ST.trackAct('bk-restore', { dataset: { v: S.bk.list[0].file } });
  html = ST.vSettings(); assert.match(html, /data-act="bk-do"/); assert.match(html, /saved as a new backup first/);
  calls.length = 0;
  ST.trackAct('bk-do', { dataset: { v: S.bk.list[0].file } });
  await new Promise((r) => setTimeout(r, 20));
  const post = calls.find((c) => c.url === '/api/restore');
  assert.ok(post, 'the restore request went out'); assert.deepEqual(post.body, { file: 'stacktally.20261201-101500.r4.json', baseRev: 1 });
  assert.ok(calls.some((c) => c.url === '/api/db'), 'the page reloads the data after the restore');
  assert.equal(S.bk.confirm, null);
});

test('Delete all data: the button waits for the word; the request carries the confirm word', async () => {
  load(5);
  assert.match(ST.vSettings(), /id="bk-wipe-btn" data-act="bk-wipe" disabled/);
  els['bk-wipe-btn'] = el('bk-wipe-btn'); els['bk-wipe-btn'].disabled = true;
  calls.length = 0;
  ST.trackAct('bk-wipe', { dataset: {} }); await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.some((c) => c.url === '/api/wipe'), false, 'no word, no request');
  assert.equal(ST.fxField({ type: 'input', target: { dataset: { bk: 'wipe' }, value: 'dele' } }), true);
  assert.equal(els['bk-wipe-btn'].disabled, true);
  ST.fxField({ type: 'input', target: { dataset: { bk: 'wipe' }, value: ' Delete ' } });
  assert.equal(els['bk-wipe-btn'].disabled, false);
  ST.trackAct('bk-wipe', { dataset: {} }); await new Promise((r) => setTimeout(r, 20));
  const w = calls.find((c) => c.url === '/api/wipe'); assert.ok(w); assert.deepEqual(w.body, { confirm: 'delete', baseRev: 1 });
  // Vietnamese: the word is "xóa", and "xoa" counts too
  setLang('vi'); S.bk.wipe = 'xoa'; assert.match(ST.vSettings(), /id="bk-wipe-btn" data-act="bk-wipe">/);
  setLang('en');
});

async function chooseImport(data) {
  const file = { name: 'sample.json', text: async () => JSON.stringify(data) };
  ST.importField({ target: { dataset: { jsonImport: 'file' }, files: [file] } });
  await new Promise((resolve) => setImmediate(resolve));
}

test('import preview opens a dialog and shows only nonzero counts with five fields visible', async () => {
  load(5);
  const plan = { name: 'Sample', price: 2, currency: 'USD', cycle: 3, Active: false };
  await chooseImport([{ ...plan, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 }]);
  let html = ST.vSettings();
  assert.match(html, /role="dialog" aria-modal="true"/);
  assert.match(html, /1 plan to add/);
  assert.match(html, /6 fields not imported/);
  assert.match(html, /Paused/);
  assert.doesNotMatch(html, /already here|needs a currency/i);
  assert.match(html, /Row 1[^<]+fifth/);
  assert.doesNotMatch(html, /Row 1[^<]+sixth/);
  assert.match(html, /Show all/);
  ST.trackAct('import-show-fields');
  assert.match(ST.vSettings(), /Row 1[^<]+sixth/);
  ST.trackAct('import-cancel');
  assert.doesNotMatch(ST.vSettings(), /role="dialog"/);
});

test('import preview shows duplicate and currency counts without zero summary lines', async () => {
  load(5);
  await chooseImport([{ name: 'Sample', price: 2, currency: 'USD', cycle: 3 }]);
  S.db = S.base = core.applyOps(S.base, S.jsonImport.plan.ops, 'test').db;
  S.baseRev = S.base.meta.revision;
  await chooseImport([
    { name: 'Sample', price: 2, currency: 'USD', cycle: 3 },
    { name: 'New Sample', price: '$2', cycle: 3 },
  ]);
  const html = ST.vSettings();
  assert.match(html, /1 already here — skipped/);
  assert.match(html, /1 needs a currency/);
  assert.match(html, /1 field not imported/);
  ST.trackAct('import-cancel');
});

test('add-missing preview with a taken id explains the clash and offers no import button', async () => {
  load(5);
  const incoming = core.applyOps(S.base, [
    { op: 'upsert', c: 'providers', id: 'prov_a', set: { name: 'Other' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_b', set: { name: 'Beta plan', providerId: 'prov_a', status: 'active' } },
  ], 'test').db;
  await chooseImport(incoming);
  const html = ST.vSettings();
  assert.match(html, /1 record uses an id that is taken here/);
  assert.match(html, /prov_a is different here \(name\) · 2 records in the file point to it/);
  assert.match(html, /role="alert"[^>]*>Nothing will be imported/);
  assert.doesNotMatch(html, /data-act="import-confirm"/);
  assert.doesNotMatch(html, /plans? to add/);
  ST.trackAct('import-cancel');
});

test('replace preview counts current and incoming collections and requires Replace everything', async () => {
  load(5);
  const incoming = core.applyOps(core.emptyDb(), [
    { op: 'upsert', c: 'providers', id: 'prov_new', set: { name: 'Sample', kind: 'other' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_new1', set: { name: 'Sample 1', providerId: 'prov_new', status: 'active' } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_new2', set: { name: 'Sample 2', providerId: 'prov_new', status: 'active' } },
  ], 'test').db;
  await chooseImport(incoming);
  ST.importField({ target: { dataset: { jsonImport: 'mode' }, value: 'replace' } });
  const html = ST.vSettings();
  assert.ok(html.includes(`Replaces your 1 plan, 1 provider, 1 source, ${S.base.audit.length} audit entries with 2 plans, 1 provider, ${incoming.audit.length} audit entries.`));
  assert.match(html, /class="bkask"[^>]*>[^<]*safety copy/i);
  assert.match(html, /data-act="import-confirm"[^>]*>Replace everything/);
  assert.doesNotMatch(html, /plans? to add/);
  setLang('vi');
  assert.match(ST.vSettings(), /Thay 1 gói.*đang có bằng 2 gói.*trong file/);
  setLang('en');
  ST.trackAct('import-cancel');
});

test('restore and wipe keep the revision at confirmation and reload on conflict', async () => {
  const real = globalThis.fetch;
  try {
    for (const action of ['restore', 'wipe']) {
      load(5); calls.length = 0;
      const sent = [];
      globalThis.fetch = async (url, init) => {
        if (url === '/api/' + action) {
          sent.push(JSON.parse(init.body));
          return { status: 409, json: async () => ({ rev: 3 }) };
        }
        return real(url, init);
      };
      if (action === 'wipe') ST.fxField({ type: 'input', target: { dataset: { bk: 'wipe' }, value: 'delete' } });
      else ST.trackAct('bk-restore', { dataset: { v: 'listed' } });
      S.baseRev = 2;
      ST.trackAct(action === 'wipe' ? 'bk-wipe' : 'bk-do', { dataset: { v: 'listed' } });
      await new Promise(r => setTimeout(r, 25));
      assert.deepEqual(sent.map(b => b.baseRev), [1]);
      assert.ok(calls.some(c => c.url === '/api/db'));
      assert.equal(S.bk.confirm, null); assert.equal(S.bk.wipe, '');
      assert.match(S.bk.err, /confirm again/);
    }
  } finally { globalThis.fetch = real; }
});
