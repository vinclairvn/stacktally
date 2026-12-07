/* stacktally core: pure logic, no DOM, no I/O. Shared by the UI, the server, the CLI and the tests. */
var core = (function () {
  'use strict';
  var SCHEMA_VERSION = 1;
  var TZ_OFFSET_MIN = 420; // Asia/Ho_Chi_Minh, no DST
  var DAY = 86400000;

  // ---------- schema ----------
  // refs: field -> collection (string field) ; arrays: field -> collection (array of ids)
  var SPEC = {
    providers:      { prefix: 'prov', req: ['name', 'kind'], enums: { kind: ['ai', 'social', 'registrar', 'hosting', 'saas', 'bank', 'payment', 'email', 'affiliate', 'ads', 'analytics', 'webmaster', 'cms', 'other'] },
                      patterns: { logo: /^[a-z0-9][a-z0-9-]{0,63}$/ } }, // logo = file name (no .svg) in <workspace>/logos/ or assets/logos/
    projects:      { prefix: 'proj', req: ['name', 'status'], enums: { status: ['active', 'building', 'paused', 'closed'], scope: ['business', 'personal'] } },
    emails:         { prefix: 'em', req: ['address'], refs: { providerId: 'providers', recoveryEmailId: 'emails' }, enums: { status: ['active', 'restricted', 'suspended', 'recovering', 'closed', 'unknown'], twoFA: ['on', 'off', 'unknown'] } },
    accounts:       { prefix: 'acct', req: ['providerId'], refs: { providerId: 'providers', loginEmailId: 'emails', recoveryEmailId: 'emails' }, arrays: { projectIds: 'projects' }, enums: { status: ['active', 'restricted', 'suspended', 'recovering', 'closed', 'unknown'], twoFA: ['on', 'off', 'unknown'] } },
    paymentMethods: { prefix: 'pm', req: ['label'], enums: { status: ['active', 'expired', 'blocked', 'closed', 'unknown'], network: ['visa', 'mastercard', 'amex', 'jcb', 'napas', 'paypal', 'other', null] } },
    subscriptions:  { prefix: 'sub', req: ['providerId', 'name', 'status'], refs: { providerId: 'providers', accountId: 'accounts', paymentMethodId: 'paymentMethods' }, arrays: { projectIds: 'projects' },
                      enums: { status: ['active', 'trial', 'canceling', 'canceled', 'paused', 'expired', 'unknown'], cycle: ['monthly', 'quarterly', 'yearly', 'weekly', 'term', 'one-time', 'usage', 'lifetime', null], scope: ['business', 'personal', null], category: ['ai', 'domain', 'hosting', 'wp-license', 'saas', 'social', 'email', 'other', null] } },
    transactions:   { prefix: 'txn', req: ['type'], refs: { paymentMethodId: 'paymentMethods', subscriptionId: 'subscriptions', invoiceId: 'invoices', refundOf: 'transactions', providerId: 'providers', domainId: 'domains' },
                      enums: { type: ['charge', 'refund', 'fee'], recon: ['matched', 'unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected', 'disputed', 'partially_refunded', 'refunded'], scope: ['business', 'personal', null] } },
    invoices:       { prefix: 'inv', req: ['date'], refs: { providerId: 'providers', subscriptionId: 'subscriptions', transactionId: 'transactions', paymentMethodId: 'paymentMethods', domainId: 'domains' }, enums: { status: ['paid', 'due', 'failed', 'refunded', 'void', 'unknown'] } },
    domains:        { prefix: 'dom', req: ['name'], refs: { registrarAccountId: 'accounts', registrarId: 'providers', subscriptionId: 'subscriptions', paymentMethodId: 'paymentMethods', projectId: 'projects' }, enums: { status: ['active', 'expired', 'transferring', 'parked', 'closed', 'unknown'] } },
    websites:       { prefix: 'web', req: ['name'], refs: { domainId: 'domains', hostingId: 'hostings', projectId: 'projects' }, enums: { status: ['active', 'building', 'paused', 'closed', 'unknown'] } },
    hostings:       { prefix: 'host', req: ['providerId', 'name'], refs: { providerId: 'providers', accountId: 'accounts', subscriptionId: 'subscriptions' } },
    usageObs:       { prefix: 'uo', req: ['accountId', 'observedAt'], refs: { accountId: 'accounts' } },
    evidence:       { prefix: 'ev', req: ['type'], enums: { type: ['screenshot', 'invoice', 'csv', 'chat', 'manual', 'email'] } },
    audit:          { prefix: 'au', req: ['at', 'op'] }
  };
  // Settings with a fixed set of values. Other settings are free-form. lang = language of the CLI and server text (unset = STACKTALLY_LANG, then en).
  var SETTINGS_SPEC = { lang: { enums: ['en', 'vi'] } };
  var COLLECTIONS = Object.keys(SPEC);
  var META_STATUS = ['verified', 'unverified', 'inferred', 'superseded'];

  function emptyDb() {
    var db = { meta: { schemaVersion: SCHEMA_VERSION, revision: 0, updatedAt: null, updatedBy: null },
      settings: { fx: [], budgets: [], csvProfiles: [], alertDays: [7, 14, 30], usageReadyMaxPct: 90, usageLowPct: 75, staleDays: 45, tzOffsetMin: TZ_OFFSET_MIN } };
    COLLECTIONS.forEach(function (c) { db[c] = []; });
    return db;
  }

  // ---------- migrations: index i migrates from version i to i+1 ----------
  var MIGRATIONS = [];
  function migrate(db) {
    var v = (db.meta && db.meta.schemaVersion) || 1, out = db;
    while (v < SCHEMA_VERSION) { out = MIGRATIONS[v](out); v++; out.meta.schemaVersion = v; }
    // fill only collections that are absent; a present collection of the wrong type is kept so validate() rejects it
    COLLECTIONS.forEach(function (c) { if (out[c] === undefined) out[c] = []; });
    return out;
  }

  // ---------- time (VN wall clock, fixed +07:00) ----------
  function parseT(s) {
    if (s == null || s === '') return null;
    if (typeof s === 'number') return s;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Date.parse(s + 'T00:00:00' + tzStr());
    var t = Date.parse(s); return isNaN(t) ? null : t;
  }
  // time zone comes from settings.tzOffsetMin through configure(); default +07:00
  function tzStr() { var o = TZ_OFFSET_MIN, s = o < 0 ? '-' : '+', a = Math.abs(o); return s + (a / 60 < 10 ? '0' : '') + Math.floor(a / 60) + ':' + (a % 60 < 10 ? '0' : '') + (a % 60); }
  function configure(opts) { if (opts && typeof opts.tzOffsetMin === 'number' && isFinite(opts.tzOffsetMin)) TZ_OFFSET_MIN = opts.tzOffsetMin; return { tzOffsetMin: TZ_OFFSET_MIN }; }
  function vn(ms) { var d = new Date(ms + TZ_OFFSET_MIN * 60000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; }
  function fromVN(y, m, d, h, mi) { return Date.UTC(y, m - 1, d, h || 0, mi || 0) - TZ_OFFSET_MIN * 60000; }
  function isoVN(ms) { var p = vn(ms); function z(n) { return (n < 10 ? '0' : '') + n; } return p.y + '-' + z(p.m) + '-' + z(p.d) + 'T' + z(p.h) + ':' + z(p.mi) + ':00' + tzStr(); }
  function monthRange(y, m) { return { from: fromVN(y, m, 1), to: fromVN(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) }; }
  function addCycle(ms, cycle, n) {
    var p = vn(ms); n = n || 1;
    if (cycle === 'weekly') return ms + 7 * DAY * n;
    var months = cycle === 'monthly' ? n : cycle === 'quarterly' ? 3 * n : cycle === 'yearly' ? 12 * n : 0;
    if (!months) return null;
    var tm = p.m - 1 + months, y = p.y + Math.floor(tm / 12), m = ((tm % 12) + 12) % 12 + 1;
    var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return fromVN(y, m, Math.min(p.d, last), p.h, p.mi);
  }
  var PER_YEAR = { monthly: 12, quarterly: 4, yearly: 1, weekly: 52 };
  // next date of a plan: 'term' = prepaid termMonths (e.g. 24 or 36); null when the cycle cannot repeat
  function nextOf(s, ms, n) { if (s.cycle === 'term') return s.termMonths ? addCycle(ms, 'monthly', (n || 1) * s.termMonths) : null; return addCycle(ms, s.cycle, n); }
  function monthsPerCharge(s) { return s.cycle === 'term' ? (s.termMonths || null) : PER_YEAR[s.cycle] ? 12 / PER_YEAR[s.cycle] : null; }

  // ---------- lookup ----------
  function index(db) {
    var ix = {};
    COLLECTIONS.forEach(function (c) { var m = {}; (Array.isArray(db[c]) ? db[c] : []).forEach(function (r) { if (r) m[r.id] = r; }); ix[c] = m; });
    return ix;
  }

  // ---------- money ----------
  // Rate in force on atMs: the latest rate dated on or before it. With none, the earliest later rate stands in (after=true)
  // so the UI can say "≈ theo tỷ giá ngày …" instead of silently treating a later rate as the real one. atMs null = latest rate.
  function fxInfo(db, cur, atMs) {
    if (!cur || cur === 'VND') return { rate: 1, date: null, after: false };
    var key = cur + '_VND', before = null, later = null;
    (db.settings.fx || []).forEach(function (f) {
      if (f[key] == null) return;
      var t = parseT(f.date); if (t == null) return;
      if (atMs == null || t <= atMs) { if (!before || parseT(before.date) < t) before = f; }
      else if (!later || parseT(later.date) > t) later = f;
    });
    var f = before || later;
    return f ? { rate: f[key], date: f.date, after: !before } : null;
  }
  function fxRate(db, cur, atMs) { var i = fxInfo(db, cur, atMs); return i ? i.rate : null; }
  // returns {vnd, estimated, missingFx}
  function toVND(db, money, atMs) {
    if (!money || money.amount == null) return { vnd: null, estimated: false };
    if (!money.currency || money.currency === 'VND') return { vnd: Math.round(money.amount), estimated: false };
    var i = fxInfo(db, money.currency, atMs);
    if (!i) return { vnd: null, estimated: true, missingFx: true };
    return { vnd: Math.round(money.amount * i.rate), estimated: true, fxDate: i.date, fxAfter: i.after };
  }

  // ---------- validation ----------
  var SECRET_KEYS = /^(password|passwd|pass|pwd|cvv|cvc|pin|secret|token|accessToken|refreshToken|apiKey|api_key|cookie|sessionCookie|recoveryCode|recoveryCodes|privateKey|ssh|cardNumber|pan)$/i;
  var SECRET_VALUES = [
    { re: /(?:^|[^\d])(?:\d[ -]?){13,19}(?:$|[^\d])/, why: 'giống số thẻ đầy đủ' },
    { re: /\bsk-[A-Za-z0-9_-]{16,}/, why: 'giống API key' },
    { re: /\b(?:ghp|gho|xox[abp])_[A-Za-z0-9]{16,}/, why: 'giống token' },
    { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, why: 'private key' }
  ];
  function scanSecrets(obj, path, out) {
    if (obj == null) return out;
    if (typeof obj === 'string') { SECRET_VALUES.forEach(function (s) { if (s.re.test(obj)) out.push(path + ': ' + s.why); }); return out; }
    if (Array.isArray(obj)) { obj.forEach(function (v, i) { scanSecrets(v, path + '[' + i + ']', out); }); return out; }
    if (typeof obj === 'object') Object.keys(obj).forEach(function (k) {
      if (SECRET_KEYS.test(k)) out.push(path + '.' + k + ': tên trường bị cấm (bí mật)');
      scanSecrets(obj[k], path + '.' + k, out);
    });
    return out;
  }
  function validate(db) {
    var errors = [], warnings = [], ix = index(db);
    if (!db.meta || typeof db.meta.revision !== 'number') errors.push('meta.revision thiếu');
    COLLECTIONS.forEach(function (c) {
      var spec = SPEC[c], seen = {};
      if (!Array.isArray(db[c])) { errors.push(c + ' không phải mảng'); return; }
      db[c].forEach(function (r, i) {
        var at = c + '[' + i + ']' + (r && r.id ? ' ' + r.id : '');
        if (!r || typeof r.id !== 'string') { errors.push(at + ': thiếu id'); return; }
        if (seen[r.id]) errors.push(at + ': id trùng'); seen[r.id] = 1;
        if (r.id.indexOf(spec.prefix + '_') !== 0) errors.push(at + ': id phải bắt đầu bằng ' + spec.prefix + '_');
        (spec.req || []).forEach(function (f) { if (r[f] == null || r[f] === '') errors.push(at + ': thiếu ' + f); });
        Object.keys(spec.enums || {}).forEach(function (f) { if (r[f] !== undefined && spec.enums[f].indexOf(r[f]) < 0) errors.push(at + ': ' + f + '=' + JSON.stringify(r[f]) + ' không hợp lệ'); });
        Object.keys(spec.patterns || {}).forEach(function (f) { if (r[f] != null && !(typeof r[f] === 'string' && spec.patterns[f].test(r[f]))) errors.push(at + ': ' + f + '=' + JSON.stringify(r[f]) + ' không hợp lệ (chỉ a-z, 0-9 và dấu "-", tối đa 64 ký tự)'); });
        Object.keys(spec.refs || {}).forEach(function (f) { var v = r[f]; if (v != null && !ix[spec.refs[f]][v]) errors.push(at + ': ' + f + ' trỏ tới ' + v + ' không tồn tại'); });
        Object.keys(spec.arrays || {}).forEach(function (f) {
          var v = r[f]; if (v == null) return;
          if (!Array.isArray(v)) { errors.push(at + ': ' + f + ' phải là mảng'); return; }
          v.forEach(function (x) { if (!ix[spec.arrays[f]][x]) errors.push(at + ': ' + f + ' trỏ tới ' + x + ' không tồn tại'); });
        });
        if (r._meta) {
          if (r._meta.status && META_STATUS.indexOf(r._meta.status) < 0) errors.push(at + ': _meta.status không hợp lệ');
          (r._meta.sources || []).forEach(function (e) { if (!ix.evidence[e]) errors.push(at + ': nguồn ' + e + ' không tồn tại'); });
        } else if (c !== 'audit' && c !== 'evidence') warnings.push(at + ': chưa có _meta (nguồn, trạng thái xác minh)');
        if (c === 'paymentMethods' && r.last4 != null && !/^\d{4}$/.test(String(r.last4))) errors.push(at + ': last4 phải đúng 4 chữ số');
        if (r.renewDecision != null && (c !== 'subscriptions' && c !== 'domains' || typeof r.renewDecision !== 'object' || ['keep', 'drop'].indexOf(r.renewDecision.value) < 0 || parseT(r.renewDecision.for) == null)) errors.push(at + ': renewDecision phải là {value: keep|drop, for: ngày gia hạn}, chỉ trên gói hoặc domain');
        if (c === 'transactions' && r.last4Snapshot != null && !/^\d{4}$/.test(String(r.last4Snapshot))) errors.push(at + ': last4Snapshot phải đúng 4 chữ số');
        ['nextRenewalAt', 'cancelsAt', 'expiresAt', 'autoRenewAt', 'registeredAt', 'observedAt', 'postedAt', 'txnAt', 'date', 'at', 'capturedAt'].forEach(function (f) {
          if (r[f] != null && parseT(r[f]) == null) errors.push(at + ': ' + f + ' không phải ngày hợp lệ');
        });
      });
    });
    Object.keys(SETTINGS_SPEC).forEach(function (k) { var v = (db.settings || {})[k]; if (v != null && SETTINGS_SPEC[k].enums.indexOf(v) < 0) errors.push('settings.' + k + '=' + JSON.stringify(v) + ' không hợp lệ (' + SETTINGS_SPEC[k].enums.join(' | ') + ')'); });
    scanSecrets(db, '$', []).forEach(function (s) { errors.push('BÍ MẬT: ' + s); });
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  // ---------- ops (the only write path, shared by UI and Claude) ----------
  // op: {op:'upsert', c, id, set:{}, unset:[], status, fieldStatus:{f:'verified'|...}, ev:'ev_x'|[..], note}
  //     {op:'delete', c, id, note}
  //     {op:'setting', key, value, note}
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function orderRecord(r) {
    var o = { id: r.id };
    Object.keys(r).forEach(function (k) { if (k !== 'id' && k !== '_meta') o[k] = r[k]; });
    if (r._meta) o._meta = r._meta;
    return o;
  }
  function applyOps(dbIn, ops, by, nowMs) {
    var db = clone(dbIn), now = isoVN(nowMs == null ? Date.now() : nowMs), changes = [];
    var auN = 0, rev = (db.meta.revision || 0) + 1;
    function audit(entry) { auN++; entry.id = 'au_' + rev + '_' + auN; entry.at = now; entry.by = by; db.audit.push(entry); }
    (ops || []).forEach(function (op, k) {
      if (op.op === 'setting') {
        var before = db.settings[op.key];
        if (same(before, op.value)) return;
        db.settings[op.key] = clone(op.value);
        audit({ op: 'setting', entity: 'settings', ref: op.key, before: before === undefined ? null : before, after: op.value, note: op.note || null });
        changes.push({ op: 'setting', key: op.key }); return;
      }
      if (!SPEC[op.c] || op.c === 'audit') throw new Error('op #' + k + ': collection không hợp lệ: ' + op.c);
      if (!op.id) throw new Error('op #' + k + ': thiếu id');
      var arr = db[op.c], i = arr.findIndex(function (r) { return r.id === op.id; });
      if (op.op === 'delete') {
        if (i < 0) return;
        audit({ op: 'delete', entity: op.c, ref: op.id, before: arr[i], after: null, note: op.note || null });
        arr.splice(i, 1); changes.push({ op: 'delete', c: op.c, id: op.id }); return;
      }
      if (op.op !== 'upsert') throw new Error('op #' + k + ': op không hợp lệ: ' + op.op);
      var created = i < 0, rec = created ? { id: op.id } : clone(arr[i]), b = {}, a = {};
      Object.keys(op.set || {}).forEach(function (f) {
        if (f === 'id' || f === '_meta') return;
        if (!same(rec[f], op.set[f])) { b[f] = rec[f] === undefined ? null : rec[f]; a[f] = op.set[f]; rec[f] = clone(op.set[f]); }
      });
      (op.unset || []).forEach(function (f) { if (rec[f] !== undefined) { b[f] = rec[f]; a[f] = null; delete rec[f]; } });
      if (op.c !== 'evidence') {
        var m = rec._meta || { status: 'unverified', sources: [], capturedAt: now, verifiedAt: null, fields: {} };
        var mBefore = JSON.stringify(m);
        if (op.status) { m.status = op.status; if (op.status === 'verified') m.verifiedAt = now; }
        [].concat(op.ev || []).forEach(function (e) { if (m.sources.indexOf(e) < 0) m.sources.push(e); });
        Object.keys(op.fieldStatus || {}).forEach(function (f) {
          m.fields[f] = { status: op.fieldStatus[f], ev: [].concat(op.ev || [])[0] || null, at: now };
        });
        if (op.verified) m.verifiedAt = now;
        rec._meta = m;
        if (JSON.stringify(m) !== mBefore && !Object.keys(a).length) { a._meta = 'cập nhật nguồn/xác minh'; }
      }
      if (!created && !Object.keys(a).length) return;
      rec = orderRecord(rec);
      if (created) arr.push(rec); else arr[i] = rec;
      audit({ op: created ? 'create' : 'update', entity: op.c, ref: op.id, before: created ? null : b, after: a, note: op.note || null });
      changes.push({ op: created ? 'create' : 'update', c: op.c, id: op.id, fields: Object.keys(a) });
    });
    if (changes.length) { db.meta.revision = rev; db.meta.updatedAt = now; db.meta.updatedBy = by; }
    return { db: db, changes: changes };
  }

  // Rebase pending UI ops onto a newer file. Conflict = op sets a field that the other side also changed since base.
  function rebase(baseDb, theirsDb, ops) {
    var bix = index(baseDb), tix = index(theirsDb), conflicts = [];
    (ops || []).forEach(function (op, k) {
      if (op.op === 'setting') { if (!same(baseDb.settings[op.key], theirsDb.settings[op.key]) && !same(theirsDb.settings[op.key], op.value)) conflicts.push({ k: k, key: op.key, theirs: theirsDb.settings[op.key], mine: op.value }); return; }
      var br = bix[op.c] && bix[op.c][op.id], tr = tix[op.c] && tix[op.c][op.id];
      if (op.op === 'delete') { if (br && tr && !same(br, tr)) conflicts.push({ k: k, c: op.c, id: op.id, field: '(xóa)', theirs: 'đã sửa', mine: 'xóa' }); return; }
      if (br && !tr) { conflicts.push({ k: k, c: op.c, id: op.id, field: '(bản ghi)', theirs: 'đã bị xóa', mine: 'sửa' }); return; }
      Object.keys(op.set || {}).forEach(function (f) {
        var bv = br ? br[f] : undefined, tv = tr ? tr[f] : undefined;
        if (!same(bv, tv) && !same(tv, op.set[f])) conflicts.push({ k: k, c: op.c, id: op.id, field: f, base: bv, theirs: tv, mine: op.set[f] });
      });
    });
    return { conflicts: conflicts };
  }

  function serialize(db) {
    var out = { meta: db.meta, settings: db.settings };
    COLLECTIONS.forEach(function (c) { out[c] = (db[c] || []).map(orderRecord); });
    return JSON.stringify(out, null, 2) + '\n';
  }

  // ---------- Claude weekly reset ----------
  function latestObs(db, accountId) {
    var best = null;
    db.usageObs.forEach(function (o) { if (o.accountId === accountId && !(o._meta && o._meta.status === 'superseded') && (!best || parseT(o.observedAt) > parseT(best.observedAt))) best = o; });
    return best;
  }
  function nextWeekday(afterMs, wd, hhmm) {
    var hm = String(hhmm || '00:00').split(':'), p = vn(afterMs);
    var base = fromVN(p.y, p.m, p.d, +hm[0], +hm[1] || 0);
    var delta = (wd - p.wd + 7) % 7, t = base + delta * DAY;
    if (t <= afterMs) t += 7 * DAY;
    return t;
  }
  // state: no_data | no_pct | ready | low | limited | likely_reset
  function claudeStatus(db, accountId, nowMs) {
    var o = latestObs(db, accountId), max = db.settings.usageReadyMaxPct || 90;
    if (!o || o.resetWeekday == null) return { state: 'no_data', obs: o };
    var obsAt = parseT(o.observedAt), r1 = nextWeekday(obsAt, o.resetWeekday, o.resetTime);
    if (nowMs < r1) return { state: o.weekPct == null ? 'no_pct' : o.weekPct >= max ? 'limited' : o.weekPct >= (db.settings.usageLowPct || 75) ? 'low' : 'ready', obs: o, resetAt: r1, pct: o.weekPct, estimated: false };
    return { state: 'likely_reset', obs: o, resetAt: nextWeekday(nowMs, o.resetWeekday, o.resetTime), lastResetAt: r1, pct: null, estimated: true };
  }

  // ---------- renewals (computed, never stored) ----------
  function renewals(db, fromMs, toMs) {
    var out = [], ix = index(db);
    db.subscriptions.forEach(function (s) {
      if (['active', 'trial', 'canceling'].indexOf(s.status) < 0) return;
      var t = parseT(s.nextRenewalAt); if (t == null) return;
      var stop = parseT(s.cancelsAt), money = s.expectedRenewal || s.price || null;
      // A renewal date in the past is not rolled forward silently: it shows as "overdue" until a screenshot/transaction confirms it.
      var p0 = vn(fromMs), dayStart = fromVN(p0.y, p0.m, p0.d);
      // due earlier today still counts as today's charge; earlier days are overdue until confirmed
      if (t < dayStart) { if (stop == null || t < stop) out.push({ kind: 'overdue', sub: s, at: t, money: money }); return; }
      var t0 = t;
      for (var n = 0; t != null && t < toMs && n < 60; n++) {
        if (stop != null && t >= stop) break;
        out.push({ kind: 'charge', sub: s, at: t, money: money });
        t = nextOf(s, t0, n + 1);
      }
      if (stop != null && stop >= fromMs && stop < toMs) out.push({ kind: 'cancels', sub: s, at: stop, money: null });
    });
    db.domains.forEach(function (d) {
      var e = parseT(d.expiresAt), a = parseT(d.autoRenewAt), own = d.subscriptionId && ix.subscriptions[d.subscriptionId];
      var byPlan = billedByPlan(ix, d) && parseT(own.nextRenewalAt) != null;
      if (d.autoRenew === true && (a != null || byPlan)) e = null; // expiry only matters when it will not renew by itself
      if (byPlan) a = null; // charged by its own plan, not twice
      if (e != null && e >= fromMs && e < toMs) out.push({ kind: 'domain_expires', domain: d, at: e, money: d.renewalPrice || null });
      if (a != null && a >= fromMs && a < toMs) out.push({ kind: 'domain_autorenew', domain: d, at: a, money: d.renewalPrice || null });
    });
    out.forEach(function (e) { if (e.money) { var v = toVND(db, e.money, null); e.vnd = v.vnd; e.estimated = v.estimated; } });
    return out.sort(function (x, y) { return x.at - y.at; });
  }

  // ---------- spend ----------
  function txnTime(t) { return parseT(t.postedAt) != null ? parseT(t.postedAt) : parseT(t.txnAt); }
  function txnVND(db, t) {
    if (t.chargedVND != null) return { vnd: t.chargedVND, estimated: false };
    return toVND(db, t.original, txnTime(t));
  }
  // Money actually paid: bank transactions, plus provider invoices marked paid that no transaction covers yet
  // (counted with fromInvoice=true so the UI can say "chưa có sao kê").
  var KIND_CAT = { ai: 'ai', registrar: 'domain', hosting: 'hosting', saas: 'saas', email: 'email', social: 'social' };
  // Each item also carries what the ledger filters on: provider, category, scope, domain, website, projects.
  // paymentMethodId falls back to the plan's card (pmFromPlan=true) so card totals include invoices without a bank line.
  function paidItems(db) {
    var out = [], covered = {}, ix = index(db), webByDom = {};
    db.websites.forEach(function (w) { if (w.domainId) webByDom[w.domainId] = w; });
    function enrich(p, providerId, domainId, original, label) {
      var s = p.subscriptionId && ix.subscriptions[p.subscriptionId], d = domainId && ix.domains[domainId], w = d && webByDom[d.id];
      p.providerId = providerId || (s && s.providerId) || (d && d.registrarId) || null;
      var pv = ix.providers[providerId || (s && s.providerId) || (d && d.registrarId)];
      // no plan: fall back to what the provider sells (registrar fee = domain)
      p.category = (s && s.category) || (d ? 'domain' : null) || (pv && KIND_CAT[pv.kind]) || null;
      p.scope = p.scope || (s && s.scope) || null;
      p.domainId = domainId || null; p.websiteId = w ? w.id : null;
      p.projectIds = (s && s.projectIds && s.projectIds.length) ? s.projectIds.slice() : (d && d.projectId) ? [d.projectId] : (w && w.projectId) ? [w.projectId] : [];
      if (!p.paymentMethodId && s && s.paymentMethodId) { p.paymentMethodId = s.paymentMethodId; p.pmFromPlan = true; }
      p.original = original || null; p.label = label || (s && s.name) || (d && d.name) || null;
      return p;
    }
    db.transactions.forEach(function (t) {
      if (t.invoiceId) covered[t.invoiceId] = 1;
      var v = txnVND(db, t);
      out.push(enrich({ at: txnTime(t), vnd: v.vnd == null ? null : (t.type === 'refund' ? -v.vnd : v.vnd), estimated: v.estimated, subscriptionId: t.subscriptionId || null, scope: t.scope || null, paymentMethodId: t.paymentMethodId || null, src: t, fromInvoice: false, recon: t.recon || null },
        t.providerId, t.domainId, t.original, t.merchant));
    });
    db.invoices.forEach(function (iv) {
      if (iv.status !== 'paid' || iv.transactionId || covered[iv.id]) return;
      var at = parseT(iv.date), v = toVND(db, iv.total, at), s = iv.subscriptionId && ix.subscriptions[iv.subscriptionId];
      out.push(enrich({ at: at, vnd: v.vnd, estimated: v.estimated, subscriptionId: iv.subscriptionId || null, scope: null, paymentMethodId: iv.paymentMethodId || null, src: iv, fromInvoice: true, recon: null },
        iv.providerId, iv.domainId, iv.total, (s && s.name ? s.name : '') + (iv.plan && (!s || iv.plan !== s.name) ? (s ? ' · ' : '') + iv.plan : '')));
    });
    return out;
  }
  // paid items in [from, to), newest first
  function ledger(db, fromMs, toMs) {
    return paidItems(db).filter(function (p) { return p.at != null && (fromMs == null || p.at >= fromMs) && (toMs == null || p.at < toMs); }).sort(function (a, b) { return b.at - a.at; });
  }
  // Paid money per calendar month (VN time) in [fromMs, toMs), split by a ledger field:
  // by = 'category' | 'providerId' | 'paymentMethodId' | 'scope'. Missing key -> 'none'. filter(row) optional (the ledger page passes its facets). Rows with no VND (no fx rate) are skipped and counted in noVND.
  function spendByMonth(db, fromMs, toMs, by, filter) {
    var out = [], idx = {}, p = vn(fromMs), y = p.y, m = p.m;
    while (fromVN(y, m, 1) < toMs) { var k = y + '-' + (m < 10 ? '0' : '') + m; idx[k] = out.length; out.push({ ym: k, from: fromVN(y, m, 1), totalVND: 0, by: {}, count: 0, noVND: 0, estimated: false }); m++; if (m > 12) { m = 1; y++; } }
    ledger(db, fromMs, toMs).forEach(function (r) {
      if (filter && !filter(r)) return;
      var q = vn(r.at), b = out[idx[q.y + '-' + (q.m < 10 ? '0' : '') + q.m]]; if (!b) return;
      if (r.vnd == null) { b.noVND++; return; }
      var key = (by === 'providerId' ? r.providerId : by === 'paymentMethodId' ? r.paymentMethodId : by === 'scope' ? r.scope : r.category) || 'none';
      b.totalVND += r.vnd; b.by[key] = (b.by[key] || 0) + r.vnd; b.count++; b.estimated = b.estimated || r.estimated;
    });
    return out;
  }
  // cols: [{h: header, v: function(row) -> string|number|null}]. UTF-8 BOM so Excel reads Vietnamese; CRLF rows.
  // links from data only open when they are web pages or our own evidence files; blocks javascript:, data:, file: etc.
  function safeUrl(u) {
    if (typeof u !== 'string') return null; var t = u.trim();
    if (/^https?:\/\/[^\s]+$/i.test(t)) return t;
    if (/^(imports|assets)\/[^:\s]*$/.test(t) && t.indexOf('..') < 0) return t;
    return null;
  }
  // ---------- concentration risks: places where losing one thing breaks many things at once ----------
  // info = { hasEnvFile, backupsOutsideData } from the host (server), never file contents.
  function concentrationRisks(db, atMs, info) {
    var st = db.settings || {}, th = st.concentration || {}, out = [];
    var minAcc = th.emailAccounts || 5, share = th.cardShare || 0.7, minPlans = th.cardPlans || 10, minDom = th.registrarDomains || 10;
    var liveSub = function (s) { return ['active', 'trial', 'canceling', 'paused', 'unknown'].indexOf(s.status) >= 0; };
    var liveDom = function (d) { return ['closed', 'expired'].indexOf(d.status) < 0; };
    db.emails.forEach(function (e) {
      var accs = db.accounts.filter(function (a) { return a.loginEmailId === e.id; });
      if (accs.length >= minAcc) out.push({ kind: 'email_hub', level: e.twoFA === 'on' ? 'info' : 'red', email: e, n: accs.length, accounts: accs });
    });
    var selfRec = db.accounts.filter(function (a) { return a.loginEmailId && a.recoveryEmailId === a.loginEmailId; });
    if (selfRec.length) out.push({ kind: 'self_recovery', level: 'amber', n: selfRec.length, accounts: selfRec });
    var perPm = {}, total = 0;
    db.subscriptions.filter(liveSub).forEach(function (s) { var v = monthlyVND(db, s).vnd || 0; total += v; if (!s.paymentMethodId) return; var p = perPm[s.paymentMethodId] || (perPm[s.paymentMethodId] = { n: 0, vnd: 0 }); p.n++; p.vnd += v; });
    db.domains.filter(liveDom).forEach(function (d) { var v = d.renewalPrice ? (toVND(db, d.renewalPrice, null).vnd || 0) / 12 : 0; total += v; if (!d.paymentMethodId) return; var p = perPm[d.paymentMethodId] || (perPm[d.paymentMethodId] = { n: 0, vnd: 0 }); p.n++; p.vnd += v; });
    db.paymentMethods.forEach(function (pm) {
      var p = perPm[pm.id]; if (!p) return;
      var sh = total ? p.vnd / total : 0; if (sh < share && p.n < minPlans) return;
      var days = pm.expYear && pm.expMonth ? Math.floor((monthRange(pm.expYear, pm.expMonth).to - atMs) / DAY) : null;
      out.push({ kind: 'card_hub', level: days != null && days <= 90 ? 'red' : 'amber', pm: pm, n: p.n, share: sh, monthlyVND: p.vnd, expiresInDays: days });
    });
    var byReg = {};
    db.domains.filter(liveDom).forEach(function (d) { var k = d.registrarAccountId || ('reg:' + (d.registrarId || '?')); (byReg[k] = byReg[k] || []).push(d); });
    Object.keys(byReg).forEach(function (k) {
      if (byReg[k].length < minDom) return;
      out.push({ kind: 'registrar_hub', level: 'amber', accountId: k.indexOf('reg:') === 0 ? null : k, registrarId: byReg[k][0].registrarId, n: byReg[k].length, domains: byReg[k] });
    });
    if (info && info.hasEnvFile) out.push({ kind: 'secrets_with_data', level: 'red' });
    if (!(info && info.backupsOutsideData)) out.push({ kind: 'backup_one_place', level: 'amber' });
    var rank = { red: 0, amber: 1, info: 2 };
    return out.sort(function (a, b) { return rank[a.level] - rank[b.level]; });
  }
  function toCSV(rows, cols) {
    function cell(x) {
      if (x == null) return '';
      if (typeof x === 'number') return String(x);
      var s = String(x);
      if (/^[=+\-@\t\r\s|]/.test(s)) s = "'" + s; // a spreadsheet must not run it as a formula
      return /[",\r\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    var lines = [cols.map(function (c) { return cell(c.h); }).join(',')];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return cell(c.v(r)); }).join(',')); });
    return String.fromCharCode(0xFEFF) + lines.join('\r\n') + '\r\n';
  }
  function spend(db, fromMs, toMs, filter) {
    var total = 0, est = false, n = 0, fromInv = 0, unknown = 0;
    paidItems(db).forEach(function (p) {
      if (p.at == null || p.at < fromMs || p.at >= toMs) return;
      if (filter && !filter(p)) return;
      if (p.vnd == null) { unknown++; return; }
      total += p.vnd; est = est || p.estimated; n++; if (p.fromInvoice) fromInv++;
    });
    return { vnd: total, estimated: est, count: n, fromInvoice: fromInv, unknown: unknown };
  }
  function statementPeriod(pm, atMs) {
    var cd = pm && pm.statementCloseDay; if (!cd) return null;
    var p = vn(atMs), closeThis = fromVN(p.y, p.m, Math.min(cd, 28), 23, 59);
    var end = atMs <= closeThis ? closeThis : addCycle(closeThis, 'monthly');
    var start = addCycle(end, 'monthly', -1) + 60000;
    return { from: start, to: end + 60000 };
  }
  function monthlyVND(db, s) {
    var money = s.expectedRenewal || s.price, months = monthsPerCharge(s);
    // usage / one-time / lifetime plans have no monthly cost by nature; a recurring plan without price or cycle is "unknown", not 0
    var noCost = ['usage', 'one-time', 'lifetime'].indexOf(s.cycle) >= 0;
    if (!money || !months) return { vnd: 0, estimated: false, unknown: !noCost && !(money && money.amount === 0) };
    var v = toVND(db, money, null); return { vnd: v.vnd == null ? 0 : v.vnd / months, estimated: v.estimated, missingFx: v.missingFx, unknown: v.vnd == null };
  }
  function recurring(db) {
    var m = 0, est = false, unknown = 0;
    db.subscriptions.forEach(function (s) { if (['active', 'trial'].indexOf(s.status) < 0) return; var v = monthlyVND(db, s); m += v.vnd; est = est || v.estimated; if (v.unknown) unknown++; });
    var ix = index(db);
    db.domains.forEach(function (d) {
      if (d.status !== 'active' || d.autoRenew === false || billedByPlan(ix, d)) return;
      var v = d.renewalPrice ? toVND(db, d.renewalPrice, null) : { vnd: null };
      if (v.vnd == null) { unknown++; return; }
      m += v.vnd / 12; est = est || v.estimated;
    });
    return { monthlyVND: Math.round(m), annualVND: Math.round(m * 12), estimated: est, unknown: unknown };
  }
  function forecastMonth(db, y, mo, nowMs) {
    var r = monthRange(y, mo), actual = spend(db, r.from, Math.min(r.to, nowMs + 1));
    var up = renewals(db, Math.max(r.from, nowMs), r.to).filter(function (e) { return e.kind === 'charge' || e.kind === 'domain_autorenew'; });
    var rest = up.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), unknown = up.filter(function (e) { return e.vnd == null; }).length;
    return { actualVND: actual.vnd, upcomingVND: rest, totalVND: actual.vnd + rest, upcoming: up, estimated: up.some(function (e) { return e.estimated; }), unknown: unknown + actual.unknown };
  }

  // ---------- projects & budgets (equal split) ----------
  // A domain is charged through its own plan when that plan has a price (Hostinger: one plan per domain).
  // A registrar's shared fee plan (Cloudflare, Porkbun…) has no price, so each domain's renewalPrice is the cost.
  function billedByPlan(ix, d) { var own = d.subscriptionId && ix.subscriptions[d.subscriptionId]; return !!(own && (own.price || own.expectedRenewal)); }
  function projectCosts(db) {
    var res = {}, ix = index(db);
    db.projects.forEach(function (p) { res[p.id] = { monthlyVND: 0, items: [] }; });
    db.subscriptions.forEach(function (s) {
      if (['active', 'trial'].indexOf(s.status) < 0 || !s.projectIds || !s.projectIds.length) return;
      var v = monthlyVND(db, s), share = v.vnd / s.projectIds.length;
      s.projectIds.forEach(function (pid) { if (res[pid]) { res[pid].monthlyVND += share; res[pid].items.push({ sub: s, shareVND: share, of: s.projectIds.length }); } });
    });
    db.domains.forEach(function (d) {
      if (!d.projectId || !res[d.projectId] || !d.renewalPrice || d.autoRenew === false || billedByPlan(ix, d)) return;
      var v = toVND(db, d.renewalPrice, null); if (v.vnd) { res[d.projectId].monthlyVND += v.vnd / 12; res[d.projectId].items.push({ domain: d, shareVND: v.vnd / 12, of: 1 }); }
    });
    return res;
  }
  function budgetStatus(db, y, mo) {
    var r = monthRange(y, mo), items = ledger(db, r.from, r.to);
    return (db.settings.budgets || []).map(function (b) {
      var used = 0;
      items.forEach(function (p) {
        if (p.vnd == null) return;
        var v = p.vnd;
        if (b.scope === 'category' && p.category === b.key) used += v;
        if (b.scope === 'scope' && p.scope === b.key) used += v;
        if (b.scope === 'project' && p.projectIds.indexOf(b.key) >= 0) used += v / p.projectIds.length;
      });
      return { budget: b, usedVND: Math.round(used), pct: b.monthlyVND ? Math.round(used * 100 / b.monthlyVND) : null };
    });
  }

  // ---------- reconciliation (suggest only; owner confirms) ----------
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function matchCandidates(db, t) {
    var ix = index(db), at = txnTime(t), v = txnVND(db, t).vnd, out = [];
    db.subscriptions.forEach(function (s) {
      var score = 0, why = [], prov = ix.providers[s.providerId];
      var names = [prov && prov.name].concat((prov && prov.merchantAliases) || []).filter(Boolean).map(norm);
      var md = norm(t.merchant);
      if (md && names.some(function (n) { return n && (md.indexOf(n) >= 0 || n.indexOf(md) >= 0); })) { score += 35; why.push('tên merchant'); }
      if (t.paymentMethodId && s.paymentMethodId === t.paymentMethodId) { score += 20; why.push('cùng thẻ'); }
      var exp = s.expectedRenewal || s.price;
      if (exp && v != null) {
        if (t.original && t.original.currency === exp.currency && Math.abs(t.original.amount - exp.amount) < 0.01) { score += 25; why.push('đúng số tiền gốc'); }
        else { var ev = toVND(db, exp, at).vnd; if (ev && Math.abs(v - ev) / ev <= 0.06) { score += 15; why.push('số VND lệch ≤6%'); } else if (ev) why.push('lệch số tiền'); }
      }
      var nr = parseT(s.nextRenewalAt);
      if (nr != null && at != null && s.cycle && PER_YEAR[s.cycle]) {
        var best = Infinity, x = nr;
        for (var n = -13; n <= 1; n++) { var c = addCycle(nr, s.cycle, n); if (c != null) best = Math.min(best, Math.abs(c - at)); }
        if (best <= 3 * DAY) { score += 20; why.push('đúng ngày gia hạn ±3 ngày'); }
      }
      if (score >= 35) out.push({ sub: s, score: Math.min(score, 100), why: why });
    });
    return out.sort(function (a, b) { return b.score - a.score; }).slice(0, 5);
  }
  function duplicateSuspects(db) {
    var out = [], tx = db.transactions.filter(function (t) { return t.type === 'charge'; });
    for (var i = 0; i < tx.length; i++) for (var j = i + 1; j < tx.length; j++) {
      var a = tx[i], b = tx[j];
      if (a.paymentMethodId && a.paymentMethodId === b.paymentMethodId && a.chargedVND != null && a.chargedVND === b.chargedVND &&
          norm(a.merchant) === norm(b.merchant) && Math.abs(txnTime(a) - txnTime(b)) <= DAY) out.push([a.id, b.id]);
    }
    return out;
  }

  // ---------- verification queue ----------
  // Only what changes a money decision: live plans, cards, accounts, emails, invoices.
  // Transactions live on the reconciliation page; canceled/canceling plans charge nothing more; fields below never change a charge.
  var QUEUE_IGNORE_FIELDS = { accountId: 1, scope: 1, projectIds: 1, notes: 1, handle: 1, ownerLabel: 1, cms: 1, profileUrl: 1, loginEmailId: 1, termMonths: 1 };
  var QUEUE_MONEY_FIELDS = { nextRenewalAt: 1, price: 1, expectedRenewal: 1, cycle: 1 };
  // a domain's card and price come from its registrar plan; which domain an invoice paid for never changes the amount
  var QUEUE_IGNORE_BY = { domains: { paymentMethodId: 1, renewalPrice: 1 }, invoices: { domainId: 1, transactionId: 1, subscriptionId: 1 } };
  function verificationQueue(db, nowMs) {
    var out = [], stale = (db.settings.staleDays || 45) * DAY;
    COLLECTIONS.forEach(function (c) {
      if (c === 'audit' || c === 'evidence' || c === 'usageObs' || c === 'transactions') return;
      db[c].forEach(function (r) {
        var m = r._meta || {}, reasons = [];
        if (m.status === 'superseded') return;
        if (c === 'subscriptions' && ['canceled', 'canceling', 'expired'].indexOf(r.status) >= 0) return;
        if (c === 'domains' && ['closed', 'expired'].indexOf(r.status) >= 0) return; // a dropped domain charges nothing more
        if (m.status !== 'verified') reasons.push({ kind: 'record', status: m.status || 'unverified', text: m.status === 'inferred' ? 'suy luận' : 'chưa xác minh' });
        Object.keys(m.fields || {}).forEach(function (f) { var st = m.fields[f].status; if (st !== 'verified' && !QUEUE_IGNORE_FIELDS[f] && !(QUEUE_IGNORE_BY[c] && QUEUE_IGNORE_BY[c][f]) && (st !== 'inferred' || (c === 'subscriptions' && QUEUE_MONEY_FIELDS[f]))) reasons.push({ kind: 'field', field: f, status: st, text: f + ': ' + (st === 'inferred' ? 'suy luận' : 'chưa xác minh') }); });
        if (m.status === 'verified' && m.verifiedAt && nowMs - parseT(m.verifiedAt) > stale) reasons.push({ kind: 'stale', text: 'quá ' + (db.settings.staleDays || 45) + ' ngày chưa kiểm lại' });
        if (c === 'transactions' && ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected'].indexOf(r.recon) >= 0) reasons.push({ kind: 'recon', status: r.recon, text: 'đối soát: ' + r.recon });
        if (reasons.length) out.push({ c: c, rec: r, reasons: reasons });
      });
    });
    return out;
  }

  // ---------- CSV import ----------
  function parseCSV(text, delim) {
    delim = delim || ','; var rows = [], row = [], f = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
      if (ch === '"') q = true; else if (ch === delim) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x.trim() !== ''; }); });
  }
  function num(s, dec) { if (s == null) return null; var x = String(s).trim(); if (!x) return null; if (dec === ',') x = x.replace(/\./g, '').replace(',', '.'); else x = x.replace(/,/g, ''); x = x.replace(/[^\d.\-]/g, ''); var n = parseFloat(x); return isNaN(n) ? null : n; }
  function csvDate(s, fmt) {
    s = String(s || '').trim(); var m;
    if (fmt === 'DD/MM/YYYY' && (m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    if (fmt === 'MM/DD/YYYY' && (m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/))) return m[3] + '-' + ('0' + m[1]).slice(-2) + '-' + ('0' + m[2]).slice(-2);
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[0];
    return null;
  }
  // profile: {id, bank, delimiter, decimal, dateFormat, skipRows, cols:{date, posted, merchant, amount, debit, credit, currency, ref}, paymentMethodId}
  function csvToOps(db, text, profile, evId) {
    var rows = parseCSV(text, profile.delimiter).slice(profile.skipRows || 1), ops = [], col = profile.cols, skipped = [];
    var existing = {}; db.transactions.forEach(function (t) { if (t.importKey) existing[t.importKey] = 1; });
    rows.forEach(function (r, i) {
      function g(k) { return col[k] == null ? null : r[col[k]]; }
      var date = csvDate(g('date'), profile.dateFormat), posted = csvDate(g('posted'), profile.dateFormat) || date;
      var amt = col.amount != null ? num(g('amount'), profile.decimal) : (num(g('debit'), profile.decimal) || -(num(g('credit'), profile.decimal) || 0));
      if (!date || amt == null || amt === 0) { skipped.push(i + (profile.skipRows || 1) + 1); return; }
      var key = [profile.id, date, g('merchant'), amt, g('ref') || ''].join('|');
      if (existing[key]) return; existing[key] = 1;
      var type = amt < 0 ? 'refund' : 'charge', cur = (g('currency') || 'VND').trim().toUpperCase();
      var id = 'txn_' + date.replace(/-/g, '') + '_' + Math.abs(hash(key)).toString(36);
      var set = { type: type, txnAt: date, postedAt: posted, merchant: (g('merchant') || '').trim(), original: { amount: Math.abs(amt), currency: cur },
        chargedVND: cur === 'VND' ? Math.abs(amt) : null, paymentMethodId: profile.paymentMethodId || null, recon: 'unmatched', bankRef: g('ref') || null, importKey: key };
      ops.push({ op: 'upsert', c: 'transactions', id: id, set: set, status: 'verified', ev: evId ? [evId] : [], note: 'import CSV ' + profile.id });
    });
    return { ops: ops, skipped: skipped };
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return h; }

  // ---------- Vietnamese labels (shared by UI, CLI export and CSV) ----------
  var L = {
    sub: { active: 'Đang dùng', trial: 'Dùng thử', canceling: 'Sắp hủy', canceled: 'Đã hủy', paused: 'Tạm dừng', expired: 'Hết hạn', unknown: 'Chưa rõ' },
    acct: { active: 'Đang hoạt động', restricted: 'Bị hạn chế', suspended: 'Bị khóa', recovering: 'Đang khôi phục', closed: 'Đã đóng', unknown: 'Chưa rõ' },
    proj: { active: 'Đang chạy', building: 'Đang làm', paused: 'Tạm dừng', closed: 'Đã đóng' },
    recon: { matched: 'Đã khớp', unmatched: 'Chưa khớp', possible: 'Có thể khớp', amount_mismatch: 'Lệch số tiền', duplicate_suspected: 'Nghi trùng', disputed: 'Đang khiếu nại', partially_refunded: 'Hoàn một phần', refunded: 'Đã hoàn' },
    meta: { verified: 'Đã xác minh', unverified: 'Chưa xác minh', inferred: 'Suy luận', superseded: 'Đã thay' },
    cl: { ready: 'Dùng được ngay', low: 'Gần hết', limited: 'Hết hạn mức', likely_reset: 'Cần ảnh mới', no_pct: 'Chưa biết %', no_data: 'Chưa có dữ liệu' },
    cycle: { monthly: 'tháng', quarterly: 'quý', yearly: 'năm', term: 'kỳ trả trước', weekly: 'tuần', usage: 'theo mức dùng', 'one-time': 'một lần', lifetime: 'trọn đời' },
    cat: { ai: 'AI', domain: 'Domain', hosting: 'Hosting', 'wp-license': 'WordPress', saas: 'SaaS', social: 'Mạng xã hội', email: 'Email', other: 'Khác' },
    scope: { business: 'Công việc', personal: 'Cá nhân' },
    twoFA: { on: 'Bật', off: 'Tắt', unknown: 'Chưa rõ' },
    inv: { paid: 'Đã trả', due: 'Chờ trả', failed: 'Lỗi', refunded: 'Đã hoàn', void: 'Hủy', unknown: 'Chưa rõ' },
    type: { charge: 'Trừ tiền', refund: 'Hoàn tiền', fee: 'Phí' },
    dom: { active: 'Đang dùng', expired: 'Hết hạn', transferring: 'Đang chuyển', parked: 'Để không', closed: 'Đã bỏ', unknown: 'Chưa rõ' },
    kind: { ai: 'AI', social: 'Mạng xã hội', registrar: 'Nhà đăng ký domain', hosting: 'Hosting', saas: 'SaaS', bank: 'Ngân hàng', payment: 'Thanh toán', email: 'Email', affiliate: 'Affiliate', ads: 'Quảng cáo', analytics: 'Analytics', webmaster: 'Webmaster', cms: 'CMS', other: 'Khác' }
  };
  var COLL_NAME = { providers: 'Nhà cung cấp', projects: 'Dự án', emails: 'Email', accounts: 'Tài khoản', paymentMethods: 'Thẻ', subscriptions: 'Gói dịch vụ', transactions: 'Giao dịch', invoices: 'Hóa đơn', domains: 'Domain', websites: 'Website', hostings: 'Hosting', usageObs: 'Quan sát usage', evidence: 'Bằng chứng' };
  // ---------- CSV export columns (one copy: UI "Xuất CSV" and `stacktally export`) ----------
  // view: ledger (rows from ledger()) | subscriptions | domains | accounts | websites (rows = records)
  function exportCols(db, view) {
    var ix = index(db);
    function nm(c, id) { var r = id && ix[c][id]; return r ? (r.name || r.label || r.address || r.handle || r.id) : ''; }
    function d(ms) { return ms == null ? '' : dayKey(ms); }
    function amt(m) { return m && m.amount != null ? m.amount : null; }
    function cur(m) { return m ? m.currency || 'VND' : ''; }
    function vnd(m, at) { return m ? toVND(db, m, at == null ? null : at).vnd : null; }
    function ms(r) { return (r._meta && L.meta[r._meta.status]) || ''; }
    function dec(r) { return r.renewDecision ? (r.renewDecision.value === 'keep' ? 'Giữ' : 'Bỏ') + ' (' + r.renewDecision.for + ')' : ''; }
    var C = {
      ledger: [
        { h: 'Ngày', v: function (p) { return d(p.at); } }, { h: 'Nhà cung cấp', v: function (p) { return nm('providers', p.providerId); } },
        { h: 'Nội dung', v: function (p) { return p.label; } }, { h: 'Nhóm', v: function (p) { return L.cat[p.category] || p.category || ''; } },
        { h: 'Công việc/Cá nhân', v: function (p) { return L.scope[p.scope] || ''; } }, { h: 'Website', v: function (p) { return nm('websites', p.websiteId); } },
        { h: 'Dự án', v: function (p) { return p.projectIds.map(function (x) { return nm('projects', x); }).join('; '); } },
        { h: 'Thẻ', v: function (p) { return nm('paymentMethods', p.paymentMethodId) + (p.pmFromPlan ? ' (theo gói)' : ''); } },
        { h: 'Số gốc', v: function (p) { return amt(p.original); } }, { h: 'Tiền tệ', v: function (p) { return cur(p.original); } },
        { h: 'VND', v: function (p) { return p.vnd; } }, { h: 'VND ước theo tỷ giá', v: function (p) { return p.estimated ? 'có' : ''; } },
        { h: 'Nguồn', v: function (p) { return p.fromInvoice ? 'hóa đơn (chưa có sao kê)' : 'sao kê ngân hàng'; } },
        { h: 'Số hóa đơn', v: function (p) { return p.fromInvoice ? p.src.number || '' : (p.src.invoiceId && ix.invoices[p.src.invoiceId] ? ix.invoices[p.src.invoiceId].number || '' : ''); } },
        { h: 'Đối soát', v: function (p) { return p.recon ? L.recon[p.recon] || p.recon : ''; } }],
      subscriptions: [
        { h: 'Gói', v: function (s) { return s.name; } }, { h: 'Nhà cung cấp', v: function (s) { return nm('providers', s.providerId); } },
        { h: 'Tài khoản', v: function (s) { var a = ix.accounts[s.accountId]; return a ? (a.loginEmailId && ix.emails[a.loginEmailId] ? ix.emails[a.loginEmailId].address : a.handle || a.id) : ''; } },
        { h: 'Nhóm', v: function (s) { return L.cat[s.category] || ''; } }, { h: 'Trạng thái', v: function (s) { return L.sub[s.status] || s.status; } },
        { h: 'Chu kỳ', v: function (s) { return s.cycle === 'term' ? s.termMonths + ' tháng' : L.cycle[s.cycle] || ''; } }, { h: 'Gia hạn', v: function (s) { return s.nextRenewalAt ? String(s.nextRenewalAt).slice(0, 10) : ''; } },
        { h: 'Giá', v: function (s) { return amt(s.expectedRenewal || s.price); } }, { h: 'Tiền tệ', v: function (s) { return cur(s.expectedRenewal || s.price); } },
        { h: 'VND/tháng', v: function (s) { var v = monthlyVND(db, s).vnd; return v ? Math.round(v) : null; } },
        { h: 'Thẻ', v: function (s) { return nm('paymentMethods', s.paymentMethodId); } }, { h: 'Công việc/Cá nhân', v: function (s) { return L.scope[s.scope] || ''; } },
        { h: 'Quyết định gia hạn', v: dec }, { h: 'Dữ liệu', v: ms }],
      domains: [
        { h: 'Domain', v: function (x) { return x.name; } }, { h: 'Nhà đăng ký', v: function (x) { return nm('providers', x.registrarId); } },
        { h: 'Tài khoản', v: function (x) { return nm('accounts', x.registrarAccountId); } }, { h: 'Hết hạn', v: function (x) { return x.expiresAt ? String(x.expiresAt).slice(0, 10) : ''; } },
        { h: 'Tự gia hạn', v: function (x) { return x.autoRenew === true ? 'Bật' : x.autoRenew === false ? 'Tắt' : 'Chưa rõ'; } }, { h: 'Ngày tự gia hạn', v: function (x) { return x.autoRenewAt ? String(x.autoRenewAt).slice(0, 10) : ''; } },
        { h: 'Giá gia hạn', v: function (x) { return amt(x.renewalPrice); } }, { h: 'Tiền tệ', v: function (x) { return cur(x.renewalPrice); } }, { h: 'VND', v: function (x) { return vnd(x.renewalPrice); } },
        { h: 'Thẻ', v: function (x) { return nm('paymentMethods', x.paymentMethodId); } },
        { h: 'Website', v: function (x) { var w = db.websites.find(function (w) { return w.domainId === x.id; }); return w ? w.name : ''; } },
        { h: 'Quyết định gia hạn', v: dec }, { h: 'Dữ liệu', v: ms }],
      accounts: [
        { h: 'Tài khoản', v: function (a) { return a.handle || ''; } }, { h: 'Nền tảng', v: function (a) { return a.platform || nm('providers', a.providerId); } },
        { h: 'Email đăng nhập', v: function (a) { return nm('emails', a.loginEmailId); } }, { h: 'Trạng thái', v: function (a) { return L.acct[a.status] || ''; } },
        { h: '2FA', v: function (a) { return L.twoFA[a.twoFA] || ''; } }, { h: 'Dự án', v: function (a) { return (a.projectIds || []).map(function (x) { return nm('projects', x); }).join('; '); } },
        { h: 'Trang', v: function (a) { return a.profileUrl || ''; } }, { h: 'Dữ liệu', v: ms }],
      websites: [
        { h: 'Website', v: function (w) { return w.name; } }, { h: 'Domain', v: function (w) { return nm('domains', w.domainId); } },
        { h: 'Hosting', v: function (w) { return nm('hostings', w.hostingId); } }, { h: 'CMS', v: function (w) { return w.cms || ''; } },
        { h: 'Dự án', v: function (w) { return nm('projects', w.projectId); } }, { h: 'Trạng thái', v: function (w) { return L.proj[w.status] || ''; } }]
    };
    return C[view] || null;
  }

  // ---------- savings hints ----------
  // kind: closed_projects | no_website | price_up | unknown_status. Each item: {kind, sub|domain, why, monthlyVND}
  function savingsHints(db) {
    var ix = index(db), out = [], hasWeb = {}, last = {};
    db.websites.forEach(function (w) { if (w.domainId && w.status !== 'closed') hasWeb[w.domainId] = 1; });
    // last amount actually paid per plan / per domain, in the original currency
    paidItems(db).forEach(function (p) {
      if (!p.original || p.original.amount == null || p.at == null || p.src.type === 'refund') return;
      [p.subscriptionId && 'sub:' + p.subscriptionId, p.domainId && 'dom:' + p.domainId].forEach(function (k) { if (k && (!last[k] || last[k].at < p.at)) last[k] = { at: p.at, money: p.original }; });
    });
    function priceUp(k, next) { var l = last[k]; return l && next && next.amount && l.money.currency === next.currency && l.money.amount > 0 && next.amount >= l.money.amount * 1.2 ? l : null; }
    db.subscriptions.forEach(function (s) {
      var live = ['active', 'trial'].indexOf(s.status) >= 0, mv = monthlyVND(db, s).vnd;
      var ps = (s.projectIds || []).map(function (p) { return ix.projects[p]; }).filter(Boolean);
      if (live && ps.length && ps.every(function (p) { return p.status === 'paused' || p.status === 'closed'; })) out.push({ kind: 'closed_projects', sub: s, why: 'mọi dự án dùng gói này đã tạm dừng/đóng', monthlyVND: mv });
      var l = live && priceUp('sub:' + s.id, s.expectedRenewal || s.price);
      if (l) out.push({ kind: 'price_up', sub: s, why: 'lần gia hạn tới ' + fmtMoneyPlain(s.expectedRenewal || s.price) + ', lần trước chỉ trả ' + fmtMoneyPlain(l.money), monthlyVND: mv });
      if (s.status === 'unknown' && (s.expectedRenewal || s.price)) out.push({ kind: 'unknown_status', sub: s, why: 'chưa biết còn chạy không; nếu còn thì vẫn bị trừ ' + fmtMoneyPlain(s.expectedRenewal || s.price), monthlyVND: mv });
    });
    db.domains.forEach(function (d) {
      if (d.status !== 'active' || d.autoRenew === false) return;
      var v = d.renewalPrice ? toVND(db, d.renewalPrice, null).vnd : null;
      if (!hasWeb[d.id] && !d.projectId) out.push({ kind: 'no_website', domain: d, why: 'chưa có website, chưa gắn dự án', monthlyVND: v ? v / 12 : null });
      var l = priceUp('dom:' + d.id, d.renewalPrice);
      if (l) out.push({ kind: 'price_up', domain: d, why: 'gia hạn ' + fmtMoneyPlain(d.renewalPrice) + ', lần trước chỉ trả ' + fmtMoneyPlain(l.money), monthlyVND: v ? v / 12 : null });
    });
    return out;
  }
  function fmtMoneyPlain(m) { return m ? (m.currency === 'VND' ? Math.round(m.amount).toLocaleString('vi-VN') + 'đ' : (m.currency === 'USD' ? '$' : m.currency + ' ') + m.amount) : '—'; }

  // ---------- renewal decisions ----------
  // renewDecision {value: 'keep'|'drop', for: 'YYYY-MM-DD'} holds for that one renewal date only; the next date asks again.
  // Monthly/weekly/usage plans are not asked every month (savings hints cover them).
  function dayKey(ms) { return isoVN(ms).slice(0, 10); }
  function renewalDecisions(db, nowMs) {
    var subDays = (db.settings.decideSubDays || 30) * DAY, domDays = (db.settings.decideDomainDays || 45) * DAY, pending = [], todos = [], seen = {};
    renewals(db, nowMs, nowMs + domDays).forEach(function (e) {
      var rec = e.sub || e.domain, c = e.sub ? 'subscriptions' : 'domains', key = c + ':' + rec.id;
      if (seen[key] || e.kind === 'cancels' || e.kind === 'overdue') return;
      if (e.sub && (e.at - nowMs > subDays || ['monthly', 'weekly', 'usage'].indexOf(e.sub.cycle) >= 0 || e.sub.status === 'canceling' || !(e.money && e.money.amount))) return;
      seen[key] = 1;
      var when = dayKey(e.at), dec = rec.renewDecision && rec.renewDecision.for === when ? rec.renewDecision.value : null;
      var auto = e.sub ? e.sub.autoRenew !== false : e.kind === 'domain_autorenew' || e.domain.autoRenew === true;
      var item = { c: c, rec: rec, at: e.at, when: when, money: e.money, vnd: e.vnd, autoRenew: auto, decision: dec };
      if (!dec) pending.push(item);
      else if (dec === 'drop' && auto) todos.push(Object.assign({ todo: 'turn_off' }, item));
      else if (dec === 'keep' && !auto) todos.push(Object.assign({ todo: 'renew_manually' }, item));
    });
    return { pending: pending, todos: todos };
  }

  // ---------- cards that will fail a charge ----------
  // A card is valid through the end of its expiry month. Flag: cards already expired or expiring within 90 days (every live item on them),
  // and items whose next known charge date falls after the card expires. Grouped by provider: one fix per provider page.
  function cardRisks(db, nowMs) {
    var ix = index(db), out = [];
    db.paymentMethods.forEach(function (pm) {
      if (!pm.expYear || !pm.expMonth) return;
      var end = fromVN(pm.expMonth === 12 ? pm.expYear + 1 : pm.expYear, pm.expMonth === 12 ? 1 : pm.expMonth + 1, 1), soon = end - nowMs <= 90 * DAY || pm.status === 'expired';
      var byProv = {}, order = [];
      function add(provId, rec, c, at) { var k = provId || 'none'; if (!byProv[k]) { byProv[k] = { providerId: provId || null, items: [], firstAt: at }; order.push(k); } byProv[k].items.push({ c: c, rec: rec, at: at }); if (at != null && (byProv[k].firstAt == null || at < byProv[k].firstAt)) byProv[k].firstAt = at; }
      db.subscriptions.forEach(function (s) {
        if (s.paymentMethodId !== pm.id || ['active', 'trial'].indexOf(s.status) < 0 || s.autoRenew === false) return;
        var t = parseT(s.nextRenewalAt);
        if (soon || (t != null && t >= end)) add(s.providerId, s, 'subscriptions', t);
      });
      db.domains.forEach(function (d) {
        if (d.paymentMethodId !== pm.id || d.status !== 'active' || d.autoRenew !== true || billedByPlan(ix, d)) return;
        var t = parseT(d.autoRenewAt) != null ? parseT(d.autoRenewAt) : parseT(d.expiresAt);
        if (soon || (t != null && t >= end)) add(d.registrarId, d, 'domains', t);
      });
      if (order.length) out.push({ pm: pm, expiresEnd: end, soon: soon, providers: order.map(function (k) { return byProv[k]; }) });
    });
    return out;
  }

  return { SCHEMA_VERSION: SCHEMA_VERSION, SPEC: SPEC, SETTINGS_SPEC: SETTINGS_SPEC, COLLECTIONS: COLLECTIONS, DAY: DAY, emptyDb: emptyDb, migrate: migrate, validate: validate, scanSecrets: scanSecrets,
    applyOps: applyOps, rebase: rebase, serialize: serialize, index: index, parseT: parseT, vn: vn, fromVN: fromVN, isoVN: isoVN, monthRange: monthRange, addCycle: addCycle,
    fxRate: fxRate, fxInfo: fxInfo, safeUrl: safeUrl, concentrationRisks: concentrationRisks, configure: configure, tzStr: tzStr, toVND: toVND, latestObs: latestObs, claudeStatus: claudeStatus, nextWeekday: nextWeekday, renewals: renewals, spend: spend, txnVND: txnVND, txnTime: txnTime,
    statementPeriod: statementPeriod, paidItems: paidItems, nextOf: nextOf, monthlyVND: monthlyVND, recurring: recurring, forecastMonth: forecastMonth, projectCosts: projectCosts, budgetStatus: budgetStatus,
    matchCandidates: matchCandidates, duplicateSuspects: duplicateSuspects, verificationQueue: verificationQueue, parseCSV: parseCSV, csvToOps: csvToOps, savingsHints: savingsHints,
    ledger: ledger, spendByMonth: spendByMonth, toCSV: toCSV, exportCols: exportCols, L: L, COLL_NAME: COLL_NAME, renewalDecisions: renewalDecisions, cardRisks: cardRisks, billedByPlan: billedByPlan, dayKey: dayKey };
})();

export { core };
export default core;
