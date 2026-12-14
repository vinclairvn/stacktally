// The empty Plans and Domains pages: what they offer, and that the offer is made of full rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import core from '../src/core/index.js';

const el = () => ({ dataset: {}, style: {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null });
globalThis.document = { ...el(), documentElement: el() };
globalThis.window = el();
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.core = core;
const { shelf, emptyPlans, emptyDomains } = await import('../ui/lib/empty.js');
const { TEMPLATES } = await import('../ui/lib/templates.js');

test('the shelf has full rows of three, 12 tiles at most, and something from every group that is on', () => {
  const all = Object.keys(TEMPLATES);
  for (const gs of [['apps'], ['apps', 'ai'], ['loans'], ['apps', 'ai', 'bills'], ['insurance', 'loans'], all, [], ['domains'], ['grp_own']]) {
    const s = shelf(gs);
    assert.ok(s.length >= 3 && s.length <= 12 && s.length % 3 === 0, gs + ' gives ' + s.length);
    assert.equal(new Set(s).size, s.length);
    for (const g of gs) if (TEMPLATES[g]) assert.ok(s.some(x => TEMPLATES[g].includes(x)), gs + ' shows ' + g);
  }
});
test('every tile opens the form of its service; the domain form asks for a name and a date', () => {
  const html = emptyPlans(['apps', 'ai']);
  assert.equal(html.match(/data-act="new-tpl"/g).length, 12);
  assert.ok(html.includes('data-v="netflix"') && html.includes('data-act="csv-open"'));
  assert.doesNotMatch(html, /data-g=/);
  assert.equal(emptyPlans(['grp_own']).match(/data-g="grp_own"/g).length, 12, 'the plan goes into the group of the page');
  assert.equal(emptyDomains().match(/<input /g).length, 2);
  const kept = emptyDomains({ name: 'linh"s.example', expiresAt: '2027-03-01' });
  assert.ok(kept.includes('value="linh&quot;s.example"') && kept.includes('value="2027-03-01"'), 'what was typed survives a redraw');
});
