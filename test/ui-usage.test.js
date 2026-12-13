import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const element = () => ({ addEventListener: noop, focus: noop, appendChild: noop, remove: noop, style: {}, dataset: {},
  setAttribute: noop, querySelector: () => null, querySelectorAll: () => [] });
const app = element();
globalThis.document = { ...element(), documentElement: element(), getElementById: () => app, createElement: element, body: element() };
globalThis.window = { addEventListener: noop, dispatchEvent: noop, scrollTo: noop };
globalThis.localStorage = { getItem: () => null, setItem: noop };
const { S } = await import('../ui/state.js');
const { recommendation, vAI } = await import('../ui/views/ai.js');
const { usageRows, railBlocks } = await import('../ui/lib/rail.js');
const { consent, previewBody, usagePost, usageAction, loadUsage, accountOptions } = await import('../ui/connections.js');
const { poll, save } = await import('../ui/lib/api.js');
const { stopApp, shell } = await import('../ui/shell.js');
const { setLang } = await import('../ui/lib/i18n.js');

const calls = [];
const tool = { adapter: 'codex', network: true, writes: 'logs <here>', candidates: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] };
const reply = (body, status = 200) => ({ status, json: async () => body });
function stub(fn) {
  calls.length = 0;
  globalThis.fetch = async (path, init) => {
    const body = init.body && JSON.parse(init.body);
    calls.push([path, body]);
    return fn(path, body);
  };
}
const time = hours => new Date(Date.now() + hours * 3600000).toISOString();
const win = (key, value, hours = 3) => ({ key, value, unit: 'percent', resetsAt: time(hours), minutes: null });
function setup() {
  const db = core.emptyDb();
  db.providers.push({ id: 'prov_openai', name: 'OpenAI', kind: 'ai' });
  db.emails.push({ id: 'em_work', address: 'work@example.com' });
  for (const handle of ['work', 'home']) db.accounts.push({ id: 'acct_' + handle, platform: 'chatgpt', providerId: 'prov_openai',
    handle, ...(handle === 'work' ? { loginEmailId: 'em_work' } : {}) });
  Object.assign(S, { db, base: db, baseRev: db.meta.revision, _ix: null, pending: [], view: 'ai', mode: 'rw', setupChecked: true,
    usage: { tools: [tool], sources: [], unsure: [] }, usageBusy: false, offline: false, stopped: false, modal: null, err: null });
  setLang('en');
}
test.beforeEach(setup);
function read(name, windows, hours = 1) {
  S.db.usageObs.push({ id: 'uo_' + name, accountId: 'acct_' + name, observedAt: time(-hours), windows, source: 'codex' });
}
const choose = () => recommendation(usageRows(true));

