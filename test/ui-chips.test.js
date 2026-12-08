// The card chip (ui/lib/chips.js): the narrow Today column shows the logo and the last 4 digits only; the label is the tooltip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, documentElement: { dataset: {} }, querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { S } = await import('../ui/state.js');
const { pmChip } = await import('../ui/lib/chips.js');
const { networkLogo } = await import('../ui/lib/logos.js');

function withCards(cards) {
  const EV = { op: 'upsert', c: 'evidence', id: 'ev_t', set: { type: 'manual', ref: 'test', capturedAt: '2026-12-07' } };
  S.db = core.applyOps(core.emptyDb(), [EV].concat(cards.map((c) => ({ op: 'upsert', c: 'paymentMethods', id: c.id, set: c.set, ev: 'ev_t' }))), 'test').db; S._ix = null;
}

test('pmChip short: logo and •last4 only, the label and bank in the title, no bank text', () => {
  withCards([{ id: 'pm_a', set: { label: 'Demo Everyday Visa', bank: 'Demo Bank', network: 'visa', last4: '5454', status: 'active' } }, { id: 'pm_b', set: { label: 'Gold', network: 'amex', last4: '1005', status: 'active' } }, { id: 'pm_c', set: { label: 'Other card', network: 'other', last4: '0001', status: 'active' } }]);
  const a = pmChip('pm_a', true);
  assert.match(a, /<span class="card-chip short" title="Demo Everyday Visa · Demo Bank">/);
  assert.match(a, /<img class="wm" src="assets\/logos\/visa\.svg" alt="Visa"> •5454<\/span>$/);
  assert.ok(!a.includes('Demo Bank</') && !/>Demo</.test(a), 'the bank is not printed in the cell');
  assert.match(pmChip('pm_b', true), /americanexpress\.svg/, 'Amex gets its logo, not tiny letters');
  assert.ok(!/<i>/.test(pmChip('pm_c', true)), 'an unknown network has no tiny text badge in the short chip');
  assert.match(pmChip('pm_a'), /Demo<|Demo •/, 'the long chip (Plans, Domains, Ledger) still prints the bank');
  assert.equal(pmChip('nope', true), '<span class="muted">—</span>');
});

test('network logos: Visa and Amex are cropped to the wordmark; Mastercard is not', () => {
  assert.match(networkLogo('visa'), /class="wm"/);
  assert.match(networkLogo('amex'), /class="wm"/);
  assert.ok(!/class="wm"/.test(networkLogo('mastercard')));
});

test('logoImg asks only for logo files the server listed; with no list it asks for every slug', async () => {
  const { logoImg, setLogoSet } = await import('../ui/lib/logos.js');
  setLogoSet(null);
  assert.match(logoImg('openai'), /<img src="logos\/openai\.svg"/, 'no list yet: every slug is requested');
  setLogoSet(['claude', 'mine']);
  assert.match(logoImg('claude'), /<img src="logos\/claude\.svg"/);
  assert.match(logoImg('mine'), /<img src="logos\/mine\.svg"/, 'a workspace logo in the list is requested');
  const none = logoImg('openai', '', { letter: 'O', color: '#333333' });
  assert.ok(!/<img/.test(none) && /mono/.test(none), 'not listed: the letter tile, no request');
  setLogoSet(null);
});
