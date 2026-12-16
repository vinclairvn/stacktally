import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const element = () => ({ addEventListener: noop, focus: noop, appendChild: noop, remove: noop, style: {}, dataset: {}, setAttribute: noop, querySelector: () => null, querySelectorAll: () => [] });
globalThis.document = { ...element(), documentElement: element(), getElementById: element, createElement: element, body: element() };
globalThis.window = { addEventListener: noop, dispatchEvent: noop, scrollTo: noop };
globalThis.localStorage = { getItem: () => null, setItem: noop };
const { S } = await import('../ui/state.js');
const { applyEvent, chatAccounts, chatBlocked, chatSource, logHtml, noteHtml, recordsIn, whoHtml } = await import('../ui/chat.js');
const { accountActs, usageRows } = await import('../ui/lib/rail.js');
const { setLang } = await import('../ui/lib/i18n.js');

const convo = () => ({ accountId: 'acct_1', id: 'k', models: [], seq: 0, turns: [], busy: true, over: null, error: null, share: null, shared: false, files: 0 });
test.beforeEach(() => {
  const db = core.emptyDb();
  db.providers.push({ id: 'prov_openai', name: 'OpenAI', kind: 'ai' });
  db.accounts.push({ id: 'acct_1', platform: 'chatgpt', providerId: 'prov_openai', handle: 'work' });
  Object.assign(S, { db, _ix: null, usage: { tools: [], unsure: [], sources: [] } });
  setLang('en');
});

test('a reconnect that repeats events changes neither the text nor the state', () => {
  const c = convo(), events = [{ seq: 1, type: 'user', text: 'Hi' }, { seq: 2, type: 'text', text: 'Hel' }, { seq: 3, type: 'text', text: 'lo' },
    { seq: 4, type: 'end', status: 'completed', tokens: { input: 100, cached: 60, output: 10, reasoning: 4, total: 110 } }];
  for (const e of [...events.slice(0, 3), ...events, ...events]) applyEvent(c, e);
  assert.deepEqual([c.turns.length, c.turns[0].answer, c.busy], [1, 'Hello', false]);
  assert.match(logHtml(c), /110 tokens: 100 in \(60 from cache\), 10 out/);
});

test('answers and shared data are shown as text, never as markup', () => {
  const c = convo(), bad = '<img src=x onerror=alert(1)>';
  applyEvent(c, { seq: 1, type: 'user', text: bad });
  applyEvent(c, { seq: 2, type: 'text', text: bad });
  c.share = { text: bad, digest: 'x' }; c.preview = true;
  assert.doesNotMatch(logHtml(c) + noteHtml(c), /<img/);
});

