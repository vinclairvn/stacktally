// The bank CSV import dialog (ui/csvimport.js): file in, columns guessed, "N new, M duplicates, K skipped", import in small saves, profile saved.
// A fake server stands in for /api/ops: it checks the revision, applies the operations with the core and keeps every request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const els = {};
let undoButton;
const el = (id) => ({ id, addEventListener: noop, style: {}, dataset: {}, appendChild: noop, remove: noop, setAttribute: noop, removeAttribute: noop, focus: noop, click: noop, classList: { add: noop, remove: noop }, querySelector: () => null, querySelectorAll: () => [], disabled: false, innerHTML: '', value: '' });
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: (id) => els[id] || (els[id] = el(id)), documentElement: { dataset: {} }, createElement: tag => tag === 'button' ? (undoButton = el(tag)) : el(tag), createTextNode: el, body: el(), fonts: null, activeElement: null, title: '' });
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
  assert.equal(c.map.currency, '', 'missing currency needs an answer');
  assert.match(C.csvModal(), /Which currency/);
  set('currency', 'USD');
  assert.deepEqual([c.res.nNew, c.res.nDup, c.res.skipped, c.res.income], [3, 0, 1, 1]);
  const html = C.csvModal();
  assert.match(html, /New<\/h2><span class="cnt ">3/); assert.doesNotMatch(html, /0 duplicates/); assert.match(html, /1 skipped/);
  assert.match(html, /Which card did you use/);
  assert.match(html, /data-act="csv-go" disabled/);
  assert.match(html, /Save 3 changes/);
  assert.match(html, /Money in \(not a charge\)/);
  assert.match(html, /Spending is negative/, 'the sign select has the rule names');
  assert.equal(c.map.currency, 'USD', 'explicit currency is kept');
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
  set('currency', 'USD');
  assert.doesNotMatch(C.csvModal(), /data-csv="save"/);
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
  assert.equal(S.csvi.id, 'my-us-bank');
  assert.equal(S.csvi.cardId, 'pm_demo');
  assert.equal(S.csvi.res.nNew, 0);
  set('profile', ''); set('card', 'pm_demo'); set('currency', 'USD');
  assert.equal(S.csvi.res.otherProfile, 3);
  assert.match(C.csvModal(), /3 rows may already be here/);
  set('profile', 'my-us-bank');
  assert.match(C.csvModal(), /3 duplicates/);
  set('currency', 'EUR');
  assert.equal(S.csvi.res.currencyMismatch, 3);
  assert.match(C.csvModal(), /3 rows are already here in another currency/);
  set('profile', ''); set('card', 'pm_demo'); set('currency', 'EUR');
  set('profName', 'Other Bank');
  assert.equal(S.csvi.res.nNew, 3);
  set('profile', 'my-us-bank'); set('currency', 'EUR');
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
  set('dateFormat', 'DD/MM/YYYY'); set('currency', 'USD'); set('card', '');
  assert.equal(S.csvi.res.nNew, 5000);
  C.csvAct('csv-go');
  await wait(() => S.modal === null);
  assert.ok(posts.length >= 3, 'three or more saves: ' + posts.length);
  assert.equal(posts.reduce((a, p) => a + p.n, 0), 5002, 'evidence, layout and every transaction once');
  for (const p of posts) assert.ok(p.bytes < 5 * 1024 * 1024 && p.bytes < 1200000, 'a request of ' + p.bytes + ' bytes');
  assert.equal(server.transactions.length, 5000);
  assert.equal(S.pending.length, 0);
});

