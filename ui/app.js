/* stacktally UI. Talks to the local server only; every change goes through core.applyOps. */
(function () {
  'use strict';
  var $app = document.getElementById('app');
  var S = {
    db: null, base: null, baseRev: null, pending: [], mode: 'none', dir: null, fileMod: null, saving: false, err: null, changedOnDisk: false,
    view: 'today', sel: {}, drawer: null, modal: null, q: '', qSel: 0, upDays: 14, acctBy: 'account', filt: {}, pmSel: null, tbls: {}, picked: {}, todoAll: {}, lfAll: {}, upAll: false, hintsAll: false, lf: null
  };
  // Storage keys were "acc:*" before 0.1.0 was published; read an old key once, then keep the new one.
  function lsGet(k) { var v = localStorage.getItem(k); if (v === null && k.indexOf('stacktally:') === 0) { var old = 'acc:' + k.slice(11), o = localStorage.getItem(old); if (o !== null) { localStorage.setItem(k, o); localStorage.removeItem(old); return o; } } return v; }
  var LS = { theme: 'stacktally:theme', view: 'stacktally:view', notified: 'stacktally:notified' };
  var WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  var L = core.L, COLL_NAME = core.COLL_NAME;
  var LOGOS = { pinterest: 'pinterest', tiktok: 'tiktok', facebook: 'facebook', instagram: 'instagram', threads: 'threads', youtube: 'youtube', claude: 'claude', chatgpt: 'openai', gmail: 'gmail', wordpress: 'wordpress' };
  var PLAT = { pinterest: ['P', '#E60023'], tiktok: ['T', '#111111'], facebook: ['f', '#1877F2'], instagram: ['IG', '#E1306C'], threads: ['@', '#111111'], youtube: ['▶', '#FF0000'], claude: ['C', '#C96442'], chatgpt: ['G', '#10A37F'], x: ['X', '#111111'] };

  // ---------- helpers ----------
  function h(s) { return s == null ? '' : String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function ic(name) { return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + '</svg>'; }
  var ICONS = {
    today: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    ai: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8z"/>',
    accounts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18.5 14.8c1.6.8 2.6 2.6 3 5.2"/>',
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
    cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18"/><path d="M8 2.5v4M16 2.5v4"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.8-3.5L3 10"/><path d="M3 4v6h6"/><path d="M4 13a8 8 0 0 0 14.8 3.5L21 14"/><path d="M21 20v-6h-6"/>',
    doc: '<path d="M6 2.5h8l4 4V21H6z"/><path d="M14 2.5V7h4"/><path d="M9 12h6M9 16h6"/>',
    ledger: '<path d="M5 3.5h12a2 2 0 0 1 2 2V21H7a2 2 0 0 1-2-2z"/><path d="M5 17.5a2 2 0 0 1 2-2h12"/><path d="M9 7.5h6M9 11h4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>'
  };
  var LOGO = '<img src="assets/brand/stacktally.svg" width="36" height="36" alt="stacktally" style="display:block">';
  function now() { return Date.now(); }
  function fmtN(n) { return n == null ? '—' : Math.round(n).toLocaleString('vi-VN'); }
  function fmtVND(n) { return n == null ? '—' : fmtN(n) + 'đ'; }
  function fmtShortVND(n) { if (n == null) return '—'; var a = Math.abs(n); if (a >= 1e9) return (n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tỷ'; if (a >= 1e6) return (n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' triệu'; return fmtVND(n); }
  function fmtMoney(m) {
    if (!m || m.amount == null) return '—';
    if (m.currency === 'VND' || !m.currency) return fmtVND(m.amount);
    var sym = m.currency === 'USD' ? '$' : m.currency === 'EUR' ? '€' : m.currency + ' ';
    return sym + Number(m.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function moneyCell(m, atMs) {
    if (!m || m.amount == null) return '<span class="muted">—</span>';
    if (m.currency === 'VND' || !m.currency) return '<b class="num">' + fmtVND(m.amount) + '</b>';
    var v = core.toVND(S.db, m, atMs);
    return '<b class="num">' + h(fmtMoney(m)) + '</b><small class="num">' + (v.vnd == null ? 'chưa có tỷ giá' : '≈ ' + fmtVND(v.vnd)) + '</small>';
  }
  function d2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(ms, withYear) { if (ms == null) return '—'; var p = core.vn(ms); return d2(p.d) + '/' + d2(p.m) + (withYear === false ? '' : '/' + p.y); }
  function fmtDT(ms) { if (ms == null) return '—'; var p = core.vn(ms); return fmtDate(ms) + ' ' + d2(p.h) + ':' + d2(p.mi); }
  function fmtD(s) { return fmtDate(core.parseT(s)); }
  function dayDiff(ms) { var a = core.vn(now()), b = core.vn(ms); return Math.round((core.fromVN(b.y, b.m, b.d) - core.fromVN(a.y, a.m, a.d)) / core.DAY); }
  function dueChip(ms) {
    var d = dayDiff(ms);
    if (d < 0) return '<span class="chip red">quá ' + (-d) + ' ngày</span>';
    if (d === 0) return '<span class="chip warm">hôm nay</span>';
    if (d === 1) return '<span class="chip amber">ngày mai</span>';
    return '<span class="chip ' + (d <= 7 ? 'amber' : '') + '">còn ' + d + ' ngày</span>';
  }
  function countdown(ms) {
    var s = Math.max(0, Math.floor((ms - now()) / 1000)), d = Math.floor(s / 86400); s %= 86400;
    var hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
    return d ? d + ' ngày ' + hh + ' giờ' : d2(hh) + ':' + d2(mm) + ':' + d2(ss);
  }
  function ix() { return S._ix || (S._ix = core.index(S.db)); }
  function get(c, id) { return id ? ix()[c][id] : null; }
  function label(c, r) {
    if (!r) return '—';
    switch (c) {
      case 'providers': case 'projects': case 'subscriptions': case 'domains': case 'websites': case 'hostings': return r.name || r.id;
      case 'emails': return r.address;
      case 'accounts': var e = get('emails', r.loginEmailId); return (r.platform ? cap(r.platform) + ' · ' : '') + (r.handle && r.platform !== 'claude' && r.platform !== 'chatgpt' ? r.handle : e ? e.address : r.handle || r.id);
      case 'paymentMethods': return r.label;
      case 'transactions': return fmtD(r.postedAt || r.txnAt) + ' · ' + (r.merchant || '');
      case 'invoices': return fmtD(r.date) + ' · ' + fmtMoney(r.total) + (r.plan ? ' · ' + r.plan : '');
      case 'usageObs': return fmtD(r.observedAt) + ' · ' + (r.weekPct == null ? '?' : r.weekPct + '%');
      case 'evidence': return r.note || r.ref || r.id;
    }
    return r.id;
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function link(c, id, text) { if (!id) return '<span class="muted">—</span>'; var r = get(c, id); return '<a href="#" data-open="' + c + ':' + h(id) + '">' + h(text || label(c, r) || id) + '</a>'; }
  function metaChip(r) {
    var st = (r && r._meta && r._meta.status) || 'unverified';
    var cls = st === 'verified' ? 'green' : st === 'inferred' ? 'teal' : st === 'superseded' ? '' : 'amber';
    return '<span class="chip ' + cls + '">' + L.meta[st] + '</span>';
  }
  function pmChip(id) {
    var p = get('paymentMethods', id); if (!p) return '<span class="muted">—</span>';
    var n = p.network === 'mastercard' ? '<img src="assets/logos/mastercard.svg" alt="Mastercard">' : p.network === 'visa' ? '<img src="assets/logos/visa.svg" alt="Visa">' : '<i>' + h((p.network || 'THẺ').toUpperCase()) + '</i>';
    return '<span class="card-chip" title="' + h(p.label + (p.bank ? ' · ' + p.bank : '')) + '">' + n + h(({ Vietcombank: 'VCB', Payoneer: 'PO' })[(p.bank || '').split(' ')[0]] || (p.bank || '').split(' ')[0]) + ' •' + h(p.last4 || '????') + '</span>';
  }
  // Brand logo: the server answers /logos/<slug>.svg from <workspace>/logos/ first, then from assets/logos/.
  // No file, or one that fails to load: a white logo tile with the brand's letters in a muted colour taken from its name.
  var BADLOGO = {};
  function brandName(name) { var n = String(name || '').replace(/\s*\([^)]*\)/g, '').trim(); return n || String(name || ''); } // "OpenAI (ChatGPT)" -> "OpenAI"
  function monoLetters(name) { var w = brandName(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean); return w.length ? (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : w[0].charAt(0)).toUpperCase() : '?'; }
  function monoTile(m, cls) { return '<span class="logo mono' + (m.letter.length > 1 ? ' m2 ' : ' ') + (cls || '') + '" style="color:' + h(m.color) + '">' + h(m.letter) + '</span>'; }
  function logoImg(file, cls, m) {
    m = m || { letter: monoLetters(file), color: colorOf(file) };
    if (BADLOGO[file] || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(file)) return monoTile(m, cls);
    return '<span class="logo ' + (cls || '') + '"><img src="logos/' + h(file) + '.svg" alt="" data-logo="' + h(file) + '" data-letter="' + h(m.letter) + '" data-bg="' + h(m.color) + '"></span>';
  }
  // An <img> that fails to load is swapped for the letter tile in place (a listener, no inline handler: the CSP allows no inline script).
  document.addEventListener('error', function (e) {
    var im = e.target; if (!im || im.tagName !== 'IMG' || !im.dataset.logo) return;
    BADLOGO[im.dataset.logo] = 1;
    var sp = im.parentNode; if (!sp) return;
    sp.classList.add('mono'); if (im.dataset.letter.length > 1) sp.classList.add('m2'); sp.style.color = im.dataset.bg; sp.textContent = im.dataset.letter;
  }, true);
  function copyBtn(text, title) { return text ? '<button class="ib" data-act="copy" data-v="' + h(text) + '" title="' + h(title || 'Chép') + '" aria-label="' + h(title || 'Chép') + '">' + ic('copy') + '</button>' : ''; }
  function extBtn(url, title) { url = core.safeUrl(url); return url ? '<a class="ib" data-act="ext" href="' + h(url) + '" target="_blank" rel="noopener" title="' + h(title || 'Mở') + '" aria-label="' + h(title || 'Mở') + '">' + ic('ext') + '</a>' : ''; }
  function copyable(text) { return '<span class="copyable"><span>' + h(text) + '</span>' + copyBtn(text, 'Chép ' + text) + '</span>'; }
  function subUrl(s) { if (!s) return null; if (s.billingUrl) return s.billingUrl; var p = get('providers', s.providerId); return p && p.billingUrl || null; }
  function provTile(provId, platform) {
    var p0 = get('providers', provId), pl = PLAT[platform], name = brandName((p0 && p0.name) || platform || '?');
    var byName = { letter: monoLetters(name), color: colorOf(name) }, byPlat = pl ? { letter: pl[0], color: byName.color } : byName;
    if (p0 && p0.logo) return logoImg(p0.logo, '', byName);
    if (platform && LOGOS[platform]) return logoImg(LOGOS[platform], '', byPlat);
    return monoTile(byPlat);
  }
  function colorOf(s) { var x = 0; for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return ['#2F5F6B', '#5A4A8C', '#8A4A2E', '#3A6B45', '#8A3B4F', '#3D5A80', '#7A5F14'][x % 7]; } // muted, each at least 6:1 on white
  function toast(msg) { var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2600); }

  // ---------- persistence: the local server is the only writer ----------
  function api(path, opts) {
    opts = opts || {};
    var init = { method: opts.method || 'GET', headers: { 'x-stacktally': '1' }, credentials: 'same-origin', cache: 'no-store' };
    if (opts.body !== undefined) { init.headers['content-type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    return fetch(path, init).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._status = r.status; return j; }); });
  }
  function dataName() { var d = (S.info && S.info.dataDir) || ''; return d.split(/[\\/]/).filter(Boolean).pop() || 'dữ liệu'; }
  function loadText(text, mod, mode) {
    var db;
    try { db = core.migrate(JSON.parse(text)); }
    catch (e) { S.err = 'File dữ liệu bị hỏng nên không mở được. Khôi phục bản gần nhất trong thư mục backups/ rồi mở lại. (' + e.message + ')'; render(); return; }
    core.configure(db.settings || {});
    // a file that fails validation opens read-only, so one bad edit outside the app cannot be saved over
    var v = core.validate(db);
    if (core.COLLECTIONS.some(function (c) { return !Array.isArray(db[c]); })) { S.err = 'File dữ liệu sai cấu trúc nên không mở được: ' + v.errors.slice(0, 2).join('; ') + '. Khôi phục bản gần nhất trong thư mục backups/.'; render(); return; }
    S.base = db; S.baseRev = db.meta.revision; S.pending = []; S.fileMod = mod; S.mode = v.ok ? mode : 'ro'; S.changedOnDisk = false;
    S.err = v.ok ? null : 'Dữ liệu có ' + v.errors.length + ' lỗi nên trang chỉ cho xem, chưa cho lưu. Lỗi đầu: ' + v.errors.slice(0, 2).join('; ');
    recompute(); render();
  }
  function recompute() { S.db = S.pending.length ? core.applyOps(S.base, S.pending, 'ui').db : S.base; S._ix = null; }
  function loadFromServer() {
    return api('/api/db').then(function (j) {
      if (j._status !== 200) { S.err = j.error || 'Không đọc được dữ liệu.'; render(); return; }
      S.offline = false; var keep = S.drawer; loadText(j.text, j.rev, 'rw'); S.drawer = keep; render();
    }).catch(function () { S.offline = true; S.err = 'Không kết nối được stacktally trên máy này. Mở lại bằng lệnh stacktally hoặc Start.cmd.'; render(); });
  }
  var saveTimer = null;
  function commit(ops, msg) {
    var trial = core.applyOps(S.db, ops, 'ui');
    var v = core.validate(trial.db);
    if (!v.ok) { alert('Không lưu được:\n' + v.errors.slice(0, 8).join('\n')); return false; }
    if (!trial.changes.length) return true;
    S.pending = S.pending.concat(ops); recompute(); render();
    if (msg) toast(msg);
    if (S.mode === 'rw') { clearTimeout(saveTimer); saveTimer = setTimeout(save, 900); }
    return true;
  }
  async function save(resolved) {
    if (S.mode !== 'rw' || S.saving || !S.pending.length) return;
    S.saving = true; render();
    try {
      var ops = resolved || S.pending, j = await api('/api/ops', { method: 'POST', body: { baseRev: S.baseRev, ops: ops } });
      if (j._status === 409) {
        // someone else (CLI, another tab) saved first: replay our ops on top of their version; same-field edits ask
        var theirs = core.migrate(JSON.parse(j.text)), rb = core.rebase(S.base, theirs, ops);
        if (rb.conflicts.length && !resolved) { S.saving = false; S.modal = { kind: 'conflict', conflicts: rb.conflicts, theirs: theirs }; render(); return; }
        j = await api('/api/ops', { method: 'POST', body: { baseRev: theirs.meta.revision, ops: ops } });
      }
      if (j._status !== 200) throw new Error(j.error || ('máy chủ trả mã ' + j._status));
      var db = core.migrate(JSON.parse(j.text));
      S.base = db; S.baseRev = db.meta.revision; S.pending = S.pending.slice(ops.length); S.changedOnDisk = false; S.err = null; // keep edits made while this save was in flight
      recompute();
    } catch (e) { S.err = 'Lưu thất bại: ' + e.message; }
    S.saving = false; render();
    if (S.pending.length && !S.err) { clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); }
  }
  function resolveConflicts(choice) {
    var m = S.modal, ops = JSON.parse(JSON.stringify(S.pending));
    m.conflicts.forEach(function (c, i) {
      if (choice[i] !== 'theirs') return;
      var op = ops[c.k];
      if (c.field && op.set && c.field in op.set) delete op.set[c.field];
      else op._drop = true;
    });
    ops = ops.filter(function (o) { return !o._drop; });
    S.modal = null; S.pending = ops; save(ops);
  }
  function poll() {
    if (!S.db || S.saving || S.offline) return;
    api('/api/rev').then(function (j) {
      if (j._status !== 200 || j.rev === S.baseRev) return;
      if (!S.pending.length) return loadFromServer().then(function () { toast('Đã nạp dữ liệu mới'); });
      S.changedOnDisk = true; render();
    }).catch(function () { });
  }
  // rows for "Rủi ro dồn một chỗ" (Today to-do group and Settings)
  // today = only what needs action now (red/amber, not the standing backup reminder); Settings shows all
  function riskRows(today) {
    var t = now(), risks = core.concentrationRisks(S.db, t, S.info || {}).filter(function (r) { return !today || (r.level !== 'info' && r.kind !== 'backup_one_place'); });
    function row(icon, tone, what, sub, open) { return '<div class="trow"' + (open ? ' data-open="' + h(open) + '"' : '') + '><span class="tile" style="background:' + (tone === 'red' ? 'var(--red)' : tone === 'amber' ? 'var(--amber)' : 'var(--teal)') + ';color:' + (tone === 'amber' ? '#14213D' : '#fff') + '">' + ic(icon) + '</span><div class="tw"><b>' + what + '</b><small>' + sub + '</small></div></div>'; }
    return risks.map(function (r) {
      if (r.kind === 'email_hub') return row('accounts', r.level, h(r.email.address) + ' đăng nhập ' + r.n + ' tài khoản', 'Mất email này là mất cả ' + r.n + ' tài khoản. ' + (r.email.twoFA === 'on' ? '2FA đã bật: cất mã khôi phục ở nơi khác máy này.' : 'Email chưa bật 2FA: bật ngay.'), 'emails:' + r.email.id);
      if (r.kind === 'self_recovery') return row('accounts', r.level, r.n + ' tài khoản dùng chính email đăng nhập làm email khôi phục', 'Mất email đó thì không còn đường lấy lại. Đặt một email khôi phục khác.', null);
      if (r.kind === 'card_hub') return row('cards', r.level, h(r.pm.label) + ' trả ' + r.n + ' khoản, khoảng ' + Math.round(r.share * 100) + '% tiền định kỳ', 'Thẻ hết hạn hoặc bị khóa thì ' + r.n + ' khoản cùng lỗi một lúc.' + (r.expiresInDays != null && r.expiresInDays <= 90 ? ' Thẻ còn ' + Math.max(0, r.expiresInDays) + ' ngày là hết hạn.' : '') + ' Chuyển bớt vài khoản sang thẻ thứ hai.', 'paymentMethods:' + r.pm.id);
      if (r.kind === 'registrar_hub') { var pv = get('providers', r.registrarId), ac = r.accountId && get('accounts', r.accountId); return row('domains', r.level, h((pv ? pv.name : 'Nhà đăng ký') + (ac && ac.handle ? ' · ' + ac.handle : '')) + ': một tài khoản giữ ' + r.n + ' domain', 'Mất đăng nhập tài khoản này là mất quyền gia hạn cả ' + r.n + ' domain. Bật 2FA và cất mã khôi phục.', r.accountId ? 'accounts:' + r.accountId : null); }
      if (r.kind === 'secrets_with_data') return row('alert', r.level, 'File mật khẩu .env nằm chung thư mục với dữ liệu', 'Ai lấy được thư mục này là có cả danh sách tài khoản lẫn mật khẩu. Chuyển mật khẩu sang Bitwarden hoặc KeePassXC rồi xóa file .env.', null);
      if (r.kind === 'backup_one_place') return row('folder', r.level, 'Bản sao lưu chỉ nằm cùng chỗ với dữ liệu', 'Hỏng ổ hoặc dính mã độc tống tiền là mất cả dữ liệu lẫn bản sao lưu. Chép một bản ra ổ khác hoặc USB.', null);
      return '';
    }).filter(Boolean);
  }
  function exportFile() {
    var blob = new Blob([core.serialize(S.db)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'stacktally.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  function uiEvidence() {
    var id = 'ev_ui_manual';
    return get('evidence', id) ? [] : [{ op: 'upsert', c: 'evidence', id: id, set: { type: 'manual', ref: 'Nhập trên giao diện stacktally', capturedAt: core.isoVN(now()).slice(0, 10) } }];
  }

  // ---------- derived ----------
  function claudeAccounts() {
    var t = now();
    return S.db.accounts.filter(function (a) { return a.platform === 'claude' && a.status !== 'closed'; }).map(function (a) {
      var st = core.claudeStatus(S.db, a.id, t), sub = S.db.subscriptions.find(function (s) { return s.accountId === a.id && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; });
      return { a: a, st: st, sub: sub, email: get('emails', a.loginEmailId) };
    }).sort(function (x, y) {
      var o = { ready: 0, likely_reset: 1, low: 2, no_pct: 3, limited: 4, no_data: 5 };
      return (o[x.st.state] - o[y.st.state]) || ((x.st.resetAt || 0) - (y.st.resetAt || 0));
    });
  }
  function counts() {
    var vq = core.verificationQueue(S.db, now());
    var unmatched = S.db.transactions.filter(function (t) { return ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected'].indexOf(t.recon) >= 0; }).length;
    var disputed = S.db.transactions.filter(function (t) { return t.recon === 'disputed'; }).length;
    var dec = core.renewalDecisions(S.db, now()), risk = core.cardRisks(S.db, now()).reduce(function (n, r) { return n + r.providers.length; }, 0);
    var act = dec.pending.length + dec.todos.length + risk + S.db.subscriptions.filter(function (s) { return s.todo; }).length;
    return { verify: vq.length, vq: vq, unmatched: unmatched, disputed: disputed, act: act };
  }

  // ---------- views ----------
  var NAV = [['today', 'Hôm nay'], ['ai', 'AI & Claude'], ['subs', 'Gói dịch vụ'], ['domains', 'Domain & Website'], ['accounts', 'Tài khoản & Email'], ['ledger', 'Sổ chi'], ['projects', 'Dự án'], ['settings', 'Cài đặt']];
  var NAV_OF = { verify: 'today', cards: 'ledger', txns: 'ledger' };

  function tasksNow(c) { return todoGroups().reduce(function (s, g) { return s + g.items.length; }, 0) + (c.verify ? 1 : 0) + (c.unmatched ? 1 : 0); }
  function shell(inner) {
    var c = S.db ? counts() : null, theme = document.documentElement.dataset.theme, onNav = NAV_OF[S.view] || S.view;
    var nav = NAV.map(function (n) {
      var nT = c && n[0] === 'today' ? tasksNow(c) : 0, b = nT ? '<span class="badge">' + nT + '</span>' : c && n[0] === 'ledger' && c.unmatched ? '<span class="badge">' + c.unmatched + '</span>' : '';
      return '<a href="#/' + n[0] + '" title="' + n[1] + '" class="' + (onNav === n[0] ? 'on' : '') + '">' + ic(n[0]) + '<span>' + n[1] + '</span>' + b + '</a>';
    }).join('');
    var conn = S.mode === 'rw' ? '<span class="dot ok" title="Đang chạy trên máy"></span><span class="lbl">Chạy trên máy · ' + h(dataName()) + '</span>' : S.mode === 'ro' ? '<span class="dot warn" title="Chỉ xem"></span><span class="lbl">Chỉ xem (dữ liệu có lỗi)</span>' : '<span class="dot bad" title="Chưa kết nối"></span><span class="lbl">Chưa kết nối server</span>';
    var saveState = !S.db ? '' : S.saving ? '<span class="muted">Đang lưu…</span>' : S.pending.length ? (S.mode === 'rw' ? '<span class="chip amber">' + S.pending.length + ' thay đổi chờ lưu</span><button class="btn sm pri" data-act="save">Lưu</button>' : '<span class="chip amber">' + S.pending.length + ' thay đổi chưa ghi</span><button class="btn sm pri" data-act="export">' + ic('download') + 'Xuất file</button>') : '<span class="chip green"><span class="dot ok"></span>Đã lưu</span>';
    return '<div class="shell"><aside class="side"><div class="brand"><img class="mark" src="assets/brand/stacktally.svg" alt=""><div><b>stack<em>tally</em></b><small>Know what renews.</small></div></div><nav class="nav">' + nav + '</nav>' +
      '<div class="side-foot"><div class="conn">' + conn + '</div>' +
      '<div class="seg"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">' + ic('sun') + '<span class="lbl">Sáng</span></button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">' + ic('moon') + '<span class="lbl">Tối</span></button></div><div class="vin" title="Một sản phẩm của VINCLAIR"><img src="assets/brand/vinclair.png" alt="VINCLAIR"><span class="lbl">Một sản phẩm của <b>VINCLAIR</b></span></div></div></aside>' +
      '<div class="main"><header class="top"><div class="search">' + ic('search') + '<input id="q" placeholder="Tìm email, domain, 4 số cuối thẻ, tài khoản, hóa đơn…" value="' + h(S.q) + '" autocomplete="off"><kbd>Ctrl K</kbd>' + searchResults() + '</div>' +
      '<span class="today-date">' + WD[core.vn(now()).wd] + ' ' + fmtDate(now()) + '</span><div class="savebox">' + saveState + '</div></header><div class="content">' + banners() + inner + '</div></div></div>';
  }
  function banners() {
    var b = '';
    if (S.err) b += '<div class="warnbar red"><span title="' + h(S.err) + '">' + h(S.err) + '</span><button class="btn sm" data-act="dismiss-err">Đóng</button></div>';
    if (S.changedOnDisk) b += '<div class="warnbar"><span>Dữ liệu vừa được sửa ở nơi khác (dòng lệnh hoặc tab khác) trong lúc bạn đang sửa. Bấm Lưu để gộp; chỗ cả hai cùng sửa sẽ hỏi bạn chọn.</span><button class="btn sm pri" data-act="save">Lưu và gộp</button></div>';
    if (S.mode === 'ro' && !S.roHidden) b += '<div class="warnbar"><span>Chỉ xem: dữ liệu đang có lỗi nên chưa cho lưu. Sửa lỗi bằng lệnh stacktally validate rồi tải lại trang.</span><button class="btn sm ghost" data-act="ro-hide">Ẩn</button></div>';
    return b;
  }
  var SEARCH_IN = ['emails', 'accounts', 'subscriptions', 'paymentMethods', 'domains', 'websites', 'hostings', 'projects', 'providers', 'invoices', 'transactions'];
  function searchResults() {
    if (!S.q || S.q.length < 2 || !S.db) return '';
    var q = S.q.toLowerCase(), out = [];
    SEARCH_IN.forEach(function (c) {
      S.db[c].forEach(function (r) {
        var hay = (label(c, r) + ' ' + JSON.stringify(r, function (k, v) { return k === '_meta' ? undefined : v; })).toLowerCase();
        if (hay.indexOf(q) >= 0) out.push([c, r]);
      });
    });
    if (!out.length) return '<div class="results"><div class="empty">Không tìm thấy “' + h(S.q) + '”</div></div>';
    var cur = Math.min(S.qSel || 0, Math.min(out.length, 50) - 1);
    return '<div class="results">' + out.slice(0, 50).map(function (x, i) {
      var r = x[1], pv = x[0] === 'domains' ? r.registrarId : r.providerId;
      return '<button data-open="' + x[0] + ':' + h(r.id) + '" class="' + (i === cur ? 'on' : '') + '">' + (pv ? provTile(pv, r.platform) : '<span class="tile" style="background:var(--well);color:var(--muted)">' + ic(RES_IC[x[0]] || 'search') + '</span>') + '<span class="rt">' + h(label(x[0], r)) + '<small>' + COLL_NAME[x[0]] + '</small></span></button>';
    }).join('') + (out.length > 50 ? '<div class="muted" style="padding:8px 12px">' + (out.length - 50) + ' kết quả nữa, gõ thêm chữ để lọc</div>' : '') + '</div>';
  }
  var RES_IC = { emails: 'accounts', paymentMethods: 'cards', invoices: 'doc', transactions: 'txns', websites: 'domains', projects: 'projects' };
  function welcome() {
    return '<div style="max-width:620px;margin:80px auto;text-align:center"><img src="assets/brand/stacktally.svg" width="72" height="72" alt=""><h1 style="margin-top:16px">stack<span style="color:var(--teal)">tally</span></h1><p class="sub">Know what renews. · Biết trước khoản sắp trừ.</p>' +
      (S.err ? '<div class="warnbar red" style="text-align:left">' + h(S.err) + '</div>' : '<p class="muted">Đang tải dữ liệu…</p>') + '</div>';
  }


  // ---------- glance building blocks ----------
  // Section header: icon tile + title + count pill (colour = meaning) + hairline + action. One anatomy on every page.
  var SC = { wallet: 'money', trend: 'money', ledger: 'money', subs: 'money', ai: 'money', txns: 'money', cal: 'up', list: 'todo', alert: 'todo', search: 'todo', domains: 'domain', globe: 'domain', accounts: 'acct', cards: 'acct', projects: 'acct', refresh: 'claude', check: 'save', doc: 'data', settings: 'data', folder: 'data', download: 'data', sun: 'data' };
  function sectionHead(icon, title, count, tone, right, id, sc) {
    var isIc = !!ICONS[icon], tile = isIc ? ic(icon) : icon;
    return '<div class="sh"' + (id ? ' id="' + id + '"' : '') + '><span class="sh-ic ' + (isIc ? 'sc-' + (sc || SC[icon] || 'data') : 'lg') + '">' + tile + '</span><h2>' + h(title) + '</h2>' + (count != null && count !== '' ? '<span class="cnt ' + (tone || '') + '">' + h(count) + '</span>' : '') + '<i class="sh-line"></i>' + (right || '') + '</div>';
  }
  function okLine(text) { return '<div class="ok-line">' + ic('check') + '<span>' + h(text || 'Không có gì cần làm') + '</span></div>'; }
  function shLink(href, text) { return '<a class="sh-a" href="' + h(href) + '">' + h(text) + ' →</a>'; }
  function logoOf(c, rec) { var pv = c === 'domains' ? rec.registrarId : rec.providerId, a = rec.accountId && get('accounts', rec.accountId); return provTile(pv, a && a.platform); }
  function nextDateOf(c, r) { var t = c === 'domains' ? (r.autoRenew === true && r.autoRenewAt ? core.parseT(r.autoRenewAt) : core.parseT(r.expiresAt)) : core.parseT(r.nextRenewalAt); return t; }
  function decisionOf(c, r) { var t = nextDateOf(c, r); return t != null && r.renewDecision && r.renewDecision.for === core.dayKey(t) ? r.renewDecision.value : null; }
  function decideSeg(c, r) {
    var t = nextDateOf(c, r); if (t == null) return '<span class="muted">—</span>';
    var v = decisionOf(c, r), ref = c + ':' + h(r.id), d = core.dayKey(t);
    return '<span class="seg3" title="Quyết định cho lần gia hạn ' + fmtDate(t) + '">' + [['keep', 'Giữ'], ['none', 'Chưa'], ['drop', 'Bỏ']].map(function (x) {
      var on = (v || 'none') === x[0]; return '<button class="' + x[0] + (on ? ' on' : '') + '" data-act="decide" data-ref="' + ref + '" data-v="' + x[0] + '" data-for="' + d + '">' + x[1] + '</button>'; }).join('') + '</span>';
  }

  // ---------- shared table: sort, text filter, preset chips, multi-select, CSV ----------
  var TB = (function () { try { return JSON.parse(lsGet('stacktally:tb') || '{}'); } catch (e) { return {}; } })();
  function tbState(key, def) { var s = TB[key]; if (!s) { s = TB[key] = Object.assign({ sort: null, dir: 1, q: '', chips: {} }, def || {}); } if (!s.chips) s.chips = {}; return s; }
  function tbSave() { localStorage.setItem('stacktally:tb', JSON.stringify(TB)); }
  // chips: [{k, label, tone, f(row)}] -> rows kept when every switched-on chip passes; n = count over base rows
  function applyChips(key, base, chips) {
    var st = tbState(key); chips.forEach(function (c) { c.n = base.filter(c.f).length; });
    return base.filter(function (r) { return chips.every(function (c) { return !st.chips[c.k] || c.f(r); }); });
  }
  // sp: {key, rows, cols:[{k,h,cls,sort(r),cell(r)}], id(r), open(r), text(r), rowCls(r), group(r)->{k,html}, total(rows)->html, csv: view|null, csvRow(r), pick: bool, bulk: [html], empty}
  function tbl(sp) {
    var st = tbState(sp.key), rows = sp.rows;
    if (st.q) { var q = st.q.toLowerCase(); rows = rows.filter(function (r) { return sp.text(r).toLowerCase().indexOf(q) >= 0; }); }
    var col = st.sort && sp.cols.find(function (c) { return c.k === st.sort && c.sort; });
    if (col) rows = rows.slice().sort(function (a, b) { var x = col.sort(a), y = col.sort(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * st.dir; });
    S.tbls[sp.key] = { rows: rows, sp: sp };
    var pk = S.picked[sp.key] || {}, ids = rows.map(sp.id), nPick = ids.filter(function (i) { return pk[i]; }).length, ncol = sp.cols.length + (sp.pick ? 1 : 0);
    var head = (sp.pick ? '<th class="ck"><input type="checkbox" data-act="pickall" data-t="' + sp.key + '"' + (nPick && nPick === ids.length ? ' checked' : '') + ' aria-label="Chọn tất cả"></th>' : '') + sp.cols.map(function (c) {
      var on = col && col.k === c.k;
      return '<th class="' + (c.cls || '') + (c.sort ? ' srt' : '') + (on ? ' on' : '') + '"' + (c.sort ? ' data-act="sort" data-t="' + sp.key + '" data-k="' + c.k + '" title="Bấm để sắp xếp"' : '') + '>' + (c.h && HEAD_IC[c.h] ? ic(HEAD_IC[c.h]) : '') + h(c.h) + (c.sort ? '<span class="ar">' + (on ? (st.dir > 0 ? '▲' : '▼') : '↕') + '</span>' : '') + '</th>';
    }).join('');
    var body = '', lastG = null;
    rows.forEach(function (r) {
      if (sp.group && !col) { var g = sp.group(r); if (g.k !== lastG) { lastG = g.k; body += '<tr class="grp"><td colspan="' + ncol + '">' + g.html + '</td></tr>'; } }
      var id = sp.id(r);
      body += '<tr' + (sp.open ? ' data-open="' + h(sp.open(r)) + '"' : '') + ' class="' + (pk[id] ? 'picked ' : '') + (sp.rowCls ? sp.rowCls(r) : '') + '">' +
        (sp.pick ? '<td class="ck"><input type="checkbox" data-act="pick" data-t="' + sp.key + '" data-v="' + h(id) + '"' + (pk[id] ? ' checked' : '') + ' aria-label="Chọn dòng"></td>' : '') +
        sp.cols.map(function (c) { return '<td class="' + (c.cls || '') + '">' + c.cell(r) + '</td>'; }).join('') + '</tr>';
    });
    if (!rows.length) body = '<tr class="none"><td colspan="' + ncol + '"><div class="empty">' + h(sp.empty || 'Không có dòng nào ở bộ lọc này.') + '</div></td></tr>';
    var foot = sp.total && rows.length ? '<tfoot><tr><td colspan="' + ncol + '">' + sp.total(rows) + '</td></tr></tfoot>' : '';
    var bar = nPick ? '<div class="bulk"><b>Đã chọn ' + nPick + '</b>' + (sp.bulk || []).join('') + '<span class="sp"></span>' + (sp.csv ? '<button class="btn sm" data-act="csv" data-t="' + sp.key + '" data-only="picked">' + ic('download') + 'Xuất CSV dòng đã chọn</button>' : '') + '<button class="btn sm ghost" data-act="unpick" data-t="' + sp.key + '">Bỏ chọn</button></div>' : '';
    return '<div class="tbl-wrap"><table class="t"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody>' + foot + '</table></div>' + bar;
  }
  var HEAD_IC = { 'Gói': 'subs', 'Tài khoản': 'accounts', 'Gia hạn': 'cal', 'Giá / kỳ': 'wallet', 'Thẻ': 'cards', 'Quyết định': 'check', 'Domain': 'domains', 'Hết hạn': 'cal', 'Tự gia hạn': 'refresh', 'Giá gia hạn': 'wallet', 'Website': 'globe', 'Ngày': 'cal', 'Khoản': 'list', 'Số tiền': 'wallet', 'Hóa đơn': 'doc', 'Đối soát': 'check', 'Email': 'accounts', 'Email đăng nhập': 'accounts', 'Tài khoản dùng email này': 'accounts', 'Trạng thái': 'alert', '2FA': 'check', 'Dự án': 'projects', 'Hosting': 'globe', 'CMS': 'settings' };
  function toolbar(key, chips, unit, extra) {
    var st = tbState(key), n = S.tbls[key] ? S.tbls[key].rows.length : 0;
    return '<div class="tb"><label class="tq">' + ic('search') + '<input id="tq-' + key + '" data-tq="' + key + '" placeholder="Lọc theo chữ…" value="' + h(st.q) + '" autocomplete="off"></label>' +
      (chips || []).map(function (c) { return '<button class="fchip ' + (c.tone || '') + (st.chips[c.k] ? ' on' : '') + '" data-act="chip" data-t="' + key + '" data-k="' + c.k + '">' + h(c.label) + ' <b>' + c.n + '</b></button>'; }).join('') +
      (extra || '') + '<span class="sp"></span><span class="muted cnt-l">' + n + ' ' + unit + '</span>' + (S.tbls[key] && S.tbls[key].sp.csv ? '<button class="btn sm" data-act="csv" data-t="' + key + '">' + ic('download') + 'Xuất CSV</button>' : '') + '</div>';
  }
  function bulkSelect(key, field, ph, opts) { return '<select class="bsel" data-bulk="' + key + '.' + field + '"><option value="">' + h(ph) + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '">' + h(o[1]) + '</option>'; }).join('') + '</select>'; }
  function pmOpts() { return S.db.paymentMethods.map(function (p) { return [p.id, p.label]; }); }
  function bulkCommon(key) { return ['<button class="btn sm pri" data-act="bulk" data-t="' + key + '" data-op="verify">' + ic('check') + 'Đúng rồi</button>']; }
  function bulkDelete(key) { return '<button class="btn sm ghost danger" data-act="bulk" data-t="' + key + '" data-op="delete" title="Xóa các dòng đã chọn">Xóa</button>'; }
  function inQueue() { var m = {}; core.verificationQueue(S.db, now()).forEach(function (x) { m[x.c + ':' + x.rec.id] = 1; }); return m; }
  function unvDot(c, r, q) { return q[c + ':' + r.id] ? '<span class="udot" title="Còn thông tin chưa xác minh"></span>' : ''; }

  // ---------- Today ----------
  // ---------- layout helpers: one 3-column grid; every block spans 1, 2 or 3 columns ----------
  function g3(inner, cls) { return '<div class="g3 ' + (cls || '') + '">' + inner + '</div>'; }
  function blk(span, inner, cls, attrs) { return '<section class="blk s' + span + ' ' + (cls || '') + '"' + (attrs || '') + '>' + inner + '</section>'; }
  function pageHead(title, lede, acts) { return '<div class="ph"><div><h1>' + h(title) + '</h1>' + (lede ? '<p class="lede">' + lede + '</p>' : '') + '</div>' + (acts ? '<div class="acts">' + acts + '</div>' : '') + '</div>'; }
  function whenText(ms) { var d = dayDiff(ms); return d < 0 ? 'đã quá ' + (-d) + ' ngày' : d === 0 ? 'hôm nay' : d === 1 ? 'ngày mai' : 'sau ' + d + ' ngày'; }
  function lrow(logo, title, sub, right, open, cls) { return '<div class="lr ' + (cls || '') + '"' + (open ? ' data-open="' + h(open) + '"' : '') + '>' + logo + '<div class="tw"><b title="' + h(String(title).replace(/<[^>]+>/g, '')) + '">' + title + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>' + (right ? '<div class="r">' + right + '</div>' : '') + '</div>'; }
  // compact Claude row (Today): who, state, % bar; the full card lives on AI & Claude
  function clRow(x) {
    var st = x.st, pct = st.pct, name = x.email ? x.email.address.replace(/@.*/, '') : (x.a.handle || x.a.id);
    var k = st.state === 'ready' ? 'ready' : st.state === 'low' ? 'low' : st.state === 'limited' ? 'limited' : 'other';
    var right = (st.state === 'limited' || st.state === 'low') && st.resetAt ? (L.cl[st.state] || '') + ' · mở lại sau ' + countdown(st.resetAt) : (L.cl[st.state] || '') + (pct != null ? ' · ' + pct + '%' : '');
    return '<div class="clr" data-open="accounts:' + h(x.a.id) + '" title="' + h(x.email ? x.email.address : name) + '">' + logoImg('claude') + '<span class="em">' + h(name) + '</span><span class="st ' + k + '">' + h(right) + '</span><div class="bar ' + (pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'green') + '"><i style="width:' + (pct || 0) + '%"></i></div></div>';
  }

  // ---------- Today: row 1 = next charges (hero, 2) + Claude (1); row 2 = 3 money tiles; row 3 = to-do (2) + savings (1) ----------
  function vToday() {
    var t = now(), cls = claudeAccounts(), ready = cls.filter(function (x) { return x.st.state === 'ready'; }).length;
    var p = core.vn(t), fm = core.forecastMonth(S.db, p.y, p.m, t), rec = core.recurring(S.db);
    var mr = core.monthRange(p.y, p.m), sp = core.spend(S.db, mr.from, t + 1), lm = p.m === 1 ? core.monthRange(p.y - 1, 12) : core.monthRange(p.y, p.m - 1), spl = core.spend(S.db, lm.from, lm.to);
    var c = counts();
    var ev = core.renewals(S.db, t, t + S.upDays * core.DAY).filter(function (e) { return e.kind !== 'cancels' && !(e.money && e.money.amount === 0); });
    var over = ev.filter(function (e) { return e.kind === 'overdue'; }), future = ev.filter(function (e) { return e.kind !== 'overdue'; });
    var sum = future.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), nx = future[0];
    var groups = todoGroups(), nTodo = groups.reduce(function (s, g) { return s + g.items.length; }, 0), red = groups.some(function (g) { return g.tone === 'red' && g.items.length; });
    var vq = c.vq, tasks = nTodo + (vq.length ? 1 : 0) + (c.unmatched ? 1 : 0);
    var lede = (tasks ? 'Có ' + tasks + ' việc cần làm' : 'Không có việc gì cần làm') + ' · ' + (nx ? 'khoản gần nhất trừ ' + whenText(nx.at) : 'không có khoản nào trừ trong ' + S.upDays + ' ngày tới');
    var html = pageHead('Hôm nay', h(lede));
    // row 1: hero = the earliest charge, big, then the next ones
    var tabs = '<div class="tabs">' + [7, 14, 30].map(function (d) { return '<button data-act="updays" data-v="' + d + '" class="' + (S.upDays === d ? 'on' : '') + '">' + d + ' ngày</button>'; }).join('') + '</div>';
    var hero = sectionHead('cal', 'Sắp trừ tiền', future.length ? future.length + ' khoản · ' + fmtShortVND(sum) : '0 khoản', future.length ? 'amber' : 'green', tabs);
    if (nx) {
      var s = nx.sub, d = nx.domain, ref = s ? 'subscriptions:' + s.id : 'domains:' + d.id;
      hero += '<div class="nx" data-open="' + h(ref) + '">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div style="min-width:0"><div class="nm">' + h(s ? s.name : d.name) + '</div><div class="when"><span class="num">' + WD[core.vn(nx.at).wd] + ' ' + fmtDate(nx.at) + '</span>' + dueChip(nx.at) + pmChip(s ? s.paymentMethodId : d.paymentMethodId) + '</div></div>' +
        '<div class="amt">' + (nx.money ? '<b class="num">' + h(fmtMoney(nx.money)) + '</b>' + (nx.money.currency && nx.money.currency !== 'VND' ? '<small class="num">' + (nx.vnd != null ? '≈ ' + fmtVND(nx.vnd) : 'chưa có tỷ giá') + '</small>' : '') : '<small>chưa rõ số tiền</small>') + '</div></div>';
    }
    var rest = over.concat(future.slice(1)), shown = S.upAll ? rest : rest.slice(0, 4);
    hero += rest.length ? '<div class="tbl-wrap"><table class="t"><tbody>' + shown.map(function (e) { var r = renewalRow(e); return e.kind === 'overdue' ? r.replace('<tr ', '<tr class="over" ') : r; }).join('') + (rest.length > 4 ? '<tr class="more"><td colspan="4"><button class="linkbtn" data-act="upall">' + (S.upAll ? 'Thu gọn' : 'Xem thêm ' + (rest.length - 4) + ' khoản') + '</button></td></tr>' : '') + '</tbody></table></div>' : nx ? '' : okLine('Không có khoản nào trong ' + S.upDays + ' ngày tới');
    var clb = sectionHead('<img src="assets/logos/claude.svg" alt="">', 'Claude', ready ? ready + ' dùng được' : 'chưa có cái nào', ready ? 'green' : 'red', shLink('#/ai', 'Chi tiết')) + cls.map(clRow).join('');
    html += cls.length ? g3(blk(2, hero, 'hero') + blk(1, clb, ready ? '' : 'red')) : g3(blk(3, hero, 'hero'));
    // row 2: three money tiles
    var bs = core.budgetStatus(S.db, p.y, p.m), bud = bs.length ? '<div class="budget">' + bs.map(function (b) { var pc = b.pct || 0; return '<div><div class="bl"><span>' + h(budgetName(b.budget)) + '</span><span class="num">' + fmtShortVND(b.usedVND) + ' / ' + fmtShortVND(b.budget.monthlyVND) + '</span></div><div class="bar ' + (pc >= 100 ? 'red' : pc >= 80 ? 'amber' : 'green') + '"><i style="width:' + Math.min(100, pc) + '%"></i></div></div>'; }).join('') + '</div>' : '';
    var over100 = bs.some(function (b) { return (b.pct || 0) >= 100; });
    html += g3(
      kpi('Đã chi tháng ' + p.m, (sp.unknown ? '≥ ' : '') + fmtVND(sp.vnd), sp.unknown ? 'chưa tính ' + sp.unknown + ' khoản thiếu tỷ giá' : sp.fromInvoice ? sp.fromInvoice + ' khoản chưa có sao kê' : 'tháng ' + (p.m === 1 ? 12 : p.m - 1) + ': ' + fmtVND(spl.vnd), 's1' + (over100 ? ' red' : ''), 'ledger', 'wallet', bud) +
      kpi('Dự báo tháng ' + p.m, (fm.unknown ? '≥ ' : fm.estimated ? '≈ ' : '') + fmtShortVND(fm.totalVND), (fm.unknown ? fm.unknown + ' khoản chưa có giá · ' : '') + 'đã chi ' + fmtShortVND(fm.actualVND).replace(' triệu', ' tr') + ' + sắp trừ ' + fmtShortVND(fm.upcomingVND).replace(' triệu', ' tr'), 's1', 'ledger', 'trend') +
      kpi('Định kỳ mỗi tháng', (rec.unknown ? '≥ ' : '') + fmtShortVND(rec.monthlyVND), rec.unknown ? 'chưa tính ' + rec.unknown + ' gói/domain chưa có giá' : 'quy năm ≈ ' + fmtShortVND(rec.annualVND), 's1', 'subs', 'subs'));
    // row 3: to-do (decisions, cards, domains, own tasks, unmatched, verify) + savings
    var flat = []; groups.filter(function (g) { return g.items.length; }).forEach(function (g) { g.items.forEach(function (it) { flat.push({ g: g, it: it }); }); });
    var lastG = null, todo = sectionHead('list', 'Việc cần làm', tasks, tasks ? (red ? 'red' : 'amber') : 'green') + (flat.length ? '<div class="tg">' + (S.todoAll.all ? flat : flat.slice(0, 3)).map(function (x) { var hd = x.g !== lastG ? '<div class="tg-h">' + ic(x.g.icon) + '<b>' + h(x.g.title) + '</b><span class="cnt sm ' + x.g.tone + '">' + x.g.items.length + '</span></div>' : ''; lastG = x.g; return hd + x.it; }).join('') +
      (flat.length > 3 ? '<button class="linkbtn" data-act="todoall" data-v="all">' + (S.todoAll.all ? 'Thu gọn' : 'Xem thêm ' + (flat.length - 3) + ' việc') + '</button>' : '') + '</div>' : '');
    if (c.unmatched) todo += '<div class="vline"><span>' + c.unmatched + ' giao dịch ngân hàng chưa khớp với gói nào</span><a class="btn sm" href="#/txns">Khớp ở Sổ chi</a></div>';
    if (vq.length) { var vg = groupBy(vq, function (x) { var pv = x.c === 'domains' ? x.rec.registrarId : x.rec.providerId; return pv || (x.c + ':' + x.rec.id); });
      todo += '<div class="vline"><span>' + vq.length + ' dòng ở ' + vg.length + ' nhà cung cấp cần bạn gửi ảnh hoặc bấm “Đúng rồi”</span><span class="logos">' + vg.slice(0, 6).map(function (g) { var pv = get('providers', g[0]); return '<span class="pchip">' + (pv ? provTile(pv.id) : logoOf(g[1][0].c, g[1][0].rec)) + h(pv ? pv.name.replace(' API Platform', '').replace(' Registrar', '') : label(g[1][0].c, g[1][0].rec)) + '</span>'; }).join('') + '</span><a class="btn sm" href="#/verify">Xác minh</a></div>'; }
    if (!tasks) todo += okLine();
    var hints = core.savingsHints(S.db), hs = hints.filter(function (x) { return x.kind !== 'no_website'; }), nNoWeb = hints.length - hs.length;
    var save = sectionHead('trend', 'Gợi ý cắt giảm', hs.length || null, hs.length ? 'amber' : '', shLink('#/subs', 'Gói'), null, 'save') +
      (hs.length ? hs.slice(0, 4).map(function (x) { var cc = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(cc, r), h(r.name), h(x.why), x.monthlyVND ? '≈ ' + fmtShortVND(x.monthlyVND) + '<small>mỗi tháng</small>' : '', cc + ':' + r.id); }).join('') : okLine('Chưa thấy khoản nào nên cắt')) +
      (nNoWeb ? '<p class="muted" style="margin:10px 0 0;font-weight:700">' + nNoWeb + ' domain chưa gắn website: xem ở trang Gói.</p>' : '');
    html += g3(blk(2, todo, tasks ? (red ? 'red' : 'amber') : '') + blk(1, save));
    return html;
  }
  // "Cần bạn làm": red groups first, each row = logo + what + when/amount + one action
  function todoGroups() {
    var t = now(), dec = core.renewalDecisions(S.db, t), out = [];
    function row(logo, what, sub, acts, open) { return '<div class="trow"' + (open ? ' data-open="' + h(open) + '"' : '') + '>' + logo + '<div class="tw"><b>' + what + '</b><small title="' + h(String(sub).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) + '">' + sub + '</small></div><span class="acts">' + acts + '</span></div>'; }
    var decide = dec.pending.map(function (x) {
      var mon = x.c === 'subscriptions' ? core.monthlyVND(S.db, x.rec).vnd : x.vnd ? x.vnd / 12 : null;
      return row(logoOf(x.c, x.rec), h(x.rec.name), fmtDate(x.at) + ' · ' + (x.money ? h(fmtMoney(x.money)) : '—') + (mon ? ' ≈ ' + fmtShortVND(mon) + '/tháng' : '') + ' · ' + dueChip(x.at),
        '<button class="btn sm keep" data-act="decide" data-ref="' + x.c + ':' + h(x.rec.id) + '" data-v="keep" data-for="' + x.when + '">Giữ</button><button class="btn sm dropb" data-act="decide" data-ref="' + x.c + ':' + h(x.rec.id) + '" data-v="drop" data-for="' + x.when + '">Bỏ</button>', x.c + ':' + x.rec.id);
    });
    out.push({ k: 'decide', title: 'Quyết định gia hạn', icon: 'cal', tone: 'amber', items: decide });
    var off = dec.todos.map(function (x) {
      var pv = get('providers', x.c === 'domains' ? x.rec.registrarId : x.rec.providerId);
      return x.todo === 'turn_off' ? row(logoOf(x.c, x.rec), 'Tắt tự gia hạn: ' + h(x.rec.name), 'trên ' + h(pv ? pv.name : 'trang nhà cung cấp') + ' trước ' + fmtDate(x.at) + ' · ' + dueChip(x.at), extBtn(x.c === 'domains' ? pv && pv.billingUrl : subUrl(x.rec), 'Mở trang') + '<button class="btn sm" data-act="turned-off" data-ref="' + x.c + ':' + h(x.rec.id) + '">Đã tắt</button>', x.c + ':' + x.rec.id)
        : row(logoOf(x.c, x.rec), 'Gia hạn tay: ' + h(x.rec.name), 'tự gia hạn đang tắt, hết hạn ' + fmtDate(x.at) + ' · ' + dueChip(x.at), extBtn(pv && pv.billingUrl, 'Mở trang'), x.c + ':' + x.rec.id);
    });
    var cards = [];
    core.cardRisks(S.db, t).forEach(function (r) {
      r.providers.forEach(function (g) {
        var pv = get('providers', g.providerId), first = g.firstAt;
        cards.push(row('<span class="logo">' + pmLogo(r.pm) + '</span>', h(r.pm.label) + ' hết hạn ' + d2(r.pm.expMonth) + '/' + r.pm.expYear + ' → sửa ở ' + h(pv ? pv.name : '?'),
          g.items.length + ' khoản' + (first ? ' · lần trừ đầu ' + fmtDate(first) : '') + ': ' + h(g.items.map(function (i) { return i.rec.name; }).slice(0, 2).join(', ')) + (g.items.length > 2 ? '…' : ''), extBtn(pv && pv.billingUrl, 'Mở trang thanh toán của ' + (pv ? pv.name : '')), 'providers:' + (g.providerId || '')));
      });
    });
    out.push({ k: 'cards', title: 'Thẻ sắp làm hỏng lần trừ tiền', icon: 'cards', tone: cards.length && core.cardRisks(S.db, t).some(function (r) { return r.soon; }) ? 'red' : 'amber', items: cards });
    var lose = core.renewals(S.db, t, t + 60 * core.DAY).filter(function (e) { return e.kind === 'domain_expires' && e.domain.autoRenew !== true && decisionOf('domains', e.domain) !== 'drop'; }).map(function (e) {
      var pv = get('providers', e.domain.registrarId);
      return row(logoOf('domains', e.domain), h(e.domain.name), 'hết hạn ' + fmtDate(e.at) + ' · ' + (e.domain.autoRenew === false ? 'tự gia hạn TẮT' : 'chưa biết có tự gia hạn không') + ' · ' + dueChip(e.at), extBtn(pv && pv.billingUrl, 'Mở trang của ' + (pv ? pv.name : '')), 'domains:' + e.domain.id);
    });
    out.push({ k: 'lose', title: 'Domain sắp mất', icon: 'domains', tone: 'red', items: lose });
    var mine = [];
    S.db.subscriptions.forEach(function (s) { if (s.todo) mine.push(row(logoOf('subscriptions', s), h(s.name) + ': ' + h(s.todo), h(s.todoNote || 'Việc bạn tự làm trên trang của nhà cung cấp'), extBtn(subUrl(s), 'Mở trang') + '<button class="btn sm" data-act="todo-done" data-ref="subscriptions:' + h(s.id) + '">Xong</button>', 'subscriptions:' + s.id)); });
    core.renewals(S.db, t, t + core.DAY).forEach(function (e) { if (e.kind === 'overdue') mine.push(row(logoOf('subscriptions', e.sub), h(e.sub.name) + ': đã qua ngày gia hạn', fmtDate(e.at) + ' · gửi ảnh trang Billing để app cập nhật ngày mới', extBtn(subUrl(e.sub), 'Mở trang'), 'subscriptions:' + e.sub.id)); });
    var risks = riskRows(true), riskRed = core.concentrationRisks(S.db, t, S.info || {}).some(function (r) { return r.level === 'red'; });
    out.push({ k: 'risk', title: 'Rủi ro dồn một chỗ', icon: 'alert', tone: riskRed ? 'red' : 'amber', items: risks });
    out.push({ k: 'mine', title: 'Việc bạn tự làm', icon: 'check', tone: 'amber', items: off.concat(mine) });
    return out.sort(function (a, b) { return (b.tone === 'red' && b.items.length ? 1 : 0) - (a.tone === 'red' && a.items.length ? 1 : 0); });
  }
  function pmLogo(p) { return p.network === 'mastercard' ? '<img src="assets/logos/mastercard.svg" alt="Mastercard">' : p.network === 'visa' ? '<img src="assets/logos/visa.svg" alt="Visa">' : ic('cards'); }
  function budgetName(b) { return b.scope === 'category' ? (L.cat[b.key] || b.key) : b.scope === 'project' ? label('projects', get('projects', b.key)) : (L.scope[b.key] || b.key); }
  function kpi(k, v, s, cls, href, icon, extra) { return '<div class="kpi ' + (cls || '') + '"' + (href ? ' style="cursor:pointer" data-go="' + href + '"' : '') + '><span class="kic">' + ic(icon || 'wallet') + '</span><div class="k">' + h(k) + '</div><div class="v num">' + h(v) + '</div><div class="s" title="' + h(s) + '">' + h(s) + '</div>' + (extra || '') + '</div>'; }
  var CL_IC = { ready: 'check', low: 'alert', limited: 'alert', likely_reset: 'refresh', no_pct: 'search', no_data: 'search' };
  function claudeCard(x, pick) {
    var st = x.st, pct = st.pct, plan = x.sub ? (x.sub.tier || x.sub.plan) : null;
    var name = x.email ? x.email.address : (x.a.handle || x.a.id);
    var bar = pct == null ? '<div class="bar"><i style="width:0"></i></div><div class="pct"><span>' + (st.state === 'likely_reset' ? 'Đã qua mốc reset ' + fmtDT(st.lastResetAt) : 'Chưa có % từ ảnh') + '</span></div>' :
      '<div class="bar ' + (pct >= 90 ? 'red' : pct >= 75 ? 'amber' : 'green') + '"><i style="width:' + pct + '%"></i></div><div class="pct"><span>Tuần này đã dùng</span><span class="num">' + pct + '%</span></div>';
    var reset = st.resetAt ? '<div class="reset"><small>' + (st.state === 'limited' || st.state === 'low' ? 'Mở lại hạn mức sau' : 'Reset tuần sau') + '</small><span class="cd num" data-until="' + st.resetAt + '">' + countdown(st.resetAt) + '</span><small>' + WD[core.vn(st.resetAt).wd] + ' ' + fmtDate(st.resetAt, false) + ' ' + d2(core.vn(st.resetAt).h) + ':' + d2(core.vn(st.resetAt).mi) + (st.estimated ? ' (ước tính)' : '') + '</small></div>' : '<div class="reset"><small>Chưa biết giờ reset</small></div>';
    var lr = st.obs && (st.obs.limitResets || []).filter(function (y) { return !y.expiresAt || core.parseT(y.expiresAt) > now(); });
    if (lr && lr.length) reset += '<div><span class="chip teal" title="Lượt reset miễn phí trong Settings > Usage > Limit resets">' + lr.length + ' lượt ' + h(lr[0].kind) + ' · hết hạn ' + fmtD(lr[0].expiresAt) + '</span></div>';
    var obs = st.obs ? 'Ảnh ngày ' + fmtD(st.obs.observedAt) + (st.obs._meta && st.obs._meta.status !== 'verified' ? ' · chưa xác minh' : '') : 'Chưa có ảnh Usage';
    var acts = '<span class="acts">' + copyBtn(x.email && x.email.address, 'Chép email') + extBtn('https://claude.ai/settings/usage', 'Mở trang Usage') + '<button class="ib" data-act="new-obs" data-v="' + h(x.a.id) + '" title="Ghi % usage mới" aria-label="Ghi % usage mới">' + ic('pen') + '</button></span>';
    return '<div class="cl' + (pick ? ' pick' : '') + '" data-st="' + st.state + '" data-open="accounts:' + h(x.a.id) + '"><div class="top-row"><span class="pill">' + ic(CL_IC[st.state] || 'check') + L.cl[st.state] + '</span>' + (pick ? '<span class="use">Dùng cái này</span>' : '') + '</div>' +
      '<div class="who">' + logoImg('claude', 'lg') + '<div style="min-width:0"><div class="em" title="' + h(name) + '">' + h(name) + '</div>' + (plan ? '<small class="plan">' + h(plan) + '</small>' : '') + '</div></div>' + bar + reset + '<div class="foot"><small class="muted" style="font-size:12px" title="' + h(st.obs && st.obs.note || '') + '">' + h(obs) + '</small>' + acts + '</div></div>';
  }
  function renewalRow(e) {
    var s = e.sub, d = e.domain, name = s ? s.name : d.name;
    var what = e.kind === 'overdue' ? 'Đã qua ngày gia hạn, chưa có ảnh/sao kê xác nhận' : e.kind === 'domain_expires' ? 'Domain hết hạn' : e.kind === 'domain_autorenew' ? 'Domain tự gia hạn' : (s.cycle ? 'Gia hạn theo ' + (s.cycle === 'term' ? s.termMonths + ' tháng' : L.cycle[s.cycle] || s.cycle) : 'Chu kỳ chưa rõ') + (s._meta && s._meta.status !== 'verified' ? ' · chưa xác minh' : '');
    return '<tr data-open="' + (s ? 'subscriptions:' + h(s.id) : 'domains:' + h(d.id)) + '"><td class="first"><div class="row" style="gap:10px;flex-wrap:nowrap">' + (s ? logoOf('subscriptions', s) : logoOf('domains', d)) + '<div><span class="nm">' + h(name) + '</span><small>' + h(what) + '</small></div></div></td>' +
      '<td><div class="num" style="font-weight:800">' + fmtDate(e.at) + '</div>' + dueChip(e.at) + '</td><td class="r">' + (e.money ? moneyCell(e.money) : '<span class="muted">' + (s && s.cycle === 'usage' ? 'theo mức dùng' : '—') + '</span>') + '</td><td>' + pmChip(s ? s.paymentMethodId : d.paymentMethodId) + '</td></tr>';
  }

  // ---------- AI: row 1 = Claude accounts (1 each); row 2 = rotation (2) + resets (1); row 3 = all AI plans (3) ----------
  function vAI() {
    var cls = claudeAccounts(), ready = cls.filter(function (x) { return x.st.state === 'ready'; }).length, subs = S.db.subscriptions.filter(function (s) { return s.category === 'ai' && ['canceled', 'expired'].indexOf(s.status) < 0; });
    var html = pageHead('AI & Claude', h(ready + ' trên ' + cls.length + ' tài khoản Claude dùng được ngay. Giờ reset lấy từ ảnh Settings > Usage.'), '<button class="btn" data-act="new-obs">' + ic('plus') + 'Ghi % usage mới</button><button class="btn pri" data-act="new" data-c="subscriptions">' + ic('plus') + 'Thêm gói</button>');
    html += g3('<div class="s3">' + sectionHead('<img src="assets/logos/claude.svg" alt="">', 'Tài khoản Claude', cls.length, '') + '</div>' + cls.map(function (x, i) { return '<div class="s1">' + claudeCard(x, i === 0 && x.st.state === 'ready') + '</div>'; }).join(''), 'stretch');
    var rot = cls.filter(function (x) { return x.a.notes && /luân phiên/i.test(x.a.notes); });
    var rs = cls.filter(function (x) { return x.st.resetAt; }).sort(function (a, b) { return a.st.resetAt - b.st.resetAt; });
    var resets = sectionHead('refresh', 'Giờ reset sắp tới', rs.length || null, '', null, null, 'claude') + (rs.length ? rs.map(function (x) { var r = x.st.resetAt, v = core.vn(r); return lrow(logoImg('claude'), h(x.email ? x.email.address.replace(/@.*/, '') : x.a.handle), h(WD[v.wd] + ' ' + fmtDate(r, false) + ' ' + d2(v.h) + ':' + d2(v.mi) + (x.st.estimated ? ' (ước tính)' : '')), h(countdown(r)), 'accounts:' + x.a.id); }).join('') : okLine('Chưa có giờ reset nào'));
    if (rot.length) html += g3(blk(2, sectionHead('refresh', 'Lịch luân phiên', rot.length, '', null, null, 'claude') + rot.map(function (x) { return lrow(logoImg('claude'), h(x.email ? x.email.address : x.a.handle), h(x.a.notes), '', 'accounts:' + x.a.id); }).join('')) + blk(1, resets));
    else html += g3(blk(3, resets));
    var t = subsTable('ai', subs);
    return html + g3(blk(3, sectionHead('ai', 'Tất cả gói AI', subs.length, '') + toolbar('ai', [], 'gói') + t, 'flat'));
  }
  // ---------- subscriptions ----------
  function subsTable(key, subs) {
    var q = inQueue();
    return tbl({ key: key, rows: subs, pick: true, csv: 'subscriptions', id: function (s) { return s.id; }, open: function (s) { return 'subscriptions:' + s.id; },
      text: function (s) { var a = get('accounts', s.accountId), e = a && get('emails', a.loginEmailId); return [s.name, s.plan, (get('providers', s.providerId) || {}).name, e && e.address, L.cat[s.category], L.sub[s.status]].join(' '); },
      cols: [
        { k: 'name', h: 'Gói', cls: 'first', sort: function (s) { return s.name.toLowerCase(); }, cell: function (s) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoOf('subscriptions', s) + '<div style="min-width:0"><span class="nm" title="' + h(s.name) + '">' + h(s.name) + unvDot('subscriptions', s, q) + '</span><small>' + (s.status !== 'active' ? '<span class="chip ' + (s.status === 'canceling' ? 'amber' : s.status === 'unknown' ? 'red' : '') + '">' + (L.sub[s.status] || s.status) + '</span> ' : '') + h((get('providers', s.providerId) || {}).name || '') + (s.category ? ' · ' + (L.cat[s.category] || s.category) : '') + '</small></div></div>'; } },
        { k: 'acct', h: 'Tài khoản', cls: 'cap', cell: function (s) { var acc = get('accounts', s.accountId), em = acc && get('emails', acc.loginEmailId); return em ? copyable(em.address) : acc ? h(label('accounts', acc)) : '<span class="muted">—</span>'; } },
        { k: 'next', h: 'Gia hạn', sort: function (s) { return core.parseT(s.nextRenewalAt) || core.parseT(s.cancelsAt); }, cell: function (s) { var nr = core.parseT(s.nextRenewalAt), cn = core.parseT(s.cancelsAt); return nr ? '<div class="num" style="font-weight:800">' + fmtDate(nr) + '</div>' + (['active', 'trial'].indexOf(s.status) >= 0 ? dueChip(nr) : '') : cn ? '<div class="num">' + fmtDate(cn) + '</div><small>hủy từ ngày này</small>' : '<span class="muted">—</span>'; } },
        { k: 'price', h: 'Giá / kỳ', cls: 'r', sort: function (s) { return core.monthlyVND(S.db, s).vnd || null; }, cell: function (s) { var m = s.expectedRenewal || s.price, cyc = s.cycle ? '/' + (s.cycle === 'term' ? s.termMonths + ' tháng' : L.cycle[s.cycle] || s.cycle) : ''; if (!m || m.amount == null) return '<span class="muted">—</span>'; var v = m.currency && m.currency !== 'VND' ? core.toVND(S.db, m, null).vnd : null; return '<b class="num">' + h(fmtMoney(m)) + '</b> <span class="muted" style="font-weight:800">' + h(cyc) + '</span>' + (v != null ? '<small class="num">≈ ' + fmtVND(v) + '</small>' : ''); } },
        { k: 'pm', h: 'Thẻ', sort: function (s) { return s.paymentMethodId; }, cell: function (s) { return pmChip(s.paymentMethodId); } },
        { k: 'dec', h: 'Quyết định', cell: function (s) { return ['active', 'trial'].indexOf(s.status) >= 0 && ['yearly', 'term', 'quarterly'].indexOf(s.cycle) >= 0 ? decideSeg('subscriptions', s) : '<span class="muted">—</span>'; } }],
      bulk: bulkCommon(key).concat([bulkSelect(key, 'status', 'Đổi trạng thái…', Object.keys(L.sub).map(function (k) { return [k, L.sub[k]]; })), bulkSelect(key, 'paymentMethodId', 'Gắn thẻ…', pmOpts()), bulkSelect(key, 'scope', 'Công việc / Cá nhân…', [['business', 'Công việc'], ['personal', 'Cá nhân']]), bulkDelete(key)]),
      empty: 'Không có gói nào ở bộ lọc này.' });
  }
  // ---------- Gói: row 1 = 3 money tiles; row 2 = decide keep/drop (hero, 2) + savings (1); row 3 = all plans (3) ----------
  function vSubs() {
    var st = tbState('subs', { status: 'live', cat: '', pm: '' }), t = now(), q = inQueue(), dec = {};
    var decs = core.renewalDecisions(S.db, t).pending;
    decs.forEach(function (x) { if (x.c === 'subscriptions') dec[x.rec.id] = 1; });
    var base = S.db.subscriptions.filter(function (s) {
      if (st.status === 'live' && ['active', 'trial', 'canceling', 'paused', 'unknown'].indexOf(s.status) < 0) return false;
      if (st.status && st.status !== 'live' && s.status !== st.status) return false;
      if (st.cat && s.category !== st.cat) return false; if (st.pm && s.paymentMethodId !== st.pm) return false; return true;
    }).sort(function (a, b) { return (core.parseT(a.nextRenewalAt) || core.parseT(a.cancelsAt) || 9e15) - (core.parseT(b.nextRenewalAt) || core.parseT(b.cancelsAt) || 9e15); });
    var CH = [{ k: 'soon', label: 'Gia hạn ≤ 30 ngày', tone: 'amber', f: function (s) { var n = core.parseT(s.nextRenewalAt); return n != null && n - t <= 30 * core.DAY && n >= t - core.DAY; } },
      { k: 'undec', label: 'Chưa quyết', tone: 'amber', f: function (s) { return !!dec[s.id]; } },
      { k: 'nocycle', label: 'Chưa rõ chu kỳ', f: function (s) { return !s.cycle; } },
      { k: 'unv', label: 'Chưa xác minh', f: function (s) { return !!q['subscriptions:' + s.id]; } }];
    var rows = applyChips('subs', base, CH), rec = core.recurring(S.db), table = subsTable('subs', rows);
    var sel = function (k, ph, opts) { return '<select class="fsel" data-tsel="subs.' + k + '"><option value="">' + ph + '</option>' + opts.map(function (o) { return '<option value="' + h(o[0]) + '"' + (st[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
    var html = pageHead('Gói dịch vụ', null, '<button class="btn pri" data-act="new" data-c="subscriptions">' + ic('plus') + 'Thêm gói</button>');
    html += g3(
      kpi('Định kỳ mỗi tháng', (rec.unknown ? '≥ ' : '≈ ') + fmtShortVND(rec.monthlyVND), 'gồm phí domain', 's1', null, 'wallet') +
      kpi('Quy năm', (rec.unknown ? '≥ ' : '≈ ') + fmtShortVND(rec.annualVND), 'nếu giữ mọi gói đang chạy', 's1', null, 'trend') +
      kpi('Chưa rõ giá', rec.unknown + ' gói/domain', rec.unknown ? 'không được cộng vào hai số bên trái, nên số thật cao hơn' : 'mọi gói đều có giá', 's1' + (rec.unknown ? ' amber' : ''), null, 'alert'));
    // decide: plans renewing within 30 days that still need Keep / Drop
    var soon = decs.filter(function (x) { return x.c === 'subscriptions' && x.at - t <= 30 * core.DAY; });
    var decide = sectionHead('cal', 'Cần quyết Giữ / Bỏ trong 30 ngày', soon.length || null, soon.length ? 'amber' : 'green') + (soon.length ? soon.map(function (x) {
      return lrow(logoOf('subscriptions', x.rec), h(x.rec.name), h(fmtDate(x.at)) + ' · ' + (x.money ? h(fmtMoney(x.money)) : '—') + ' · ' + dueChip(x.at), decideSeg('subscriptions', x.rec), 'subscriptions:' + x.rec.id);
    }).join('') : okLine('Không có gói nào cần quyết trong 30 ngày tới'));
    var hints = core.savingsHints(S.db), hs = S.hintsAll ? hints : hints.filter(function (x) { return x.kind !== 'no_website'; }).slice(0, 6), nNoWeb = hints.filter(function (x) { return x.kind === 'no_website'; }).length;
    var save = sectionHead('trend', 'Gợi ý cắt giảm', hints.length || null, hints.length ? 'amber' : '', nNoWeb ? '<button class="linkbtn" data-act="hintsall">' + (S.hintsAll ? 'Thu gọn' : 'Thêm ' + nNoWeb + ' domain') + '</button>' : '', null, 'save') +
      (hs.length ? hs.map(function (x) { var c = x.sub ? 'subscriptions' : 'domains', r = x.sub || x.domain; return lrow(logoOf(c, r), h(r.name), h(x.why), x.monthlyVND ? '≈ ' + fmtShortVND(x.monthlyVND) + '<small>mỗi tháng</small>' : '', c + ':' + r.id); }).join('') : okLine('Chưa thấy khoản nào nên cắt'));
    html += g3(blk(2, decide, 'hero') + blk(1, save));
    html += g3(blk(3, sectionHead('subs', 'Tất cả gói', rows.length, '') + toolbar('subs', CH, 'gói', sel('status', 'Mọi trạng thái', [['live', 'Đang dùng + sắp hủy']].concat(Object.keys(L.sub).map(function (k) { return [k, L.sub[k]]; }))) + sel('cat', 'Mọi nhóm', Object.keys(L.cat).map(function (k) { return [k, L.cat[k]]; })) + sel('pm', 'Mọi thẻ', pmOpts())) + table, 'flat'));
    return html;
  }

  // ---------- Tài khoản: row 1 = 3 tiles; row 2 = email -> accounts (2) + cards (1); row 3 = all accounts (3) ----------
  function vAccounts() {
    var by = S.acctBy === 'email' ? 'account' : S.acctBy, q = inQueue(), t = now();
    var html = pageHead('Tài khoản & Email', null, '<button class="btn" data-act="new" data-c="emails">' + ic('plus') + 'Thêm email</button><button class="btn pri" data-act="new" data-c="accounts">' + ic('plus') + 'Thêm tài khoản</button>');
    var no2fa = S.db.emails.filter(function (e) { return e.twoFA !== 'on'; }).length, bad = S.db.accounts.filter(function (a) { return ['restricted', 'suspended', 'recovering'].indexOf(a.status) >= 0; }).length;
    var risks = core.cardRisks(S.db, t), nRisk = risks.reduce(function (n, r) { return n + r.providers.length; }, 0);
    html += g3(
      kpi('Email', S.db.emails.length + ' email', no2fa ? no2fa + ' email chưa bật 2FA hoặc chưa rõ' : 'mọi email đã bật 2FA', 's1' + (no2fa ? ' amber' : ''), null, 'accounts') +
      kpi('Tài khoản', S.db.accounts.length + ' tài khoản', bad ? bad + ' tài khoản bị hạn chế hoặc khóa' : 'không có tài khoản nào bị khóa', 's1' + (bad ? ' red' : ''), null, 'accounts') +
      kpi('Thẻ thanh toán', S.db.paymentMethods.length + ' thẻ', nRisk ? nRisk + ' nhà cung cấp sẽ trừ vào thẻ sắp hết hạn' : 'không thẻ nào sắp hết hạn', 's1' + (nRisk ? ' red' : ''), null, 'cards'));
    var et = tbl({ key: 'emails', rows: S.db.emails, csv: null, id: function (e) { return e.id; }, open: function (e) { return 'emails:' + e.id; }, text: function (e) { return e.address; },
      cols: [{ k: 'addr', h: 'Email', sort: function (e) { return e.address; }, cell: function (e) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + logoImg('gmail') + copyable(e.address) + '</div>'; } },
        { k: 'accs', h: 'Tài khoản dùng email này', sort: function (e) { return S.db.accounts.filter(function (a) { return a.loginEmailId === e.id; }).length; }, cell: function (e) { var accs = S.db.accounts.filter(function (a) { return a.loginEmailId === e.id || a.recoveryEmailId === e.id; }); return accs.length ? accs.map(function (a) { return '<span class="chip acc-chip">' + provTile(a.providerId, a.platform).replace('class="logo', 'class="logo xs').replace('class="tile', 'class="tile xs') + h(label('accounts', a)) + '</span>'; }).join('') : '<span class="muted">—</span>'; } },
        { k: '2fa', h: '2FA', sort: function (e) { return e.twoFA; }, cell: function (e) { return twoFAChip(e.twoFA); } }] });
    var cards = sectionHead('cards', 'Thẻ thanh toán', S.db.paymentMethods.length, '') + S.db.paymentMethods.map(function (pm) {
      var n = S.db.subscriptions.filter(function (s) { return s.paymentMethodId === pm.id && ['active', 'trial', 'canceling'].indexOf(s.status) >= 0; }).length + S.db.domains.filter(function (d) { return d.paymentMethodId === pm.id && ['closed', 'expired'].indexOf(d.status) < 0; }).length;
      var rk = risks.find(function (r) { return r.pm.id === pm.id; });
      return lrow('<span class="logo">' + pmLogo(pm) + '</span>', h(pm.label), (pm.expMonth ? 'hết hạn ' + d2(pm.expMonth) + '/' + pm.expYear : 'chưa biết ngày hết hạn') + (rk ? ' · <span class="chip red">sắp hỏng lần trừ</span>' : ''), n + '<small>gói, domain</small>', 'paymentMethods:' + pm.id);
    }).join('');
    html += g3(blk(2, sectionHead('accounts', 'Email và tài khoản dùng nó', S.db.emails.length, '', null, null, 'acct') + toolbar('emails', [], 'email') + et, 'flat') + blk(1, cards, nRisk ? 'red' : ''));
    var CH = [{ k: '2fa', label: '2FA tắt hoặc chưa rõ', tone: 'red', f: function (a) { return a.twoFA !== 'on'; } },
      { k: 'bad', label: 'Bị hạn chế / khóa', tone: 'red', f: function (a) { return ['restricted', 'suspended', 'recovering'].indexOf(a.status) >= 0; } },
      { k: 'noemail', label: 'Chưa biết email', f: function (a) { return !a.loginEmailId; } },
      { k: 'unv', label: 'Chưa xác minh', f: function (a) { return !!q['accounts:' + a.id]; } }];
    var rows = applyChips('accounts', S.db.accounts.slice().sort(function (a, b) { return String(a.platform || '').localeCompare(String(b.platform || '')); }), CH);
    var grp = by === 'platform' ? function (a) { var k = cap(a.platform || 'khác'); return { k: k, html: '<span class="gh">' + provTile(a.providerId, a.platform) + '<b>' + h(k) + '</b></span>' }; } :
      by === 'project' ? function (a) { var p = a.projectIds && a.projectIds[0] && get('projects', a.projectIds[0]); var k = p ? p.name : 'Chưa gắn dự án'; return { k: k, html: '<span class="gh">' + ic('projects') + '<b>' + h(k) + '</b></span>' }; } : null;
    if (by === 'project') rows = rows.slice().sort(function (a, b) { var x = a.projectIds && a.projectIds[0] || '~', y = b.projectIds && b.projectIds[0] || '~'; return x < y ? -1 : x > y ? 1 : 0; });
    var table = tbl({ key: 'accounts', rows: rows, pick: true, csv: 'accounts', group: grp, id: function (a) { return a.id; }, open: function (a) { return 'accounts:' + a.id; },
      text: function (a) { var e = get('emails', a.loginEmailId); return [a.handle, a.platform, e && e.address, (get('providers', a.providerId) || {}).name].join(' '); },
      cols: [{ k: 'acc', h: 'Tài khoản', sort: function (a) { return String(a.handle || '').toLowerCase(); }, cell: function (a) { var e = get('emails', a.loginEmailId); return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + provTile(a.providerId, a.platform) + '<div><span class="nm">' + h(a.handle || (e && e.address) || a.id) + unvDot('accounts', a, q) + '</span><small>' + h(cap(a.platform || (get('providers', a.providerId) || {}).name || '')) + '</small></div>' + (a.profileUrl ? extBtn(a.profileUrl, 'Mở hồ sơ') : '') + '</div>'; } },
        { k: 'em', h: 'Email đăng nhập', sort: function (a) { var e = get('emails', a.loginEmailId); return e ? e.address : null; }, cell: function (a) { var e = get('emails', a.loginEmailId); return e ? '<span class="copyable">' + link('emails', e.id) + copyBtn(e.address, 'Chép email') + '</span>' : '<span class="muted">chưa biết</span>'; } },
        { k: 'st', h: 'Trạng thái', sort: function (a) { return a.status; }, cell: function (a) { return '<span class="chip ' + (a.status === 'active' ? 'green' : ['restricted', 'suspended'].indexOf(a.status) >= 0 ? 'red' : '') + '">' + (L.acct[a.status] || '—') + '</span>'; } },
        { k: '2fa', h: '2FA', sort: function (a) { return a.twoFA; }, cell: function (a) { return twoFAChip(a.twoFA); } },
        { k: 'proj', h: 'Dự án', cell: function (a) { return (a.projectIds || []).map(function (p) { return '<span class="chip">' + h(label('projects', get('projects', p))) + '</span>'; }).join(' ') || '<span class="muted">—</span>'; } }],
      bulk: bulkCommon('accounts').concat([bulkSelect('accounts', 'twoFA', '2FA…', [['on', 'Bật'], ['off', 'Tắt'], ['unknown', 'Chưa rõ']]), bulkSelect('accounts', 'status', 'Đổi trạng thái…', Object.keys(L.acct).map(function (k) { return [k, L.acct[k]]; })), bulkDelete('accounts')]) });
    var tabs = '<div class="viewsw">' + [['account', 'Theo tài khoản'], ['platform', 'Theo nền tảng'], ['project', 'Theo dự án']].map(function (x) { return '<button data-act="acctby" data-v="' + x[0] + '" class="' + (by === x[0] ? 'on' : '') + '">' + x[1] + '</button>'; }).join('') + '</div>';
    html += g3(blk(3, sectionHead('accounts', 'Tất cả tài khoản', rows.length, '', tabs) + toolbar('accounts', CH, 'tài khoản') + table, 'flat'));
    return html;
  }
  function twoFAChip(v) { return v === 'on' ? '<span class="chip green">Bật</span>' : v === 'off' ? '<span class="chip red">Tắt</span>' : '<span class="chip">Chưa rõ</span>'; }
  function groupBy(arr, f) { var m = {}, o = []; arr.forEach(function (x) { var k = f(x); if (!m[k]) { m[k] = []; o.push(k); } m[k].push(x); }); return o.map(function (k) { return [k, m[k]]; }); }

  // ---------- domains & websites ----------
  // ---------- Domain: row 1 = 3 tiles; row 2 = domains by expiry month (cards, or the full table) (3); row 3 = websites (3) ----------
  function vDomains() {
    var t = now(), st = tbState('domains', { reg: '' }), q = inQueue(), web = {}, undec = {};
    S.db.websites.forEach(function (w) { if (w.domainId) web[w.domainId] = w; });
    core.renewalDecisions(S.db, t).pending.forEach(function (x) { if (x.c === 'domains') undec[x.rec.id] = 1; });
    var gone = function (d) { return ['closed', 'expired'].indexOf(d.status) >= 0; };
    var exp = function (d) { return core.parseT(d.expiresAt); };
    var regs = S.db.providers.filter(function (p) { return p.kind === 'registrar'; });
    var all = S.db.domains.filter(function (d) { return !st.reg || d.registrarId === st.reg; });
    var CH = [{ k: 'off', label: 'Tắt tự gia hạn', tone: 'red', f: function (d) { return d.autoRenew === false && !gone(d); } },
      { k: 'd90', label: 'Hết hạn ≤ 90 ngày', tone: 'amber', f: function (d) { var e = exp(d); return !gone(d) && e != null && e - t <= 90 * core.DAY; } },
      { k: 'undec', label: 'Chưa quyết', tone: 'amber', f: function (d) { return !!undec[d.id]; } },
      { k: 'noweb', label: 'Chưa có website', f: function (d) { return !gone(d) && !web[d.id]; } },
      { k: 'unv', label: 'Chưa xác minh', f: function (d) { return !!q['domains:' + d.id]; } },
      { k: 'gone', label: 'Đã bỏ', f: gone }];
    var base = all.filter(function (d) { return tbState('domains').chips.gone || !gone(d); }).sort(function (a, b) { return (exp(a) || 9e15) - (exp(b) || 9e15); });
    var rows = applyChips('domains', base, CH);
    var live = S.db.domains.filter(function (d) { return !gone(d); });
    var yr = core.renewals(S.db, t, t + 365 * core.DAY).filter(function (e) { return e.domain || (e.sub && e.sub.category === 'domain'); });
    var yrVND = yr.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), nOff = S.db.domains.filter(CH[0].f).length, n90 = S.db.domains.filter(CH[1].f).length, noPrice = live.filter(function (d) { return !d.renewalPrice; }).length;
    var vnd = function (d) { return d.renewalPrice ? core.toVND(S.db, d.renewalPrice, null).vnd : null; };
    var mkey = function (d) { var e = exp(d); return e ? core.isoVN(e).slice(0, 7) : 'x'; };
    var groupsTotal = {};
    rows.forEach(function (d) { var g = groupsTotal[mkey(d)] || (groupsTotal[mkey(d)] = { n: 0, vnd: 0 }); g.n++; g.vnd += vnd(d) || 0; });
    var table = tbl({ key: 'domains', rows: rows, pick: true, csv: 'domains', id: function (d) { return d.id; }, open: function (d) { return 'domains:' + d.id; },
      text: function (d) { return [d.name, (get('providers', d.registrarId) || {}).name, (get('accounts', d.registrarAccountId) || {}).handle, web[d.id] && web[d.id].name].join(' '); },
      group: function (d) { var e = exp(d), k = mkey(d), g = groupsTotal[k]; return { k: k, html: '<span class="gh">' + ic('cal') + '<b>' + (e ? 'Hết hạn tháng ' + core.vn(e).m + '/' + core.vn(e).y : 'Chưa biết ngày hết hạn') + '</b><span class="cnt sm">' + g.n + ' domain' + (g.vnd ? ' · ' + fmtShortVND(g.vnd) : '') + '</span></span>' }; },
      rowCls: function (d) { var e = exp(d); return (d.autoRenew === false && !gone(d) && e != null && e - t <= 90 * core.DAY ? 'redge ' : '') + (gone(d) ? 'dim' : ''); },
      cols: [
        { k: 'name', h: 'Domain', cls: 'first', sort: function (d) { return d.name; }, cell: function (d) {
          var pv = get('providers', d.registrarId), ac = get('accounts', d.registrarAccountId), warn = decisionOf('domains', d) === 'drop' && d.autoRenew === true ? '<small class="warn-l">' + ic('alert') + 'Đã chọn Bỏ nhưng tự gia hạn còn bật: tắt trên ' + h(pv ? pv.name : 'nhà đăng ký') + '</small>' : '';
          return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + provTile(d.registrarId) + '<div><span class="nm">' + h(d.name) + unvDot('domains', d, q) + '</span><small>' + h((pv ? pv.name : '—') + (ac && ac.handle ? ' · ' + ac.handle : '')) + (gone(d) ? ' · đã bỏ' : '') + '</small>' + warn + '</div></div>'; } },
        { k: 'exp', h: 'Hết hạn', sort: exp, cell: function (d) { var e = exp(d); return e ? '<div class="num" style="font-weight:800">' + fmtDate(e) + '</div>' + (gone(d) ? '' : dueChip(e)) : '<span class="muted">—</span>'; } },
        { k: 'auto', h: 'Tự gia hạn', cls: 'nw', sort: function (d) { return d.autoRenew === true ? 1 : d.autoRenew === false ? 0 : null; }, cell: function (d) { return autoChip(d); } },
        { k: 'pm', h: 'Thẻ', sort: function (d) { return d.paymentMethodId; }, cell: function (d) { return pmChip(d.paymentMethodId); } },
        { k: 'price', h: 'Giá gia hạn', cls: 'r', sort: vnd, cell: function (d) { return moneyCell(d.renewalPrice); } },
        { k: 'web', h: 'Website', sort: function (d) { return web[d.id] ? web[d.id].name : null; }, cell: function (d) { return web[d.id] ? h(web[d.id].name) : '<span class="muted">—</span>'; } },
        { k: 'dec', h: 'Quyết định', cell: function (d) { return gone(d) ? '<span class="muted">—</span>' : decideSeg('domains', d); } }],
      bulk: bulkCommon('domains').concat(['<button class="btn sm keep" data-act="bulk" data-t="domains" data-op="keep">Giữ</button><button class="btn sm" data-act="bulk" data-t="domains" data-op="drop">Bỏ</button>', bulkSelect('domains', 'paymentMethodId', 'Gắn thẻ…', pmOpts()), bulkSelect('domains', 'status', 'Đổi trạng thái…', Object.keys(L.dom).map(function (k) { return [k, L.dom[k]]; })), bulkDelete('domains')]) });
    var html = pageHead('Domain & Website', null, '<button class="btn" data-act="new" data-c="websites">' + ic('plus') + 'Thêm website</button><button class="btn" data-act="new" data-c="hostings">' + ic('plus') + 'Thêm hosting</button><button class="btn pri" data-act="new" data-c="domains">' + ic('plus') + 'Thêm domain</button>');
    html += g3(
      kpi('Domain đang giữ', live.length + ' domain', '12 tháng tới gia hạn ≈ ' + fmtShortVND(yrVND) + ' (' + yr.length + ' lần trừ)', 's1', null, 'domains') +
      kpi('Hết hạn trong 90 ngày', n90 + ' domain', nOff ? nOff + ' domain đang tắt tự gia hạn' : 'mọi domain đều tự gia hạn hoặc chưa tới hạn', 's1' + (nOff ? ' red' : n90 ? ' amber' : ''), null, 'cal') +
      kpi('Chưa có giá gia hạn', noPrice + ' domain', noPrice ? 'chưa được cộng vào tiền định kỳ' : 'domain nào cũng có giá', 's1' + (noPrice ? ' amber' : ''), null, 'alert'));
    var view = S.domView || lsGet('stacktally:domview') || 'month';
    var sw = '<div class="viewsw"><button data-act="domview" data-v="month" class="' + (view === 'month' ? 'on' : '') + '">Theo tháng</button><button data-act="domview" data-v="table" class="' + (view === 'table' ? 'on' : '') + '">Bảng đầy đủ</button></div>';
    var reg = '<div class="regtabs" style="padding:0 18px 8px"><button data-act="reg" data-v="" class="' + (!st.reg ? 'on' : '') + '"><span class="tile" style="background:var(--navy)">' + ic('domains') + '</span>Tất cả <span class="n">' + live.length + '</span></button>' + regs.map(function (p) {
      var n = S.db.domains.filter(function (d) { return d.registrarId === p.id && !gone(d); }).length;
      return '<div role="button" tabindex="0" data-act="reg" data-v="' + h(p.id) + '" class="rt-b ' + (st.reg === p.id ? 'on' : '') + '">' + provTile(p.id) + h(p.name.replace(' Registrar', '')) + ' <span class="n">' + n + '</span></div>'; }).join('') + '</div>';
    var body;
    if (view === 'table') body = table;
    else {
      var months = groupBy(rows, mkey);
      body = rows.length ? '<div class="g3 start" style="margin:0;padding:4px 18px 20px">' + months.map(function (g) {
        var k = g[0], ds = g[1], e = exp(ds[0]), tot = groupsTotal[k], far = e == null || e - t > 90 * core.DAY;
        var hot = ds.some(function (d) { return d.autoRenew === false && !gone(d); }) && !far, warm = !far && !hot;
        return '<details class="mc s1 ' + (hot ? 'red' : warm ? 'amber' : '') + '"' + (far ? '' : ' open') + '><summary>' + ic('cal') + '<span>' + (e ? 'Tháng ' + core.vn(e).m + '/' + core.vn(e).y : 'Chưa biết ngày') + '</span><span class="cnt sm' + (hot ? ' red' : warm ? ' amber' : '') + '">' + tot.n + (tot.vnd ? ' · ' + fmtShortVND(tot.vnd) : '') + '</span></summary>' +
          ds.map(function (d) { var x = exp(d), pv = get('providers', d.registrarId); return lrow(provTile(d.registrarId), h(d.name), h((pv ? pv.name.replace(' Registrar', '') : '—') + (x ? ' · ' + fmtDate(x) : '')), autoChip(d), 'domains:' + d.id, gone(d) ? 'dim' : ''); }).join('') + '</details>';
      }).join('') + '</div>' : '<div class="empty">Không có domain nào ở bộ lọc này.</div>';
    }
    html += g3(blk(3, sectionHead('domains', 'Domain theo tháng hết hạn', rows.length, '', sw) + reg + toolbar('domains', CH, 'domain') + body, 'flat'));
    var wt = tbl({ key: 'websites', rows: S.db.websites, pick: true, csv: 'websites', id: function (w) { return w.id; }, open: function (w) { return 'websites:' + w.id; }, text: function (w) { return [w.name, w.url, w.cms].join(' '); },
      cols: [{ k: 'name', h: 'Website', sort: function (w) { return w.name; }, cell: function (w) { return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (/wordpress/i.test(w.cms || '') ? logoImg('wordpress') : '<span class="tile" style="background:var(--teal)">' + ic('domains') + '</span>') + '<div><span class="nm">' + h(w.name) + '</span>' + (w.url ? '<small>' + h(w.url) + '</small>' : '') + '</div>' + (w.url ? extBtn(w.url, 'Mở website') : '') + '</div>'; } },
        { k: 'dom', h: 'Domain', cell: function (w) { return link('domains', w.domainId); } },
        { k: 'host', h: 'Hosting', cell: function (w) { var ho = get('hostings', w.hostingId); return ho ? '<div class="row" style="gap:8px;flex-wrap:nowrap">' + provTile(ho.providerId) + '<div>' + h(ho.name) + '</div></div>' : '<span class="muted">—</span>'; } },
        { k: 'cms', h: 'CMS', sort: function (w) { return w.cms; }, cell: function (w) { return h(w.cms || '—'); } },
        { k: 'proj', h: 'Dự án', cell: function (w) { return link('projects', w.projectId); } },
        { k: 'st', h: 'Trạng thái', sort: function (w) { return w.status; }, cell: function (w) { return L.proj[w.status] || '—'; } }],
      bulk: bulkCommon('websites').concat([bulkDelete('websites')]), empty: 'Chưa có website. Ví dụ: lunabakery.example → hosting nào → CMS WordPress.' });
    html += g3(blk(3, sectionHead('globe', 'Website & hosting', S.db.websites.length, '') + toolbar('websites', [], 'website') + wt, 'flat'));
    return html;
  }
  function autoChip(d) { var a = core.parseT(d.autoRenewAt); return (d.autoRenew === true ? '<span class="chip green">Tự gia hạn</span>' : d.autoRenew === false ? '<span class="chip red" title="Tới ngày hết hạn domain sẽ mất nếu không gia hạn tay">' + ic('alert') + 'Tắt</span>' : '<span class="chip">Chưa rõ</span>') + (a && d.autoRenew === true ? '<small>trừ ' + fmtDate(a) + '</small>' : ''); }
  // ---------- spend chart (Sổ chi): hybrid of bars and the monthly average line ----------
  // One colour per column with its amount on top; selected month amber; next 3 months dashed (from the renewal schedule);
  // dashed line = average of the 3 months before the selected one; category strip of the selected month. Pure SVG, no library.
  function shortTr(v) { if (v == null) return '—'; var a = Math.abs(v); if (a >= 1e6) return (v / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr'; if (a >= 1e3) return Math.round(v / 1e3) + 'k'; return Math.round(v) + 'đ'; }
  function niceStep(x) { if (!(x > 0)) return 1; var p = Math.pow(10, Math.floor(Math.log10(x))); return [1, 2, 5, 10].map(function (m) { return m * p; }).find(function (v) { return v >= x; }); }
  var CAT_CLS = { ai: 'ai', domain: 'domain', hosting: 'hosting', 'wp-license': 'wp', saas: 'saas', email: 'email', social: 'social', other: 'other', none: 'none' };
  function spendChart(f, keep, catName) {
    var open = lsGet('stacktally:chart') !== '0';
    var html = sectionHead('trend', 'Chi qua các tháng', null, '', '<button class="linkbtn" data-act="chart-toggle">' + (open ? 'Thu gọn biểu đồ' : 'Mở biểu đồ') + '</button>');
    if (!open) return { open: false, head: html };
    var t = now(), p = core.vn(t), from = p.m === 12 ? core.monthRange(p.y, 1).from : core.monthRange(p.y - 1, p.m + 1).from, to = core.monthRange(p.y, p.m).to;
    var past = core.spendByMonth(S.db, from, to, 'category', function (r) { return keep(r, 'unm'); });
    while (past.length > 1 && !past[0].totalVND && !past[0].noVND) past.shift(); // no empty padding before the first month with data
    var fut = [], labelled = f.scope || f.proj; // renewals carry no scope/project split, so no forecast under those filters
    if (!labelled) for (var i = 1; i <= 3; i++) {
      var y0 = p.y + Math.floor((p.m - 1 + i) / 12), m0 = (p.m - 1 + i) % 12 + 1, mr = core.monthRange(y0, m0);
      var ev = core.renewals(S.db, mr.from, mr.to).filter(function (e) {
        if (e.kind !== 'charge' && e.kind !== 'domain_autorenew') return false;
        var pm = e.sub ? e.sub.paymentMethodId : e.domain.paymentMethodId, cat = e.sub ? (e.sub.category || 'none') : 'domain', pv = e.sub ? e.sub.providerId : e.domain.registrarId;
        return (!f.pm || pm === f.pm) && (!f.cat || cat === f.cat) && (!f.prov || pv === f.prov);
      });
      fut.push({ ym: y0 + '-' + d2(m0), totalVND: ev.reduce(function (s, e) { return s + (e.vnd || 0); }, 0), items: ev, future: true });
    }
    var cols = past.concat(fut), sel = f.m || core.isoVN(t).slice(0, 7);
    var mx = Math.max.apply(null, cols.map(function (b) { return b.totalVND; }).concat([1])), step = niceStep(mx / 3); mx = Math.max(mx, step * Math.ceil(mx / step));
    var W = 600, H = 230, top = 26, bot = 36, ch = H - top - bot, x0 = 40, n = cols.length, gap = 8, bw = Math.min(46, (W - x0 - gap * (n - 1)) / n);
    var Y = function (v) { return top + ch - v / mx * ch; };
    var pi0 = past.findIndex(function (b) { return b.ym === sel; }), avgFirst = null;
    if (pi0 >= 1) { var q3 = past.slice(Math.max(0, pi0 - 3), pi0); avgFirst = q3.reduce(function (s, b) { return s + b.totalVND; }, 0) / q3.length; }
    var grid = '';
    for (var g = step; g <= mx + 1; g += step) grid += '<line x1="' + x0 + '" x2="' + W + '" y1="' + Y(g) + '" y2="' + Y(g) + '" class="gl"/>' + (avgFirst != null && Math.abs(Y(g) - Y(avgFirst)) < 14 ? '' : '<text x="' + (x0 - 6) + '" y="' + (Y(g) + 4) + '" class="ax" text-anchor="end">' + shortTr(g) + '</text>');
    grid += '<line x1="' + x0 + '" x2="' + W + '" y1="' + Y(0) + '" y2="' + Y(0) + '" class="gl base"/>';
    var pi = pi0, avg = avgFirst;
    var bars = cols.map(function (b, i) {
      var x = x0 + i * (bw + gap), hg = b.totalVND ? Math.max(2, b.totalVND / mx * ch) : 0, yy = top + ch - hg, on = !b.future && b.ym === sel;
      var tip = 'Tháng ' + ymLabel(b.ym) + ': ' + fmtVND(b.totalVND) + (b.future ? ' (dự báo từ lịch gia hạn)' + b.items.slice(0, 14).map(function (e) { return '\n• ' + (e.sub ? e.sub.name : e.domain.name) + ' ' + (e.money ? fmtMoney(e.money) : ''); }).join('') + (b.items.length > 14 ? '\n…' : '') : (b.count ? ' · ' + b.count + ' khoản' : '') + (b.noVND ? '\n' + b.noVND + ' khoản chưa có tỷ giá, chưa cộng' : '') + '\nBấm để xem tháng này');
      return '<g class="bg' + (b.future ? ' fut' : '') + (on ? ' on' : '') + '"' + (b.future ? '' : ' data-act="lf" data-k="m" data-v="' + b.ym + '"') + '><title>' + h(tip) + '</title>' +
        '<rect x="' + x + '" y="' + top + '" width="' + bw + '" height="' + ch + '" class="hit"/>' + (hg ? '<rect x="' + x + '" y="' + yy + '" width="' + bw + '" height="' + hg + '" rx="3" class="b"/>' : '') +
        (b.totalVND ? '<text x="' + (x + bw / 2) + '" y="' + (avg != null && Math.abs(yy - 6 - Y(avg)) < 12 ? Math.min(yy - 6, Y(avg) - 9) : yy - 6) + '" text-anchor="middle" class="v">' + (b.future ? '≈' : '') + shortTr(b.totalVND) + '</text>' : '') +
        '<text x="' + (x + bw / 2) + '" y="' + (H - bot + 15) + '" text-anchor="middle" class="ax' + (on ? ' sel' : '') + '">' + (+b.ym.slice(5)) + '/' + b.ym.slice(2, 4) + '</text>' +
        (b.future ? '<text x="' + (x + bw / 2) + '" y="' + (H - bot + 28) + '" text-anchor="middle" class="ax f">dự báo</text>' : '') + '</g>';
    }).join('');
    var avgLine = avg != null ? '<line x1="' + x0 + '" x2="' + W + '" y1="' + Y(avg) + '" y2="' + Y(avg) + '" class="avg"/><text x="' + (x0 - 6) + '" y="' + (Y(avg) + 4) + '" text-anchor="end" class="avg-t">TB</text>' : '';
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart" role="img" aria-label="Tiền đã chi theo tháng">' + grid + bars + avgLine + '</svg>';
    var curOpen = sel === core.isoVN(t).slice(0, 7), noFacet = !(f.pm || f.cat || f.prov || f.scope || f.proj), fmTot = curOpen ? core.forecastMonth(S.db, p.y, p.m, t).totalVND : null;
    var sb = past[pi] || { totalVND: 0, by: {}, count: 0 }, diff = avg != null ? sb.totalVND - avg : null, futSum = fut.reduce(function (s, b) { return s + b.totalVND; }, 0);
    var stat = '<div class="cstat"><div class="k">' + (f.m ? 'Tháng ' + ymLabel(sel) : 'Tháng này (' + ymLabel(sel) + ')') + '</div><div class="big num">' + fmtVND(sb.totalVND) + '</div><div class="muted" style="font-weight:700">' + sb.count + ' khoản</div>' +
      (diff == null ? '<div class="muted cmp">Chưa có tháng trước để so.</div>' : curOpen ? (noFacet ? '<div class="cmp ' + (fmTot > avg ? 'up' : 'down') + '">Tháng chưa hết. Cả tháng dự kiến ≈ ' + shortTr(fmTot) + ': ' + (fmTot > avg ? '▲ ' : '▼ ') + shortTr(Math.abs(fmTot - avg)) + (fmTot > avg ? ' nhiều hơn' : ' ít hơn') + ' trung bình 3 tháng trước (' + shortTr(avg) + ')</div>' : '<div class="muted cmp">Tháng chưa hết, chưa so với tháng trước.</div>') : '<div class="cmp ' + (diff > 0 ? 'up' : 'down') + '">' + (diff > 0 ? '▲ ' : '▼ ') + shortTr(Math.abs(diff)) + (diff > 0 ? ' nhiều hơn' : ' ít hơn') + ' trung bình 3 tháng trước (' + shortTr(avg) + ')</div>') +
      (fut.length ? '<div class="fc">3 tháng tới dự kiến trừ ≈ <b class="num">' + shortTr(futSum) + '</b><small>theo lịch gia hạn, chưa gồm khoản phát sinh</small></div>' : '') + '</div>';
    var keys = Object.keys(sb.by).sort(function (a, b) { return ((a === 'none') - (b === 'none')) || sb.by[b] - sb.by[a]; }), tot = sb.totalVND || 1;
    var strip = keys.length ? '<div class="cstrip">' + keys.map(function (k, i) {
      var pc = sb.by[k] * 100 / tot, cc = 'k-' + (CAT_CLS[k] || 'other');
      return '<button style="flex:' + pc.toFixed(2) + ' 1 0" class="' + cc + (f.cat === k ? ' on' : '') + '" data-act="lf" data-k="cat" data-v="' + h(k) + '" title="' + h(catName(k) + ': ' + fmtVND(sb.by[k]) + ' (' + Math.round(pc) + '%). Bấm để lọc') + '">' + (pc >= 9 ? h(catName(k)) + ' ' + Math.round(pc) + '%' : '') + '</button>';
    }).join('') + '</div><div class="clegend">' + keys.map(function (k, i) { return '<span><i class="sw k-' + (CAT_CLS[k] || 'other') + '"></i><b>' + h(catName(k)) + '</b> ' + shortTr(sb.by[k]) + '</span>'; }).join('') + '</div>' : '<div class="muted" style="padding:10px 0;font-weight:700">Tháng ' + ymLabel(sel) + ' chưa có khoản nào' + (f.pm || f.cat || f.prov ? ' ở bộ lọc này' : '') + '.</div>';
    return { open: true, head: html, main: '<div class="cmain">' + svg + strip + '</div>', stat: stat };
  }

  // ---------- ledger (Sổ chi): money actually paid ----------
  function lfState() { if (!S.lf) { try { S.lf = JSON.parse(lsGet('stacktally:lf') || 'null'); } catch (e) { S.lf = null; } } if (!S.lf) S.lf = { m: core.isoVN(now()).slice(0, 7), pm: '', cat: '', prov: '', scope: '', proj: '', unm: false }; return S.lf; }
  function ymLabel(k) { return k ? +k.slice(5) + '/' + k.slice(0, 4) : 'Mọi tháng'; }
  // ---------- Sổ chi: row 1 = chart (hero, 2) + selected month (1); row 2 = unmatched (2) + by card (1); row 3 = ledger (3) ----------
  function vLedger() {
    var f = lfState(), t = now(), p = core.vn(t), from12 = p.m === 12 ? core.monthRange(p.y, 1).from : core.monthRange(p.y - 1, p.m + 1).from, to = core.monthRange(p.y, p.m).to;
    var all = core.ledger(S.db, null, null), ymOf = function (r) { return core.isoVN(r.at).slice(0, 7); };
    var inM = f.m ? all.filter(function (r) { return ymOf(r) === f.m; }) : all;
    var keep = function (r, skip) { return (skip === 'pm' || !f.pm || r.paymentMethodId === f.pm) && (skip === 'cat' || !f.cat || (r.category || 'none') === f.cat) && (skip === 'prov' || !f.prov || r.providerId === f.prov) && (skip === 'scope' || !f.scope || (r.scope || 'none') === f.scope) && (skip === 'proj' || !f.proj || r.projectIds.indexOf(f.proj) >= 0 || r.websiteId === f.proj) && (!f.unm || skip === 'unm' || (!r.fromInvoice && r.recon !== 'matched')); };
    var rows = inM.filter(function (r) { return keep(r); });
    var sumOf = function (arr) { return arr.reduce(function (s, r) { return s + (r.vnd || 0); }, 0); };
    var catName = function (k) { return k === 'none' ? 'Chưa phân nhóm' : L.cat[k] || k; }, provName = function (k) { var x = get('providers', k); return x ? x.name : 'Chưa rõ nhà cung cấp'; };
    var projName = function (v) { return label(v.indexOf('web_') === 0 ? 'websites' : 'projects', get(v.indexOf('web_') === 0 ? 'websites' : 'projects', v)); };
    var html = pageHead('Sổ chi', 'Tiền thật đã trả: sao kê ngân hàng, cộng hóa đơn chưa thấy trên sao kê. Gợi ý khớp chỉ là đề xuất, bạn bấm mới tính là khớp.', '<button class="btn pri" data-act="new" data-c="transactions">' + ic('plus') + 'Thêm giao dịch</button>');
    // row 1: chart + the selected month
    var sc = spendChart(f, keep, catName);
    html += sc.open ? g3(blk(2, sc.head + sc.main, 'hero') + blk(1, sectionHead('wallet', f.m ? 'Tháng ' + ymLabel(f.m) : 'Tháng này', null, '') + sc.stat)) : g3(blk(3, sc.head));
    // row 2: bank lines not matched yet + money per card
    var unm = S.db.transactions.filter(function (x) { return ['unmatched', 'possible', 'amount_mismatch', 'duplicate_suspected', 'disputed'].indexOf(x.recon) >= 0; }).sort(function (a, b) { return core.parseT(b.postedAt || b.txnAt) - core.parseT(a.postedAt || a.txnAt); });
    var um = sectionHead('txns', 'Chưa khớp', unm.length || null, unm.length ? 'amber' : 'green', unm.length ? '<button class="linkbtn" data-act="lf" data-k="unm" data-v="1">' + (f.unm ? 'Xem mọi khoản' : 'Chỉ xem khoản chưa khớp') + '</button>' : '', null, 'money') +
      (unm.length ? unm.slice(0, 5).map(function (x) {
        var cand = core.matchCandidates(S.db, x)[0], m = x.original || (x.chargedVND != null ? { amount: x.chargedVND, currency: 'VND' } : null);
        return lrow('<span class="tile" style="background:var(--well);color:var(--muted)">' + ic('txns') + '</span>', h(x.merchant || '—'), h(fmtD(x.postedAt || x.txnAt)) + (cand ? ' · có thể là ' + h(cand.sub.name) : ' · chưa đoán được là gói nào'), (m ? h(fmtMoney(m)) : '—') + (cand ? '<small><button class="btn sm" data-act="match" data-t="' + h(x.id) + '" data-s="' + h(cand.sub.id) + '" title="' + h(cand.why.join(', ')) + '">Khớp</button></small>' : ''), 'transactions:' + x.id);
      }).join('') + (unm.length > 5 ? '<p class="muted" style="margin:10px 0 0;font-weight:700">Còn ' + (unm.length - 5) + ' khoản nữa trong bảng bên dưới.</p>' : '') : okLine('Mọi giao dịch ngân hàng đã khớp'));
    var cardsRail = S.db.paymentMethods.map(function (pm) {
      var per = core.statementPeriod(pm, t), n = S.db.transactions.filter(function (x) { return x.paymentMethodId === pm.id && x.recon !== 'matched'; }).length;
      var up30 = core.renewals(S.db, t, t + 30 * core.DAY).filter(function (e) { return (e.sub ? e.sub.paymentMethodId : e.domain.paymentMethodId) === pm.id && e.kind !== 'cancels'; }).reduce(function (s, e) { return s + (e.vnd || 0); }, 0);
      return '<button class="fi card' + (f.pm === pm.id ? ' on' : '') + '" data-act="lf" data-k="pm" data-v="' + h(pm.id) + '"><span class="logo">' + pmLogo(pm) + '</span><span>' + h(pm.label) + '</span><b class="num">' + fmtShortVND(sumOf(inM.filter(function (r) { return r.paymentMethodId === pm.id && keep(r, 'pm'); }))) + '</b><small>' + (per ? 'kỳ sao kê ' + fmtDate(per.from, false) + '–' + fmtDate(per.to - 60000, false) : 'chưa đặt ngày chốt sao kê') + ' · 30 ngày tới trừ ' + fmtShortVND(up30) + (n ? ' · ' + n + ' chưa khớp' : '') + '</small></button>';
    }).join('');
    html += g3(blk(2, um, unm.length ? 'amber' : '') + blk(1, sectionHead('cards', 'Chi theo thẻ', null, '', null, null, 'acct') + '<div class="rail">' + cardsRail + '</div>'));
    // row 3: the ledger with plain filters
    var opt = function (k, ph, list) { return '<select class="lsel" data-lsel="' + k + '"><option value="">' + h(ph) + '</option>' + list.map(function (o) { return '<option value="' + h(o[0]) + '"' + (f[k] === o[0] ? ' selected' : '') + '>' + h(o[1]) + '</option>'; }).join('') + '</select>'; };
    var uniq = function (getK) { var m = {}; all.forEach(function (r) { var k = getK(r); if (k) m[k] = 1; }); return Object.keys(m); };
    var months = core.spendByMonth(S.db, from12, to, 'category').reverse().map(function (b) { return [b.ym, 'Tháng ' + ymLabel(b.ym)]; });
    var filters = opt('m', 'Mọi tháng', months) + opt('cat', 'Mọi nhóm', uniq(function (r) { return r.category || 'none'; }).map(function (k) { return [k, catName(k)]; })) +
      opt('prov', 'Mọi nhà cung cấp', uniq(function (r) { return r.providerId; }).map(function (k) { return [k, provName(k)]; }).sort(function (a, b) { return a[1].localeCompare(b[1]); })) +
      opt('pm', 'Mọi thẻ', S.db.paymentMethods.map(function (x) { return [x.id, x.label]; })) +
      opt('scope', 'Công việc + cá nhân', [['business', 'Công việc'], ['personal', 'Cá nhân'], ['none', 'Chưa gắn']]) +
      (S.db.projects.length || S.db.websites.length ? opt('proj', 'Mọi website / dự án', uniq(function (r) { return r.projectIds[0] || r.websiteId; }).map(function (k) { return [k, projName(k)]; })) : '') +
      '<button class="fchip amber' + (f.unm ? ' on' : '') + '" data-act="lf" data-k="unm" data-v="1">Chỉ khoản chưa khớp <b>' + all.filter(function (r) { return !r.fromInvoice && r.recon !== 'matched'; }).length + '</b></button>';
    var table = tbl({ key: 'ledger', rows: rows, pick: true, csv: 'ledger', id: function (r) { return (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id; }, open: function (r) { return (r.fromInvoice ? 'invoices:' : 'transactions:') + r.src.id; },
      text: function (r) { return [r.label, provName(r.providerId), catName(r.category || 'none'), r.src.number, r.src.merchant].join(' '); },
      cols: [
        { k: 'at', h: 'Ngày', sort: function (r) { return r.at; }, cell: function (r) { return '<span class="num" style="font-weight:800">' + fmtDate(r.at) + '</span>'; } },
        { k: 'what', h: 'Khoản', sort: function (r) { return String(r.label || '').toLowerCase(); }, cell: function (r) { var tag = r.websiteId ? (get('websites', r.websiteId) || {}).name : r.projectIds.length ? r.projectIds.map(function (x) { return label('projects', get('projects', x)); }).join(', ') : r.domainId ? (get('domains', r.domainId) || {}).name : ''; return '<div class="row" style="gap:10px;flex-wrap:nowrap">' + (r.providerId ? provTile(r.providerId) : '<span class="tile" style="background:var(--well);color:var(--muted)">?</span>') + '<div style="min-width:0"><span class="nm">' + h(r.label || '—') + '</span><small><i class="sw k-' + (CAT_CLS[r.category || 'none'] || 'other') + '"></i> ' + h(provName(r.providerId) + ' · ' + catName(r.category || 'none') + (tag ? ' · ' + tag : '')) + '</small></div></div>'; } },
        { k: 'pm', h: 'Thẻ', sort: function (r) { return r.paymentMethodId; }, cell: function (r) { return pmChip(r.paymentMethodId) + (r.pmFromPlan ? '<small>theo gói</small>' : ''); } },
        { k: 'vnd', h: 'Số tiền', cls: 'r', sort: function (r) { return r.vnd; }, cell: function (r) { return '<b class="num">' + (r.vnd == null ? '<span class="muted">chưa có tỷ giá</span>' : fmtVND(r.vnd)) + '</b>' + (r.original && r.original.currency && r.original.currency !== 'VND' ? '<small class="num">' + h(fmtMoney(r.original)) + (r.estimated ? ' · ≈ tỷ giá' : '') + '</small>' : ''); } },
        { k: 'doc', h: 'Hóa đơn', sort: function (r) { return r.fromInvoice || r.src.invoiceId ? 1 : 0; }, cell: function (r) { var has = r.fromInvoice || r.src.invoiceId; return has ? '<span class="doc-ok" title="Có hóa đơn ' + h(r.fromInvoice ? r.src.number || '' : '') + '">' + ic('doc') + '</span>' : '<span class="doc-no" title="Chưa có hóa đơn">' + ic('doc') + '</span>'; } },
        { k: 'rec', h: 'Đối soát', sort: function (r) { return r.fromInvoice ? 2 : r.recon === 'matched' ? 1 : 0; }, cell: function (r) {
          if (r.fromInvoice) return '<span class="chip" title="Hóa đơn của nhà cung cấp, chưa thấy dòng sao kê ngân hàng">chưa có sao kê</span>';
          if (r.recon === 'matched') return '<span class="chip green">' + ic('check') + 'Đã khớp</span>';
          var cand = core.matchCandidates(S.db, r.src)[0];
          return '<span class="chip ' + (r.recon === 'disputed' ? 'red' : 'amber') + '">' + (L.recon[r.recon] || 'Chưa khớp') + '</span>' + (cand ? '<div style="margin-top:4px"><button class="btn sm" data-act="match" data-t="' + h(r.src.id) + '" data-s="' + h(cand.sub.id) + '" title="Khớp với ' + h(cand.sub.name) + ' (' + h(cand.why.join(', ')) + ')">Khớp</button><small class="cand">' + h(cand.sub.name) + '</small></div>' : ''); } }],
      total: function (rs) { var est = rs.some(function (r) { return r.estimated; }), no = rs.filter(function (r) { return r.vnd == null; }).length; return '<div class="tot"><span>Tổng phần đang lọc: <b>' + rs.length + ' khoản</b></span><b class="num big2">' + fmtVND(sumOf(rs)) + '</b>' + (est ? '<small>có khoản quy đổi theo tỷ giá</small>' : '') + (no ? '<small>' + no + ' khoản chưa có tỷ giá, chưa cộng</small>' : '') + '</div>'; },
      bulk: [bulkSelect('ledger', 'scope', 'Công việc / Cá nhân…', [['business', 'Công việc'], ['personal', 'Cá nhân']])],
      empty: S.db.transactions.length || S.db.invoices.length ? 'Không có khoản nào ở bộ lọc này.' : 'Chưa có giao dịch hay hóa đơn nào.' });
    html += g3(blk(3, sectionHead('ledger', 'Khoản đã trả', rows.length, '', '<span class="sh-a" style="color:var(--text)">' + (f.m ? 'Tháng ' + ymLabel(f.m) : 'Mọi tháng') + ': <b class="num">' + fmtVND(sumOf(rows)) + '</b></span>', null, 'money') + '<div class="tb" style="padding:0 18px">' + filters + '</div>' + toolbar('ledger', [], 'khoản') + table, 'flat'));
    var profiles = S.db.settings.csvProfiles || [];
    html += g3('<details class="blk s3"><summary>' + sectionHead('download', 'Nhập sao kê CSV', profiles.length || null, '') + '</summary>' + (profiles.length ? '<div class="filters" style="margin:8px 0 0"><select id="csvprof">' + profiles.map(function (p) { return '<option value="' + h(p.id) + '">' + h(p.bank || p.id) + '</option>'; }).join('') + '</select><label class="btn sm" style="cursor:pointer">Chọn file CSV<input type="file" accept=".csv,.txt" id="csvfile" hidden></label><span class="muted">Nhập lại cùng file không tạo trùng.</span></div>' :
      '<p class="muted" style="margin:8px 0 0">Chưa có mẫu đọc CSV cho ngân hàng nào. Thả file sao kê mẫu (VCB, Payoneer…) vào imports/inbox rồi nói “nhập” để Claude tạo mẫu.</p>') + '</details>');
    return html;
  }
  // ---------- projects ----------
  function vProjects() {
    var pc = core.projectCosts(S.db), nNoProj = S.db.websites.filter(function (w) { return !w.projectId; }).length;
    var html = pageHead('Dự án', 'Chi phí của gói dùng chung được chia đều cho các dự án gắn với gói đó. Domain tính theo giá gia hạn.', (nNoProj ? '<button class="btn" data-act="proj-from-web">' + ic('projects') + 'Tạo dự án từ ' + nNoProj + ' website</button>' : '') + '<button class="btn pri" data-act="new" data-c="projects">' + ic('plus') + 'Thêm dự án</button>');
    if (!S.db.projects.length) return html + g3(blk(3, sectionHead('projects', 'Chưa có dự án', null, '') + '<p class="muted" style="font-weight:700;margin:0">Bấm “Tạo dự án từ website” để mỗi website thành một dự án, hoặc thêm tay (vd một kênh Pinterest), rồi gắn tài khoản, gói, domain vào.</p>'));
    html += g3('<div class="s3">' + sectionHead('projects', 'Dự án', S.db.projects.length, '') + '</div>' + S.db.projects.map(function (p) {
      var c = pc[p.id] || { items: [], monthlyVND: 0 }, nAcc = S.db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(p.id) >= 0; }).length, nWeb = S.db.websites.filter(function (w) { return w.projectId === p.id; }).length, nDom = S.db.domains.filter(function (d) { return d.projectId === p.id; }).length;
      return blk(1, '<div class="row" style="gap:8px"><h3 style="font-size:18px">' + h(p.name) + '</h3><span class="chip ' + (p.status === 'active' ? 'green' : p.status === 'building' ? 'teal' : '') + '">' + (L.proj[p.status] || p.status || '—') + '</span></div><div class="v num">' + fmtVND(c.monthlyVND || 0) + '<span class="muted" style="font-size:14px;font-weight:800"> /tháng</span></div><div class="muted" style="font-weight:700">' + (c.items.length + ' khoản · ' + nAcc + ' tài khoản · ' + nWeb + ' website · ' + nDom + ' domain') + '</div>', 'pc', ' data-open="projects:' + h(p.id) + '" style="cursor:pointer"');
    }).join(''));
    var hints = core.savingsHints(S.db).filter(function (x) { return x.kind === 'closed_projects'; });
    if (hints.length) html += g3(blk(3, sectionHead('trend', 'Có thể cắt', hints.length, 'amber', null, null, 'save') + hints.map(function (x) { return lrow(logoOf('subscriptions', x.sub), h(x.sub.name), h(x.why), fmtVND(x.monthlyVND) + '<small>mỗi tháng</small>', 'subscriptions:' + x.sub.id); }).join('')));
    return html;
  }
  // ---------- verification (opened from Today) ----------
  function fieldLabel(c, f) { var x = (FIELDS[c] || []).find(function (y) { return y[0] === f; }); return x ? x[1] : f; }
  function reasonText(c, r) {
    if (r.kind === 'field') return fieldLabel(c, r.field) + (r.status === 'inferred' ? ': app đoán' : ': chưa thấy trong ảnh');
    if (r.kind === 'record') return r.status === 'inferred' ? 'App đoán' : 'Chưa thấy trên trang của nhà cung cấp';
    if (r.kind === 'recon') return 'Đối soát: ' + (L.recon[r.status] || r.status);
    return r.text;
  }
  function howToCheck(c, rec, reasons) {
    var src = ((rec._meta && rec._meta.sources) || []).map(function (e) { return get('evidence', e); }).filter(Boolean);
    var fromLink = false, fromChat = src.some(function (e) { return e.type === 'chat'; });
    if (reasons.some(function (r) { return r.kind === 'stale'; })) return 'Lâu rồi chưa kiểm. Chụp lại trang Billing hoặc Settings gửi Claude.';
    if (c === 'subscriptions' && fromLink && rec._meta.status !== 'verified') return 'Trên app Link, bấm vào gói này rồi chụp màn hình (có chu kỳ, thẻ, tài khoản).';
    if (reasons.every(function (r) { return r.status === 'inferred'; })) return 'App đoán dựa trên ảnh. Đúng thì bấm “Đúng rồi”, sai thì bấm vào dòng để sửa.';
    if (fromChat) return 'Lấy từ bảng chat cũ. Gửi ảnh trang Settings/Billing, hoặc bấm “Đúng rồi” nếu bạn chắc.';
    return 'Gửi ảnh trang của nhà cung cấp cho Claude, hoặc bấm “Đúng rồi” nếu bạn chắc.';
  }
  function vVerify() {
    var q = core.verificationQueue(S.db, now());
    var html = '<div class="row"><div><h1>Cần xác minh</h1><p class="sub">Chỉ những thông tin làm đổi số tiền bị trừ mà app chưa thấy tận mắt trên trang của nhà cung cấp, hoặc app đoán. Bạn chắc là đúng thì bấm “Đúng rồi”; muốn sửa thì bấm vào dòng.</p></div><span class="sp"></span><a class="btn" href="#/today">← Hôm nay</a></div>';
    if (!q.length) return html + okLine('Không còn gì cần xác minh');
    var groups = groupBy(q, function (x) { var p = x.c === 'domains' ? x.rec.registrarId : x.rec.providerId; return p || (x.c + ':' + x.rec.id); });
    return html + groups.map(function (g) {
      var prov = get('providers', g[0]), title = prov ? prov.name : label(g[1][0].c, g[1][0].rec), refs = g[1].map(function (x) { return x.c + ':' + x.rec.id; }).join(',');
      var allDom = g[1].every(function (x) { return x.c === 'domains'; }), onlyAuto = allDom && g[1].every(function (x) { return x.reasons.every(function (r) { return r.field === 'autoRenew'; }); });
      var todo = onlyAuto ? 'Chụp trang tự gia hạn (Renewals / Auto-renew) của ' + title + ': một ảnh cho cả ' + g[1].length + ' domain.' : allDom ? 'Chụp danh sách domain của ' + title + ' (có cột ngày hết hạn và tự gia hạn).' : howToCheck(g[1][0].c, g[1][0].rec, g[1][0].reasons);
      return sectionHead(prov ? provTile(prov.id) : logoOf(g[1][0].c, g[1][0].rec), title, g[1].length, 'amber', (prov ? extBtn(prov.billingUrl, 'Mở trang của ' + title) : '') + (g[1].length > 1 ? '<button class="btn sm" data-act="verify-all" data-refs="' + h(refs) + '" title="Ghi mọi dòng trong khối này là đúng">Đúng hết</button>' : '')) +
        '<p class="how">' + h(todo) + '</p><div class="tbl-wrap"><table class="t"><tbody>' + g[1].map(function (x) {
        return '<tr data-open="' + x.c + ':' + h(x.rec.id) + '"><td style="width:38%"><span class="nm">' + h(label(x.c, x.rec)) + '</span></td><td>' + x.reasons.map(function (r) { return '<span class="chip ' + (r.status === 'inferred' ? 'teal' : 'amber') + '" style="margin:2px">' + h(reasonText(x.c, r)) + '</span>'; }).join('') + '</td><td class="r"><button class="btn sm" data-act="verify" data-ref="' + x.c + ':' + h(x.rec.id) + '">Đúng rồi</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    }).join('');
  }

  // ---------- table actions ----------
  function pickedIds(key) { var pk = S.picked[key] || {}, t = S.tbls[key]; return t ? t.rows.map(t.sp.id).filter(function (i) { return pk[i]; }) : []; }
  function collOf(key) { return { subs: 'subscriptions', ai: 'subscriptions', domains: 'domains', websites: 'websites', accounts: 'accounts', emails: 'emails', projects: 'projects' }[key] || null; }
  function bulkSet(key, field, value) {
    var ids = pickedIds(key); if (!ids.length) return;
    var ops = uiEvidence(), base = ops.length, c = collOf(key);
    if (key === 'ledger') {
      var skip = 0;
      ids.forEach(function (ref) { var p = ref.split(':'); if (p[0] === 'transactions') ops.push({ op: 'upsert', c: 'transactions', id: p.slice(1).join(':'), set: { scope: value }, ev: 'ev_ui_manual', fieldStatus: { scope: 'verified' }, note: 'chọn nhiều dòng trên Sổ chi' }); else skip++; });
      if (skip) toast(skip + ' khoản là hóa đơn chưa có sao kê: gắn Công việc/Cá nhân trên gói của nó.');
    } else ids.forEach(function (id) { var set = {}, fsx = {}; set[field] = value; fsx[field] = 'verified'; ops.push({ op: 'upsert', c: c, id: id, set: set, ev: 'ev_ui_manual', fieldStatus: fsx, note: 'chọn nhiều dòng' }); });
    if (ops.length > base && commit(ops, 'Đã sửa ' + (ops.length - base) + ' dòng')) { S.picked[key] = {}; render(); }
  }
  function csvDownload(key, onlyPicked) {
    var t = S.tbls[key]; if (!t || !t.sp.csv) return;
    var rows = t.rows; if (onlyPicked) { var pk = S.picked[key] || {}; rows = rows.filter(function (r) { return pk[t.sp.id(r)]; }); }
    var text = core.toCSV(rows, core.exportCols(S.db, t.sp.csv)), name = t.sp.csv + '_' + core.isoVN(now()).slice(0, 10) + (key === 'ledger' && lfState().m ? '_thang-' + lfState().m : '') + '.csv';
    var blob = new Blob([text], { type: 'text/csv;charset=utf-8' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    toast('Đã xuất ' + rows.length + ' dòng: ' + name);
  }
  function decideOps(c, id, v, d) { return { op: 'upsert', c: c, id: id, set: { renewDecision: v === 'none' ? null : { value: v, for: d } }, ev: 'ev_ui_manual', note: v === 'keep' ? 'owner: giữ lần gia hạn ' + d : v === 'drop' ? 'owner: bỏ, không gia hạn ' + d : 'owner: chưa quyết' }; }

  function vSettings() {
    var st = S.db.settings, fx = (st.fx || []).slice().sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); });
    var aud = S.db.audit.slice(-80).reverse(), theme = document.documentElement.dataset.theme;
    var html = pageHead('Cài đặt', null);
    var data = sectionHead('folder', 'Dữ liệu & sao lưu', null, '') + '<ul class="mini"><li>Thư mục dữ liệu <code title="' + h((S.info || {}).dataDir || '') + '">' + h(dataName()) + '</code><small>lần lưu thứ ' + S.baseRev + '</small></li><li>Mỗi lần lưu, bản cũ được chép vào <code>backups/</code><small>giữ 30 bản</small></li><li>Bản sao lưu đang nằm cùng ổ với dữ liệu</li></ul><div class="row" style="margin-top:12px"><button class="btn sm" data-act="export">' + ic('download') + 'Xuất stacktally.json</button></div>';
    var rates = sectionHead('wallet', 'Tỷ giá', null, '', '<button class="btn sm" data-act="fx-add">' + ic('plus') + 'Thêm</button>') + (fx.length ? fx.slice(0, 5).map(function (f) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', Object.keys(f).filter(function (k) { return /_VND$/.test(k); }).map(function (k) { return '1 ' + k.slice(0, 3) + ' = ' + fmtVND(f[k]); }).join(' · '), h(fmtD(f.date) + (f.source ? ' · ' + f.source : '')), '', null); }).join('') : okLine('Chưa có tỷ giá nào'));
    var look = sectionHead('sun', 'Giao diện', null, '') + '<div class="viewsw"><button data-act="theme" data-v="light" class="' + (theme !== 'dark' ? 'on' : '') + '">Sáng</button><button data-act="theme" data-v="dark" class="' + (theme === 'dark' ? 'on' : '') + '">Tối</button></div><p class="muted" style="font-weight:700;margin:12px 0 0">Font Nunito nằm trong máy, trang không tải gì từ mạng.</p>';
    html += g3(blk(1, data) + blk(1, rates) + blk(1, look));
    var bud = sectionHead('trend', 'Ngân sách tháng', (st.budgets || []).length || null, '', '<button class="btn sm" data-act="budget-add">' + ic('plus') + 'Thêm</button>') + ((st.budgets || []).length ? st.budgets.map(function (b, i) { return lrow('<span class="tile" style="background:var(--teal-soft);color:var(--teal)">' + ic('wallet') + '</span>', h(budgetName(b)), ({ category: 'theo nhóm', project: 'theo dự án', scope: 'theo phạm vi' })[b.scope], fmtVND(b.monthlyVND) + '<small><button class="btn sm ghost danger" data-act="budget-del" data-v="' + i + '">Xóa</button></small>', null); }).join('') : okLine('Chưa đặt ngân sách nào'));
    var about = sectionHead('check', 'Về ứng dụng', null, '', null, null, 'data') + '<div class="about"><div class="lock"><img src="assets/brand/stacktally.svg" alt=""><b>stack<em>tally</em></b></div><p class="muted" style="margin:0;font-weight:700">Theo dõi gói, domain, thẻ và tài khoản AI. Dữ liệu chỉ nằm trên máy này.</p><div class="by"><img src="assets/brand/vinclair.png" alt="">Một sản phẩm của <b>VINCLAIR</b></div><small class="muted" style="font-weight:700">Giấy phép MIT · dữ liệu phiên bản ' + S.db.meta.schemaVersion + '</small></div>';
    html += g3(blk(2, bud) + blk(1, about));
    var np = window.Notification ? Notification.permission : 'unsupported';
    var thr = sectionHead('alert', 'Ngưỡng', null, '') + '<div class="form" style="padding:0;grid-template-columns:1fr"><label>Claude “gần hết” từ (%)<input type="number" data-setting="usageLowPct" value="' + h(st.usageLowPct || 75) + '"></label><label>Claude “hết hạn mức” từ (%)<input type="number" data-setting="usageReadyMaxPct" value="' + h(st.usageReadyMaxPct || 90) + '"></label><label>Nhắc kiểm lại sau (ngày)<input type="number" data-setting="staleDays" value="' + h(st.staleDays || 45) + '"></label></div>';
    var noti = sectionHead('cal', 'Thông báo', null, '') + '<ul class="mini"><li>Thông báo trình duyệt: <b>' + ({ granted: 'đã bật', denied: 'bị chặn (bật lại trong cài đặt trang của Chrome)', default: 'chưa bật', unsupported: 'không hỗ trợ' })[np] + '</b></li><li>Chỉ hiện khi tab này đang mở: tài khoản Claude qua mốc reset tuần, gói sắp gia hạn trong 7 ngày.</li></ul>' + (np === 'default' ? '<div class="row" style="margin-top:12px"><button class="btn sm pri" data-act="notif">Bật thông báo</button></div>' : '');
    html += g3(blk(1, thr) + blk(2, noti));
    var rk = riskRows();
    html += g3(blk(3, sectionHead('alert', 'Rủi ro dồn một chỗ', rk.length || null, rk.length ? 'amber' : 'green', null, null, 'todo') + '<p class="muted" style="margin:0 0 8px;font-weight:700">Những chỗ mà mất một thứ là hỏng nhiều thứ cùng lúc.</p>' + (rk.length ? rk.join('') : okLine('Chưa thấy chỗ nào dồn quá nhiều')), rk.length ? 'amber' : ''));
    html += g3('<details class="blk s3 flat"><summary>' + sectionHead('doc', 'Nhật ký thay đổi', S.db.audit.length, '') + '</summary><div class="tbl-wrap" style="max-height:520px;overflow:auto"><table class="t audit"><tbody>' + aud.map(function (a) {
      var what = a.op === 'setting' ? 'cài đặt ' + a.ref : (a.op === 'create' ? 'tạo ' : a.op === 'delete' ? 'xóa ' : 'sửa ') + (COLL_NAME[a.entity] || a.entity) + ' ' + a.ref;
      var flds = a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '';
      return '<tr><td class="num" style="white-space:nowrap">' + fmtDT(core.parseT(a.at)) + '</td><td><span class="chip ' + (a.by === 'ui' ? 'teal' : '') + '">' + h(a.by === 'ui' ? 'giao diện' : a.by) + '</span></td><td>' + h(what) + (a.op === 'update' && flds ? '<small>' + h(flds) + '</small>' : '') + (a.note ? '<small>' + h(a.note) + '</small>' : '') + '</td></tr>';
    }).join('') + '</tbody></table></div></details>');
    return html;
  }
  // ---------- drawer ----------
  var FIELDS = {
    providers: [['name', 'Tên', 'text'], ['kind', 'Loại', 'enum', L.kind], ['merchantAliases', 'Tên trên sao kê (phẩy)', 'list'], ['logo', 'Logo (tên file trong logos/ của thư mục dữ liệu hoặc assets/logos, bỏ .svg; thêm bằng stacktally logo add)', 'text'], ['billingUrl', 'Link trang thanh toán', 'text'], ['website', 'Website', 'text'], ['notes', 'Ghi chú', 'textarea']],
    projects: [['name', 'Tên dự án', 'text'], ['kind', 'Loại (website, app, kênh…)', 'text'], ['status', 'Trạng thái', 'enum', L.proj], ['scope', 'Phạm vi', 'enum', L.scope], ['notes', 'Ghi chú', 'textarea']],
    emails: [['address', 'Địa chỉ', 'text'], ['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['recoveryEmailId', 'Email khôi phục', 'ref', 'emails'], ['twoFA', '2FA', 'enum', L.twoFA], ['status', 'Trạng thái', 'enum', L.acct], ['notes', 'Ghi chú', 'textarea']],
    accounts: [['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['platform', 'Nền tảng', 'text'], ['handle', 'Tên/handle', 'text'], ['profileUrl', 'Link hồ sơ', 'text'], ['loginEmailId', 'Email đăng nhập', 'ref', 'emails'], ['recoveryEmailId', 'Email khôi phục', 'ref', 'emails'],
      ['projectIds', 'Dự án', 'refs', 'projects'], ['status', 'Trạng thái', 'enum', L.acct], ['twoFA', '2FA', 'enum', L.twoFA], ['createdAt', 'Ngày tạo', 'date'], ['lastActivityAt', 'Hoạt động gần nhất', 'date'], ['notes', 'Ghi chú', 'textarea']],
    paymentMethods: [['label', 'Tên hiển thị', 'text'], ['bank', 'Ngân hàng', 'text'], ['network', 'Mạng thẻ', 'enum', { visa: 'Visa', mastercard: 'Mastercard', amex: 'Amex', jcb: 'JCB', napas: 'Napas', paypal: 'PayPal', other: 'Khác' }], ['type', 'Loại thẻ', 'text'], ['last4', '4 số cuối', 'text'],
      ['expMonth', 'Tháng hết hạn', 'number'], ['expYear', 'Năm hết hạn', 'number'], ['ownerLabel', 'Chủ thẻ (nhãn)', 'text'], ['statementCloseDay', 'Ngày chốt sao kê', 'number'], ['dueDay', 'Hạn thanh toán (ngày)', 'number'], ['status', 'Trạng thái', 'enum', { active: 'Đang dùng', expired: 'Hết hạn', blocked: 'Bị khóa', closed: 'Đã đóng', unknown: 'Chưa rõ' }], ['notes', 'Ghi chú', 'textarea']],
    subscriptions: [['name', 'Tên gói', 'text'], ['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['accountId', 'Tài khoản', 'ref', 'accounts'], ['plan', 'Gói', 'text'], ['tier', 'Hạng', 'text'], ['category', 'Nhóm', 'enum', L.cat], ['scope', 'Phạm vi', 'enum', L.scope],
      ['status', 'Trạng thái', 'enum', L.sub], ['cycle', 'Chu kỳ', 'enum', L.cycle], ['termMonths', 'Số tháng mỗi kỳ (nếu trả trước)', 'number'], ['price', 'Giá mỗi kỳ', 'money'], ['expectedRenewal', 'Số tiền lần gia hạn tới', 'money'], ['autoRenew', 'Tự gia hạn', 'bool'], ['nextRenewalAt', 'Ngày gia hạn tới', 'date'], ['cancelsAt', 'Hủy từ ngày', 'date'],
      ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['projectIds', 'Dự án (chia đều)', 'refs', 'projects'], ['billingUrl', 'Link trang thanh toán', 'text'], ['todo', 'Việc cần làm', 'text'], ['todoNote', 'Cách làm', 'textarea'], ['notes', 'Ghi chú', 'textarea']],
    transactions: [['type', 'Loại', 'enum', L.type], ['txnAt', 'Ngày giao dịch', 'date'], ['postedAt', 'Ngày ghi sổ', 'date'], ['merchant', 'Merchant trên sao kê', 'text'], ['original', 'Số tiền gốc', 'money'], ['chargedVND', 'Số VND bị trừ', 'number'], ['fees', 'Phí ngân hàng (VND)', 'number'],
      ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['subscriptionId', 'Gói', 'ref', 'subscriptions'], ['domainId', 'Domain', 'ref', 'domains'], ['invoiceId', 'Hóa đơn', 'ref', 'invoices'], ['recon', 'Đối soát', 'enum', L.recon], ['scope', 'Phạm vi', 'enum', L.scope], ['refundOf', 'Hoàn cho giao dịch', 'ref', 'transactions'], ['notes', 'Ghi chú', 'textarea']],
    invoices: [['date', 'Ngày', 'date'], ['plan', 'Gói trên hóa đơn', 'text'], ['total', 'Tổng', 'money'], ['status', 'Trạng thái', 'enum', L.inv], ['subscriptionId', 'Gói', 'ref', 'subscriptions'], ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['transactionId', 'Giao dịch ngân hàng', 'ref', 'transactions'], ['fileRef', 'File PDF (receipts/…)', 'text'], ['notes', 'Ghi chú', 'textarea']],
    domains: [['name', 'Domain', 'text'], ['registrarId', 'Nhà đăng ký', 'ref', 'providers'], ['registrarAccountId', 'Tài khoản nhà đăng ký', 'ref', 'accounts'], ['registeredAt', 'Ngày đăng ký', 'date'], ['expiresAt', 'Ngày hết hạn', 'date'], ['autoRenew', 'Tự gia hạn', 'bool'], ['autoRenewAt', 'Ngày tự gia hạn', 'date'], ['renewalPrice', 'Giá gia hạn', 'money'],
      ['paymentMethodId', 'Thẻ', 'ref', 'paymentMethods'], ['dnsProvider', 'DNS (vd Cloudflare)', 'text'], ['projectId', 'Dự án', 'ref', 'projects'], ['status', 'Trạng thái', 'enum', L.dom], ['notes', 'Ghi chú', 'textarea']],
    websites: [['name', 'Tên website', 'text'], ['url', 'URL', 'text'], ['domainId', 'Domain', 'ref', 'domains'], ['hostingId', 'Hosting', 'ref', 'hostings'], ['cms', 'CMS', 'text'], ['projectId', 'Dự án', 'ref', 'projects'], ['status', 'Trạng thái', 'enum', { active: 'Đang chạy', building: 'Đang làm', paused: 'Tạm dừng', closed: 'Đã đóng', unknown: 'Chưa rõ' }], ['notes', 'Ghi chú', 'textarea']],
    hostings: [['name', 'Tên dịch vụ', 'text'], ['providerId', 'Nhà cung cấp', 'ref', 'providers'], ['accountId', 'Tài khoản', 'ref', 'accounts'], ['plan', 'Gói', 'text'], ['type', 'Loại (shared, VPS…)', 'text'], ['subscriptionId', 'Gói thanh toán', 'ref', 'subscriptions'], ['notes', 'Ghi chú', 'textarea']],
    usageObs: [['accountId', 'Tài khoản Claude', 'ref', 'accounts'], ['observedAt', 'Lúc chụp', 'datetime'], ['weekPct', '% tuần đã dùng', 'number'], ['resetWeekday', 'Reset vào', 'enum', { 0: 'Chủ nhật', 1: 'Thứ Hai', 2: 'Thứ Ba', 3: 'Thứ Tư', 4: 'Thứ Năm', 5: 'Thứ Sáu', 6: 'Thứ Bảy' }], ['resetTime', 'Giờ reset (HH:MM)', 'text'], ['note', 'Ghi chú', 'textarea']],
    evidence: [['type', 'Loại', 'text'], ['ref', 'Nguồn', 'text'], ['capturedAt', 'Ngày', 'date'], ['note', 'Ghi chú', 'textarea']]
  };
  function showVal(c, f, r) {
    var v = r[f[0]], t = f[2];
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return '<span class="muted">—</span>';
    if (t === 'ref') return link(f[3], v);
    if (t === 'refs') return v.map(function (x) { return link(f[3], x); }).join(', ');
    if (t === 'enum') return h(f[3][v] || v);
    if (t === 'money') return h(fmtMoney(v)) + (v.currency && v.currency !== 'VND' ? ' <span class="muted">≈ ' + fmtVND(core.toVND(S.db, v).vnd) + '</span>' : '');
    if (t === 'date') return fmtD(v);
    if (t === 'datetime') return fmtDT(core.parseT(v));
    if (t === 'bool') return v ? 'Có' : 'Không';
    if (t === 'list') return h(v.join(', '));
    if (f[0] === 'chargedVND' || f[0] === 'fees') return fmtVND(v);
    if ((f[0] === 'billingUrl' || f[0] === 'profileUrl' || f[0] === 'url') && core.safeUrl(v)) return '<a href="' + h(core.safeUrl(v)) + '" target="_blank" rel="noopener" data-act="ext">' + h(v) + '</a>';
    if (t === 'text' && typeof v === 'string' && ['address', 'handle', 'name', 'last4', 'merchant'].indexOf(f[0]) >= 0) return copyable(v);
    return h(v);
  }
  function fieldChip(r, f) { var m = r._meta && r._meta.fields && r._meta.fields[f]; return m && m.status !== 'verified' ? '<span class="chip ' + (m.status === 'inferred' ? 'teal' : 'amber') + '">' + (m.status === 'inferred' ? 'app đoán' : 'chưa thấy trong ảnh') + '</span>' : ''; }
  // drawer + editor sections: [title, icon, section colour, fields]; fields not listed go to "Nâng cao" (folded)
  var GROUPS = {
    subscriptions: [['Gói', 'subs', 'money', ['name', 'providerId', 'plan', 'tier', 'category', 'status']], ['Tiền & gia hạn', 'cal', 'up', ['price', 'expectedRenewal', 'cycle', 'termMonths', 'nextRenewalAt', 'autoRenew', 'paymentMethodId']], ['Tài khoản & dự án', 'accounts', 'acct', ['accountId', 'scope', 'projectIds']], ['Việc cần làm', 'list', 'todo', ['todo', 'todoNote']]],
    domains: [['Domain', 'domains', 'domain', ['name', 'registrarId', 'registrarAccountId', 'status', 'dnsProvider']], ['Tiền & gia hạn', 'cal', 'up', ['expiresAt', 'autoRenew', 'autoRenewAt', 'renewalPrice', 'paymentMethodId']], ['Dự án', 'projects', 'acct', ['projectId']]],
    accounts: [['Tài khoản', 'accounts', 'acct', ['providerId', 'platform', 'handle', 'status', 'twoFA']], ['Email', 'accounts', 'acct', ['loginEmailId', 'recoveryEmailId']], ['Dự án', 'projects', 'acct', ['projectIds']]],
    transactions: [['Giao dịch', 'txns', 'money', ['type', 'txnAt', 'merchant', 'original', 'chargedVND', 'fees', 'paymentMethodId']], ['Khớp với', 'check', 'save', ['subscriptionId', 'domainId', 'invoiceId', 'recon', 'scope']]],
    invoices: [['Hóa đơn', 'doc', 'money', ['date', 'plan', 'total', 'status']], ['Khớp với', 'check', 'save', ['subscriptionId', 'paymentMethodId', 'transactionId']]],
    paymentMethods: [['Thẻ', 'cards', 'acct', ['label', 'bank', 'network', 'type', 'last4', 'expMonth', 'expYear', 'status']], ['Sao kê', 'cal', 'up', ['statementCloseDay', 'dueDay']]],
    emails: [['Email', 'accounts', 'acct', ['address', 'providerId', 'twoFA', 'status', 'recoveryEmailId']]],
    websites: [['Website', 'globe', 'domain', ['name', 'url', 'domainId', 'hostingId', 'cms', 'status', 'projectId']]],
    hostings: [['Hosting', 'globe', 'domain', ['name', 'providerId', 'accountId', 'plan', 'type', 'subscriptionId']]],
    usageObs: [['Lần ghi usage', 'refresh', 'claude', ['accountId', 'observedAt', 'weekPct', 'resetWeekday', 'resetTime']]]
  };
  function groupsOf(c) { if (GROUPS[c]) return GROUPS[c]; return [['Thông tin', 'list', 'data', (FIELDS[c] || []).map(function (f) { return f[0]; }).filter(function (k) { return k !== 'notes'; })]]; }
  function restOf(c) { var used = {}; groupsOf(c).forEach(function (g) { g[3].forEach(function (k) { used[k] = 1; }); }); return (FIELDS[c] || []).filter(function (f) { return !used[f[0]]; }); }
  function fieldOf(c, k) { return (FIELDS[c] || []).find(function (f) { return f[0] === k; }); }
  function isEmpty(v) { return v == null || v === '' || (Array.isArray(v) && !v.length); }
  var STATUS_L = { subscriptions: 'sub', domains: 'dom', accounts: 'acct', emails: 'acct', projects: 'proj', invoices: 'inv' };
  function drawerHead(c, r) {
    var logo = ['subscriptions', 'domains', 'accounts', 'hostings', 'providers', 'invoices'].indexOf(c) >= 0 && (c === 'domains' ? r.registrarId : r.providerId) ? logoOf(c, r) : c === 'paymentMethods' ? '<span class="logo">' + pmLogo(r) + '</span>' : c === 'accounts' && r.platform ? provTile(r.providerId, r.platform) : '<span class="tile" style="background:var(--navy)">' + ic(RES_IC[c] || 'list') + '</span>';
    var sl = L[STATUS_L[c]], stc = r.status && sl ? '<span class="chip ' + (['active', 'paid', 'on'].indexOf(r.status) >= 0 ? 'green' : ['canceling', 'unknown'].indexOf(r.status) >= 0 ? 'amber' : ['restricted', 'suspended', 'expired'].indexOf(r.status) >= 0 ? 'red' : '') + '">' + h(sl[r.status] || r.status) + '</span>' : '';
    var price = '';
    if (c === 'subscriptions') { var m = r.expectedRenewal || r.price, nr = core.parseT(r.nextRenewalAt), v = m && m.currency && m.currency !== 'VND' ? core.toVND(S.db, m, null).vnd : null;
      price = (m ? '<b class="num">' + h(fmtMoney(m)) + '</b><small>' + (r.cycle ? '/ ' + h(r.cycle === 'term' ? r.termMonths + ' tháng' : L.cycle[r.cycle] || r.cycle) : '') + (v != null ? ' ≈ ' + fmtVND(v) : '') + '</small>' : '') + (nr ? '<span class="chip teal">Gia hạn ' + fmtDate(nr) + '</span>' + dueChip(nr) : ''); }
    if (c === 'domains') { var e = core.parseT(r.expiresAt); price = (r.renewalPrice ? '<b class="num">' + h(fmtMoney(r.renewalPrice)) + '</b><small>/ năm</small>' : '<small>chưa có giá gia hạn</small>') + (e ? '<span class="chip teal">Hết hạn ' + fmtDate(e) + '</span>' + dueChip(e) : '') + autoChip(r); }
    if (c === 'transactions') price = (r.original ? '<b class="num">' + h(fmtMoney(r.original)) + '</b>' : '') + (r.chargedVND != null ? '<small>ngân hàng trừ ' + fmtVND(r.chargedVND) + '</small>' : '');
    if (c === 'invoices') price = r.total ? '<b class="num">' + h(fmtMoney(r.total)) + '</b>' : '';
    if (c === 'paymentMethods') price = r.expMonth ? '<small>hết hạn ' + d2(r.expMonth) + '/' + r.expYear + '</small>' : '';
    return '<div class="dh">' + logo + '<div class="kind">' + h(COLL_NAME[c]) + '</div><h2>' + h(label(c, r)) + stc + '</h2></div>' + (price ? '<div class="dprice">' + price + '</div>' : '');
  }
  function drawer() {
    var d = S.drawer; if (!d) return '';
    var r = get(d.c, d.id); if (!r) { S.drawer = null; return ''; }
    var c = d.c;
    var kv = function (fs) { var rows = fs.filter(function (f) { return f && !isEmpty(r[f[0]]); }).map(function (f) { return '<dt>' + h(f[1]) + '</dt><dd>' + showVal(c, f, r) + fieldChip(r, f[0]) + '</dd>'; }); return rows.length ? '<dl class="kv">' + rows.join('') + '</dl>' : ''; };
    var body = groupsOf(c).map(function (g) { var x = kv(g[3].map(function (k) { return fieldOf(c, k); })); return x ? '<div class="dsec">' + sectionHead(g[1], g[0], null, '', null, null, g[2]) + x + '</div>' : ''; }).join('');
    body += related(c, r);
    var m = r._meta || {}, adv = kv(restOf(c));
    if (c !== 'evidence') adv += '<h3 style="margin:12px 0 4px">Nguồn dữ liệu ' + metaChip(r) + '</h3><ul class="mini">' + (m.sources || []).map(function (e) { var ev = get('evidence', e); return '<li data-open="evidence:' + h(e) + '"><span>' + h(ev ? (ev.note || ev.ref) : e) + '</span><small>' + h(ev ? fmtD(ev.capturedAt) : '') + '</small>' + (ev && /^imports\//.test(ev.ref || '') ? extBtn(ev.ref, 'Mở file gốc ' + ev.ref) : '') + '</li>'; }).join('') + '</ul><p class="muted" style="font-size:13px">Lấy lần đầu ' + fmtDT(core.parseT(m.capturedAt)) + (m.verifiedAt ? ' · xác minh ' + fmtDT(core.parseT(m.verifiedAt)) : '') + '</p>';
    var hist = S.db.audit.filter(function (a) { return a.ref === r.id; }).slice(-12).reverse();
    if (hist.length) adv += '<h3 style="margin:12px 0 4px">Lịch sử sửa</h3><ul class="mini">' + hist.map(function (a) { return '<li><span class="num">' + fmtDT(core.parseT(a.at)) + '</span><span>' + (a.op === 'create' ? 'tạo' : a.op === 'delete' ? 'xóa' : 'sửa ' + (a.after && typeof a.after === 'object' ? Object.keys(a.after).join(', ') : '')) + (a.note ? ' — ' + h(a.note) : '') + '</span><small>' + h(a.by === 'ui' ? 'giao diện' : a.by) + '</small></li>'; }).join('') + '</ul>';
    adv += '<p class="muted" style="font-size:12px;margin:8px 0 0">Mã bản ghi: <code>' + h(r.id) + '</code></p>';
    body += '<details class="dsec"><summary>' + sectionHead('settings', 'Nâng cao', null, '', null, null, 'data') + '</summary>' + adv + '</details>';
    var pay = c === 'subscriptions' ? core.safeUrl(subUrl(r)) : c === 'domains' ? core.safeUrl((get('providers', r.registrarId) || {}).billingUrl) : null;
    var acts = '<div class="row" style="margin-top:12px;gap:8px">' + (c !== 'evidence' ? '<button class="btn sm" data-act="edit">' + ic('pen') + 'Sửa</button>' : '') + (pay ? '<a class="btn sm pri" data-act="ext" href="' + h(pay) + '" target="_blank" rel="noopener">' + ic('ext') + 'Mở trang thanh toán</a>' : '') + (r._meta && r._meta.status !== 'verified' ? '<button class="btn sm" data-act="verify" data-ref="' + c + ':' + h(r.id) + '">' + ic('check') + 'Đúng rồi</button>' : '') + (c === 'accounts' && r.platform === 'claude' ? '<button class="btn sm" data-act="new-obs" data-v="' + h(r.id) + '">Ghi % usage</button>' : '') + '<span class="sp"></span><button class="btn sm ghost danger" data-act="del">Xóa</button></div>';
    return '<div class="scrim" data-act="close"></div><aside class="drawer"><div class="drawer-h"><div style="flex:1;min-width:0">' + drawerHead(c, r) + acts + '</div><button class="x" data-act="close" aria-label="Đóng">×</button></div><div class="drawer-b">' + body + '</div></aside>';
  }
  function related(c, r) {
    var out = '';
    function list(title, coll, items) { if (!items.length) return ''; return '<div class="sec"><h3>' + h(title) + ' <span class="chip">' + items.length + '</span></h3><ul class="mini">' + items.map(function (x) { return '<li data-open="' + coll + ':' + h(x.id) + '">' + h(label(coll, x)) + '<small>' + (x.status ? (L.sub[x.status] || L.acct[x.status] || '') : x.recon ? L.recon[x.recon] : '') + '</small></li>'; }).join('') + '</ul></div>'; }
    var db = S.db;
    if (c === 'emails') { out += list('Tài khoản dùng email này', 'accounts', db.accounts.filter(function (a) { return a.loginEmailId === r.id || a.recoveryEmailId === r.id; })); out += list('Gói của các tài khoản này', 'subscriptions', db.subscriptions.filter(function (s) { var a = get('accounts', s.accountId); return a && a.loginEmailId === r.id; })); }
    if (c === 'accounts') {
      out += list('Gói', 'subscriptions', db.subscriptions.filter(function (s) { return s.accountId === r.id; }));
      if (r.platform === 'claude') { var st = core.claudeStatus(db, r.id, now()); out = '<div class="sec">' + claudeCard({ a: r, st: st, sub: db.subscriptions.find(function (s) { return s.accountId === r.id && s.status !== 'canceled'; }), email: get('emails', r.loginEmailId) }) + '</div>' + out; out += list('Các lần ghi usage', 'usageObs', db.usageObs.filter(function (o) { return o.accountId === r.id; }).sort(function (a, b) { return core.parseT(b.observedAt) - core.parseT(a.observedAt); })); }
    }
    if (c === 'subscriptions') { out += list('Hóa đơn', 'invoices', db.invoices.filter(function (x) { return x.subscriptionId === r.id; }).sort(function (a, b) { return core.parseT(b.date) - core.parseT(a.date); })); out += list('Giao dịch ngân hàng', 'transactions', db.transactions.filter(function (x) { return x.subscriptionId === r.id; })); }
    if (c === 'paymentMethods') out += list('Gói dùng thẻ này', 'subscriptions', db.subscriptions.filter(function (s) { return s.paymentMethodId === r.id; }));
    if (c === 'projects') { out += list('Gói', 'subscriptions', db.subscriptions.filter(function (s) { return (s.projectIds || []).indexOf(r.id) >= 0; })); out += list('Tài khoản', 'accounts', db.accounts.filter(function (a) { return (a.projectIds || []).indexOf(r.id) >= 0; })); out += list('Website', 'websites', db.websites.filter(function (w) { return w.projectId === r.id; })); out += list('Domain', 'domains', db.domains.filter(function (d) { return d.projectId === r.id; })); }
    if (c === 'providers') { out += list('Tài khoản', 'accounts', db.accounts.filter(function (a) { return a.providerId === r.id; })); out += list('Gói', 'subscriptions', db.subscriptions.filter(function (s) { return s.providerId === r.id; })); }
    if (c === 'evidence') { COLLECTIONS_UI.forEach(function (cc) { out += list(COLL_NAME[cc] + ' dùng nguồn này', cc, db[cc].filter(function (x) { return x._meta && (x._meta.sources || []).indexOf(r.id) >= 0; })); }); }
    if (c === 'hostings') out += list('Website', 'websites', db.websites.filter(function (w) { return w.hostingId === r.id; }));
    if (c === 'transactions' && r.recon !== 'matched') { var cand = core.matchCandidates(db, r); if (cand.length) out += '<div class="sec"><h3>Gợi ý khớp</h3><ul class="mini">' + cand.map(function (x) { return '<li><button class="btn sm" data-act="match" data-t="' + h(r.id) + '" data-s="' + h(x.sub.id) + '">Khớp</button><b>' + h(x.sub.name) + '</b><small>' + x.score + ' điểm · ' + h(x.why.join(', ')) + '</small></li>'; }).join('') + '</ul></div>'; }
    return out;
  }
  var COLLECTIONS_UI = ['providers', 'emails', 'accounts', 'paymentMethods', 'subscriptions', 'invoices', 'transactions', 'usageObs', 'domains', 'websites', 'hostings', 'projects'];

  // ---------- editor modal ----------
  function inputOf(f, r) {
    var k = f[0], v = r[k], t = f[2], full = t === 'textarea' || t === 'refs' || t === 'list' ? ' full' : '', inp;
    if (t === 'enum') inp = '<select name="' + k + '"><option value="">—</option>' + Object.keys(f[3]).map(function (x) { return '<option value="' + h(x) + '"' + (String(v) === x ? ' selected' : '') + '>' + h(f[3][x]) + '</option>'; }).join('') + '</select>';
    else if (t === 'ref') inp = '<select name="' + k + '"><option value="">—</option>' + S.db[f[3]].map(function (x) { return '<option value="' + h(x.id) + '"' + (v === x.id ? ' selected' : '') + '>' + h(label(f[3], x)) + '</option>'; }).join('') + '</select>';
    else if (t === 'refs') inp = '<div class="checks">' + (S.db[f[3]].length ? S.db[f[3]].map(function (x) { return '<span><input type="checkbox" name="' + k + '" value="' + h(x.id) + '"' + ((v || []).indexOf(x.id) >= 0 ? ' checked' : '') + '>' + h(label(f[3], x)) + '</span>'; }).join('') : '<span class="muted">Chưa có ' + COLL_NAME[f[3]].toLowerCase() + '</span>') + '</div>';
    else if (t === 'money') inp = '<div class="money"><input name="' + k + '.amount" type="number" step="0.01" value="' + h(v ? v.amount : '') + '"><select name="' + k + '.currency">' + ['USD', 'VND', 'EUR'].map(function (cu) { return '<option' + ((v ? v.currency : 'USD') === cu ? ' selected' : '') + '>' + cu + '</option>'; }).join('') + '</select></div>';
    else if (t === 'textarea') inp = '<textarea name="' + k + '">' + h(v) + '</textarea>';
    else if (t === 'bool') inp = '<select name="' + k + '"><option value="">—</option><option value="1"' + (v === true ? ' selected' : '') + '>Có</option><option value="0"' + (v === false ? ' selected' : '') + '>Không</option></select>';
    else if (t === 'date') inp = '<input type="date" name="' + k + '" value="' + h(v ? core.isoVN(core.parseT(v)).slice(0, 10) : '') + '">';
    else if (t === 'datetime') inp = '<input type="datetime-local" name="' + k + '" value="' + h(v ? core.isoVN(core.parseT(v)).slice(0, 16) : '') + '">';
    else if (t === 'list') inp = '<input name="' + k + '" value="' + h((v || []).join(', ')) + '">';
    else inp = '<input name="' + k + '" type="' + (t === 'number' ? 'number' : 'text') + '"' + (t === 'number' ? ' step="any"' : '') + ' value="' + h(v) + '">';
    return '<label class="' + full + '">' + h(f[1]) + inp + '</label>';
  }
  function editor() {
    var m = S.modal; if (!m) return '';
    if (m.kind === 'conflict') return conflictModal(m);
    var c = m.c, r = m.id ? get(c, m.id) : (m.preset || {});
    var secs = groupsOf(c).map(function (g) { var fs = g[3].map(function (k) { return fieldOf(c, k); }).filter(Boolean); return fs.length ? '<div class="dsec">' + sectionHead(g[1], g[0], null, '', null, null, g[2]) + '<div class="fg">' + fs.map(function (f) { return inputOf(f, r); }).join('') + '</div></div>' : ''; }).join('');
    var rest = restOf(c);
    if (rest.length) secs += '<details class="dsec"><summary>' + sectionHead('settings', 'Nâng cao', null, '', null, null, 'data') + '</summary><div class="fg">' + rest.map(function (f) { return inputOf(f, r); }).join('') + '</div></details>';
    return '<div class="scrim modal-scrim" data-act="mclose"></div><form class="modal" id="edform"><div class="drawer-h"><h2>' + (m.id ? 'Sửa ' : 'Thêm ') + COLL_NAME[c].toLowerCase() + '</h2><button type="button" class="x" data-act="mclose">×</button></div><div class="form">' + secs + '</div><div class="modal-f"><span class="muted" style="font-size:13px">Thông tin bạn nhập được ghi là “đã xác minh”. Không nhập mật khẩu, số thẻ đầy đủ, CVV.</span><span class="sp"></span><button type="button" class="btn ghost" data-act="mclose">Hủy</button><button class="btn pri">Lưu</button></div></form>';
  }
  function readForm(form, c, old) {
    var set = {}, fd = new FormData(form);
    FIELDS[c].forEach(function (f) {
      var k = f[0], t = f[2], v;
      if (t === 'refs') v = fd.getAll(k);
      else if (t === 'money') { var a = fd.get(k + '.amount'); v = a === '' || a == null ? null : { amount: Number(a), currency: fd.get(k + '.currency') }; }
      else if (t === 'bool') { v = fd.get(k); v = v === '' ? null : v === '1'; }
      else if (t === 'number') { v = fd.get(k); v = v === '' ? null : Number(v); }
      else if (t === 'list') { v = String(fd.get(k) || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
      else if (t === 'datetime') { v = fd.get(k); v = v ? v + ':00+07:00' : null; }
      else if (t === 'enum' && c === 'usageObs' && k === 'resetWeekday') { v = fd.get(k); v = v === '' ? null : Number(v); }
      else { v = fd.get(k); v = v === '' ? null : v; }
      if (k === 'last4' && v != null) v = String(v);
      var ov = old ? old[k] : undefined;
      if (JSON.stringify(ov === undefined ? null : ov) !== JSON.stringify(v)) set[k] = v;
    });
    return set;
  }
  function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || 'x'; }
  function newId(c, set) { var base = core.SPEC[c].prefix + '_' + slug(set.name || set.address || set.handle || set.label || set.merchant || set.date || (set.accountId ? set.accountId.replace(/^acct_/, '') + '_' + String(set.observedAt || '').slice(0, 10) : '')), id = base, n = 2; while (get(c, id)) id = base + '_' + n++; return id; }
  function conflictModal(m) {
    return '<div class="scrim modal-scrim"></div><form class="modal" id="cfform"><div class="drawer-h"><div><h2>Có thay đổi khác cùng chỗ bạn đang sửa</h2><p class="muted" style="margin:4px 0 0">Chọn giữ bản nào cho từng dòng. Các thay đổi khác đã được gộp tự động.</p></div></div><div class="form" style="display:block"><table class="t conflict"><thead><tr><th>Bản ghi</th><th>Trường</th><th>Bản kia ghi</th><th>Bạn sửa</th><th>Giữ</th></tr></thead><tbody>' + m.conflicts.map(function (c, i) {
      return '<tr><td>' + h(c.c ? label(c.c, get(c.c, c.id) || { id: c.id }) : 'Cài đặt') + '</td><td>' + h(c.field || c.key) + '</td><td>' + h(JSON.stringify(c.theirs)) + '</td><td>' + h(JSON.stringify(c.mine)) + '</td><td><select name="c' + i + '"><option value="mine">Của bạn</option><option value="theirs">Bản kia</option></select></td></tr>';
    }).join('') + '</tbody></table></div><div class="modal-f"><span class="sp"></span><button class="btn pri">Gộp và lưu</button></div></form>';
  }

  // ---------- render ----------
  var VIEWS = { today: vToday, ai: vAI, accounts: vAccounts, subs: vSubs, domains: vDomains, ledger: vLedger, projects: vProjects, verify: vVerify, settings: vSettings };
  var ALIAS = { cards: 'ledger', txns: 'ledger' };
  function render() {
    var active = document.activeElement, keepId = active && active.id && active.tagName === 'INPUT' && active.type !== 'checkbox' ? active.id : null, caret = keepId ? active.selectionStart : 0;
    var scrollY = window.scrollY, dscroll = document.querySelector('.drawer-b') ? document.querySelector('.drawer-b').scrollTop : 0;
    if (!S.db) { $app.innerHTML = '<div class="content">' + welcome() + '</div>'; return; }
    S._todo = null; S.tbls = {};
    $app.innerHTML = shell((VIEWS[S.view] || vToday)()) + drawer() + editor();
    if (keepId) { var q = document.getElementById(keepId); if (q) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (e) {} } }
    window.scrollTo(0, scrollY); var db = document.querySelector('.drawer-b'); if (db) db.scrollTop = dscroll;
  }
  function route() { var v = (location.hash.match(/^#\/(\w+)/) || [])[1]; if (v === 'txns') { lfState().unm = true; } if (v === 'cards') { lfState(); } v = ALIAS[v] || v; S.view = VIEWS[v] ? v : 'today'; localStorage.setItem(LS.view, S.view); S.drawer = null; render(); window.scrollTo(0, 0); }

  // ---------- events ----------
  $app.addEventListener('click', function (e) {
    var a = e.target.closest('[data-act],[data-open],[data-go]'); if (!a) return;
    if (a.dataset.go) { location.hash = '#/' + a.dataset.go; return; }
    if (a.dataset.open && !a.dataset.act) { e.preventDefault(); var p = a.dataset.open.split(':'); S.drawer = { c: p[0], id: p.slice(1).join(':') }; S.q = ''; render(); return; }
    var act = a.dataset.act, v = a.dataset.v;
    if (act === 'ext') { e.stopPropagation(); return; }
    if (act === 'copy') { e.preventDefault(); e.stopPropagation(); copyText(v); return; }
    if (act === 'save') save();
    else if (act === 'export') exportFile();
    else if (act === 'dismiss-err') { S.err = null; render(); }
    else if (act === 'theme') { document.documentElement.dataset.theme = v; localStorage.setItem(LS.theme, v); render(); }
    else if (act === 'updays') { S.upDays = +v; render(); }
    else if (act === 'acctby') { S.acctBy = v; render(); }
    else if (act === 'domview') { S.domView = v; localStorage.setItem('stacktally:domview', v); render(); }
    else if (act === 'ro-hide') { S.roHidden = true; localStorage.setItem('stacktally:rohide', '1'); render(); }
    else if (act === 'pmsel') { S.pmSel = v; render(); }
    else if (act === 'close') { S.drawer = null; render(); }
    else if (act === 'mclose') { S.modal = null; render(); }
    else if (act === 'edit') { S.modal = { c: S.drawer.c, id: S.drawer.id }; render(); }
    else if (act === 'new') { S.modal = { c: a.dataset.c, preset: {} }; render(); }
    else if (act === 'new-obs') { S.modal = { c: 'usageObs', preset: { accountId: v || null, observedAt: core.isoVN(now()), resetWeekday: null } }; var last = v && core.latestObs(S.db, v); if (last) { S.modal.preset.resetWeekday = last.resetWeekday; S.modal.preset.resetTime = last.resetTime; } render(); }
    else if (act === 'del') { var r = get(S.drawer.c, S.drawer.id); if (confirm('Xóa “' + label(S.drawer.c, r) + '”? Bản cũ vẫn còn trong backups/ và nhật ký.')) { commit([{ op: 'delete', c: S.drawer.c, id: S.drawer.id, note: 'xóa trên giao diện' }], 'Đã xóa'); S.drawer = null; render(); } }
    else if (act === 'verify-all') { var vops = uiEvidence(); a.dataset.refs.split(',').forEach(function (ref) { var p2 = ref.split(':'), r3 = get(p2[0], p2.slice(1).join(':')), f3 = {}; Object.keys((r3 && r3._meta && r3._meta.fields) || {}).forEach(function (f) { if (r3._meta.fields[f].status !== 'verified') f3[f] = 'verified'; }); vops.push({ op: 'upsert', c: p2[0], id: p2.slice(1).join(':'), set: {}, status: 'verified', fieldStatus: f3, ev: 'ev_ui_manual', note: 'owner bấm Đúng hết' }); }); commit(vops, 'Đã ghi ' + (vops.length - (vops[0].c === 'evidence' ? 1 : 0)) + ' dòng là đúng'); }
    else if (act === 'verify') { var pr = a.dataset.ref.split(':'); var vr = get(pr[0], pr.slice(1).join(':')), vfs = {}; Object.keys((vr && vr._meta && vr._meta.fields) || {}).forEach(function (f) { if (vr._meta.fields[f].status !== 'verified') vfs[f] = 'verified'; });
      commit(uiEvidence().concat([{ op: 'upsert', c: pr[0], id: pr.slice(1).join(':'), set: {}, status: 'verified', fieldStatus: vfs, ev: 'ev_ui_manual', note: 'owner bấm Đúng rồi' }]), 'Đã ghi là đúng'); }
    else if (act === 'match') { e.stopPropagation(); var tx = get('transactions', a.dataset.t), sb = get('subscriptions', a.dataset.s); if (confirm('Xác nhận giao dịch ' + label('transactions', tx) + ' là tiền trả cho ' + sb.name + '?')) commit(uiEvidence().concat([{ op: 'upsert', c: 'transactions', id: tx.id, set: { subscriptionId: sb.id, recon: 'matched', paymentMethodId: tx.paymentMethodId || sb.paymentMethodId || null }, ev: 'ev_ui_manual', fieldStatus: { subscriptionId: 'verified' }, note: 'owner xác nhận khớp' }]), 'Đã khớp'); }
    else if (act === 'sort') { var ts = tbState(a.dataset.t); if (ts.sort === a.dataset.k) { if (ts.dir > 0) ts.dir = -1; else { ts.sort = null; ts.dir = 1; } } else { ts.sort = a.dataset.k; ts.dir = 1; } tbSave(); render(); }
    else if (act === 'chip') { var tc = tbState(a.dataset.t); tc.chips[a.dataset.k] = !tc.chips[a.dataset.k]; tbSave(); render(); }
    else if (act === 'pick') { e.stopPropagation(); var pk = S.picked[a.dataset.t] || (S.picked[a.dataset.t] = {}); if (pk[v]) delete pk[v]; else pk[v] = 1; render(); }
    else if (act === 'pickall') { var tt = S.tbls[a.dataset.t], pa = S.picked[a.dataset.t] || (S.picked[a.dataset.t] = {}), allOn = tt.rows.every(function (r) { return pa[tt.sp.id(r)]; }); tt.rows.forEach(function (r) { if (allOn) delete pa[tt.sp.id(r)]; else pa[tt.sp.id(r)] = 1; }); render(); }
    else if (act === 'unpick') { S.picked[a.dataset.t] = {}; render(); }
    else if (act === 'csv') { csvDownload(a.dataset.t, a.dataset.only === 'picked'); }
    else if (act === 'bulk') {
      var key = a.dataset.t, ids = pickedIds(key), cc = collOf(key), op = a.dataset.op; if (!ids.length) return;
      if (op === 'verify') { var bo = uiEvidence(); ids.forEach(function (id) { var r = get(cc, id), f = {}; Object.keys((r && r._meta && r._meta.fields) || {}).forEach(function (k) { if (r._meta.fields[k].status !== 'verified') f[k] = 'verified'; }); bo.push({ op: 'upsert', c: cc, id: id, set: {}, status: 'verified', fieldStatus: f, ev: 'ev_ui_manual', note: 'owner bấm Đúng rồi (chọn nhiều dòng)' }); }); if (commit(bo, 'Đã ghi ' + ids.length + ' dòng là đúng')) { S.picked[key] = {}; render(); } }
      else if (op === 'delete') { if (confirm('Xóa ' + ids.length + ' dòng? Bản cũ vẫn còn trong backups/ và nhật ký.')) { if (commit(ids.map(function (id) { return { op: 'delete', c: cc, id: id, note: 'xóa nhiều dòng trên giao diện' }; }), 'Đã xóa ' + ids.length + ' dòng')) { S.picked[key] = {}; render(); } } }
      else if (op === 'keep' || op === 'drop') { var dops = uiEvidence(), nd = 0; ids.forEach(function (id) { var r = get(cc, id), tn = nextDateOf(cc, r); if (tn != null) { dops.push(decideOps(cc, id, op, core.dayKey(tn))); nd++; } }); if (nd && commit(dops, (op === 'keep' ? 'Giữ ' : 'Bỏ ') + nd + ' domain')) { S.picked[key] = {}; render(); } }
    }
    else if (act === 'decide') { e.stopPropagation(); var pd = a.dataset.ref.split(':'); commit(uiEvidence().concat([decideOps(pd[0], pd.slice(1).join(':'), v, a.dataset.for)]), v === 'keep' ? 'Đã ghi: giữ' : v === 'drop' ? 'Đã ghi: bỏ. Nhớ tắt tự gia hạn trên trang nhà cung cấp.' : 'Đã bỏ quyết định'); }
    else if (act === 'turned-off') { e.stopPropagation(); var po = a.dataset.ref.split(':'), ro = get(po[0], po.slice(1).join(':')); if (confirm('Bạn đã tắt tự gia hạn ' + ro.name + ' trên trang nhà cung cấp?')) { var so = po[0] === 'domains' ? { autoRenew: false } : { autoRenew: false, status: 'canceling', cancelsAt: ro.nextRenewalAt || null }; commit(uiEvidence().concat([{ op: 'upsert', c: po[0], id: ro.id, set: so, ev: 'ev_ui_manual', fieldStatus: { autoRenew: 'verified' }, note: 'owner: đã tắt tự gia hạn' }]), 'Đã ghi: tự gia hạn tắt'); } }
    else if (act === 'todo-done') { e.stopPropagation(); var ptd = a.dataset.ref.split(':'); commit(uiEvidence().concat([{ op: 'upsert', c: ptd[0], id: ptd.slice(1).join(':'), set: { todo: null, todoNote: null }, ev: 'ev_ui_manual', note: 'owner: đã làm xong việc' }]), 'Đã xong'); }
    else if (act === 'upall') { S.upAll = !S.upAll; render(); }
    else if (act === 'todoall') { S.todoAll[v] = !S.todoAll[v]; render(); }
    else if (act === 'hintsall') { S.hintsAll = !S.hintsAll; render(); }
    else if (act === 'reg') { var rs = tbState('domains'); rs.reg = v; tbSave(); render(); }
    else if (act === 'lf') { var lf = lfState(), k = a.dataset.k; if (k === 'unm') lf.unm = !lf.unm; else lf[k] = lf[k] === v ? (k === 'm' ? '' : '') : v; localStorage.setItem('stacktally:lf', JSON.stringify(lf)); S.picked.ledger = {}; render(); }
    else if (act === 'chart-toggle') { localStorage.setItem('stacktally:chart', lsGet('stacktally:chart') === '0' ? '1' : '0'); render(); }
    else if (act === 'lfall') { S.lfAll[v] = !S.lfAll[v]; render(); }
    else if (act === 'proj-from-web') {
      var ws = S.db.websites.filter(function (w) { return !w.projectId; }); if (!ws.length || !confirm('Tạo ' + ws.length + ' dự án, mỗi website một dự án, và gắn domain của website vào dự án đó?')) return;
      var pops = uiEvidence(); ws.forEach(function (w) { var pid = 'proj_' + slug(w.name); if (!get('projects', pid)) pops.push({ op: 'upsert', c: 'projects', id: pid, set: { name: w.name, kind: 'website', status: ['active', 'building', 'paused', 'closed'].indexOf(w.status) >= 0 ? w.status : 'active', scope: 'business' }, ev: 'ev_ui_manual', status: 'verified', note: 'tạo từ website' }); pops.push({ op: 'upsert', c: 'websites', id: w.id, set: { projectId: pid }, ev: 'ev_ui_manual', note: 'gắn dự án' }); if (w.domainId && !(get('domains', w.domainId) || {}).projectId) pops.push({ op: 'upsert', c: 'domains', id: w.domainId, set: { projectId: pid }, ev: 'ev_ui_manual', note: 'gắn dự án theo website' }); });
      commit(pops, 'Đã tạo ' + ws.length + ' dự án');
    }
    else if (act === 'notif') { Notification.requestPermission().then(render); }
    else if (act === 'fx-add') { var cur = (prompt('Loại tiền (USD, EUR, GBP…)', 'USD') || '').trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(cur)) return; var r2 = prompt('Tỷ giá 1 ' + cur + ' = ? VND (theo sao kê hoặc ngân hàng)'); var rate = r2 && +r2.replace(/[^\d]/g, ''); if (rate > 0) { var fxe = { date: core.isoVN(now()).slice(0, 10), source: 'Owner nhập trên giao diện' }; fxe[cur + '_VND'] = rate; commit([{ op: 'setting', key: 'fx', value: (S.db.settings.fx || []).concat([fxe]) }], 'Đã thêm tỷ giá ' + cur); } }
    else if (act === 'budget-add') { S.modal = { kind: 'budget' }; budgetPrompt(); }
    else if (act === 'budget-del') { var bs = (S.db.settings.budgets || []).slice(); bs.splice(+v, 1); commit([{ op: 'setting', key: 'budgets', value: bs }], 'Đã xóa ngân sách'); }
  });
  function copyText(v) {
    var done = function () { toast('Đã chép: ' + v); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(v).then(done, fallback); else fallback();
    function fallback() { var ta = document.createElement('textarea'); ta.value = v; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { prompt('Chép thủ công:', v); } ta.remove(); }
  }
  function budgetPrompt() {
    S.modal = null;
    var kind = prompt('Ngân sách theo:\n1 = nhóm (AI, Domain, Hosting…)\n2 = dự án\n3 = công việc / cá nhân', '1'); if (!kind) return;
    var key, scope;
    if (kind === '1') { var cats = Object.keys(L.cat); var i = prompt('Chọn nhóm:\n' + cats.map(function (k, j) { return (j + 1) + ' = ' + L.cat[k]; }).join('\n'), '1'); key = cats[+i - 1]; scope = 'category'; }
    else if (kind === '2') { if (!S.db.projects.length) { alert('Chưa có dự án nào.'); return; } var j2 = prompt('Chọn dự án:\n' + S.db.projects.map(function (p, j) { return (j + 1) + ' = ' + p.name; }).join('\n'), '1'); key = (S.db.projects[+j2 - 1] || {}).id; scope = 'project'; }
    else { key = prompt('1 = công việc, 2 = cá nhân', '1') === '2' ? 'personal' : 'business'; scope = 'scope'; }
    if (!key) return;
    var amt = prompt('Ngân sách mỗi tháng (VND)'); amt = amt && +amt.replace(/[^\d]/g, ''); if (!amt) return;
    commit([{ op: 'setting', key: 'budgets', value: (S.db.settings.budgets || []).concat([{ id: 'b_' + scope + '_' + key, scope: scope, key: key, monthlyVND: amt }]) }], 'Đã thêm ngân sách');
  }
  $app.addEventListener('submit', function (e) {
    e.preventDefault();
    if (e.target.id === 'cfform') { var fd = new FormData(e.target), ch = S.modal.conflicts.map(function (_, i) { return fd.get('c' + i); }); resolveConflicts(ch); return; }
    var m = S.modal, c = m.c, old = m.id ? get(c, m.id) : null, set = readForm(e.target, c, old);
    if (!old && c === 'usageObs' && (!set.accountId || set.resetWeekday == null)) { alert('Cần chọn tài khoản và ngày reset.'); return; }
    if (!Object.keys(set).length) { S.modal = null; render(); return; }
    var id = m.id || newId(c, set), fs = {}; Object.keys(set).forEach(function (k) { fs[k] = 'verified'; });
    var ok = commit(uiEvidence().concat([{ op: 'upsert', c: c, id: id, set: set, ev: 'ev_ui_manual', fieldStatus: c === 'evidence' ? undefined : fs, status: old ? undefined : 'verified', note: old ? 'sửa trên giao diện' : 'thêm trên giao diện' }]), old ? 'Đã sửa' : 'Đã thêm');
    if (ok) { S.modal = null; if (!old && c !== 'usageObs') S.drawer = { c: c, id: id }; render(); }
  });
  $app.addEventListener('input', function (e) {
    if (e.target.id === 'q') { S.q = e.target.value; S.qSel = 0; render(); }
    if (e.target.dataset.tq) { tbState(e.target.dataset.tq).q = e.target.value; tbSave(); render(); }
  });
  $app.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.lsel) { var lf0 = lfState(); lf0[t.dataset.lsel] = t.value; localStorage.setItem('stacktally:lf', JSON.stringify(lf0)); S.picked.ledger = {}; render(); }
    if (t.dataset.tsel) { var ps = t.dataset.tsel.split('.'); tbState(ps[0])[ps[1]] = t.value; tbSave(); render(); }
    if (t.dataset.bulk) { var pb = t.dataset.bulk.split('.'); if (t.value) bulkSet(pb[0], pb[1], t.value); t.value = ''; }
    if (t.dataset.filt) { var p = t.dataset.filt.split('.'); S.filt[p[0]][p[1]] = t.value; render(); }
    if (t.dataset.setting) { var n = +t.value; if (n > 0) commit([{ op: 'setting', key: t.dataset.setting, value: n }], 'Đã lưu ngưỡng'); }
    if (t.id === 'csvfile' && t.files[0]) {
      var prof = (S.db.settings.csvProfiles || []).find(function (p) { return p.id === document.getElementById('csvprof').value; });
      t.files[0].text().then(function (text) {
        var res = core.csvToOps(S.db, text.replace(/^\uFEFF/, ''), prof, null);
        if (!res.ops.length) { alert('Không có giao dịch mới.' + (res.skipped.length ? ' Bỏ qua dòng: ' + res.skipped.join(', ') : '')); return; }
        if (confirm('Nhập ' + res.ops.length + ' giao dịch mới từ ' + t.files[0].name + '?' + (res.skipped.length ? '\nBỏ qua dòng: ' + res.skipped.join(', ') : ''))) {
          var evId = 'ev_csv_' + slug(t.files[0].name) + '_' + core.isoVN(now()).slice(0, 10).replace(/-/g, '');
          var ops = [{ op: 'upsert', c: 'evidence', id: evId, set: { type: 'csv', ref: 'imports/' + t.files[0].name, capturedAt: core.isoVN(now()).slice(0, 10), note: 'CSV ' + (prof.bank || prof.id) } }].concat(res.ops.map(function (o) { o.ev = [evId]; return o; }));
          commit(ops, 'Đã nhập ' + res.ops.length + ' giao dịch');
        }
      });
    }
  });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { var q = document.getElementById('q'); if (q) { e.preventDefault(); q.focus(); q.select(); } }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    if (e.key === 'Escape') { if (S.modal && S.modal.kind !== 'conflict') S.modal = null; else if (S.q) S.q = ''; else S.drawer = null; render(); }
    if (e.target.id === 'q' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); var n = document.querySelectorAll('.results button').length; if (n) { S.qSel = ((S.qSel || 0) + (e.key === 'ArrowDown' ? 1 : -1) + n) % n; render(); } }
    if (e.key === 'Enter' && e.target.id === 'q') { var b = document.querySelector('.results button.on') || document.querySelector('.results button'); if (b) b.click(); }
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', function (e) { if (S.pending.length) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- ticking: countdowns, notifications, file polling ----------
  setInterval(function () {
    document.querySelectorAll('[data-until]').forEach(function (el) { var u = +el.dataset.until; el.textContent = countdown(u); if (u <= now()) { render(); } });
  }, 1000);
  setInterval(poll, 5000);
  setInterval(notify, 60000);
  function notify() {
    if (!S.db || !window.Notification || Notification.permission !== 'granted') return;
    var t = now(), today = core.isoVN(t).slice(0, 10), sent = JSON.parse(lsGet(LS.notified) || '{}'), msgs = [];
    claudeAccounts().forEach(function (x) { if (x.st.state === 'likely_reset') msgs.push(['reset:' + x.a.id + ':' + x.st.lastResetAt, 'Claude ' + (x.email ? x.email.address : x.a.handle) + ' có thể đã reset tuần', 'Chụp lại trang Usage để cập nhật %.']); });
    core.renewals(S.db, t, t + 7 * core.DAY).forEach(function (e) { if (e.kind === 'charge' || e.kind === 'domain_autorenew') msgs.push(['renew:' + (e.sub || e.domain).id + ':' + e.at + ':' + today, (e.sub ? e.sub.name : e.domain.name) + ' gia hạn ' + fmtDate(e.at), (e.money ? fmtMoney(e.money) : '') + (e.vnd ? ' ≈ ' + fmtVND(e.vnd) : '')]); });
    msgs.forEach(function (m) { if (sent[m[0]]) return; new Notification(m[1], { body: m[2], tag: m[0] }); sent[m[0]] = today; });
    Object.keys(sent).forEach(function (k) { if (sent[k] < core.isoVN(t - 30 * core.DAY).slice(0, 10)) delete sent[k]; });
    localStorage.setItem(LS.notified, JSON.stringify(sent));
  }

  // ---------- boot ----------
  (function boot() {
    var th = lsGet(LS.theme) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = th;
    var v = (location.hash.match(/^#\/(\w+)/) || [])[1] || lsGet(LS.view); v = ALIAS[v] || v; S.view = VIEWS[v] ? v : 'today';
    render();
    api('/api/info').then(function (j) { if (j._status === 200) S.info = j; }).catch(function () { })
      .then(loadFromServer).then(function () { notify(); });
  })();
  window.stacktallyUI = { S: S, loadText: loadText, render: render };
})();
