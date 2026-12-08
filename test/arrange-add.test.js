// Arrange mode (ui/arrange.js): remove with Undo, the empty slot, the "Add block" panel, S/M/L widths and the one amber primary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
const noop = () => {};
const created = [], timers = [];
const el = (id) => { const e = { id, addEventListener: noop, style: {}, dataset: {}, kids: [], appendChild(k) { e.kids.push(k); }, remove: noop, setAttribute: noop, removeAttribute: noop, focus: noop, querySelector: () => null, querySelectorAll: () => [], disabled: false, className: '' }; return e; };
const els = {};
globalThis.setTimeout = (fn) => { timers.push(fn); return timers.length; };
globalThis.clearTimeout = noop;
globalThis.window = { addEventListener: noop, scrollY: 0, scrollTo: noop };
globalThis.document = Object.assign(el(), { getElementById: (id) => els[id] || (els[id] = el(id)), documentElement: { dataset: {} }, createElement: () => { const e = el(); created.push(e); return e; }, createTextNode: (text) => ({ text }), body: el(), fonts: null, activeElement: null, title: '' });
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.alert = () => { throw new Error('a native alert was used'); };
globalThis.confirm = () => { throw new Error('a native confirm was used'); };

const { S } = await import('../ui/state.js');
const F = await import('../ui/lib/format.js');
const A = await import('../ui/arrange.js');
const D = await import('../ui/lib/dom.js');
const LY = await import('../ui/lib/layout.js');
const ST = await import('../ui/views/settings.js');
const { t, setLang } = await import('../ui/lib/i18n.js');

const EV = { op: 'upsert', c: 'evidence', id: 'ev_ui_manual', set: { type: 'manual', ref: 'test', capturedAt: '2026-12-07' } };
function load() {
  const db = core.applyOps(core.emptyDb(), [EV], 'test').db;
  S.db = db; S.base = db; S.baseRev = db.meta.revision; S.mode = 'none'; S.pending = []; S.view = 'settings'; S.arrange = null; S.bk = { list: [], keep: { backups: 30, days: 14, weeks: 8 }, rev: S.baseRev, loading: false, fail: false, confirm: null, err: null, wipe: '', busy: false };
  F.setReportCurrency('USD'); setLang('en');
  els.app.innerHTML = ''; // the page the last render writes
  ST.vSettings(); // the page builds its blocks once, as a render does
}
const ids = () => LY.savedFor(S.db.settings && S.db.settings.ui, 'settings').map((b) => b.id);
const entry = (id) => LY.savedFor(S.db.settings.ui, 'settings').find((b) => b.id === id);
const page = () => els.app.innerHTML;
const toastOf = () => created.filter((e) => e.className === 'toast undo').pop();
const undoBtn = () => toastOf().kids.find((k) => k.textContent === t('paid.undo'));
const click = (act, data) => assert.equal(A.arrangeAct(act, { dataset: data || {} }), true);
const count = (html, re) => (html.match(re) || []).length;

test('S, M and L are 1, 2 and 3 columns; the buttons carry the width and the saved layout keeps it', () => {
  load(); S.arrange = 'settings';
  const html = ST.vSettings();
  const bar = /<div class="ab s1" data-bid="data"[^>]*>(.*?)<div class="ab-body">/.exec(html)[1];
  assert.deepEqual([...bar.matchAll(/data-v="(\d)"[^>]*>([SML])<\/button>/g)].map((m) => m[1] + m[2]), ['1S', '2M', '3L']);
  assert.match(bar, /data-v="1" class="on" aria-pressed="true"/, 'the current width is pressed');
  assert.deepEqual([1, 2, 3].map(LY.sizeName), ['S', 'M', 'L']);
  click('ab-w', { id: 'data', v: '3' });
  assert.equal(entry('data').w, 3);
  assert.match(ST.vSettings(), /<div class="ab s3" data-bid="data"/);
});

test('arrange mode has one amber primary, Done; a page\'s own primary button turns into an ordinary one', () => {
  load(); S.arrange = 'settings';
  const head = D.pageHead('Settings', 'lede', '<button class="btn pri" data-act="new">Add account</button><button class="btn sm pri" data-act="x">Go</button>');
  assert.equal(count(head, /class="[^"]*\bpri\b/g), 1, 'only Done is primary');
  assert.match(head, /class="btn pri" data-act="ab-done"/);
  assert.match(head, /class="btn" data-act="ab-open"/, 'Add block is an outline button next to it');
  assert.match(head, /<button class="btn" data-act="new">/);
  assert.equal(count(ST.vSettings(), /class="[^"]*\bpri\b[^"]*"/g), 1, 'no block adds another');
  S.arrange = null;
  assert.match(D.pageHead('Settings', '', '<button class="btn pri" data-act="new">Add</button>'), /class="btn pri" data-act="new"/, 'outside arrange mode nothing changes');
});

