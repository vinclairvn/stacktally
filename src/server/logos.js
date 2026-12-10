// Brand logos: checking an SVG before it is stored or served, baking a colour into it, finding it on disk,
// and the one user-triggered download behind `stacktally logo add`. No dependencies; the fetcher can be replaced in tests.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickLang, translator } from '../i18n/cli.js';
import { ensurePrivateDir, protectTree, safeStat, writePrivateFile } from './private-fs.js';
import { ensureWorkspaceRoot } from './store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BUNDLED_DIR = path.join(ROOT, 'assets', 'logos');
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const MAX_SVG_BYTES = 100 * 1024;
export const DEFAULT_INK = '#14213D';
export const SIMPLE_ICONS_VERSION = '16.40.0';
const SI_BASE = `https://cdn.jsdelivr.net/npm/simple-icons@${SIMPLE_ICONS_VERSION}`;
const THESVG_BASE = 'https://thesvg.org/icons';
const ALLOWED_HOSTS = ['cdn.jsdelivr.net', 'thesvg.org'];

const BOM_RE = new RegExp('^' + String.fromCharCode(0xfeff));
const tr = (lang) => translator(lang || pickLang());
export class LogoError extends Error { constructor(msg) { super(msg); this.name = 'LogoError'; } }

export function logosDir(dir) { return path.join(dir, 'logos'); }

// Relative luminance (WCAG) of #rrggbb, 0 = black, 1 = white. null when the value is not a hex colour.
export function luminance(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '')); if (!m) return null;
  const c = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export const MIN_CONTRAST = 3; // against the white tile
export const contrastOnWhite = (hex) => { const l = luminance(hex); return l == null ? null : 1.05 / (l + 0.05); };