test('a save that fails stops the import and says how far it got', async () => {
  load();
  const rows = Array.from({ length: 2500 }, (_, i) => '02/12/2026,STORE ' + i + ',' + (i + 1)).join('\n');
  C.csvAct('csv-open'); await pick('two.csv', 'Date,Description,Amount\n' + rows + '\n');
  set('dateFormat', 'DD/MM/YYYY'); set('currency', 'USD'); set('card', '');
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
  assert.deepEqual(posts.map(p => p.n), [2002, 502]);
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
  set('currency', 'USD'); set('card', '');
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

const plans = (n = 1) => [
  { op: 'upsert', c: 'providers', id: 'prov_lamp', set: { name: 'Lamp', kind: 'saas' } },
  ...Array.from({ length: n }, (_, i) => ({
    op: 'upsert', c: 'subscriptions', id: 'sub_lamp' + i,
    set: { providerId: 'prov_lamp', name: 'Lamp ' + (i ? 'Studio' : 'Home'), status: 'active', cycle: 'monthly',
      nextRenewalAt: '2026-12-03', price: { amount: 10, currency: 'USD' } }
  }))
];
const table = 'Date\tMerchant\tAmount\tCurrency\n2026-12-03\tLamp Studio\t15\tUSD\n2026-12-12\tElsewhere\t9\tUSD';
const toggle = (csv, index, checked) => C.csvField({ type: 'change', target: { dataset: { csv, index }, checked } });
const act = (name, v) => C.csvAct('csv-' + name, { dataset: { v } });

test('two candidate plans ask once, an unticked price and unticked transaction are left alone', async () => {
  load(plans(2)); C.openCsv(); await pick('table.txt', table);
  act('card');
  assert.match(C.csvModal(), /Which plan is Lamp Studio for/);
  assert.equal(S.csvi.review[0].candidates.length, 2);
  assert.equal(S.csvi.review[0].plan, null);
  act('plan', '0:0');
  assert.match(C.csvModal(), /data-csv="price" data-index="0" id="csv-price0">/);
  toggle('row', 1, false);
  set('profName', 'Lamp Bank');
  assert.equal(S.csvi.review[1].selected, false);
  assert.equal(S.csvi.review[0].plan.id, 'sub_lamp1');
  assert.equal(posts.length, 0);
  assert.equal(server.transactions.length, 0);
  act('go'); await wait(() => !S.modal);
  assert.equal(posts.length, 1);
  assert.equal(server.transactions.length, 1);
  assert.equal(server.transactions[0].subscriptionId, 'sub_lamp1');
  assert.equal(server.transactions[0].recon, 'matched');
  assert.equal(server.subscriptions[1].nextRenewalAt, '2027-01-03');
  assert.equal(server.subscriptions[1].price.amount, 10);
  assert.equal(server.settings.csvProfiles.length, 1);
  C.openCsv(); await pick('next-month.csv', table);
  assert.equal(S.csvi.id, 'table');
  assert.equal(S.csvi.res.nDup, 1);
  assert.equal(S.csvi.res.nNew, 1);
  await pick('next-month.csv', table.replace('Merchant', 'Description'));
  assert.equal(S.csvi.id, '');
  await pick('next-month.csv', table.replaceAll('\n', '\tExtra\n') + '\tExtra');
  assert.equal(S.csvi.id, '');
});

test('a clear charge proposes a match and changes only the effective price when requested', async () => {
  const ops = plans();
  ops[1].set.paymentMethodId = 'pm_demo';
  ops[1].set.expectedRenewal = { amount: 11, currency: 'USD' };
  load(ops); C.openCsv(); await pick('table.txt', table.replace('Studio', 'Home'));
  act('card');
  assert.equal(S.csvi.review[0].plan.id, 'sub_lamp0');
  assert.equal(S.csvi.review[0].update, false);
  toggle('price', 0, true);
  assert.equal(posts.length, 0);
  assert.equal(server.subscriptions[0].expectedRenewal.amount, 11);
  act('go'); await wait(() => !S.modal);
  assert.equal(server.subscriptions[0].expectedRenewal.amount, 15);
  assert.equal(server.subscriptions[0].price.amount, 10);
  assert.equal(server.transactions[0].subscriptionId, 'sub_lamp0');
  assert.equal(server.transactions[0].paymentMethodId, null, 'leave it unlinked overrides the plan card');
  assert.equal(server.transactions.length, 2);
  assert.equal(posts.length, 1);
  assert.equal(undoButton.textContent, 'Undo');
  undoButton.onclick();
  await (await import('../ui/lib/api.js')).save();
  assert.equal(server.transactions.length, 0);
  assert.equal(server.subscriptions[0].expectedRenewal.amount, 11);
  assert.equal(server.subscriptions[0].nextRenewalAt, '2026-12-03');
  assert.equal(server.settings.csvProfiles.length, 0);
  assert.ok(!server.evidence.some(e => e.type === 'csv'));
  assert.equal(core.validate(server).ok, true);
});

test('HTML in a merchant and email is inert, remote images are never requested, only stated fields are read', async () => {
  load(); C.openCsv();
  const payload = '<img src=https://example.invalid/pixel><script>bad()</script>';
  const before = globalThis.fetch, requests = [];
  globalThis.fetch = (...args) => { requests.push(args[0]); return before(...args); };
  try {
    await pick('statement.pdf', table.replace('Lamp Studio', payload));
    assert.equal(S.csvi.kind, 'csv');
    assert.doesNotMatch(C.csvModal(), /<img|<script/i);
    assert.match(C.csvModal(), /&lt;img/);
    const schema = { '@context': 'https://schema.org', '@type': 'Invoice', totalPaymentDue: { value: '14.50', currency: 'USD' }, paymentDate: '2026-12-01' };
    await pick('bill.eml', 'Subject: Example\nContent-Type: text/html\n\n' + payload +
      '<script type="application/ld+json">' + JSON.stringify(schema) + '</script>');
    assert.equal(S.csvi.kind, 'email');
    const html = C.csvModal();
    assert.doesNotMatch(html, /<img|<script|<iframe/i);
    assert.match(html, /&lt;script&gt;bad/);
    assert.deepEqual(S.csvi.read, { amount: 14.5, currency: 'USD', txnAt: '2026-12-01' });
    assert.equal(html.match(/Read from the text/g).length, 3);
    assert.deepEqual(requests, []);
    await pick('bill.csv', 'Total: 15\nTotal: 11\nDate: 2026-02-30');
    assert.deepEqual(S.csvi.read, {});
    assert.match(C.csvModal(), /name="original.amount"[^>]+value=""/);
    assert.match(C.csvModal(), /name="original.currency"><option value="">/);
    await pick('bill', 'Order: example\nDate: 2026-12-01\nTotal: USD 13.50\nCard: Demo Visa');
    assert.deepEqual(S.csvi.read, { amount: 13.5, currency: 'USD', txnAt: '2026-12-01', paymentMethodId: 'pm_demo' });
  } finally { globalThis.fetch = before; }
});

test('content determines PDF, image, unknown binary and Stacktally JSON routes', async () => {
  load(); C.openCsv();
  await pick('file.csv', '%PDF-1.7\n<script>bad()</script>');
  assert.equal(S.csvi.kind, 'pdf');
  assert.doesNotMatch(C.csvModal(), /<script>|%PDF|<object/);
  await pick('file.csv', 'GIF89a');
  assert.equal(S.csvi.kind, 'image');
  assert.match(C.csvModal(), /src="blob:/);
  await pick('file.csv', '\u0000\u0001\u0002');
  assert.match(S.csvi.err, /bank CSV/);
  await pick('file.txt', core.exportJson(server));
  assert.equal(S.csvi, null);
  assert.equal(S.jsonImport.format, 'stacktally');
  assert.equal(S.jsonImport.base, server);
  assert.ok(S.jsonImport.plan);
  assert.match(els.app.innerHTML, /id="import-preview"/);
  assert.equal(posts.length, 0);
  S.jsonImport = null;
});

test('a base64 order email saves just the reviewed transaction and evidence name', async () => {
  load(); C.openCsv();
  const order = { '@context': 'https://schema.org', '@type': 'Order', orderDate: '2026-12-08', price: '24.50', priceCurrency: 'USD' };
  const body = '<script type="application/ld+json">' + JSON.stringify(order) + '</script><img src="https://example.invalid/pixel">';
  await pick('order.eml', 'Content-Type: text/html\r\nContent-Transfer-Encoding: base64\r\n\r\n' + Buffer.from(body).toString('base64'));
  assert.deepEqual(S.csvi.read, { amount: 24.5, currency: 'USD', txnAt: '2026-12-08' });
  const original = globalThis.FormData;
  const form = document.getElementById('csvform');
  form.reportValidity = () => true;
  const fields = { txnAt: '2026-12-08', 'original.amount': '25', 'original.currency': 'USD', paymentMethodId: 'pm_demo', billStatus: 'paid' };
  globalThis.FormData = class extends Map { constructor() { super(Object.entries(fields)); } };
  try {
    act('go');
    assert.equal(S.modal, null);
    await (await import('../ui/lib/api.js')).save();
    assert.equal(server.transactions[0].original.amount, 25);
    assert.equal(server.transactions[0].paymentMethodId, 'pm_demo');
    assert.equal(server.transactions[0].fees, undefined);
    assert.equal(server.evidence.at(-1).ref, 'imports/order.eml');
    assert.doesNotMatch(core.serialize(server), /pixel|schema\.org|<script/);
    assert.equal(posts.length, 1);
  } finally { globalThis.FormData = original; delete form.reportValidity; }
});

test('an unpaid bill is an invoice, not money spent; the same number is never counted twice', async () => {
  load(); C.openCsv();
  const original = globalThis.FormData, form = document.getElementById('csvform'), start = server.transactions.length;
  form.reportValidity = () => true;
  const submit = async (text, extra = {}) => {
    if (!S.modal) C.openCsv();
    await pick('bill.txt', text);
    const { amount, currency, ...read } = S.csvi.read, fields = { ...read, 'original.amount': String(amount), 'original.currency': currency, billStatus: read.status || '', invoiceNo: read.invoiceNo || '', ...extra };
    globalThis.FormData = class extends Map { constructor() { super(Object.entries(fields)); } };
    act('go');
    await (await import('../ui/lib/api.js')).save();
  };
  const bill = state => 'Invoice number: B-29\n' + state + 'Date: 2026-12-01\nTotal: USD 29\nMerchant: Sample Studio';
  const spent = () => core.ledger(server).filter(p => p.original?.amount === 29).length;
  try {
    await submit(bill('')); // the bill does not say: nothing is saved until the reader answers
    assert.ok(S.csvi.err); assert.equal(server.invoices.filter(i => i.number === 'B-29').length, 0);
    await submit(bill('Status: due\n'));
    assert.equal(server.transactions.length, start);
    assert.equal(server.invoices.find(i => i.number === 'B-29').status, 'due');
    assert.equal(spent(), 0);
    await submit(bill('Status: paid\n'));
    assert.equal(server.transactions.length, start + 1);
    assert.equal(server.invoices.find(i => i.number === 'B-29').status, 'paid');
    assert.equal(spent(), 1);
    await submit(bill('Status: paid\n'));
    assert.match(S.csvi.err, /already in stacktally/);
    assert.equal(server.transactions.length, start + 1);
    assert.equal(spent(), 1);
    await submit(bill('Status: paid\n').replace('B-29', 'B-30')); // an equal amount with another number is another purchase
    assert.equal(spent(), 2);
    assert.equal(core.validate(server).ok, true);
  } finally { globalThis.FormData = original; delete form.reportValidity; if (S.modal) act('close'); }
});

test('files over the size cap never enter the reader', () => {
  load(); C.openCsv();
  let read = false;
  C.csvField({ type: 'change', target: { dataset: { csv: 'file' }, files: [{ size: 40 * 1024 * 1024 + 1, arrayBuffer() { read = true; } }] } });
  assert.equal(read, false);
  assert.match(S.csvi.err, /40 MB/);
  assert.equal(posts.length, 0);
});

test('F1 bill filenames are masked before evidence and audit', async () => {
  load(); C.openCsv();
  const card = '4' + '1'.repeat(15), prefix = 'order'.repeat(12);
  await pick(prefix + card + '.txt', 'Order: example\nDate: 2026-12-01\nTotal: USD 13.50');
  const form = document.getElementById('csvform'), original = globalThis.FormData;
  form.reportValidity = () => true;
  globalThis.FormData = class extends Map { constructor() { super([['txnAt', '2026-12-01'], ['original.amount', '13.50'], ['original.currency', 'USD'], ['billStatus', 'paid']]); } };
  try {
    act('go');
    await (await import('../ui/lib/api.js')).save();
    assert.equal(server.evidence.at(-1).ref, 'imports/' + prefix + '1111.txt');
    assert.equal(core.serialize(server).includes(card), false);
  } finally { globalThis.FormData = original; delete form.reportValidity; }
});

test('F10 a saved layout follows the selected card even with shared last four digits', async () => {
  for (const statement of [table, table.replace('Currency', 'Currency\tLast4').replaceAll('USD', 'USD\t4242')]) {
    load([{ op: 'upsert', c: 'paymentMethods', id: 'pm_second', set: { label: 'Second', last4: '4242' } }]);
    C.openCsv(); await pick('demo.txt', statement);
    set('card', 'pm_demo');
    const count = S.csvi.res.nNew;
    assert.equal(count, 2);
    act('go'); await wait(() => S.modal === null);
    C.openCsv(); await pick('again.txt', statement);
    assert.ok(S.csvi.profileId);
    set('card', 'pm_second');
    assert.equal(S.csvi.res.nNew, 2);
    set('card', 'pm_demo');
    assert.equal(S.csvi.res.nDup, 2);
    act('close');
  }
});

test('an unticked row stays out when the card, the layout name or the layout changes', async () => {
  load(); C.csvAct('csv-open'); await pick('us.csv', US); set('currency', 'USD');
  const out = () => S.csvi.review.filter(r => !r.selected).map(r => r.tx.merchant);
  C.csvField({ type: 'change', target: { dataset: { csv: 'row', index: '1' }, checked: false } });
  assert.deepEqual(out(), ['NORTHWIND COFFEE']);
  set('card', 'pm_demo');
  assert.deepEqual(out(), ['NORTHWIND COFFEE']);
  set('profName', 'Another name');
  assert.deepEqual(out(), ['NORTHWIND COFFEE']);
  set('profile', ''); set('currency', 'USD');
  assert.deepEqual(out(), ['NORTHWIND COFFEE']);
  set('sign', 'debit-positive');
  assert.deepEqual(out(), ['NORTHWIND COFFEE']);
  S.modal = null; S.csvi = null;
});

test('a file of one row is read as a table when it holds a date and an amount', async () => {
  const { identifyInput } = await import('../ui/lib/bill.js');
  const kind = text => identifyInput(Buffer.from(text)).kind;
  assert.equal(kind('31/12/2026,SHOP,20'), 'csv');
  assert.equal(kind('2026-12-31,SHOP,20'), 'csv');
  assert.equal(kind('Your plan renews, on 31/12/2026, thank you'), 'text');
});