test('each way a turn can end says something different, in both languages', () => {
  for (const lang of ['en', 'vi']) {
    setLang(lang);
    const seen = new Set();
    for (const end of [{ status: 'interrupted' }, { status: 'lost' }, { status: 'refused', code: 'identity_changed' }, { status: 'failed', code: 'limit_reached' }, { status: 'failed', code: null }]) {
      const c = convo();
      applyEvent(c, { seq: 1, type: 'user', text: 'q' });
      applyEvent(c, { seq: 2, type: 'end', ...end });
      const text = /chat-s[^>]*>([^<]+)/.exec(logHtml(c))[1];
      assert.doesNotMatch(text, /chat\.|ai\.|\{/);
      seen.add(text);
    }
    assert.equal(seen.size, 5);
  }
});

test('an account with 8% left can still chat; with nothing left, or when Codex says no, it cannot; no row carries its own Chat button', () => {
  S.usage.sources = [{ id: 's', accountId: 'acct_1', adapter: 'codex', on: true, code: 'duplicate' }];
  const can = (value, allowed) => {
    S.usage.live = [{ accountId: 'acct_1', source: 'codex', observedAt: new Date().toISOString(), allowed, windows: [{ key: 'week', unit: 'percent', minutes: 10080, value, resetsAt: new Date(Date.now() + 864e5).toISOString() }] }];
    assert.doesNotMatch(accountActs(usageRows().find(r => r.a.id === 'acct_1')), /data-act="chat"/);
    return chatAccounts().map(x => [x.row.a.id, x.left]);
  };
  assert.deepEqual(can(92, true), [['acct_1', 8]]);
  assert.deepEqual(can(100, true), []);
  assert.deepEqual(can(92, false), []);
  S.usage.live = [];
});

test('the chat runs on the account with the most quota left, and says why when none can', () => {
  S.db.accounts.push({ id: 'acct_2', platform: 'chatgpt', providerId: 'prov_openai', handle: 'home' });
  const obs = (accountId, value) => ({ accountId, source: 'codex', observedAt: new Date().toISOString(), windows: [{ key: '5h', unit: 'percent', minutes: 300, value, resetsAt: new Date(Date.now() + 36e5).toISOString() }] });
  S.usage.sources = [{ id: 's1', accountId: 'acct_1', adapter: 'codex', on: true, code: 'newer' }, { id: 's2', accountId: 'acct_2', adapter: 'codex', on: true, code: 'newer' }];
  S.usage.live = [obs('acct_1', 70), obs('acct_2', 20)];
  assert.deepEqual(chatAccounts().map(x => x.source.id), ['s2', 's1']);
  const c = { source: 's2', accountId: 'acct_2', picking: true, id: 'k' };
  assert.match(whoHtml(c), /80% left/);
  assert.match(whoHtml(c), /data-chat="use" data-v="s1"/, 'the other account can be picked');
  S.usage.live = [obs('acct_1', 100), obs('acct_2', 100)];
  assert.deepEqual(chatAccounts(), []);
  assert.match(whoHtml({ source: null, accountId: null, id: null }), /out of quota\. Works again/, 'linked but all used up: says so, and when');
  S.usage.sources = []; S.usage.live = [];
  assert.match(whoHtml({ source: null, accountId: null, id: null }), /link Codex/);
  assert.match(whoHtml({ source: null, accountId: null, id: null }), /data-chat="connect"/);
});

test('plans and domains named in an answer become at most three record chips, the longer name winning', () => {
  S.db.subscriptions.push({ id: 'sub_a', name: 'ChatGPT Pro', status: 'active', providerId: 'prov_openai' }, { id: 'sub_b', name: 'ChatGPT', status: 'active', providerId: 'prov_openai' }, { id: 'sub_c', name: 'Old', status: 'canceled', providerId: 'prov_openai' });
  S.db.domains.push({ id: 'dom_a', name: 'example.com' }, { id: 'dom_b', name: 'other.net' }, { id: 'dom_c', name: 'third.org' });
  const ids = text => recordsIn(text).map(x => x.rec.id);
  assert.deepEqual(ids('Cancel ChatGPT Pro; example.com renews soon.'), ['sub_a', 'dom_a']);
  assert.deepEqual(ids('example.com, other.net, third.org and ChatGPT'), ['dom_a', 'dom_b', 'dom_c']);
  assert.deepEqual(ids('nothing here'), []);
});

test('the note says what the AI reads, and that nothing goes when data is off', () => {
  const c = { accountId: 'acct_1', noData: false, preview: false };
  assert.match(noteHtml(c), /reads your plans/);
  assert.match(noteHtml(c), /data-chat="see"/);
  c.noData = true;
  assert.match(noteHtml(c), /goes alone/);
  assert.doesNotMatch(noteHtml(c), /data-chat="see"/);
});

test('Chat is offered only on an account with an active Codex link, and says why not elsewhere', () => {
  const row = { a: S.db.accounts[0], u: { state: 'ready' } }, link = { id: 's', accountId: 'acct_1', adapter: 'codex', on: true, code: 'newer' };
  assert.equal(chatSource('acct_1'), null);
  assert.match(chatBlocked(row), /Connect Codex/);
  S.usage.sources = [link];
  assert.equal(chatSource('acct_1'), link);
  assert.equal(chatBlocked(row), '');
  assert.match(chatBlocked({ ...row, u: { state: 'limit' } }), /No quota/);
  S.usage.sources = [{ ...link, on: false }];
  assert.equal(chatSource('acct_1'), null);
  assert.match(chatBlocked(row), /paused/);
  S.usage.sources = [{ ...link, adapter: 'claude-code' }];
  assert.equal(chatSource('acct_1'), null);
  assert.match(chatBlocked(row), /Anthropic/);
});