function hslOf(h) {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let hue = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hue * 60 + 360) % 360, s, l];
}
function hexOfHsl(hue, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((hue / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// The colour a logo is drawn in: the brand colour; when it has less than 3:1 contrast on a white tile it is darkened
// (same hue and saturation) until it has. A colourless or unreadable value falls back to navy.
export function inkFor(hex) {
  let h = String(hex || '').replace(/^#/, ''); if (/^[0-9a-f]{3}$/i.test(h)) h = h.replace(/./g, '$&$&');
  if (luminance(h) == null) return DEFAULT_INK;
  if (contrastOnWhite(h) >= MIN_CONTRAST) return '#' + h.toUpperCase();
  const [hue, s, l0] = hslOf(h);
  if (s < 0.12) return DEFAULT_INK;
  for (let l = l0 - 0.005; l > 0; l -= 0.005) { const c = hexOfHsl(hue, s, l); if (contrastOnWhite(c) >= MIN_CONTRAST) return c; }
  return DEFAULT_INK;
}

// Refuse anything that is not a plain, self-contained drawing. Returns { ok, error }.
export function validateSvg(text, lang) {
  const msg = tr(lang);
  const fail = (error) => ({ ok: false, error });
  if (typeof text !== 'string') return fail(msg('svgUnreadable'));
  if (Buffer.byteLength(text, 'utf8') > MAX_SVG_BYTES) return fail(msg('svgTooBig'));
  const t = text.replace(BOM_RE, '');
  if (!/^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(t) || !/<\/svg>\s*$/i.test(t)) return fail(msg('svgNotSvg'));
  if (/<!DOCTYPE|<!ENTITY/i.test(t)) return fail(msg('svgDoctype'));
  if (/<\?(?!xml\s)/i.test(t)) return fail(msg('svgPI'));
  if (/<\s*script/i.test(t)) return fail(msg('svgScript'));
  if (/<\s*foreignObject/i.test(t)) return fail(msg('svgForeign'));
  if (/<\s*(iframe|object|embed|audio|video)\b/i.test(t)) return fail(msg('svgEmbed'));
  if (/[\s"'/]on[a-z]+\s*=/i.test(t)) return fail(msg('svgEvent'));
  if (/javascript\s*:/i.test(t)) return fail(msg('svgJs'));
  for (const m of t.matchAll(/(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const v = (m[1] != null ? m[1] : m[2]).trim();
    if (!v.startsWith('#')) return fail(msg('svgHref'));
  }
  if (/<\s*(animate|set)\b[^>]*attributeName\s*=\s*["']?(xlink:)?href/i.test(t)) return fail(msg('svgAnimHref'));
  if (/@import/i.test(t)) return fail(msg('svgImport'));
  for (const m of t.matchAll(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi)) if (!m[2].trim().startsWith('#')) return fail(msg('svgUrl'));
  return { ok: true };
}

// Put `color` on the root <svg> so the logo shows in that colour through an <img>. A drawing that already has
// its own fill colours on inner shapes keeps them. Adds the xmlns that <img> needs when it is missing.
export function bakeColor(svg, color, lang) {
  const t = svg.replace(BOM_RE, '');
  const open = /<svg\b[^>]*>/i.exec(t); if (!open) throw new LogoError(tr(lang)('logoNotSvg'));
  let tag = open[0];
  const rest = t.slice(open.index + tag.length);
  if (!/\sxmlns\s*=/.test(tag)) tag = tag.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  const ownColours = /\sfill\s*=\s*["'](?!none|currentColor|inherit|transparent)[^"']*["']/i.test(rest);
  if (!ownColours) {
    if (/\sfill\s*=\s*(["'])[^"']*\1/i.test(tag)) tag = tag.replace(/\sfill\s*=\s*(["'])[^"']*\1/i, ` fill="${color}"`);
    else tag = tag.replace(/<svg/i, `<svg fill="${color}"`);
  }
  return t.slice(0, open.index) + tag + rest;
}

// Where a logo slug is found: the workspace folder first, then the bundled set. A slug is a-z, 0-9 and "-" only.
export function findLogo(dir, slug) {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return null;
  const mine = path.join(logosDir(dir), slug + '.svg');
  if (safeStat(mine)?.isFile()) return { where: 'workspace', file: mine };
  const bundled = path.join(BUNDLED_DIR, slug + '.svg');
  try { if (fs.statSync(bundled).isFile()) return { where: 'bundled', file: bundled }; } catch { }
  return null;
}

// Every slug the server can answer with a logo: the workspace's own files and the bundled set. The page uses it to ask only for logos that exist.
export function listLogos(dir) {
  safeStat(logosDir(dir));
  const out = new Set();
  for (const d of [logosDir(dir), BUNDLED_DIR]) {
    let names = []; try { names = fs.readdirSync(d); } catch { }
    for (const n of names) { const m = /^(.+)\.svg$/.exec(n); if (m && SLUG_RE.test(m[1]) && findLogo(dir, m[1])) out.add(m[1]); }
  }
  return [...out].sort();
}

// Text of a logo that is safe to serve, or null. The workspace file is checked again on every read.
export function readLogo(dir, slug) {
  const f = findLogo(dir, slug); if (!f) return null;
  if (f.where === 'workspace') protectTree(logosDir(dir));
  let text; try { text = fs.readFileSync(f.file, 'utf8'); } catch { return null; }
  return validateSvg(text).ok ? { where: f.where, text } : null;
}

export const slugOf = (name) => String(name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '');

// Each address is checked before it is requested: redirects are followed by hand, at most 3, and only to the allowed hosts.
// The size limit is enforced while reading, whatever Content-Length says.
export async function defaultFetcher(url, { maxBytes = MAX_SVG_BYTES, lang, fetch: request = fetch } = {}) {
  const t = tr(lang), allowed = (u) => u.protocol === 'https:' && ALLOWED_HOSTS.includes(u.hostname) && !u.username && !u.password;
  let u = new URL(url);
  if (!allowed(u)) throw new LogoError(t('logoHost', { url }));
  const signal = AbortSignal.timeout(20000);
  for (let hop = 0; ; hop++) {
    const r = await request(u.href, { signal, redirect: 'manual', headers: { 'user-agent': 'stacktally-logo-add' } });
    if (r.status >= 300 && r.status < 400) {
      await r.body?.cancel();
      let next = null;
      const location = r.headers.get('location');
      try { if (location) next = new URL(location, u); } catch { }
      if (!next || !allowed(next) || hop >= 3) throw new LogoError(t('logoRedirect', { url: next ? next.href : u.href }));
      u = next;
      continue;
    }
    if (r.status === 404) { await r.body?.cancel(); return null; }
    if (!r.ok) { await r.body?.cancel(); throw new LogoError(t('logoFetch', { url: u.href, status: r.status })); }
    if (Number(r.headers.get('content-length')) > maxBytes) { await r.body?.cancel(); throw new LogoError(t('logoDlBig')); }
    const chunks = [];
    let size = 0;
    // Leaving the loop early cancels the stream, so an oversized body stops downloading.
    for await (const chunk of r.body || []) {
      size += chunk.length;
      if (size > maxBytes) throw new LogoError(t('logoDlBig'));
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
}

// Download or read one logo, check it, bake the colour and save it to <dir>/logos/<slug>.svg.
// opts: dir, name, slug, from ('simpleicons' | 'thesvg'), file (local .svg, no network), color (#rrggbb), force, fetcher, log.
export async function addLogo(opts) {
  const { dir, name, from = 'simpleicons', file, force = false, fetcher = defaultFetcher, log = () => { } } = opts, lang = opts.lang, t = tr(lang);
  const slug = opts.slug || slugOf(name);
  if (!SLUG_RE.test(slug)) throw new LogoError(t('logoBadSlug', { slug }));
  if (!['simpleicons', 'thesvg'].includes(from)) throw new LogoError(t('logoBadFrom'));
  if (opts.color && !/^#[0-9a-f]{6}$/i.test(opts.color)) throw new LogoError(t('logoBadColor'));
  const target = path.join(logosDir(dir), slug + '.svg');
  if (!force && fs.existsSync(target)) throw new LogoError(t('logoExists', { target }));
  let svg, hex = opts.color || null, source;
  if (file) {
    source = path.resolve(file);
    const st = safeStat(source); if (!st?.isFile() || st.size > MAX_SVG_BYTES) throw new LogoError(t('logoBadFile'));
    svg = fs.readFileSync(source, 'utf8');
  } else if (from === 'simpleicons') {
    source = `${SI_BASE}/icons/${slug}.svg`; log(t('logoDownload', { url: source }));
    svg = await fetcher(source, { maxBytes: MAX_SVG_BYTES, lang });
    if (svg == null) throw new LogoError(t('logoSiNone', { slug }));
    const first = validateSvg(svg, lang); if (!first.ok) throw new LogoError(first.error);
    if (!hex) {
      const dataUrl = `${SI_BASE}/data/simple-icons.json`; log(t('logoDownloadColor', { url: dataUrl }));
      let data = []; try { data = JSON.parse(await fetcher(dataUrl, { maxBytes: 4 * 1024 * 1024, lang }) || '[]'); } catch (e) { if (e instanceof LogoError) throw e; }
      const e = Array.isArray(data) && data.find((x) => x && (x.slug || slugOf(x.title)) === slug); if (e && /^[0-9a-f]{6}$/i.test(e.hex)) hex = '#' + e.hex;
    }
  } else {
    let text = null;
    for (const v of ['default', 'mono']) { source = `${THESVG_BASE}/${slug}/${v}.svg`; log(t('logoDownload', { url: source })); text = await fetcher(source, { maxBytes: MAX_SVG_BYTES, lang }); if (text != null) break; }
    if (text == null) throw new LogoError(t('logoSvgNone', { slug }));
    svg = text;
  }
  const v = validateSvg(svg, lang); if (!v.ok) throw new LogoError(v.error);
  const ink = inkFor(hex);
  const out = bakeColor(svg, ink, lang);
  const v2 = validateSvg(out, lang); if (!v2.ok) throw new LogoError(v2.error);
  ensureWorkspaceRoot(dir);
  if (safeStat(logosDir(dir))) protectTree(logosDir(dir));
  else ensurePrivateDir(logosDir(dir));
  writePrivateFile(target, out.endsWith('\n') ? out : out + '\n', { exclusive: !force });
  return { slug, file: target, source, color: ink };
}
