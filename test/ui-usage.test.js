import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, requestControl } from '../src/server/server.js';
import { ensureWorkspace, applyAndWrite } from '../src/server/store.js';
import en from '../ui/i18n/en.js';
import vi from '../ui/i18n/vi.js';
import { core } from '../src/core/index.js';

const realFetch = globalThis.fetch;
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
const { consent, previewBody, lineBody, usagePost, usageAction, loadUsage, freshUsage, accountOptions, failed, errorKey, signinRows, signinBody } = await import('../ui/connections.js');
const { poll, save, loadFromServer, api } = await import('../ui/lib/api.js');
const { stopApp, shell, runMenu } = await import('../ui/shell.js');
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
    usage: { tools: [tool], sources: [], unsure: [] }, usageBusy: false, usageNotice: null, usageError: null,
    offline: false, stopped: false, modal: null, err: null });
  setLang('en');
}
test.beforeEach(setup);
function read(name, windows, hours = 1) {
  S.db.usageObs.push({ id: 'uo_' + name, accountId: 'acct_' + name, observedAt: time(-hours), windows, source: 'codex' });
}
const choose = () => recommendation(usageRows(true));

test('loading status updates the displayed number without a database revision', async () => {
  read('work', [win('week', 40)]);
  const live = [{ accountId: 'acct_work', observedAt: time(0), source: 'codex', windows: [win('week', 44)], allowed: true }];
  const turns = { acct_work: { today: { turns: 1, unknown: 1, tokens: { total: 0 } } } };
  stub(() => reply({ tools: [], sources: [], live, turns }));
  await loadUsage();
  assert.match(vAI(), /44%<\/b>/);
  assert.deepEqual(S.usage.turns, turns);
});

test('an open page asks for new numbers when the last check is old, not when it is recent, failed or paused', async () => {
  const asks = async (over, hidden) => {
    const source = { id: 's', adapter: 'claude-code', on: true, accountId: 'acct_work', code: 'new', checkedAt: time(-0.1), ...over };
    stub(path => reply(path === '/api/usage' ? { tools: [], sources: [source], live: [] } : { results: [] }));
    document.visibilityState = hidden ? 'hidden' : 'visible';
    await freshUsage();
    return calls.filter(c => c[0] === '/api/usage/refresh').length;
  };
  assert.equal(await asks({}), 1);
  assert.equal(await asks({ checkedAt: null }), 1);
  assert.equal(await asks({ checkedAt: time(-0.05) }), 0);
  assert.equal(await asks({ code: 'logged_out' }), 0);
  assert.equal(await asks({ on: false }), 0);
  assert.equal(await asks({}, true), 0);
});

