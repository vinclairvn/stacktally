// The bank CSV import dialog (ui/csvimport.js): file in, columns guessed, "N new, M duplicates, K skipped", import in small saves, profile saved.
// A fake server stands in for /api/ops: it checks the revision, applies the operations with the core and keeps every request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const els = {};
const el = (id) => ({ id, addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, removeAttribute: noop, focus: noop, click: noop, classList: { add: noop, remove: noop }, querySelector: () => null, querySelectorAll: () => [], disabled: false, innerHTML: '', value: '' });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: (id) => els[id] || (els[id] = el(id)), documentElement: { dataset: {} }, createElement: el, body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.alert = () => { throw new Error('a native alert was used'); };
globalThis.confirm = () => { throw new Error('a native confirm was used'); };
let server = null; const posts = [];
globalThis.fetch = async (url, init) => {
  if (init && init.method === 'POST' && url === '/api/ops') {
    const body = JSON.parse(init.body); posts.push({ bytes: init.body.length, n: body.ops.length });
    if (body.baseRev !== server.meta.revision) return { status: 409, json: async () => ({ text: core.serialize(server) }) };
    server = core.applyOps(server, body.ops, 'ui').db;
    return { status: 200, json: async () => ({ text: core.serialize(server) }) };
  }
  if (url === '/api/db') return { status: 200, json: async () => ({ text: core.serialize(server) }) };
  return { status: 404, json: async () => ({}) };
};

const { S } = await import('../ui/state.js');
const F = await import('../ui/lib/format.js');
const { setLang } = await import('../ui/lib/i18n.js');
const C = await import('../ui/csvimport.js');

const EV = { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', ref: 'test', capturedAt: '2026-12-07' } };
const US = ['Transaction Date,Post Date,Description,Category,Type,Amount,Memo', '12/01/2026,12/02/2026,ACME STREAMING,Entertainment,Sale,-15.99,', '12/03/2026,12/04/2026,NORTHWIND COFFEE,Food,Sale,-4.50,', '12/05/2026,12/06/2026,PAYROLL EXAMPLE CO,Payment,Payment,2500.00,', '12/13/2026,12/14/2026,BRIGHTHOST WEB,Services,Sale,-9.00,', ''].join('\n');

function load(extra) {
  const db = core.applyOps(core.emptyDb(), [EV, { op: 'upsert', c: 'paymentMethods', id: 'pm_demo', set: { label: 'Demo Visa', network: 'visa', last4: '4242' }, ev: 'ev_ui_manual' }].concat(extra || []), 'test').db;
  server = db; posts.length = 0;
  S.db = db; S.base = db; S.baseRev = db.meta.revision; S.mode = 'rw'; S.pending = []; S.view = 'ledger'; S.setupChecked = true; S.modal = null; S.err = null; S.saving = false;
  F.setReportCurrency('USD'); setLang('en');
}
const file = (name, text) => ({ name, size: text.length, arrayBuffer: async () => Buffer.from(text, 'utf8') });
const pick = async (name, text) => { C.csvField({ type: 'change', target: { dataset: { csv: 'file' }, files: [file(name, text)] } }); await new Promise((r) => setTimeout(r, 5)); };
const set = (k, value, extra) => C.csvField({ type: 'change', target: Object.assign({ dataset: { csv: k }, value }, extra) });
const wait = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(f(), 'timed out'); };

