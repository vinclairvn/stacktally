// Onboarding and empty-state illustrations: small, self-contained, safe to inline.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'illustrations');
const NAMES = ['welcome', 'basics', 'track', 'plans', 'cards', 'reminders', 'getting-started', 'empty-domains', 'empty'];
const MAX_BYTES = 6 * 1024;
const PALETTE = ['#14213D', '#005267', '#FFB640', '#F28C6B', '#FFFAF2', '#E8E6E1'];

// Minimal well-formedness check: balanced, properly nested tags, one root, no stray text outside it.
function checkWellFormed(xml) {
  const body = xml.replace(/^\uFEFF/, '').replace(/^\s*<\?xml[^?]*\?>/, '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  let roots = 0;
  let last = 0;
  const re = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(body))) {
    const between = body.slice(last, m.index);
    if (/[<>]/.test(between)) throw new Error('malformed tag near: ' + between.trim().slice(0, 40));
    if (!stack.length && between.trim()) throw new Error('text outside the root element');
    last = re.lastIndex;
    const [, closing, name, , selfClosing] = m;
    if (closing) {
      if (stack.pop() !== name) throw new Error(`mismatched </${name}>`);
    } else {
      if (!stack.length && ++roots > 1) throw new Error('more than one root element');
      if (!selfClosing) stack.push(name);
    }
  }
  if (body.slice(last).trim()) throw new Error('unparsed content: ' + body.slice(last).trim().slice(0, 40));
  if (stack.length) throw new Error('unclosed <' + stack.pop() + '>');
  if (roots !== 1) throw new Error('no root element');
  return true;
}

test('the checker itself rejects broken markup', () => {
  assert.equal(checkWellFormed('<svg><g><path d="M0 0"/></g></svg>'), true);
  assert.throws(() => checkWellFormed('<svg><g></svg>'));
  assert.throws(() => checkWellFormed('<svg><path d="M0 0"></svg>'));
  assert.throws(() => checkWellFormed('<svg></svg><svg></svg>'));
  assert.throws(() => checkWellFormed('<svg><path d=M0/></svg>'));
});

test('the folder holds exactly the expected illustrations', () => {
  const files = fs.readdirSync(DIR).sort();
  assert.deepEqual(files, NAMES.map((n) => n + '.svg').sort());
});

for (const name of NAMES) {
  test(`${name}.svg is small, well-formed and free of active content`, () => {
    const file = path.join(DIR, name + '.svg');
    const xml = fs.readFileSync(file, 'utf8');
    assert.ok(Buffer.byteLength(xml) < MAX_BYTES, `${name}.svg is ${Buffer.byteLength(xml)} bytes`);
    checkWellFormed(xml);
    assert.match(xml, /^\s*<svg\b[^>]*\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"/, 'svg root with xmlns');
    assert.match(xml, /<svg\b[^>]*\sviewBox="0 0 \d+ \d+"/, 'viewBox present');
    assert.doesNotMatch(xml, /<script/i);
    assert.doesNotMatch(xml, /<foreignObject/i);
    assert.doesNotMatch(xml, /\son[a-z]+\s*=/i, 'no event handler attributes');
    assert.doesNotMatch(xml, /<image\b/i, 'no embedded raster');
    assert.doesNotMatch(xml, /data:/i, 'no data URIs');
    assert.doesNotMatch(xml, /javascript:/i);
    assert.doesNotMatch(xml, /<!DOCTYPE|<!ENTITY/i);
    // Any href must point inside the file.
    for (const m of xml.matchAll(/\s(?:xlink:)?href\s*=\s*"([^"]*)"/gi)) assert.match(m[1], /^#/, 'external href: ' + m[1]);
    assert.doesNotMatch(xml, /url\(\s*['"]?(?!#)/i, 'external url()');
    assert.doesNotMatch(xml, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/i, 'external address');
    assert.doesNotMatch(xml, /linearGradient|radialGradient/, 'flat shapes only');
  });

  test(`${name}.svg takes its colours from theme variables with brand fallbacks`, () => {
    const xml = fs.readFileSync(path.join(DIR, name + '.svg'), 'utf8');
    assert.match(xml, /var\(--ill-navy, #14213D\)/);
    // Every colour literal is the fallback inside var(), and belongs to the brand palette.
    const bare = xml.replace(/var\(--ill-[a-z-]+, (#[0-9A-Fa-f]{6})\)/g, (_, hex) => {
      assert.ok(PALETTE.includes(hex.toUpperCase()), 'off-palette colour ' + hex);
      return '';
    });
    assert.doesNotMatch(bare, /(?<!&)#[0-9A-Fa-f]{3,8}\b/, 'colour not wrapped in a theme variable');
  });

  test(`${name}.svg keeps one outline weight (2.5px root stroke, no thinner overrides)`, () => {
    const xml = fs.readFileSync(path.join(DIR, name + '.svg'), 'utf8');
    assert.match(xml.match(/<svg\b[^>]*>/)[0], /stroke-width="2\.5"/);
    for (const m of xml.matchAll(/stroke-width="([\d.]+)"/g)) assert.ok(Number(m[1]) >= 2.5, 'thin stroke ' + m[1]);
  });
}
