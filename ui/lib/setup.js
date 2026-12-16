import { GROUP_CAT, findTemplate, logoFor } from './templates.js';

// ---------- first-run setup: when it shows, the draft it keeps, and the operations it writes ----------
// No DOM here and no text: the wizard (ui/wizard.js) owns the screen and the words; the records go through the normal commit path (core.applyOps).
export var STEPS = 5;
export var CARD_NETWORKS = ['visa', 'mastercard', 'amex', 'other'];
export var REMIND_DAYS = [7, 14, 30];
var DAY = 86400000;
// the region of a locale -> the currency people there pay in; a region not listed falls back to USD
var REGION_CUR = { US: 'USD', GB: 'GBP', VN: 'VND', JP: 'JPY', AU: 'AUD', CA: 'CAD', NZ: 'NZD', SG: 'SGD', IN: 'INR', KR: 'KRW', TH: 'THB', ID: 'IDR', MY: 'MYR', PH: 'PHP', CN: 'CNY', HK: 'HKD', TW: 'TWD', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BR: 'BRL', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP', ZA: 'ZAR', AE: 'AED', SA: 'SAR', IL: 'ILS', TR: 'TRY', UA: 'UAH', EG: 'EGP', NG: 'NGN', PK: 'PKR', BD: 'BDT' };
var EURO = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];

// ---------- when the wizard opens ----------
// "Empty" = no record in any collection. The audit log does not count: a setting written before the first record (the language) puts a line in it.
export function isEmptyWorkspace(db) {
  return !!db && core.COLLECTIONS.every(function (c) { return c === 'audit' || !Array.isArray(db[c]) || !db[c].length; });
}
// The wizard opens on an empty workspace that was never set up. A workspace with any data never sees it, and neither does one that finished or skipped it.
export function needsSetup(db) { return !!db && !(db.settings && db.settings.onboarded) && isEmptyWorkspace(db); }

// ---------- basics ----------
// The currency suggested for a locale ("vi-VN" -> VND, "de-DE" -> EUR), through Intl.Locale; anything it cannot read gives USD.
export function currencyForLocale(loc) {
  var region = '';
  try { region = new Intl.Locale(loc || 'en-US').maximize().region || ''; } catch (e) { region = ''; }
  return REGION_CUR[region] || (EURO.indexOf(region) >= 0 ? 'EUR' : 'USD');
}
// The currencies the browser knows, with the suggested one and the ones already in the workspace's rate table first; "USD" is always there.
// Currencies most people pay in: the main tier-1 economies plus VND. They lead every currency list; the rest follow A to Z.
export var COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'SGD', 'VND'];
// { common, other }: common = the suggested one, the common list and the currencies already in the rate table; other = every other ISO code
export function currencyGroups(suggested, extra) {
  var ok = function (c, i, a) { return /^[A-Z]{3}$/.test(c) && a.indexOf(c) === i; };
  var common = [suggested].concat(COMMON_CURRENCIES, extra || []).filter(ok), all = [];
  try { all = Intl.supportedValuesOf('currency'); } catch (e) { all = []; }
  return { common: common, other: all.filter(function (c) { return common.indexOf(c) < 0; }).filter(ok) };
}
// a time zone name worth showing: "Asia/Ho_Chi_Minh" yes, "Etc/GMT-7" (inverted sign, means UTC+7) no
export function tzLabel(name, min) { return name && !/^(Etc\/|UTC$|GMT)/.test(name) ? name : offsetLabel(min); }
export function currencyChoices(suggested, extra) {
  var all = []; try { all = Intl.supportedValuesOf('currency'); } catch (e) { all = []; }
  var first = [suggested].concat(extra || [], ['USD', 'EUR', 'GBP', 'VND']);
  return first.concat(all).filter(function (c, i, a) { return /^[A-Z]{3}$/.test(c) && a.indexOf(c) === i; });
}
// This computer's offset from UTC in minutes (+420 for Vietnam), the form the core's settings.tzOffsetMin takes.
export function tzOffsetNow(d) { return -(d || new Date()).getTimezoneOffset() || 0; }
export function tzName() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } }
// "+07:00" from minutes
export function offsetLabel(min) { var s = min < 0 ? '-' : '+', a = Math.abs(min); return 'UTC' + s + (a / 60 < 10 ? '0' : '') + Math.floor(a / 60) + ':' + (a % 60 < 10 ? '0' : '') + (a % 60); }
// the offsets in force in the world, every 15 minutes it matters for, from -12:00 to +14:00; the detected one is added when it is not there
export function offsetChoices(detected) {
  var list = [-720, -660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -120, -60, 0, 60, 120, 180, 210, 240, 270, 300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 720, 765, 780, 840];
  if (typeof detected === 'number' && list.indexOf(detected) < 0) list.push(detected);
  return list.sort(function (a, b) { return a - b; });
}
// a sample price for the preview line, in the currency chosen (a few currencies have no cents, and 15.99 of them would be nothing)
var SAMPLE = { VND: 199000, JPY: 1800, KRW: 15000, IDR: 150000, HUF: 5500, CLP: 14000, COP: 60000, PKR: 4500, NGN: 25000, ARS: 15000, BDT: 1700, TWD: 480, THB: 450, INR: 1200, PHP: 800 };
export function samplePrice(cur) { return SAMPLE[cur] || (core.currencyDigits(cur) === 0 ? 2000 : 15.99); }

