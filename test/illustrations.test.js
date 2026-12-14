// The app's pictures: exactly the ones a page uses, small, and with pixels only (no metadata).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const el = () => ({ dataset: {}, style: {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null });
globalThis.document = { ...el(), documentElement: el() };
globalThis.window = el();
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { ill } = await import('../ui/lib/ill.js');

const DIR = new URL('../assets/illustrations/', import.meta.url);
const NAMES = ['welcome', 'basics', 'track', 'plans', 'cards', 'getting-started', 'empty-domains', 'empty'];

test('the folder holds exactly the expected pictures', () => {
  assert.deepEqual(fs.readdirSync(DIR).sort(), NAMES.map(n => n + '.webp').sort());
});
for (const name of NAMES) {
  test(name + '.webp is small, has the size the page reserves for it and carries no metadata', () => {
    const b = fs.readFileSync(new URL(name + '.webp', DIR));
    assert.ok(b.length < 120 * 1024, name + ' is ' + b.length + ' bytes');
    assert.equal(b.toString('latin1', 0, 4) + b.toString('latin1', 8, 12), 'RIFFWEBP');
    const chunks = [];
    for (let i = 12; i < b.length; i += 8 + b.readUInt32LE(i + 4) + (b.readUInt32LE(i + 4) & 1)) chunks.push(b.toString('latin1', i, i + 4));
    assert.deepEqual(chunks, ['VP8 ']);
    const html = ill(name);
    assert.ok(html.includes('assets/illustrations/' + name + '.webp" width="' + (b.readUInt16LE(26) & 0x3fff) + '" height="' + (b.readUInt16LE(28) & 0x3fff) + '" alt=""'), html);
  });
}
