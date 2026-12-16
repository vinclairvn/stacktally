import { commit, save as flush, undoable } from './lib/api.js';
import { g3, h, ic } from './lib/dom.js';
import { has, t } from './lib/i18n.js';
import { addList, keepUnknown, moveStep, moveTo, normalizeLayout, packRows, placeBlock, plainPrimary, rowIsShort, savedFor, setHidden, setWidth, sizeName, stackGroups, uiWith, withWidth } from './lib/layout.js';
import { render } from './render.js';
import { $app, S } from './state.js';

// ---------- arrange mode: every page is a list of blocks; the saved layout (settings.ui.layout[page]) orders, resizes and hides them ----------
// A page hands over its blocks as [{ id, w, html, stretch, desc, hidden }]: html is the finished block, whose root element carries its column class (s1, s2 or s3).
// desc is an optional i18n key for the one-line description in the "Add block" panel (else the key blk.<page>.<id>, else the block's name).
// "Remove" (the - button) only hides a block (its data is untouched); the empty slot it leaves stays on the page until Done, and "Add block" fills it.
// Without a saved layout the page looks exactly as the code built it.
function unesc(x) { return x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); }
function nameOf(html, id) {
  var m = / data-name="(.*?)"/.exec(html) || /<h2>(.*?)<\/h2>/.exec(html) || /class="k">(.*?)<\/div>/.exec(html) || /<h3[^>]*>(.*?)<\/h3>/.exec(html);
  return m ? unesc(m[1].replace(/<[^>]+>/g, '')).trim() || id : id;
}
// The icon of a block: the one on its section head (or KPI tile); a block with a logo or none gets the grid icon.
function iconOf(html) {
  var m = /<span class="(?:sh-ic [^"]*|kic)"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true">(.*?)<\/svg>/.exec(html);
  return m ? '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + m[1] + '</svg>' : ic('grid');
}
function layoutOf(page, defs) { return normalizeLayout(savedFor(S.db.settings && S.db.settings.ui, page), defs.map(function (d) { return { id: d.id, w: d.w, hidden: d.hidden, was: d.was }; })); }
var GAPS = []; // ids removed in this arrange session: each leaves an empty slot until Done
var ADD = false; // the "Add block" panel is open
function liveGaps(layout) { return layout.filter(function (b) { return b.hidden && GAPS.indexOf(b.id) >= 0; }).map(function (b) { return b.id; }); }
export function arrange(page, defs) {
  remember(page, defs);
  var layout = layoutOf(page, defs), by = Object.create(null), edit = S.arrange === page, gaps = edit ? liveGaps(layout) : [];
  defs.forEach(function (d) { by[d.id] = d; });
  var visible = layout.filter(function (b) { return !b.hidden || gaps.indexOf(b.id) >= 0; }).map(function (b) { return { id: b.id, w: b.w, stack: by[b.id].stack === true, gap: b.hidden }; });
  var rows = packRows(stackGroups(visible)).map(function (row, i, all) {
    var inner = row.map(function (g) {
      var parts = g.items.map(function (b) { var d = by[b.id]; if (b.gap) return gapSlot(b.w, b.id); var html = withWidth(d.html, b.w); return edit ? wrap(d, b, plainPrimary(html)) : html; }).join('');
      return g.items.length > 1 ? '<div class="col-r s' + g.w + '">' + parts + '</div>' : parts;
    }).join('');
    var stretch = row.some(function (g) { return g.items.some(function (b) { return by[b.id].stretch; }); });
    var fit = row.some(function (g) { return g.items.some(function (b) { return by[b.id].fit; }); }); // a block that fits its content (the hints beside the calendar): the row does not stretch it
    return g3(inner, (stretch ? 'stretch' : '') + (fit ? ' start' : '') + (rowIsShort(all, i) ? ' flexrow' : ''));
  }).join('');
  if (!edit) return rows;
  if (!visible.length) rows = g3(gapSlot(3, ''), '');
  return rows + '<div class="ab-end" data-ab-end="1"></div>';
}
// The empty place of a removed block (or of a page with no block at all): it opens the "Add block" panel.
function gapSlot(w, id) {
  return '<button type="button" class="ab-gap s' + w + '" data-act="ab-open" data-gap="' + h(id) + '"><span class="ab-gap-ic">' + ic('plus') + '</span><b>' + t('arr.gap_title') + '</b><small>' + t('arr.gap_hint') + '</small></button>';
}
// In arrange mode each block sits in a dashed frame with a bar on top: drag handle on the left; size S/M/L and the "-" (remove) button on the right.
function wrap(d, b, html) {
  var name = nameOf(d.html, d.id), id = h(b.id);
  var seg = [1, 2, 3].map(function (n) { return '<button type="button" data-act="ab-w" data-id="' + id + '" data-v="' + n + '" class="' + (b.w === n ? 'on' : '') + '" aria-pressed="' + (b.w === n) + '" aria-label="' + h(t('arr.width', { n: n })) + '" title="' + h(t('arr.width', { n: n })) + '">' + sizeName(n) + '</button>'; }).join('');
  var handle = '<button type="button" class="ab-h" data-ab-handle="' + id + '" aria-label="' + h(t('arr.drag', { name: name })) + '" title="' + h(t('arr.drag', { name: name })) + '">' + ic('grip') + '</button>';
  var rm = '<button type="button" class="ib ab-rm" data-act="ab-rm" data-v="' + id + '" aria-label="' + h(t('arr.remove', { name: name })) + '" title="' + h(t('arr.remove', { name: name })) + '">\u2212</button>';
  var bar = '<div class="ab-bar">' + handle + '<span class="ab-seg" role="group" aria-label="' + h(t('arr.cols')) + '">' + seg + '</span>' + rm + '</div>';
  return '<div class="ab s' + b.w + '" data-bid="' + id + '" draggable="true">' + bar + '<div class="ab-body">' + html + '</div></div>';
}
// ---------- the "Add block" panel (a drawer on the right) ----------
export function arrangeDrawer() {
  var c = S.arrange && S.arrange === S.view && ADD ? CUR[S.view] : null; if (!c) return '';
  var layout = layoutOf(c.page, c.defs), by = Object.create(null), nav = 'nav.' + c.page, pg = has(nav) ? t(nav) : t('arr.this_page');
  c.defs.forEach(function (d) { by[d.id] = d; });
  var rows = addList(layout, c.defs).map(function (x) {
    var d = by[x.id], name = nameOf(d.html, d.id), key = d.desc || 'blk.' + c.page + '.' + d.id, desc = has(key) ? t(key) : name;
    var act = x.shown ? '<span class="chip green abd-on">' + ic('check') + t('arr.added') + '</span>' : '<button type="button" class="btn sm" data-act="ab-add" data-v="' + h(x.id) + '" aria-label="' + h(t('arr.add_named', { name: name })) + '">' + t('arr.add') + '</button>';
    return '<li class="abd-row' + (x.shown ? ' on' : '') + '"><span class="abd-ic" aria-hidden="true">' + iconOf(d.html) + '</span><div class="abd-t"><b>' + h(name) + '</b><small>' + h(desc) + '</small></div>' + act + '</li>';
  }).join('');
  return '<div class="scrim" data-act="ab-close"></div><aside class="drawer abd" role="dialog" aria-labelledby="abd-h"><div class="drawer-h"><div class="abd-hd"><h2 id="abd-h">' + t('arr.add_title') + '</h2><p>' + h(t('arr.add_sub', { page: pg })) + '</p></div><button type="button" class="x" data-act="ab-close" aria-label="' + h(t('shell.close')) + '">\u00d7</button></div><div class="drawer-b"><ul class="abd-list">' + rows + '</ul></div></aside>';
}
// ---------- saving: one setting op through the normal commit path ----------
function op(page, list) { return { op: 'setting', key: 'ui', value: uiWith(S.db.settings && S.db.settings.ui, page, list), note: t('arr.note', { page: page }) }; }
function save(page, list, msg) { return commit([op(page, list)], msg); }
var CUR = {}; // page -> { page, defs } the blocks the page built on its last render (so a click can work on the layout without rebuilding the page)
function remember(page, defs) { CUR[page] = { page: page, defs: defs.map(function (d) { return { id: d.id, w: d.w, hidden: d.hidden, html: d.html, desc: d.desc }; }) }; }
function current() { var p = S.view; return CUR[p] ? CUR[p] : null; }
function listAfter(c, fn) { var list = fn(layoutOf(c.page, c.defs)); return list ? keepUnknown(savedFor(S.db.settings && S.db.settings.ui, c.page), list) : null; }
function change(fn, refocus) {
  var c = current(); if (!c) return;
  var list = listAfter(c, fn); if (!list) return;
  if (save(c.page, list) && refocus) setTimeout(function () { var el = document.querySelector('[data-ab-handle="' + refocus + '"]'); if (el) el.focus(); }, 0);
}
function defOf(c, id) { return c.defs.filter(function (d) { return d.id === id; })[0]; }
// "-": the block is hidden, its slot stays, and the toast offers Undo.
function remove(id) {
  var c = current(); if (!c || !defOf(c, id)) return;
  var list = listAfter(c, function (l) { return setHidden(l, id, true); }), name = nameOf(defOf(c, id).html, id), had = GAPS.indexOf(id) >= 0;
  if (!had) GAPS.push(id);
  if (!undoable([op(c.page, list)], t('arr.removed', { name: name }), { plain: true })) { if (!had) GAPS.splice(GAPS.indexOf(id), 1); return; }
  setTimeout(function () { var el = Array.prototype.filter.call(document.querySelectorAll('.ab-gap'), function (x) { return x.dataset.gap === id; })[0]; if (el) el.focus(); }, 0);
}
// "Add": a block that has its own empty slot goes back into it; any other goes into the first empty slot, or to the end of the page.
function add(id) {
  var c = current(); if (!c || !defOf(c, id)) return;
  var gaps = liveGaps(layoutOf(c.page, c.defs)), slot = gaps.indexOf(id) >= 0 ? id : gaps[0] || null, name = nameOf(defOf(c, id).html, id);
  GAPS = GAPS.filter(function (g) { return g !== slot && g !== id; }); // the slot is used up
  var ok = save(c.page, listAfter(c, function (l) { return placeBlock(l, id, slot); }), t('arr.add_done', { name: name }));
  if (!ok && slot) GAPS.push(slot);
  if (ok) setTimeout(function () { var el = Array.prototype.filter.call(document.querySelectorAll('.ab[data-bid]'), function (x) { return x.dataset.bid === id; })[0]; if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 0);
}
function openAdd() { ADD = true; render(); setTimeout(function () { var el = document.querySelector('.abd .x'); if (el) el.focus(); }, 0); }
function closeAdd() { ADD = false; render(); setTimeout(function () { var el = document.querySelector('[data-act="ab-open"]:not(.ab-gap)'); if (el) el.focus(); }, 0); }
export function enterArrange() { GAPS = []; ADD = false; S.arrange = S.view; render(); }
export function leaveArrange() { GAPS = []; ADD = false; S.arrange = null; render(); flush(); } // Done writes the layout at once, it does not wait for the autosave
export function resetArrange() { var c = current(); if (c) { GAPS = []; save(c.page, null, t('arr.reset_done')); } }
export function arrangeAct(act, a) {
  if (act === 'arrange') enterArrange();
  else if (act === 'ab-done') leaveArrange();
  else if (act === 'ab-reset') resetArrange();
  else if (act === 'ab-w') change(function (l) { return setWidth(l, a.dataset.id, +a.dataset.v); });
  else if (act === 'ab-rm') remove(a.dataset.v);
  else if (act === 'ab-open') openAdd();
  else if (act === 'ab-close') closeAdd();
  else if (act === 'ab-add') add(a.dataset.v);
  else return false;
  return true;
}
// ---------- keyboard: arrow keys on a focused handle move the block ----------
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && ADD && S.arrange) { e.preventDefault(); closeAdd(); return; }
  var hd = e.target.closest && e.target.closest('[data-ab-handle]'); if (!hd || !S.arrange) return;
  var d = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0; if (!d) return;
  e.preventDefault(); var id = hd.dataset.abHandle;
  change(function (l) { return moveStep(l, id, d); }, id);
});
// ---------- mouse: HTML5 drag; the slot (a dashed box the size of the block) stays on screen from the first move until the drop ----------
var drag = null; // { id, el, slot }
$app.addEventListener('dragstart', function (e) {
  var el = e.target.closest && e.target.closest('.ab[data-bid]'); if (!el || !S.arrange) return;
  var slot = document.createElement('div'); slot.className = 'ab-slot ' + (/\bs[123]\b/.exec(el.className) || ['s1'])[0]; slot.textContent = t('arr.drop_here');
  drag = { id: el.dataset.bid, el: el, slot: slot };
  e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', drag.id); } catch (x) { }
  el.parentNode.insertBefore(slot, el); // the slot takes the block's place at once; the block is taken out after the browser has made its drag picture
  setTimeout(function () { if (drag) el.classList.add('ab-drag'); }, 0);
});
$app.addEventListener('dragover', function (e) {
  if (!drag) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move';
  var over = e.target.closest && e.target.closest('.ab[data-bid]');
  if (over && over !== drag.el) {
    var r = over.getBoundingClientRect(), after = over.classList.contains('s3') ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    over.parentNode.insertBefore(drag.slot, after ? over.nextSibling : over);
  } else if (!over && e.target.closest) {
    var row = e.target.closest('.g3'); if (row && row !== drag.slot.parentNode && row.querySelector('.ab')) row.appendChild(drag.slot);
    else if (e.target.closest('[data-ab-end]')) { var rows = $app.querySelectorAll('.content .g3'); if (rows.length) rows[rows.length - 1].appendChild(drag.slot); }
  }
});
$app.addEventListener('drop', function (e) {
  if (!drag) return; e.preventDefault();
  var id = drag.id, slot = drag.el && drag.slot, after = Array.prototype.filter.call($app.querySelectorAll('.ab[data-bid]'), function (x) { return x !== drag.el && (slot.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING); })[0];
  drag = null;
  change(function (l) { return moveTo(l, id, after ? after.dataset.bid : null); }, id);
});
document.addEventListener('dragend', function () { if (!drag) return; drag = null; render(); });