// ---------- the draft ----------
// ctx: { db, now (ms), locale, tz (minutes) }. Nothing is written until Finish, except the language (it applies at once).
export function newDraft(ctx) {
  var cur = core.trackingOf(ctx.db), rc = ctx.db.settings && ctx.db.settings.reportCurrency;
  return {
    step: 1, visited: 1, done: {},
    currency: rc || currencyForLocale(ctx.locale), suggested: currencyForLocale(ctx.locale), tz: ctx.tz,
    groups: cur.groups.slice(), custom: cur.custom.map(function (c) { return { id: c.id, name: c.name }; }),
    rows: [], cards: [], days: REMIND_DAYS.slice(), budget: '', card: { label: '', network: 'visa', last4: '', exp: '' }, err: null
  };
}
// the group ids of the draft in a fixed order: built-in groups first, then the user's own as they were added
export function groupIds(d) { return core.TRACK_GROUPS.concat(d.custom.map(function (c) { return c.id; })).filter(function (g) { return d.groups.indexOf(g) >= 0; }); }
export function toggleGroup(d, g) {
  var i = d.groups.indexOf(g);
  if (i >= 0) { d.groups.splice(i, 1); d.rows = d.rows.filter(function (r) { return r.group !== g; }); } else d.groups.push(g);
}
// a group of the user's own, named in step 3; "grp_<slug>", the same id the Settings tiles make
export function addCustomGroup(d, name) {
  name = String(name || '').trim().slice(0, 40); if (!name || d.custom.length >= 12) return null;
  var base = 'grp_' + slugOf(name), id = base, n = 2; while (d.custom.some(function (c) { return c.id === id; })) id = base + '_' + n++;
  d.custom.push({ id: id, name: name }); d.groups.push(id); return id;
}
var MARKS = new RegExp('[' + String.fromCharCode(0x300) + '-' + String.fromCharCode(0x36f) + ']', 'g'), D_BAR = new RegExp(String.fromCharCode(0x111), 'g'); // combining accents, and the Vietnamese d with a bar
export function slugOf(s) { return String(s || '').toLowerCase().normalize('NFD').replace(MARKS, '').replace(D_BAR, 'd').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'x'; }
function isoDay(ms) { return core.isoVN(ms).slice(0, 10); }

