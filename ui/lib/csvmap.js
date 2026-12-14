// Bank CSV import in the page: guess how a file is laid out, build a profile for core.csvToOps, and count what an import would do.
// Pure functions, no DOM. The core stays the only copy of CSV parsing, money and the duplicate rule: this file calls core.parseCSV and
// core.csvToOps (the page global `core`, like the other ui/lib modules) and adds only the guessing around them.

var DELIMS = [',', ';', '\t', '|'];
var DATE_RE = /^\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{4})/;
var NUM_RE = /^\s*[-+(]?\s*[^\d\s-]{0,3}\s*\d[\d.,\s]*[^\d\s]{0,3}\)?\s*$/;

// header text -> lower case ascii, so "Ghi n\u1ee3" and "ghi no" are the same word
export function fold(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\u0111/g, 'd').replace(/\s+/g, ' ').trim(); }

// ---------- reading the file ----------
// bytes -> text. UTF-8 (BOM removed), UTF-16 LE/BE (BOM, or every other byte zero in the first bytes). Anything else is read as UTF-8.
export function decodeBuffer(buf) {
  var u = buf instanceof Uint8Array ? buf : new Uint8Array(buf), enc = 'utf-8', start = 0;
  if (u.length >= 2 && u[0] === 0xff && u[1] === 0xfe) { enc = 'utf-16le'; start = 2; }
  else if (u.length >= 2 && u[0] === 0xfe && u[1] === 0xff) { enc = 'utf-16be'; start = 2; }
  else if (u.length >= 3 && u[0] === 0xef && u[1] === 0xbb && u[2] === 0xbf) start = 3;
  else if (u.length >= 4) {
    var even = 0, odd = 0, n = Math.min(u.length, 200) & ~1;
    for (var i = 0; i < n; i += 2) { if (u[i] === 0) even++; if (u[i + 1] === 0) odd++; }
    if (odd > n / 4 && even === 0) enc = 'utf-16le'; else if (even > n / 4 && odd === 0) enc = 'utf-16be';
  }
  return new TextDecoder(enc).decode(u.subarray(start)).replace(new RegExp('^' + String.fromCharCode(0xfeff)), '');
}

// The separator that splits the first lines into the same number of fields, most often and into the most fields.
export function detectDelimiter(text) {
  var head = String(text).split(/\r\n|\n|\r/).slice(0, 12).join('\n'), best = ',', bestScore = 0;
  DELIMS.forEach(function (d) {
    var rows = core.parseCSV(head, d); if (!rows.length) return;
    var counts = {}; rows.forEach(function (r) { counts[r.length] = (counts[r.length] || 0) + 1; });
    var top = 0, width = 0; Object.keys(counts).forEach(function (k) { if (counts[k] > top || (counts[k] === top && +k > width)) { top = counts[k]; width = +k; } });
    if (width < 2) return;
    var score = (top / rows.length) * 100 + Math.min(width, 20); // consistency first, then more columns
    if (score > bestScore + 0.001) { bestScore = score; best = d; }
  });
  return best;
}

// ---------- guessing ----------
function cellsOf(row) { return row.map(function (x) { return String(x == null ? '' : x).trim(); }); }
export function isDateCell(s) { return DATE_RE.test(s); }
export function isNumCell(s) { return NUM_RE.test(s) && !DATE_RE.test(s); }
// 1 when the first row is a header: no cell looks like a date or an amount, or two cells carry a known column name ("Ref2" alone reads as a currency and a number)
export function detectHeader(rows) {
  if (!rows.length) return 0;
  var c = cellsOf(rows[0]);
  if (c.some(isDateCell)) return 0;
  var known = c.filter(function (x) { var n = fold(x); return ORDER.some(function (key) { return NAMES[key].some(function (re) { return re.test(n); }); }); }).length;
  return known >= 2 || !c.some(isNumCell) ? 1 : 0;
}

