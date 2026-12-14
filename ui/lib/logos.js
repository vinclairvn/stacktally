import { h, ic } from './dom.js';
import { get } from './records.js';

var LOGOS = { pinterest: 'pinterest', tiktok: 'tiktok', facebook: 'facebook', instagram: 'instagram', threads: 'threads', youtube: 'youtube', claude: 'claude', chatgpt: 'openai', gmail: 'gmail', wordpress: 'wordpress' };
var PLAT = { pinterest: ['P', '#E60023'], tiktok: ['T', '#111111'], facebook: ['f', '#1877F2'], instagram: ['IG', '#E1306C'], threads: ['@', '#111111'], youtube: ['▶', '#FF0000'], claude: ['C', '#C96442'], chatgpt: ['G', '#10A37F'], x: ['X', '#111111'] };
// A workspace SVG is fetched with the API credential and displayed only as an image.
// No file, or one that fails to load: a white logo tile with the brand's letters in a muted colour taken from its name.
var BADLOGO = Object.create(null);
// The slugs the server has a file for (from /api/info). Until it is known, or when there is no server, every slug is requested; a missing one then falls back on the error listener below.
var HAVE = null;
var privateUrls = new Map();
export async function setLogoSet(list, workspace = [], request) {
  HAVE = Array.isArray(list) ? new Set(list) : null;
  const previous = privateUrls, next = new Map();
  privateUrls = next;
  for (const url of previous.values()) if (url) URL.revokeObjectURL(url);
  await Promise.all(workspace.map(async slug => {
    next.set(slug, null);
    try {
      const r = await request('/api/logos/' + slug + '.svg');
      if (!r.ok) return;
      const image = await r.blob();
      if (privateUrls === next) next.set(slug, URL.createObjectURL(image));
    } catch { /* Use the provider's initials. */ }
  }));
}
export function hasLogo(file) { return !!file && (!HAVE || HAVE.has(file)); }
function brandName(name) { var n = String(name || '').replace(/\s*\([^)]*\)/g, '').trim(); return n || String(name || ''); } // "OpenAI (ChatGPT)" -> "OpenAI"
function monoLetters(name) { var w = brandName(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean); return w.length ? (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : w[0].charAt(0)).toUpperCase() : '?'; }
function monoTile(m, cls) { return '<span class="logo mono' + (m.letter.length > 1 ? ' m2 ' : ' ') + (cls || '') + '" style="color:' + h(m.color) + '">' + h(m.letter) + '</span>'; }
export function logoImg(file, cls, m) {
  m = m || { letter: monoLetters(file), color: colorOf(file) };
  if (BADLOGO[file] || (HAVE && !HAVE.has(file)) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(file)) return monoTile(m, cls);
  const url = privateUrls.has(file) ? privateUrls.get(file) : 'logos/' + file + '.svg';
  if (!url) return monoTile(m, cls);
  return '<span class="logo ' + (cls || '') + '"><img src="' + h(url) + '" alt="" data-logo="' + h(file) + '" data-letter="' + h(m.letter) + '" data-bg="' + h(m.color) + '"></span>';
}
// An <img> that fails to load is swapped for the letter tile in place (a listener, no inline handler: the CSP allows no inline script).
document.addEventListener('error', function (e) {
  var im = e.target; if (!im || im.tagName !== 'IMG' || !im.dataset.logo) return;
  BADLOGO[im.dataset.logo] = 1;
  var sp = im.parentNode; if (!sp) return;
  sp.classList.add('mono'); if (im.dataset.letter.length > 1) sp.classList.add('m2'); sp.style.color = im.dataset.bg; sp.textContent = im.dataset.letter;
}, true);
export function provTile(provId, platform) {
  var p0 = get('providers', provId), pl = PLAT[platform], name = brandName((p0 && p0.name) || platform || '?');
  var byName = { letter: monoLetters(name), color: colorOf(name) }, byPlat = pl ? { letter: pl[0], color: byName.color } : byName;
  if (p0 && p0.logo) return logoImg(p0.logo, '', byName);
  if (platform && LOGOS[platform]) return logoImg(LOGOS[platform], '', byPlat);
  return monoTile(byPlat);
}
function colorOf(s) { var x = 0; for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return ['#2F5F6B', '#5A4A8C', '#8A4A2E', '#3A6B45', '#8A3B4F', '#3D5A80', '#7A5F14'][x % 7]; }
export function logoOf(c, rec) { var pv = c === 'domains' ? rec.registrarId : rec.providerId, a = rec.accountId && get('accounts', rec.accountId); return provTile(pv, a && a.platform); }
export var NETWORKS = ['visa', 'mastercard', 'amex', 'other'];
var NET_LOGO = { visa: ['visa', 'Visa'], mastercard: ['mastercard', 'Mastercard'], amex: ['americanexpress', 'American Express'] };
export function networkLogo(network) { var n = NET_LOGO[network]; return n ? '<img' + (network === 'mastercard' ? '' : ' class="wm"') + ' src="assets/logos/' + n[0] + '.svg" alt="' + n[1] + '">' : ic('cards'); }
export function pmLogo(p) { return networkLogo(p.network); }
