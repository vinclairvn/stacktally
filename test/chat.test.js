import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildDemo } from '../src/demo.js';
import { chatService } from '../src/server/chat.js';
import { createServer } from '../src/server/server.js';
import { fakeChat } from './fixtures/fake-chat.js';

const me = 'a'.repeat(32);
function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-chat-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  buildDemo(dir);
  return dir;
}
function fakeUsage() {
  const link = { sourceId: 'src_1', adapter: 'codex', accountId: 'acct_1', home: 'C:/home', identity: me };
  const log = { observed: [], turns: [] };
  return { link, log,
    connection(id) { if (id !== link.sourceId || link.off) throw Object.assign(new Error('unlinked'), { code: 'unlinked' }); return { ...link }; },
    observe(id, reading) { log.observed.push(reading); },
    turn(from, turn) { log.turns.push({ accountId: from.accountId, ...turn }); } };
}
function setup(t, options, extra) {
  const dir = workspace(t), usage = fakeUsage(), fake = fakeChat(options);
  const service = chatService(dir, usage, { openers: { codex: fake.openChat }, ...extra });
  t.after(() => service.close());
  return { dir, usage, fake, service };
}
// Reads a stream the way the server writes it.
function read(service, chat, after = 0) {
  return new Promise((resolve, reject) => {
    let text = '';
    const res = { writeHead() {}, flushHeaders() {}, on() {}, write(x) { text += x; }, end() { resolve(text.split('\n').filter(Boolean).map(x => JSON.parse(x))); } };
    try { service.stream({ chat, after }, res); } catch (e) { reject(e); }
  });
}
const said = events => events.filter(e => e.type === 'text').map(e => e.text).join('');
const ask = (chat, text, extra) => ({ chat, text, model: 'model-a', request: 'request-' + text.length + text.replace(/\W/g, '-'), ...extra });
const code = expected => e => e.code === expected;

test('two turns run in one conversation, are counted once each, and a replay sends nothing', async t => {
  const { service, fake, usage } = setup(t);
  const { chat, models, accountId } = await service.request('open', { source: 'src_1' });
  assert.equal(accountId, 'acct_1');
  assert.deepEqual(models.map(m => m.id), ['model-a', 'model-b']);
  const { after } = await service.request('send', ask(chat, 'one'));
  assert.equal(said(await read(service, chat, after)), 'Hello');
  const again = await service.request('send', ask(chat, 'one')); // the same request after a lost reply
  assert.equal(again.after, after);
  const second = await service.request('send', ask(chat, 'two'));
  await read(service, chat, second.after);
  assert.deepEqual(fake.log.sent.map(x => x.text), ['one', 'two']);
  assert.deepEqual(usage.log.turns.map(x => [x.turnId, x.tokens.total]), [['turn-1', 110], ['turn-2', 110]]);
  const all = await read(service, chat);
  assert.deepEqual(all.map(e => e.seq), all.map((e, i) => i + 1));
  assert.deepEqual(all.filter(e => e.type === 'user').map(e => e.text), ['one', 'two']);
  assert.equal(said(all), 'HelloHello');
  assert.equal(fake.log.sent.length, 2);
  assert.equal(fake.log.opened, 1);
});

test('Stop reaches the program, and the conversation goes on', async t => {
  const { service, fake } = setup(t, { gap: 30, answer: ['a', 'b', 'c', 'd', 'e'] });
  const { chat } = await service.request('open', { source: 'src_1' });
  const { after } = await service.request('send', ask(chat, 'one'));
  await assert.rejects(service.request('send', ask(chat, 'two')), code('busy'));
  setTimeout(() => service.request('stop', { chat }), 45);
  const events = await read(service, chat, after);
  assert.equal(events.find(e => e.type === 'end').status, 'interrupted');
  assert.equal(fake.log.stops, 1);
  assert.ok(said(events).length < 5);
  assert.equal((await service.request('send', ask(chat, 'two'))).after > after, true);
});

test('a lost program ends the conversation and nothing is sent again', async t => {
  const { service, fake } = setup(t, { loseAfter: 1 });
  const { chat } = await service.request('open', { source: 'src_1' });
  const { after } = await service.request('send', ask(chat, 'one'));
  const events = await read(service, chat, after);
  assert.equal(events.find(e => e.type === 'end').status, 'lost');
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(service.request('send', ask(chat, 'one')), code('chat_gone'));
  assert.deepEqual([fake.log.sent.length, fake.log.closed, service.size], [1, 1, 0]);
});

test('another login or a changed link stops the turn before it is sent', async t => {
  const { service, fake, usage } = setup(t);
  const first = await service.request('open', { source: 'src_1' });
  fake.control.identity = 'b'.repeat(32);
  const { after } = await service.request('send', ask(first.chat, 'one'));
  const end = (await read(service, first.chat, after)).find(e => e.type === 'end');
  assert.deepEqual([end.status, end.code], ['refused', 'identity_changed']);
  await assert.rejects(service.request('open', { source: 'src_1' }), code('identity_changed'));
  fake.control.identity = me;
  const second = await service.request('open', { source: 'src_1' });
  usage.link.accountId = 'acct_2';
  await assert.rejects(service.request('send', ask(second.chat, 'two')), code('link_changed'));
  assert.deepEqual([fake.log.sent.length, usage.log.turns.length, service.size], [0, 0, 0]);
});