// header word -> column. Each pattern list is tried in order; a column is used once.
var NAMES = {
  posted: [/post[^a-z]*date|post(ed|ing)|hach toan|ngay hieu luc|settle|clear/],
  date: [/trans(action)?\W*date|txn\W*date|booking|ngay giao dich|ngay gd/, /date|ngay|thoi gian|^time/],
  merchant: [/desc|narrat|payee|merchant|particular|detail|noi dung|dien giai|mo ta|chi tiet|nguoi nhan|ben thu huong/, /memo|name|note|beneficiar|counterpart/],
  debit: [/debit|withdraw|money out|paid out|spent|ghi no|tien ra|so tien chi|rut tien|^chi$/],
  credit: [/credit(?! card)|deposit|money in|paid in|ghi co|tien vao|so tien thu|nop tien|^thu$/],
  amount: [/^amount|amount$|^amt|so tien|gia tri|^sum$|^total$|^value$/],
  currency: [/^(currency|ccy|cur|curr)\b|loai tien|tien te|don vi tien/],
  ref: [/ref|^id$|trans(action)?\W*(id|no|number)|ma gd|ma giao dich|so but toan|trace|so chung tu/],
  last4: [/last\W*4|^card\b|card\W*(no|num|ending)|so the|4 so cuoi|ma the/]
};
var ORDER = ['posted', 'date', 'merchant', 'debit', 'credit', 'amount', 'currency', 'ref', 'last4'];

// header row (strings) and a few data rows -> { date, posted, merchant, amount, debit, credit, currency, ref, last4 } of column indexes (null = none)
export function guessColumns(header, sample, hasHeader) {
  var cols = { date: null, posted: null, merchant: null, amount: null, debit: null, credit: null, currency: null, ref: null, last4: null }, used = {}, width = Math.max(header ? header.length : 0, (sample[0] || []).length);
  function take(key, i) { cols[key] = i; used[i] = 1; }
  if (hasHeader) {
    var names = cellsOf(header).map(fold);
    ORDER.forEach(function (key) {
      for (var p = 0; p < NAMES[key].length && cols[key] == null; p++) {
        for (var i = 0; i < names.length; i++) {
          if (used[i] || !NAMES[key][p].test(names[i])) continue;
          if (key === 'date' && NAMES.posted[0].test(names[i])) continue;
          if (key === 'amount' && (NAMES.debit[0].test(names[i]) || NAMES.credit[0].test(names[i]))) continue;
          take(key, i); break;
        }
      }
    });
  }
  // what the header did not tell: look at the values
  var rows = sample.slice(0, 20);
  function share(i, f) { var n = 0, all = 0; rows.forEach(function (r) { var v = String(r[i] == null ? '' : r[i]).trim(); if (v === '') return; all++; if (f(v)) n++; }); return all ? n / all : 0; }
  function free(f) { for (var i = 0; i < width; i++) if (!used[i] && share(i, f) >= 0.8) return i; return null; }
  if (cols.date == null) { var d = free(isDateCell); if (d != null) take('date', d); }
  if (cols.amount == null && cols.debit == null && cols.credit == null) {
    var a = null; for (var j = width - 1; j >= 0; j--) if (!used[j] && share(j, isNumCell) >= 0.8) { a = j; break; }
    if (a != null) take('amount', a);
  }
  if (cols.merchant == null) {
    var best = null, len = 0;
    for (var k = 0; k < width; k++) { if (used[k]) continue; var avg = 0, c = 0; rows.forEach(function (r) { var v = String(r[k] == null ? '' : r[k]).trim(); if (v && !isNumCell(v) && !isDateCell(v)) { avg += v.length; c++; } }); if (c && avg / c > len) { len = avg / c; best = k; } }
    if (best != null) take('merchant', best);
  }
  if (cols.amount != null && (cols.debit != null || cols.credit != null)) { cols.debit = null; cols.credit = null; } // one amount column wins
  return cols;
}

// "1.250.000" "1,250.50" "12,5" ... -> the decimal mark the file uses. Both marks in one value: the last one is the decimal.
// Only one kind: repeated = thousands; once with exactly three digits after it = thousands; otherwise it is the decimal.
export function guessDecimal(values) {
  var dot = 0, comma = 0;
  values.forEach(function (v) {
    var s = String(v == null ? '' : v).replace(/[^\d.,]/g, ''); if (!/\d/.test(s)) return;
    var li = s.lastIndexOf('.'), lc = s.lastIndexOf(','), nDot = s.split('.').length - 1, nComma = s.split(',').length - 1;
    if (li >= 0 && lc >= 0) { if (li > lc) dot++; else comma++; return; }
    if (li >= 0) { if (nDot === 1 && s.length - li - 1 !== 3) dot++; else comma++; return; }
    if (lc >= 0) { if (nComma === 1 && s.length - lc - 1 !== 3) comma++; else dot++; }
  });
  return comma > dot ? ',' : '.';
}

