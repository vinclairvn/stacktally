import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { core } from '../src/core/index.js';
import { buildDemo } from '../src/demo.js';
import { applyAndWrite, ensureWorkspace, readDb, wipeData } from '../src/server/store.js';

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

// Synthetic records shared by the collision tests. The destination and the file use the same ids.
const base = [
  { op: 'upsert', c: 'providers', id: 'prov_sample', set: { name: 'Existing Host', kind: 'hosting' } },
  { op: 'upsert', c: 'emails', id: 'em_sample', set: { address: 'existing@example.test' } },
  { op: 'upsert', c: 'accounts', id: 'acct_sample', set: { providerId: 'prov_sample', loginEmailId: 'em_sample' } },
  { op: 'upsert', c: 'paymentMethods', id: 'pm_sample', set: { label: 'Existing card' } },
];
const dependents = [
  { op: 'upsert', c: 'subscriptions', id: 'sub_incoming', set: { providerId: 'prov_sample', accountId: 'acct_sample',
    paymentMethodId: 'pm_sample', name: 'Incoming plan', status: 'active' } },
  { op: 'upsert', c: 'transactions', id: 'txn_incoming', set: { type: 'charge', paymentMethodId: 'pm_sample',
    subscriptionId: 'sub_incoming', providerId: 'prov_sample' } },
];
// Each change touches one field. The file is built from the destination itself, so untouched records match exactly.
const changed = {
  providers: { name: 'Other Host' }, emails: { address: 'other@example.test' },
  accounts: { handle: 'other' }, paymentMethods: { label: 'Other card' },
};
const exportOf = (db, c) => core.applyOps(db, (c ? [{ op: 'upsert', c, id: base.find((op) => op.c === c).id, set: changed[c] }] : []).concat(dependents), 'test').db;

test('add-missing writes nothing while an incoming id belongs to a different record here', () => {
  const db = core.applyOps(core.emptyDb(), base, 'test').db;
  for (const c of Object.keys(changed)) {
    const source = exportOf(db, c);
    assert.equal(core.validate(source).ok, true, c);
    const plan = core.mergeOps(db, source);
    assert.equal(plan.blocked, true, c);
    assert.deepEqual(plan.ops, [], c);
    assert.equal(plan.newPlans, 0, c);
    assert.equal(plan.records, 0, c);
    assert.equal(plan.conflicts.length, 1, c);
    const [x] = plan.conflicts;
    assert.equal(x.collection, c);
    assert.equal(x.id, base.find((op) => op.c === c).id);
    assert.deepEqual(x.fields.filter((k) => k !== '_meta'), Object.keys(changed[c]), c);
    assert.ok(x.dependents >= 1, c);
  }
  // The schema check alone accepts the wrong link, so it cannot be the guard.
  assert.equal(core.validate(core.applyOps(db, dependents, 'test').db).ok, true);
});

test('identical records stay idempotent and their dependents are added', () => {
  const db = core.applyOps(core.emptyDb(), base, 'test').db;
  const source = exportOf(db);
  const plan = core.mergeOps(db, source);
  assert.equal(plan.blocked, false);
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.ops.map((op) => op.id), ['sub_incoming', 'txn_incoming']);
  const out = core.applyOps(db, plan.ops, 'test').db;
  assert.equal(core.mergeOps(out, source).ops.length, 0);
  assert.equal(core.mergeOps(out, source).alreadyHere, 1);
  // Only the provenance differs: reported, not blocking.
  const noted = structuredClone(source);
  noted.providers[0]._meta = { ...noted.providers[0]._meta, status: 'verified' };
  const metaOnly = core.mergeOps(db, noted);
  assert.equal(metaOnly.blocked, false);
  // The subscription, the transaction and the account point to the provider: three records, each counted once.
  assert.deepEqual(metaOnly.conflicts, [{ collection: 'providers', id: 'prov_sample', fields: ['_meta'], dependents: 3 }]);
  assert.equal(metaOnly.ops.length, 2);
});

