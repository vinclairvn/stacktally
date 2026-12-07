import en from '../i18n/en.js';
import vi from '../i18n/vi.js';

// ---------- language: t(key, params), tn(key, n, params), the current language ----------
// A message is a string with {name} placeholders. A key missing in the current language falls back to en, then shows the key.
// Count-based text has two keys: "<key>.one" (n = 1) and "<key>.other"; tn() picks one and fills {n}.
var TABLES = { en: en, vi: vi }, lang = 'en';
export var LANGS = Object.keys(TABLES);
// settings.lang when set, else the browser language (vi* -> vi), else en
export function pickLang(setting, browser) { if (TABLES[setting]) return setting; return /^vi(-|$)/i.test(browser || '') ? 'vi' : 'en'; }
export function getLang() { return lang; }
export function locale() { return lang === 'vi' ? 'vi-VN' : 'en-US'; }
export function setLang(l) {
  lang = TABLES[l] ? l : 'en';
  if (typeof document === 'undefined') return; // the tests load this file without a page
  document.documentElement.lang = lang;
  document.title = 'stacktally';
  var meta = document.querySelector('meta[name="description"]'); if (meta) meta.setAttribute('content', t('app.description'));
}
export function has(key) { return TABLES[lang][key] != null || en[key] != null; }
function fill(s, p) { return p ? s.replace(/\{(\w+)\}/g, function (m, k) { return p[k] != null ? String(p[k]) : m; }) : s; }
export function t(key, p) { var s = TABLES[lang][key]; if (s == null) s = en[key]; return s == null ? key : fill(s, p); }
export function tn(key, n, p) { var k = key + (n === 1 ? '.one' : '.other'); if (!has(k)) k = key + '.other'; return t(k, Object.assign({ n: n }, p)); }
// ---------- code lists and labels ----------
// Label groups live in the tables as "l.<group>.<code>" (cat, sub, cycle, ...); codes come from the core, texts from here.
export function lcodes(group) { var pre = 'l.' + group + '.'; return Object.keys(en).filter(function (k) { return k.indexOf(pre) === 0; }).map(function (k) { return k.slice(pre.length); }); }
function labelGroup(group) {
  var has1 = function (code) { return typeof code === 'string' && en['l.' + group + '.' + code] != null; };
  return new Proxy({}, {
    get: function (_, code) { return has1(code) ? t('l.' + group + '.' + code) : undefined; },
    has: function (_, code) { return has1(code); },
    ownKeys: function () { return lcodes(group); },
    getOwnPropertyDescriptor: function (_, code) { return has1(code) ? { enumerable: true, configurable: true, value: t('l.' + group + '.' + code) } : undefined; }
  });
}
// L.cat[code], L.sub[code], Object.keys(L.cycle) ...
var GROUPS = Object.create(null); Object.keys(en).forEach(function (k) { var m = /^l\.([^.]+)\./.exec(k); if (m) GROUPS[m[1]] = 1; });
export var L = new Proxy({}, { get: function (_, group) { return typeof group === 'string' && GROUPS[group] ? labelGroup(group) : undefined; } });
// COLL_NAME.subscriptions -> "Plans"; coll1(c) -> the singular, lower case ("plan")
export var COLL_NAME = new Proxy({}, { get: function (_, c) { return typeof c === 'string' ? t('coll.' + c) : undefined; } });
export function coll1(c) { return t('coll1.' + c); }
// validate() issues {code, at, params} -> one line of text
export function errText(e) {
  var p = Object.assign({}, e.params);
  if (e.code === 'secret_value') p.what = t('errwhat.' + p.what);
  return (e.at ? e.at + ': ' : '') + t('err.' + e.code, p);
}
setLang(pickLang(null, typeof navigator !== 'undefined' ? navigator.language : ''));