// A plan row for a template. The typical price is in USD. In a USD workspace the price is filled in and marked typical. With a rate from USD to the
// report currency in the workspace it is filled in converted (approx = true). With no rate the price stays EMPTY, in the report currency: a local price is
// never invented; hint holds the USD figure for a grey "usually about $15.49" beside the field, and the person types the amount from their bill.
export function templateRow(tpl, name, ctx, currency) {
  var amount = tpl.usd, cur = 'USD', typical = true, approx = false, hint = null;
  if (currency && currency !== 'USD') {
    var v = core.toReport(ctx.db, { amount: tpl.usd, currency: 'USD' }, null, currency);
    typical = false; cur = currency;
    if (v && v.amount != null && !v.missingFx) { amount = roundTo(v.amount, currency); approx = true; } else { amount = ''; hint = tpl.usd; }
  }
  var date = isoDay(ctx.now + tpl.days * DAY);
  return { key: tpl.id, tpl: tpl.id, group: tpl.group, cat: tpl.cat, name: name, amount: amount, currency: cur, typical: typical, approx: approx, hint: hint, cycle: tpl.cycle, date: date, suggestedDate: date, suggestedAmount: amount, varies: tpl.varies === true, cardId: null };
}
export function blankRow(group, ctx, currency, n) {
  var date = isoDay(ctx.now + 30 * DAY);
  return { key: 'x' + n, tpl: null, group: group, cat: GROUP_CAT[group] || null, name: '', amount: '', currency: currency || 'USD', typical: false, cycle: 'monthly', date: date, suggestedDate: date, varies: false, cardId: null };
}
function roundTo(n, cur) { var k = Math.pow(10, core.currencyDigits(cur)); return Math.round(n * k) / k; }
// ---------- the search box of step 4: adding a plan by typing ----------
// The group a typed plan goes to: the group of the plan added last, else Apps, else the first group that is on.
export function currentGroup(d) { var ids = groupIds(d); return d.curGroup && ids.indexOf(d.curGroup) >= 0 ? d.curGroup : ids.indexOf('apps') >= 0 ? 'apps' : ids[0] || 'apps'; }
function hasName(d, name) { var n = String(name).trim().toLowerCase(); return d.rows.some(function (r) { return String(r.name || '').trim().toLowerCase() === n; }); }
// A suggestion picked: the plan is added as a template row. { have } when it is already in the list, else { row }.
export function addFromTemplate(d, tpl, name, ctx) {
  var old = d.rows.find(function (r) { return r.key === tpl.id; }); if (old) return { have: old };
  var row = templateRow(tpl, name, ctx, d.currency); d.rows.push(row); d.curGroup = row.group; return { row: row };
}
// Text that matches nothing: a plain row with exactly that name, in the current group. { have } or { row }; nothing typed gives {}.
export function addTyped(d, text, ctx) {
  var name = String(text || '').trim().slice(0, 80); if (!name) return {};
  var old = hasName(d, name) ? d.rows.find(function (r) { return String(r.name || '').trim().toLowerCase() === name.toLowerCase(); }) : null; if (old) return { have: old };
  d.seq = (d.seq || 0) + 1; var row = blankRow(currentGroup(d), ctx, d.currency, d.seq); row.name = name; d.rows.push(row); return { row: row };
}
export function templateOf(row) { return row.tpl ? findTemplate(row.tpl) : null; }

