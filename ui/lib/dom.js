import { t } from './i18n.js';
import { plainPrimary } from './layout.js';
import { S } from '../state.js';
// ---------- helpers ----------
export function h(s) { return s == null ? '' : String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
export function ic(name) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>'; }
var ICONS = {
  chat: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>', // lucide message-circle
  send: '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>', // lucide send
  chev_d: '<path d="m6 9 6 6 6-6"/>', // lucide chevron-down
  today: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  ai: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/>',
  accounts: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 7.5l8.5 6 8.5-6"/>',
  subs: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  domains: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
  cards: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19"/><path d="M6 15h4"/>',
  txns: '<path d="M4 7h13"/><path d="M14 4l3 3-3 3"/><path d="M20 17H7"/><path d="M10 14l-3 3 3 3"/>',
  projects: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
  verify: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  settings: '<path d="M4 6h9"/><path d="M19 6h1"/><circle cx="16" cy="6" r="2.5"/><path d="M4 12h2"/><path d="M12 12h8"/><circle cx="9" cy="12" r="2.5"/><path d="M4 18h11"/><circle cx="18" cy="18" r="2.5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
  download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  ext: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2z"/><circle cx="16" cy="14.5" r="1.2"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  alert: '<path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/>',
  chev_l: '<path d="M15 6l-6 6 6 6"/>',
  chev_r: '<path d="M9 6l6 6-6 6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18"/><path d="M8 2.5v4M16 2.5v4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.8-3.5L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8 8 0 0 0 14.8 3.5L21 14"/><path d="M21 20v-6h-6"/>',
  doc: '<path d="M6 2.5h8l4 4V21H6z"/><path d="M14 2.5V7h4"/><path d="M9 12h6M9 16h6"/>',
  ledger: '<path d="M4 20V11"/><path d="M10 20V4"/><path d="M16 20v-6"/><path d="M21 20V8"/><path d="M3 20.5h19"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
  gauge: '<path d="M4.5 18a9 9 0 1 1 15 0"/><path d="M12 14l4-5"/><path d="M12 14v.01"/>',
  grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
  eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  tag: '<path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r="1.2"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
  receipt: '<path d="M5 3v18l2.5-1.5L10 21l2-1.5 2 1.5 2.5-1.5L19 21V3l-2.5 1.5L14 3l-2 1.5L10 3 7.5 4.5z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
  users: '<circle cx="8" cy="8.5" r="3"/><path d="M2.5 20c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M15 15.2c.6-.3 1.3-.4 2-.4 2.2 0 3.9 1.5 4.5 4.2"/>',
  landmark: '<path d="M3 9.5L12 4l9 5.5"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8"/><path d="M3 20.5h18"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
  arrange: '<rect x="3" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3.5" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="14" width="7.5" height="6.5" rx="1.5"/><path d="M14 18l2.2 2.2 4.3-4.8"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  power_off: '<path d="M18.36 6.64A9 9 0 0 1 20.77 15"/><path d="M6.16 6.16a9 9 0 1 0 12.68 12.68"/><path d="M12 2v4"/><path d="m2 2 20 20"/>',
  shield_q: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M9.1 9a3 3 0 0 1 5.82 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
  rows: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>'
};
var LOGO = '<img src="assets/brand/stacktally.svg" width="36" height="36" alt="stacktally" style="display:block">';
export function copyBtn(text, title) { return text ? '<button class="ib" data-act="copy" data-v="' + h(text) + '" title="' + h(title || t('dom.copy')) + '" aria-label="' + h(title || t('dom.copy')) + '">' + ic('copy') + '</button>' : ''; }
export function extBtn(url, title) { url = core.safeUrl(url); return url ? '<a class="ib" data-act="ext" href="' + h(url) + '" target="_blank" rel="noopener" title="' + h(title || t('dom.open')) + '" aria-label="' + h(title || t('dom.open')) + '">' + ic('ext') + '</a>' : ''; }
export function copyable(text) { return '<span class="copyable"><span title="' + h(text) + '">' + h(text) + '</span>' + copyBtn(text, t('dom.copy_x', { text: text })) + '</span>'; } // muted, each at least 6:1 on white
export function toast(msg) { var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600); }
// ---------- glance building blocks ----------
// Keep a multi-step dialog alive across autosave renders. The native modal handles
// focus containment, Escape and inert background controls.
export function openDialog(trigger, cls) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal local-dialog ' + cls;
  dialog.setAttribute('aria-labelledby', 'local-title');
  document.body.appendChild(dialog);
  dialog.addEventListener('keydown', e => e.stopPropagation());
  dialog.addEventListener('cancel', e => { if (dialog.busy) e.preventDefault(); });
  dialog.addEventListener('click', e => {
    if (!dialog.busy && (e.target.closest('[data-dismiss]') || (e.target === dialog && !dialog.matches(':hover')))) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (!trigger.isConnected && trigger.id && !S.modal) (document.getElementById(trigger.id) || document.getElementById('ai-refresh'))?.focus();
  });
  return dialog;
}
// One question in the app's own dialog. A delete is red and names what goes; the safe button comes first and has the focus.
export function ask({ title, note, yes, danger }, done) {
  const dialog = openDialog(document.activeElement || document.body, 'ask-box');
  dialog.innerHTML = '<form class="form"><h2 id="local-title">' + h(title) + '</h2>' + (note ? '<p>' + h(note) + '</p>' : '') +
    '<div class="modal-f"><button type="button" class="btn" data-dismiss autofocus>' + h(t(danger ? 'ask.keep' : 'ed.cancel')) + '</button><button class="btn ' + (danger ? 'danger sure' : 'pri') + '">' + h(yes) + '</button></div></form>';
  dialog.querySelector('form').onsubmit = e => { e.preventDefault(); dialog.close(); done(); };
  dialog.showModal();
}
// Section header: icon tile + title + count pill (colour = meaning) + hairline + action. One anatomy on every page.
var SC = { wallet: 'money', trend: 'money', ledger: 'money', subs: 'money', ai: 'g-ai', txns: 'money', cal: 'up', list: 'todo', alert: 'todo', search: 'todo', domains: 'g-domains', globe: 'g-domains', accounts: 'acct', cards: 'acct', projects: 'acct', refresh: 'claude', gauge: 'g-ai', check: 'save', doc: 'data', settings: 'data', folder: 'data', download: 'data', sun: 'data' };
export function sectionHead(icon, title, count, tone, right, id, sc) {
  var isIc = !!ICONS[icon], tile = isIc ? ic(icon) : icon;
  return '<div class="sh"' + (id ? ' id="' + id + '"' : '') + '><span class="sh-ic ' + (isIc ? 'sc-' + (sc || SC[icon] || 'data') : 'lg') + '">' + tile + '</span><h2>' + h(title) + '</h2>' + (count != null && count !== '' ? '<span class="cnt ' + (tone || '') + '">' + h(count) + '</span>' : '') + '<i class="sh-line"></i>' + (right || '') + '</div>';
}
export function okLine(text) { return '<div class="ok-line">' + ic('check') + '<span>' + h(text || t('ok.nothing')) + '</span></div>'; }
// A long list shows its first rows and one button for the rest, so what stands below it stays within reach. key: which list; rest: a text about the hidden rows.
export function folded(key, rows, max, rest) {
  if (rows.length <= max + 1) return rows.join('');
  var open = !!S.unfolded[key];
  return (open ? rows : rows.slice(0, max)).join('') + '<button type="button" class="linkbtn fold" data-act="unfold" data-v="' + h(key) + '" aria-expanded="' + open + '">' + h(open ? t('today.collapse') : t('dom.show_more', { n: rows.length - max }) + (rest ? ' \u00b7 ' + rest : '')) + '</button>';
}
export function shLink(href, text) { return '<a class="sh-a" href="' + h(href) + '">' + h(text) + ' →</a>'; }
// ---------- layout helpers: one 3-column grid; every block spans 1, 2 or 3 columns ----------
export function g3(inner, cls) { return '<div class="g3 ' + (cls || '') + '">' + inner + '</div>'; }
export function blk(span, inner, cls, attrs) { return '<section class="blk s' + span + ' ' + (cls || '') + '"' + (attrs || '') + '>' + inner + '</section>'; }
// Every page head carries the "Arrange page" button; in arrange mode a sticky bar sits above the head: Reset, "Done" (the page's only primary) and "Add block" (see ui/arrange.js).
function arrangeButton() {
  return S.db && S.arrange !== S.view ? '<button class="btn" data-act="arrange">' + ic('arrange') + t('arr.button') + '</button>' : '';
}
export function pageHead(title, lede, acts) {
  var on = S.arrange && S.arrange === S.view, btn = arrangeButton();
  var bar = on ? '<div class="ab-top" role="region" aria-label="' + h(t('arr.title')) + '"><span class="ab-top-ic">' + ic('arrange') + '</span><div class="ab-top-t"><b>' + t('arr.title') + '</b><small>' + t('arr.hint') + '</small></div><div class="ab-top-a"><button class="btn quiet" data-act="ab-reset">' + t('arr.reset') + '</button><button class="btn pri" data-act="ab-done">' + ic('check') + t('arr.done') + '</button><button class="btn" data-act="ab-open">' + ic('plus') + t('arr.add_block') + '</button></div></div>' : '';
  if (on && acts) acts = plainPrimary(acts);
  return bar + '<div class="ph"><div><h1>' + h(title) + '</h1>' + (lede ? '<p class="lede">' + lede + '</p>' : '') + '</div>' + (acts || btn ? '<div class="acts">' + (acts || '') + btn + '</div>' : '') + '</div>';
}
export function lrow(logo, title, sub, right, open, cls) { return '<div class="lr ' + (cls || '') + '"' + (open ? ' data-open="' + h(open) + '"' : '') + '>' + logo + '<div class="tw"><b title="' + h(String(title).replace(/<[^>]+>/g, '')) + '">' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + (right ? '<div class="r">' + right + '</div>' : '') + '</div>'; }
export function kpi(k, v, s, cls, href, icon, extra) { return '<div class="kpi ' + (cls || '') + '"' + (href ? ' style="cursor:pointer" data-go="' + href + '"' : '') + '><span class="kic">' + ic(icon || 'wallet') + '</span><div class="k">' + h(k) + '</div><div class="v num">' + h(v) + '</div><div class="s" title="' + h(s) + '">' + h(s) + '</div>' + (extra || '') + '</div>'; }
export function copyText(v) {
  var done = function () { toast(t('dom.copied', { v: v })); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(done, fallback); else fallback();
  function fallback() { var ta = document.createElement('textarea'); ta.value = v; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { prompt(t('dom.copy_manual'), v); } ta.remove(); }
}
// The figures of a page are of one kind, so they are one block with engraved lines between them. was: the ids of the tiles it replaced, for a layout saved before.
export function figures(was, tiles) { return { id: 'money', was: was, w: 3, html: blk(3, '<div class="figs">' + tiles.join('') + '</div>', '', ' data-name="' + h(t('figs.name')) + '"') }; }
