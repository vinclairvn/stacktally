import { blk, g3, h, ic } from './dom.js';
import { t } from './i18n.js';

// ---------- illustrations: one picture per place in assets/illustrations/, each on its own teal ground, so the same file fits light and dark ----------
const SIZE = { welcome: [960, 1200], 'getting-started': [252, 252] };
export function ill(name) {
  const [w, hh] = SIZE[name] || [660, 495];
  return '<img class="ill ill-' + name + '" src="assets/illustrations/' + name + '.webp" width="' + w + '" height="' + hh + '" alt="" decoding="sync">';
}
// An empty page: the illustration, one sentence and one button (opens the form for the first record of this collection). Used when a collection has no record at all.
export function emptyState(name, textKey, btnKey, coll) {
  return g3(blk(3, '<div class="empty-state">' + ill(name) + '<div><p>' + h(t(textKey)) + '</p><button class="btn" data-act="new" data-c="' + h(coll) + '">' + ic('plus') + h(t(btnKey)) + '</button></div></div>'));
}
