import { Readable } from 'node:stream';
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';
import { claudeCode, runStatusLine } from '../src/adapters/index.js';

const weekly = { seven_day: { used_percentage: 100 } };

test('auth status fingerprints organization and login and only previews email and plan', async () => {
  const payload = { loggedIn: true, orgId: 'example-org', email: 'Demo@example.invalid', subscriptionType: 'pro',
    configDirectory: '/fictional', authMethod: 'claude.ai' };
  const check = patch => {
    const script = 'if (process.argv.slice(1).join(" ") !== "auth status --json") process.exit(2); console.log(' +
      JSON.stringify(JSON.stringify({ ...payload, ...patch })) + ')';
    return claudeCode.login({ tool: { file: process.execPath, args: ['-e', script, '--'] } });
  };
  const login = await check({});
  assert.match(login.identity, /^[0-9a-f]{32}$/);
  assert.deepEqual(login.display, { email: payload.email, plan: 'pro' });
  assert.equal((await check({ email: payload.email.toLowerCase() })).identity, login.identity);
  assert.notEqual((await check({ orgId: 'other' })).identity, login.identity);
  assert.equal((await check({ loggedIn: false })).code, 'logged_out');
  assert.equal((await check({ orgId: null })).code, 'malformed');
  assert.equal((await check({ subscriptionType: { raw: 'private' } })).code, 'malformed');
});
const input = JSON.stringify({ session_id: 'ignored', rate_limits: {
  ...weekly, five_hour: { used_percentage: 12.5, resets_at: 1 }, spend_limit: { used_percentage: 10 },
} }) + '\r\n';

test('Claude allowlists two windows and never infers permission', () => {
  const { reading, display } = claudeCode.collect({ input });
  assert.deepEqual(display, {});
  assert.deepEqual(reading, { v: 1, kind: 'usage', adapter: 'claude-code', identity: null,
    observedAt: new Date(reading.observedAt).toISOString(), allowed: null, windows: [
      { key: '5h', unit: 'percent', value: 12.5, minutes: 300, resetsAt: '1970-01-01T00:00:01.000Z' },
      { key: 'week', unit: 'percent', value: 100, minutes: 10080, resetsAt: null },
    ] });
  assert.deepEqual(claudeCode.collect({ input: JSON.stringify({ rate_limits: weekly }) }).reading.windows, reading.windows.slice(1));
});

test('invalid or absent data leaks no payload', () => {
  for (const [data, code] of [['garbage', 'malformed'], ['{}', 'unavailable'], ['é'.repeat(131073), 'too_large'],
    ['{"rate_limits":{"five_hour":{"used_percentage":-1}}}', 'malformed']]) {
    assert.deepEqual(claudeCode.collect({ input: data }), { ok: false, code });
  }
});

test('preserve failing command bytes and exit before callbacks, including rejection', async () => {
  const file = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
  const command = '"' + process.execPath + '" "' + file + '" echo';
  let calls = 0;
  for (const bytes of [Buffer.from(input), Buffer.from([0, 255, 13, 10])]) {
    const result = await runStatusLine({ input: bytes, command, onReading() { calls++; throw new Error(); } });
    assert.deepEqual(result, { stdout: bytes, exitCode: 7 });
  }
  await setImmediate();
  assert.equal(calls, 1);
});

test('a stdin that stays open does not hold the output back', async () => {
  const file = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
  const stream = new Readable({ read() {} });
  let calls = 0;
  stream.push(input);
  const started = Date.now();
  const result = await runStatusLine({ input: stream, command: '"' + process.execPath + '" "' + file + '" status', onReading() { calls++; } });
  const { pid } = JSON.parse(result.stdout);
  process.kill(pid);
  assert.equal(result.exitCode, 0);
  assert.ok(Date.now() - started < 12000);
  assert.equal(stream.destroyed, true);
  await setImmediate();
  assert.equal(calls, 0);
});

test('F7 stream large inputs to the command but cap collection', async () => {
  const file = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
  const command = '"' + process.execPath + '" "' + file + '" count';
  let calls = 0;
  for (const size of [256 * 1024, 256 * 1024 + 1, 1024 * 1024, 3 * 1024 * 1024]) {
    const stream = Readable.from((function* () {
      yield Buffer.from(input);
      for (let n = size - input.length; n > 0; n -= 8192) yield Buffer.alloc(Math.min(n, 8192), 32);
    })());
    const result = await runStatusLine({ input: stream, command, onReading() { calls++; } });
    assert.equal(result.stdout.toString(), String(size));
    await setImmediate();
    assert.equal(calls, 1);
  }
});
