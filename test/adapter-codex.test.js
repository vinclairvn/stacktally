import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { codex } from '../src/adapters/index.js';

const fixture = fileURLToPath(new URL('./fixtures/adapters/app-server.js', import.meta.url));
const tool = mode => ({ file: process.execPath, args: [fixture, mode] });
const read = (mode, opts) => codex.collect({ tool: tool(mode), ...opts });
const expectedIdentity = createHash('sha256').update('codexmade-up').digest('hex').slice(0, 32);

test('detect and multi-bucket read with a stable identity', async () => {
  assert.deepEqual(await codex.detect({ tool: tool('multi') }), { installed: true, supported: true, version: '0.177.3' });
  const { reading, display } = await read('multi', { expectedIdentity });
  assert.deepEqual(display, { email: 'fake@example.invalid', plan: 'plus' });
  assert.deepEqual(reading, {
    v: 1, kind: 'usage', adapter: 'codex', identity: expectedIdentity,
    observedAt: new Date(reading.observedAt).toISOString(), allowed: false,
    windows: [
      { key: '5h', unit: 'percent', value: 22, minutes: 300, resetsAt: '1970-01-01T00:00:01.000Z' },
      { key: 'week', unit: 'percent', value: 90, minutes: 10080, resetsAt: null },
      { key: 'extra:m60', unit: 'percent', value: 0, minutes: 60, resetsAt: null },
      { key: 'extra:mnull', unit: 'percent', value: 5, minutes: null, resetsAt: null },
    ],
  });
});

test('weekly fallback omits absent windows and preserves unknowns', async () => {
  const { reading } = await read('missing');
  assert.equal(reading.identity, createHash('sha256').update('codexuser:first').digest('hex').slice(0, 32));
  assert.equal(reading.allowed, null);
  assert.deepEqual(reading.windows.map(w => w.key), ['week']);
});

test('use above the limit reads as 100 percent', async () => {
  assert.equal((await read('over')).reading.windows[0].value, 100);
});

test('only the selected home and allowlisted environment reach the provider', async t => {
  process.env.STACKTALLY_TEST_PRIVATE = 'omit';
  t.after(() => { delete process.env.STACKTALLY_TEST_PRIVATE; });
  assert.equal((await read('home', { home: fixture })).ok, true);
  assert.deepEqual(await read('home', { tool: null }), { ok: false, code: 'not_installed' });
});

for (const [mode, code] of Object.entries({ out: 'logged_out', key: 'not_subscription', swap: 'identity_changed',
  bad: 'malformed', garbage: 'malformed', huge: 'too_large', hang: 'timeout' })) {
  test('codex ' + mode, async () => {
    assert.deepEqual(await read(mode, mode === 'hang' ? { timeout: 500 } : {}), { ok: false, code });
  });
}

test('a binding requires a matching quota account', async () => {
  for (const mode of ['multi', 'missing']) {
    assert.deepEqual(await read(mode, { expectedIdentity: 'another' }), { ok: false, code: 'identity_changed' });
  }
});

test('F12 null is a bound identity during refresh', async () => {
  assert.deepEqual(await read('multi', { expectedIdentity: null }), { ok: false, code: 'identity_changed' });
});