test('headline picks a current ready account by the tightest window, then low, with the same rail status', () => {
  read('work', [win('week', 20), win('5h', 77)]);
  read('home', [win('week', 60)]);
  assert.equal(choose().title, 'Use home now');
  S.db.usageObs[0].windows[1].value = 33;
  assert.equal(choose().title, 'Use work now');
  assert.match(choose().detail, /67% of the 5-hour/);
  const rail = railBlocks().find(b => b.id === 'aiquota').html;
  assert.match(rail, /33%/);
  assert.match(rail, /5-hour/);
  assert.match(rail, /Ready to use/);
  S.db.usageObs[0].windows[1].value = 83;
  S.db.usageObs[1].windows[0].value = 81;
  assert.equal(choose().title, 'Use home now');
});
test('all blocked: wait for both limits, then choose the earliest account', () => {
  read('work', [win('5h', 96, 1), win('week', 97, 5)]);
  read('home', [win('week', 100, 2)]);
  assert.match(choose().title, /home comes back first at/);
  assert.match(vAI(), /bar red"><i style="width:96%/);
});
test('nothing recorded, old and expired readings never recommend a ready account', () => {
  assert.match(choose().title, /No usage recorded/);
  assert.match(vAI(), /not recorded/);
  read('work', [win('week', 12, 48)], 30);
  assert.match(choose().title, /old.*Refresh/);
  read('home', [win('5h', 1, -0.5)]);
  assert.match(vAI(), /Due to reset/);
  for (const html of [vAI(), railBlocks().find(b => b.id === 'aiquota').html]) {
    assert.doesNotMatch(html, /Ready to use|Use this one|Use home now/);
  }
});
test('escape account HTML, include other models and one question per reading, keep typed Update tied to the account', () => {
  S.db.accounts[1].handle = '<img onerror="bad">';
  read('home', [win('model:m60', 8)]);
  S.usage.unsure.push({ id: 'r1', adapter: 'codex', accountIds: ['acct_work', 'acct_home'], windows: [win('5h', 34)] });
  const html = vAI();
  assert.match(html, /Use &lt;img onerror=&quot;bad&quot;&gt; now/);
  assert.doesNotMatch(html, /<img onerror/);
  assert.match(html, /model · 60 min/);
  assert.match(html, /data-act="new-obs" data-v="acct_work"/);
  assert.equal(html.match(/Which account is this/g).length, 1);
  assert.equal(html.match(/data-act="usage-assign"/g).length, 2);
  assert.ok(html.indexOf('Which account') < html.indexOf('ai-table'));
});
test('consent, account matching and Claude Code settings preview escape tool output and keep preview private', () => {
  const before = JSON.stringify(S.db);
  assert.match(consent(tool), /provider.*logs &lt;here&gt;.*15 minutes.*value="a".*value="b"/);
  assert.match(accountOptions('codex', { email: 'WORK@example.com' }), /value="acct_work" selected/);
  assert.match(accountOptions('codex', { email: 'other@example.com' }), /value="\+" selected/);
  assert.doesNotMatch(accountOptions('codex', {}), / selected/);
  const html = previewBody('claude-code', { display: { email: 'a@example.com', plan: '<Pro>' } }, { before: '<old>', after: '"new"' });
  assert.match(html, /a@example.com · &lt;Pro&gt;.*&lt;old&gt;.*&quot;new&quot;/);
  assert.equal(JSON.stringify(S.db), before);
});
test('each failed preview stops linking and gives a translated action in both languages', async () => {
  for (const code of ['not_installed', 'unsupported_version', 'logged_out', 'not_subscription', 'identity_changed', 'timeout', 'too_large', 'malformed', 'unavailable']) {
    stub(() => reply({ code }, 422));
    for (const lang of ['en', 'vi']) {
      setLang(lang);
      await assert.rejects(usagePost('preview', { adapter: 'codex', candidate: 'b' }, 'codex'), lang === 'en' ? /Codex.*Refresh/ : /Codex.*Làm mới/);
    }
    assert.deepEqual(calls.map(c => c[0]), ['/api/usage/preview', '/api/usage/preview']);
  }
});
test('Claude Code requires a separate confirmation after the exact settings preview, then links only ids', async () => {
  const prev = document.createElement;
  const dialog = { ...element(), showModal() { this.open = true; } };
  const form = { ...element(), elements: { account: { value: 'acct_work' }, nickname: { parentElement: {} } }, querySelector: element };
  dialog.querySelector = selector => selector === 'form' ? form : element();
  document.createElement = type => type === 'dialog' ? dialog : element();
  try {
    const adapter = 'claude-code', baseRev = S.baseRev;
    S.usage.tools = [{ ...tool, adapter, candidates: [{ id: 'home' }] }];
    stub((path, body) => {
      if (path.endsWith('/preview')) return reply({ previewId: 'once', display: { plan: 'Private plan' }, windows: [win('5h', 33)] });
      if (path.endsWith('/statusline')) return reply({ before: 'old', after: 'new' });
      if (path === '/api/usage') return reply(S.usage);
      if (path === '/api/db') return reply({ text: core.serialize(S.db) });
      return reply({});
    });
    await usageAction('usage-connect', { dataset: { v: adapter } });
    assert.equal(calls.length, 0);
    await form.onsubmit({ preventDefault: noop });
    assert.match(dialog.innerHTML, /Private plan.*<pre>old<\/pre>.*<pre>new<\/pre>.*Add to Claude Code/);
    assert.deepEqual(calls, [['/api/usage/preview', { adapter, candidate: 'home' }], ['/api/usage/statusline', { action: 'preview' }]]);
    await form.onsubmit({ preventDefault: noop });
    assert.deepEqual(calls.slice(2, 4), [['/api/usage/statusline', { action: 'install', confirm: true }],
      ['/api/usage/link', { previewId: 'once', accountId: 'acct_work', baseRev }]]);
    assert.match(dialog.innerHTML, /3 of 3.*33% used/);
    assert.doesNotMatch(dialog.innerHTML + JSON.stringify(calls), /Private plan/);
  } finally { document.createElement = prev; }
});
test('source actions send only source id, intended state and revision', async () => {
  const baseRev = S.baseRev;
  S.usage.sources.push({ id: 's', adapter: 'codex', on: true, accountId: 'acct_home', code: 'logged_out' });
  assert.match(vAI(), /Codex is signed out.*Sign in again/);
  stub(path => path === '/api/usage' ? reply(S.usage) : reply({ text: core.serialize(S.db) }));
  for (const action of ['pause', 'unlink']) await usageAction('usage-' + action, { dataset: { v: 's' } });
  assert.deepEqual(calls.filter(c => c[1]), [
    ['/api/usage/pause', { source: 's', on: false, baseRev }], ['/api/usage/unlink', { source: 's', baseRev }]
  ]);
});
test('404 hides Connections while keeping manual usage, assignment uses the current revision', async () => {
  stub(path => path === '/api/usage' ? reply({}, 404) : reply({ text: core.serialize(S.db) }));
  await loadUsage();
  assert.doesNotMatch(vAI(), /Connections/);
  assert.match(vAI(), /Update/);
  const baseRev = S.baseRev;
  await usageAction('usage-assign', { dataset: { v: 'r', account: 'acct_home' } });
  assert.deepEqual(calls[1], ['/api/usage/assign', { unsure: 'r', accountId: 'acct_home', baseRev }]);
});
test('Stop waits for the pending save, sends explicit confirmation, then shows the stopped page', async () => {
  const ops = [{ op: 'setting', key: 'lang', value: 'en' }];
  S.pending = ops;
  stub(path => path === '/api/ops' ? reply({ text: core.serialize(core.applyOps(S.db, ops, 'ui').db) }) : reply({ ok: true }));
  const baseRev = S.baseRev;
  save();
  await stopApp();
  assert.deepEqual(calls, [['/api/ops', { baseRev, ops }], ['/api/shutdown', { confirm: 'stop' }]]);
  assert.equal(S.pending.length, 0);
  assert.match(app.innerHTML, /has stopped.*on this computer.*open it again/);
});
test('failed save prevents shutdown and preserves edits', async () => {
  S.pending = [{ op: 'setting', key: 'lang', value: 'en' }];
  stub(() => reply({}, 500));
  await assert.rejects(stopApp());
  assert.deepEqual(calls.map(c => c[0]), ['/api/ops']);
  assert.equal(S.pending.length, 1);
  assert.equal(S.stopped, false);
});
test('a rejected stop does not claim success', async () => {
  stub(() => reply({}, 403));
  await assert.rejects(stopApp(), /Could not confirm/);
  assert.equal(S.stopped, false);
});
test('a failed heartbeat removes Running locally and polling recovers', async () => {
  stub(() => { throw new Error(); });
  await poll();
  assert.doesNotMatch(shell(''), /Running locally/);
  stub(() => reply({ rev: S.baseRev }));
  await poll();
  assert.match(shell(''), /Running locally/);
});