// day first or month first. A first number above 12 settles it; so does a second one. Unsure: dayHint (true = day first, from the file's own
// look: semicolons or a decimal comma), else the fallback (default day first).
export function guessDateFormat(values, fallback, dayHint) {
  var dayFirst = 0, monthFirst = 0;
  values.forEach(function (v) { var m = String(v == null ? '' : v).trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-]\d{4}/); if (!m) return; if (+m[1] > 12) dayFirst++; else if (+m[2] > 12) monthFirst++; });
  if (dayFirst && !monthFirst) return 'DD/MM/YYYY';
  if (monthFirst && !dayFirst) return 'MM/DD/YYYY';
  if (dayHint) return 'DD/MM/YYYY';
  return fallback === 'MM/DD/YYYY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY';
}
// The first date that reads two ways ("01/12/2026": 1 Dec or Jan 12), as { text, a, b } with a = the first number and b = the second, or null when the file settles it:
// some row has a part above 12, or no row has two different parts of 12 or less.
export function dateAmbiguity(values) {
  var ex = null;
  for (var i = 0; i < values.length; i++) {
    var m = String(values[i] == null ? '' : values[i]).trim().match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); if (!m) continue;
    var a = +m[1], b = +m[2]; if (a > 12 || b > 12) return null;
    if (!ex && a !== b) ex = { text: m[0], a: a, b: b };
  }
  return ex;
}
// VND files: a decimal comma, thousands dots (500.000,00) and no cents anywhere. A euro or pound file has cents, so it does not match.
function looksVND(values) {
  var dots = false;
  for (var i = 0; i < values.length; i++) {
    var s = String(values[i] == null ? '' : values[i]).replace(/[^\d.,]/g, ''); if (!/\d/.test(s)) continue;
    var c = s.lastIndexOf(','); if (c >= 0 && /[1-9]/.test(s.slice(c + 1))) return false;
    if (/^\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) dots = true;
  }
  return dots;
}

var SYMBOLS = [[/\u20ab|vnd|\u0111/i, 'VND'], [/\$|usd/i, 'USD'], [/\u20ac|eur/i, 'EUR'], [/\u00a3|gbp/i, 'GBP']];
function guessCurrency(values) {
  for (var i = 0; i < values.length; i++) for (var s = 0; s < SYMBOLS.length; s++) if (SYMBOLS[s][0].test(String(values[i] || ''))) return SYMBOLS[s][1];
  return '';
}

function column(rows, i) { return i == null ? [] : rows.map(function (r) { return r[i]; }); }
// The whole first guess for a file: { delimiter, skipRows, decimal, dateFormat, sign, currency, mode: 'one' | 'two', cols, headerCount }
export function guessMapping(text, opt) {
  opt = opt || {};
  var delimiter = opt.delimiter || detectDelimiter(text), rows = core.parseCSV(text, delimiter), skipRows = detectHeader(rows), data = rows.slice(skipRows);
  var cols = guessColumns(rows[0] || [], data, skipRows === 1);
  var money = cols.amount != null ? column(data, cols.amount) : column(data, cols.debit).concat(column(data, cols.credit));
  var two = cols.amount == null && (cols.debit != null || cols.credit != null);
  // The core reads a credit amount as a refund. Money coming in (pay, a transfer) is not a refund, so the credit column is left unmapped; the page offers it.
  var creditSeen = two && cols.credit != null, creditCol = creditSeen ? cols.credit : null; if (two) cols.credit = null;
  var decimal = guessDecimal(money), dateFormat = guessDateFormat(column(data, cols.date), opt.dateFallback, !opt.dateKeep && (delimiter === ';' || decimal === ','));
  var currency = cols.currency != null ? '' : guessCurrency(money) || (decimal === ',' && dateFormat === 'DD/MM/YYYY' && looksVND(money) ? 'VND' : '');
  return { delimiter: delimiter, skipRows: skipRows, decimal: decimal, dateFormat: dateFormat, sign: 'auto', currency: currency, mode: two ? 'two' : 'one', cols: cols,
    headerCount: rows.length, creditSeen: creditSeen, creditCol: creditCol };
}

