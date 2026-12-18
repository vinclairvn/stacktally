/* stacktally core: pure logic, no DOM, no I/O. Shared by the UI, the server, the CLI and the tests. */
var core = (function () {
  'use strict';
  var SCHEMA_VERSION = 2;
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
    subscriptions:  { prefix: 'sub', req: ['providerId', 'name', 'status'], refs: { providerId: 'providers', accountId: 'accounts', paymentMethodId: 'paymentMethods' }, arrays: { projectIds: 'projects' }, enums: { billingAnchorDay: [29, 30, 31],
                      status: ['active', 'trial', 'canceling', 'canceled', 'paused', 'expired', 'unknown'], cycle: ['monthly', 'quarterly', 'yearly', 'weekly', 'term', 'one-time', 'usage', 'lifetime', null], scope: ['business', 'personal', null], category: ['ai', 'domain', 'hosting', 'wp-license', 'saas', 'social', 'email', 'bill', 'insurance', 'membership', 'loan', 'other', null] } },
    transactions:   { prefix: 'txn', req: ['type'], refs: { paymentMethodId: 'paymentMethods', subscriptionId: 'subscriptions', invoiceId: 'invoices', refundOf: 'transactions', providerId: 'providers', domainId: 'domains' },
                      enums: { type: ['charge', 'refund', 'fee'], recon: ['matched', 'unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected', 'disputed', 'partially_refunded', 'refunded'], scope: ['business', 'personal', null] },
                      patterns: { cycleKey: /^sub_[^@\s]+@\d{4}-\d{2}-\d{2}$/ }, // <plan id>@<due day>: which bill of which plan this transaction paid
                      bools: ['markedPaid'] }, // true while a "Paid" entry stands in for a bank line
    invoices:       { prefix: 'inv', req: ['date'], refs: { providerId: 'providers', subscriptionId: 'subscriptions', transactionId: 'transactions', paymentMethodId: 'paymentMethods', domainId: 'domains' }, enums: { status: ['paid', 'due', 'failed', 'refunded', 'void', 'unknown'] } },
    domains:        { prefix: 'dom', req: ['name'], refs: { registrarAccountId: 'accounts', registrarId: 'providers', subscriptionId: 'subscriptions', paymentMethodId: 'paymentMethods', projectId: 'projects' }, enums: { status: ['active', 'expired', 'transferring', 'parked', 'closed', 'unknown'] } },
    websites:       { prefix: 'web', req: ['name'], refs: { domainId: 'domains', hostingId: 'hostings', projectId: 'projects' }, enums: { status: ['active', 'building', 'paused', 'closed', 'unknown'] } },
    hostings:       { prefix: 'host', req: ['providerId', 'name'], refs: { providerId: 'providers', accountId: 'accounts', subscriptionId: 'subscriptions' } },
    usageObs:       { prefix: 'uo', req: ['accountId', 'observedAt'], refs: { accountId: 'accounts' }, bools: ['allowed'] }, // source: 'codex' and 'claude-code' are readings a program stored; any other text is a note on a typed one
    evidence:       { prefix: 'ev', req: ['type'], enums: { type: ['screenshot', 'invoice', 'csv', 'chat', 'manual', 'email'] } },
    audit:          { prefix: 'au', req: ['at', 'op'] }
  };
  // What a person can edit, per collection: [field, type, enum label group (UI) | ref collection]. The record editor and the chat read it.
  var FIELDS = {
    providers: [['name', 'text'], ['kind', 'enum', 'kind'], ['merchantAliases', 'list'], ['logo', 'text'], ['billingUrl', 'text'], ['website', 'text'], ['notes', 'textarea']],
    projects: [['name', 'text'], ['kind', 'text'], ['status', 'enum', 'proj'], ['scope', 'enum', 'scope'], ['notes', 'textarea']],
    emails: [['address', 'text'], ['providerId', 'ref', 'providers'], ['recoveryEmailId', 'ref', 'emails'], ['twoFA', 'enum', 'twoFA'], ['status', 'enum', 'acct'], ['notes', 'textarea']],
    accounts: [['providerId', 'ref', 'providers'], ['platform', 'text'], ['handle', 'text'], ['profileUrl', 'text'], ['loginEmailId', 'ref', 'emails'], ['recoveryEmailId', 'ref', 'emails'], ['projectIds', 'refs', 'projects'], ['status', 'enum', 'acct'], ['twoFA', 'enum', 'twoFA'], ['createdAt', 'date'], ['lastActivityAt', 'date'], ['notes', 'textarea']],
    paymentMethods: [['label', 'text'], ['bank', 'text'], ['network', 'enum', 'net'], ['type', 'text'], ['last4', 'text'], ['expMonth', 'number'], ['expYear', 'number'], ['ownerLabel', 'text'], ['statementCloseDay', 'number'], ['dueDay', 'number'], ['status', 'enum', 'pmst'], ['notes', 'textarea']],
    subscriptions: [['name', 'text'], ['providerId', 'ref', 'providers'], ['accountId', 'ref', 'accounts'], ['plan', 'text'], ['tier', 'text'], ['category', 'enum', 'cat'], ['groupId', 'cgroup'], ['scope', 'enum', 'scope'], ['status', 'enum', 'sub'], ['cycle', 'enum', 'cycle'], ['termMonths', 'number'], ['price', 'money'], ['expectedRenewal', 'money'], ['priceVaries', 'check'], ['autoRenew', 'bool'], ['nextRenewalAt', 'date'], ['cancelsAt', 'date'], ['trialEndsAt', 'date'], ['paymentMethodId', 'ref', 'paymentMethods'], ['projectIds', 'refs', 'projects'], ['billingUrl', 'text'], ['todo', 'text'], ['todoNote', 'textarea'], ['notes', 'textarea']],
    transactions: [['type', 'enum', 'type'], ['txnAt', 'date'], ['postedAt', 'date'], ['merchant', 'text'], ['original', 'money'], ['chargedVND', 'number'], ['fees', 'number'], ['paymentMethodId', 'ref', 'paymentMethods'], ['subscriptionId', 'ref', 'subscriptions'], ['domainId', 'ref', 'domains'], ['invoiceId', 'ref', 'invoices'], ['recon', 'enum', 'recon'], ['scope', 'enum', 'scope'], ['refundOf', 'ref', 'transactions'], ['notes', 'textarea']],
    invoices: [['date', 'date'], ['plan', 'text'], ['total', 'money'], ['status', 'enum', 'inv'], ['subscriptionId', 'ref', 'subscriptions'], ['paymentMethodId', 'ref', 'paymentMethods'], ['transactionId', 'ref', 'transactions'], ['fileRef', 'text'], ['notes', 'textarea']],
    domains: [['name', 'text'], ['registrarId', 'ref', 'providers'], ['registrarAccountId', 'ref', 'accounts'], ['registeredAt', 'date'], ['expiresAt', 'date'], ['autoRenew', 'bool'], ['autoRenewAt', 'date'], ['renewalPrice', 'money'], ['paymentMethodId', 'ref', 'paymentMethods'], ['dnsProvider', 'text'], ['projectId', 'ref', 'projects'], ['status', 'enum', 'dom'], ['notes', 'textarea']],
    websites: [['name', 'text'], ['url', 'text'], ['domainId', 'ref', 'domains'], ['hostingId', 'ref', 'hostings'], ['cms', 'text'], ['projectId', 'ref', 'projects'], ['status', 'enum', 'web'], ['notes', 'textarea']],
    hostings: [['name', 'text'], ['providerId', 'ref', 'providers'], ['accountId', 'ref', 'accounts'], ['plan', 'text'], ['type', 'text'], ['subscriptionId', 'ref', 'subscriptions'], ['notes', 'textarea']],
    usageObs: [['accountId', 'ref', 'accounts'], ['observedAt', 'datetime'], ['weekPct', 'number'], ['resetWeekday', 'enum', 'wd'], ['resetTime', 'text'], ['note', 'textarea']],
    evidence: [['type', 'text'], ['ref', 'text'], ['capturedAt', 'date'], ['note', 'textarea']]
  };
  var ADAPTERS = ['codex', 'claude-code', 'manual']; // where a reading can come from
  // Settings with a fixed set of values. Other settings are free-form. lang = language of the CLI and server text (unset = STACKTALLY_LANG, then en).
  var CURRENCY_RE = /^[A-Z]{3}$/;
  // reportCurrency = ISO 4217 code every report number is in (unset: see reportCurrencyOf).
  // ui = { layout: { <page>: [{ id, w: 1|2|3, hidden }] } }: which blocks a page shows, in what order and width (see ui/lib/layout.js).
  var ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/, PAGE_RE = /^[a-z]{1,24}$/;
  function checkUiSetting(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    if (v.layout === undefined) return true;
    var L = v.layout; if (!L || typeof L !== 'object' || Array.isArray(L)) return false;
    return Object.keys(L).every(function (page) {
      var list = L[page];
      return PAGE_RE.test(page) && Array.isArray(list) && list.length <= 60 && list.every(function (b) {
        return b && typeof b === 'object' && !Array.isArray(b) && Object.prototype.hasOwnProperty.call(b, 'id') &&
          typeof b.id === 'string' && ID_RE.test(b.id) && !Object.prototype.hasOwnProperty.call(Object.prototype, b.id) &&
          (b.w === undefined || b.w === 1 || b.w === 2 || b.w === 3) && (b.hidden === undefined || typeof b.hidden === 'boolean');
      });
    });
  }
  // ---------- what the user tracks: groups ----------
  // settings.tracking = { groups: [group ids that are on], custom: [{ id: 'grp_<slug>', name }] }. A group is one kind of recurring cost; a switched-off group
  // is only left out of its own views (tab, Today blocks), its records stay and the ledger still counts the money paid. Unset = inferred from the data (trackingOf).
  var TRACK_GROUPS = ['apps', 'ai', 'domains', 'bills', 'insurance', 'memberships', 'loans'];
  var CATEGORY_GROUP = { ai: 'ai', domain: 'domains', hosting: 'domains', bill: 'bills', insurance: 'insurance', membership: 'memberships', loan: 'loans' }; // any other category (and none) = apps
  var CUSTOM_ID_RE = /^grp_[a-z0-9][a-z0-9_-]{0,39}$/, MAX_CUSTOM = 12, MAX_GROUP_NAME = 40;
  function trackingIssues(v) {
    var out = [];
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [issue('bad_tracking', 'settings.tracking', { allowed: '{ groups: [...], custom: [{ id, name }] }' })];
    var custom = v.custom === undefined ? [] : v.custom, ids = {};
    if (!Array.isArray(custom) || custom.length > MAX_CUSTOM) return [issue('bad_tracking', 'settings.tracking.custom', { allowed: 'custom: [{ id, name }] (at most ' + MAX_CUSTOM + ')' })];
    custom.forEach(function (c, i) {
      var at = 'settings.tracking.custom[' + i + ']';
      if (!c || typeof c !== 'object' || Array.isArray(c) || typeof c.id !== 'string' || !CUSTOM_ID_RE.test(c.id) || typeof c.name !== 'string' || !c.name.trim() || c.name.length > MAX_GROUP_NAME) { out.push(issue('bad_tracking_custom', at, { max: MAX_GROUP_NAME })); return; }
      if (ids[c.id] || TRACK_GROUPS.indexOf(c.id) >= 0) out.push(issue('duplicate_tracking_group', at, { id: c.id })); ids[c.id] = 1;
    });
    if (!Array.isArray(v.groups)) { out.push(issue('bad_tracking', 'settings.tracking.groups', { allowed: 'groups: [' + TRACK_GROUPS.join(', ') + ', grp_...]' })); return out; }
    var seen = {};
    v.groups.forEach(function (g, i) {
      if (typeof g !== 'string' || (TRACK_GROUPS.indexOf(g) < 0 && !ids[g])) out.push(issue('unknown_tracking_group', 'settings.tracking.groups[' + i + ']', { group: String(g).slice(0, 40) }));
      else if (seen[g]) out.push(issue('duplicate_tracking_group', 'settings.tracking.groups[' + i + ']', { id: g })); seen[g] = 1;
    });
    return out;
  }
  function customGroupsOf(db) { var tr = db && db.settings && db.settings.tracking; return tr && Array.isArray(tr.custom) ? tr.custom.filter(function (c) { return c && typeof c.id === 'string'; }) : []; }
  // The group a plan belongs to: its own custom group (groupId), else the group of its category.
  function groupOfPlan(s) { if (s.groupId) return s.groupId; return CATEGORY_GROUP[s.category] || 'apps'; }
  // Which groups have records. Domains, websites and hostings belong to 'domains'; plans go by groupOfPlan; AI usage readings belong to 'ai'.
  function groupsWithData(db) {
    var on = {};
    (db.subscriptions || []).forEach(function (s) { on[groupOfPlan(s)] = 1; });
    if ((db.domains || []).length || (db.websites || []).length || (db.hostings || []).length) on.domains = 1;
    if ((db.usageObs || []).length) on.ai = 1;
    return on;
  }
  // The groups in force: settings.tracking when it is set, else every group that has data (nothing is written), else just 'apps' for an empty workspace.
  // Returns { groups: [ids that are on], custom: [{ id, name }], inferred: bool, hidden: [built-in ids that are off] }.
  function trackingOf(db) {
    var tr = db.settings && db.settings.tracking;
    if (tr && typeof tr === 'object' && Array.isArray(tr.groups)) {
      var custom = customGroupsOf(db), known = {}; TRACK_GROUPS.forEach(function (g) { known[g] = 1; }); custom.forEach(function (c) { known[c.id] = 1; });
      var groups = tr.groups.filter(function (g, i, a) { return known[g] && a.indexOf(g) === i; });
      return { groups: groups, custom: custom, inferred: false, hidden: TRACK_GROUPS.filter(function (g) { return groups.indexOf(g) < 0; }) };
    }
    var has = groupsWithData(db), inf = TRACK_GROUPS.filter(function (g) { return has[g]; });
    if (!inf.length) inf = ['apps'];
    return { groups: inf, custom: [], inferred: true, hidden: TRACK_GROUPS.filter(function (g) { return inf.indexOf(g) < 0; }) };
  }
  function groupOn(db, g) { return trackingOf(db).groups.indexOf(g) >= 0; }
  // notSubscriptions = merchant keys (see recurringSuspects) the owner said are not subscriptions.
  function checkNotSubs(v) { return Array.isArray(v) && v.length <= 500 && v.every(function (k) { return typeof k === 'string' && k.length > 0 && k.length <= 60 && /^[a-z0-9 ]+$/.test(k); }); }
  function notificationDefaults() {
    return { os: false, ntfy: { on: false, url: '' }, webhook: { on: false, url: '' }, updateCheck: false };
  }
  function httpsEndpoint(value) {
    if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\/[^/]/i.test(value) || /[\s\\#]/.test(value)) return false;
    try { var u = new URL(value); return !!u.hostname && !u.username && !u.password; } catch { return false; }
  }
  function validNotifications(n) {
    if (!importObject(n) || Object.keys(n).length !== 4 || typeof n.os !== 'boolean' || typeof n.updateCheck !== 'boolean') return false;
    return ['ntfy', 'webhook'].every(function (k) {
      var ch = n[k];
      return importObject(ch) && Object.keys(ch).length === 2 && typeof ch.on === 'boolean' &&
        (httpsEndpoint(ch.url) || (!ch.on && ch.url === ''));
    });
  }
  function redactNotificationAudit(db) {
    if (!Array.isArray(db.audit)) return;
    db.audit.forEach(function (entry) {
      if (entry && entry.op === 'setting' && entry.ref === 'notifications') {
        entry.before = null; entry.after = null; delete entry.note;
      }
    });
  }
  function exportJson(db) {
    var copy = clone(db);
    delete copy.settings.notifications;
    redactNotificationAudit(copy);
    return serialize(copy);
  }
  var SETTINGS_SPEC = { notifications: { check: validNotifications, allowed: '{ os, ntfy, webhook, updateCheck } (HTTPS)' }, notSubscriptions: { check: checkNotSubs, allowed: '[merchant key, ...] (lower-case letters, digits and spaces)' }, lang: { enums: ['en', 'vi'] }, reportCurrency: { pattern: CURRENCY_RE, allowed: 'AAA (ISO 4217)' }, ui: { check: checkUiSetting, allowed: '{ layout: { page: [{ id, w: 1|2|3, hidden }] } }' } };
  var COLLECTIONS = Object.keys(SPEC);
  var META_STATUS = ['verified', 'unverified', 'inferred', 'superseded'];

  function emptyDb() {
    var db = { meta: { schemaVersion: SCHEMA_VERSION, revision: 0, updatedAt: null, updatedBy: null },
      settings: { fx: [], budgets: [], csvProfiles: [], alertDays: [7, 14, 30], usageReadyMaxPct: 90, usageLowPct: 75, staleDays: 45, tzOffsetMin: TZ_OFFSET_MIN } };
    COLLECTIONS.forEach(function (c) { db[c] = []; });
    return db;
  }

  // ---------- migrations: index i migrates from version i to i+1 ----------
  function eachRecordMoney(db, visit) {
    COLLECTIONS.forEach(function (c) {
      if (c === 'audit' || !Array.isArray(db[c])) return;
      db[c].forEach(function (record) {
        if (!record) return;
        Object.keys(record).forEach(function (key) {
          var money = record[key];
          if (key !== '_meta' && money && typeof money === 'object' && money.amount != null) visit(money);
        });
      });
    });
  }
  // 1 -> 2: a budget limit is { monthly, currency } instead of monthlyVND; the number is kept as it is, with currency 'VND'.
  var MIGRATIONS = [null, function (db) {
    var st = db.settings;
    eachRecordMoney(db, function (money) { if (!money.currency) money.currency = 'VND'; });
    if (st && Array.isArray(st.budgets)) st.budgets = st.budgets.map(function (b) {
      if (!b || b.monthlyVND === undefined) return b;
      var o = {};
      Object.keys(b).forEach(function (k) { if (k === 'monthlyVND') { o.monthly = b[k]; o.currency = 'VND'; } else o[k] = b[k]; });
      return o;
    });
    return db;
  }];
  // A file from a newer stacktally, or with a format number that is not a positive whole number, is refused (error.code newer_schema | bad_schema_version);
  // it is never rewritten, so nothing a newer version stored is lost. A file without a number is version 1.
  function migrate(db) {
    var raw = db && db.meta ? db.meta.schemaVersion : undefined, v = raw == null ? 1 : raw, out = db;
    if (typeof v !== 'number' || !isFinite(v) || Math.floor(v) !== v || v < 1) { var bad = new Error('invalid schemaVersion: ' + JSON.stringify(raw)); bad.code = 'bad_schema_version'; bad.params = { version: JSON.stringify(raw).slice(0, 40), supported: SCHEMA_VERSION }; throw bad; }
    if (v > SCHEMA_VERSION) { var newer = new Error('this file was made by a newer stacktally (schemaVersion ' + v + ', supported ' + SCHEMA_VERSION + '): update first'); newer.code = 'newer_schema'; newer.params = { version: v, supported: SCHEMA_VERSION }; throw newer; }
    while (v < SCHEMA_VERSION) { out = MIGRATIONS[v](out); v++; out.meta.schemaVersion = v; }
    redactNotificationAudit(out);
    // fill only collections that are absent; a present collection of the wrong type is kept so validate() rejects it
    COLLECTIONS.forEach(function (c) { if (out[c] === undefined) out[c] = []; });
    return out;
  }

  // ---------- time (workspace wall clock) ----------
  function parseT(s) {
    if (s == null || s === '') return null;
    if (typeof s === 'number') return s;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      // a day that does not exist (2026-13-45, 2026-02-30) is not a date; Date.parse would roll the last one into March
      var y = +s.slice(0, 4), mo = +s.slice(5, 7), d = +s.slice(8, 10);
      if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
      var day = Date.parse(s + 'T00:00:00' + tzStr()); return isNaN(day) ? null : day;
    }
    var t = Date.parse(s); return isNaN(t) ? null : t;
  }
  // time zone comes from settings.tzOffsetMin through configure(); default +07:00
  function tzStr() { var o = TZ_OFFSET_MIN, s = o < 0 ? '-' : '+', a = Math.abs(o); return s + (a / 60 < 10 ? '0' : '') + Math.floor(a / 60) + ':' + (a % 60 < 10 ? '0' : '') + (a % 60); }
  function validTzOffset(n) { return typeof n === 'number' && Math.floor(n) === n && n >= -720 && n <= 840; }
  function configure(opts) { if (opts && validTzOffset(opts.tzOffsetMin)) TZ_OFFSET_MIN = opts.tzOffsetMin; return { tzOffsetMin: TZ_OFFSET_MIN }; }
  function vn(ms) { var d = new Date(ms + TZ_OFFSET_MIN * 60000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), wd: d.getUTCDay(), h: d.getUTCHours(), mi: d.getUTCMinutes() }; }
  function fromVN(y, m, d, h, mi) { return Date.UTC(y, m - 1, d, h || 0, mi || 0) - TZ_OFFSET_MIN * 60000; }
  function isoVN(ms) { var p = vn(ms); function z(n) { return (n < 10 ? '0' : '') + n; } return p.y + '-' + z(p.m) + '-' + z(p.d) + 'T' + z(p.h) + ':' + z(p.mi) + ':00' + tzStr(); }
  function monthRange(y, m) { return { from: fromVN(y, m, 1), to: fromVN(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) }; }
  function addCycle(ms, cycle, n, anchorDay) {
    var p = vn(ms); n = n || 1;
    if (cycle === 'weekly') return ms + 7 * DAY * n;
    var months = cycle === 'monthly' ? n : cycle === 'quarterly' ? 3 * n : cycle === 'yearly' ? 12 * n : 0;
    if (!months) return null;
    var tm = p.m - 1 + months, y = p.y + Math.floor(tm / 12), m = ((tm % 12) + 12) % 12 + 1;
    var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return fromVN(y, m, Math.min(anchorDay || p.d, last), p.h, p.mi);
  }
  var PER_YEAR = { monthly: 12, quarterly: 4, yearly: 1, weekly: 52 };
  // next date of a plan: 'term' = prepaid termMonths (e.g. 24 or 36); null when the cycle cannot repeat
  function nextOf(s, ms, n) { if (s.cycle === 'term') return s.termMonths ? addCycle(ms, 'monthly', (n || 1) * s.termMonths, billingDay(s)) : null; return addCycle(ms, s.cycle, n, billingDay(s)); }
  function billingDay(s) {
    var due = parseT(s.nextRenewalAt);
    if (due == null) return null;
    var p = vn(due), last = new Date(Date.UTC(p.y, p.m, 0)).getUTCDate();
    return p.d === last ? Math.max(p.d, s.billingAnchorDay || 0) : p.d;
  }
  function advanceFields(s, to) {
    var fields = { nextRenewalAt: stampLike(s.nextRenewalAt, to) }, day = billingDay(s);
    if (s.cycle !== 'weekly' && day >= 29) fields.billingAnchorDay = day;
    return fields;
  }
  function monthsPerCharge(s) { return s.cycle === 'term' ? (s.termMonths || null) : PER_YEAR[s.cycle] ? 12 / PER_YEAR[s.cycle] : null; }

  // ---------- lookup ----------
  function index(db) {
    var ix = {};
    COLLECTIONS.forEach(function (c) { var m = {}; (Array.isArray(db[c]) ? db[c] : []).forEach(function (r) { if (r) m[r.id] = r; }); ix[c] = m; });
    return ix;
  }

  // ---------- money ----------
  // Every report number is in one currency: settings.reportCurrency, else reportCurrencyOf(db).
  // Rates are pairs in settings.fx: [{ date, 'USD_VND': 25400, 'EUR_USD': 1.08, source }]. Key "AAA_BBB" = how many BBB one AAA buys.
  var PAIR_RE = /^([A-Z]{3})_([A-Z]{3})$/;
  var digitsCache = {};
  // decimals of a currency (VND 0, USD 2): amounts in the report currency are rounded to this
  function currencyDigits(cur) {
    if (digitsCache[cur] == null) { try { digitsCache[cur] = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).resolvedOptions().maximumFractionDigits; } catch (e) { digitsCache[cur] = 2; } }
    return digitsCache[cur];
  }
  function roundDecimal(x, places) {
    if (!Number.isFinite(x)) return x;
    var parts = Math.abs(x).toString().split('e'), mantissa = parts[0].split('.');
    var digits = mantissa.join(''), cut = mantissa[0].length + Number(parts[1] || 0) + places;
    if (cut >= digits.length) return x;
    if (cut < 0) return 0;
    // Shift the decimal point in the string and inspect the first discarded digit before converting back.
    var units = BigInt(digits.slice(0, cut) || '0');
    if (digits[cut] >= '5') units++;
    return Math.sign(x) * Number(units + 'e-' + places);
  }
  function roundTo(x, cur) { return roundDecimal(Number(x), currencyDigits(cur)); }
  // The currency of the reports. Set: settings.reportCurrency. Unset (a workspace made before the setting existed, or a new one):
  // VND when the data has anything in VND (an fx key with VND, a price, an invoice or a charge in VND), else the currency used by most
  // money values, else USD (an empty new workspace). Pure: it reads the data, it writes nothing.
  function reportCurrencyOf(db) {
    var st = db.settings || {};
    if (typeof st.reportCurrency === 'string' && CURRENCY_RE.test(st.reportCurrency)) return st.reportCurrency;
    var fx = Array.isArray(st.fx) ? st.fx : [], i, k;
    for (i = 0; i < fx.length; i++) for (k in fx[i]) { var m = PAIR_RE.exec(k); if (m && (m[1] === 'VND' || m[2] === 'VND')) return 'VND'; }
    var count = {}, order = [];
    function see(c) { if (typeof c === 'string' && CURRENCY_RE.test(c)) { if (!count[c]) { count[c] = 0; order.push(c); } count[c]++; } }
    if (Array.isArray(db.transactions) && db.transactions.some(function (r) { return r && r.chargedVND != null; })) return 'VND';
    eachRecordMoney(db, function (money) { see(money.currency); });
    if (Array.isArray(st.budgets)) st.budgets.forEach(function (b) { if (b && b.monthly != null) see(b.currency); });
    if (count.VND) return 'VND';
    order.sort(function (a, b) { return count[b] - count[a] || (a < b ? -1 : 1); });
    return order[0] || 'USD';
  }
  // One hop: the pair itself, else its inverse. Rate in force on atMs = the latest one dated on or before it; with none, the earliest
  // later rate stands in (after=true) so the UI can say "≈ at the rate of <date>" instead of treating a later rate as the real one.
  // atMs null = latest rate. Never guesses: no pair -> null.
  function fxPick(db, key, inverse, atMs) {
    var before = null, later = null;
    (db.settings.fx || []).forEach(function (f) {
      if (!f) return;
      var r = +f[key]; if (!(r > 0)) return;
      var t = parseT(f.date); if (t == null) return;
      if (atMs == null || t <= atMs) { if (!before || before.t < t) before = { t: t, f: f, r: r }; }
      else if (!later || later.t > t) later = { t: t, f: f, r: r };
    });
    var p = before || later;
    return p ? { rate: inverse ? 1 / p.r : p.r, date: p.f.date, t: p.t, after: !before } : null;
  }
  function fxHop(db, from, to, atMs) {
    var c = [fxPick(db, from + '_' + to, false, atMs), fxPick(db, to + '_' + from, true, atMs)].filter(Boolean);
    c.sort(function (a, b) { return (a.after - b.after) || (a.after ? a.t - b.t : b.t - a.t); });
    return c[0] || null;
  }
  function fxCurrencies(db) {
    var set = {};
    (db.settings.fx || []).forEach(function (f) { if (f) Object.keys(f).forEach(function (k) { var m = PAIR_RE.exec(k); if (m) { set[m[1]] = 1; set[m[2]] = 1; } }); });
    return Object.keys(set).sort();
  }
  // Rate to turn 1 `from` into `to` on atMs: {rate, date, after, via}. Direct pair, else inverse, else a cross through one common
  // currency (EUR -> USD -> VND). A cross prefers rates in force on atMs, then the newest. Missing -> null.
  function fxInfo(db, from, to, atMs) {
    if (!from || !to || from === to) return { rate: 1, date: null, after: false, via: null };
    var d = fxHop(db, from, to, atMs);
    if (d) return { rate: d.rate, date: d.date, after: d.after, via: null };
    var best = null;
    fxCurrencies(db).forEach(function (c) {
      if (c === from || c === to) return;
      var a = fxHop(db, from, c, atMs), b = a && fxHop(db, c, to, atMs);
      if (!b) return;
      var cand = { rate: a.rate * b.rate, t: Math.min(a.t, b.t), date: a.t >= b.t ? a.date : b.date, dates: [a.date, b.date], after: a.after || b.after, via: c };
      if (!best || cand.after < best.after || (cand.after === best.after && cand.t > best.t)) best = cand;
    });
    return best ? { rate: best.rate, date: best.date, dates: best.dates, after: best.after, via: best.via } : null;
  }
  function fxRate(db, from, to, atMs) { var i = fxInfo(db, from, to, atMs); return i ? i.rate : null; }
  // money in `to` (default: the report currency). Money with no currency counts as already in `to`.
  // returns {amount, currency, estimated, missingFx?, fxDate?, fxAfter?, fxVia?}; amount null = unknown (no money, or no rate)
  function convert(db, money, atMs, to) {
    if (!money || money.amount == null) return { amount: null, currency: to, estimated: false };
    var from = money.currency || to;
    if (from === to) return { amount: roundTo(money.amount, to), currency: to, estimated: false };
    var i = fxInfo(db, from, to, atMs);
    if (!i) return { amount: null, currency: to, estimated: true, missingFx: true };
    var result = { amount: roundTo(money.amount * i.rate, to), currency: to, estimated: true, fxDate: i.date, fxAfter: i.after, fxVia: i.via };
    if (i.dates) result.fxDates = i.dates;
    return result;
  }
  function toReport(db, money, atMs, to) { return convert(db, money, atMs, to || reportCurrencyOf(db)); }
  // One converted money column of a table. entries[i] is a row: money {amount, currency} (no currency = already in `to`),
  // null = the row has no price (counts as unknown), undefined = the row is not part of the sum. money.estimated = true (a price that changes every
  // month) marks the row and the total estimated even in the report currency.
  // Returns { rows: [{ amount, estimated, missingFx }], total: { amount, currency, estimated, unknown } }. Each row is rounded to the
  // currency's digits before it is added, so the column adds up to the total exactly as it is shown.
  function convertColumn(db, entries, to, atMs) {
    to = to || reportCurrencyOf(db); var sum = 0, est = false, unknown = 0;
    var rows = entries.map(function (m) {
      if (m === undefined) return { amount: null, estimated: false, skipped: true };
      if (m === null || m.amount == null) { unknown++; return { amount: null, estimated: false, noPrice: true }; }
      var v = convert(db, m, atMs == null ? null : atMs, to), e = v.estimated || m.estimated === true;
      if (v.amount == null) { unknown++; return { amount: null, estimated: true, missingFx: true }; }
      sum += v.amount; est = est || e; return { amount: v.amount, estimated: e, varies: m.estimated === true };
    });
    return { rows: rows, total: { amount: roundTo(sum, to), currency: to, estimated: est, unknown: unknown } };
  }
  // Deprecated, removed in 0.3: use toReport(db, money, atMs, 'VND'). Returns the old shape {vnd, ...} plus the new fields.
  function toVND(db, money, atMs) { var r = convert(db, money, atMs, 'VND'); r.vnd = r.amount; return r; }
  // Text typed by a person -> a rate (null when it is not one). The language says which mark groups thousands: en "25,990" or "1.08", vi "25.990" or "1,08".
  // A lone mark that is not the language's thousands pattern is read as the decimal point, so "1,08" in English is 1.08.
  function parseRate(text, lang) {
    var x = String(text == null ? '' : text).replace(/[\s ]/g, '');
    if (!/^\d[\d.,]*$/.test(x)) return null;
    var thou = lang === 'vi' ? '.' : ',', dec = lang === 'vi' ? ',' : '.';
    var grouped = new RegExp('^\\d{1,3}(\\' + thou + '\\d{3})+(\\' + dec + '\\d+)?$');
    if (grouped.test(x)) x = x.split(thou).join('').replace(dec, '.');
    else if (x.indexOf(dec) < 0 && x.split(thou).length === 2) x = x.replace(thou, '.');
    else if (x.split(thou).length > 1 || x.split(dec).length > 2) return null;
    else x = x.replace(dec, '.');
    var n = /^\d+(\.\d+)?$/.test(x) ? parseFloat(x) : NaN; return isFinite(n) && n > 0 ? n : null;
  }

  // ---------- money text: one copy for the UI and the CLI ----------
  // formatMoney(n, cur, { locale, compact, bare, min, units }) -> "$1,234.50", "25.990 ₫" (vi-VN).
  // compact: "$25.7K", "₫25.7M", and with the Vietnamese units "25,7 tr ₫". Amounts under `min` stay in full (default 1 million for a
  // currency without decimals such as VND, else 10 thousand). bare: the number without the currency (chart axes).
  // units = { k, m, b }: the words after the number, from the caller's language table (they carry their own space).
  var UNITS_EN = { k: 'K', m: 'M', b: 'B' }, nfCache = {};
  function numberFormat(loc, cur, bare, minFrac, maxFrac) {
    var key = [loc, cur, bare ? 1 : 0, minFrac, maxFrac].join('|');
    if (nfCache[key]) return nfCache[key];
    if (bare) return (nfCache[key] = new Intl.NumberFormat(loc, { minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac }));
    var o = { style: 'currency', currency: cur, minimumFractionDigits: minFrac, maximumFractionDigits: maxFrac };
    // the narrow symbol: "$" and not "US$" in Vietnamese; a runtime that does not know the option gets the default
    try { return (nfCache[key] = new Intl.NumberFormat(loc, Object.assign({ currencyDisplay: 'narrowSymbol' }, o))); } catch (e) { return (nfCache[key] = new Intl.NumberFormat(loc, o)); }
  }
  // Keep the currency code explicit, including codes Intl cannot format as currency.
  function currencyCodeText(n, cur, loc, digits) {
    return numberFormat(loc, null, true, digits, digits).format(roundDecimal(n, digits)) + ' ' + String(cur);
  }
  function formatMoney(n, cur, o) {
    o = o || {};
    if (typeof n !== 'number' || isNaN(n)) return '—';
    var loc = o.locale || 'en-US', digits = currencyDigits(cur), a = Math.abs(n), u = o.units || UNITS_EN;
    var min = o.min != null ? o.min : (digits === 0 ? 1e6 : 1e4);
    var div = !o.compact || a < min ? 1 : a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : 1e3;
    if (div === 1) { var f = o.bare ? 0 : digits; try { return numberFormat(loc, cur, o.bare, f, f).format(roundDecimal(n, f)); } catch (e) { return currencyCodeText(n, cur, loc, digits); } }
    var places = div === 1e9 ? 2 : 1;
    var parts; try { parts = numberFormat(loc, cur, o.bare, 0, places).formatToParts(roundDecimal(n / div, places)); } catch (e) { return currencyCodeText(n, cur, loc, digits); }
    var at = -1;
    parts.forEach(function (p, i) { if (p.type === 'integer' || p.type === 'group' || p.type === 'decimal' || p.type === 'fraction') at = i; });
    return parts.map(function (p, i) { return p.value + (i === at ? (div === 1e9 ? u.b : div === 1e6 ? u.m : u.k) : ''); }).join('');
  }

  // ---------- validation ----------
  // validate() returns errors and warnings as {code, at, params}: a stable code, where it happened, and the values for the sentence.
  // The core never writes a sentence. The UI and the CLI turn a code into text in the user's language (key "err.<code>").
  var ERROR_CODES = ['meta_revision_missing', 'not_array', 'missing_id', 'duplicate_id', 'bad_id_prefix', 'missing_field', 'bad_enum', 'bad_pattern', 'dangling_ref', 'not_list',
    'bad_meta_status', 'missing_source', 'no_meta', 'bad_last4', 'bad_renew_decision', 'bad_date', 'bad_setting', 'secret_key', 'secret_value',
    'bad_tracking', 'bad_tracking_custom', 'duplicate_tracking_group', 'unknown_tracking_group', 'dangling_group', 'bad_price_varies',
    'bad_currency', 'bad_day_of_month', 'bad_exp_month', 'bad_exp_year', 'bad_amount', 'bad_tz_offset', 'bad_boolean', 'duplicate_cycle_key',
    'bad_usage', 'bad_week_pct', 'bad_sources', 'card_reference'];
  function issue(code, at, params) { return { code: code, at: at || null, params: params || {} }; }
  var SECRET_KEYS = /^(password|passwd|pass|pwd|cvv|cvc|pin|secret|token|accessToken|refreshToken|apiKey|api_key|cookie|sessionCookie|recoveryCode|recoveryCodes|privateKey|ssh|cardNumber|pan)$/i;
  // Other secret shapes are matched on the value alone. A card number is not (see maskCardNumbers): any 13-19 digits would also match bank references and phone numbers.
  var SECRET_VALUES = [
    { re: /\bsk-[A-Za-z0-9_-]{16,}/, what: 'api_key' },
    { re: /\b(?:ghp|gho|xox[abp])_[A-Za-z0-9]{16,}/, what: 'token' },
    { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: 'private_key' }
  ];
  // Fields that hold references and ids by design (a bank reference, an import key, an invoice number, any *Id): a long number there is not a card.
  var REF_FIELD = /^(?:id|ref|reference|bankRef|importKey|invoiceNo|invoiceNumber|orderNo|orderNumber)$|(?:Id|Ids|Ref|Key)$/;
  function luhn(digits) {
    var sum = 0, dbl = false;
    for (var i = digits.length - 1; i >= 0; i--) { var n = digits.charCodeAt(i) - 48; if (dbl) { n *= 2; if (n > 9) n -= 9; } sum += n; dbl = !dbl; }
    return sum % 10 === 0;
  }
  // Use the same 13–19 digit check for imports and validation. Digit groups may be apart by one or two spaces (of any width) or dashes, so a date or
  // another number can stand beside the card. Every reading of the groups that passes the check is covered: one that starts in the neighbour must not
  // hide the card itself. Each covered stretch keeps its last four digits, and the text is read again until nothing in it passes.
  function maskCardNumbers(str) {
    if (str.length < 13) return str;
    return str.replace(/\d+(?:[ \t\u00a0\u2007\u2009\u202f\u2010-\u2015-]{1,2}\d+)*/g, function (run) {
      for (var before = null; run !== before && run.length >= 13;) { before = run; run = maskRun(run); }
      return run;
    });
  }
  function maskRun(run) {
    var groups = Array.from(run.matchAll(/\d+/g)), spans = [];
    groups.forEach(function (g, i) {
      var digits = '', last = -1;
      for (var j = i; j < groups.length && digits.length + groups[j][0].length <= 19; j++) {
        digits += groups[j][0];
        if (digits.length >= 13 && luhn(digits)) last = j;
      }
      if (last < 0) return;
      var top = spans[spans.length - 1];
      if (top && i <= top.last) top.last = Math.max(top.last, last); else spans.push({ first: i, last: last });
    });
    var out = '', at = 0;
    spans.forEach(function (s) {
      var end = groups[s.last].index + groups[s.last][0].length;
      out += run.slice(at, groups[s.first].index) + run.slice(groups[s.first].index, end).replace(/\D/g, '').slice(-4);
      at = end;
    });
    return out + run.slice(at);
  }
  // returns [{code: 'secret_key' | 'secret_value', at: path, params: {what}}]; key = the field name the value sits under
  function scanSecrets(obj, path, out, key, endpoints, warnings) {
    if (obj == null) return out;
    if (typeof obj === 'string') {
      SECRET_VALUES.forEach(function (s) { if (s.re.test(obj)) out.push(issue('secret_value', path, { what: s.what })); });
      if (key && REF_FIELD.test(key)) {
        if (warnings && ['ref', 'bankRef', 'importKey'].includes(key) && maskCardNumbers(obj) !== obj) warnings.push(issue('card_reference', path));
      } else if (maskCardNumbers(obj) !== obj) out.push(issue('secret_value', path, { what: 'card' }));
      return out;
    }
    if (Array.isArray(obj)) { obj.forEach(function (v, i) { scanSecrets(v, path + '[' + i + ']', out, key, endpoints, warnings); }); return out; }
    if (typeof obj === 'object') Object.keys(obj).forEach(function (k) {
      if (SECRET_KEYS.test(k)) out.push(issue('secret_key', path + '.' + k));
      if (k === 'url' && endpoints && endpoints.includes(obj) && httpsEndpoint(obj[k])) return;
      scanSecrets(obj[k], path + '.' + k, out, k, endpoints, warnings);
    });
    return out;
  }
  // Trial edits and loaded schema-2 records share the same shape. This marker exists only
  // between applyOps and validate, so an invalid edit gets the normal localized field error.
  var editedWeekPct = Symbol('editedWeekPct');
  function percent(n) { return Number.isFinite(n) && n >= 0 && n <= 100; }
  function utc(s) {
    return typeof s === 'string' && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|\+00:00)$/.test(s) &&
      parseT(s.slice(0, 10)) != null && parseT(s) != null;
  }
  function opaque(s) { return typeof s === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,127}$/.test(s); }
  function onlyKeys(obj, keys) { return importObject(obj) && Object.keys(obj).every(function (k) { return keys.includes(k); }); }
  function validSources(sources, accounts) {
    var ids = new Set(), pairs = new Set();
    return Array.isArray(sources) && sources.every(function (s) {
      if (!onlyKeys(s, ['id', 'adapter', 'accountId', 'identity', 'on', 'linkedAt']) ||
          !opaque(s.id) || ids.has(s.id) || !ADAPTERS.includes(s.adapter) ||
          !opaque(s.accountId) || !Object.hasOwn(accounts, s.accountId) || typeof s.on !== 'boolean' ||
          (s.on && accounts[s.accountId].status === 'closed') || !utc(s.linkedAt) ||
          !(s.identity === null || opaque(s.identity))) return false;
      var pair = JSON.stringify([s.adapter, s.identity]);
      if (pairs.has(pair)) return false;
      ids.add(s.id); pairs.add(pair); return true;
    });
  }
  function windowMinutes(w) {
    var key = w.key.split(':').pop();
    return key === '5h' ? 300 : key === 'week' ? 10080 : key === 'mnull' ? null : Number(key.slice(1)); // mnull = the provider did not give a length
  }
  function validWindows(list) {
    var seen = new Set();
    return Array.isArray(list) && list.every(function (w) {
      if (!onlyKeys(w, ['key', 'model', 'unit', 'value', 'minutes', 'resetsAt']) ||
          typeof w.key !== 'string' || !/^(?:[\w.-]+:)?(?:5h|week|m[1-9]\d*|mnull)$/.test(w.key) || seen.has(w.key) ||
          w.unit !== 'percent' || !percent(w.value) || (w.model != null && !opaque(w.model)) ||
          !(w.resetsAt === null || utc(w.resetsAt))) return false;
      var length = windowMinutes(w);
      seen.add(w.key);
      return (length === null || Number.isSafeInteger(length)) && (w.minutes === null || w.minutes === length);
    });
  }
  // A typed weekly entry of an older version may carry any source text, even a program's name: only the fields tell the two apart.
  function programObs(o) { return (o.source === 'codex' || o.source === 'claude-code') && (o.windows !== undefined || o.allowed !== undefined); }
  function obsSource(o) { return programObs(o) ? o.source : 'manual'; }
  function validUsage(o) {
    if (o.windows !== undefined && (!validWindows(o.windows) || !utc(o.observedAt))) return false;
    return !programObs(o) || (Array.isArray(o.windows) && (o.windows.length || typeof o.allowed === 'boolean') &&
      onlyKeys(o, ['id', 'accountId', 'observedAt', 'windows', 'source', 'allowed', '_meta']));
  }
  function validate(db) {
    var errors = [], warnings = [], ix = index(db);
    if (!db.meta || typeof db.meta.revision !== 'number') errors.push(issue('meta_revision_missing', 'meta.revision'));
    COLLECTIONS.forEach(function (c) {
      var spec = SPEC[c], seen = {};
      if (!Array.isArray(db[c])) { errors.push(issue('not_array', c)); return; }
      db[c].forEach(function (r, i) {
        var at = c + '[' + i + ']' + (r && r.id ? ' ' + r.id : '');
        if (!r || typeof r.id !== 'string') { errors.push(issue('missing_id', at)); return; }
        if (seen[r.id]) errors.push(issue('duplicate_id', at)); seen[r.id] = 1;
        if (r.id.indexOf(spec.prefix + '_') !== 0) errors.push(issue('bad_id_prefix', at, { prefix: spec.prefix }));
        (spec.req || []).forEach(function (f) { if (r[f] == null || r[f] === '') errors.push(issue('missing_field', at, { field: f })); });
        Object.keys(spec.enums || {}).forEach(function (f) { if (r[f] !== undefined && spec.enums[f].indexOf(r[f]) < 0) errors.push(issue('bad_enum', at, { field: f, value: JSON.stringify(r[f]) })); });
        Object.keys(spec.patterns || {}).forEach(function (f) { if (r[f] != null && !(typeof r[f] === 'string' && spec.patterns[f].test(r[f]))) errors.push(issue('bad_pattern', at, { field: f, value: JSON.stringify(r[f]) })); });
        (spec.bools || []).forEach(function (f) { if (r[f] != null && typeof r[f] !== 'boolean') errors.push(issue('bad_boolean', at, { field: f })); });
        Object.keys(spec.refs || {}).forEach(function (f) { var v = r[f]; if (v != null && !ix[spec.refs[f]][v]) errors.push(issue('dangling_ref', at, { field: f, value: v })); });
        Object.keys(spec.arrays || {}).forEach(function (f) {
          var v = r[f]; if (v == null) return;
          if (!Array.isArray(v)) { errors.push(issue('not_list', at, { field: f })); return; }
          v.forEach(function (x) { if (!ix[spec.arrays[f]][x]) errors.push(issue('dangling_ref', at, { field: f, value: x })); });
        });
        if (r._meta) {
          if (r._meta.status && META_STATUS.indexOf(r._meta.status) < 0) errors.push(issue('bad_meta_status', at));
          (r._meta.sources || []).forEach(function (e) { if (!ix.evidence[e]) errors.push(issue('missing_source', at, { id: e })); });
        } else if (c !== 'audit' && c !== 'evidence') warnings.push(issue('no_meta', at));
        if (c === 'usageObs') {
          if (!validUsage(r)) errors.push(issue('bad_usage', at));
          if (r.weekPct != null && !percent(r.weekPct)) (r[editedWeekPct] ? errors : warnings).push(issue('bad_week_pct', at));
        }
        if (c === 'subscriptions') {
          if (r.groupId != null && !customGroupsOf(db).some(function (g) { return g.id === r.groupId; })) errors.push(issue('dangling_group', at, { value: String(r.groupId).slice(0, 40) }));
          if (r.priceVaries != null && typeof r.priceVaries !== 'boolean') errors.push(issue('bad_price_varies', at));
        }
        if (c === 'paymentMethods' && r.last4 != null && !/^\d{4}$/.test(String(r.last4))) errors.push(issue('bad_last4', at, { field: 'last4' }));
        if (c === 'paymentMethods') {
          ['statementCloseDay', 'dueDay'].forEach(function (f) { if (r[f] != null && !(Number.isInteger(r[f]) && r[f] >= 1 && r[f] <= 31)) errors.push(issue('bad_day_of_month', at, { field: f, value: JSON.stringify(r[f]).slice(0, 40) })); });
          if (r.expMonth != null && !(Number.isInteger(r.expMonth) && r.expMonth >= 1 && r.expMonth <= 12)) errors.push(issue('bad_exp_month', at, { value: JSON.stringify(r.expMonth).slice(0, 40) }));
          if (r.expYear != null && !(Number.isInteger(r.expYear) && r.expYear >= 1000 && r.expYear <= 9999)) errors.push(issue('bad_exp_year', at, { value: JSON.stringify(r.expYear).slice(0, 40) }));
        }
        if (c !== 'audit') Object.keys(r).forEach(function (f) {
          var m = r[f];
          if (f !== '_meta' && m && typeof m === 'object' && !Array.isArray(m) && m.amount != null && m.currency != null && !(typeof m.currency === 'string' && CURRENCY_RE.test(m.currency))) errors.push(issue('bad_currency', at, { field: f, value: JSON.stringify(m.currency).slice(0, 40) }));
          if (f !== '_meta' && m && typeof m === 'object' && !Array.isArray(m) && m.amount != null && !(typeof m.amount === 'number' && isFinite(m.amount))) errors.push(issue('bad_amount', at, { field: f, value: JSON.stringify(m.amount).slice(0, 40) }));
        });
        if (r.renewDecision != null && (c !== 'subscriptions' && c !== 'domains' || typeof r.renewDecision !== 'object' || ['keep', 'drop'].indexOf(r.renewDecision.value) < 0 || parseT(r.renewDecision.for) == null)) errors.push(issue('bad_renew_decision', at));
        if (c === 'transactions' && r.last4Snapshot != null && !/^\d{4}$/.test(String(r.last4Snapshot))) errors.push(issue('bad_last4', at, { field: 'last4Snapshot' }));
        ['nextRenewalAt', 'cancelsAt', 'trialEndsAt', 'priceRiseSeenAt', 'expiresAt', 'autoRenewAt', 'registeredAt', 'observedAt', 'postedAt', 'txnAt', 'date', 'at', 'capturedAt'].forEach(function (f) {
          if (r[f] != null && parseT(r[f]) == null) errors.push(issue('bad_date', at, { field: f }));
        });
      });
    });
    var cycleSeen = {};
    (Array.isArray(db.transactions) ? db.transactions : []).forEach(function (r, i) {
      if (!r || typeof r.cycleKey !== 'string' || r.type === 'refund') return;
      if (cycleSeen[r.cycleKey]) errors.push(issue('duplicate_cycle_key', 'transactions[' + i + '] ' + r.id, { key: r.cycleKey, other: cycleSeen[r.cycleKey] }));
      else cycleSeen[r.cycleKey] = r.id;
    });
    Object.keys(SETTINGS_SPEC).forEach(function (k) {
      var v = (db.settings || {})[k], sp = SETTINGS_SPEC[k]; if (v === undefined || (v === null && k !== 'notifications')) return;
      var good = sp.check ? sp.check(v) : sp.enums ? sp.enums.indexOf(v) >= 0 : typeof v === 'string' && sp.pattern.test(v);
      if (!good) errors.push(issue('bad_setting', 'settings.' + k, { key: k, value: k === 'notifications' ? '…' : JSON.stringify(v).slice(0, 60), allowed: sp.enums ? sp.enums.join(' | ') : sp.allowed }));
    });
    if ((db.settings || {}).tzOffsetMin != null && !validTzOffset(db.settings.tzOffsetMin)) errors.push(issue('bad_tz_offset', 'settings.tzOffsetMin', { value: JSON.stringify(db.settings.tzOffsetMin).slice(0, 40) }));
    if ((db.settings || {}).tracking != null) trackingIssues(db.settings.tracking).forEach(function (e) { errors.push(e); });
    var settings = db.settings || {};
    if (settings.sources !== undefined && !validSources(settings.sources, ix.accounts)) errors.push(issue('bad_sources', 'settings.sources'));
    if (settings.usageStaleHours != null && !(Number.isFinite(settings.usageStaleHours) && settings.usageStaleHours > 0)) errors.push(issue('bad_usage', 'settings.usageStaleHours'));
    var notifications = settings.notifications;
    scanSecrets(db, '$', [], null, notifications ? [notifications.ntfy, notifications.webhook] : [], warnings).forEach(function (s) { errors.push(s); });
    return { ok: errors.length === 0, errors: errors, warnings: warnings };
  }

  // ---------- ops (the only write path, shared by UI and Claude) ----------
  // op: {op:'upsert', c, id, set:{}, unset:[], status, fieldStatus:{f:'verified'|...}, ev:'ev_x'|[..], note}
  //     importMeta, when present, preserves a new record's metadata (null preserves its absence).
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
    var collected = false;
    function audit(entry) {
      auN++; entry.id = 'au_' + rev + '_' + auN; entry.at = now; entry.by = by;
      if (by === 'collector' && entry.entity === 'usageObs') {
        collected = true;
        delete entry.before; delete entry.after; delete entry.note;
      }
      db.audit.push(entry);
    }
    function stopSources(id, remove) {
      var list = db.settings.sources;
      if (!Array.isArray(list) || !list.some(function (s) { return s && s.accountId === id && (remove || s.on); })) return;
      db.settings.sources = remove ? list.filter(function (s) { return s?.accountId !== id; }) :
        list.map(function (s) { return s?.accountId === id ? { ...s, on: false } : s; });
      audit({ op: 'setting', entity: 'settings', ref: 'sources', before: list, after: db.settings.sources });
      changes.push({ op: 'setting', key: 'sources' });
    }
    (ops || []).forEach(function (op, k) {
      if (op.op === 'setting') {
        var before = db.settings[op.key];
        if (op.unset === true) {
          if (before === undefined) return;
          delete db.settings[op.key];
        } else {
          if (same(before, op.value)) return;
          db.settings[op.key] = clone(op.value);
        }
        if (op.key === 'notifications') audit({ op: 'setting', entity: 'settings', ref: op.key, before: null, after: null });
        else audit({ op: 'setting', entity: 'settings', ref: op.key, before: before === undefined ? null : before, after: op.unset === true ? null : op.value, note: op.note || null });
        changes.push({ op: 'setting', key: op.key }); return;
      }
      if (!SPEC[op.c] || op.c === 'audit') throw new Error('op #' + k + ': unknown collection: ' + op.c);
      if (!op.id) throw new Error('op #' + k + ': missing id');
      var arr = db[op.c], i = arr.findIndex(function (r) { return r.id === op.id; });
      if (op.op === 'delete') {
        if (i < 0) return;
        if (op.c === 'accounts') stopSources(op.id, true);
        audit({ op: 'delete', entity: op.c, ref: op.id, before: arr[i], after: null, note: op.note || null });
        arr.splice(i, 1); changes.push({ op: 'delete', c: op.c, id: op.id }); return;
      }
      if (op.op !== 'upsert') throw new Error('op #' + k + ': unknown op: ' + op.op);
      var created = i < 0, rec = created ? { id: op.id } : clone(arr[i]), b = {}, a = {};
      if (op.c === 'subscriptions' && op.set && op.set.nextRenewalAt !== undefined && !same(rec.nextRenewalAt, op.set.nextRenewalAt) && !op.set.billingAnchorDay && rec.billingAnchorDay) {
        b.billingAnchorDay = rec.billingAnchorDay; a.billingAnchorDay = null; delete rec.billingAnchorDay;
      }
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
        if (created && Object.hasOwn(op, 'importMeta')) {
          if (op.importMeta == null) delete rec._meta;
          else rec._meta = clone(op.importMeta);
        }
        if (JSON.stringify(m) !== mBefore && !Object.keys(a).length) { a._meta = 'source or verification updated'; }
      }
      if (!created && !Object.keys(a).length) return;
      rec = orderRecord(rec);
      if (op.c === 'usageObs' && rec.weekPct != null && !percent(rec.weekPct) &&
          (Object.hasOwn(a, 'weekPct') || arr[i]?.[editedWeekPct])) rec[editedWeekPct] = true;
      if (op.c === 'accounts' && rec.status === 'closed') stopSources(rec.id, false);
      if (created) arr.push(rec); else arr[i] = rec;
      audit({ op: created ? 'create' : 'update', entity: op.c, ref: op.id, before: created ? null : b, after: a, note: op.note || null });
      changes.push({ op: created ? 'create' : 'update', c: op.c, id: op.id, fields: Object.keys(a) });
    });
    if (collected) {
      var count = 0;
      db.audit = db.audit.reverse().filter(function (e) {
        return e.by !== 'collector' || e.entity !== 'usageObs' || ++count <= 200;
      }).reverse();
    }
    if (changes.length) { db.meta.revision = rev; db.meta.updatedAt = now; db.meta.updatedBy = by; }
    return { db: db, changes: changes };
  }

  // Rebase pending UI ops onto a newer file. Conflict = op sets a field that the other side also changed since base.
  function rebase(baseDb, theirsDb, ops) {
    var bix = index(baseDb), tix = index(theirsDb), conflicts = [];
    (ops || []).forEach(function (op, k) {
      if (op.op === 'setting') { if (!same(baseDb.settings[op.key], theirsDb.settings[op.key]) && !same(theirsDb.settings[op.key], op.value)) conflicts.push({ k: k, key: op.key, theirs: theirsDb.settings[op.key], mine: op.value }); return; }
      var br = bix[op.c] && bix[op.c][op.id], tr = tix[op.c] && tix[op.c][op.id];
      if (op.op === 'delete') { if (br && tr && !same(br, tr)) conflicts.push({ k: k, c: op.c, id: op.id, field: '(delete)', theirs: 'edited', mine: 'delete' }); return; }
      if (br && !tr) { conflicts.push({ k: k, c: op.c, id: op.id, field: '(record)', theirs: 'deleted', mine: 'edit' }); return; }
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
    // a top-level key this version does not know (written by another version) is kept as it is
    Object.keys(db).forEach(function (k) { if (!Object.prototype.hasOwnProperty.call(out, k)) out[k] = db[k]; });
    return JSON.stringify(out, null, 2) + '\n';
  }

  // ---------- usage sources and reconciliation ----------
  function linkSourceOps(db, source) {
    var list = (db.settings.sources || []).filter(function (s) { return s.id !== source.id; });
    list.push({ on: true, ...source });
    if (!validSources(list, index(db).accounts) || scanSecrets(list, '$', []).length) throw new Error('bad_sources');
    return [{ op: 'setting', key: 'sources', value: list }];
  }
  function unlinkSourceOps(db, sourceId) {
    var list = db.settings.sources || [], kept = list.filter(function (s) { return s.id !== sourceId; });
    return kept.length === list.length ? [] : [{ op: 'setting', key: 'sources', value: kept }];
  }
  function validReading(r, now) {
    return onlyKeys(r, ['v', 'kind', 'adapter', 'identity', 'observedAt', 'windows', 'allowed']) &&
      r.v === 1 && r.kind === 'usage' && ADAPTERS.includes(r.adapter) &&
      (r.identity === null || opaque(r.identity)) && utc(r.observedAt) && parseT(r.observedAt) <= now + 300000 &&
      (r.allowed === null || typeof r.allowed === 'boolean') && validWindows(r.windows) &&
      (r.windows.length > 0 || r.allowed !== null) && !scanSecrets(r, '$', []).length;
  }
  function usageLevel(settings, pct) {
    return !percent(pct) ? 'unknown' : pct >= (settings.usageReadyMaxPct ?? 90) ? 'limit' :
      pct >= (settings.usageLowPct ?? 75) ? 'low' : 'ready';
  }
  // usageReadyMaxPct is where the warning goes out. An account is out of quota only when all of it is used, or when its provider says no (allowed: false).
  function usageNow(settings, pct) {
    var level = usageLevel(settings, pct);
    return level === 'limit' && pct < 100 ? 'low' : level;
  }
  // Keep the original observation alongside each window. Missing windows never acquire a newer timestamp.
  function usageHistory(db, accountId, live = []) {
    var current = new Map(), latest = null, lastWindows = new Map();
    function add(o) {
      if (o.accountId !== accountId || o._meta?.status === 'superseded') return;
      var at = parseT(o.observedAt);
      if (!latest || at > latest.at) latest = { o, at };
      if (o.windows?.length) lastWindows.set(o.source, Math.max(at, lastWindows.get(o.source) ?? -Infinity));
      function put(w) {
        var old = current.get(w.key);
        if (!old || at > old.at) current.set(w.key, { o, at, w });
      }
      (o.windows || []).forEach(put);
      if (o.resetWeekday != null) put({ key: 'week', minutes: 10080, unit: 'percent',
        value: percent(o.weekPct) ? o.weekPct : null, resetsAt: nextWeekday(at, o.resetWeekday, o.resetTime) });
    }
    db.usageObs.forEach(add);
    live.forEach(add);
    function activeWindows() {
      return Array.from(current.values()).filter(({ o, w, at }) =>
        (lastWindows.get(o.source) ?? at) - at <= freshFor(w, db.settings));
    }
    return { current, add, activeWindows, get latest() { return latest; } };
  }
  // How long a reading of this window counts as current.
  function freshFor(w, settings) {
    var minutes = windowMinutes(w);
    return minutes && minutes < 1440 ? minutes * 60000 : (settings.usageStaleHours ?? 24) * 3600000;
  }
  function compareUsage(history, r, settings) {
    var at = parseT(r.observedAt), last = history.latest, fresh = false, older = false;
    if (!last) return 'new';
    if (last.at === at && last.o.allowed != null && r.allowed != null && last.o.allowed !== r.allowed) return 'conflict';
    var changed = at > last.at && (r.allowed !== (last.o.allowed ?? null) || at - last.at >= DAY / 4);
    for (var w of r.windows) {
      var prev = history.current.get(w.key);
      if (!prev) { changed = true; continue; }
      if (prev.at > at) { older = true; continue; }
      var p = prev.w, reset = parseT(w.resetsAt), before = parseT(p.resetsAt);
      var different = w.minutes !== p.minutes || (w.model ?? null) !== (p.model ?? null);
      if (prev.at === at) {
        if (different || reset !== before || w.value !== p.value) return 'conflict';
        continue;
      }
      fresh = true;
      if (different || (reset === null) !== (before === null) || Math.abs(reset - before) > 120000 ||
          Math.abs(p.value - w.value) >= 5 || usageLevel(settings, p.value) !== usageLevel(settings, w.value) ||
          at - prev.at >= Math.min(DAY / 4, freshFor(w, settings)) || prev.o.source !== r.adapter) changed = true;
    }
    if (changed) return 'newer';
    return (older && !fresh) || (!r.windows.length && at < last.at) ? 'stale' : 'duplicate';
  }
  var USAGE_FULL_DAYS = 3; // every program reading is kept this long, then the last one per account and day, and the last one of each window
  function usageDay(at, settings) {
    return Math.floor((at + (settings.tzOffsetMin ?? 420) * 60000) / DAY);
  }
  function pruneUsage(records, now, settings, ops) {
    var daily = new Map(), last = new Map();
    records.forEach(function (o) {
      if (!programObs(o) || o._meta?.status === 'superseded') return;
      var at = parseT(o.observedAt);
      (o.windows || []).forEach(function (w) {
        var key = o.accountId + ' ' + w.key, prev = last.get(key);
        if (!prev || at > prev.at) last.set(key, { at, id: o.id });
      });
    });
    // A later reading can leave a window out. The one that still holds that window's latest number stays.
    var needed = new Set(Array.from(last.values(), function (x) { return x.id; }));
    records.forEach(function (o) {
      if (!programObs(o)) return;
      var at = parseT(o.observedAt), age = now - at;
      if (age <= USAGE_FULL_DAYS * DAY) return;
      if (age <= 400 * DAY) {
        var key = o.accountId + ':' + usageDay(at, settings), prev = daily.get(key);
        if (!prev || prev.at < at) daily.set(key, { at, id: o.id });
        if (!prev) return;
        if (prev.at < at) o = prev;
        if (needed.has(o.id)) return;
      }
      ops.push({ op: 'delete', c: 'usageObs', id: o.id });
    });
  }
  function reconcile(db, readings, { now, sourceId, assignedAccountId, loginAccountId, live = [], unverifiedInbox = false }) {
    var tm = parseT(now), ops = [], outcomes = [], pending = [];
    var source = (db.settings.sources || []).find(function (s) { return s.id === sourceId && s.on; });
    var linked = source && db.accounts.find(function (a) { return a.id === source.accountId && a.status !== 'closed'; });
    var unidentified = source?.identity === null || unverifiedInbox || loginAccountId !== undefined;
    var candidates = linked && unidentified ?
      db.accounts.filter(function (a) { return a.status !== 'closed' && a.providerId === linked.providerId; }) : [];
    var histories = new Map();
    function historyFor(a) {
      if (!histories.has(a.id)) histories.set(a.id, usageHistory(db, a.id));
      return histories.get(a.id);
    }
    readings.forEach(function (r, i) {
      if (!Number.isFinite(tm) || !validReading(r, tm)) outcomes[i] = { code: 'invalid' };
      else if (!linked || source.adapter !== r.adapter) outcomes[i] = { code: 'unknown_account' };
      else if ((unverifiedInbox || loginAccountId !== undefined ? null : source.identity) !== r.identity) outcomes[i] = { code: 'identity_changed', accountId: linked.id };
      else pending.push({ r, i, at: parseT(r.observedAt) });
    });
    // Decisions see earlier operations in this batch, but outcomes follow the caller's order.
    var ids, added = [];
    pending.sort(function (a, b) { return a.at - b.at; }).forEach(function ({ r, i, at }) {
      var account = linked;
      if (unidentified) {
        var reset = parseT(r.windows.find(w => w.key === 'week')?.resetsAt);
        // true, false, or null when there is nothing to compare
        var fits = function (id) {
          var known = parseT(usageHistory(db, id, live).current.get('week')?.w.resetsAt);
          if (known === null || reset === null) return null;
          var delta = Math.abs(known - reset) % (7 * DAY);
          return Math.min(delta, 7 * DAY - delta) <= 600000;
        };
        // A login names its account. Ask only when the weekly reset is another account's: that number came from a window still open on the other login.
        var disagrees = loginAccountId === undefined ? fits(linked.id) === false :
          !fits(loginAccountId) && candidates.some(a => a.id !== loginAccountId && fits(a.id));
        if (unverifiedInbox || candidates.length > 1 || disagrees) {
          account = candidates.find(a => a.id === (assignedAccountId ?? (disagrees ? undefined : loginAccountId)));
          if (!account) {
            outcomes[i] = { code: 'account_unsure', accountIds: candidates.map(a => a.id) };
            return;
          }
        }
      }
      var history = historyFor(account);
      var code = compareUsage(history, r, db.settings);
      if (live.length) {
        var visible = usageHistory(db, account.id, live);
        if (visible.latest?.at > at) code = 'stale';
        else if (compareUsage(visible, r, db.settings) === 'conflict') code = 'conflict';
      }
      // A replay of an already compacted day must not reinsert and immediately delete the same sample.
      if (r.adapter !== 'manual' && tm - at > USAGE_FULL_DAYS * DAY && (tm - at > 400 * DAY || db.usageObs.some(function (o) {
        if (o.accountId !== account.id || !programObs(o)) return false;
        var other = parseT(o.observedAt);
        return other > at && tm - other > USAGE_FULL_DAYS * DAY && usageDay(other, db.settings) === usageDay(at, db.settings);
      }))) code = 'stale';
      outcomes[i] = { code, accountId: account.id };
      if (code !== 'new' && code !== 'newer') return;
      if (!ids) ids = new Set(db.usageObs.map(function (o) { return o.id; }));
      var base = 'uo_' + account.id + '_' + at.toString(36), id = base, n = 0;
      while (ids.has(id)) id = base + '_' + (++n);
      ids.add(id);
      var set = { accountId: account.id, observedAt: r.observedAt, windows: clone(r.windows), source: r.adapter, allowed: r.allowed };
      ops.push({ op: 'upsert', c: 'usageObs', id, set });
      var o = { id, ...set };
      history.add(o); added.push(o);
    });
    if (added.length) pruneUsage(db.usageObs.concat(added), tm, db.settings, ops);
    return { ops, outcomes };
  }

  // ---------- usage status ----------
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
  // Quota status across the newest observations of each window.
  // state: ready | low | limit | unknown. detail keeps the finer cause: no_data | no_pct | ready | low | limited | likely_reset.
  // pct = percent used in the current window, resetAt = next reset (ms), observedAt = when the reading was taken (ms).
  function usageStatus(db, accountId, nowMs, live) {
    var history = usageHistory(db, accountId, live), last = history.latest;
    var rank = { ready: 0, low: 1, unknown: 2, likely_reset: 2, limit: 3 };
    // Use only grows until the reset, so an old reading at the limit still means the limit.
    function priority(w) { return w.stale && w.state !== 'limit' ? rank.unknown : rank[w.state]; }
    var windows = history.activeWindows().map(function ({ o, w, at }) {
      var resetsAt = parseT(w.resetsAt), expired = resetsAt != null && nowMs >= resetsAt;
      var state = expired ? 'likely_reset' : usageNow(db.settings, w.value);
      var window = { key: w.key, value: w.value, resetsAt, observedAt: at, source: obsSource(o), state, expected: expired };
      if (nowMs - at > freshFor(w, db.settings)) window.stale = true;
      return window;
    });
    windows.sort(function (a, b) {
      return priority(b) - priority(a) || b.value - a.value || b.observedAt - a.observedAt || a.key.localeCompare(b.key);
    });
    var denied = last?.o.allowed === false && (!last.o.windows?.length ||
      last.o.windows.some(function (w) { return w.resetsAt == null || parseT(w.resetsAt) > nowMs; }));
    // A denial can arrive on its own. Do not attribute it to another reading's percentage or clock.
    var best = denied ? windows.find(function (w) { return history.current.get(w.key).o === last.o; }) : windows[0];
    var o = best ? history.current.get(best.key).o : last?.o || null;
    var expired = best?.state === 'likely_reset', state = denied ? 'limit' : expired || !best || best.stale && best.state !== 'limit' ? 'unknown' : best.state;
    var detail = denied ? 'limited' : !best ? 'no_data' : best.stale && best.state === 'ready' ? 'no_pct' :
      ({ limit: 'limited', unknown: 'no_pct' }[best.state] || best.state);
    var result = { state, detail, obs: o, pct: expired ? null : best?.value ?? null, resetAt: best?.resetsAt ?? null,
      estimated: !!expired, observedAt: best?.observedAt ?? last?.at ?? null, windows, source: o ? obsSource(o) : null };
    if (expired) {
      result.lastResetAt = best.resetsAt;
      result.resetAt = o.resetWeekday == null ? null : nextWeekday(nowMs, o.resetWeekday, o.resetTime);
    }
    if (best ? best.stale : last && nowMs - last.at > (db.settings.usageStaleHours ?? 24) * 3600000) result.stale = true;
    return result;
  }
  // Kept for one release: the same answer with the Claude-era state names (no_data | no_pct | ready | low | limited | likely_reset).
  function claudeStatus(db, accountId, nowMs) { var u = usageStatus(db, accountId, nowMs); u.state = u.detail; return u; }
  // Accounts that have at least one usage reading, in the order they are stored.
  // ---------- one way of naming accounts and plans ----------
  // The name of an account is its login before the @ (the whole login when two would look the same), so one person has one name on every service.
  // A name typed by hand or given by the provider only stands in when no login is known; it is shown in the account's own panel.
  function accountName(db, a, ix) {
    if (!a) return '';
    ix = ix || index(db);
    var email = ix.emails[a.loginEmailId];
    function before(address) { return String(address).replace(/@.*/, ''); }
    if (!email || !email.address) return a.handle || a.id;
    var clash = db.accounts.some(function (o) { var e = ix.emails[o.loginEmailId]; return e && e.address && e.address !== email.address && before(e.address) === before(email.address); });
    return clash ? email.address : before(email.address);
  }
  var AI_NAME = { chatgpt: 'ChatGPT', claude: 'Claude' };
  // Which AI an account is and its plan: "Claude Max 5x"; the AI alone when the plan is not known.
  function aiPlan(db, a, s, ix) {
    ix = ix || index(db);
    var p = ix.providers[(a && a.providerId) || (s && s.providerId)], email = a && ix.emails[a.loginEmailId];
    var brand = (a && AI_NAME[a.platform]) || String((p && p.name) || '').replace(/\s*\([^)]*\)/g, '').trim(), tier = s ? s.tier || s.plan || '' : '';
    if (s && !tier && s.name) { // "ChatGPT Plus \u2014 work": the login at the end is already the name of the account
      var plain = function (v) { return String(v || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
      return s.name.replace(/\s+[\u2014\u2013-]\s+(\S+)$/, function (m, login) { return plain(login) && a && [a.handle, email && email.address].some(function (v) { return plain(v).indexOf(plain(login)) >= 0; }) ? '' : m; });
    }
    return tier.toLowerCase().indexOf(brand.toLowerCase()) === 0 ? tier || brand : [brand, tier].filter(Boolean).join(' ');
  }
  // Who a plan belongs to, the same on every screen. An AI plan goes by its account; any other plan by its own name.
  function planWho(db, s, ix) {
    ix = ix || index(db);
    var a = ix.accounts[s.accountId], email = a && ix.emails[a.loginEmailId], address = (email && email.address) || '';
    if (s.category === 'ai' && a && (a.handle || address)) return { name: accountName(db, a, ix), plan: aiPlan(db, a, s, ix), email: address, account: a };
    return { name: s.name || s.id, plan: '', email: address, account: null };
  }
  // The same on one line: "work \u00b7 Claude Max 5x".
  function planTitle(db, s, ix) { var w = planWho(db, s, ix); return [w.name, w.plan].filter(Boolean).join(' \u00b7 '); }
  function usageAccounts(db, live = []) {
    var seen = new Set();
    for (var o of db.usageObs.concat(live)) if (o._meta?.status !== 'superseded') seen.add(o.accountId);
    return db.accounts.filter(function (a) { return seen.has(a.id) && a.status !== 'closed'; });
  }

  // ---------- renewals (computed, never stored) ----------
  // nowMs (optional) is where "overdue" starts; it defaults to fromMs. A window that starts in the future must pass the real now, or every
  // plan renewing before the window is reported overdue and none of its repeats are counted (see forecastWindow).
  function renewals(db, fromMs, toMs, nowMs) {
    var out = [], ix = index(db);
    db.subscriptions.forEach(function (s) {
      if (['active', 'trial', 'canceling'].indexOf(s.status) < 0) return;
      var t = parseT(s.nextRenewalAt); if (t == null) return;
      var stop = parseT(s.cancelsAt), money = s.expectedRenewal || s.price || null;
      // A renewal date in the past is not rolled forward silently: it shows as "overdue" until a screenshot/transaction confirms it.
      var p0 = vn(nowMs == null ? fromMs : nowMs), dayStart = fromVN(p0.y, p0.m, p0.d);
      // due earlier today still counts as today's charge; earlier days are overdue until confirmed
      if (t < dayStart) { if (stop == null || t < stop) out.push({ kind: 'overdue', sub: s, at: t, money: money, varies: s.priceVaries === true }); return; }
      var t0 = t;
      for (var n = 0; t != null && t < toMs && n < 60; n++) {
        if (stop != null && t >= stop) break;
        out.push({ kind: 'charge', sub: s, at: t, money: money, varies: s.priceVaries === true });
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
    trialEvents(db, fromMs, toMs, nowMs == null ? fromMs : nowMs).forEach(function (e) { out.push(e); });
    var cur = reportCurrencyOf(db);
    out.forEach(function (e) { if (e.money) { var v = convert(db, e.money, null, cur); e.amount = v.amount; e.estimated = v.estimated || e.varies === true; } });
    return out.sort(function (x, y) { return x.at - y.at; });
  }

  // ---------- spend ----------
  function txnTime(t) { return parseT(t.postedAt) != null ? parseT(t.postedAt) : parseT(t.txnAt); }
  // What a transaction cost in the report currency. In VND the bank's own number (chargedVND) wins; in any other currency the original
  // amount is converted, and chargedVND (VND) only stands in when that cannot be.
  function txnAmountTo(db, t, cur) {
    if (cur === 'VND' && t.chargedVND != null) return { amount: t.chargedVND, currency: cur, estimated: false };
    var r = convert(db, t.original, txnTime(t), cur);
    if (r.amount == null && t.chargedVND != null) { var c = convert(db, { amount: t.chargedVND, currency: 'VND' }, txnTime(t), cur); if (c.amount != null) return c; }
    return r;
  }
  function txnAmount(db, t) { return txnAmountTo(db, t, reportCurrencyOf(db)); }
  // Money actually paid: bank transactions, plus provider invoices marked paid that no transaction covers yet
  // (counted with fromInvoice=true so the UI can say "no statement line yet").
  var KIND_CAT = { ai: 'ai', registrar: 'domain', hosting: 'hosting', saas: 'saas', email: 'email', social: 'social' };
  function invoiceNumber(r) { return String(r.number ?? r.invoiceNo ?? r.invoiceNumber ?? '').trim(); }
  // Each item also carries what the ledger filters on: provider, category, scope, domain, website, projects.
  // paymentMethodId falls back to the plan's card (pmFromPlan=true) so card totals include invoices without a bank line.
  function paidItems(db) {
    var out = [], covered = new Set(), refunds = new Set(), ix = index(db), webByDom = {}, cur = reportCurrencyOf(db);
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
      p.original = original || null; p.label = label || (s && planTitle(db, s, ix)) || (d && d.name) || null;
      return p;
    }
    function hasCharge(t) {
      return t?.type === 'charge' || (t?.type === 'refund' && t.refundOf && ix.transactions[t.refundOf]?.type === 'charge');
    }
    function issuer(r) {
      return r.providerId || ix.subscriptions[r.subscriptionId]?.providerId || ix.domains[r.domainId]?.registrarId;
    }
    var keys = new Map(), byNumber = new Map(), byTxn = new Map();
    db.invoices.forEach(function (iv) {
      var number = invoiceNumber(iv);
      var key = number && issuer(iv) ? JSON.stringify([issuer(iv), number]) : iv;
      keys.set(iv, key);
      var linked = iv.transactionId && ix.transactions[iv.transactionId];
      if (hasCharge(linked)) covered.add(key);
      if (linked?.type === 'refund') refunds.add(key);
      if (number && issuer(iv)) {
        if (!byNumber.has(number)) byNumber.set(number, new Map());
        byNumber.get(number).set(key, iv);
      }
      if (iv.transactionId) byTxn.set(iv.transactionId, iv);
    });
    function numberedInvoice(t) {
      var candidates = byNumber.get(String(t.invoiceNo ?? t.invoiceNumber ?? t.bankRef ?? '').trim());
      if (!candidates || t.type !== 'charge') return;
      var merchant = String(t.merchant || '').trim().toLowerCase();
      var matches = Array.from(candidates.values()).filter(function (iv) {
        if (issuer(t)) return issuer(t) === issuer(iv);
        var name = ix.providers[issuer(iv)]?.name;
        return merchant && name && merchant === name.trim().toLowerCase();
      });
      if (matches.length === 1) return matches[0];
    }
    var txnInvoice = new Map();
    db.transactions.forEach(function (t) {
      var iv = (t.invoiceId && ix.invoices[t.invoiceId]) || byTxn.get(t.id) || numberedInvoice(t);
      if (iv) {
        txnInvoice.set(t, iv);
        if (hasCharge(t)) covered.add(keys.get(iv));
        if (t.type === 'refund') {
          refunds.add(keys.get(iv));
          if (hasCharge(t) && !byTxn.has(t.refundOf)) byTxn.set(t.refundOf, iv);
        }
      }
    });
    db.transactions.forEach(function (t) {
      var charge = t.type === 'refund' && t.refundOf && ix.transactions[t.refundOf];
      var iv = txnInvoice.get(t) || byTxn.get(t.id) || (charge && (txnInvoice.get(charge) || byTxn.get(charge.id)));
      var v = txnAmountTo(db, t, cur);
      out.push(enrich({ at: txnTime(t), amount: v.amount == null ? null : (t.type === 'refund' ? -v.amount : v.amount), estimated: v.estimated, subscriptionId: t.subscriptionId || charge?.subscriptionId || iv?.subscriptionId || null, scope: t.scope || null, paymentMethodId: t.paymentMethodId || null, src: t, fromInvoice: false, recon: t.recon || null },
        issuer(t) || (charge && issuer(charge)) || iv?.providerId, t.domainId || charge?.domainId || iv?.domainId, t.original, t.merchant));
    });
    db.invoices.forEach(function (iv) {
      var key = keys.get(iv);
      if (covered.has(key)) return;
      // A refunded invoice supplies the original payment only when a refund is in the ledger.
      if (iv.status !== 'paid' && !(iv.status === 'refunded' && refunds.has(key))) return;
      covered.add(key);
      var at = parseT(iv.date), v = convert(db, iv.total, at, cur), s = iv.subscriptionId && ix.subscriptions[iv.subscriptionId];
      out.push(enrich({ at: at, amount: v.amount, estimated: v.estimated, subscriptionId: iv.subscriptionId || null, scope: null, paymentMethodId: iv.paymentMethodId || null, src: iv, fromInvoice: true, recon: null },
        iv.providerId, iv.domainId, iv.total, (s && s.name ? s.name : '') + (iv.plan && (!s || iv.plan !== s.name) ? (s ? ' · ' : '') + iv.plan : '')));
    });
    return out;
  }
  // paid items in [from, to), newest first
  function ledger(db, fromMs, toMs) {
    return paidItems(db).filter(function (p) { return p.at != null && (fromMs == null || p.at >= fromMs) && (toMs == null || p.at < toMs); }).sort(function (a, b) { return b.at - a.at; });
  }
  function currentMonth(nowMs) {
    var local = vn(nowMs);
    return monthRange(local.y, local.m);
  }
  function aiSpend(db, fromMs, toMs) {
    var items = paidItems(db), providers = index(db).providers;
    var suspects = new Set(duplicateSuspects(db, items).flat());
    var totals = new Map(), groups = new Map(), invoiceOnly = 0, review = 0;
    var report = { currency: reportCurrencyOf(db), amount: 0, estimated: false, unknown: 0 };
    for (var p of items) {
      if (p.category !== 'ai' || p.at == null || p.at < fromMs || p.at >= toMs) continue;
      if (p.fromInvoice) invoiceOnly++;
      if (suspects.has(p.src.id)) review++;
      if (p.amount == null) report.unknown++;
      else {
        report.amount += p.amount;
        report.estimated ||= p.estimated;
      }
      var m = p.original;
      if (m?.amount == null && p.src.chargedVND != null) m = { currency: 'VND', amount: p.src.chargedVND };
      if (!m) continue;
      var currency = m.currency || report.currency, key = JSON.stringify([p.providerId, currency]);
      if (!totals.has(currency)) totals.set(currency, { currency, paid: 0, refunded: 0, net: 0, count: 0 });
      if (!groups.has(key)) groups.set(key, { providerId: p.providerId, name: providers[p.providerId]?.name || '', currency, net: 0, count: 0 });
      var total = totals.get(currency), group = groups.get(key);
      total.count++;
      group.count++;
      if (m.amount == null) continue;
      var value = roundTo(m.amount, currency), refund = !p.fromInvoice && p.src.type === 'refund';
      total[refund ? 'refunded' : 'paid'] += value;
      group.net += refund ? -value : value;
    }
    for (var row of totals.values()) {
      row.paid = roundTo(row.paid, row.currency);
      row.refunded = roundTo(row.refunded, row.currency);
      row.net = roundTo(row.paid - row.refunded, row.currency);
    }
    for (var row of groups.values()) row.net = roundTo(row.net, row.currency);
    report.amount = roundTo(report.amount, report.currency);
    return { from: fromMs, to: toMs, totals: Array.from(totals.values()), byProvider: Array.from(groups.values()), report, invoiceOnly, review };
  }
  // `text(key, params)` gives the sentence in the reader's language: the user reviews exactly what is sent.
  function aiSpendText(summary, lang, text) {
    var locale = lang === 'vi' ? 'vi-VN' : 'en-US';
    function amount(n, currency) {
      return currencyCodeText(n, currency, locale, currencyDigits(currency));
    }
    function name(value) {
      var cleaned = String(value || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
        .replace(/\S*@\S*|https?:\/\/\S+|\b(?:prov|proj|em|acct|pm|sub|txn|inv|dom|web|host|uo|ev|au)_[\w-]+\b|(?:\d[ -]?){4,}/gi, ' ')
        .replace(/\s+/g, ' ').trim();
      return JSON.stringify(Array.from(cleaned).slice(0, 60).join(''));
    }
    function day(ms) { var d = vn(ms); return lang === 'vi' ? d.d + '/' + d.m + '/' + d.y : d.y + '-' + String(d.m).padStart(2, '0') + '-' + String(d.d).padStart(2, '0'); }
    var lines = [text('aiPeriod', { from: day(summary.from), to: day(summary.to - 1) })];
    if (!summary.totals.length) lines.push(text('aiNothing'));
    for (var t of summary.totals) lines.push(text(t.refunded ? 'aiPaidBack' : 'aiPaid', { paid: amount(t.paid, t.currency), back: amount(t.refunded, t.currency), net: amount(t.net, t.currency), n: t.count }));
    var shown = new Map(), others = new Map();
    for (var p of summary.byProvider) {
      if (shown.has(p.providerId) || shown.size < 20) {
        if (!shown.has(p.providerId)) shown.set(p.providerId, { name: name(p.name), net: [] });
        shown.get(p.providerId).net.push(amount(p.net, p.currency));
      } else others.set(p.currency, (others.get(p.currency) || 0) + p.net);
    }
    for (var row of shown.values()) lines.push('- ' + row.name + ': ' + row.net.join(' + '));
    for (var [currency, net] of others) lines.push('- ' + text('aiOthers') + ': ' + amount(net, currency));
    var r = summary.report;
    if (summary.totals.some(x => x.currency !== r.currency)) lines.push(text(r.estimated ? 'aiAbout' : 'aiReport', { amount: amount(r.amount, r.currency) }));
    if (summary.invoiceOnly) lines.push(text('aiInvoiceOnly', { n: summary.invoiceOnly }));
    if (r.unknown) lines.push(text('aiUnknown', { n: r.unknown }));
    if (summary.review) lines.push(text('aiReview', { n: summary.review }));
    return lines.join('\n');
  }
  // What the chat assistant reads: one plain-text picture of the workspace in the reader's language, so the user can check exactly
  // what is sent. Names are cleaned as in aiSpendText (no address, record id, link or long number); a card is its label and last 4 digits;
  // an account is its handle or the part of its login before the @. `limit` caps the rows of each list.
  function chatContext(db, nowMs, lang, text, limit) { return chatShare(db, nowMs, lang, text, limit).text; }
  // The same text, plus refs: { code: { c, id } } for the short codes ([p1], [d2], [c1], [a3], [v4]) that end each row. The codes let the
  // assistant name a record in a proposed change (chatProposal) without seeing its id; the map stays on this computer.
  var CHAT_TAG = { subscriptions: 'p', domains: 'd', paymentMethods: 'c', accounts: 'a', providers: 'v' };
  function chatShare(db, nowMs, lang, text, limit) {
    limit = limit || 60;
    var refs = {}, tags = {}, counts = {};
    function tag(c, id) {
      if (!id) return '';
      var key = c + ':' + id;
      if (!tags[key]) { counts[c] = (counts[c] || 0) + 1; tags[key] = CHAT_TAG[c] + counts[c]; refs[tags[key]] = { c: c, id: id }; }
      return '[' + tags[key] + ']';
    }
    var ix = index(db), cur = reportCurrencyOf(db), locale = lang === 'vi' ? 'vi-VN' : 'en-US';
    function amount(n, c) { return n == null ? '?' : currencyCodeText(n, c, locale, currencyDigits(c)); }
    function money(m) { return m && m.amount != null ? amount(m.amount, m.currency || cur) : ''; }
    function clean(v) {
      return Array.from(String(v || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}|]/gu, ' ')
        .replace(/\S*@\S*|https?:\/\/\S+|\b(?:prov|proj|em|acct|pm|sub|txn|inv|dom|web|host|uo|ev|au|src)_[\w-]+\b|(?:\d[ -]?){5,}/gi, ' ')
        .replace(/\s+/g, ' ').trim()).slice(0, 60).join('');
    }
    function day(ms) { if (ms == null) return ''; var d = vn(ms); return lang === 'vi' ? d.d + '/' + d.m + '/' + d.y : d.y + '-' + String(d.m).padStart(2, '0') + '-' + String(d.d).padStart(2, '0'); }
    function time(ms) { var d = vn(ms); return day(ms) + ' ' + String(d.h).padStart(2, '0') + ':' + String(d.mi).padStart(2, '0'); }
    function card(id) {
      var c = id && ix.paymentMethods[id]; if (!c) return '';
      var label = clean(c.label), l4 = /^\d{4}$/.test(String(c.last4 || '')) ? c.last4 : '';
      return l4 && label.indexOf(l4) < 0 ? (label + ' •' + l4).trim() : label;
    }
    function provider(id) { return clean(ix.providers[id] && ix.providers[id].name); }
    // The name the app shows: the login before the @, else the handle; two the same at one provider get a number.
    function base(a) {
      var em = ix.emails[a.loginEmailId], local = em ? String(em.address || '').split('@')[0] : '';
      return clean(local || a.handle || a.displayName) || '?';
    }
    function who(a, all) {
      var same = all.filter(function (o) { return o.providerId === a.providerId && base(o) === base(a); });
      return same.length > 1 ? base(a) + ' #' + (same.indexOf(a) + 1) : base(a);
    }
    function plan(s) { var w = planWho(db, s, ix); return w.account ? [who(w.account, db.accounts), clean(w.plan)].filter(Boolean).join(' · ') : clean(w.name); }
    var lines = [text('ctxHead', { date: day(nowMs), currency: cur })];
    function list(key, rows) {
      lines.push('', text(key, { n: rows.length }));
      rows.slice(0, limit).forEach(function (r) { lines.push('- ' + r.filter(Boolean).join(' | ')); });
      if (rows.length > limit) lines.push('- ' + text('ctxMore', { n: rows.length - limit }));
    }
    var p = vn(nowMs), f = forecastMonth(db, p.y, p.m, nowMs), rec = recurring(db), month = currentMonth(nowMs);
    lines.push(text('ctxMonth', { m: p.m, spent: amount(f.actual, cur), forecast: amount(f.total, cur), monthly: amount(rec.monthly, cur) }));
    lines.push('', aiSpendText(aiSpend(db, month.from, month.to), lang, text));
    var live = ['active', 'trial', 'canceling', 'paused', 'unknown'];
    list('ctxPlans', db.subscriptions.filter(function (s) { return live.indexOf(s.status) >= 0; })
      .sort(function (a, b) { return (parseT(a.nextRenewalAt) || Infinity) - (parseT(b.nextRenewalAt) || Infinity); })
      .map(function (s) {
        var m = s.price || s.expectedRenewal;
        return [plan(s), provider(s.providerId), money(m) + (m && s.cycle ? ' / ' + s.cycle : ''), s.status === 'active' ? '' : s.status,
          s.status === 'canceling' ? text('ctxKind_cancels') + ' ' + day(parseT(s.cancelsAt) || parseT(s.nextRenewalAt)) : s.nextRenewalAt ? text('ctxNext', { date: day(parseT(s.nextRenewalAt)) }) : '', card(s.paymentMethodId), tag('subscriptions', s.id)];
      }));
    list('ctxDomains', db.domains.filter(function (d) { return ['closed', 'expired'].indexOf(d.status) < 0; }).map(function (d) {
      var sites = db.websites.filter(function (w) { return w.domainId === d.id && w.status !== 'closed'; }).map(function (w) { return clean(w.name); });
      return [clean(d.name), provider(d.registrarId), d.expiresAt ? text('ctxExpires', { date: day(parseT(d.expiresAt)) }) : '', money(d.renewalPrice),
        text(d.autoRenew === true ? 'ctxAutoOn' : d.autoRenew === false ? 'ctxAutoOff' : 'ctxAutoUnknown'), sites.length ? text('ctxSites', { names: sites.join(', ') }) : text('ctxNoSite'), tag('domains', d.id)];
    }));
    list('ctxCards', db.paymentMethods.filter(function (c) { return c.status !== 'closed'; }).map(function (c) {
      return [card(c.id), c.expMonth && c.expYear ? text('ctxCardExp', { date: c.expMonth + '/' + c.expYear }) : '', c.status === 'active' ? '' : c.status, tag('paymentMethods', c.id)];
    }));
    list('ctxAccounts', db.accounts.filter(function (a) { return a.status !== 'closed'; }).map(function (a) {
      return [who(a, db.accounts), provider(a.providerId), clean(a.platform), a.status && a.status !== 'active' ? a.status : '', a.twoFA ? text('ctxTwoFA', { v: a.twoFA }) : '', tag('accounts', a.id)];
    }));
    list('ctxProviders', db.providers.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).map(function (v) {
      return [provider(v.id), v.kind, tag('providers', v.id)];
    }));
    list('ctxDue', renewals(db, nowMs, nowMs + 30 * DAY, nowMs).map(function (e) {
      return [day(e.at), text('ctxKind_' + e.kind), e.sub ? plan(e.sub) : clean(e.domain ? e.domain.name : ''), money(e.money), e.sub ? tag('subscriptions', e.sub.id) : e.domain ? tag('domains', e.domain.id) : ''];
    }));
    var rises = priceRises(db, nowMs);
    if (rises.length) list('ctxRises', rises.map(function (x) { return [x.c === 'domains' ? clean(x.rec.name) : plan(x.rec), money(x.old) + ' → ' + money(x.new), '+' + x.percent + '%', day(x.at), tag(x.c, x.rec.id)]; }));
    var quota = usageAccounts(db);
    list('ctxQuota', quota.map(function (a) {
      var u = usageStatus(db, a.id, nowMs), owned = db.subscriptions.find(function (s) { return s.accountId === a.id && live.indexOf(s.status) >= 0; });
      var windows = u.windows.map(function (w) {
        return text('ctxWindow', { key: text('ctxWin_' + w.key) || w.key, pct: w.value, reset: w.resetsAt ? time(w.resetsAt) : '?' }) + (w.stale || w.expected ? ' ' + text('ctxOld') : '');
      });
      return [who(a, db.accounts), provider(a.providerId), owned ? clean(aiPlan(db, a, owned, ix)) : '', windows.join('; ') || text('ctxNoNumber'), tag('accounts', a.id)];
    }));
    return { text: lines.join('\n'), refs: refs };
  }
  // ---------- chat: a proposed change ----------
  // The assistant only proposes. Its answer may end with one <stacktally-change>{json}</stacktally-change> block; chatProposal turns it into
  // upsert ops on the records the chat text named by code (chatShare refs) and a list of field changes to show. Nothing is written here:
  // the person presses Apply, and the ops go through the normal write path. No delete, no settings, no field outside CHAT_FIELDS.
  var CHAT_TYPES = { text: 1, textarea: 1, number: 1, date: 1, money: 1, bool: 1, check: 1, enum: 1, ref: 1 };
  var CHAT_NAMES = { subscriptions: 'plan', domains: 'domain', paymentMethods: 'card', accounts: 'account', providers: 'provider' };
  var CHAT_MAX = 20, CHAT_TEXT = 500;
  function chatFields(c) {
    return (FIELDS[c] || []).filter(function (f) { return CHAT_TYPES[f[1]] && (f[1] !== 'ref' || CHAT_TAG[f[2]]); });
  }
  // The English text that tells the assistant how to propose a change: block shape, codes, and the fields it may set (from FIELDS and SPEC).
  function chatGuide() {
    var lines = ['When the person asks to add or change something, say in one or two sentences what you propose, then end the answer with exactly one block:',
      '<stacktally-change>{"summary":"<one short sentence>","changes":[{"ref":"p1","set":{"price":{"amount":25,"currency":"USD"}}},{"new":"accounts","as":"n1","set":{"providerId":"v2","handle":"name"}},{"new":"subscriptions","set":{"providerId":"v2","accountId":"n1","name":"Plan","status":"active"}}]}</stacktally-change>',
      'Rules: "ref" is a code from the data (the last column, without the brackets) for a record to change; "new" adds a record of that kind, and "as" lets a later change in the same block point to it. ' +
      'A reference field takes a code. Dates are YYYY-MM-DD; money is {"amount": number, "currency": "USD"}; null clears a field. Use only the fields below, and only values the person gave or the data shows; ask when something is missing. ' +
      'You cannot delete anything: to stop a plan set its status. Never put passwords, codes, keys or full card numbers in a block. Nothing changes until the person presses Apply, so never say a change is done.',
      'Fields you may set:'];
    Object.keys(CHAT_TAG).forEach(function (c) {
      var spec = SPEC[c];
      lines.push('- ' + c + ' (' + CHAT_NAMES[c] + ', codes ' + CHAT_TAG[c] + '1, ' + CHAT_TAG[c] + '2…; required for new: ' + spec.req.join(', ') + '): ' + chatFields(c).map(function (f) {
        var en = spec.enums && spec.enums[f[0]];
        return f[0] + ' ' + (f[1] === 'ref' ? 'code ' + CHAT_TAG[f[2]] : en ? '(' + en.filter(function (v) { return v !== null; }).join('|') + ')' : f[1] === 'check' ? 'bool' : f[1] === 'textarea' ? 'text' : f[1]);
      }).join(', '));
    });
    return lines.join('\n');
  }
  // Splits an answer into the text to show and the block. block: undefined (none), the parsed object, or { error } when it does not parse.
  // While an answer streams, an unfinished block is hidden too.
  function chatChangeBlock(answer) {
    var s = String(answer || ''), at = s.search(/<stacktally-change>/i);
    if (at < 0) return { text: s, block: undefined };
    var rest = s.slice(at).replace(/^<stacktally-change>/i, ''), end = rest.search(/<\/stacktally-change>/i), text = s.slice(0, at).trim();
    if (end < 0) return { text: text, block: undefined, partial: true };
    var raw = rest.slice(0, end).trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, '');
    try { return { text: text, block: JSON.parse(raw) }; } catch { return { text: text, block: { error: 'bad_block' } }; }
  }
  function chatSlug(v) { return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'x'; }
  function chatValue(f, v, spec) {
    var ty = f[1];
    if (ty === 'money') {
      if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.amount !== 'number' || !isFinite(v.amount) || v.amount < 0 || typeof v.currency !== 'string' || !CURRENCY_RE.test(v.currency) || Object.keys(v).length !== 2) return undefined;
      return { amount: v.amount, currency: v.currency };
    }
    if (ty === 'number') return typeof v === 'number' && isFinite(v) ? v : undefined;
    if (ty === 'bool' || ty === 'check') return typeof v === 'boolean' ? v : undefined;
    if (ty === 'date') return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && parseT(v) != null ? v : undefined;
    if (ty === 'enum') { var en = spec.enums && spec.enums[f[0]]; return en ? (en.indexOf(v) >= 0 ? v : undefined) : typeof v === 'string' && v.length <= CHAT_TEXT ? v : undefined; }
    return typeof v === 'string' && v.trim() && v.length <= CHAT_TEXT ? v.trim() : undefined;
  }
  // block: the parsed object from chatChangeBlock; refs: the map of the text the assistant read. Returns { ok: true, summary, ops, items }
  // (items: [{ c, id, isNew, rows: [{ field, type, before, after }] }]) or { ok: false, code, at }.
  function chatProposal(db, refs, block, nowMs) {
    function no(code, at) { return { ok: false, code: code, at: at == null ? null : at }; }
    if (!block || typeof block !== 'object' || Array.isArray(block) || block.error) return no('bad_block');
    if (Object.keys(block).some(function (k) { return k !== 'summary' && k !== 'changes'; })) return no('bad_block');
    var list = block.changes;
    if (!Array.isArray(list) || !list.length) return no('bad_block');
    if (list.length > CHAT_MAX) return no('too_many');
    var summary = typeof block.summary === 'string' ? block.summary.trim().slice(0, 200) : '';
    var ix = index(db), named = {}, taken = {}, ops = [], items = [];
    function target(code) {
      if (typeof code !== 'string') return null;
      if (named[code]) return named[code];
      var r = refs && Object.prototype.hasOwnProperty.call(refs, code) ? refs[code] : null;
      return r && CHAT_TAG[r.c] && ix[r.c] && ix[r.c][r.id] ? r : null;
    }
    for (var k = 0; k < list.length; k++) {
      var ch = list[k];
      if (!ch || typeof ch !== 'object' || Array.isArray(ch) || !ch.set || typeof ch.set !== 'object' || Array.isArray(ch.set)) return no('bad_change', k);
      if (Object.keys(ch).some(function (x) { return ['ref', 'new', 'as', 'set'].indexOf(x) < 0; })) return no('bad_change', k);
      var c, id, isNew = ch.new !== undefined;
      if (isNew === (ch.ref !== undefined)) return no('bad_change', k);
      if (isNew) {
        c = ch.new;
        if (!CHAT_TAG[c]) return no('not_allowed', k);
        if (ch.as !== undefined && (typeof ch.as !== 'string' || !/^n\d{1,3}$/.test(ch.as) || named[ch.as])) return no('bad_change', k);
      } else {
        var t = target(ch.ref);
        if (!t) return no('unknown_ref', k);
        if (ch.as !== undefined) return no('bad_change', k);
        c = t.c; id = t.id;
      }
      var spec = SPEC[c], fields = chatFields(c), set = {}, unset = [];
      var keys = Object.keys(ch.set);
      if (!keys.length) return no('bad_change', k);
      for (var j = 0; j < keys.length; j++) {
        var name = keys[j], f = fields.find(function (x) { return x[0] === name; }), v = ch.set[name];
        if (!f) return no('not_allowed', k);
        if (v === null) { if (isNew) return no('bad_value', k); unset.push(name); continue; }
        if (f[1] === 'ref') {
          var to = target(v);
          if (!to || to.c !== f[2]) return no('unknown_ref', k);
          set[name] = to.id; continue;
        }
        var val = chatValue(f, v, spec);
        if (val === undefined) return no('bad_value', k);
        set[name] = val;
      }
      if (isNew) {
        var base = spec.prefix + '_' + chatSlug(set.name || set.handle || set.label || set.platform), n = 2;
        id = base;
        while ((ix[c] && ix[c][id]) || taken[id]) id = base + '_' + n++;
        taken[id] = 1;
        if (ch.as) named[ch.as] = { c: c, id: id };
      }
      var rec = isNew ? {} : ix[c][id], rows = [];
      Object.keys(set).forEach(function (f) { if (!same(rec[f], set[f])) rows.push({ field: f, before: rec[f] === undefined ? null : rec[f], after: set[f] }); });
      unset = unset.filter(function (f) { return rec[f] !== undefined; });
      unset.forEach(function (f) { rows.push({ field: f, before: rec[f], after: null }); });
      if (!rows.length) continue;
      rows.forEach(function (r) { var f = fields.find(function (x) { return x[0] === r.field; }); r.type = f[1]; r.to = f[1] === 'ref' ? f[2] : undefined; });
      var op = { op: 'upsert', c: c, id: id, set: set, ev: 'ev_chat', note: summary || null };
      if (unset.length) op.unset = unset;
      ops.push(op);
      items.push({ c: c, id: id, isNew: isNew, rows: rows });
    }
    if (!ops.length) return no('nothing');
    if (!ix.evidence.ev_chat) ops.unshift({ op: 'upsert', c: 'evidence', id: 'ev_chat', set: { type: 'chat', ref: 'stacktally chat', capturedAt: isoVN(nowMs == null ? Date.now() : nowMs).slice(0, 10) } });
    var trial;
    try { trial = applyOps(db, ops, 'ui', nowMs); } catch { return no('bad_change'); }
    var v = validate(trial.db);
    if (!v.ok) return { ok: false, code: 'invalid', at: null, errors: v.errors };
    return { ok: true, summary: summary, ops: ops, items: items };
  }
  function includePaid(total, item) {
    if (item.amount == null) {
      total.unknown++;
      if (!item.fromInvoice && item.src.type === 'refund') total.partial = true;
      return false;
    }
    total.estimated = total.estimated || item.estimated;
    return true;
  }
  // Paid money per calendar month (VN time) in [fromMs, toMs), split by a ledger field:
  // by = 'category' | 'providerId' | 'paymentMethodId' | 'scope'. Missing key -> 'none'. filter(row) optional (the ledger page passes its facets). Rows with no amount (no fx rate) are skipped and counted in noRate.
  function spendByMonth(db, fromMs, toMs, by, filter) {
    var out = [], idx = {}, p = vn(fromMs), y = p.y, m = p.m;
    while (fromVN(y, m, 1) < toMs) { var k = y + '-' + (m < 10 ? '0' : '') + m; idx[k] = out.length; out.push({ ym: k, from: fromVN(y, m, 1), total: 0, by: {}, count: 0, noRate: 0, unknown: 0, partial: false, estimated: false }); m++; if (m > 12) { m = 1; y++; } }
    ledger(db, fromMs, toMs).forEach(function (r) {
      if (filter && !filter(r)) return;
      var q = vn(r.at), b = out[idx[q.y + '-' + (q.m < 10 ? '0' : '') + q.m]]; if (!b) return;
      if (!includePaid(b, r)) { b.noRate++; return; }
      var key = (by === 'providerId' ? r.providerId : by === 'paymentMethodId' ? r.paymentMethodId : by === 'scope' ? r.scope : r.category) || 'none';
      b.total += r.amount; b.by[key] = (b.by[key] || 0) + r.amount; b.count++;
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
    var perPm = {}, total = 0, cur = reportCurrencyOf(db);
    function addCardCost(id, amount, estimated) {
      total += amount;
      if (!id) return;
      var p = perPm[id] || (perPm[id] = { n: 0, amount: 0, estimated: false });
      p.n++; p.amount += amount; p.estimated = p.estimated || estimated;
    }
    db.subscriptions.filter(liveSub).forEach(function (s) {
      var v = monthlyCost(db, s, cur); addCardCost(s.paymentMethodId, v.amount, v.estimated);
    });
    db.domains.filter(liveDom).forEach(function (d) {
      var v = convert(db, d.renewalPrice, null, cur); addCardCost(d.paymentMethodId, (v.amount || 0) / 12, v.estimated);
    });
    db.paymentMethods.forEach(function (pm) {
      var p = perPm[pm.id]; if (!p) return;
      var sh = total ? p.amount / total : 0; if (sh < share && p.n < minPlans) return;
      var days = pm.expYear && pm.expMonth ? Math.floor((monthRange(pm.expYear, pm.expMonth).to - atMs) / DAY) : null;
      out.push({ kind: 'card_hub', level: days != null && days <= 90 ? 'red' : 'amber', pm: pm, n: p.n, share: sh, monthly: p.amount, estimated: p.estimated, expiresInDays: days });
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
    var total = { total: 0, estimated: false, count: 0, fromInvoice: 0, unknown: 0, partial: false };
    paidItems(db).forEach(function (p) {
      if (p.at == null || p.at < fromMs || p.at >= toMs) return;
      if (filter && !filter(p)) return;
      if (!includePaid(total, p)) return;
      total.total += p.amount; total.count++; if (p.fromInvoice) total.fromInvoice++;
    });
    return total;
  }
  function statementPeriod(pm, atMs) {
    var cd = pm && pm.statementCloseDay; if (!cd) return null;
    var p = vn(atMs), closeThis = fromVN(p.y, p.m, Math.min(cd, 28), 23, 59);
    var end = atMs <= closeThis ? closeThis : addCycle(closeThis, 'monthly');
    var start = addCycle(end, 'monthly', -1) + 60000;
    return { from: start, to: end + 60000 };
  }
  // cost per month of one plan in the report currency (or in `cur`): {amount, estimated, missingFx, unknown}
  function monthlyCost(db, s, cur) {
    cur = cur || reportCurrencyOf(db);
    var money = s.expectedRenewal || s.price, months = monthsPerCharge(s);
    // usage / one-time / lifetime plans have no monthly cost by nature; a recurring plan without price or cycle is "unknown", not 0
    var noCost = ['usage', 'one-time', 'lifetime'].indexOf(s.cycle) >= 0;
    if (!money || !months) return { amount: 0, estimated: false, unknown: !noCost && !(money && money.amount === 0) };
    var v = convert(db, money, null, cur); return { amount: v.amount == null ? 0 : v.amount / months, estimated: v.estimated || s.priceVaries === true, missingFx: v.missingFx, unknown: v.amount == null };
  }
  // Every fixed cost in force, one entry each: a live plan, or a domain that renews by itself at its own price.
  // { c, rec, group, monthly (report currency, not rounded), estimated, unknown, missingFx, paymentMethodId }. recurring() is their sum, so the parts shown on a page always add up to it.
  // A registrar's shared plan has no price of its own: its domains carry the cost, so it is left out instead of counted as "no price".
  function recurringItems(db) {
    var cur = reportCurrencyOf(db), ix = index(db), out = [], carries = {};
    db.domains.forEach(function (d) { if (d.subscriptionId && !billedByPlan(ix, d)) carries[d.subscriptionId] = 1; });
    var add = function (c, rec, group, v, monthly) { out.push({ c: c, rec: rec, group: group, monthly: monthly || 0, estimated: !!v.estimated, unknown: !!v.unknown, missingFx: !!v.missingFx, paymentMethodId: rec.paymentMethodId || null }); };
    db.subscriptions.forEach(function (s) {
      if (['active', 'trial'].indexOf(s.status) < 0) return;
      var v = monthlyCost(db, s, cur); if (carries[s.id]) return;
      add('subscriptions', s, groupOfPlan(s), v, v.amount);
    });
    db.domains.forEach(function (d) {
      if (d.status !== 'active' || d.autoRenew === false || billedByPlan(ix, d)) return;
      var v = d.renewalPrice ? convert(db, d.renewalPrice, null, cur) : { amount: null };
      add('domains', d, 'domains', { estimated: v.estimated, unknown: v.amount == null, missingFx: v.missingFx }, v.amount == null ? 0 : v.amount / 12);
    });
    return out;
  }
  function recurring(db) {
    var m = 0, est = false, unknown = 0, cur = reportCurrencyOf(db);
    recurringItems(db).forEach(function (x) { m += x.monthly; if (x.unknown) unknown++; else est = est || x.estimated; });
    return { monthly: roundTo(m, cur), annual: roundTo(m * 12, cur), currency: cur, estimated: est, unknown: unknown };
  }
  // What a domain costs in a year: { amount, estimated, unknown, missingFx } in the report currency, money = the price as recorded, from its own plan when that plan is the bill.
  function domainYear(db, d, ix) {
    ix = ix || index(db); var cur = reportCurrencyOf(db);
    if (billedByPlan(ix, d)) { var s = ix.subscriptions[d.subscriptionId], v = monthlyCost(db, s, cur); return { amount: v.unknown ? null : v.amount * 12 / db.domains.filter(function (x) { return x.subscriptionId === s.id; }).length, estimated: !!v.estimated, unknown: !!v.unknown, missingFx: !!v.missingFx, money: s.expectedRenewal || s.price, plan: s }; }
    if (!d.renewalPrice) return { amount: null, estimated: false, unknown: true, missingFx: false, money: null, plan: null };
    var r = convert(db, d.renewalPrice, null, cur); return { amount: r.amount, estimated: !!r.estimated, unknown: r.amount == null, missingFx: !!r.missingFx, money: d.renewalPrice, plan: null };
  }
  // Every charge and domain auto-renewal that falls inside [fromMs, toMs), repeats included, for a window that may lie in the future.
  // Overdue plans are not rolled forward (same rule as renewals()). nowMs defaults to the clock.
  function forecastWindow(db, fromMs, toMs, nowMs) {
    return renewals(db, fromMs, toMs, nowMs == null ? Date.now() : nowMs).filter(function (e) {
      return (e.kind === 'charge' || e.kind === 'domain_autorenew') && e.at >= fromMs && e.at < toMs;
    });
  }
  function forecastMonth(db, y, mo, nowMs) {
    var r = monthRange(y, mo), actual = spend(db, r.from, Math.min(r.to, nowMs + 1));
    var up = renewals(db, Math.max(r.from, nowMs), r.to).filter(function (e) { return e.kind === 'charge' || e.kind === 'domain_autorenew'; });
    var rest = up.reduce(function (s, e) { return s + (e.amount || 0); }, 0), unknown = up.filter(function (e) { return e.amount == null; }).length;
    return { actual: actual.total, actualUnknown: actual.unknown, rest: rest, total: actual.total + rest, upcoming: up,
      estimated: actual.estimated || up.some(function (e) { return e.estimated; }), unknown: unknown + actual.unknown, partial: actual.partial };
  }

  // ---------- projects & budgets (equal split) ----------
  // A domain is charged through its own plan when that plan has a price (Hostinger: one plan per domain).
  // A registrar's shared fee plan (Cloudflare, Porkbun…) has no price, so each domain's renewalPrice is the cost.
  function billedByPlan(ix, d) { var own = d.subscriptionId && ix.subscriptions[d.subscriptionId]; return !!(own && (own.price || own.expectedRenewal)); }
  function projectCosts(db) {
    var res = {}, ix = index(db);
    var cur = reportCurrencyOf(db);
    db.projects.forEach(function (p) { res[p.id] = { monthly: 0, estimated: false, items: [] }; });
    db.subscriptions.forEach(function (s) {
      if (['active', 'trial'].indexOf(s.status) < 0 || !s.projectIds || !s.projectIds.length) return;
      var v = monthlyCost(db, s, cur), share = v.amount / s.projectIds.length;
      s.projectIds.forEach(function (pid) {
        var project = res[pid]; if (!project) return;
        project.monthly += share; project.estimated = project.estimated || v.estimated;
        project.items.push({ sub: s, share: share, of: s.projectIds.length });
      });
    });
    db.domains.forEach(function (d) {
      if (!d.projectId || !res[d.projectId] || !d.renewalPrice || d.autoRenew === false || billedByPlan(ix, d)) return;
      var v = convert(db, d.renewalPrice, null, cur), project = res[d.projectId];
      if (v.amount) { project.monthly += v.amount / 12; project.estimated = project.estimated || v.estimated; project.items.push({ domain: d, share: v.amount / 12, of: 1 }); }
    });
    return res;
  }
  // A budget is { id, scope, key, monthly, currency }: the limit per month in `currency` (unset: the report currency). limit = that in the
  // report currency (null with no rate); used = spend this month in the report currency; pct = used / limit.
  function budgetStatus(db, y, mo) {
    var r = monthRange(y, mo), items = ledger(db, r.from, r.to), cur = reportCurrencyOf(db);
    return (db.settings.budgets || []).map(function (b) {
      var used = 0, raw = b.monthly != null ? b.monthly : b.monthlyVND, bc = b.monthly != null ? b.currency : 'VND';
      var limit = convert(db, { amount: raw, currency: bc || cur }, null, cur);
      var result = { budget: b, limit: limit.amount, estimated: limit.estimated, partial: false, unknown: 0 };
      items.forEach(function (p) {
        var matches = (b.scope === 'category' && p.category === b.key) || (b.scope === 'scope' && p.scope === b.key) ||
          (b.scope === 'project' && p.projectIds.indexOf(b.key) >= 0);
        if (matches && includePaid(result, p)) used += p.amount / (b.scope === 'project' ? p.projectIds.length : 1);
      });
      result.used = roundTo(used, cur);
      result.pct = result.limit ? Math.round(used * 100 / result.limit) : null;
      return result;
    });
  }

  // ---------- reconciliation (suggest only; owner confirms) ----------
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  // Words that say nothing about which plan a bank line belongs to.
  var MATCH_STOP = { plan: 1, subscription: 1, subscr: 1, payment: 1, pay: 1, com: 1, www: 1, inc: 1, ltd: 1, llc: 1, the: 1, and: 1, for: 1, monthly: 1, yearly: 1, annual: 1, membership: 1, service: 1, services: 1, online: 1, usd: 1, vnd: 1, card: 1, purchase: 1, debit: 1 };
  function tokensOf(s) { return norm(s).split(' ').filter(function (w) { return w.length >= 3 && !MATCH_STOP[w]; }); }
  // The steady part of a bank line's merchant text: order and store numbers change from month to month. Every word counts, so that
  // "Example Cloud Storage" and "Example Cloud Hosting" stay two merchants.
  function merchantWords(s) { return tokensOf(s).filter(function (w) { return !/\d/.test(w); }).join(' '); }
  // A plan that repeats on a calendar: its date n cycles from the stored next date (n = 0 is that date, negative = earlier).
  function repeats(s) { return s.cycle === 'term' ? !!s.termMonths : !!PER_YEAR[s.cycle]; }
  function cycleDate(s, nr, n) { return n === 0 ? nr : nextOf(s, nr, n); }
  function cycleDays(s) { return s.cycle === 'term' ? (s.termMonths || 1) * 30 : 365 / PER_YEAR[s.cycle]; }
  // The plan date closest to a moment, among the 13 before the stored next date and the one after it. null when there is none.
  function nearestCycle(s, at) {
    var nr = parseT(s.nextRenewalAt); if (nr == null || at == null || !repeats(s)) return null;
    var best = null;
    for (var n = -13; n <= 1; n++) { var c = cycleDate(s, nr, n); if (c != null && (!best || Math.abs(c - at) < best.dist)) best = { n: n, date: c, dist: Math.abs(c - at) }; }
    return best;
  }
  // Everything matchCandidates needs about the whole workspace, built once. Pass it back in when matching many transactions.
  function matchPrep(db) {
    var ix = index(db), byKey = {};
    // Merchant text a person has already matched to a plan. null: it was matched to more than one, so it says nothing.
    var known = new Map();
    db.transactions.forEach(function (x) {
      if (x.cycleKey) (byKey[x.cycleKey] || (byKey[x.cycleKey] = [])).push(x);
      var key = x.recon === 'matched' && !x.markedPaid && x.subscriptionId && merchantWords(x.merchant);
      if (key) known.set(key, known.has(key) && known.get(key) !== x.subscriptionId ? null : x.subscriptionId);
    });
    return { known: known, ix: ix, cur: reportCurrencyOf(db), byKey: byKey, plans: db.subscriptions.map(function (s) {
      var prov = ix.providers[s.providerId], names = [prov && prov.name].concat((prov && prov.merchantAliases) || []).filter(Boolean).map(norm).filter(Boolean), pt = {};
      names.forEach(function (n) { tokensOf(n).forEach(function (w) { pt[w] = 1; }); });
      return { s: s, names: names, provTok: pt, nameTok: tokensOf(s.name).filter(function (w) { return !pt[w]; }) }; // words of the plan name that the provider name does not already say
    }) };
  }
  // Suggest plans for a bank line. Scored by earlier confirmed matches, the merchant text (provider name, aliases, plan name words), the card, the amount and the date; the owner confirms.
  function matchCandidates(db, t, prep) {
    var P = prep || matchPrep(db), at = txnTime(t), v = txnAmountTo(db, t, P.cur).amount, out = [];
    var md = norm(t.merchant), mt = tokensOf(t.merchant), mset = {}; mt.forEach(function (w) { mset[w] = 1; });
    var known = P.known.get(merchantWords(t.merchant));
    P.plans.forEach(function (p) {
      var s = p.s, score = 0, why = [];
      if (known === s.id) { score += 40; why.push('matched_before'); }
      if (md) {
        if (p.names.some(function (n) { return md.indexOf(n) >= 0 || n.indexOf(md) >= 0; })) { score += 35; why.push('merchant'); }
        else if (mt.some(function (w) { return p.provTok[w]; })) { score += 25; why.push('merchant'); }
        var hit = p.nameTok.filter(function (w) { return mset[w]; }).length;
        if (hit) { score += hit === p.nameTok.length ? 25 : 20; why.push('plan_name'); }
      }
      if (t.paymentMethodId && s.paymentMethodId === t.paymentMethodId) { score += 20; why.push('same_card'); }
      var exp = s.expectedRenewal || s.price;
      if (exp) {
        // The same currency needs no exchange rate.
        if (t.original && t.original.currency === exp.currency && Math.abs(t.original.amount - exp.amount) < 0.01) { score += 25; why.push('orig_amount'); }
        else if (v != null) { var ev = convert(db, exp, at, P.cur).amount; if (ev && Math.abs(v - ev) / ev <= 0.06) { score += 15; why.push('amount_close'); } else if (ev) why.push('amount_off'); }
      }
      var nc = nearestCycle(s, at), dist = nc ? nc.dist : Infinity;
      if (nc && dist <= 3 * DAY) { score += 20; why.push('renewal_date'); }
      if (score >= 35) out.push({ sub: s, score: score, why: why, dist: dist });
    });
    // Rank first, cap after: two strong plans both shown as 100 must still keep their order.
    out = out.sort(function (a, b) { return b.score - a.score || a.dist - b.dist; }).slice(0, 5);
    out.forEach(function (x) { x.score = Math.min(x.score, 100); });
    return out;
  }

  // ---------- paid, match and undo ----------
  // One bill of one plan is one "cycle": its key is <plan id>@<due day>. A transaction that carries cycleKey has been counted against that cycle,
  // so a second "Paid" or a second match for the same bill never moves the plan forward again.
  function cycleKeyOf(subId, dueMs) { return subId + '@' + dayKey(dueMs); }
  function stampLike(old, ms) { return typeof old === 'string' && old.length <= 10 ? dayKey(ms) : isoVN(ms); }
  function cycleHolders(db, key, prep) { return prep ? prep.byKey[key] || [] : db.transactions.filter(function (x) { return x.cycleKey === key; }); }
  // "Paid" on a plan's next bill: one ledger entry for what the plan costs, and the plan's next date moves one cycle on. Builds ops, writes nothing.
  // opts: { nowMs, ev, note }. Returns { ok:true, ops, txnId, key, from, to, money } or { ok:false, error } with error in no_plan | not_live | no_date | no_cycle | no_price | already_paid.
  function payOps(db, subId, opts) {
    opts = opts || {};
    var s = db.subscriptions.filter(function (x) { return x.id === subId; })[0];
    if (!s) return { ok: false, error: 'no_plan' };
    if (['active', 'trial', 'canceling'].indexOf(s.status) < 0) return { ok: false, error: 'not_live' };
    var due = parseT(s.nextRenewalAt); if (due == null) return { ok: false, error: 'no_date' };
    var next = repeats(s) ? nextOf(s, due, 1) : null; if (next == null) return { ok: false, error: 'no_cycle' };
    var money = s.expectedRenewal || s.price; if (!money || !(money.amount > 0)) return { ok: false, error: 'no_price' };
    var key = cycleKeyOf(s.id, due); if (cycleHolders(db, key).length) return { ok: false, error: 'already_paid' };
    var nowMs = opts.nowMs == null ? Date.now() : opts.nowMs, txnId = 'txn_paid_' + s.id.replace(/^sub_/, '') + '_' + dayKey(due).replace(/-/g, '');
    var set = { type: 'charge', txnAt: dayKey(Math.min(due, nowMs)), merchant: s.name, original: { amount: money.amount, currency: money.currency }, paymentMethodId: s.paymentMethodId || null, subscriptionId: s.id, providerId: s.providerId || null, recon: 'matched', cycleKey: key, markedPaid: true };
    if (money.currency === 'VND') set.chargedVND = money.amount;
    if (s.scope) set.scope = s.scope;
    return { ok: true, txnId: txnId, key: key, from: due, to: next, money: money, ops: [
      { op: 'upsert', c: 'transactions', id: txnId, set: set, ev: opts.ev, fieldStatus: { original: 'inferred', subscriptionId: 'verified' }, note: opts.note },
      { op: 'upsert', c: 'subscriptions', id: s.id, set: advanceFields(s, next), ev: opts.ev, fieldStatus: { nextRenewalAt: 'verified' }, note: opts.note }] };
  }
  // Confirming a bank line against a plan. The bill the line belongs to is the plan date closest to the line (within half a cycle, at most 10 days).
  //  - that bill was marked "Paid" before: the bank line replaces that entry (the money is counted once) and the plan does not move again;
  //  - that bill is the plan's next one (or later): the plan moves one cycle past it;
  //  - an older bill, or a bill another bank line already covers: only the link is saved.
  // Returns { ops, key, advance: { from, to } | null, replaced: txnId | null }.
  function matchOps(db, txnId, subId, opts) {
    opts = opts || {};
    var t = db.transactions.filter(function (x) { return x.id === txnId; })[0], s = db.subscriptions.filter(function (x) { return x.id === subId; })[0];
    if (!t || !s) return null;
    var set = { subscriptionId: s.id, recon: 'matched', paymentMethodId: t.paymentMethodId || s.paymentMethodId || null }, ops = [], key = null, advance = null, replaced = null;
    var nc = t.type === 'charge' || !t.type ? nearestCycle(s, txnTime(t)) : null;
    if (nc) {
      var at = txnTime(t), tolerance = Math.min(10 * DAY, cycleDays(s) * DAY / 2);
      // Rows saved before billing anchors existed can disagree with the projected previous day.
      db.transactions.forEach(function (x) {
        if (!x.markedPaid || !x.cycleKey || !x.cycleKey.startsWith(s.id + '@')) return;
        var date = parseT(x.cycleKey.slice(s.id.length + 1)), dist = Math.abs(at - date);
        if (dist <= tolerance && (nc.n < 0 && Math.abs(date - nc.date) <= 3 * DAY || dist <= nc.dist)) nc = { date: date, dist: dist, n: -1 };
      });
    }
    if (nc && nc.dist <= Math.min(10 * DAY, cycleDays(s) * DAY / 2)) {
      var k = cycleKeyOf(s.id, nc.date), holders = cycleHolders(db, k).filter(function (x) { return x.id !== t.id; });
      if (!holders.length || holders.every(function (x) { return x.markedPaid; })) {
        key = k; set.cycleKey = k;
        holders.forEach(function (x) { replaced = x.id; ops.push({ op: 'delete', c: 'transactions', id: x.id, note: opts.note }); });
        if (!holders.length && nc.n >= 0) { var to = cycleDate(s, parseT(s.nextRenewalAt), nc.n + 1); if (to != null) advance = { from: parseT(s.nextRenewalAt), to: to }; }
      }
    }
    ops.push({ op: 'upsert', c: 'transactions', id: t.id, set: set, ev: opts.ev, fieldStatus: { subscriptionId: 'verified' }, note: opts.note });
    if (replaced && !s.billingAnchorDay && s.cycle !== 'weekly') {
      var paidDate = parseT(key.slice(s.id.length + 1)), paidDay = vn(paidDate).d;
      var due = parseT(s.nextRenewalAt);
      if (paidDay > vn(due).d && dayKey(nextOf(Object.assign({}, s, { nextRenewalAt: dayKey(paidDate) }), paidDate, 1)) === dayKey(due)) {
        ops.push({ op: 'upsert', c: 'subscriptions', id: s.id, set: { billingAnchorDay: paidDay }, note: opts.note });
      }
    }
    if (advance) ops.push({ op: 'upsert', c: 'subscriptions', id: s.id, set: advanceFields(s, advance.to), ev: opts.ev, fieldStatus: { nextRenewalAt: 'verified' }, note: opts.note });
    return { ops: ops, key: key, advance: advance, replaced: replaced };
  }
  // Cancel, resume, reactivate: the ops for one plan. Nothing here writes; opts: { nowMs, ev, note }. Returns { ok:true, ops, until } or { ok:false, error }, error in no_plan | bad_status | no_date.
  //  mode 'end': the plan stays usable until its next renewal date, nothing is charged after it (status canceling, cancelsAt = that date, "drop" decided for it)
  //  mode 'now': the plan stops today (status canceled)
  function cancelOps(db, subId, mode, opts) {
    opts = opts || {};
    var s = db.subscriptions.filter(function (x) { return x.id === subId; })[0];
    if (!s) return { ok: false, error: 'no_plan' };
    if (['active', 'trial'].indexOf(s.status) < 0) return { ok: false, error: 'bad_status' };
    var set, until = null;
    if (mode === 'end') {
      until = parseT(s.nextRenewalAt); if (until == null) return { ok: false, error: 'no_date' };
      set = { status: 'canceling', autoRenew: false, cancelsAt: s.nextRenewalAt, renewDecision: { value: 'drop', for: dayKey(until) } };
    } else set = { status: 'canceled', autoRenew: false, cancelsAt: dayKey(opts.nowMs == null ? Date.now() : opts.nowMs), renewDecision: null };
    return { ok: true, until: until, ops: [{ op: 'upsert', c: 'subscriptions', id: s.id, set: set, ev: opts.ev, fieldStatus: { status: 'verified', autoRenew: 'verified', cancelsAt: 'verified' }, note: opts.note }] };
  }
  // A plan that was canceling (still running until its end date) renews again; a canceled plan is switched back on. Both clear the end date and the drop decision.
  function resumeOps(db, subId, opts) {
    opts = opts || {};
    var s = db.subscriptions.filter(function (x) { return x.id === subId; })[0];
    if (!s) return { ok: false, error: 'no_plan' };
    if (['canceling', 'canceled'].indexOf(s.status) < 0) return { ok: false, error: 'bad_status' };
    var set = { status: 'active', cancelsAt: null, renewDecision: null };
    if (s.status === 'canceling' || s.autoRenew === false) set.autoRenew = true;
    return { ok: true, ops: [{ op: 'upsert', c: 'subscriptions', id: s.id, set: set, ev: opts.ev, fieldStatus: { status: 'verified' }, note: opts.note }] };
  }
  // The ops that put every record and setting these ops touched back as it is in dbBefore (for "Undo").
  function invertOps(dbBefore, ops) {
    var work = clone(dbBefore), out = [];
    (ops || []).forEach(function (op) {
      if (op.op === 'setting') { var sv = (work.settings || {})[op.key]; out.unshift(Object.assign({ op: 'setting', key: op.key }, sv === undefined ? { unset: true } : { value: clone(sv) })); work = applyOps(work, [op], 'undo').db; return; }
      var cur = (work[op.c] || []).filter(function (r) { return r.id === op.id; })[0];
      if (op.c === 'accounts' && (op.op === 'delete' || op.set?.status === 'closed') &&
          work.settings.sources?.some(function (s) { return s.accountId === op.id && (s.on || op.op === 'delete'); })) {
        out.unshift({ op: 'setting', key: 'sources', value: clone(work.settings.sources) });
      }
      if (op.op === 'delete') { if (cur) { var all = {}; Object.keys(cur).forEach(function (f) { if (f !== 'id' && f !== '_meta') all[f] = clone(cur[f]); }); out.unshift({ op: 'upsert', c: op.c, id: op.id, set: all, status: cur._meta && cur._meta.status }); } }
      else if (!cur) out.unshift({ op: 'delete', c: op.c, id: op.id });
      else {
        var back = {}, drop = [], fields = Object.keys(op.set || {}).concat(op.unset || []);
        fields.forEach(function (f) { if (f === 'id' || f === '_meta') return; if (cur[f] === undefined) drop.push(f); else back[f] = clone(cur[f]); });
        out.unshift({ op: 'upsert', c: op.c, id: op.id, set: back, unset: drop });
      }
      work = applyOps(work, [op], 'undo').db;
    });
    return out;
  }
  function canUndo(written, current, inverse) {
    var before = index(written), now = index(current);
    return inverse.every(function (op) {
      if (op.op === 'setting') return same(written.settings[op.key], current.settings[op.key]);
      var a = before[op.c][op.id], b = now[op.c][op.id];
      if (!a || !b) return a === b;
      // Persistence stamps metadata at save time. Compare record contents and evidence, excluding generated times.
      if (op.op === 'delete') {
        function contents(r) {
          var m = r._meta || {}, fields = {};
          Object.keys(m.fields || {}).forEach(function (k) { fields[k] = [m.fields[k].status, m.fields[k].ev]; });
          return Object.assign({}, r, { _meta: [m.status, m.sources, fields] });
        }
        return same(contents(a), contents(b));
      }
      return Object.keys(op.set || {}).concat(op.unset || []).every(function (k) { return same(a[k], b[k]); });
    });
  }
  function duplicateSuspects(db, items = paidItems(db)) {
    var out = [], tx = db.transactions.filter(function (t) { return t.type === 'charge'; });
    // Records that name two different domains or plans are two purchases, however alike the amounts are.
    function apart(a, b) { return ['domainId', 'subscriptionId'].some(k => a[k] && b[k] && a[k] !== b[k]); }
    for (var i = 0; i < tx.length; i++) for (var j = i + 1; j < tx.length; j++) {
      var a = tx[i], b = tx[j];
      if (apart(a, b)) continue;
      var sameCard = a.paymentMethodId && a.paymentMethodId === b.paymentMethodId;
      var bankAmount = sameCard && a.chargedVND != null && a.chargedVND === b.chargedVND;
      var original = (!a.providerId || !b.providerId || a.providerId === b.providerId) &&
        (!a.paymentMethodId || !b.paymentMethodId || sameCard) && norm(a.merchant) &&
        a.original?.amount != null && a.original.amount === b.original?.amount && a.original.currency === b.original.currency;
      if ((bankAmount || original) && norm(a.merchant) === norm(b.merchant) && txnTime(a) != null && txnTime(b) != null &&
          Math.abs(txnTime(a) - txnTime(b)) <= DAY) out.push([a.id, b.id]);
    }
    var candidates = items.filter(p => p.src.type === 'charge'), providers = index(db).providers;
    items.filter(p => p.fromInvoice).forEach(function (iv) {
      candidates.forEach(function (p) {
        if (apart(p.src, iv.src) || p.at == null || iv.at == null || Math.abs(iv.at - p.at) > DAY || iv.original?.amount == null ||
            iv.original.amount !== p.original?.amount || iv.original.currency !== p.original.currency) return;
        if (iv.providerId && p.providerId && iv.providerId !== p.providerId) return;
        if (p.fromInvoice && invoiceNumber(p.src) && invoiceNumber(iv.src) && invoiceNumber(p.src) !== invoiceNumber(iv.src)) return;
        var merchant = norm(p.src.merchant);
        if ((iv.providerId && iv.providerId === p.providerId) ||
            (iv.paymentMethodId && iv.paymentMethodId === p.paymentMethodId) ||
            (merchant && merchant === norm(providers[iv.providerId]?.name))) out.push([p.src.id, iv.src.id]);
      });
      candidates.push(iv);
    });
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
        if (m.status !== 'verified') reasons.push({ kind: 'record', status: m.status || 'unverified' });
        Object.keys(m.fields || {}).forEach(function (f) { var st = m.fields[f].status; if (st !== 'verified' && !QUEUE_IGNORE_FIELDS[f] && !(QUEUE_IGNORE_BY[c] && QUEUE_IGNORE_BY[c][f]) && (st !== 'inferred' || (c === 'subscriptions' && QUEUE_MONEY_FIELDS[f]))) reasons.push({ kind: 'field', field: f, status: st }); });
        if (m.status === 'verified' && m.verifiedAt && nowMs - parseT(m.verifiedAt) > stale) reasons.push({ kind: 'stale', days: db.settings.staleDays || 45 });
        if (c === 'transactions' && ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected'].indexOf(r.recon) >= 0) reasons.push({ kind: 'recon', status: r.recon });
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
  // profile: {id, bank, delimiter, decimal, dateFormat, skipRows, sign, cols:{date, posted, merchant, amount, debit, credit, currency, ref}, paymentMethodId}
  // sign (only for a single `amount` column): 'debit-positive' (a charge is +, a negative row is a refund), 'debit-negative' (a charge is -,
  // a positive row is money coming in, so it is skipped), or 'auto' (the default): debit-negative when negative rows outnumber positive ones
  // (at least two of them), else debit-positive. With separate debit and credit columns the sign is not used.
  // Returns { ops, lines (the line each op came from), skipped (line numbers), skippedReasons: [{line, reason}], sign (the one used, or null) }.
  function csvSign(profile, amts) {
    var want = profile.sign || 'auto';
    if (want === 'debit-negative' || want === 'debit-positive') return want;
    var neg = 0, pos = 0; amts.forEach(function (a) { if (a < 0) neg++; else if (a > 0) pos++; });
    return neg >= 2 && neg > pos ? 'debit-negative' : 'debit-positive';
  }
  function csvToOps(db, text, profile, evId) {
    var skip = profile.skipRows ?? 1; // 0 = a file without a header row
    var rows = parseCSV(text, profile.delimiter).slice(skip), ops = [], col = profile.cols, reasons = [];
    var existing = new Map(), seen = {}, other = new Map(), named = new Map(); // named: the stored charges that have a bank reference, whatever their currency
    // Another layout may lack the bank reference or the card column. Only values present on both sides can tell two charges apart.
    function charge(t) { return JSON.stringify([t.txnAt, t.merchant, t.type === 'refund' ? -t.original.amount : t.original.amount]); }
    function content(t) { return charge(t) + t.original.currency; }
    function marks(t) {
      var card = /\|card:(pm_[a-z0-9_-]+|\d{4})(?:\|pm:[^|]+)?(?:\|#\d+)?$/i.exec(t.importKey);
      return [maskCardNumbers(String(t.bankRef || '')), card ? card[1] : '', t.paymentMethodId || ''];
    }
    function fits(a, b) { return a.every(function (v, k) { return !v || !b[k] || v === b[k]; }); }
    // From the surest match to the loosest. Every row of the file gets its turn at one step before any row tries the next,
    // so a row without a reference never takes the stored charge that another row names.
    var copySteps = [
      function (a, b) { return a.every(function (v, k) { return v === b[k]; }); },
      function (a, b) { return !!a[0] && a[0] === b[0] && fits(a, b); },
      fits
    ];
    function takeCopy(t, same) {
      var stored = other.get(content(t)) || [], own = marks(t);
      var at = stored.findIndex(function (m) { return same(m, own); });
      if (at >= 0) stored.splice(at, 1); // each stored charge holds back one row
      return at >= 0;
    }
    // The same reference, day, merchant and amount in another currency is one charge read two ways, not two charges.
    function otherCurrency(t) {
      var own = marks(t);
      return (named.get(charge(t)) || []).some(function (x) { return x.currency !== t.original.currency && copySteps[1](x.marks, own); });
    }
    // Keys stored before card digits were masked: two charges that differed only in those digits now read the same, so the later one takes the next
    // free occurrence number, the way two identical rows of one file do.
    var keys = new Map(), taken = new Set(), masked = [];
    db.transactions.forEach(function (t) {
      if (typeof t.importKey !== 'string' || !t.importKey) return;
      var k = maskCardNumbers(t.importKey);
      if (k === t.importKey) { keys.set(t, k); taken.add(k); } else masked.push([t, k.replace(/\|#\d+$/, '')]);
    });
    masked.forEach(function (m) {
      var k = m[1]; for (var n = 2; taken.has(k); n++) k = m[1] + '|#' + n;
      keys.set(m[0], k); taken.add(k);
    });
    db.transactions.forEach(function (t) {
      if (typeof t.importKey !== 'string' || !t.importKey) return;
      var storedKey = keys.get(t);
      existing.set(storedKey, t);
      if (!profile.paymentMethodId && t.paymentMethodId) {
        existing.set(storedKey.replace(/\|pm:pm_[^|]+(?=\|#\d+$|$)/, ''), t);
      }
      if (t.importKey.startsWith(profile.id + '|') || !t.original || !['charge', 'refund'].includes(t.type)) return;
      var key = content(t);
      if (!other.has(key)) other.set(key, []);
      other.get(key).push(marks(t));
      if (!t.bankRef) return;
      if (!named.has(charge(t))) named.set(charge(t), []);
      named.get(charge(t)).push({ currency: t.original.currency, marks: marks(t) });
    });
    var single = col.amount != null;
    function line(r, k) { return col[k] == null ? null : r[col[k]]; }
    function amountOf(r) { return single ? num(line(r, 'amount'), profile.decimal) : (num(line(r, 'debit'), profile.decimal) || -(num(line(r, 'credit'), profile.decimal) || 0)); }
    var sign = single ? csvSign(profile, rows.filter(function (r) { return csvDate(line(r, 'date'), profile.dateFormat); }).map(amountOf).filter(function (a) { return a != null; })) : null;
    var fresh = [];
    rows.forEach(function (r, i) {
      function g(k) { return line(r, k); }
      function hold(reason) { reasons.push({ line: i + skip + 1, reason: reason }); }
      var date = csvDate(g('date'), profile.dateFormat), posted = csvDate(g('posted'), profile.dateFormat) || date;
      var raw = amountOf(r);
      if (!date || raw == null || raw === 0) return hold('unreadable');
      if (sign === 'debit-negative' && raw > 0) return hold('income');
      var amt = sign === 'debit-negative' ? -raw : raw; // from here on: positive = charge, negative = refund
      var ref = maskCardNumbers(g('ref') || '');
      var key = [profile.id, date, g('merchant'), raw, ref].join('|');
      var card = (g('last4') || g('cardId') || '').trim();
      var digits = card.replace(/\D/g, '');
      if (/^pm_[a-z0-9_-]+$/i.test(card)) key += '|card:' + card;
      else if (digits.length >= 4) key += '|card:' + digits.slice(-4);
      var legacy = maskCardNumbers(key);
      key = profile.paymentMethodId ? legacy + '|pm:' + maskCardNumbers(profile.paymentMethodId) : legacy;
      // Two identical rows in one file are two real charges: the second, third... get an occurrence number in their key. Importing the same file again
      // finds every key and adds nothing; the first row keeps the key it always had.
      seen[key] = (seen[key] || 0) + 1;
      var suffix = seen[key] > 1 ? '|#' + seen[key] : '';
      key += suffix;
      var type = amt < 0 ? 'refund' : 'charge', cur = ((g('currency') || '').trim() || (profile.currency || '').trim() || 'VND').toUpperCase();
      // Before selected cards were part of the key, the record held the only card evidence.
      var old = profile.paymentMethodId && existing.get(legacy + suffix);
      var prior = existing.get(key) || (old && (!old.paymentMethodId || old.paymentMethodId === profile.paymentMethodId) && old);
      if (prior) {
        if (prior.original?.currency && prior.original.currency !== cur) hold('currency_mismatch');
        return;
      }
      var id = 'txn_' + date.replace(/-/g, '') + '_' + Math.abs(hash(key)).toString(36);
      var set = { type: type, txnAt: date, postedAt: posted, merchant: (g('merchant') || '').trim(), original: { amount: Math.abs(amt), currency: cur },
        chargedVND: cur === 'VND' ? Math.abs(amt) : null, paymentMethodId: profile.paymentMethodId || null, recon: 'unmatched', bankRef: ref || null, importKey: key };
      existing.set(key, set);
      fresh.push({ id: id, set: set, hold: hold, line: i + skip + 1 });
    });
    copySteps.forEach(function (same) {
      fresh = fresh.filter(function (x) { if (!takeCopy(x.set, same)) return true; x.hold('other_profile'); return false; });
    });
    fresh = fresh.filter(function (x) { if (!otherCurrency(x.set)) return true; x.hold('currency_mismatch'); return false; });
    fresh.forEach(function (x) {
      ops.push({ op: 'upsert', c: 'transactions', id: x.id, set: x.set, status: 'verified', ev: evId ? [evId] : [], note: 'import CSV ' + profile.id });
    });
    reasons.sort(function (a, b) { return a.line - b.line; });
    return { ops: ops, lines: fresh.map(function (x) { return x.line; }), skipped: reasons.map(function (x) { return x.line; }), skippedReasons: reasons, sign: sign };
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; } return h; }

  // ---------- JSON import ----------
  function importObject(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function wallosRows(data) { return Array.isArray(data) ? data : data && data.subscriptions; }
  function detectImportFormat(data) {
    if (importObject(data) && importObject(data.meta) && Object.hasOwn(data.meta, 'schemaVersion')) return 'stacktally';
    if (data && data.success === false) return null;
    var rows = wallosRows(data);
    if (!Array.isArray(rows)) return null;
    if (!rows.length) return Array.isArray(data) || data.success === true ? 'wallos' : null;
    return rows.some(function (r) {
      return importObject(r) && (Object.hasOwn(r, 'Name') && Object.hasOwn(r, 'Payment Cycle') ||
        Object.hasOwn(r, 'name') && Object.hasOwn(r, 'price') && (Object.hasOwn(r, 'cycle') || Object.hasOwn(r, 'next_payment')));
    }) ? 'wallos' : null;
  }
  function importResult() { return { ops: [], rows: [], newPlans: 0, alreadyHere: 0, needsRate: 0, skippedRows: 0, issues: [], conflicts: [], blocked: false }; }
  function importProblem(code, errors) { var e = new Error(code); e.code = code; e.errors = errors; throw e; }
  function importName(x) { return typeof x === 'string' ? x.trim().toLowerCase() : ''; }
  function importPlanRow(result, rec, state) {
    if (result.rows.length < 10) result.rows.push({ name: rec.name, price: rec.price, cycle: rec.cycle, termMonths: rec.termMonths, date: rec.nextRenewalAt, state: state });
  }
  function importMissingRates(db, records, ops) {
    // The default report currency depends on the records, including the ones about to be added.
    var view = Object.assign({}, db), added = new Map(), missing = new Map();
    (ops || []).forEach(function (op) {
      if (!added.has(op.c)) added.set(op.c, []);
      added.get(op.c).push(op.set);
    });
    added.forEach(function (rows, c) { view[c] = view[c].concat(rows); });
    var target = reportCurrencyOf(view);
    return records.filter(function (rec) {
      var from = rec.price && rec.price.currency;
      if (!from) return false;
      if (!missing.has(from)) missing.set(from, fxRate(db, from, target, null) == null);
      return missing.get(from);
    }).length;
  }

  function mergeOps(db, raw, replace) {
    if (detectImportFormat(raw) !== 'stacktally') importProblem('import_format');
    if (raw.meta.schemaVersion == null) importProblem('import_shape');
    var src = migrate(clone(raw));
    if (!Object.hasOwn(raw, 'subscriptions') || !importObject(src.settings) || !Number.isSafeInteger(src.meta.revision) || src.meta.revision < 0 ||
        src.meta.revision >= Number.MAX_SAFE_INTEGER - 1) importProblem('import_shape');
    var check;
    try { check = validate(src); } catch { importProblem('import_shape'); }
    if (!check.ok) importProblem('import_invalid', check.errors);
    var out = importResult(), current = index(db), groups = new Set(customGroupsOf(db).map(function (g) { return g.id; }));
    COLLECTIONS.forEach(function (c) {
      if (c === 'audit') return;
      src[c].forEach(function (r, i) {
        var old = current[c][r.id];
        if (replace) {
          if (c !== 'subscriptions') return;
          out.newPlans++;
          importPlanRow(out, r, 'new');
          return;
        }
        var set = Object.fromEntries(Object.entries(r).filter(function (kv) { return kv[0] !== 'id' && kv[0] !== '_meta'; }));
        if (old) {
          // Compare the record as it is in the file; the missing-group omission below applies to new records only.
          var oldFields = Object.fromEntries(Object.entries(old).filter(function (kv) { return kv[0] !== 'id' && kv[0] !== '_meta'; }));
          var fields = Array.from(new Set(Object.keys(set).concat(Object.keys(oldFields)))).filter(function (k) { return !same(set[k], oldFields[k]); }).sort();
          if (!same(r._meta, old._meta)) fields.push('_meta');
          if (fields.length) out.conflicts.push({ collection: c, id: r.id, fields: fields, dependents: 0 });
          if (c === 'subscriptions') { out.alreadyHere++; importPlanRow(out, r, 'existing'); }
          return;
        }
        if (c === 'subscriptions' && set.groupId != null && !groups.has(set.groupId)) {
          delete set.groupId;
          out.issues.push({ row: i + 1, field: 'groupId' });
        }
        out.ops.push({ op: 'upsert', c: c, id: r.id, set: set, importMeta: r._meta || null });
        if (c === 'subscriptions') {
          out.newPlans++;
          importPlanRow(out, r, 'new');
        }
      });
    });
    // An id that exists here with other content names a different thing. Adding records that point at it would
    // attach them to the wrong provider, account, email or card, so add-missing writes nothing until the file is fixed.
    // A record that differs only in its _meta (sources, capture date) is the same thing; it is reported and kept.
    if (!replace && out.conflicts.length) {
      // Count incoming records (not references) that point at each clashing id.
      var clash = new Map(out.conflicts.map(function (x) { return [x.collection + '\u0000' + x.id, x]; }));
      COLLECTIONS.forEach(function (c) {
        if (c === 'audit') return;
        src[c].forEach(function (r) {
          var seen = new Set();
          var hit = function (target, id) { var x = clash.get(target + '\u0000' + id); if (x && !seen.has(x)) { seen.add(x); x.dependents++; } };
          Object.entries(SPEC[c].refs || {}).forEach(function (kv) { if (r[kv[0]] != null) hit(kv[1], r[kv[0]]); });
          Object.entries(SPEC[c].arrays || {}).forEach(function (kv) { (Array.isArray(r[kv[0]]) ? r[kv[0]] : []).forEach(function (id) { hit(kv[1], id); }); });
          (r._meta && Array.isArray(r._meta.sources) ? r._meta.sources : []).forEach(function (id) { hit('evidence', id); });
        });
      });
    }
    // Custom groups live in settings, which add-missing keeps from here. A plan in the file that names a group id
    // defined differently here would land in the wrong group, so a differing group that incoming plans use is a conflict.
    if (!replace) {
      var here = new Map(customGroupsOf(db).map(function (g) { return [g.id, g]; }));
      customGroupsOf(src).forEach(function (g) {
        var mine = here.get(g.id);
        if (!mine || same(g, mine)) return;
        var users = src.subscriptions.filter(function (r) { return r.groupId === g.id; }).length;
        if (!users) return;
        var keys = Array.from(new Set(Object.keys(g).concat(Object.keys(mine)))).filter(function (k) { return !same(g[k], mine[k]); }).sort();
        out.conflicts.push({ collection: 'groups', id: g.id, fields: keys, dependents: users });
      });
    }
    if (!replace && out.conflicts.some(function (x) { return x.fields.some(function (k) { return k !== '_meta'; }); })) {
      out.blocked = true;
      out.ops = [];
      out.newPlans = 0;
      out.rows = out.rows.filter(function (row) { return row.state === 'existing'; });
    }
    out.needsRate = replace ? importMissingRates(src, src.subscriptions) :
      importMissingRates(db, out.ops.filter(function (op) { return op.c === 'subscriptions'; }).map(function (op) { return op.set; }), out.ops);
    out.records = replace ? COLLECTIONS.filter(function (c) { return c !== 'audit'; }).reduce(function (n, c) { return n + src[c].length; }, 0) : out.ops.length;
    if (replace) {
      delete src.settings.notifications;
      for (const source of src.settings.sources || []) source.on = false;
      out.replacement = src;
    }
    return out;
  }

  // The Wallos download combines a currency symbol and the amount. Ambiguous symbols (including bare $ and ¥) need a currency code.
  var WALLOS_CURRENCY = { '€': 'EUR', '£': 'GBP', '₫': 'VND', '₹': 'INR', '₩': 'KRW', '₽': 'RUB', '₺': 'TRY',
    'US$': 'USD', 'CA$': 'CAD', 'C$': 'CAD', 'AU$': 'AUD', 'A$': 'AUD', 'NZ$': 'NZD', 'HK$': 'HKD', 'R$': 'BRL', 'NT$': 'TWD' };
  var WALLOS_CATEGORIES = { software: 'saas', entertainment: 'other', streaming: 'other', utilities: 'bill',
    internet: 'bill', phone: 'bill', domains: 'domain', memberships: 'membership', loans: 'loan', 'artificial intelligence': 'ai' };
  function wallosPrice(raw, currency) {
    if (importObject(currency)) currency = currency.code;
    var cur = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
    var m = /^([^\d+.-]*?)\s*([+-]?\d+(?:\.\d+)?(?:e[+-]?\d+)?)\s*([^\d]*?)$/i.exec(String(raw == null ? '' : raw).trim());
    if (!m || !Number.isFinite(Number(m[2]))) return { field: 'price' };
    var label = (m[1] || m[3]).trim().toUpperCase();
    if (!CURRENCY_RE.test(cur)) cur = Object.hasOwn(WALLOS_CURRENCY, label) ? WALLOS_CURRENCY[label] : label;
    return CURRENCY_RE.test(cur) ? { price: { amount: Number(m[2]), currency: cur } } : { field: 'currency' };
  }
  function wallosCycle(cycle, frequency) {
    var key = importName(String(cycle == null ? '' : cycle)), n = frequency == null || frequency === '' ? 1 : Number(frequency);
    var every = /^every (\d+) (days|weeks|months|years)$/.exec(key);
    if (every) { key = every[2]; n = Number(every[1]); }
    if (!Number.isSafeInteger(n) || n < 1) return null;
    if (n === 1 && ['weekly', 'quarterly', 'yearly', 'monthly', 'one-time', 'lifetime'].includes(key)) return { cycle: key };
    if (n === 1 && ['2', 'week', 'weeks'].includes(key)) return { cycle: 'weekly' };
    var months = ['3', 'month', 'months', 'monthly'].includes(key) ? n : ['4', 'year', 'years', 'yearly'].includes(key) ? n * 12 : 0;
    if (!months || !Number.isSafeInteger(months)) return null;
    var standard = { 1: 'monthly', 3: 'quarterly', 12: 'yearly' };
    return standard[months] ? { cycle: standard[months] } : { cycle: 'term', termMonths: months };
  }
  function wallosToOps(db, data) {
    if (detectImportFormat(data) !== 'wallos') importProblem('import_format');
    var out = importResult(), providers = new Map(), cards = new Map(), existing = new Map(), uses = new Map(), plans = [];
    function previewRow(set, state) {
      var i = out.rows.length;
      importPlanRow(out, set, state);
      if (out.rows[i]) out.rows[i].status = set.status;
    }
    var ids = new Set(db.providers.concat(db.subscriptions).map(function (r) { return r.id; }));
    db.providers.forEach(function (p) { var k = importName(p.name); if (!providers.has(k)) providers.set(k, p.id); });
    db.paymentMethods.forEach(function (p) { var k = importName(p.label); cards.set(k, cards.has(k) ? null : p.id); });
    db.subscriptions.forEach(function (s) {
      var k = importName(s.name);
      if (providers.get(k) === s.providerId) existing.set(k, (existing.get(k) || 0) + 1);
    });
    function nextId(prefix, name) {
      var base = prefix + '_wallos_' + (hash(name) >>> 0).toString(36), id = base, i = 1;
      while (ids.has(id)) id = base + '_' + (++i);
      ids.add(id);
      return id;
    }
    wallosRows(data).forEach(function (r, i) {
      function skip(field) { out.issues.push({ row: i + 1, field: field }); }
      if (!importObject(r)) { out.skippedRows++; skip('name'); return; }
      var known = new Set();
      function get() {
        var keys = Array.from(arguments);
        keys.forEach(function (k) { known.add(k); });
        var k = keys.find(function (k) { return r[k] != null && r[k] !== ''; });
        return k === undefined ? undefined : r[k];
      }
      var name = get('Name', 'name'), key = importName(name);
      if (!key) { out.skippedRows++; skip('name'); return; }
      var occurrence = (uses.get(key) || 0) + 1;
      uses.set(key, occurrence);
      var set = { name: name.trim(), status: 'active' };
      var state = get('State', 'state'), active = get('Active', 'active'), inactive = get('inactive');
      var status = state ?? active ?? inactive, flag = importName(String(status));
      var negative = ['no', '0', 'false'], positive = ['yes', '1', 'true'];
      var paused = ['disabled', 'inactive', 'paused'], enabled = ['enabled', 'active'];
      // The inactive flag is true when a plan is paused; the active flag is the reverse.
      var inverse = state == null && active == null;
      if (paused.includes(flag) || (inverse ? positive : negative).includes(flag)) set.status = 'paused';
      else if (status !== undefined && !enabled.includes(flag) && !(inverse ? negative : positive).includes(flag)) {
        set.status = 'unknown'; skip('inactive');
      }
      var renewal = get('Renewal', 'auto_renew'), auto = importName(String(renewal));
      if (['automatic', '1', 'true'].includes(auto)) set.autoRenew = true;
      else if (['manual', '0', 'false'].includes(auto)) set.autoRenew = false;
      else if (renewal !== undefined) skip('auto_renew');
      var cycle = wallosCycle(get('Payment Cycle', 'cycle'), get('frequency'));
      if (cycle) Object.assign(set, cycle); else skip('cycle');
      var date = get('Next Payment', 'next_payment');
      if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && parseT(date) != null) set.nextRenewalAt = date;
      else if (date !== undefined) skip('next_payment');
      var price = wallosPrice(get('Price', 'price'), get('Currency', 'currency', 'currency_code'));
      if (price.price) set.price = price.price; else skip(price.field);
      var category = get('Category', 'category'), cat = importName(category);
      if (Object.hasOwn(WALLOS_CATEGORIES, cat)) cat = WALLOS_CATEGORIES[cat];
      if (cat && SPEC.subscriptions.enums.category.includes(cat)) set.category = cat;
      else if (category !== undefined) skip('category');
      var card = get('Payment Method', 'payment_method', 'paymentMethod'), paymentId = cards.get(importName(card));
      if (paymentId) set.paymentMethodId = paymentId;
      else if (card !== undefined) skip('payment_method');
      var notes = get('Notes', 'notes'), url = get('URL', 'url');
      if (typeof notes === 'string') set.notes = notes;
      else if (notes !== undefined) skip('notes');
      var link = safeUrl(url);
      if (link && /^https?:\/\//i.test(link)) set.billingUrl = link;
      else if (url !== undefined) skip('url');
      Object.keys(r).filter(function (k) { return !known.has(k) && r[k] != null && r[k] !== ''; }).forEach(skip);
      if (occurrence <= (existing.get(key) || 0)) { out.alreadyHere++; previewRow(set, 'existing'); return; }
      if (price.field === 'currency') out.needsRate++;
      if (!providers.has(key)) {
        var providerId = nextId('prov', key);
        providers.set(key, providerId);
        out.ops.push({ op: 'upsert', c: 'providers', id: providerId, set: { name: set.name, kind: 'other' } });
      }
      set.providerId = providers.get(key);
      out.ops.push({ op: 'upsert', c: 'subscriptions', id: nextId('sub', key), set: set });
      plans.push(set);
      out.newPlans++;
      previewRow(set, 'new');
    });
    out.needsRate += importMissingRates(db, plans, out.ops);
    out.records = out.ops.length;
    return out;
  }
  // Keep Wallos requests below the server limit. Providers precede the plans that reference them.
  function wallosBatches(ops) {
    var encoder = new TextEncoder(), parts = [], batch = [], bytes = 0;
    ops.forEach(function (op) {
      var size = encoder.encode(JSON.stringify(op)).length + 1;
      if (size > 4 * 1024 * 1024) importProblem('import_size');
      if (batch.length && (bytes + size > 1000000 || batch.length >= 2000)) { parts.push(batch); batch = []; bytes = 0; }
      batch.push(op); bytes += size;
    });
    if (batch.length) parts.push(batch);
    return parts;
  }

  // ---------- CSV export columns (one copy: the UI export and `stacktally export`) ----------
  // t(key) turns a header or label key (csv.*, l.<group>.<code>) into text in the caller's language; the core holds codes only.
  // view: ledger (rows from ledger()) | subscriptions | domains | accounts | websites (rows = records)
  function exportCols(db, view, t) {
    var ix = index(db), T = typeof t === 'function' ? t : function (k) { return k; };
    function lab(g, code) { if (code == null || code === '') return ''; var k = 'l.' + g + '.' + code, v = T(k); return v === k ? String(code) : v; }
    function nm(c, id) { var r = id && ix[c][id]; return r ? (r.name || r.label || r.address || r.handle || r.id) : ''; }
    function d(ms) { return ms == null ? '' : dayKey(ms); }
    function amt(m) { return m && m.amount != null ? m.amount : null; }
    var rc = reportCurrencyOf(db), CP = { cur: rc };
    function cur(m) { return m ? m.currency || rc : ''; }
    function rep(m, at) { return m ? convert(db, m, at == null ? null : at, rc).amount : null; }
    function ms(r) { return r._meta ? lab('meta', r._meta.status) : ''; }
    function dec(r) { return r.renewDecision ? T(r.renewDecision.value === 'keep' ? 'csv.keep' : 'csv.drop') + ' (' + r.renewDecision.for + ')' : ''; }
    var C = {
      ledger: [
        { h: T('csv.date'), v: function (p) { return d(p.at); } }, { h: T('csv.provider'), v: function (p) { return nm('providers', p.providerId); } },
        { h: T('csv.content'), v: function (p) { return p.label; } }, { h: T('csv.category'), v: function (p) { return lab('cat', p.category); } },
        { h: T('csv.scope'), v: function (p) { return lab('scope', p.scope); } }, { h: T('csv.website'), v: function (p) { return nm('websites', p.websiteId); } },
        { h: T('csv.project'), v: function (p) { return p.projectIds.map(function (x) { return nm('projects', x); }).join('; '); } },
        { h: T('csv.card'), v: function (p) { return nm('paymentMethods', p.paymentMethodId) + (p.pmFromPlan ? ' (' + T('csv.by_plan') + ')' : ''); } },
        { h: T('csv.original'), v: function (p) { return amt(p.original); } }, { h: T('csv.currency'), v: function (p) { return cur(p.original); } },
        { h: T('csv.amount', CP), v: function (p) { return p.amount; } }, { h: T('csv.amount_estimated', CP), v: function (p) { return p.estimated ? T('csv.yes') : ''; } },
        { h: T('csv.source'), v: function (p) { return T(p.fromInvoice ? 'csv.src_invoice' : 'csv.src_statement'); } },
        { h: T('csv.invoice_no'), v: function (p) { return p.fromInvoice ? p.src.number || '' : (p.src.invoiceId && ix.invoices[p.src.invoiceId] ? ix.invoices[p.src.invoiceId].number || '' : ''); } },
        { h: T('csv.recon'), v: function (p) { return lab('recon', p.recon); } }],
      subscriptions: [
        { h: T('csv.plan'), v: function (s) { return s.name; } }, { h: T('csv.provider'), v: function (s) { return nm('providers', s.providerId); } },
        { h: T('csv.account'), v: function (s) { var a = ix.accounts[s.accountId]; return a ? (a.loginEmailId && ix.emails[a.loginEmailId] ? ix.emails[a.loginEmailId].address : a.handle || a.id) : ''; } },
        { h: T('csv.category'), v: function (s) { return lab('cat', s.category); } }, { h: T('csv.status'), v: function (s) { return lab('sub', s.status); } },
        { h: T('csv.cycle'), v: function (s) { return s.cycle === 'term' ? T('csv.months', { n: s.termMonths }) : lab('cycle', s.cycle); } }, { h: T('csv.renewal'), v: function (s) { return s.nextRenewalAt ? String(s.nextRenewalAt).slice(0, 10) : ''; } },
        { h: T('csv.price'), v: function (s) { return amt(s.expectedRenewal || s.price); } }, { h: T('csv.currency'), v: function (s) { return cur(s.expectedRenewal || s.price); } },
        { h: T('csv.amount_month', CP), v: function (s) { var v = monthlyCost(db, s, rc).amount; return v ? roundTo(v, rc) : null; } },
        { h: T('csv.card'), v: function (s) { return nm('paymentMethods', s.paymentMethodId); } }, { h: T('csv.scope'), v: function (s) { return lab('scope', s.scope); } },
        { h: T('csv.decision'), v: dec }, { h: T('csv.data'), v: ms }],
      domains: [
        { h: T('csv.domain'), v: function (x) { return x.name; } }, { h: T('csv.registrar'), v: function (x) { return nm('providers', x.registrarId); } },
        { h: T('csv.account'), v: function (x) { return nm('accounts', x.registrarAccountId); } }, { h: T('csv.expires'), v: function (x) { return x.expiresAt ? String(x.expiresAt).slice(0, 10) : ''; } },
        { h: T('csv.autorenew'), v: function (x) { return lab('twoFA', x.autoRenew === true ? 'on' : x.autoRenew === false ? 'off' : 'unknown'); } }, { h: T('csv.autorenew_at'), v: function (x) { return x.autoRenewAt ? String(x.autoRenewAt).slice(0, 10) : ''; } },
        { h: T('csv.renew_price'), v: function (x) { return amt(x.renewalPrice); } }, { h: T('csv.currency'), v: function (x) { return cur(x.renewalPrice); } }, { h: T('csv.amount', CP), v: function (x) { return rep(x.renewalPrice); } },
        { h: T('csv.card'), v: function (x) { return nm('paymentMethods', x.paymentMethodId); } },
        { h: T('csv.website'), v: function (x) { var w = db.websites.find(function (w) { return w.domainId === x.id; }); return w ? w.name : ''; } },
        { h: T('csv.decision'), v: dec }, { h: T('csv.data'), v: ms }],
      accounts: [
        { h: T('csv.account'), v: function (a) { return a.handle || ''; } }, { h: T('csv.platform'), v: function (a) { return a.platform || nm('providers', a.providerId); } },
        { h: T('csv.login_email'), v: function (a) { return nm('emails', a.loginEmailId); } }, { h: T('csv.status'), v: function (a) { return lab('acct', a.status); } },
        { h: T('csv.twofa'), v: function (a) { return lab('twoFA', a.twoFA); } }, { h: T('csv.project'), v: function (a) { return (a.projectIds || []).map(function (x) { return nm('projects', x); }).join('; '); } },
        { h: T('csv.page'), v: function (a) { return a.profileUrl || ''; } }, { h: T('csv.data'), v: ms }],
      websites: [
        { h: T('csv.website'), v: function (w) { return w.name; } }, { h: T('csv.domain'), v: function (w) { return nm('domains', w.domainId); } },
        { h: T('csv.hosting'), v: function (w) { return nm('hostings', w.hostingId); } }, { h: T('csv.cms'), v: function (w) { return w.cms || ''; } },
        { h: T('csv.project'), v: function (w) { return nm('projects', w.projectId); } }, { h: T('csv.status'), v: function (w) { return lab('proj', w.status); } }]
    };
    return C[view] || null;
  }

  // ---------- calendar export (RFC 5545) ----------
  // One VCALENDAR as text: every live plan and every domain with a date is one all-day event that repeats with its cycle. Only plan or domain name,
  // provider, amount and date go in; no account, email or card data. opts: { version, nowMs, locale, t } where t(key, params) gives the event
  // wording (keys ics.renews, ics.trial_ends, ics.trial_then, ics.per_<cycle>, ics.ends, ics.domain_renews, ics.domain_expires; English when t is missing or does not know a key).
  var ICS_EN = { 'ics.renews': '{name} renews', 'ics.trial_ends': '{name} trial ends', 'ics.ends': '{name} ends', 'ics.domain_renews': '{name} renews', 'ics.domain_expires': '{name} expires', 'ics.trial_then': '{name} trial ends · then {amount}', 'ics.per_weekly': '/wk', 'ics.per_monthly': '/mo', 'ics.per_quarterly': '/qtr', 'ics.per_yearly': '/yr' };
  function icsEscape(s) { return String(s == null ? '' : s).replace(/\r\n|\r|\n/g, '\n').replace(/[\\;,]/g, function (c) { return '\\' + c; }).replace(/\n/g, '\\n'); }
  // Fold a content line at 75 octets (UTF-8), never inside a character; each continuation line starts with one space.
  function icsFold(line) {
    var out = [], cur = '', bytes = 0, limit = 75;
    Array.from(line).forEach(function (ch) {
      var n = ch.codePointAt(0) < 0x80 ? 1 : ch.codePointAt(0) < 0x800 ? 2 : ch.codePointAt(0) < 0x10000 ? 3 : 4;
      if (bytes + n > limit) { out.push(cur); cur = ' '; bytes = 1; limit = 75; }
      cur += ch; bytes += n;
    });
    out.push(cur);
    return out.join('\r\n');
  }
  // FNV-1a over UTF-8 gives the same opaque calendar identifier in Node and the browser.
  function calendarUid(id) {
    var value = 0xcbf29ce484222325n;
    for (var byte of new TextEncoder().encode(id)) value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n);
    return value.toString(16).padStart(16, '0') + '@stacktally';
  }
  function toICS(db, opts) {
    opts = opts || {};
    var ix = index(db), rc = reportCurrencyOf(db), nowMs = opts.nowMs == null ? Date.now() : opts.nowMs, T = typeof opts.t === 'function' ? opts.t : null;
    function say(key, name, extra) { var p = Object.assign({ name: name }, extra), v = T ? T(key, p) : key, out = (v && v !== key ? v : ICS_EN[key]).replace('{name}', name); Object.keys(extra || {}).forEach(function (k) { out = out.replace('{' + k + '}', extra[k]); }); return out; }
    function z(n) { return (n < 10 ? '0' : '') + n; }
    function ymd(ms) { return dayKey(ms).replace(/-/g, ''); }
    function nextDay(ms) { var p = vn(ms); return ymd(fromVN(p.y, p.m, p.d + 1)); }
    function clean(s) { return String(s == null ? '' : s).replace(/\S+@\S+\.\S+/g, '').replace(/(?:\bcard[\s:#-]*|[•*x]+[\s-]*)\d{3,4}(?!\d)/gi, '…').replace(/[ \t]+/g, ' ').trim(); }
    var u = new Date(nowMs), stamp = u.getUTCFullYear() + z(u.getUTCMonth() + 1) + z(u.getUTCDate()) + 'T' + z(u.getUTCHours()) + z(u.getUTCMinutes()) + z(u.getUTCSeconds()) + 'Z';
    var days = (db.settings && Array.isArray(db.settings.alertDays) ? db.settings.alertDays : [7, 14, 30]).filter(function (x) { return typeof x === 'number' && x > 0 && Math.floor(x) === x; });
    var out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VINCLAIR//stacktally ' + (opts.version || '') + '//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:stacktally'];
    function amountText(m, varies) {
      if (!m || typeof m.amount !== 'number' || isNaN(m.amount)) return '';
      return (varies ? '~' : '') + formatMoney(m.amount, m.currency || rc, { locale: opts.locale || 'en-US' });
    }
    // RRULE for a cycle, from the first date. Days 29-31 follow addCycle: the last day of a shorter month.
    function rrule(cycle, startMs, untilMs, anchorDay) {
      var p = vn(startMs), r;
      if (anchorDay) p.d = anchorDay;
      if (cycle === 'weekly') r = 'FREQ=WEEKLY';
      else if (cycle === 'monthly' || cycle === 'quarterly') {
        r = 'FREQ=MONTHLY' + (cycle === 'quarterly' ? ';INTERVAL=3' : '');
        if (p.d >= 29) r += ';BYMONTHDAY=' + Array.from({ length: p.d - 27 }, function (_, i) { return 28 + i; }).join(',') + ';BYSETPOS=-1';
      } else if (cycle === 'yearly') {
        r = 'FREQ=YEARLY';
        if (p.m === 2 && p.d === 29) r += ';BYMONTH=2;BYMONTHDAY=28,29;BYSETPOS=-1';
      } else return '';
      if (untilMs != null) { var lastDay = untilMs - DAY; r += ';UNTIL=' + ymd(lastDay); }
      return 'RRULE:' + r;
    }
    function event(id, startMs, summary, descr, rule, alarmDays, alarmText, weekly) {
      var ds = alarmDays.filter(function (n) { return !weekly || n < 7; });
      if (weekly && !ds.length && alarmDays.length) ds = [1];
      out.push('BEGIN:VEVENT', 'UID:' + calendarUid(id), 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + ymd(startMs), 'DTEND;VALUE=DATE:' + nextDay(startMs));
      if (rule) out.push(rule);
      out.push('SUMMARY:' + icsEscape(summary));
      if (descr) out.push('DESCRIPTION:' + icsEscape(descr));
      out.push('TRANSP:TRANSPARENT');
      ds.forEach(function (n) {
        // fires at 09:00 local time, n days before the date
        out.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(alarmText), 'TRIGGER:' + (n > 0 ? '-P' + (n - 1) + 'DT15H' : 'PT9H'), 'END:VALARM');
      });
      out.push('END:VEVENT');
    }
    function provName(id) { var p = id && ix.providers[id]; return p ? clean(p.name) : ''; }
    db.subscriptions.forEach(function (s) {
      var name = clean(planTitle(db, s, ix)), money = s.expectedRenewal || s.price || null, amt = amountText(money, s.priceVaries === true), prov = provName(s.providerId);
      if (!name || ['active', 'trial', 'canceling'].indexOf(s.status) < 0) return;
      var next = parseT(s.nextRenewalAt), stop = parseT(s.cancelsAt), descr = prov;
      if (s.status === 'canceling') {
        var end = stop != null ? stop : next;
        if (end != null) event(s.id, end, say('ics.ends', name), descr, '', days, name, false);
        return;
      }
      // a trial is one event on the day the trial ends (not the plan's next charge), with the price after it when someone has said what it is
      if (s.status === 'trial' && parseT(s.trialEndsAt) != null) {
        var after = histMoney(s.expectedRenewal || s.price), per = after && ICS_EN['ics.per_' + s.cycle] ? say('ics.per_' + s.cycle, name) : '', at0 = amountText(after, s.priceVaries === true);
        var ttl = at0 ? say('ics.trial_then', name, { amount: at0 + per }) : say('ics.trial_ends', name);
        event(s.id, parseT(s.trialEndsAt), ttl, descr, '', days, ttl, false);
        return;
      }
      if (next == null || (stop != null && dayKey(next) >= dayKey(stop))) return;
      var weekly = s.cycle === 'weekly', rule = s.cycle === 'term' ? '' : rrule(s.cycle, next, stop, billingDay(s));
      var title = say(s.status === 'trial' ? 'ics.trial_ends' : 'ics.renews', name) + (amt ? ' · ' + amt : '');
      event(s.id, next, title, descr, rule, days, title, weekly);
    });
    db.domains.forEach(function (d) {
      var name = clean(d.name);
      if (!name || ['expired', 'closed'].indexOf(d.status) >= 0 || billedByPlan(ix, d)) return;
      var auto = d.autoRenew === true, at = auto && parseT(d.autoRenewAt) != null ? parseT(d.autoRenewAt) : parseT(d.expiresAt);
      if (at == null) return;
      var amt = auto ? amountText(d.renewalPrice, false) : '', title = say(auto ? 'ics.domain_renews' : 'ics.domain_expires', name) + (amt ? ' · ' + amt : '');
      event(d.id, at, title, provName(d.registrarId), auto ? rrule('yearly', at, null) : '', days, title, false);
    });
    out.push('END:VCALENDAR');
    return out.map(icsFold).join('\r\n') + '\r\n';
  }

  // ---------- savings hints ----------
  // kind: closed_projects | no_website | price_up | unknown_status. Each item: {kind, sub|domain, params?, monthly} (monthly in the report currency); the UI writes the sentence from kind + params.
  function savingsHints(db) {
    var ix = index(db), out = [], hasWeb = {}, last = {}, cur = reportCurrencyOf(db);
    db.websites.forEach(function (w) { if (w.domainId && w.status !== 'closed') hasWeb[w.domainId] = 1; });
    // last amount actually paid per plan / per domain, in the original currency
    paidItems(db).forEach(function (p) {
      if (!p.original || p.original.amount == null || p.at == null || p.src.type === 'refund') return;
      [p.subscriptionId && 'sub:' + p.subscriptionId, p.domainId && 'dom:' + p.domainId].forEach(function (k) { if (k && (!last[k] || last[k].at < p.at)) last[k] = { at: p.at, money: p.original }; });
    });
    function priceUp(k, next) { var l = last[k]; return l && next && next.amount && l.money.currency === next.currency && l.money.amount > 0 && next.amount >= l.money.amount * 1.2 ? l : null; }
    db.subscriptions.forEach(function (s) {
      var live = ['active', 'trial'].indexOf(s.status) >= 0, mv = monthlyCost(db, s, cur).amount;
      var ps = (s.projectIds || []).map(function (p) { return ix.projects[p]; }).filter(Boolean);
      if (live && ps.length && ps.every(function (p) { return p.status === 'paused' || p.status === 'closed'; })) out.push({ kind: 'closed_projects', sub: s, monthly: mv });
      var l = live && priceUp('sub:' + s.id, s.expectedRenewal || s.price);
      if (l) out.push({ kind: 'price_up', sub: s, params: { next: s.expectedRenewal || s.price, last: l.money }, monthly: mv });
      if (s.status === 'unknown' && (s.expectedRenewal || s.price)) out.push({ kind: 'unknown_status', sub: s, params: { next: s.expectedRenewal || s.price }, monthly: mv });
    });
    db.domains.forEach(function (d) {
      if (d.status !== 'active' || d.autoRenew === false) return;
      var v = d.renewalPrice ? convert(db, d.renewalPrice, null, cur).amount : null;
      if (!hasWeb[d.id] && !d.projectId) out.push({ kind: 'no_website', domain: d, monthly: v ? v / 12 : null });
      var l = priceUp('dom:' + d.id, d.renewalPrice);
      if (l) out.push({ kind: 'price_up', domain: d, params: { next: d.renewalPrice, last: l.money }, monthly: v ? v / 12 : null });
    });
    return out;
  }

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
      var item = { c: c, rec: rec, at: e.at, when: when, money: e.money, amount: e.amount, autoRenew: auto, decision: dec };
      if (!dec) pending.push(item);
      else if (dec === 'drop' && auto) todos.push(Object.assign({ todo: 'turn_off' }, item));
      else if (dec === 'keep' && !auto) todos.push(Object.assign({ todo: 'renew_manually' }, item));
    });
    return { pending: pending, todos: todos };
  }

  // ---------- price history and price rises ----------
  // The history of a plan's price is read from what is already stored, nothing new is kept: the audit log (every change of price or
  // expectedRenewal, with the value before it), invoices linked to the plan, and bank charges linked to the plan. Points are
  // { at (ms), amount, currency, source: 'audit' | 'invoice' | 'charge' | 'plan', ref }, oldest first; a point that repeats the price before it is dropped.
  // A domain has the same history from the audit log of its renewalPrice only (a registration or transfer charge is not the renewal price).
  var PRICE_RISE_DAYS = 60;
  function histMoney(m) { return m && typeof m === 'object' && typeof m.amount === 'number' && isFinite(m.amount) && m.amount > 0 && typeof m.currency === 'string' && CURRENCY_RE.test(m.currency) ? { amount: m.amount, currency: m.currency } : null; }
  function priceHistory(db, id) {
    var isDom = false, s = (db.subscriptions || []).find(function (x) { return x.id === id; }), pts = [], touched = [];
    if (!s) { s = (db.domains || []).find(function (x) { return x.id === id; }); isDom = true; }
    if (!s) return [];
    function add(at, m, source, ref) { if (at != null && m) pts.push({ at: at, amount: m.amount, currency: m.currency, source: source, ref: ref || null, n: pts.length }); }
    var PF = isDom ? ['renewalPrice'] : ['price', 'expectedRenewal'], entity = isDom ? 'domains' : 'subscriptions';
    function moneyOf(st) { return histMoney(st.expectedRenewal || st.price || st.renewalPrice); }
    (db.audit || []).forEach(function (e) {
      if (e.entity !== entity || e.ref !== id || (e.op !== 'create' && e.op !== 'update') || parseT(e.at) == null) return;
      var a = e.after && typeof e.after === 'object' ? e.after : {};
      if (PF.some(function (f) { return f in a; })) touched.push(e);
    });
    // An entry stores only the fields it changed, so the state after each change is found by walking back from the record as it is now.
    var cur = {}, after = [], before = [];
    PF.forEach(function (f) { cur[f] = s[f]; });
    for (var i = touched.length - 1; i >= 0; i--) {
      var bf = touched[i].before && typeof touched[i].before === 'object' ? touched[i].before : {};
      after[i] = clone(cur);
      PF.forEach(function (f) { if (f in bf) cur[f] = bf[f]; else if (f in (touched[i].after || {})) cur[f] = null; });
      before[i] = clone(cur);
    }
    touched.forEach(function (e, k) {
      var at = parseT(e.at);
      if (k === 0) { // what stood before the first change is the oldest point we know (dated by when the record was first captured)
        var cap = s._meta ? parseT(s._meta.capturedAt) : null;
        add(cap != null && cap < at ? cap : at, moneyOf(before[0]), 'audit', e.id);
      }
      add(at, moneyOf(after[k]), 'audit', e.id);
    });
    var covered = {};
    if (!isDom) {
      db.transactions.forEach(function (t) {
        if (t.invoiceId) covered[t.invoiceId] = 1;
        if (t.subscriptionId === id && t.type === 'charge' && t.markedPaid !== true) add(txnTime(t), histMoney(t.original), 'charge', t.id);
      });
      db.invoices.forEach(function (iv) {
        if (iv.subscriptionId !== id || iv.transactionId || covered[iv.id] || ['failed', 'refunded', 'void'].indexOf(iv.status) >= 0) return;
        add(parseT(iv.date), histMoney(iv.total), 'invoice', iv.id);
      });
    }
    // no audit entry ever touched the price (data that came in another way): the price on the record today is the newest point
    if (!touched.length) {
      var m = moneyOf(s), f = s._meta && s._meta.fields && (s._meta.fields.expectedRenewal || s._meta.fields.price || s._meta.fields.renewalPrice);
      add(f && parseT(f.at) != null ? parseT(f.at) : s._meta ? (parseT(s._meta.verifiedAt) != null ? parseT(s._meta.verifiedAt) : parseT(s._meta.capturedAt)) : null, m, 'plan', s.id);
    }
    pts.sort(function (x, y) { return x.at - y.at || x.n - y.n; });
    var out = [];
    pts.forEach(function (p) {
      var last = out[out.length - 1];
      if (last && last.amount === p.amount && last.currency === p.currency) return;
      out.push({ at: p.at, amount: p.amount, currency: p.currency, source: p.source, ref: p.ref });
    });
    return out;
  }
  // Live plans (active, trial) and active domains (not paid through a plan) whose newest price is higher than the one before it, in the same currency
  // (a change of currency is not a rise), dated within the last `days` days (default 60). Newest first:
  // { c: 'subscriptions' | 'domains', rec, sub (plans) | domain (domains), old, new, percent, at, source }.
  // A rise the owner dismissed ("Got it": record.priceRiseSeenAt on or after the date of the rise) is left out unless `all` is true; a newer rise shows again.
  function priceRises(db, nowMs, days, all) {
    var out = [], from = (nowMs == null ? Date.now() : nowMs) - (days == null ? PRICE_RISE_DAYS : days) * DAY, ix = index(db);
    function check(c, rec) {
      var h = priceHistory(db, rec.id), b = h[h.length - 1], a = h[h.length - 2];
      if (!a || a.currency !== b.currency || !(b.amount > a.amount) || b.at < from) return;
      var seen = parseT(rec.priceRiseSeenAt); if (!all && seen != null && b.at - seen < 60000) return;
      var item = { c: c, rec: rec, old: { amount: a.amount, currency: a.currency }, new: { amount: b.amount, currency: b.currency }, percent: Math.round((b.amount / a.amount - 1) * 1000) / 10, at: b.at, source: b.source };
      item[c === 'domains' ? 'domain' : 'sub'] = rec; out.push(item);
    }
    db.subscriptions.forEach(function (s) { if (['active', 'trial'].indexOf(s.status) >= 0) check('subscriptions', s); });
    (db.domains || []).forEach(function (d) { if (d.status === 'active' && !billedByPlan(ix, d)) check('domains', d); });
    return out.sort(function (x, y) { return y.at - x.at; });
  }
  // "Got it" on a price rise: stores the date of the rise on the record (priceRiseSeenAt) so it stops showing; a later rise shows again.
  // Builds ops, writes nothing. opts: { nowMs, ev, note }. Returns { ok:true, ops, rise } or { ok:false, error: 'no_rise' }.
  function priceRiseSeenOps(db, c, id, opts) {
    opts = opts || {};
    var r = priceRises(db, opts.nowMs, Infinity, true).filter(function (x) { return x.c === c && x.rec.id === id; })[0];
    if (!r) return { ok: false, error: 'no_rise' };
    return { ok: true, rise: r, ops: [{ op: 'upsert', c: c, id: id, set: { priceRiseSeenAt: isoVN(r.at) }, ev: opts.ev, note: opts.note }] };
  }

  // ---------- charged after cancel ----------
  // A plan that is canceled (or canceling, once its end date has passed) and a bank charge after that date. The cancel date is cancelsAt; a canceled plan with no
  // cancelsAt uses the day the status was last recorded as canceled in the audit log; with neither it is unknown and nothing is flagged (never guessed).
  // A charge counts when it is a bank charge (not a "Paid" entry) dated more than 2 days after that date: either linked to the plan, or still unlinked but
  // matchCandidates puts that plan first with a score of at least CANCEL_SUGGEST_SCORE and the merchant words agree. A refunded or disputed charge is left out.
  // Returns { sub, txn, at, money, amount, cancelAt, matched, score }, newest first; `days` (default 90) is how far back a charge is looked at.
  var CANCEL_GRACE_DAYS = 2, CANCEL_SUGGEST_SCORE = 70, CANCEL_LOOKBACK_DAYS = 90;
  function cancelDateOf(db, s) {
    var c = parseT(s.cancelsAt); if (c != null) return c;
    if (s.status !== 'canceled') return null;
    var at = null;
    (db.audit || []).forEach(function (e) { if (e.entity === 'subscriptions' && e.ref === s.id && (e.op === 'create' || e.op === 'update') && e.after && e.after.status === 'canceled' && parseT(e.at) != null) at = parseT(e.at); });
    return at;
  }
  function chargedAfterCancel(db, nowMs, days) {
    nowMs = nowMs == null ? Date.now() : nowMs;
    var from = nowMs - (days == null ? CANCEL_LOOKBACK_DAYS : days) * DAY, out = [], gone = {}, refunded = {}, prep = null;
    db.subscriptions.forEach(function (s) { if (s.status === 'canceled' || s.status === 'canceling') { var d = cancelDateOf(db, s); if (d != null) gone[s.id] = d; } });
    if (!Object.keys(gone).length) return out;
    db.transactions.forEach(function (t) { if (t.type === 'refund' && t.refundOf) refunded[t.refundOf] = 1; });
    db.transactions.forEach(function (t) {
      if (t.type !== 'charge' || t.markedPaid === true || ['refunded', 'disputed'].indexOf(t.recon) >= 0 || refunded[t.id]) return;
      var at = txnTime(t); if (at == null || at < from || at > nowMs) return;
      var sub = null, score = null;
      if (t.subscriptionId) { if (gone[t.subscriptionId] == null) return; sub = t.subscriptionId; }
      else {
        if (['unmatched', 'possible', 'amount_mismatch', undefined, null].indexOf(t.recon) < 0) return;
        prep = prep || matchPrep(db);
        var top = matchCandidates(db, t, prep)[0];
        if (!top || gone[top.sub.id] == null || top.score < CANCEL_SUGGEST_SCORE || top.why.indexOf('merchant') < 0) return;
        sub = top.sub.id; score = top.score;
      }
      if (at <= gone[sub] + CANCEL_GRACE_DAYS * DAY) return;
      var m = t.original && typeof t.original.amount === 'number' ? t.original : t.chargedVND != null ? { amount: t.chargedVND, currency: 'VND' } : null;
      out.push({ sub: db.subscriptions.filter(function (x) { return x.id === sub; })[0], txn: t, at: at, money: m, amount: txnAmount(db, t).amount, cancelAt: gone[sub], matched: score == null, score: score });
    });
    return out.sort(function (x, y) { return y.at - x.at; });
  }

  // ---------- forgotten recurring charges ----------
  // Bank charges that no plan owns (no plan, domain or invoice link, not a "Paid" entry, still unmatched) and that repeat like a subscription: the same merchant,
  // at least 3 times, spaced like a week (5-9 days), a month (27-34) or a year (350-380) all the way through, with amounts within 15% of the median, and the
  // last one recent (within about two cycles). A merchant that an existing plan already explains (matchCandidates agrees on the merchant) or one the owner
  // dismissed (settings.notSubscriptions) is left out. Never creates anything. Returns, newest charge first:
  // { key, merchant, n, cycle, money: { amount, currency } (the latest charge), amount (report currency, median), paymentMethodId, providerId, last (ms), next (ms), txnIds }.
  var SUSPECT_CYCLES = [{ cycle: 'weekly', lo: 5, hi: 9, typical: 7 }, { cycle: 'monthly', lo: 27, hi: 34, typical: 30 }, { cycle: 'yearly', lo: 350, hi: 380, typical: 365 }];
  function merchantKey(m) { return tokensOf(m).filter(function (w) { return !/\d/.test(w); }).slice(0, 2).join(' '); }
  function merchantName(m) { var x = String(m || '').replace(/\s+/g, ' ').trim(); return x && x === x.toUpperCase() ? x.toLowerCase().replace(/(^|[ *\-\/])([a-z])/g, function (_, p, c) { return p + c.toUpperCase(); }) : x; }
  function recurringSuspects(db, nowMs) {
    nowMs = nowMs == null ? Date.now() : nowMs;
    var skip = {}, groups = {}, order = [], out = [], cur = reportCurrencyOf(db), prep = null;
    ((db.settings || {}).notSubscriptions || []).forEach(function (k) { skip[k] = 1; });
    db.transactions.forEach(function (t) {
      if (t.type !== 'charge' || t.subscriptionId || t.domainId || t.invoiceId || t.markedPaid === true || ['unmatched', 'possible', 'amount_mismatch', undefined, null].indexOf(t.recon) < 0) return;
      var k = merchantKey(t.merchant); if (!k || skip[k] || txnTime(t) == null) return;
      if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(t);
    });
    order.forEach(function (k) {
      var g = groups[k].slice().sort(function (x, y) { return txnTime(x) - txnTime(y); }); if (g.length < 3) return;
      var gaps = [], i;
      for (i = 1; i < g.length; i++) gaps.push((txnTime(g[i]) - txnTime(g[i - 1])) / DAY);
      var med = gaps.slice().sort(function (x, y) { return x - y; })[Math.floor(gaps.length / 2)];
      var cy = SUSPECT_CYCLES.filter(function (c) { return med >= c.lo && med <= c.hi; })[0];
      if (!cy || !gaps.every(function (x) { return x >= cy.lo && x <= cy.hi; })) return;
      var vals = g.map(function (t) { return txnAmountTo(db, t, cur).amount; });
      if (vals.some(function (v) { return v == null || !(v > 0); })) return;
      var mv = vals.slice().sort(function (x, y) { return x - y; })[Math.floor(vals.length / 2)];
      if (!vals.every(function (v) { return Math.abs(v - mv) <= mv * 0.15; })) return;
      var lastT = g[g.length - 1], last = txnTime(lastT); if (nowMs - last > cy.typical * 2.2 * DAY || last > nowMs + DAY) return;
      prep = prep || matchPrep(db);
      if (g.some(function (t) { var c = matchCandidates(db, t, prep)[0]; return c && c.why.indexOf('merchant') >= 0; })) return;
      var money = lastT.original && typeof lastT.original.amount === 'number' ? { amount: lastT.original.amount, currency: lastT.original.currency } : lastT.chargedVND != null ? { amount: lastT.chargedVND, currency: 'VND' } : null;
      var tok = tokensOf(lastT.merchant)[0], prov = (db.providers || []).filter(function (p) { return tok && tokensOf(p.name)[0] === tok; })[0];
      var pm = g.slice().reverse().filter(function (t) { return t.paymentMethodId; })[0];
      out.push({ key: k, merchant: merchantName(lastT.merchant), n: g.length, cycle: cy.cycle, money: money, amount: Math.round(mv * 100) / 100, paymentMethodId: pm ? pm.paymentMethodId : null, providerId: prov ? prov.id : null, last: last, next: addCycle(last, cy.cycle, 1), txnIds: g.map(function (t) { return t.id; }) });
    });
    return out.sort(function (x, y) { return y.last - x.last; });
  }
  // "Not a subscription": remembers the merchant key so it is not offered again. Builds ops. A key already listed gives no ops.
  function notSubscriptionOps(db, key, opts) {
    var list = ((db.settings || {}).notSubscriptions || []).slice();
    if (!key || list.indexOf(key) >= 0) return [];
    return [{ op: 'setting', key: 'notSubscriptions', value: list.concat([key]), note: opts && opts.note }];
  }

  // ---------- trials ----------
  // A plan with status `trial` and a `trialEndsAt` date has one event "trial_ends" on that day: { kind, sub, at, money: null, after, afterAmount, late, decision }.
  // `after` is the price charged once the trial is over (expectedRenewal, else price) and stays null when nobody has said what it is or it is 0: never guessed.
  // It has no `money`, so it is never added to a charge total (the plan's own charge event carries the money). late = the date has passed and the plan is still a trial.
  // decision = 'keep' | 'drop' when renewDecision was set for that day, 'cancel' when cancelsAt is on or before it.
  function trialEvents(db, fromMs, toMs, nowMs) {
    var out = [], p0 = vn(nowMs), dayStart = fromVN(p0.y, p0.m, p0.d), cur = reportCurrencyOf(db);
    db.subscriptions.forEach(function (s) {
      if (s.status !== 'trial') return;
      var at = parseT(s.trialEndsAt); if (at == null) return;
      var late = at < dayStart; if (!late && at >= toMs) return;
      var m = histMoney(s.expectedRenewal || s.price), v = m ? convert(db, m, null, cur) : null, stop = parseT(s.cancelsAt);
      var dec = stop != null && stop <= at ? 'cancel' : s.renewDecision && s.renewDecision.for === dayKey(at) ? s.renewDecision.value : null;
      out.push({ kind: 'trial_ends', sub: s, at: at, money: null, after: m, afterAmount: v ? v.amount : null, late: late, decision: dec });
    });
    return out;
  }

  // Anchor a claim to the first high reading in this cycle. The reset clock may drift a little from one reading to the next: each reading is
  // compared with the one after it, so small steps never add up to a new cycle.
  // Without a reset time, the next below-threshold reading ends the run.
  function usageLimitCycle(db, accountId, w, observedAt, live) {
    var reset = parseT(w.resetsAt), cycle = reset ?? observedAt, below = -Infinity;
    var highs = [], samples = [];
    db.usageObs.concat(live).forEach(function (o) {
      if (o.accountId !== accountId || !programObs(o) || o._meta?.status === 'superseded') return;
      var sample = o.windows?.find(function (v) { return v.key === w.key; });
      if (!sample) return;
      var at = parseT(o.observedAt), end = parseT(sample.resetsAt);
      if (reset == null) {
        if (end != null || usageLevel(db.settings, sample.value) !== 'limit') below = Math.max(below, at);
        else highs.push(at);
      } else if (end != null && at < observedAt) samples.push({ at, end, high: usageLevel(db.settings, sample.value) === 'limit' });
    });
    var next = reset;
    samples.sort(function (a, b) { return b.at - a.at; }).every(function (x) {
      if (Math.abs(x.end - next) > 120000) return false;
      next = x.end;
      if (x.high) cycle = x.end;
      return true;
    });
    highs.forEach(function (at) { if (at > below) cycle = Math.min(cycle, at); });
    return cycle;
  }

  // Keep identifiers in the local claim key. Only the four payload fields may leave the machine.
  function dueReminders(db, tm, live = []) {
    var days = (Array.isArray(db.settings.alertDays) ? db.settings.alertDays : [7, 14, 30])
      .filter(function (d) { return Number.isFinite(d) && d > 0; }).sort(function (a, b) { return a - b; });
    var win = days[days.length - 1] || 7, out = [];
    renewals(db, tm, tm + win * DAY).forEach(function (e) {
      var trial = e.kind === 'trial_ends';
      if (trial ? e.late || e.decision : !['charge', 'domain_autorenew'].includes(e.kind)) return;
      var rec = e.sub || e.domain, threshold = days.find(function (d) { return d >= Math.ceil((e.at - tm) / DAY); }) || win;
      // Free-form plan and domain names sometimes contain account addresses or payment identifiers.
      var name = String(e.sub ? planTitle(db, e.sub) : rec.name || '').replace(/\S*@\S*|\S*\d{4,}\S*|https?:\/\/\S+/gi, '').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/^[\s\u00b7]+|[\s\u00b7]+$/g, '').slice(0, 80);
      out.push({ key: (trial ? 'trial:' : 'renew:') + rec.id + ':' + e.at + ':' + threshold,
        kind: e.kind, name: name || 'StackTally', at: e.at, money: trial ? e.after : e.money,
        estimate: e.estimated && e.amount != null ? { amount: e.amount, currency: reportCurrencyOf(db) } : null });
    });
    usageAccounts(db, live).forEach(function (a) {
      var seen = new Set();
      usageHistory(db, a.id, live).activeWindows().forEach(function ({ w, o, at }) {
        var reset = parseT(w.resetsAt), event;
        // A window shorter than a week resets often: worth a word only when it had run out.
        if (reset != null && reset <= tm) event = (windowMinutes(w) || 0) < 10080 && usageLevel(db.settings, w.value) !== 'limit' ? null : { key: 'reset:' + a.id + ':' + reset, kind: 'reset', at: reset };
        else if (programObs(o) && usageLevel(db.settings, w.value) === 'limit') {
          var cycle = usageLimitCycle(db, a.id, w, at, live);
          event = { key: 'usage_limit:' + a.id + ':' + cycle, kind: 'usage_limit', at: reset ?? cycle, pct: db.settings.usageReadyMaxPct ?? 90 };
        }
        if (event && !seen.has(event.key)) { seen.add(event.key); out.push(event); }
      });
    });
    return out;
  }
  function reminderPayload(e, t, locale) {
    var date = dayKey(e.at), trial = e.kind === 'trial_ends', reset = e.kind === 'reset';
    if (reset || e.kind === 'usage_limit') {
      return { title: reset ? t('rem.reset') : t('rem.usage_limit', { pct: e.pct }),
        body: reset ? isoVN(e.at).slice(0, 16).replace('T', ' ') : '', at: new Date(e.at).toISOString(), kind: e.kind };
    }
    function price(m) { return formatMoney(m.amount, m.currency, { locale: locale }); }
    var title = t(trial ? 'notify.trial_ends' : 'notify.renews', { name: e.name, date: date });
    var body = trial ? (e.money ? t('notify.trial_after', { price: price(e.money) }) : t('notify.trial_no_price')) :
      (e.money ? price(e.money) : '') + (e.estimate ? ' ≈ ' + price(e.estimate) : '');
    return { title: title, body: body, at: new Date(e.at).toISOString(), kind: e.kind };
  }
  function exampleReminder(t, locale) {
    return reminderPayload({ kind: 'charge', name: 'Example', at: Date.UTC(2030, 0, 15, 12), money: { amount: 12, currency: 'USD' } }, t, locale);
  }
  function reminderText(msg) { return [msg.title, msg.body].filter(Boolean).join('\n'); }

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

  return { reconcile, linkSourceOps, unlinkSourceOps,
    notificationDefaults: notificationDefaults, dueReminders: dueReminders, reminderPayload: reminderPayload, reminderText: reminderText,
    exampleReminder: exampleReminder, exportJson: exportJson, SCHEMA_VERSION: SCHEMA_VERSION, SPEC: SPEC, SETTINGS_SPEC: SETTINGS_SPEC, COLLECTIONS: COLLECTIONS, DAY: DAY, emptyDb: emptyDb, migrate: migrate, validate: validate, scanSecrets: scanSecrets, maskCardNumbers: maskCardNumbers,
    applyOps: applyOps, rebase: rebase, serialize: serialize, index: index, parseT: parseT, vn: vn, fromVN: fromVN, isoVN: isoVN, monthRange: monthRange, addCycle: addCycle,
    fxRate: fxRate, fxInfo: fxInfo, fxCurrencies: fxCurrencies, reportCurrencyOf: reportCurrencyOf, toReport: toReport, convertColumn: convertColumn, parseRate: parseRate, formatMoney: formatMoney, currencyDigits: currencyDigits, safeUrl: safeUrl, concentrationRisks: concentrationRisks, configure: configure, tzStr: tzStr, toVND: toVND, latestObs: latestObs, claudeStatus: claudeStatus, usageHistory: usageHistory, usageStatus: usageStatus, usageAccounts: usageAccounts, nextWeekday: nextWeekday, renewals: renewals, spend: spend, txnAmount: txnAmount, txnTime: txnTime,
    accountName, aiPlan, planWho, planTitle, aiSpend, aiSpendText, chatContext, chatShare, chatGuide, chatChangeBlock, chatProposal, currentMonth, FIELDS,
    statementPeriod: statementPeriod, paidItems: paidItems, nextOf: nextOf, monthlyCost: monthlyCost, recurring: recurring, recurringItems: recurringItems, domainYear: domainYear, forecastWindow: forecastWindow, forecastMonth: forecastMonth, projectCosts: projectCosts, budgetStatus: budgetStatus,
    matchCandidates: matchCandidates, matchPrep: matchPrep, payOps: payOps, matchOps: matchOps, invertOps: invertOps, canUndo: canUndo, cancelOps: cancelOps, resumeOps: resumeOps, cycleKeyOf: cycleKeyOf, duplicateSuspects: duplicateSuspects, verificationQueue: verificationQueue, parseCSV: parseCSV, csvToOps: csvToOps, savingsHints: savingsHints,
    detectImportFormat: detectImportFormat, wallosToOps: wallosToOps, wallosBatches: wallosBatches, mergeOps: mergeOps,
    ledger: ledger, spendByMonth: spendByMonth, toCSV: toCSV, exportCols: exportCols, toICS: toICS, calendarUid: calendarUid, ERROR_CODES: ERROR_CODES, TRACK_GROUPS: TRACK_GROUPS, CATEGORY_GROUP: CATEGORY_GROUP, trackingOf: trackingOf, groupOn: groupOn, groupOfPlan: groupOfPlan, groupsWithData: groupsWithData, renewalDecisions: renewalDecisions, priceHistory: priceHistory, priceRises: priceRises, priceRiseSeenOps: priceRiseSeenOps, chargedAfterCancel: chargedAfterCancel, recurringSuspects: recurringSuspects, notSubscriptionOps: notSubscriptionOps, PRICE_RISE_DAYS: PRICE_RISE_DAYS, cardRisks: cardRisks, billedByPlan: billedByPlan, dayKey: dayKey };
})();

export { core };
export default core;
