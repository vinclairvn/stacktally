import { dueChip } from './chips.js';
import { extBtn, h } from './dom.js';
import { d2, fmtDate, fmtMoney, fmtShortVND, now } from './format.js';
import { logoOf, pmLogo } from './logos.js';
import { decisionOf, get, riskRows, subUrl } from './records.js';
import { S } from '../state.js';

// "Cần bạn làm": red groups first, each row = logo + what + when/amount + one action
export function todoGroups() {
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
