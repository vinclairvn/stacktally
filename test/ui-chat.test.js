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
const { applyEvent, chatBlocked, chatSource, logHtml, noteHtml } = await import('../ui/chat.js');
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

test('an account with 8% left can still chat; with nothing left, or when Codex says no, it cannot', () => {
  S.usage.sources = [{ id: 's', accountId: 'acct_1', adapter: 'codex', on: true, code: 'duplicate' }];
  const acts = (value, allowed) => {
    S.usage.live = [{ accountId: 'acct_1', source: 'codex', observedAt: new Date().toISOString(), allowed, windows: [{ key: 'week', unit: 'percent', minutes: 10080, value, resetsAt: new Date(Date.now() + 864e5).toISOString() }] }];
    return accountActs(usageRows().find(r => r.a.id === 'acct_1'));
  };
  assert.match(acts(92, true), /data-act="chat"/);
  assert.equal(acts(100, true), '');
  assert.equal(acts(92, false), '');
  S.usage.live = [];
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
