// The shared pieces of the interface: the card picture, the question before a delete, the quota states and the paid button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const element = () => ({ addEventListener: noop, focus: noop, appendChild: noop, append: noop, remove: noop, close: noop, showModal: noop, style: {}, dataset: {},
  classList: { add: noop, remove: noop }, setAttribute: noop, querySelector: element, querySelectorAll: () => [] });
let opened;
globalThis.document = { ...element(), documentElement: element(), getElementById: element, createElement: () => (opened = element()), body: element(), activeElement: null };
globalThis.window = { addEventListener: noop, dispatchEvent: noop, scrollTo: noop };
globalThis.localStorage = { getItem: () => null, setItem: noop };
const { S } = await import('../ui/state.js');
const { vAI } = await import('../ui/views/ai.js');
const { railBlocks } = await import('../ui/lib/rail.js');
const { cardFace, keepLast4 } = await import('../ui/lib/cardface.js');
const { ask } = await import('../ui/lib/dom.js');
const { paidBtn } = await import('../ui/lib/chips.js');
const { setLang } = await import('../ui/lib/i18n.js');

const hour = 3600000, time = h => new Date(Date.now() + h * hour).toISOString();
// One linked Codex account with one weekly reading: how much is used, how old the reading is, when the week resets.
function page(used, age, reset = 48) {
  const db = core.emptyDb();
  db.providers.push({ id: 'prov_openai', name: 'OpenAI', kind: 'ai' });
  db.accounts.push({ id: 'acct_work', platform: 'chatgpt', providerId: 'prov_openai', handle: 'work' });
  if (used != null) db.usageObs.push({ id: 'uo_work', accountId: 'acct_work', observedAt: time(-age), source: 'codex',
    windows: [{ key: 'week', value: used, unit: 'percent', resetsAt: time(reset), minutes: 10080 }] });
  Object.assign(S, { db, base: db, baseRev: 0, _ix: null, pending: [], view: 'ai', mode: 'rw', setupChecked: true, usageBusy: false, usageNotice: null, usageError: null, modal: null,
    usage: { tools: [], unsure: [], live: [], turns: {}, sources: [{ id: 'src_1', adapter: 'codex', accountId: 'acct_work', on: true, code: 'ok' }] } });
  setLang('en');
  return { ai: vAI(), today: railBlocks().find(b => b.id === 'aiquota')?.html || '' };
}

test('a current reading is green, a low one amber; no row has its own Chat button (one chat for the app)', () => {
  for (const [used, tone] of [[30, 'green'], [85, 'amber']]) {
    const p = page(used, 1);
    for (const html of [p.ai, p.today]) { assert.doesNotMatch(html, /data-act="chat"/); assert.ok(html.includes('class="bar ' + tone + '"')); }
  }
});
test('an old reading is never green and offers a refresh instead of Chat, on both pages', () => {
  const p = page(30, 24 * 9, 24 * 2);
  for (const html of [p.ai, p.today]) {
    assert.match(html, /Old numbers/);
    assert.doesNotMatch(html, /Enter number/, 'a linked account is never typed by hand');
    assert.doesNotMatch(html, /class="bar green"|data-act="chat"/);
    assert.match(html, /data-act="usage-refresh" data-source="src_1"/);
  }
});
test('a reached limit and a missing number offer no Chat', () => {
  for (const p of [page(100, 1), page(null)]) for (const html of [p.ai, p.today]) assert.doesNotMatch(html, /data-act="chat"|class="bar green"/);
});
test('a ChatGPT account without a link says why it cannot chat', () => {
  page(30, 1); S.usage.sources = [];
  const html = vAI();
  assert.doesNotMatch(html, /data-act="chat"/);
  assert.match(html, /Connect Codex to chat/);
});

test('the card picture asks for the last 4 digits only, and shows a saved card without any input', () => {
  for (const [lang, text] of [['en', /last 4/i], ['vi', /4 số cuối/]]) {
    setLang(lang);
    const form = cardFace({ network: 'visa' }, k => 'data-k="' + k + '"');
    assert.match(form, text);
    assert.equal(form.match(/data-last4/g).length, 1);
  }
  const view = cardFace({ label: 'Main <b>', last4: '4242', network: 'visa', expMonth: 3, expYear: 2028 });
  assert.doesNotMatch(view, /<input|Main <b>/);
  assert.match(view, /4242[\s\S]*03\/2028/);
});
test('a whole card number typed by mistake is cut to its last 4 digits and the reader is told', () => {
  setLang('en');
  const line = { textContent: '', classList: { add: noop } };
  const input = { value: '0000 0000 0000 1234', closest: () => ({ querySelector: () => line }) };
  assert.equal(keepLast4(input), '1234');
  assert.equal(input.value, '1234');
  assert.match(line.textContent, /1234/);
  assert.doesNotMatch(line.textContent, /0000/);
});

test('a delete is confirmed by one red button beside a plain one that keeps the record', () => {
  setLang('en');
  ask({ title: 'Delete <x>?', yes: 'Delete', danger: true }, noop);
  assert.match(opened.innerHTML, /class="btn" data-dismiss autofocus/);
  assert.match(opened.innerHTML, /class="btn danger sure"/);
  assert.doesNotMatch(opened.innerHTML, /btn pri|<x>/);
  ask({ title: 'Go on?', yes: 'Yes' }, noop);
  assert.match(opened.innerHTML, /class="btn pri"/);
});

test('"Mark paid" waits for the day of the charge', () => {
  page(30, 1);
  const sub = at => ({ id: 'sub_a', name: 'Plan', category: 'ai', status: 'active', cycle: 'monthly', price: { amount: 20, currency: 'USD' }, nextRenewalAt: new Date(at).toISOString() });
  for (const [days, shown] of [[0, true], [5, false]]) {
    const s = sub(Math.floor((Date.now() + days * 24 * hour) / 1000) * 1000);
    S.db.subscriptions = [s]; S._ix = null;
    assert.equal(/data-act="paid"/.test(paidBtn({ sub: s, kind: 'charge', at: core.parseT(s.nextRenewalAt) })), shown, days + ' days away');
  }
});