test('a conversation answers only to its own key, and only a few are open at a time', async t => {
  const { service, fake } = setup(t);
  const open = () => service.request('open', { source: 'src_1' });
  const chats = await Promise.all([open(), open(), open()]);
  assert.equal(new Set(chats.map(c => c.chat)).size, 3);
  await assert.rejects(open(), code('chat_limit'));
  for (const action of ['send', 'stop', 'close']) await assert.rejects(service.request(action, ask('x'.repeat(43), 'one')), code('chat_gone'));
  assert.throws(() => service.stream({ chat: undefined }, {}), code('chat_gone'));
  await service.request('close', { chat: chats[0].chat });
  await open();
  await service.close();
  assert.deepEqual([fake.log.opened, fake.log.closed], [4, 4]);
});

test('the assistant is told it may only propose a change, and how', async t => {
  let told;
  const fake = fakeChat();
  const { service } = setup(t, {}, { openers: { codex: options => { told = options.instructions; return fake.openChat(options); } } });
  await service.request('open', { source: 'src_1' });
  assert.match(told, /You cannot change anything yourself/);
  assert.match(told, /<stacktally-change>/);
  assert.match(told, /never say a change is done/);
  assert.doesNotMatch(told, /delete"|"op"/);
});

test('an idle conversation ends its program', async t => {
  const { service, fake } = setup(t, {}, { idle: 30 });
  await service.request('open', { source: 'src_1' });
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.deepEqual([fake.log.closed, service.size], [1, 0]);
});

test('spending leaves only as the text that was shown, and the chat text never reaches the disk', async t => {
  const { service, fake, dir } = setup(t);
  const { chat } = await service.request('open', { source: 'src_1' });
  const shown = await service.request('share', {});
  assert.ok(shown.text.length > 20);
  await assert.rejects(service.request('send', ask(chat, 'private question', { share: 'old' })), code('share_changed'));
  const { after } = await service.request('send', ask(chat, 'private question', { share: shown.digest }));
  await read(service, chat, after);
  assert.equal(fake.log.sent.length, 1);
  assert.ok(fake.log.sent[0].text.includes(shown.text) && fake.log.sent[0].text.endsWith('private question'));
  // The codes that name records stay in the tab: the text that left has codes, never the record ids behind them.
  assert.ok(Object.keys(shown.refs).length > 5 && Number.isSafeInteger(shown.rev));
  for (const [code, ref] of Object.entries(shown.refs)) {
    assert.ok(fake.log.sent[0].text.includes('[' + code + ']') || !shown.text.includes('[' + code + ']'), code);
    assert.equal(fake.log.sent[0].text.includes(ref.id), false, ref.id);
  }
  // The next question goes alone unless the browser attaches the data again.
  const second = await service.request('send', ask(chat, 'second question', {}));
  await read(service, chat, second.after);
  assert.equal(fake.log.sent[1].text, 'second question');
  const files = fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile());
  for (const f of files) assert.equal(fs.readFileSync(path.join(f.parentPath, f.name), 'utf8').includes('private question'), false, f.name);
  for (const text of ['', ' ', 'x'.repeat(32001), 5]) await assert.rejects(service.request('send', { ...ask(chat, 'a'), text }), code('bad_message'));
  await assert.rejects(service.request('send', { ...ask(chat, 'another'), model: 'made-up' }), code('bad_model'));
});

test('chat routes need a paired browser and the app header; the CLI credential is refused', async t => {
  const dir = workspace(t), fake = fakeChat();
  const server = createServer(dir, { chat: { openers: { codex: fake.openChat } } });
  const port = await server.start(0);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + port, json = { 'content-type': 'application/json', 'x-stacktally': '1' };
  const post = (route, body, headers = {}) => fetch(base + '/api/' + route, { method: 'POST', headers: { ...json, ...headers }, body: JSON.stringify(body) });
  const { code: pair } = await (await post('pair/new', {}, { 'x-stacktally-token': server.token })).json();
  const { credential } = await (await post('pair', { code: pair })).json();
  const paired = { 'x-stacktally-auth': credential };
  for (const action of ['open', 'send', 'stream', 'stop', 'close', 'share']) {
    assert.equal((await post('chat/' + action, {})).status, 401, action);
    assert.equal((await post('chat/' + action, {}, { 'x-stacktally-token': server.token })).status, 403, action);
    assert.equal((await post('chat/' + action, {}, { ...paired, 'x-stacktally': '0' })).status, 403, action);
    assert.equal((await post('chat/' + action, {}, { ...paired, origin: 'http://evil.example' })).status, 403, action);
    assert.equal((await fetch(base + '/api/chat/' + action, { headers: paired })).status, 404, action);
  }
  assert.equal((await post('chat/stream', { chat: 'x'.repeat(43) }, paired)).status, 404);
  assert.equal((await post('chat/open', { source: 'src_none' }, paired)).status, 422);
  assert.equal(fake.log.opened, 0);
});