test('remove hides the block, leaves a dashed slot until Done, and Undo brings it back', () => {
  load(); S.arrange = 'settings';
  click('ab-rm', { v: 'rates' });
  assert.equal(entry('rates').hidden, true, 'hidden, nothing else is touched');
  assert.deepEqual(S.db.settings.ui.layout.settings.filter((b) => b.hidden).map((b) => b.id), ['rates']);
  assert.equal(S.db.subscriptions.length, 0);
  assert.equal(count(page(), /class="ab-gap s\d"/g), 1, 'one empty slot');
  assert.equal(count(page(), /data-bid="rates"/g), 0, 'the block itself is gone from the page');
  const msg = toastOf().kids[0].text;
  assert.match(msg, /removed ·\s*$/);
  assert.ok(undoBtn(), 'the toast has an Undo button');
  undoBtn().onclick();
  assert.equal(LY.savedFor(S.db.settings && S.db.settings.ui, 'settings'), null, 'the layout is back to the default');
  assert.equal(count(page(), /class="ab-gap/g), 0);
  assert.equal(count(page(), /data-bid="rates"/g), 1);
});

test('Done drops the slots; Add fills a slot, the first one for a block that has none of its own, or goes to the end', () => {
  load(); S.arrange = 'settings';
  click('ab-rm', { v: 'rates' }); click('ab-rm', { v: 'look' });
  assert.equal(count(page(), /class="ab-gap s\d"/g), 2);
  click('ab-open'); // the panel
  assert.match(page(), /class="drawer abd"/);
  assert.equal(count(page(), /data-act="ab-add"/g), 2, 'the two removed blocks have an Add button');
  assert.ok(count(page(), /class="chip green abd-on"/g) >= 5, 'the others say Added');
  const before = ids().indexOf('look');
  click('ab-add', { v: 'look' });
  assert.equal(ids().indexOf('look'), before, 'a block with its own slot goes back where it was');
  assert.equal(entry('look').hidden, false);
  assert.equal(count(page(), /class="ab-gap s\d"/g), 1, 'its slot is used up, the other stays');
  assert.match(page(), /class="drawer abd"/, 'the panel stays open for the next one');
  A.leaveArrange();
  assert.equal(count(page(), /ab-gap|ab-bar/g), 0, 'after Done there are no slots and no arrange bars');
  assert.equal(S.arrange, null);
  // a block hidden earlier has no slot: it takes the slot of the block removed now, in the first place
  S.arrange = 'settings'; ST.vSettings();
  click('ab-rm', { v: 'data' }); click('ab-open');
  click('ab-add', { v: 'rates' });
  assert.equal(entry('rates').hidden, false);
  assert.equal(ids().indexOf('rates') + 1, ids().indexOf('data'), 'rates took the place in front of the removed data block');
  assert.equal(count(page(), /class="ab-gap s\d"/g), 0, 'the slot is used up');
  // no slot at all: the end of the page
  click('ab-add', { v: 'data' });
  assert.equal(ids().pop(), 'data');
  assert.equal(entry('data').hidden, false);
  click('ab-close');
  assert.doesNotMatch(page(), /class="drawer abd"/);
});

test('the panel lists the blocks that are shown (Added), the removed ones and the optional ones (hidden by the page)', () => {
  const defs = [{ id: 'a', w: 1, html: '<div class="s1"><div class="sh"><span class="sh-ic sc-money"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M1 1"/></svg></span><h2>Alpha &amp; Co</h2></div></div>' },
    { id: 'b', w: 2, hidden: true, desc: 'arr.hint', html: '<div class="s2"><h2>Beta</h2></div>' }, { id: 'c', w: 1, html: '<div class="s1"><h2>Gamma</h2></div>' }];
  load(); S.arrange = 'settings';
  A.arrange('settings', defs);
  click('ab-rm', { v: 'c' }); // a removed block is listed too
  A.arrange('settings', defs);
  assert.deepEqual(LY.addList(LY.normalizeLayout(LY.savedFor(S.db.settings.ui, 'settings'), defs), defs), [{ id: 'a', shown: true }, { id: 'b', shown: false }, { id: 'c', shown: false }], 'shown first, then the hidden ones in page order');
  click('ab-open'); // the panel is built from the blocks the page built last: the fake ones are put back after the render
  const drawer = (() => { A.arrange('settings', defs); return A.arrangeDrawer(); })();
  assert.match(drawer, /<b>Alpha &amp; Co<\/b>/);
  assert.match(drawer, /<span class="abd-ic" aria-hidden="true"><svg class="ic"/, 'the icon of the section head is on the tile');
  assert.match(drawer, /<li class="abd-row on">.*?Alpha.*?abd-on.*?Added/s);
  assert.match(drawer, /<b>Beta<\/b><small>Drag a block/, 'a desc key is used');
  assert.match(drawer, /<b>Gamma<\/b><small>Gamma<\/small>/, 'no description: the name');
  assert.equal(count(drawer, /data-act="ab-add"/g), 2);
});

test('layout helpers: placeBlock and plainPrimary', () => {
  const l = [{ id: 'a', w: 1, hidden: false }, { id: 'b', w: 1, hidden: true }, { id: 'c', w: 2, hidden: true }];
  assert.deepEqual(LY.placeBlock(l, 'c', 'a').map((b) => b.id + (b.hidden ? '-' : '+')), ['c+', 'a+', 'b-']);
  assert.deepEqual(LY.placeBlock(l, 'b', null).map((b) => b.id + (b.hidden ? '-' : '+')), ['a+', 'c-', 'b+']);
  assert.deepEqual(LY.placeBlock(l, 'zzz', 'a'), l);
  assert.equal(LY.plainPrimary('<a class="btn sm pri" href="#">x</a><i class="pri"></i><b class="btn">y</b>'), '<a class="btn sm" href="#">x</a><i class="pri"></i><b class="btn">y</b>');
});
