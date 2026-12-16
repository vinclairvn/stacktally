// What the chat assistant reads (core.chatContext): the workspace as plain text, with nothing that identifies a login or a full number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import { translator } from '../src/i18n/cli.js';

const NOW = Date.parse('2026-12-16T05:00:00Z');
function workspace() {
  const db = core.emptyDb();
  db.settings.reportCurrency = 'USD';
  db.providers.push({ id: 'prov_openai', name: 'OpenAI (ChatGPT)', kind: 'ai' }, { id: 'prov_cf', name: 'Cloudflare', kind: 'registrar' });
  db.emails.push({ id: 'em_1', address: 'secret.person@mail.example' });
  db.accounts.push({ id: 'acct_1', providerId: 'prov_openai', platform: 'chatgpt', loginEmailId: 'em_1' });
  db.paymentMethods.push({ id: 'pm_1', label: 'Travel card', last4: '4242', status: 'active', expMonth: 3, expYear: 2028 });
  db.subscriptions.push({ id: 'sub_1', providerId: 'prov_openai', accountId: 'acct_1', name: 'ChatGPT Pro acct_9 1234567890123456', status: 'active', tier: 'Pro',
    price: { amount: 200, currency: 'USD' }, cycle: 'monthly', nextRenewalAt: '2026-12-20T00:00:00Z', paymentMethodId: 'pm_1', category: 'ai' });
  db.domains.push({ id: 'dom_1', name: 'example.com', registrarId: 'prov_cf', expiresAt: '2027-02-01T00:00:00Z', renewalPrice: { amount: 10.44, currency: 'USD' }, autoRenew: true, status: 'active' });
  db.usageObs.push({ id: 'uo_1', accountId: 'acct_1', observedAt: '2026-12-16T04:00:00Z', source: 'codex', windows: [{ key: 'week', unit: 'percent', minutes: 10080, value: 40, resetsAt: '2026-12-20T00:00:00Z' }] });
  return db;
}

test('the chat context lists plans, domains, cards and quota without an address, a record id or a long number', () => {
  for (const lang of ['en', 'vi']) {
    const text = core.chatContext(workspace(), NOW, lang, translator(lang));
    assert.doesNotMatch(text, /@|mail\.example/, 'no login address: an account is named by the part before the @, as on screen');
    assert.match(text, /- secret\.person \| /);
    assert.doesNotMatch(text, /\b(acct|sub|pm|dom|prov|em|uo)_\w/, 'no record id');
    assert.doesNotMatch(text, /\d{5,}/, 'no long number');
    assert.match(text, /ChatGPT Pro/);
    assert.match(text, /Travel card •4242/);
    assert.match(text, /example\.com/);
    assert.match(text, /OpenAI \(ChatGPT\) \| ChatGPT Pro \| /, 'the quota row names the provider and the plan');
    assert.match(text, /\b40%/);
  }
});

test('a long list is cut with a line that says how many were left out', () => {
  const db = workspace();
  for (let i = 0; i < 12; i++) db.domains.push({ id: 'dom_x' + i, name: 'site' + i + '.example', status: 'active' });
  const text = core.chatContext(db, NOW, 'en', translator('en'), 5);
  assert.equal((text.match(/\.example \|/g) || []).length + (text.match(/example\.com \|/g) || []).length, 5);
  assert.match(text, /8 more not listed/);
});

test('the money line uses the same numbers as the month forecast', () => {
  const db = workspace(), f = core.forecastMonth(db, 2026, 12, NOW);
  const text = core.chatContext(db, NOW, 'en', translator('en'));
  assert.match(text, new RegExp('expected in total ' + f.total.toFixed(2).replace('.', '\\.') + ' USD'));
});

test('accounts of one name are numbered only when they are at the same provider', () => {
  const db = workspace(), text = () => core.chatContext(db, NOW, 'en', translator('en'));
  db.emails.push({ id: 'em_2', address: 'secret.person@other.example' });
  db.accounts.push({ id: 'acct_2', providerId: 'prov_cf', platform: 'cloudflare', loginEmailId: 'em_1' });
  assert.match(text(), /- secret\.person · ChatGPT Pro \| /);
  assert.doesNotMatch(text(), /#\d/);
  db.accounts.push({ id: 'acct_3', providerId: 'prov_openai', platform: 'chatgpt', loginEmailId: 'em_2' });
  db.usageObs.push({ ...db.usageObs[0], id: 'uo_3', accountId: 'acct_3' });
  assert.match(text(), /- secret\.person #1 · ChatGPT Pro \| /);
  assert.match(text(), /- secret\.person #2 \| OpenAI/);
});

test('a plan that is being cancelled is said to end, not to be charged', () => {
  const db = workspace();
  db.subscriptions[0].status = 'canceling';
  const line = core.chatContext(db, NOW, 'en', translator('en')).split('\n').find(l => / \| canceling \| /.test(l));
  assert.match(line, /plan ends 2026-12-20/);
  assert.doesNotMatch(line, /next /);
});
