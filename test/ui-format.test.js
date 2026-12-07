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

test('fmtGuide: Vietnamese writes the currency code ("10 USD", "15,49 USD"); English keeps the symbol', async () => {
  const { fmtGuide } = await import('../ui/lib/format.js');
  setLang('vi');
  assert.match(fmtGuide(10, 'USD'), /^10\s*USD$/);
  assert.match(fmtGuide(15.49, 'USD'), /^15,49\s*USD$/);
  assert.ok(!fmtGuide(10, 'USD').includes('$'));
  setLang('en'); assert.equal(fmtGuide(10, 'USD'), '$10.00');
});

test('the Vietnamese wording of v16: "làm mới sau", "cập nhật … trước", "cả năm khoảng", "quy ra loại tiền báo cáo"', () => {
  assert.match(vi['aiq.resets_in'], /^làm mới sau /);
  assert.equal(vi['aiq.ago_meta'], 'cập nhật {ago}');
  assert.equal(vi['today.annual'], 'cả năm khoảng {v}');
  assert.match(vi['wz.budget_d'], /quy ra loại tiền báo cáo/);
  assert.equal(vi['wz.price_ph'], 'Giá'); assert.equal(en['wz.price_ph'], 'Price');
});
