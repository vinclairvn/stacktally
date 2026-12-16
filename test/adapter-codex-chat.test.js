import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { openChat } from '../src/adapters/codex-chat.js';
import { chatContract } from './fixtures/chat-contract.js';

const file = fileURLToPath(new URL('./fixtures/adapters/chat-server.js', import.meta.url));
const identity = createHash('sha256').update('codexfixture').digest('hex').slice(0, 32);
function fixture(t, mode = 'normal') {
  const home = mkdtempSync(path.join(tmpdir(), 'stacktally-chat-test-'));
  const sessions = [];
  t.after(async () => {
    try { await Promise.all(sessions.map(s => s.close())); }
    finally { rmSync(home, { recursive: true, force: true }); }
  });
  return { home, async open(options) {
    const result = await openChat({ expectedIdentity: identity, tool: { file: process.execPath, args: [file, mode] }, home, ...options });
    if (result.ok) sessions.push(result.session);
    return result;
  } };
}
const send = (session, onText = () => {}) => session.send({ text: 'one', model: 'a', onText });
const methods = home => readFileSync(path.join(home, 'methods'), 'utf8').trim().split('\n');

test('Codex app-server implements the chat contract', t => chatContract(t, { open: fixture(t).open, identity }));

for (const [mode, code] of [['old', 'unsupported_version'], ['unknown', 'identity_unknown'], ['blocked', 'blocked'],
  ['exhausted', 'blocked'], ['unsafe', 'unsafe'], ['approval-policy', 'unsafe'], ['mcp-tool', 'unsafe'], ['mcp-other', 'unsafe']]) {
  test('open refuses ' + mode, async t => {
    const { open, home } = fixture(t, mode);
    assert.deepEqual(await open(), { ok: false, code });
    if (mode === 'old') assert.equal(existsSync(path.join(home, 'methods')), false);
    if (['unknown', 'exhausted', 'blocked'].includes(mode)) assert.ok(!methods(home).includes('model/list'));
  });
}

test('a configured MCP server is switched off and the chat still opens', async t => {
  const { open } = fixture(t, 'mcp-off');
  const { session } = await open();
  assert.equal((await send(session)).status, 'completed');
});

test('account update during preflight requires a fresh identity check', async t => {
  const { open, home } = fixture(t);
  const { session } = await open();
  const flag = path.join(home, 'update');
  writeFileSync(flag, '');
  assert.deepEqual(await send(session), { status: 'refused', code: 'identity_unknown', tokens: null, turnId: null });
  assert.ok(!methods(home).includes('turn/start'));
  rmSync(flag);
  assert.equal((await send(session)).status, 'completed');
});

test('account switch refuses the second turn before turn/start', async t => {
  const { open, home } = fixture(t);
  const { session } = await open();
  assert.deepEqual(session.models.map(m => m.id), ['a', 'b']);
  assert.equal(session.instructionFiles, 1);
  assert.deepEqual((await send(session)).tokens, { input: 100, cached: 60, output: 10, reasoning: 4, total: 110 });
  writeFileSync(path.join(home, 'switch'), '');
  assert.deepEqual(await send(session), { status: 'refused', code: 'identity_changed', tokens: null, turnId: null });
  assert.equal(methods(home).filter(m => m === 'turn/start').length, 1);
});

for (const [mode, status, code] of [['lost', 'lost', 'unavailable'], ['tool', 'failed', 'unsafe'],
  ['approval', 'failed', 'unsafe'], ['oversize', 'failed', 'too_large'], ['long-answer', 'failed', 'too_large'],
  ['limit', 'failed', 'limit_reached']]) {
  test('turn handles ' + mode, async t => {
    const { session } = await fixture(t, mode).open();
    const result = await send(session);
    assert.deepEqual([result.status, result.code], [status, code]);
    if (mode !== 'limit') await session.closed;
  });
}

for (const [mode, expected] of [['split', 'é'], ['fallback', 'Hello']]) {
  test('streams ' + mode + ' text once', async t => {
    const { session } = await fixture(t, mode).open();
    const chunks = [];
    assert.equal((await send(session, p => chunks.push(p))).status, 'completed');
    assert.deepEqual(chunks, [expected]);
  });
}

for (const before of [true, false]) {
  test('interrupt ' + (before ? 'before' : 'after') + ' turn id', async t => {
    const { open, home } = fixture(t, 'hold');
    const { session } = await open();
    const ready = Promise.withResolvers();
    const result = send(session, ready.resolve);
    if (!before) await ready.promise;
    await session.stop();
    await session.stop();
    const end = await result;
    assert.equal(end.status, 'interrupted');
    assert.equal(end.tokens, null, 'what a stopped turn used is unknown, not zero');
    assert.equal(methods(home).filter(m => m === 'turn/interrupt').length, 1);
  });
}

test('unanswered interrupt ends the program', async t => {
  const { session } = await fixture(t, 'ignore-stop').open();
  const result = await send(session, () => session.stop());
  assert.equal(result.status, 'lost');
  await session.closed;
});

function alive(pid) {
  try {
    process.kill(pid, 0);
    return process.platform !== 'linux' || !/\) Z /.test(readFileSync('/proc/' + pid + '/stat', 'utf8'));
  } catch { return false; }
}
for (const abort of [false, true]) {
  test((abort ? 'abort' : 'close') + ' cleans up process tree and working folder', async t => {
    const { open, home } = fixture(t, 'tree');
    const controller = new AbortController();
    const { session } = await open({ signal: controller.signal });
    const { pid, cwd } = JSON.parse(readFileSync(path.join(home, 'tree'), 'utf8'));
    assert.ok(alive(pid));
    if (abort) controller.abort();
    else await session.close();
    await session.closed;
    assert.equal(alive(session.pid), false);
    assert.equal(alive(pid), false);
    assert.equal(existsSync(cwd), false);
  });
}