test('the dialog opens empty, takes a file, guesses the columns and says what an import would do', async () => {
  load();
  C.csvAct('csv-open');
  assert.equal(S.modal.kind, 'csv');
  assert.match(C.csvModal(), /csv-drop/);
  await pick('us.csv', US);
  const c = S.csvi;
  assert.equal(c.map.cols.amount, 5);
  assert.deepEqual([c.res.nNew, c.res.nDup, c.res.skipped, c.res.income], [3, 0, 1, 1]);
  const html = C.csvModal();
  assert.match(html, /3 new/); assert.match(html, /0 duplicates/); assert.match(html, /1 skipped/);
  assert.match(html, /Import 3 transactions/);
  assert.match(html, /Money in \(not a charge\)/);
  assert.match(html, /Spending is negative/, 'the sign select has the rule names');
  assert.equal(c.map.currency, 'USD', 'no currency in the file: the report currency, not VND');
  // a change of the sign rule counts again
  set('sign', 'debit-positive');
  assert.equal(S.csvi.res.nNew, 4);
  set('sign', 'auto');
  S.modal = null; S.csvi = null;
});

test('Import writes through the normal path, keeps the evidence, saves the profile, and a second import finds only duplicates', async () => {
  load();
  C.csvAct('csv-open'); await pick('us.csv', US);
  set('card', 'pm_demo');
  set('save', null, { checked: true, type: 'change' });
  C.csvField({ type: 'change', target: { dataset: { csv: 'profName' }, value: 'My US Bank' } });
  C.csvAct('csv-go');
  await wait(() => S.modal === null);
  assert.deepEqual(posts.map((p) => p.n), [5], 'the evidence record, the profile and three transactions in one save');
  assert.equal(posts.length, 1);
  assert.equal(S.pending.length, 0);
  assert.equal(server.transactions.length, 3);
  assert.ok(server.transactions.every((x) => x.paymentMethodId === 'pm_demo' && x.original.currency === 'USD'));
  assert.ok(server.evidence.some((x) => x.type === 'csv' && x.ref === 'imports/us.csv'));
  const prof = server.settings.csvProfiles[0];
  assert.deepEqual([prof.id, prof.bank, prof.paymentMethodId, prof.sign, prof.cols.amount], ['my-us-bank', 'My US Bank', 'pm_demo', 'auto', 5]);
  assert.equal(core.validate(server).ok, true);
  // the command line reads the same profile
  assert.equal(core.csvToOps(server, US, prof, null).ops.length, 0, 'the saved profile finds the rows already imported');
  // again: a saved profile is offered, and everything is a duplicate
  C.csvAct('csv-open'); await pick('us.csv', US);
  set('card', 'pm_demo');
  assert.match(C.csvModal(), /3 rows match transactions imported with another profile/);
  set('profName', 'My US Bank');
  assert.match(C.csvModal(), /3 duplicates/);
  set('currency', 'EUR');
  assert.match(C.csvModal(), /3 rows have a different currency from the previous import/);
  set('profName', 'Other Bank');
  assert.equal(S.csvi.res.nNew, 3);
  set('profName', 'My US Bank');
  assert.equal(S.csvi.res.currencyMismatch, 3);
  set('profile', 'my-us-bank');
  assert.equal(S.csvi.id, 'my-us-bank');
  assert.match(C.csvModal(), /Saved profile/);
  assert.deepEqual([S.csvi.res.nNew, S.csvi.res.nDup, S.csvi.res.skipped], [0, 3, 1]);
  assert.match(C.csvModal(), /There is nothing new to import/);
  assert.match(C.csvModal(), /data-act="csv-go" disabled/);
  S.modal = null; S.csvi = null;
});

test('a big file is saved in several small requests, each one under the server limit', async () => {
  load();
  const rows = Array.from({ length: 5000 }, (_, i) => '02/12/2026,SHOP ' + i + ',' + (i + 1)).join('\n');
  C.csvAct('csv-open'); await pick('big.csv', 'Date,Description,Amount\n' + rows + '\n');
  assert.equal(S.csvi.res.nNew, 5000);
  C.csvAct('csv-go');
  await wait(() => S.modal === null);
  assert.ok(posts.length >= 3, 'three or more saves: ' + posts.length);
  assert.equal(posts.reduce((a, p) => a + p.n, 0), 5001, 'every operation was sent once: the evidence record and 5000 transactions');
  for (const p of posts) assert.ok(p.bytes < 5 * 1024 * 1024 && p.bytes < 1200000, 'a request of ' + p.bytes + ' bytes');
  assert.equal(server.transactions.length, 5000);
  assert.equal(S.pending.length, 0);
});

