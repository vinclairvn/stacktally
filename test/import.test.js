import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { core } from '../src/core/index.js';
import { buildDemo } from '../src/demo.js';
import { ensureWorkspace, readDb, wipeData } from '../src/server/store.js';

const cli = (dir, ...args) => JSON.parse(execFileSync(process.execPath,
  ['bin/stacktally.js', ...args, '--data', dir, '--json'], { encoding: 'utf8' }));
const wallos = { success: true, subscriptions: [
  { Name: 'Sample Studio', 'Payment Cycle': 'Every 3 Months', 'Next Payment': '2028-02-29',
    Price: '€9.25', Category: 'Software', 'Payment Method': 'Example wallet', Notes: 'Sample note',
    URL: 'https://studio.example', State: 'Disabled', Renewal: 'Manual', Notifications: 'Enabled' },
  { Name: 'Sample Archive', 'Payment Cycle': 'Every 2 Years', 'Next Payment': '2028-03-01', Price: '$4.5', State: 'Enabled' },
] };

test('plans a Wallos export with real headings, flags ambiguous prices and reuses existing records', () => {
  const db = core.emptyDb();
  db.settings.reportCurrency = 'EUR';
  db.providers.push({ id: 'prov_sample', name: 'sample studio', kind: 'saas' });
  db.paymentMethods.push({ id: 'pm_sample', label: 'Example wallet' });
  const preview = core.wallosToOps(db, wallos);
  assert.equal(core.detectImportFormat(wallos), 'wallos');
  assert.equal(core.detectImportFormat(wallos.subscriptions), 'wallos');
  assert.equal(core.wallosToOps(db, []).ops.length, 0);
  assert.equal(core.detectImportFormat({ subscriptions: [{ name: 'Sample' }] }), null);
  assert.equal(preview.newPlans, 2);
  assert.equal(preview.needsRate, 1);
  assert.equal(core.wallosToOps(core.emptyDb(), [wallos.subscriptions[0]]).needsRate, 0);
  const out = core.applyOps(db, preview.ops, 'test').db;
  assert.equal(core.validate(out).ok, true);
  const [studio, archive] = out.subscriptions;
  assert.equal(out.providers.length, 2);
  assert.equal(studio.providerId, 'prov_sample');
  assert.equal(studio.paymentMethodId, 'pm_sample');
  assert.deepEqual(studio.price, { amount: 9.25, currency: 'EUR' });
  assert.equal(studio.cycle, 'quarterly');
  assert.equal(studio.nextRenewalAt, '2028-02-29');
  assert.equal(studio.status, 'paused');
  assert.equal(studio.autoRenew, false);
  assert.equal(studio.category, 'saas');
  assert.equal(studio.notes, 'Sample note');
  assert.equal(studio.billingUrl, 'https://studio.example');
  assert.equal(archive.cycle, 'term');
  assert.equal(archive.termMonths, 24);
  assert.equal(archive.price, undefined);
  assert.ok(preview.issues.some((x) => x.field === 'Notifications'));
  assert.equal(core.wallosToOps(out, wallos).alreadyHere, 2);
  assert.equal(db.subscriptions.length, 0);
});

test('imports structured Wallos cycles and flags an unsupported interval or date', () => {
  const input = [
    { name: 'Sample Weekly', price: 8, currency: 'USD', cycle: 2, frequency: 1, next_payment: '2028-04-04', inactive: 0 },
    { name: 'Sample Daily', price: 2, currency: 'USD', cycle: 1, frequency: 2, next_payment: '2028-02-30',
      payment_method_id: 2, category: 'Unmapped' },
  ];
  const db = core.emptyDb(), preview = core.wallosToOps(db, input);
  const [weekly, daily] = core.applyOps(db, preview.ops, 'test').db.subscriptions;
  assert.equal(weekly.cycle, 'weekly');
  assert.equal(weekly.nextRenewalAt, '2028-04-04');
  assert.equal(weekly.status, 'active');
  assert.equal(daily.cycle, undefined);
  assert.equal(daily.nextRenewalAt, undefined);
  assert.deepEqual(preview.issues.filter((x) => x.row === 2).map((x) => x.field).sort(),
    ['category', 'cycle', 'next_payment', 'payment_method_id']);
});

