import { claudeCard } from '../lib/claude.js';
import { blk, g3, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { WD, countdown, d2, fmtDate } from '../lib/format.js';
import { logoImg } from '../lib/logos.js';
import { claudeAccounts } from '../lib/records.js';
import { toolbar } from '../lib/table.js';
import { S } from '../state.js';
import { subsTable } from './subs.js';

// ---------- AI: row 1 = Claude accounts (1 each); row 2 = rotation (2) + resets (1); row 3 = all AI plans (3) ----------
export function vAI() {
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
