import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureWorkspace } from '../src/server/store.js';
import { recordTurn, turnTotals } from '../src/server/turn-log.js';

test('counts unique turns and reports unknown tokens', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turns-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ensureWorkspace(dir);
  const at = '2026-01-02T00:00:00Z';
  const turn = { sourceId: 'src_a', accountId: 'acct_a', turnId: 'x', at, tokens: null };
  recordTurn(dir, turn);
  recordTurn(dir, turn);
  const { today } = turnTotals(dir, Date.parse(at)).acct_a;
  assert.equal(today.turns, 1);
  assert.equal(today.unknown, 1);
});

test('workspace midnight, partial seven-day totals, and late duplicate delivery', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turns-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  ensureWorkspace(dir);
  const at = Date.parse('2026-01-10T17:00:00Z'), day = 86400000;
  const tokens = { input: 10, cached: 6, output: 4, reasoning: 3, total: 14 };
  const turn = { sourceId: 'src_a', accountId: 'acct_a', turnId: 'today', at, tokens };
  for (const [turnId, time, counts] of [['outside', at - 7 * day, tokens], ['today', at, tokens],
    ['late', at - 6 * day, null], ['late', at - 6 * day, null], ['yesterday', at - 1, tokens]]) {
    recordTurn(dir, { ...turn, turnId, at: time, tokens: counts });
  }
  const { today, last7 } = turnTotals(dir, at).acct_a;
  assert.deepEqual(today, { turns: 1, unknown: 0, tokens });
  assert.deepEqual(last7, { turns: 3, unknown: 1, tokens: { input: 20, cached: 12, output: 8, reasoning: 6, total: 28 } });
  turnTotals(dir, at + 90 * day);
  const log = JSON.parse(fs.readFileSync(path.join(dir, '.stacktally', 'turns.json')));
  assert.deepEqual(log.days, []);
  assert.deepEqual(log.ids, {});
});
