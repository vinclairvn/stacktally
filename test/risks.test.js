// Concentration risks and time-zone configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

const T = (s) => core.parseT(s);
const NOW = T('2026-12-07');
function base() {
  return core.applyOps(core.emptyDb(), [
    { op: 'setting', key: 'fx', value: [{ date: '2026-12-01', USD_VND: 26000 }] },
    { op: 'upsert', c: 'providers', id: 'prov_reg', set: { name: 'Registrar X', kind: 'registrar' } },
    { op: 'upsert', c: 'providers', id: 'prov_saas', set: { name: 'SaaS', kind: 'saas' } },
    { op: 'upsert', c: 'emails', id: 'em_a', set: { address: 'a@example.com', twoFA: 'off' } },
    { op: 'upsert', c: 'emails', id: 'em_b', set: { address: 'b@example.com', twoFA: 'on' } },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_1', set: { label: 'Card 0001', network: 'visa', last4: '0001', expMonth: 1, expYear: 2027 } },
    { op: 'upsert', c: 'paymentMethods', id: 'pm_2', set: { label: 'Card 0002', network: 'visa', last4: '0002', expMonth: 12, expYear: 2030 } },
  ], 't').db;
}
const kinds = (r) => r.map((x) => x.kind + ':' + x.level).sort();

test('one email that logs into many accounts is red without 2FA and only info with 2FA', () => {
  const ops = [];
  for (let i = 0; i < 5; i++) ops.push({ op: 'upsert', c: 'accounts', id: 'acct_a' + i, set: { providerId: 'prov_saas', handle: 'a' + i, loginEmailId: 'em_a' } });
  for (let i = 0; i < 5; i++) ops.push({ op: 'upsert', c: 'accounts', id: 'acct_b' + i, set: { providerId: 'prov_saas', handle: 'b' + i, loginEmailId: 'em_b' } });
  for (let i = 0; i < 4; i++) ops.push({ op: 'upsert', c: 'accounts', id: 'acct_c' + i, set: { providerId: 'prov_saas', handle: 'c' + i } });
  const r = core.concentrationRisks(core.applyOps(base(), ops, 't').db, NOW, { backupsOutsideData: true });
  assert.equal(JSON.stringify(kinds(r)), JSON.stringify(['email_hub:info', 'email_hub:red']));
  assert.equal(r[0].level, 'red'); // red sorts first
});

test('recovery email equal to the login email is flagged', () => {
  const db = core.applyOps(base(), [{ op: 'upsert', c: 'accounts', id: 'acct_x', set: { providerId: 'prov_saas', handle: 'x', loginEmailId: 'em_a', recoveryEmailId: 'em_a' } }], 't').db;
  assert.ok(core.concentrationRisks(db, NOW, { backupsOutsideData: true }).some((x) => x.kind === 'self_recovery' && x.n === 1));
});

test('one card paying most recurring cost is amber, red when it expires within 90 days', () => {
  const ops = [];
  for (let i = 0; i < 3; i++) ops.push({ op: 'upsert', c: 'subscriptions', id: 'sub_' + i, set: { providerId: 'prov_saas', name: 'S' + i, status: 'active', cycle: 'monthly', price: { amount: 10, currency: 'USD' }, paymentMethodId: 'pm_1' } });
  ops.push({ op: 'upsert', c: 'subscriptions', id: 'sub_other', set: { providerId: 'prov_saas', name: 'O', status: 'active', cycle: 'monthly', price: { amount: 5, currency: 'USD' }, paymentMethodId: 'pm_2' } });
  const db = core.applyOps(base(), ops, 't').db;
  const r = core.concentrationRisks(db, NOW, { backupsOutsideData: true }).find((x) => x.kind === 'card_hub');
  assert.equal(r.pm.id, 'pm_1'); assert.equal(r.n, 3); assert.equal(r.level, 'red'); // card 01/2027 ends in < 90 days
  assert.ok(r.share > 0.8 && r.share < 0.9);
  const later = core.concentrationRisks(db, T('2025-06-01'), { backupsOutsideData: true }).find((x) => x.kind === 'card_hub');
  assert.equal(later.level, 'amber');
});

test('one registrar login holding many live domains is flagged; closed domains do not count', () => {
  const ops = [{ op: 'upsert', c: 'accounts', id: 'acct_reg', set: { providerId: 'prov_reg', handle: 'me' } }];
  for (let i = 0; i < 10; i++) ops.push({ op: 'upsert', c: 'domains', id: 'dom_' + i, set: { name: 'd' + i + '.com', registrarId: 'prov_reg', registrarAccountId: 'acct_reg', status: i === 9 ? 'closed' : 'active' } });
  let db = core.applyOps(base(), ops, 't').db;
  assert.equal(core.concentrationRisks(db, NOW, { backupsOutsideData: true }).some((x) => x.kind === 'registrar_hub'), false); // 9 live
  db = core.applyOps(db, [{ op: 'upsert', c: 'domains', id: 'dom_9', set: { status: 'active' } }], 't').db;
  const r = core.concentrationRisks(db, NOW, { backupsOutsideData: true }).find((x) => x.kind === 'registrar_hub');
  assert.equal(r.n, 10); assert.equal(r.accountId, 'acct_reg');
});

test('workspace facts: a secrets file next to the data is red; backups only beside the data is amber', () => {
  const r = core.concentrationRisks(base(), NOW, { hasEnvFile: true, backupsOutsideData: false });
  assert.equal(JSON.stringify(kinds(r)), JSON.stringify(['backup_one_place:amber', 'secrets_with_data:red']));
  assert.equal(core.concentrationRisks(base(), NOW, {}).some((x) => x.kind === 'secrets_with_data'), false);
});

test('time zone follows settings through configure, default +07:00', () => {
  try {
    assert.equal(core.tzStr(), '+07:00');
    core.configure({ tzOffsetMin: -300 });
    assert.equal(core.tzStr(), '-05:00');
    assert.equal(core.isoVN(T('2026-12-07')).slice(0, 19), '2026-12-07T00:00:00'); // date-only strings are local midnight
    assert.equal(core.isoVN(Date.parse('2026-12-07T03:00:00Z')).slice(0, 16), '2026-12-06T22:00');
  } finally { core.configure({ tzOffsetMin: 420 }); }
});
