// ---------- page layout: pure functions, no DOM ----------
// A layout is an ordered list [{ id, w, hidden }]: w = 1, 2 or 3 columns, hidden = block not shown.
// The page itself lists its blocks as defaults [{ id, w }] (what the code builds); a saved layout only re-orders, resizes or hides them.
var COLS = 3;
// A saved id is data: it is looked up only as an own key, so "constructor", "toString" and "__proto__" are ids like any other (and unknown ones).
function own(o, k) { return o != null && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); }
function idMap() { return Object.create(null); }
export function clampWidth(w, fallback) { return w === 1 || w === 2 || w === 3 ? w : (fallback === 1 || fallback === 2 || fallback === 3 ? fallback : COLS); }
// The saved list made safe against the blocks the page has now: unknown ids are dropped, repeats are dropped, a bad width or flag falls back
// to the default, and a block the saved list does not know yet is appended in its default place. Anything that is not a list = the default.
export function normalizeLayout(saved, defs) {
  var byId = idMap(), out = [];
  defs.forEach(function (d) { byId[d.id] = d; });
  if (Array.isArray(saved)) saved.forEach(function (s) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !own(byId, s.id) || out.some(function (o) { return o.id === s.id; })) return;
    out.push({ id: s.id, w: clampWidth(s.w, byId[s.id].w), hidden: s.hidden === true });
  });
  defs.forEach(function (d) { if (!out.some(function (o) { return o.id === d.id; })) out.push({ id: d.id, w: clampWidth(d.w, COLS), hidden: d.hidden === true }); });
  return out;
}
// A block marked "stack" that comes right after a block of the same width sits under it in the same column (the right-hand column of Today).
// items [{ id, w, stack }] -> groups [{ w, items: [...] }]; a moved or resized block that no longer matches simply stands alone.
export function stackGroups(items) {
  var groups = [];
  items.forEach(function (b) {
    var w = clampWidth(b.w, COLS), last = groups[groups.length - 1];
    if (b.stack && last && last.w === w) last.items.push(b); else groups.push({ w: w, items: [b] });
  });
  return groups;
}
// A row that is not the last one and has free columns (2 + 2 pushes the second block down and leaves a hole): the page lets its blocks share the row.
export function rowIsShort(rows, i) {
  return i < rows.length - 1 && rows[i].reduce(function (s, b) { return s + clampWidth(b.w, COLS); }, 0) < COLS;
}
// Visible blocks packed into rows of 3 columns: a block that does not fit the rest of the row starts the next row.
export function packRows(items) {
  var rows = [], cur = [], used = 0;
  items.forEach(function (b) {
    var w = clampWidth(b.w, COLS);
    if (used + w > COLS) { rows.push(cur); cur = []; used = 0; }
    cur.push(b); used += w;
  });
  if (cur.length) rows.push(cur);
  return rows;
}
function copy(list) { return list.map(function (b) { return { id: b.id, w: b.w, hidden: b.hidden === true }; }); }
// Move one block one step among the visible ones (dir -1 = earlier, +1 = later). Hidden blocks keep their place.
export function moveStep(layout, id, dir) {
  var list = copy(layout), i = list.findIndex(function (b) { return b.id === id; });
  if (i < 0) return list;
  var j = i + dir; while (j >= 0 && j < list.length && list[j].hidden) j += dir;
  if (j < 0 || j >= list.length) return list;
  var x = list[i]; list[i] = list[j]; list[j] = x;
  return list;
}
// Drop a block in front of another one (beforeId = null: at the end).
export function moveTo(layout, id, beforeId) {
  var list = copy(layout), i = list.findIndex(function (b) { return b.id === id; });
  if (i < 0 || id === beforeId) return list;
  var x = list.splice(i, 1)[0], j = beforeId == null ? -1 : list.findIndex(function (b) { return b.id === beforeId; });
  if (j < 0) list.push(x); else list.splice(j, 0, x);
  return list;
}
export function setWidth(layout, id, w) { return copy(layout).map(function (b) { return b.id === id ? { id: b.id, w: clampWidth(w, b.w), hidden: b.hidden } : b; }); }
export function setHidden(layout, id, hidden) { return copy(layout).map(function (b) { return b.id === id ? { id: b.id, w: b.w, hidden: hidden === true } : b; }); }
// A saved list written by the page keeps the entries of blocks the page did not build this time (a block of a group that is switched off is not rendered,
// but it is not forgotten): each one goes back right after the entry that preceded it in the saved list (at the start when none did).
export function keepUnknown(saved, list) {
  if (!Array.isArray(saved)) return list;
  var have = idMap(); list.forEach(function (b) { have[b.id] = true; });
  var out = list.map(function (b) { return b; }), seen = idMap();
  saved.forEach(function (s, i) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || own(have, s.id) || own(seen, s.id)) return;
    seen[s.id] = true;
    var at = 0;
    for (var j = i - 1; j >= 0; j--) { var p = saved[j], k = p && out.findIndex(function (b) { return b.id === p.id; }); if (k >= 0) { at = k + 1; break; } }
    out.splice(at, 0, { id: s.id, w: s.w, hidden: s.hidden === true });
  });
  return out;
}
// The saved list of one page from settings.ui (anything else = none).
export function savedFor(ui, page) { var l = ui && typeof ui === 'object' && ui.layout && typeof ui.layout === 'object' && own(ui.layout, page) ? ui.layout[page] : null; return Array.isArray(l) ? l : null; }
// settings.ui with one page's layout replaced (list = null: back to the default). The other pages and keys are kept.
export function uiWith(ui, page, list) {
  var out = ui && typeof ui === 'object' && !Array.isArray(ui) ? JSON.parse(JSON.stringify(ui)) : {};
  if (!out.layout || typeof out.layout !== 'object' || Array.isArray(out.layout)) out.layout = {};
  if (list) out.layout[page] = copy(list); else delete out.layout[page];
  return out;
}
// How many of a list of rows to keep so a block is not taller than a target. heights = the rows' heights, hFull = the block's height with all of them,
// target = the most the block may be. Returns the largest n with (hFull minus the rows after the first n) <= target; 0 when even no row is short enough.
export function fitCount(heights, hFull, target) {
  var after = 0, n = heights.length;
  for (; n > 0; n--) { if (hFull - after <= target) return n; after += heights[n - 1]; }
  return 0;
}
// A block's finished html carries its column class on the root element (s1, s2 or s3): the first one is swapped for the width the layout gives it.
export function withWidth(html, w) { return html.replace(/(^|[^A-Za-z0-9_-])s[123](?![A-Za-z0-9_-])/, function (m, pre) { return pre + 's' + clampWidth(w, COLS); }); }
