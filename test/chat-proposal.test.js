// A change the chat assistant proposes (core.chatChangeBlock, core.chatProposal): codes to records, only add and edit, only editable fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import { translator } from '../src/i18n/cli.js';

const NOW = Date.parse('2026-12-16T05:00:00Z');
function workspace() {
  const db = core.emptyDb();
  db.settings.reportCurrency = 'USD';
  db.providers.push({ id: 'prov_openai', name: 'OpenAI', kind: 'ai' }, { id: 'prov_cf', name: 'Cloudflare', kind: 'registrar' });
  db.emails.push({ id: 'em_1', address: 'person@mail.example' });
  db.accounts.push({ id: 'acct_1', providerId: 'prov_openai', platform: 'chatgpt', loginEmailId: 'em_1', status: 'active' });
  db.paymentMethods.push({ id: 'pm_1', label: 'Travel card', last4: '4242', status: 'active' });
  db.subscriptions.push({ id: 'sub_1', providerId: 'prov_openai', accountId: 'acct_1', name: 'ChatGPT Pro', status: 'active',
    price: { amount: 200, currency: 'USD' }, cycle: 'monthly', nextRenewalAt: '2026-12-20', paymentMethodId: 'pm_1', notes: 'old note' });
  db.domains.push({ id: 'dom_1', name: 'example.com', registrarId: 'prov_cf', status: 'active' });
  return db;
}
function shared(db) { return core.chatShare(db, NOW, 'en', translator('en')); }
const code = (refs, c, id) => Object.keys(refs).find(k => refs[k].c === c && refs[k].id === id);

test('every row the assistant reads ends with a code, and the codes lead back to the records', () => {
  const db = workspace(), { text, refs } = shared(db);
  for (const [c, id] of [['subscriptions', 'sub_1'], ['domains', 'dom_1'], ['paymentMethods', 'pm_1'], ['accounts', 'acct_1'], ['providers', 'prov_openai']]) {
    const k = code(refs, c, id);
    assert.ok(k, c);
    assert.match(text, new RegExp('\\[' + k + '\\]'));
  }
  assert.equal(core.chatContext(db, NOW, 'en', translator('en')), text);
  assert.doesNotMatch(text, /\b(acct|sub|pm|dom|prov|em)_\w/);
});

test('an edit by code becomes one upsert, with each field shown before and after', () => {
  const db = workspace(), { refs } = shared(db);
  const p = core.chatProposal(db, refs, { summary: 'New price', changes: [{ ref: code(refs, 'subscriptions', 'sub_1'), set: { price: { amount: 250, currency: 'USD' }, notes: null, paymentMethodId: code(refs, 'paymentMethods', 'pm_1') } }] }, NOW);
  assert.equal(p.ok, true);
  assert.deepEqual(p.ops.map(o => [o.c, o.id]), [['evidence', 'ev_chat'], ['subscriptions', 'sub_1']]);
  assert.deepEqual(p.ops[1].set, { price: { amount: 250, currency: 'USD' }, paymentMethodId: 'pm_1' });
  assert.deepEqual(p.ops[1].unset, ['notes']);
  assert.deepEqual(p.items[0].rows.map(r => [r.field, r.before, r.after]), [['price', { amount: 200, currency: 'USD' }, { amount: 250, currency: 'USD' }], ['notes', 'old note', null]],
    'a field set to what it already is is not shown');
  const after = core.applyOps(db, p.ops, 'ui', NOW).db;
  assert.equal(after.subscriptions[0].price.amount, 250);
  assert.equal(after.evidence.find(e => e.id === 'ev_chat').type, 'chat');
  // Undo (worked out from the records before the write, as the UI does) puts the plan back as it was.
  const back = core.applyOps(after, core.invertOps(db, p.ops.slice(1)), 'ui', NOW).db;
  assert.deepEqual(back.subscriptions[0].price, { amount: 200, currency: 'USD' });
  assert.equal(back.subscriptions[0].notes, 'old note');
});

test('new records get fresh ids, and a later change can point to one made earlier in the block', () => {
  const db = workspace(), { refs } = shared(db), openai = code(refs, 'providers', 'prov_openai');
  const p = core.chatProposal(db, refs, { changes: [
    { new: 'accounts', as: 'n1', set: { providerId: openai, handle: 'Second Login', status: 'active' } },
    { new: 'subscriptions', set: { providerId: openai, accountId: 'n1', name: 'ChatGPT Pro', status: 'active', price: { amount: 20, currency: 'USD' }, nextRenewalAt: '2027-01-05' } },
  ] }, NOW);
  assert.equal(p.ok, true, JSON.stringify(p));
  const [acct, sub] = p.ops.slice(1);
  assert.equal(acct.id, 'acct_second_login');
  assert.equal(sub.id, 'sub_chatgpt_pro', 'the id does not clash with sub_1');
  assert.equal(sub.set.accountId, 'acct_second_login');
  assert.equal(p.items.every(i => i.isNew), true);
  assert.equal(core.chatProposal(workspace(), refs, { changes: [{ new: 'subscriptions', set: { providerId: openai, name: 'ChatGPT Pro', status: 'active' } }, { new: 'subscriptions', set: { providerId: openai, name: 'ChatGPT Pro', status: 'active' } }] }, NOW).ops[2].id, 'sub_chatgpt_pro_2');
});