test('a plan whose only difference is a group missing here still blocks, and a record is counted once', () => {
  const plan = { op: 'upsert', c: 'subscriptions', id: 'sub_sample', set: { providerId: 'prov_sample', name: 'Plan', status: 'active' } };
  const db = core.applyOps(core.emptyDb(), base.concat(plan), 'test').db;
  const source = core.applyOps(db, [
    { op: 'setting', key: 'tracking', value: { groups: ['grp_sample'], custom: [{ id: 'grp_sample', name: 'Sample group' }] } },
    { op: 'upsert', c: 'subscriptions', id: 'sub_sample', set: { groupId: 'grp_sample' } },
    { op: 'upsert', c: 'transactions', id: 'txn_sample', set: { type: 'charge', subscriptionId: 'sub_sample' } },
  ], 'test').db;
  const out = core.mergeOps(db, source);
  assert.equal(out.blocked, true);
  assert.deepEqual(out.ops, []);
  assert.deepEqual(out.conflicts.map(({ id, fields, dependents }) => [id, fields.filter((k) => k !== '_meta'), dependents]), [['sub_sample', ['groupId'], 1]]);
  // An account using one email as login and recovery is one record pointing to it.
  const twice = core.applyOps(db, [{ op: 'upsert', c: 'emails', id: 'em_sample', set: { address: 'other@example.test' } },
    { op: 'upsert', c: 'accounts', id: 'acct_sample', set: { recoveryEmailId: 'em_sample' } }], 'test').db;
  assert.equal(core.mergeOps(db, twice).conflicts.find((x) => x.id === 'em_sample').dependents, 1);
});

test('a custom group with the same id but a different definition blocks plans that use it', () => {
  const groups = (name) => ({ op: 'setting', key: 'tracking', value: { groups: ['grp_shared'], custom: [{ id: 'grp_shared', name }] } });
  const db = core.applyOps(core.emptyDb(), base.concat(groups('Personal')), 'test').db;
  const source = core.applyOps(db, [groups('Business'),
    { op: 'upsert', c: 'subscriptions', id: 'sub_grouped', set: { providerId: 'prov_sample', name: 'Grouped', status: 'active', groupId: 'grp_shared' } }], 'test').db;
  const out = core.mergeOps(db, source);
  assert.equal(out.blocked, true);
  assert.deepEqual(out.ops, []);
  assert.deepEqual(out.conflicts, [{ collection: 'groups', id: 'grp_shared', fields: ['name'], dependents: 1 }]);
  // The same definition, or a differing group no incoming plan uses, does not block.
  assert.equal(core.mergeOps(db, core.applyOps(db, [source.subscriptions.at(-1)].map((r) => ({ op: 'upsert', c: 'subscriptions', id: r.id, set: { ...r, id: undefined, _meta: undefined } })), 'test').db).blocked, false);
  assert.equal(core.mergeOps(db, core.applyOps(db, [groups('Business')], 'test').db).blocked, false);
});

test('records citing a clashing evidence item count as dependents; missing metadata on either side is reported', () => {
  const ev = { op: 'upsert', c: 'evidence', id: 'ev_sample', set: { type: 'manual', note: 'here' } };
  const db = core.applyOps(core.emptyDb(), base.concat(ev), 'test').db;
  const source = core.applyOps(db, [{ ...ev, set: { note: 'other' } }], 'test').db;
  source.providers[0]._meta.sources = ['ev_sample'];
  source.emails[0]._meta.sources = ['ev_sample'];
  const x = core.mergeOps(db, source).conflicts.find((c) => c.id === 'ev_sample');
  assert.equal(x.dependents, 2);
  const bare = structuredClone(db);
  delete bare.providers[0]._meta;
  const out = core.mergeOps(db, bare);
  assert.deepEqual(out.conflicts, [{ collection: 'providers', id: 'prov_sample', fields: ['_meta'], dependents: 1 }]);
  assert.equal(out.blocked, false);
});

test('CLI add-missing stops on a conflicting id without writing; dry run explains it', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-test-import-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ensureWorkspace(dir);
  applyAndWrite(dir, base, 'cli', 0);
  const before = readDb(dir).db, file = path.join(dir, 'example-export.json');
  fs.writeFileSync(file, core.serialize(exportOf(before, 'paymentMethods')));
  const dry = cli(dir, 'import', file, '--dry');
  assert.equal(dry.blocked, true);
  assert.equal(dry.ok, false);
  assert.deepEqual(dry.conflicts.map(({ collection, id, dependents }) => [collection, id, dependents]), [['paymentMethods', 'pm_sample', 2]]);
  const run = spawnSync(process.execPath, ['bin/stacktally.js', 'import', file, '--data', dir],
    { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: 'en' } });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /pm_sample already exists here with different label/);
  assert.match(run.stderr, /2 records in the file point to it/);
  assert.match(run.stderr, /Nothing was imported/);
  assert.deepEqual(readDb(dir).db, before);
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
