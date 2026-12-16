import { t } from './i18n.js';

// ---------- browser tab: title with the to-do count, theme colour, favicon badge ----------
var THEME_COLOR = { light: '#FFFAF2', dark: '#0E1526' }; // the --page colours in app.css
var TITLE_KEY = { verify: 'verify.title' };
var base = null, badged = null, img = null, pendingRed = false;

// n = open to-dos, red = at least one is red, view = current page code, title = the name of a page that shows one group of plans
export function updateMeta(view, n, red, title) {
  if (typeof document === 'undefined') return;
  var name = title || t(TITLE_KEY[view] || 'nav.' + view);
  document.title = (n > 0 ? '(' + n + ') ' : '') + name + ' · stacktally';
  var th = document.documentElement.dataset.theme;
  if (THEME_COLOR[th]) document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', THEME_COLOR[th]); });
  setBadge(!!red);
}

function icons() { return Array.prototype.slice.call(document.querySelectorAll('link[rel="icon"]')); }
function setBadge(red) {
  pendingRed = red;
  var links = icons(); if (!links.length) return;
  if (!base) base = links.map(function (l) { return [l.getAttribute('href'), l.getAttribute('type'), l.getAttribute('sizes')]; });
  if (!red) { restore(links); return; }
  if (badged) { apply(links, badged); return; }
  if (img) return; // still loading; the onload applies the current state
  img = new Image();
  img.onload = function () {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'); if (!g) return;
    g.drawImage(img, 0, 0, 64, 64);
    g.beginPath(); g.arc(50, 14, 13, 0, 2 * Math.PI); g.fillStyle = '#FFFFFF'; g.fill();
    g.beginPath(); g.arc(50, 14, 10, 0, 2 * Math.PI); g.fillStyle = '#D92D20'; g.fill();
    try { badged = c.toDataURL('image/png'); } catch (e) { return; }
    if (pendingRed) apply(icons(), badged);
  };
  img.src = 'assets/brand/stacktally-icon.svg';
}
function apply(links, url) { links.forEach(function (l) { l.setAttribute('href', url); l.setAttribute('type', 'image/png'); l.removeAttribute('sizes'); }); }
function restore(links) {
  if (!base) return;
  links.forEach(function (l, i) { var b = base[i]; if (!b) return; l.setAttribute('href', b[0]); if (b[1]) l.setAttribute('type', b[1]); if (b[2]) l.setAttribute('sizes', b[2]); else l.removeAttribute('sizes'); });
}