test('the chat cannot delete, touch settings, reach a field or a kind of record outside the list, or save a secret', () => {
  const db = workspace(), { refs } = shared(db), p1 = code(refs, 'subscriptions', 'sub_1'), a1 = code(refs, 'accounts', 'acct_1');
  const cases = [
    [{ changes: [{ ref: p1, op: 'delete', set: {} }] }, 'bad_change'],
    [{ changes: [{ ref: p1, delete: true }] }, 'bad_change'],
    [{ op: 'setting', changes: [{ ref: p1, set: { name: 'x' } }] }, 'bad_block'],
    [{ changes: [{ ref: 'p99', set: { name: 'x' } }] }, 'unknown_ref'],
    [{ changes: [{ ref: 'sub_1', set: { name: 'x' } }] }, 'unknown_ref'],
    [{ changes: [{ ref: p1, set: { accountId: p1 } }] }, 'unknown_ref'],
    [{ changes: [{ ref: p1, set: { password: 'x' } }] }, 'not_allowed'],
    [{ changes: [{ ref: a1, set: { loginEmailId: 'em_1' } }] }, 'not_allowed'],
    [{ changes: [{ ref: p1, set: { _meta: {} } }] }, 'not_allowed'],
    [{ changes: [{ new: 'emails', set: { address: 'a@b.example' } }] }, 'not_allowed'],
    [{ changes: [{ new: 'audit', set: { op: 'x' } }] }, 'not_allowed'],
    [{ changes: [{ ref: p1, set: { nextRenewalAt: '20/12/2026' } }] }, 'bad_value'],
    [{ changes: [{ ref: p1, set: { price: { amount: '25', currency: 'USD' } } }] }, 'bad_value'],
    [{ changes: [{ ref: p1, set: { status: 'deleted' } }] }, 'bad_value'],
    [{ changes: [{ new: 'domains', set: { name: null } }] }, 'bad_value'],
    [{ changes: Array.from({ length: 21 }, () => ({ ref: p1, set: { name: 'x' } })) }, 'too_many'],
    [{ changes: [{ ref: p1, set: { name: 'ChatGPT Pro' } }] }, 'nothing'],
    [{ changes: [{ ref: p1, set: { notes: 'card 4111 1111 1111 1111' } }] }, 'invalid'],
    [{ changes: [{ new: 'subscriptions', set: { name: 'No provider', status: 'active' } }] }, 'invalid'],
    [{ error: 'bad_block' }, 'bad_block'],
    [[], 'bad_block'],
  ];
  for (const [block, want] of cases) assert.equal(core.chatProposal(db, refs, block, NOW).code, want, JSON.stringify(block).slice(0, 80));
  assert.deepEqual(db, workspace(), 'nothing was written to the workspace');
});

test('a code from an old share that points to a record now gone is refused', () => {
  const db = workspace(), { refs } = shared(db);
  db.domains = [];
  assert.equal(core.chatProposal(db, refs, { changes: [{ ref: code(refs, 'domains', 'dom_1'), set: { autoRenew: true } }] }, NOW).code, 'unknown_ref');
});

test('the block is cut out of the answer, also while it is still arriving', () => {
  assert.deepEqual(core.chatChangeBlock('Plain answer.'), { text: 'Plain answer.', block: undefined });
  assert.deepEqual(core.chatChangeBlock('I propose this.\n<stacktally-change>{"changes":'), { text: 'I propose this.', block: undefined, partial: true });
  assert.deepEqual(core.chatChangeBlock('Ok.\n<stacktally-change>\n```json\n{"changes":[]}\n```\n</stacktally-change>').block, { changes: [] });
  assert.deepEqual(core.chatChangeBlock('Ok. <stacktally-change>{not json</stacktally-change>'), { text: 'Ok.', block: { error: 'bad_block' } });
});

test('the guide names only fields the chat may set', () => {
  const guide = core.chatGuide();
  assert.match(guide, /subscriptions \(plan, codes p1/);
  assert.match(guide, /status \(active\|trial\|canceling/);
  assert.doesNotMatch(guide, /loginEmailId|recoveryEmailId|projectIds|_meta|emails \(/);
});