// "09/28" or "9/2028" -> { m: 9, y: 2028 }; anything else is null
export function parseExpiry(s) {
  var m = /^\s*(\d{1,2})\s*[\/.-]\s*(\d{2}|\d{4})\s*$/.exec(String(s || '')); if (!m) return null;
  var mo = +m[1], y = +m[2]; if (y < 100) y += 2000; return mo >= 1 && mo <= 12 && y >= 2000 && y <= 2100 ? { m: mo, y: y } : null;
}
// What a person types into "Last 4 digits": digits only, and when more are pasted, only the last four are kept. A full card number is never kept.
export function last4Of(s) { var d = String(s || '').replace(/\D/g, ''); return d.length > 4 ? d.slice(-4) : d; }
// A date typed in the setup rows, read the way the app language writes it (vi: day first; en: month first, or "Dec 7, 2026"); ISO is always accepted.
// Returns "YYYY-MM-DD" or null.
export function parseDateText(text, lang) {
  var s = String(text || '').trim(), m, y, mo, d;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/.exec(s))) {
    var a = +m[1], b = +m[2]; y = +m[3]; if (y < 100) y += 2000;
    if (lang === 'vi') { d = a; mo = b; } else { mo = a; d = b; }
    if (mo > 12 && d <= 12) { var x = mo; mo = d; d = x; } // the other order is clear when one number is over 12
  } else if (lang !== 'vi' && /[A-Za-z]/.test(s) && (m = new Date(s)) && !isNaN(m)) { y = m.getFullYear(); mo = m.getMonth() + 1; d = m.getDate(); }
  else return null;
  var t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return y + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
}
// The "Add card" button (and Finish, for a form left filled): nothing typed = nothing to do; a bad last 4 or expiry = { err }; the same card twice = it is not added again;
// otherwise the card is added, the form is cleared, and the first card pays for the plans that have no card yet. Returns { empty } | { err } | { dup } | { added }.
export function submitCardForm(d, netName) {
  var f = d.card; if (!f.label && !f.last4 && !f.exp) return { empty: true };
  var r = cardFromForm(f, netName); if (r.err) return { err: r.err };
  var c = r.card, clear = function () { d.card = { label: '', network: f.network, last4: '', exp: '' }; d.err = null; };
  if (d.cards.some(function (x) { return x.label === c.label && x.network === c.network && x.last4 === c.last4 && x.expMonth === c.expMonth && x.expYear === c.expYear; })) { clear(); return { dup: true }; }
  d.seq = (d.seq || 0) + 1; var first = !d.cards.length, id = 'c' + d.seq;
  d.cards.push(Object.assign({ id: id }, c));
  if (first) d.rows.forEach(function (x) { if (!x.cardId) x.cardId = id; });
  clear(); return { added: id };
}
export function cardFromForm(f, netName) {
  var last4 = last4Of(f.last4), ex = parseExpiry(f.exp), label = String(f.label || '').trim().slice(0, 60);
  if (!label) label = (netName || f.network) + (last4.length === 4 ? ' •' + last4 : '');
  if (f.last4 && last4.length !== 4) return { err: 'last4' };
  if (f.exp && !ex) return { err: 'exp' };
  return { card: { label: label, network: f.network, last4: last4.length === 4 ? last4 : null, expMonth: ex ? ex.m : null, expYear: ex ? ex.y : null } };
}