test('a save that fails stops the import and says how far it got', async () => {
  load();
  const rows = Array.from({ length: 2500 }, (_, i) => '02/12/2026,STORE ' + i + ',' + (i + 1)).join('\n');
  C.csvAct('csv-open'); await pick('two.csv', 'Date,Description,Amount\n' + rows + '\n');
  const real = globalThis.fetch; let n = 0;
  globalThis.fetch = async (url, init) => { if (++n === 2) return { status: 500, json: async () => ({ error: 'disk full' }) }; return real(url, init); };
  C.csvAct('csv-go');
  await wait(() => S.csvi && !S.csvi.busy && S.csvi.err);
  globalThis.fetch = real;
  assert.match(S.csvi.err, /2000 saved, 0 awaiting confirmation, 500 remaining/);
  assert.equal(server.transactions.length, 2000, 'the first batch stays');
  assert.equal(S.csvi.res.nNew, 500);
  C.csvAct('csv-go'); await wait(() => S.modal === null);
  assert.equal(server.transactions.length, 2500);
  assert.deepEqual(posts.map(p => p.n), [2001, 501]);
});

test('the dialog says what is missing, and the Vietnamese page has the same controls', async () => {
  load();
  C.csvAct('csv-open');
  await pick('odd.csv', 'a;b;c\nx;y;z\n');
  assert.equal(S.csvi.res, null);
  assert.match(C.csvModal(), /Choose the date column and the amount column/);
  set('mode', 'two');
  assert.match(C.csvModal(), /Debit column/);
  assert.match(C.csvModal(), /credit column as None/);
  setLang('vi');
  assert.match(C.csvModal(), /Cột ghi nợ/);
  setLang('en');
  S.modal = null; S.csvi = null;
});

test('a semicolon file with 01/12/2026 reads day first, says the date reads two ways, guesses VND, and hides the file currency when a currency column is mapped', async () => {
  load();
  C.csvAct('csv-open');
  await pick('vn.csv', 'Ngay;Noi dung;So tien\n01/12/2026;COFFEE SHOP;500.000,00\n03/12/2026;GRAB;250.000,00\n');
  const c = S.csvi;
  assert.equal(c.map.dateFormat, 'DD/MM/YYYY');
  assert.equal(c.map.currency, 'VND');
  let html = C.csvModal();
  assert.match(html, /csv-datenote/); assert.match(html, /01\/12\/2026 can be 1 Dec or 12 Jan\. Check the date format\./);
  assert.match(html, /id="csv-currency"/);
  set('col.currency', '2');
  html = C.csvModal();
  assert.ok(!/id="csv-currency"/.test(html), 'a mapped currency column replaces the file-wide select');
  S.modal = null; S.csvi = null;
});

test('lost CSV acknowledgement reloads the committed rows before retry', async () => {
  load(); C.csvAct('csv-open'); await pick('us.csv', US);
  const real = globalThis.fetch;
  let offline = true;
  globalThis.fetch = async (url, init) => {
    if (url === '/api/db' && offline) throw new Error('offline');
    const reply = await real(url, init);
    if (url === '/api/ops') throw new Error('lost acknowledgement');
    return reply;
  };
  try {
    C.csvAct('csv-go'); await wait(() => !S.csvi.busy);
    assert.match(S.csvi.err, /0 saved, 3 awaiting confirmation, 0 remaining/);
    offline = false; C.csvAct('csv-go'); await wait(() => !S.csvi.busy);
    assert.match(S.csvi.err, /3 saved, 0 awaiting confirmation, 0 remaining/);
    assert.equal(S.csvi.res.nNew, 0); assert.equal(posts.length, 1); assert.deepEqual(S.pending, []);
  } finally { globalThis.fetch = real; }
});
