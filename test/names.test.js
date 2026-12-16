// One way of naming accounts and plans, and one chip for what happens on which day.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, documentElement: { dataset: {} }, querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { S } = await import('../ui/state.js');
const { label } = await import('../ui/lib/records.js');
const { renewChip, planChip } = await import('../ui/lib/chips.js');
const { recordsIn } = await import('../ui/chat.js');

const db = () => ({ ...core.emptyDb(),
  providers: [{ id: 'prov_a', name: 'Anthropic (Claude)' }, { id: 'prov_m', name: 'Mistral (Le Chat)' }, { id: 'prov_n', name: 'Namecheap' }],
  emails: [{ id: 'em_1', address: 'work@one.example' }, { id: 'em_2', address: 'home@one.example' }, { id: 'em_3', address: 'home@two.example' }],
  accounts: [
    { id: 'acct_named', platform: 'claude', providerId: 'prov_a', handle: 'Studio', loginEmailId: 'em_1', status: 'active' },
    { id: 'acct_plain', platform: 'chatgpt', loginEmailId: 'em_1', status: 'active' },
    { id: 'acct_same1', platform: 'claude', providerId: 'prov_a', handle: 'me', loginEmailId: 'em_2', status: 'active' },
    { id: 'acct_same2', providerId: 'prov_m', handle: 'me', loginEmailId: 'em_3', status: 'active' },
    { id: 'acct_reg', platform: 'namecheap', providerId: 'prov_n', handle: 'me', loginEmailId: 'em_1', status: 'active' }],
  subscriptions: [
    { id: 'sub_named', name: 'Claude Max 5x \u2014 work', category: 'ai', accountId: 'acct_named', providerId: 'prov_a', plan: 'Max', tier: 'Max 5x', status: 'active' },
    { id: 'sub_plain', name: 'ChatGPT Plus \u2014 work', category: 'ai', accountId: 'acct_plain', status: 'active' },
    { id: 'sub_same', name: 'Claude', category: 'ai', accountId: 'acct_same1', providerId: 'prov_a', plan: 'Claude Pro', status: 'active' },
    { id: 'sub_mistral', name: 'Mistral Pro', category: 'ai', accountId: 'acct_same2', providerId: 'prov_m', plan: 'Pro', status: 'active' },
    { id: 'sub_music', name: 'DistroKid', category: 'saas', plan: 'Musician', status: 'active' },
    { id: 'sub_reg', name: 'Domain fees', category: 'domain', accountId: 'acct_reg', status: 'active' }] });
const who = id => { const d = db(), w = core.planWho(d, d.subscriptions.find(s => s.id === id)); return [w.name, w.plan, w.email]; };

test('an AI plan goes by its account, then which AI and plan, then the login', () => {
  assert.deepEqual(who('sub_named'), ['work', 'Claude Max 5x', 'work@one.example'], 'the name typed for the account does not replace its login');
  assert.deepEqual(who('sub_plain'), ['work', 'ChatGPT Plus', 'work@one.example'], 'the same person has the same name on another service; the login is not said twice');
  assert.deepEqual(who('sub_same'), ['home@one.example', 'Claude Pro', 'home@one.example'], 'two logins that start the same: the whole login');
  assert.deepEqual(who('sub_mistral'), ['home@two.example', 'Mistral Pro', 'home@two.example']);
});
test('any other plan keeps its own name', () => {
  assert.deepEqual(who('sub_music'), ['DistroKid', '', '']);
  assert.deepEqual(who('sub_reg'), ['Domain fees', '', 'work@one.example']);
});
test('on one line the plan and its account say the same name', () => {
  S.db = db(); S._ix = null;
  assert.equal(label('subscriptions', S.db.subscriptions[0]), 'work \u00b7 Claude Max 5x');
  assert.equal(label('accounts', S.db.accounts[0]), 'work \u00b7 Claude');
  assert.equal(label('accounts', S.db.accounts[4]), 'me \u00b7 Namecheap', 'a registrar account keeps its handle');
  assert.equal(label('subscriptions', S.db.subscriptions[4]), 'DistroKid');
});
test('an answer of the assistant is matched by the new name, the stored one, or a part only one plan has', () => {
  S.db = db(); S._ix = null;
  const ids = text => recordsIn(text).map(x => x.rec.id);
  assert.deepEqual(ids('work \u00b7 Claude Max 5x renews first'), ['sub_named']);
  assert.deepEqual(ids('Claude Max 5x \u2014 work renews first'), ['sub_named']);
  assert.deepEqual(ids('Claude Max 5x renews first, then DistroKid'), ['sub_named', 'sub_music']);
});
test('the chip says what happens and when', () => {
  const text = html => html.replace(/<[^>]+>/g, ''), tone = html => /class="chip ?(\w*)/.exec(html)[1];
  const at = n => Date.now() + n * core.DAY;
  assert.match(text(renewChip(at(1), 'charge')), /^Renews \w{3} \w{3} \d+ \u00b7 Tomorrow$/); assert.equal(tone(renewChip(at(1), 'charge')), 'amber');
  assert.match(text(renewChip(at(1), "charge", true)), /^Renews \w{3} \d+$/, 'narrow: no weekday');
  assert.doesNotMatch(text(renewChip(at(23), 'charge')), /\u00b7/); assert.equal(tone(renewChip(at(23), 'charge')), '');
  assert.equal(text(renewChip(at(-2), 'overdue')), '2 days overdue'); assert.equal(tone(renewChip(at(-2), 'overdue')), 'red');
  assert.match(text(planChip({ status: 'canceling', cancelsAt: new Date(at(10)).toISOString() })), /^Ends /);
  assert.equal(planChip({ status: 'active' }), '', 'no date: no chip');
  assert.equal(planChip({ status: 'canceled', nextRenewalAt: new Date(at(5)).toISOString() }), '');
});