test('headline picks a current ready account by the tightest window, then low, with the same rail status', () => {
  read('work', [win('week', 20), win('5h', 77)]);
  read('home', [win('week', 60)]);
  assert.equal(choose().title, 'Use home now');
  S.db.usageObs[0].windows[1].value = 33;
  assert.equal(choose().title, 'Use work now');
  assert.match(choose().detail, /33% of the 5-hour window used/);
  const rail = railBlocks().find(b => b.id === 'aiquota').html;
  assert.match(rail, /data-st="ready"[\s\S]*?work<\/b>[\s\S]*?5-hour[\s\S]*?33%[\s\S]*?Weekly[\s\S]*?20%/);
  S.db.usageObs[0].windows[1].value = 83;
  S.db.usageObs[1].windows[0].value = 81;
  assert.equal(choose().title, 'Use home now');
});
test('all blocked: wait for both limits, then choose the earliest account', () => {
  read('work', [win('5h', 100, 1), win('week', 100, 5)]);
  read('home', [win('week', 100, 2)]);
  assert.match(choose().title, /home comes back first at/);
  assert.match(vAI(), /5-hour.*bar red"><i style="width:100%.*Weekly.*bar red"><i style="width:100%/);
});
test('nothing recorded, old and expired readings never recommend a ready account', () => {
  assert.match(choose().title, /No usage recorded/);
  assert.match(vAI(), /No usage recorded/);
  read('work', [win('week', 12, 48)], 30);
  assert.match(choose().title, /old.*Refresh/);
  read('home', [win('5h', 1, -0.5)]);
  assert.match(vAI(), /Old numbers[^]*st-old/);
  for (const html of [vAI(), railBlocks().find(b => b.id === 'aiquota').html]) {
    assert.doesNotMatch(html, /Ready to use|Use this one|Use home now/);
  }
});
// the rows of the one list on the AI page, without its group heads
const listed = () => vAI().split('<tr ').slice(1).filter(x => x.includes('data-open='));
test('the AI page: one answer, then one list; an old number is grey, a service without a quota is listed for its price, every figure is what is used, the 5-hour quota first', () => {
  read('work', [win('week', 22, 48)], 30);
  read('home', [win('week', 40, 48), win('5h', 10)]);
  assert.equal((vAI().match(/class="ai-now"/g) || []).length, 1);
  assert.match(vAI(), /aria-label="Use home now".*Use now.*5-hour.*width:10%.*<b class="num">10%<\/b>.*Resets at .*Weekly.*width:40%.*<b class="num">40%<\/b>.*Resets .*Day 6 of 7/);
  assert.equal(listed().length, 2);
  assert.match(listed()[0], /acct_home.*5-hour.*<b class="num">10%<\/b>.*Weekly.*<b class="num">40%<\/b>/);
  assert.match(listed()[1], /acct_work.*st-old.*class="bar "><i style="width:22%.*<b class="num">22%<\/b>/);
  S.db.accounts.push({ id: 'acct_voice', providerId: 'prov_openai', handle: 'voice' });
  assert.equal(listed().length, 3);
  assert.match(vAI(), /No quota.*acct_voice/);
  assert.doesNotMatch(vAI(), /data-v="acct_voice"/);
  S.db.usageObs[0].windows[0].resetsAt = time(-1);
  assert.match(listed()[1], /st-old.*class="bar ".*22%.*Past its reset/);
});
test('the sign-in window lists every account once, opens the row in progress and says what went wrong under it', () => {
  S.db.accounts.push({ id: 'acct_c', platform: 'claude', handle: 'claude <one>', loginEmailId: 'em_c', providerId: 'prov_openai' }, { id: 'acct_off', platform: 'claude', handle: 'off', loginEmailId: 'em_work', status: 'closed' });
  S.db.emails.push({ id: 'em_c', address: 'c@example.com' }); S._ix = null;
  S.usage.tools.push({ adapter: 'claude-code', installed: true, writes: 'w', candidates: [] });
  S.usage.sources = [{ id: 's', adapter: 'codex', accountId: 'acct_home', on: true, code: 'new' }];
  const rows = signinRows();
  assert.deepEqual(rows.map(r => [r.a.id, r.adapter, r.state]), [['acct_home', 'codex', 'ok'], ['acct_work', 'codex', 'go'], ['acct_c', 'claude-code', 'go']]);
  const html = signinBody(rows);
  assert.match(html, /home.*Connected.*data-go="acct_work".*<b>c<\/b>.*data-go="acct_c".*data-other="claude-code".*data-other="codex"/);
  assert.doesNotMatch(html, /data-stop|sg-t/);
  const busy = signinBody(rows, { wait: 'acct_c' });
  assert.match(busy, /sg-r on.*c@example.com.*Claude page opened.*class="now".*data-stop/);
  assert.equal(busy.match(/data-(go|other)="[^"]+" disabled/g).length, 3);
  assert.match(signinBody(rows, { said: 'Wrong <x>', at: 'acct_work' }), /work@example.com.*role="alert">Wrong &lt;x&gt;.*c@example.com/);
  S.usage.sources[0].code = 'logged_out'; S.db.accounts[1].loginEmailId = 'em_c'; S._ix = null;
  assert.equal(signinRows().find(r => r.a.id === 'acct_home').state, 'go', 'a login that has ended is signed in again');
  S.usage.tools[1].installed = false;
  assert.match(signinBody(signinRows()), /Claude Code is not installed/);
});
test('Claude Code linked once: no Claude login is asked to type its number, and the page says why', () => {
  Object.assign(S.db.accounts[0], { platform: 'claude' });
  assert.match(vAI(), /Enter number/);
  S.usage.sources = [{ id: 'src_c', adapter: 'claude-code', accountId: 'acct_other', on: true, code: 'new' }, { id: 'src_x', adapter: 'codex', accountId: 'acct_home', on: true, code: 'new' }];
  assert.doesNotMatch(vAI(), /Enter number/);
  S.usage.tools.push({ adapter: 'claude-code', installed: true, candidates: [] });
  S.db.accounts[0].loginEmailId = 'em_work';
  assert.match(vAI(), /data-act="usage-signin".*Sign in to each account once/);
});
test('a countdown is shown, the oldest number on a card sets its age, and accounts with one short name can be told apart', () => {
  S.db.usageObs.push({ id: 'uo_a', accountId: 'acct_home', observedAt: time(-20), windows: [win('week', 80, 48)], source: 'codex' });
  S.db.usageObs.push({ id: 'uo_b', accountId: 'acct_home', observedAt: time(-0.1), windows: [win('5h', 10)], source: 'codex' });
  assert.match(vAI(), /20 h ago|20h ago|20 hours ago/);
  S.db.usageObs.length = 0; S._ix = null;
  read('home', [win('5h', 10)]);
  assert.match(vAI(), /Resets at \d\d:\d\d/);
  S.db.usageObs[0].windows = [{ ...win('5h', 0), resetsAt: null }];
  assert.match(vAI(), /0%.*Not used in this window/);
  S.db.emails.push({ id: 'em_two', address: 'work@second.example' });
  for (const a of S.db.accounts) a.handle = null;
  S.db.accounts[1].loginEmailId = 'em_two'; S._ix = null;
  S.usage.unsure.push({ id: 'r1', adapter: 'codex', accountIds: ['acct_work', 'acct_home'], windows: [win('5h', 34)] });
  const names = [...vAI().matchAll(/data-act="usage-assign".*?<span>(.*?)<\/span>/g)].map(m => m[1]);
  assert.equal(new Set(names).size, 2, names.join(' / '));
  assert.deepEqual(usageRows(true).map(r => r.name), ['work@example.com', 'work@second.example'], 'the cards tell them apart too');
  for (const a of S.db.accounts) Object.assign(a, { handle: 'Personal', loginEmailId: null });
  S._ix = null;
  const same = [...vAI().matchAll(/data-act="usage-assign".*?<span>(.*?)<\/span>/g)].map(m => m[1]);
  assert.equal(new Set(same).size, 2, same.join(' / '));
});
test('the source beside an age is the one that gave the oldest number', () => {
  S.db.usageObs.push({ id: 'uo_t', accountId: 'acct_home', observedAt: time(-20), windows: [win('week', 10, 48)], source: 'manual' });
  S.db.usageObs.push({ id: 'uo_c', accountId: 'acct_home', observedAt: time(-0.2), windows: [win('5h', 60)], source: 'codex' });
  const foot = listed().find(x => x.includes('acct_home')).match(/<small>([^<]*ago)<\/small>/)[1];
  assert.match(foot, /20/);
  assert.doesNotMatch(foot, /Codex/);
});
test('a second Codex folder can be linked; the folder in use is not offered again', () => {
  const link = { id: 'src_a', adapter: 'codex', accountId: 'acct_work', on: true, code: 'new' };
  S.usage = { unsure: [], sources: [link], tools: [{ ...tool, installed: true, candidates: [{ id: 'a', name: 'A', linked: true }, { id: 'b', name: 'B' }] }] };
  assert.match(vAI(), /data-act="usage-connect" data-v="codex">Connect another/);
  assert.doesNotMatch(consent(S.usage.tools[0]), /name="home"/);
  S.usage.tools[0].candidates[1].linked = true;
  assert.doesNotMatch(vAI(), /data-act="usage-connect"/);
});
test('no text key is written twice in a language file', () => {
  for (const f of ['en', 'vi']) {
    const keys = [...fs.readFileSync(new URL('../ui/i18n/' + f + '.js', import.meta.url), 'utf8').matchAll(/^  '([^']+)':/gm)].map(m => m[1]);
    assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), [], f);
  }
});
test('escape account HTML, include other models and one question per reading, keep typed Update tied to the account', () => {
  S.db.accounts[1].handle = '<img onerror="bad">';
  delete S.db.accounts[0].loginEmailId; // without an address there is nobody to sign in, so the number is typed
  read('home', [win('model:m60', 8)], 0.5); // well inside the 60 minutes after which it is old
  S.usage.unsure.push({ id: 'r1', adapter: 'codex', accountIds: ['acct_work', 'acct_home'], windows: [win('5h', 34)] });
  const html = vAI();
  assert.match(html, /Use &lt;img onerror=&quot;bad&quot;&gt; now/);
  assert.doesNotMatch(html, /<img onerror/);
  assert.match(html, /model · 60 min/);
  assert.match(html, /data-act="new-obs" data-v="acct_work"/, 'the one account without a link or a number');
  assert.equal(html.match(/Which account is this/g).length, 1);
  assert.equal(html.match(/data-act="usage-assign"/g).length, 2);
  assert.ok(html.indexOf('Which account') < html.indexOf('t-ai'));
});
test('consent, account matching and Claude Code settings preview escape tool output and keep preview private', () => {
  const before = JSON.stringify(S.db);
  assert.match(consent(tool), /provider.*logs &lt;here&gt;.*15 minutes.*value="a".*value="b"/);
  assert.match(accountOptions('codex', { email: 'WORK@example.com' }), /value="acct_work" selected/);
  assert.match(accountOptions('codex', { email: 'other@example.com' }), /value="\+" selected/);
  assert.doesNotMatch(accountOptions('codex', {}), / selected/);
  const html = previewBody('claude-code', { display: { email: 'a@example.com', plan: '<Pro>' } }) +
    lineBody({ before: '<old>', after: '"new"' });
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
test('usage service and adapter codes have a page outcome in both languages', () => {
  const source = file => fs.readFileSync(new URL('../src/' + file + '.js', import.meta.url), 'utf8');
  const service = source('server/usage');
  const normal = service.match(/const success = \[([^\]]+)\]/)[1].match(/\w+/g);
  for (const code of ['ok', ...normal]) assert.equal(failed(code), false, code);
  const codes = new Set(['conflict', 'locked', 'private_permissions', 'EEXIST', 'corrupt', 'bad_schema_version', 'newer_schema']);
  for (const text of [service, ...['run', 'codex', 'claude-code', 'statusline'].map(name => source('adapters/' + name)),
    source('core/index').split('function reconcile(')[1].split('return { ops, outcomes')[0]]) {
    for (const [, code] of text.matchAll(/(?:\b(?:fail|error)\(|\bcode: )'(\w+)'/g)) codes.add(code);
  }
  assert.ok(codes.has('invalid_candidate') && codes.has('missing_wrapper') && codes.has('unknown_account'));
  for (const code of codes) {
    if (normal.includes(code) && code !== 'account_unsure') continue;
    for (const table of [en, vi]) assert.ok(table[errorKey(code)]?.length > 10, code);
  }
});

function dialogs(t) {
  const previous = document.createElement;
  const page = {};
  document.createElement = type => {
    if (type !== 'dialog') return previous(type);
    const error = element(), stop = element();
    const form = { ...element(), elements: { account: {}, nickname: { parentElement: {} } }, querySelector: () => error };
    const dialog = { ...element(), showModal() { this.open = true; }, close() { this.open = false; },
      querySelector: selector => selector === 'form' ? form : selector === '[data-stop]' ? stop : element() };
    Object.assign(page, { dialog, stop, async submit(account) {
      assert.equal(dialog.open, true);
      if (account) {
        assert.ok(dialog.innerHTML.includes('value="' + account + '"'), account);
        form.elements.account.value = account;
        form.elements.account.onchange();
      }
      await form.onsubmit({ preventDefault: noop });
      assert.equal(error.textContent, '');
    } });
    return dialog;
  };
  t.after(() => { document.createElement = previous; });
  return page;
}
const act = (action, v, account) => usageAction('usage-' + action, { dataset: { v, account } });

test('Claude Code links only ids, then asks for confirmation of the exact change and can resume', async t => {
  const page = dialogs(t);
  const adapter = 'claude-code', baseRev = S.baseRev, source = 'source';
  S.db.accounts[0].platform = 'claude';
  S.usage.tools = [{ ...tool, adapter, candidates: [] }];
  stub((path, body) => {
    if (path.endsWith('/preview')) return reply({ code: 'waiting', previewId: 'once', display: { plan: 'Private plan' } });
    if (path.endsWith('/link')) {
      S.usage.sources.push({ id: source, adapter, on: true, accountId: 'acct_work', statusLineInstalled: false, code: 'waiting' });
      return reply({ source, code: 'waiting' });
    }
    if (path.endsWith('/statusline')) return reply({ action: 'install', previewId: 'line-once', before: 'old', after: 'new' });
    if (path === '/api/usage') return reply(S.usage);
    if (path === '/api/db') return reply({ text: core.serialize(S.db) });
    return reply({});
  });
  await act('connect', adapter);
  assert.equal(calls.length, 0);
  await page.submit();
  assert.match(page.dialog.innerHTML, /Private plan.*Which account/);
  assert.doesNotMatch(page.dialog.innerHTML, /Add to Claude Code/);
  await page.submit('acct_work');
  assert.match(page.dialog.innerHTML, /3 of 3.*<pre>old<\/pre>.*<pre>new<\/pre>.*Add to Claude Code/);
  assert.deepEqual(calls.filter(c => c[1]), [
    ['/api/usage/preview', { adapter, candidate: null }],
    ['/api/usage/link', { previewId: 'once', accountId: 'acct_work', baseRev }],
    ['/api/usage/statusline', { action: 'preview', source }]
  ]);
  page.dialog.close();
  assert.match(vAI(), /status line has not been added.*usage-install/);
  await act('install', source);
  await page.submit();
  assert.deepEqual(calls.filter(c => c[1]).at(-1), ['/api/usage/statusline', { action: 'install', source, confirm: 'install', previewId: 'line-once' }]);
  assert.match(page.dialog.innerHTML, /Waiting for a reading.*Refresh/);
  assert.doesNotMatch(page.dialog.innerHTML + JSON.stringify(calls), /Private plan/);
});

test('refresh presents errors for the affected source even when the status endpoint has no check', async () => {
  S.usage.sources = ['a', 'b'].map(id => ({ id, adapter: 'codex', accountId: 'acct_work', on: true }));
  stub(path => path.endsWith('/refresh') ? reply({ results: [{ source: 'a', code: 'stale' }, { source: 'b', code: 'locked' }] }) :
    path === '/api/usage' ? reply(S.usage) : reply({ text: core.serialize(S.db) }));
  await act('refresh');
  assert.match(vAI(), /Connected.*workspace is busy/);
  assert.doesNotMatch(vAI(), /Could not check/);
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
  assert.match(vAI(), /Enter number/);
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

test('paired AI page links Codex and Claude Code, assigns a wrapper reading, restores settings and stops', async t => {
  const page = dialogs(t);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-page-'));
  const home = path.join(dir, 'home'), codexHome = path.join(home, '.codex');
  const configFile = path.join(home, '.claude', 'settings.json');
  const fixture = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
  const tools = {
    codex: { file: process.execPath, args: [fixture, 'multi'] },
    'claude-code': { file: process.execPath, args: ['-e', 'console.log(process.argv.includes("--version") ? "2.1.337" : JSON.stringify({ loggedIn: true, orgId: "demo", email: "fake@example.invalid", subscriptionType: "pro" }))', '--'] }
  };
  const previousStorage = globalThis.localStorage;
  let server;
  t.after(async () => {
    globalThis.fetch = realFetch;
    globalThis.localStorage = previousStorage;
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  ensureWorkspace(dir);
  fs.mkdirSync(codexHome, { recursive: true });
  fs.mkdirSync(path.dirname(configFile));
  const original = Buffer.from('{\r\n "statusLine": {"type":"command", "command": "\\u0065cho synthetic", "padding": 1}\r\n}\r\n');
  fs.writeFileSync(configFile, original);
  applyAndWrite(dir, [
    { op: 'setting', key: 'lang', value: 'en' },
    ...['openai', 'anthropic'].map(name => ({ op: 'upsert', c: 'providers', id: 'prov_' + name, set: { name, kind: 'ai' } })),
    ...['codex', 'first', 'second'].map(handle => ({ op: 'upsert', c: 'accounts', id: 'acct_' + handle,
      set: { handle, status: 'active', platform: handle === 'codex' ? 'chatgpt' : 'claude',
        providerId: handle === 'codex' ? 'prov_openai' : 'prov_anthropic' } }))
  ], 'test', 0);
  let clock = Date.now();
  server = createServer(dir, { usage: { home, codexHome, configFile, tools, now: () => clock } });
  const url = 'http://127.0.0.1:' + await server.start(0);
  globalThis.fetch = (route, init) => realFetch(url + route, init);
  const { code } = (await requestControl(dir, '/api/pair/new', {})).data;
  const { credential } = await api('/api/pair', { method: 'POST', body: { code } });
  assert.ok(credential);
  globalThis.localStorage = { ...previousStorage, getItem: key => key === 'stacktally:browser-auth' ? credential : null };
  await loadFromServer();
  await loadUsage();
  assert.ok(Number.isFinite(Date.parse(S.info.startedAt)));
  assert.match(vAI(), /usage-connect" data-v="codex".*usage-connect" data-v="claude-code"/);
  await act('connect', 'codex');
  assert.ok(page.dialog.innerHTML.includes(S.usage.tools[0].writes));
  await page.submit();
  await page.submit('acct_codex');
  assert.match(page.dialog.innerHTML, /22% used.*90% used/);
  await page.submit();
  await act('refresh');
  assert.equal(S.usage.sources[0].code, 'new');
  // The fake five-hour window reset in 1970, so the number is an old one; the weekly 90% that is used is not "at the limit".
  assert.match(vAI(), /Old numbers.*acct_codex.*5-hour.*Past its reset.*Weekly.*90%/);
  assert.doesNotMatch(vAI(), /At the limit/);
  assert.doesNotMatch(vAI(), /Could not check/);

  const linkClaude = async () => {
    await act('connect', 'claude-code');
    await page.submit();
    await page.submit('acct_first');
    assert.match(page.dialog.innerHTML, /3 of 3.*Before.*echo synthetic.*After.*Add to Claude Code/);
    assert.deepEqual(fs.readFileSync(configFile), original);
    const source = S.usage.sources.find(s => s.adapter === 'claude-code').id;
    assert.ok(page.dialog.innerHTML.includes(source));
    await page.submit();
    assert.match(page.dialog.innerHTML, /Waiting for a reading/);
    await page.submit();
    assert.doesNotMatch(vAI(), /usage-install/);
    return source;
  };
  const source = await linkClaude();
  const installed = JSON.parse(fs.readFileSync(configFile)).statusLine.command;
  const reset = Math.floor(Date.now() / 1000) + 86400;
  async function push(used, offset) {
    const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: home, CODEX_HOME: codexHome, MSYSTEM: '' };
    const child = process.platform === 'win32'
      ? spawn(path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-Command', installed], { env })
      : spawn('/bin/sh', ['-c', installed], { env });
    const closed = once(child, 'close');
    child.stdin.end(JSON.stringify({ rate_limits: { seven_day: { used_percentage: used, resets_at: reset + offset } } }));
    assert.equal((await closed)[0], 0);
    clock += 11000;
    const inbox = path.join(dir, '.stacktally', 'usage-inbox', source + '.json');
    const sample = JSON.parse(fs.readFileSync(inbox));
    sample.reading.observedAt = new Date(clock - 1).toISOString();
    fs.writeFileSync(inbox, JSON.stringify(sample));
    await act('refresh');
    assert.equal(S.usageError, null);
  }
  await push(31, 0);
  assert.match(vAI(), /acct_first.*31%/);
  await push(47, 3600);
  assert.equal(S.usage.unsure.length, 0);
  assert.equal(S.db.usageObs.filter(o => o.accountId === 'acct_first').at(-1).windows[0].value, 47);
  await act('unlink', source);
  assert.match(page.dialog.innerHTML, /Before.*After.*echo synthetic.*Remove line and disconnect/);
  assert.ok(page.dialog.innerHTML.includes(source));
  assert.equal(JSON.parse(fs.readFileSync(configFile)).statusLine.command, installed);
  await page.submit();
  assert.deepEqual(fs.readFileSync(configFile), original);
  assert.equal(S.usage.sources.length, 1);

  // A hand edit that keeps the marker must not be mistaken for the command we installed.
  const again = await linkClaude();
  const edited = fs.readFileSync(configFile, 'utf8').replace('usage statusline', 'usage changed');
  fs.writeFileSync(configFile, edited);
  await act('unlink', again);
  assert.match(vAI(), /left your settings untouched/);
  assert.equal(fs.readFileSync(configFile, 'utf8'), edited);
  assert.equal(S.usage.sources.length, 1);

  const closed = once(server, 'close');
  runMenu(element());
  assert.match(page.dialog.innerHTML, /Open since/);
  await page.stop.onclick();
  assert.equal(S.stopped, true);
  await closed;
  assert.match(app.innerHTML, /has stopped/);
});

test('F3 preview discloses the embedded command and private sibling backup', () => {
  setLang('en');
  assert.match(lineBody({ before: 'old', after: 'new' }), /old command.*new line.*private copy.*beside/);
  setLang('vi');
  assert.match(lineBody({ before: 'old', after: 'new' }), /lệnh cũ.*dòng mới.*Bản sao riêng.*cùng thư mục/);
});

test('the waiting sign-in row offers the printed link, and only an https one', () => {
  const rows = signinRows(), wait = rows[rows.length - 1]?.a.id;
  assert.match(signinBody(rows, { wait, url: 'https://claude.ai/oauth/authorize?a=1&b=2' }), /<p class="sg-u"><a href="https:\/\/claude\.ai\/oauth\/authorize\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(signinBody(rows, { wait, url: 'javascript:alert(1)' }), /sg-u/);
  assert.doesNotMatch(signinBody(rows, { wait }), /sg-u/);
});