// ---------- the operations ----------
// Setup verifies the record. Untouched suggestions still need field-level verification.
// opt.forceCurrency: build as if the report currency were this one (the footer total of step 4).
export function buildSetupOps(d, ctx, opt) {
  opt = opt || {};
  var db = ctx.db, ev = 'ev_setup', ops = [], taken = {}, T = ctx.t;
  function uniq(coll, base) { var id = base, n = 2; while (taken[coll + id] || (db[coll] || []).some(function (r) { return r.id === id; })) id = base + '_' + n++; taken[coll + id] = 1; return id; }
  var today = isoDay(ctx.now);
  var evidence = { op: 'upsert', c: 'evidence', id: ev, set: { type: 'manual', ref: T('setup.ev_ref'), capturedAt: today } };
  var rc = opt.forceCurrency || (d.done[2] ? d.currency : null);
  if (rc) ops.push({ op: 'setting', key: 'reportCurrency', value: rc, note: T('setup.note') });
  if (d.done[2] && typeof d.tz === 'number') ops.push({ op: 'setting', key: 'tzOffsetMin', value: d.tz, note: T('setup.note') });
  if (d.done[3]) ops.push({ op: 'setting', key: 'tracking', value: { groups: groupIds(d), custom: d.custom.map(function (c) { return { id: c.id, name: c.name }; }) }, note: T('setup.note') });
  var cardIds = {};
  if (d.done[5]) d.cards.forEach(function (c, i) {
    var id = uniq('paymentMethods', 'pm_' + slugOf(c.label));
    cardIds[c.id != null ? c.id : i] = id;
    ops.push({ op: 'upsert', c: 'paymentMethods', id: id, set: { label: c.label, network: c.network, last4: c.last4 || null, expMonth: c.expMonth || null, expYear: c.expYear || null, status: 'active' }, ev: ev, status: 'verified', note: T('setup.note') });
  });
  if (d.done[4]) d.rows.filter(function (r) { return String(r.name || '').trim() && d.groups.indexOf(r.group) >= 0; }).forEach(function (r) {
    var name = String(r.name).trim().slice(0, 80), cust = d.custom.some(function (c) { return c.id === r.group; });
    var pv = (db.providers || []).find(function (p) { return String(p.name).toLowerCase() === name.toLowerCase(); }), provId = pv ? pv.id : null;
    if (!provId) { provId = uniq('providers', 'prov_' + slugOf(name)); var tp = templateOf(r), logo = (tp && tp.logo) || logoFor(name), pset = { name: name, kind: r.cat === 'ai' ? 'ai' : 'other' }; if (logo) pset.logo = logo; ops.push({ op: 'upsert', c: 'providers', id: provId, set: pset, ev: ev, status: 'verified', note: T('setup.note') }); }
    var amt = Number(r.amount), set = { name: name, providerId: provId, category: cust ? 'other' : r.tpl ? r.cat : (GROUP_CAT[r.group] || r.cat), scope: 'personal', status: 'active', cycle: r.cycle, autoRenew: true };
    if (cust) set.groupId = r.group;
    var fs = {};
    if (r.amount !== '' && r.amount != null && isFinite(amt) && amt >= 0) { set.price = { amount: amt, currency: r.currency }; fs.price = r.amount === r.suggestedAmount ? 'unverified' : 'verified'; }
    if (core.parseT(r.date) != null) { set.nextRenewalAt = r.date; fs.nextRenewalAt = r.date === r.suggestedDate ? 'unverified' : 'verified'; }
    if (r.varies) set.priceVaries = true;
    var pm = r.cardId != null && d.done[5] ? cardIds[r.cardId] : null; if (pm) set.paymentMethodId = pm;
    ops.push({ op: 'upsert', c: 'subscriptions', id: uniq('subscriptions', 'sub_' + slugOf(name)), set: set, ev: ev, status: 'verified', fieldStatus: fs, note: T('setup.note') });
  });
  if (d.done[5]) {
    if (d.days.length) ops.push({ op: 'setting', key: 'alertDays', value: REMIND_DAYS.filter(function (x) { return d.days.indexOf(x) >= 0; }), note: T('setup.note') });
    var b = Number(String(d.budget).replace(',', '.'));
    if (String(d.budget).trim() && isFinite(b) && b > 0) {
      var rest = ((db.settings && db.settings.budgets) || []).filter(function (x) { return !(x.scope === 'scope' && x.key === 'personal'); });
      ops.push({ op: 'setting', key: 'budgets', value: rest.concat([{ id: 'b_scope_personal', scope: 'scope', key: 'personal', monthly: b, currency: d.currency }]), note: T('setup.note') });
    }
  }
  if (!opt.forceCurrency) ops.push({ op: 'setting', key: 'onboarded', value: isoDay(ctx.now), note: T('setup.note') });
  if (ops.some(function (o) { return o.ev; })) ops.unshift(evidence); // the source record exists only when a record points to it
  return ops;
}
// The count and the monthly total of the plans in the draft, in the draft's report currency, through the core: the ops are applied to a scratch copy
// that holds only the rate table of the workspace. { n, monthly, estimated, unknown, currency }
export function setupTotal(d, ctx) {
  var scratch = core.emptyDb(); scratch.settings.fx = (ctx.db.settings && ctx.db.settings.fx) || [];
  var d2 = Object.assign({}, d, { done: { 4: true } });
  var res = core.applyOps(scratch, buildSetupOps(d2, Object.assign({}, ctx, { db: scratch }), { forceCurrency: d.currency }), 'ui'), r = core.recurring(res.db);
  // why a plan is unknown: no price typed, or a price in a currency with no rate to the report currency (missing = the first such currency)
  var rows = res.db.subscriptions, noPrice = rows.filter(function (s) { return !s.price; }).length, missing = null;
  rows.forEach(function (s) { if (s.price && s.price.currency !== r.currency && !missing && core.fxRate(res.db, s.price.currency, r.currency) == null) missing = s.price.currency; });
  return { n: rows.length, monthly: r.monthly, estimated: r.estimated, unknown: r.unknown, currency: r.currency, noPrice: noPrice, missing: missing };
}

