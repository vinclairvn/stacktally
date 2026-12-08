import { commit, save as flush } from './lib/api.js';
import { g3, h, ic } from './lib/dom.js';
import { t } from './lib/i18n.js';
import { keepUnknown, moveStep, moveTo, normalizeLayout, packRows, rowIsShort, savedFor, setHidden, setWidth, stackGroups, uiWith, withWidth } from './lib/layout.js';
import { render } from './render.js';
import { $app, S } from './state.js';

// ---------- arrange mode: every page is a list of blocks; the saved layout (settings.ui.layout[page]) orders, resizes and hides them ----------
// A page hands over its blocks as [{ id, w, html, stretch }]: html is the finished block, whose root element carries its column class (s1, s2 or s3).
// Without a saved layout the page looks exactly as the code built it.
function nameOf(html, id) {
  var m = /<h2>(.*?)<\/h2>/.exec(html) || /class="k">(.*?)<\/div>/.exec(html) || /<h3[^>]*>(.*?)<\/h3>/.exec(html);
  return m ? m[1].replace(/<[^>]+>/g, '').trim() || id : id;
}
function layoutOf(page, defs) { return normalizeLayout(savedFor(S.db.settings && S.db.settings.ui, page), defs.map(function (d) { return { id: d.id, w: d.w, hidden: d.hidden }; })); }
export function arrange(page, defs) {
  remember(page, defs);
  var layout = layoutOf(page, defs), by = Object.create(null), edit = S.arrange === page;
  defs.forEach(function (d) { by[d.id] = d; });
  var visible = layout.filter(function (b) { return !b.hidden; }).map(function (b) { return { id: b.id, w: b.w, stack: by[b.id].stack === true }; });
  var rows = packRows(stackGroups(visible)).map(function (row, i, all) {
    var inner = row.map(function (g) {
      var parts = g.items.map(function (b) { var d = by[b.id], html = withWidth(d.html, b.w); return edit ? wrap(d, b, html) : html; }).join('');
      return g.items.length > 1 ? '<div class="col-r s' + g.w + '">' + parts + '</div>' : parts;
    }).join('');
    var stretch = row.some(function (g) { return g.items.some(function (b) { return by[b.id].stretch; }); });
    var fit = row.some(function (g) { return g.items.some(function (b) { return by[b.id].fit; }); }); // a block that fits its content (the hints beside the calendar): the row does not stretch it
    return g3(inner, (stretch ? 'stretch' : '') + (fit ? ' start' : '') + (rowIsShort(all, i) ? ' flexrow' : ''));
  }).join('');
  if (!edit) return rows;
  var hid = layout.filter(function (b) { return b.hidden; });
  return rows + '<div class="ab-end" data-ab-end="1"></div>' + (hid.length ? '<div class="ab-hidden">' + hid.map(function (b) {
    return '<div class="ab-ghost"><span class="ab-h" aria-hidden="true">' + ic('grip') + '</span><span class="ab-name">' + t('arr.hidden', { name: h(nameOf(by[b.id].html, b.id)) }) + '</span><button class="btn sm" data-act="ab-show" data-v="' + h(b.id) + '">' + ic('eye') + t('arr.show') + '</button></div>';
  }).join('') + '</div>' : '');
}
// In arrange mode the controls sit in the block's own header row (handle first, eye and 1/2/3 at the end); a block with no header gets a thin bar.
function wrap(d, b, html) {
  var name = nameOf(d.html, d.id), id = h(b.id);
  var seg = [1, 2, 3].map(function (n) { return '<button data-act="ab-w" data-id="' + id + '" data-v="' + n + '" class="' + (b.w === n ? 'on' : '') + '" aria-pressed="' + (b.w === n) + '" aria-label="' + h(t('arr.width', { n: n })) + '">' + n + '</button>'; }).join('');
  var handle = '<button class="ab-h" data-ab-handle="' + id + '" aria-label="' + h(t('arr.drag', { name: name })) + '" title="' + h(t('arr.drag', { name: name })) + '">' + ic('grip') + '</button>';
  var ctl = '<span class="ab-ctl"><button class="btn sm ab-eye" data-act="ab-hide" data-v="' + id + '" title="' + h(t('arr.hide')) + '" aria-label="' + h(t('arr.hide')) + '">' + ic('eye') + '</button><span class="seg ab-seg" role="group" aria-label="' + h(t('arr.cols')) + '">' + seg + '</span></span>';
  var bar = '';
  if (/<div class="sh"/.test(html) && html.indexOf('<i class="sh-line"></i>') >= 0) html = html.replace(/<div class="sh"[^>]*>/, function (m) { return m + handle; }).replace('<i class="sh-line"></i>', function () { return '<i class="sh-line"></i>' + ctl; });
  else bar = '<div class="ab-bar">' + handle + '<span class="ab-sp"></span>' + ctl + '</div>';
  return '<div class="ab s' + b.w + '" data-bid="' + id + '" draggable="true">' + bar + '<div class="ab-body">' + html + '</div></div>';
}
// ---------- saving: one setting op through the normal commit path ----------
function save(page, list, msg) { return commit([{ op: 'setting', key: 'ui', value: uiWith(S.db.settings && S.db.settings.ui, page, list), note: t('arr.note', { page: page }) }], msg); }
var CUR = {}; // page -> the blocks the page built on its last render (so a click can work on the layout without rebuilding the page)
function remember(page, defs) { CUR[page] = defs.map(function (d) { return { id: d.id, w: d.w, hidden: d.hidden }; }); }
function current() { var p = S.view; return CUR[p] ? { page: p, defs: CUR[p] } : null; }
function change(fn, refocus) {
  var c = current(); if (!c) return;
  var list = fn(layoutOf(c.page, c.defs)); if (!list) return;
  list = keepUnknown(savedFor(S.db.settings && S.db.settings.ui, c.page), list);
  if (save(c.page, list) && refocus) setTimeout(function () { var el = document.querySelector('[data-ab-handle="' + refocus + '"]'); if (el) el.focus(); }, 0);
}
export function enterArrange() { S.arrange = S.view; render(); }
export function leaveArrange() { S.arrange = null; render(); flush(); } // Done writes the layout at once, it does not wait for the autosave
export function resetArrange() { var c = current(); if (c) save(c.page, null, t('arr.reset_done')); }
export function arrangeAct(act, a) {
  if (act === 'arrange') enterArrange();
  else if (act === 'ab-done') leaveArrange();
  else if (act === 'ab-reset') resetArrange();
  else if (act === 'ab-w') change(function (l) { return setWidth(l, a.dataset.id, +a.dataset.v); });
  else if (act === 'ab-hide') change(function (l) { return setHidden(l, a.dataset.v, true); });
  else if (act === 'ab-show') change(function (l) { return setHidden(l, a.dataset.v, false); });
  else return false;
  return true;
}
// ---------- keyboard: arrow keys on a focused handle move the block ----------
document.addEventListener('keydown', function (e) {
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
