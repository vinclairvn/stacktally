import { blk, g3, h, ic } from './dom.js';
import { t } from './i18n.js';

// ---------- illustrations: the SVG files in assets/illustrations/, inlined so they follow the theme ----------
// An <img> cannot read the page's CSS variables; an inlined SVG can, so its colours (--ill-*, set in app.css for light and dark) change with the theme.
// The files are fetched once at start; until they have arrived ill() returns nothing, and the caller's render() is run again when they are in.
var NAMES = ['welcome', 'basics', 'track', 'plans', 'cards', 'reminders', 'getting-started', 'empty', 'empty-domains'];
var cache = {}, started = false;
export function loadIllustrations(done) {
  if (started) return; started = true;
  Promise.all(NAMES.map(function (n) {
    return fetch('assets/illustrations/' + n + '.svg', { cache: 'force-cache' }).then(function (r) { return r.ok ? r.text() : ''; }).then(function (x) { if (/^\s*<svg\b/.test(x)) cache[n] = x.replace(/^\s*<\?xml[^?]*\?>/, '').trim(); }).catch(function () { });
  })).then(function () { if (done) done(); });
}
// "<span class="ill ill-welcome">...svg...</span>", or '' while the file is not loaded (the page looks right without it)
export function ill(name) { return cache[name] ? '<span class="ill ill-' + name + '" aria-hidden="true">' + cache[name] + '</span>' : ''; }
// An empty page: the illustration, one sentence and one button (opens the form for the first record of this collection). Used when a collection has no record at all.
export function emptyState(name, textKey, btnKey, coll) {
  return g3(blk(3, '<div class="empty-state">' + ill(name) + '<div><p>' + h(t(textKey)) + '</p><button class="btn" data-act="new" data-c="' + h(coll) + '">' + ic('plus') + h(t(btnKey)) + '</button></div></div>'));
}
