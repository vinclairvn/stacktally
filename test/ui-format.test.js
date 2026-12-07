// The mark in front of a converted total (ui/lib/format.js): partial, unknown, estimated.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import en from '../ui/i18n/en.js';
import vi from '../ui/i18n/vi.js';

globalThis.core = core;
const { approx, partialNote } = await import('../ui/lib/format.js');
const { setLang } = await import('../ui/lib/i18n.js');

test('approx: a partial total is "≈" with a note, not "≥"; the other marks stay as they were', () => {
  assert.equal(approx({ partial: true, unknown: 2, estimated: true }), '≈ ');
  assert.equal(approx({ partial: true }), '≈ ');
  assert.equal(approx({ unknown: 1 }), '≥ ');
  assert.equal(approx({ unknown: 1, partial: false }), '≥ ');
  assert.equal(approx({ estimated: true }), '≈ ');
  assert.equal(approx({ estimated: false, unknown: 0 }), '');
  assert.equal(approx({}), '');
  assert.equal(approx(null), '');
  assert.equal(approx(undefined), '');
});

test('partialNote: the short word in both languages, empty when the total is not partial', () => {
  assert.equal(partialNote({}), '');
  assert.equal(partialNote({ partial: false }), '');
  assert.equal(partialNote(undefined), '');
  setLang('en'); assert.equal(partialNote({ partial: true }), 'partial');
  setLang('vi'); assert.equal(partialNote({ partial: true }), vi['fmt.partial']);
  setLang('en');
  assert.equal(en['fmt.partial'], 'partial');
  assert.equal(vi['fmt.partial'], 'chưa đủ');
});