test('maps Wallos inactive, active and textual state flags to plan status', () => {
  const variants = [
    [{ State: 'Disabled' }, 'paused'], [{ State: 'inactive' }, 'paused'],
    [{ inactive: 1 }, 'paused'], [{ inactive: false }, 'active'],
    [{ Active: false }, 'paused'], [{ Active: 1 }, 'active'],
    [{ active: '0' }, 'paused'], [{ active: true }, 'active'],
  ];
  const db = core.emptyDb();
  const rows = variants.map(([flags], i) => ({ name: 'Sample ' + i, price: 2, currency: 'USD', cycle: 3, ...flags }));
  const preview = core.wallosToOps(db, rows);
  const out = core.applyOps(db, preview.ops, 'test').db;
  assert.deepEqual(out.subscriptions.map((p) => p.status), variants.map(([, status]) => status));
  assert.deepEqual(preview.rows.map((p) => p.status), variants.map(([, status]) => status));
});

test('merges by id without overwriting and reports conflicts', () => {
  const db = core.emptyDb(), source = core.emptyDb();
  db.providers.push({ id: 'prov_sample', name: 'Existing', kind: 'other' });
  source.providers.push({ id: 'prov_sample', name: 'Incoming', kind: 'saas' });
  source.subscriptions.push({ id: 'sub_sample', providerId: 'prov_sample', name: 'Sample', status: 'active' });
  const plan = core.mergeOps(db, source);
  assert.deepEqual(plan.conflicts, [{ collection: 'providers', id: 'prov_sample' }]);
  assert.equal(plan.ops.length, 1);
  const out = core.applyOps(db, plan.ops, 'test').db;
  assert.equal(out.providers[0].name, 'Existing');
  assert.equal(core.mergeOps(out, source).ops.length, 0);
  assert.equal(core.mergeOps(out, source).alreadyHere, 1);
});

test('demo export survives wipe and CLI replace; CLI add-missing is repeatable', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-test-import-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  buildDemo(dir);
  ensureWorkspace(dir);
  const file = path.join(dir, 'example-export.json');
  const original = readDb(dir).db;
  fs.writeFileSync(file, core.serialize(original));
  wipeData(dir);
  const wipedRev = readDb(dir).db.meta.revision;
  const dry = cli(dir, 'import', file, '--replace', '--dry');
  assert.equal(dry.newPlans, original.subscriptions.length);
  assert.equal(readDb(dir).db.meta.revision, wipedRev);
  const replaced = cli(dir, 'import', file, '--replace');
  assert.ok(replaced.saved);
  assert.ok(fs.existsSync(path.join(dir, 'backups', replaced.saved)));
  const restored = readDb(dir).db;
  for (const c of core.COLLECTIONS.filter((c) => c !== 'audit')) assert.deepEqual(restored[c], original[c]);
  assert.deepEqual(restored.settings, original.settings);
  assert.equal(restored.audit.length, original.audit.length + 1);
  wipeData(dir);
  assert.equal(cli(dir, 'import', file).newPlans, original.subscriptions.length);
  const added = readDb(dir).db;
  const again = cli(dir, 'import', file);
  assert.equal(again.newPlans, 0);
  assert.equal(again.conflicts.length, 0);
  assert.equal(readDb(dir).db.meta.revision, added.meta.revision);
});

test('CLI imports Wallos after a dry run', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-test-import-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'example-wallos.json');
  fs.writeFileSync(file, JSON.stringify(wallos.subscriptions));
  assert.equal(cli(dir, 'import', file, '--wallos', '--dry').newPlans, 2);
  assert.equal(fs.existsSync(path.join(dir, 'data')), false);
  assert.equal(cli(dir, 'import', file, '--wallos').newPlans, 2);
  assert.deepEqual(readDb(dir).db.subscriptions.map(({ cycle, nextRenewalAt }) => [cycle, nextRenewalAt]),
    [['quarterly', '2028-02-29'], ['term', '2028-03-01']]);
});

test('Wallos batches keep provider references valid and resume after a saved batch', () => {
  const input = Array.from({ length: 1001 }, (_, i) => ({
    name: 'Sample ' + i, price: 2, currency: 'USD', cycle: 3, next_payment: '2028-04-04',
  }));
  const db = core.emptyDb(), parts = core.wallosBatches(core.wallosToOps(db, input).ops);
  assert.deepEqual(parts.map((batch) => batch.length), [2000, 2]);
  const first = core.applyOps(db, parts[0], 'test').db;
  assert.equal(core.validate(first).ok, true);
  const retry = core.wallosToOps(first, input);
  assert.equal(retry.alreadyHere, 1000);
  assert.equal(retry.newPlans, 1);
  assert.deepEqual(retry.ops, parts[1]);
});