// ---------- the "Getting started" checklist: which items are ticked, from the data (the block itself is ui/lib/started.js) ----------
// Shown once the first-run setup has finished or been skipped (settings.onboarded), until it is hidden (settings.ui.gettingStartedDone).
// A workspace that never ran the setup (an existing one) never sees it. Items:
//  plan     - at least one plan
//  card     - at least one payment card
//  rate     - only when a plan or domain is priced in another currency than the reports: a rate to the report currency exists for each of them
//  reminders- the browser may show notifications
//  backup   - the person has looked at where the backups go (settings.ui.backupChecked)
// rcOverride: the currency the totals would be in (the Settings page asks before switching); default is the current report currency
export function otherCurrencies(db, rcOverride) {
  var rc = rcOverride || core.reportCurrencyOf(db), seen = {};
  db.subscriptions.forEach(function (s) { var m = s.expectedRenewal || s.price; if (m && m.currency && m.currency !== rc) seen[m.currency] = 1; });
  db.domains.forEach(function (d) { if (d.renewalPrice && d.renewalPrice.currency && d.renewalPrice.currency !== rc) seen[d.renewalPrice.currency] = 1; });
  return Object.keys(seen).sort();
}
// ctx: { notif: 'granted' | 'default' | 'denied' | 'unsupported' }. Returns [{ id, done, label params }]
export function startedItems(db, ctx) {
  var rc = core.reportCurrencyOf(db), ui = (db.settings && db.settings.ui) || {}, out = [];
  out.push({ id: 'plan', done: db.subscriptions.length > 0 });
  out.push({ id: 'card', done: db.paymentMethods.length > 0 });
  var others = otherCurrencies(db);
  if (others.length) { var missing = others.filter(function (c) { return core.fxRate(db, c, rc) == null; }); out.push({ id: 'rate', done: !missing.length, cur: (missing.length ? missing : others).join(', '), pair: (missing[0] || others[0]) + '_' + rc }); }
  out.push({ id: 'reminders', done: ctx.notif === 'granted', notif: ctx.notif });
  out.push({ id: 'backup', done: !!ui.backupChecked });
  // only where stacktally runs from a folder that stays (not npx), so the icon has something to open
  if (ctx.icon && ctx.icon.can) out.push({ id: 'icon', done: !!ctx.icon.made });
  return out;
}
export function showStarted(db) { var ui = (db.settings && db.settings.ui) || {}; return !!(db.settings && db.settings.onboarded) && !ui.gettingStartedDone; }
// the number shown as the hint in the empty budget field: round, and in the size of a monthly budget for that currency
export function budgetSample(cur) { return core.currencyDigits(cur) === 0 ? Math.round(samplePrice(cur) * 15 / 1000) * 1000 : 250; }
