// B7: the group hues. The tokens in ui/app.css must be readable: -ink on -soft is text (4.5:1); -solid is a tile or a bar (3:1 against the card)
// and carries a white icon (3:1). Every tracking group has a tone; the chips, bars and charts read tokens, never a hex colour.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { core } from '../src/core/index.js';

globalThis.core = core;
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, documentElement: { dataset: {} }, querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { S } = await import('../ui/state.js');
const { GROUP_TONE, groupTone, groupChip, groupTile, groupDot, CUSTOM_TONE } = await import('../ui/lib/tracking.js');
const { statusChip, dueChip } = await import('../ui/lib/chips.js');

const css = fs.readFileSync(new URL('../ui/app.css', import.meta.url), 'utf8');
const block = (open) => { const i = css.indexOf(open); assert.ok(i >= 0, open); return css.slice(i, css.indexOf('\n}', i)); };
const light = block(':root{'), dark = block('[data-theme=dark]{');
const TONES = ['apps', 'ai', 'domains', 'bills', 'insurance', 'memberships', 'loans', 'custom'];
const tok = (blockText, name) => { const m = new RegExp('--' + name + ':(#[0-9A-Fa-f]{6})').exec(blockText); assert.ok(m, 'token ' + name); return m[1]; };
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

for (const [name, text] of [['light', light], ['dark', dark]]) {
  const card = tok(text, 'card');
  test('group tokens (' + name + '): ink on soft 4.5:1, solid against the card 3:1, a white icon on solid 3:1', () => {
    for (const g of TONES) {
      const ink = tok(text, 'g-' + g + '-ink'), soft = tok(text, 'g-' + g + '-soft'), solid = tok(text, 'g-' + g + '-solid');
      assert.ok(ratio(ink, soft) >= 4.5, g + ' ink on soft ' + ratio(ink, soft).toFixed(2));
      assert.ok(ratio(solid, card) >= 3, g + ' solid on the card ' + ratio(solid, card).toFixed(2));
      assert.ok(ratio('#FFFFFF', solid) >= 3, g + ' white on solid ' + ratio('#FFFFFF', solid).toFixed(2));
    }
  });
}

test('every tracking group has a tone with tokens and classes; a custom group takes the neutral one', () => {
  for (const g of core.TRACK_GROUPS) { assert.ok(TONES.includes(groupTone(g)), g); assert.equal(groupTone(g), GROUP_TONE[g]); }
  assert.equal(groupTone('grp_gym'), CUSTOM_TONE);
  for (const tone of TONES) { assert.ok(css.includes('.g-' + tone + '{'), 'class .g-' + tone); assert.ok(css.includes('.sc-g-' + tone + '{'), 'class .sc-g-' + tone); }
  assert.equal(new Set(core.TRACK_GROUPS.map(groupTone)).size, core.TRACK_GROUPS.length, 'built-in groups have different hues');
});

test('group chip, tile and dot carry the tone class, an icon and the name', () => {
  S.db = core.emptyDb(); S._ix = null;
  const chip = groupChip('memberships');
  assert.match(chip, /class="chip gchip g-memberships"/); assert.match(chip, /<svg/); assert.match(chip, /<span>Memberships<\/span>/);
  assert.match(groupTile('ai'), /class="gtile g-ai"><svg/);
  assert.match(groupDot('domains'), /gdot g-domains/);
});

test('status chips: one colour per urgency and always an icon', () => {
  const NOW = core.fromVN(2026, 12, 8, 10), real = Date.now; Date.now = () => NOW;
  try {
    const at = (n) => core.fromVN(2026, 12, 8 + n, 9);
    assert.match(dueChip(at(-2)), /chip red"><svg/);
    assert.match(dueChip(at(0)), /chip amber"><svg/);
    assert.match(dueChip(at(1)), /chip amber"><svg/);
    assert.match(dueChip(at(3)), /chip amber"><svg/);
    assert.match(dueChip(at(4)), /chip "><svg/, 'later than 3 days is neutral');
    assert.match(statusChip('green', 'OK'), /chip green"><svg/);
  } finally { Date.now = real; }
});

test('chips, bars and charts read tokens: no hex colour in the group and chart code', () => {
  for (const f of ['tracking', 'chips', 'rail', 'chart', 'calendar', 'dategroups']) {
    const src = fs.readFileSync(new URL('../ui/lib/' + f + '.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /#[0-9A-Fa-f]{6}\b/, f + '.js');
  }
  const strip = css.split('\n').filter((l) => /^\.k-(ai|domain|hosting|saas|wp|email|social|other)/.test(l)).join('\n');
  assert.ok(strip.length > 100); assert.doesNotMatch(strip, /background:#/, 'the chart strip fills come from the group tokens');
});