// ---------- profile <-> mapping ----------
// mapping (what the page edits) -> a profile for core.csvToOps / settings.csvProfiles
export function toProfile(m, extra) {
  var cols = {}, src = m.cols || {};
  ['date', 'posted', 'merchant', 'currency', 'ref', 'last4'].forEach(function (k) { if (src[k] != null) cols[k] = src[k]; });
  if (m.mode === 'two') { if (src.debit != null) cols.debit = src.debit; if (src.credit != null) cols.credit = src.credit; } else if (src.amount != null) cols.amount = src.amount;
  var p = { id: extra.id, bank: extra.bank || extra.id, delimiter: m.delimiter, decimal: m.decimal, dateFormat: m.dateFormat, skipRows: m.skipRows, cols: cols };
  if (m.mode !== 'two') p.sign = m.sign || 'auto';
  if (m.currency) p.currency = m.currency;
  if (extra.paymentMethodId) p.paymentMethodId = extra.paymentMethodId;
  return p;
}
export function fromProfile(p) {
  var c = p.cols || {}, cols = { date: null, posted: null, merchant: null, amount: null, debit: null, credit: null, currency: null, ref: null, last4: null };
  Object.keys(c).forEach(function (k) { if (k in cols && typeof c[k] === 'number') cols[k] = c[k]; });
  return { delimiter: p.delimiter || ',', skipRows: p.skipRows == null ? 1 : p.skipRows, decimal: p.decimal === ',' ? ',' : '.', dateFormat: p.dateFormat === 'MM/DD/YYYY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY',
    sign: p.sign || 'auto', currency: p.currency || '', mode: cols.amount != null ? 'one' : 'two', cols: cols };
}
export function profileId(name) { return fold(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'csv-import'; }
// the profile list with this profile added, or replacing the one with the same id
export function mergeProfile(list, profile) {
  var out = (list || []).filter(function (p) { return p.id !== profile.id; }); out.push(profile); return out;
}

// ---------- cards in the file ----------
function last4Of(v) { var d = String(v == null ? '' : v).replace(/\D/g, ''); return d.length >= 4 ? d.slice(-4) : ''; }
// [{ last4, n }], most rows first. Empty when no column is mapped.
export function cardsInFile(rows, skip, col) {
  if (col == null) return [];
  var m = {}; rows.slice(skip).forEach(function (r) { var k = last4Of(r[col]); if (k) m[k] = (m[k] || 0) + 1; });
  return Object.keys(m).map(function (k) { return { last4: k, n: m[k] }; }).sort(function (a, b) { return b.n - a.n || (a.last4 < b.last4 ? -1 : 1); });
}
export function toCsvText(rows, delim) {
  var q = function (v) { v = String(v == null ? '' : v); return v.indexOf(delim) >= 0 || /["\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return rows.map(function (r) { return r.map(q).join(delim); }).join('\n') + '\n';
}

// ---------- what an import would do ----------
// Runs the core on the file as a dry run. N new + M duplicates + K skipped = every row after the header.
// Duplicates are the rows the core read fine but whose import key is already in the data (the core does not list them, so they are counted here).
// opt.last4: only the rows of this card (the other rows are counted as `otherCard`).
// opt.creditCol: the credit column left unmapped on purpose (money in is not a refund); a row with an amount only there counts as income, not as unreadable.
export function dryRun(db, text, profile, opt) {
  opt = opt || {};
  var rows = core.parseCSV(text, profile.delimiter), skip = profile.skipRows == null ? 1 : profile.skipRows, other = 0, use = text;
  const reasons = [], lineNumbers = [];
  if (opt.last4 && profile.cols.last4 != null) {
    var keep = rows.slice(0, skip).concat(rows.slice(skip).filter(function (r, i) {
      const line = i + skip + 1;
      if (last4Of(r[profile.cols.last4]) === opt.last4) { lineNumbers.push(line); return true; }
      reasons.push({ line, reason: 'other_card' }); return false;
    }));
    other = rows.length - keep.length; rows = keep; use = toCsvText(keep, profile.delimiter);
  }
  var res = core.csvToOps(db, use, profile, opt.evId || null), total = Math.max(0, rows.length - skip);
  var income = 0, unreadable = 0, cc = opt.creditCol, two = profile.cols.amount == null && profile.cols.credit == null && cc != null, dc = profile.cols.debit;
  var filled = function (v) { v = String(v == null ? '' : v).trim(); return v !== '' && NUM_RE.test(v) && /[1-9]/.test(v); };
  var otherProfile = 0, currencyMismatch = 0;
  res.skippedReasons.forEach(function (r) {
    const held = { line: lineNumbers[r.line - skip - 1] || r.line, reason: r.reason };
    reasons.push(held);
    if (r.reason === 'other_profile') { otherProfile++; return; }
    if (r.reason === 'currency_mismatch') { currencyMismatch++; return; }
    var row = rows[r.line - 1];
    if (r.reason === 'income' || (two && row && !(dc != null && filled(row[dc])) && filled(row[cc]) && isDateCell(String(row[profile.cols.date] || '')))) { income++; held.reason = 'income'; } else unreadable++;
  });
  var skipped = res.skippedReasons.length;
  const lines = res.lines.map(n => lineNumbers[n - skip - 1] || n);
  return { reasons, lines, ops: res.ops, total: total, nNew: res.ops.length, nDup: Math.max(0, total - skipped - res.ops.length), skipped: skipped, income: income, unreadable: unreadable, otherProfile: otherProfile, currencyMismatch: currencyMismatch, otherCard: other, sign: res.sign };
}

// ops -> batches of at most maxOps operations and about maxBytes of JSON each (the server refuses a request over 5 MB)
export function batches(ops, maxBytes, maxOps) {
  var out = [], cur = [], size = 0; maxBytes = maxBytes || 1000000; maxOps = maxOps || 2000;
  ops.forEach(function (o) {
    var n = JSON.stringify(o).length + 1;
    if (cur.length && (cur.length >= maxOps || size + n > maxBytes)) { out.push(cur); cur = []; size = 0; }
    cur.push(o); size += n;
  });
  if (cur.length) out.push(cur);
  return out;
}

// the row numbers behind the preview: the first n parsed rows, as strings
export function previewRows(text, delim, n) { return core.parseCSV(text, delim).slice(0, n || 10); }

// A digest avoids storing raw statement cells when the first row is misidentified as a header.
export async function layoutKey(row) {
  if (!row?.length) return '';
  const value = new TextEncoder().encode(JSON.stringify(row.map(fold)));
  const digest = await crypto.subtle.digest('SHA-256', value);
  return row.length + '-' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
export async function matchingLayout(profiles, rows, delimiter) {
  const keys = new Map();
  const matches = [];
  for (const p of profiles) {
    if (!p.headerKey || p.delimiter !== delimiter || !p.skipRows) continue;
    if (!keys.has(p.skipRows)) keys.set(p.skipRows, await layoutKey(rows[p.skipRows - 1]));
    if (keys.get(p.skipRows) === p.headerKey) matches.push(p);
  }
  return matches.length === 1 ? matches[0] : null;
}

// A single high score must include the merchant or plan name. Card, amount and date alone can coincide.
// lines: where each op stands in the file. A choice belongs to that line: the import key changes with the card, the layout name and the columns.
export function reviewRows(db, ops, choices, lines) {
  const prep = core.matchPrep(db);
  return ops.map((op, index) => {
    const tx = op.set, key = lines ? lines[index] : tx.importKey;
    const candidates = tx.type === 'charge' ? core.matchCandidates(db, tx, prep) : [];
    return reviewChoice({ op, index, tx, key, candidates }, choices.get(key));
  });
}
export function reviewChoice(row, choice = {}) {
  const { tx, candidates } = row;
  const best = candidates[0];
  // Only the charge's own words, or an earlier confirmed match, name a plan. The same price or card alone is no rival.
  const said = (x, ...codes) => !!x && codes.some(code => x.why.includes(code));
  const named = candidates.filter(x => said(x, 'merchant', 'plan_name', 'matched_before'));
  const learned = said(best, 'matched_before') && said(best, 'orig_amount', 'amount_close');
  const clear = learned || (named.length === 1 && named[0] === best && best.score >= 60 && said(best, 'merchant', 'plan_name'));
  const plan = choice.plan === undefined ? (clear ? best.sub : null) : candidates.find(x => x.sub.id === choice.plan)?.sub;
  const selected = !choice.skip;
  const ask = selected && candidates.length > 0 && !plan && choice.plan !== '';
  const price = plan?.expectedRenewal || plan?.price;
  const change = selected && price && price.currency === tx.original.currency && price.amount !== tx.original.amount;
  return { ...row, selected, ask, plan, price, change, update: change && choice.price === plan.id };
}
