import { arrange } from '../arrange.js';
import { claudeCard } from '../lib/claude.js';
import { blk, h, ic, lrow, okLine, pageHead, sectionHead } from '../lib/dom.js';
import { countdown, d2, fmtDate, wdName } from '../lib/format.js';
import { t as tr } from '../lib/i18n.js';
import { logoImg } from '../lib/logos.js';
import { claudeAccounts } from '../lib/records.js';
import { toolbar } from '../lib/table.js';
import { S } from '../state.js';
import { subsTable } from './subs.js';

// ---------- AI: row 1 = Claude accounts (1 each); row 2 = rotation (2) + resets (1); row 3 = all AI plans (3) ----------
export function vAI() {
  var cls = claudeAccounts(), ready = cls.filter(function (x) { return x.st.state === 'ready'; }).length, subs = S.db.subscriptions.filter(function (s) { return s.category === 'ai' && ['canceled', 'expired'].indexOf(s.status) < 0; });
  var html = pageHead(tr('nav.ai'), h(tr('ai.lede', { ready: ready, n: cls.length })), '<button class="btn" data-act="new-obs">' + ic('plus') + tr('cl.new_obs') + '</button><button class="btn pri" data-act="new" data-c="subscriptions">' + ic('plus') + tr('ai.add_plan') + '</button>');
  var B = [{ id: 'accounts', w: 3, html: '<div class="s3">' + sectionHead('<img src="assets/logos/claude.svg" alt="">', tr('ai.accounts'), cls.length, '') + '</div>' }].concat(cls.map(function (x, i) { return { id: 'c:' + x.a.id, w: 1, html: '<div class="s1">' + claudeCard(x, i === 0 && x.st.state === 'ready') + '</div>' }; }));
  var rot = cls.filter(function (x) { return x.a.notes && /rotat|lu\u00e2n phi\u00ean/i.test(x.a.notes); });
  var rs = cls.filter(function (x) { return x.st.resetAt; }).sort(function (a, b) { return a.st.resetAt - b.st.resetAt; });
  var resets = sectionHead('refresh', tr('ai.resets'), rs.length || null, '', null, null, 'claude') + (rs.length ? rs.map(function (x) { var r = x.st.resetAt, v = core.vn(r); return lrow(logoImg('claude'), h(x.email ? x.email.address.replace(/@.*/, '') : x.a.handle), h(wdName(v.wd) + ' ' + fmtDate(r, false) + ' ' + d2(v.h) + ':' + d2(v.mi) + (x.st.estimated ? ' (' + tr('cl.estimated') + ')' : '')), h(countdown(r)), 'accounts:' + x.a.id); }).join('') : okLine(tr('ai.no_resets')));
  if (rot.length) B.push({ id: 'rotation', w: 2, html: blk(2, sectionHead('refresh', tr('ai.rotation'), rot.length, '', null, null, 'claude') + rot.map(function (x) { return lrow(logoImg('claude'), h(x.email ? x.email.address : x.a.handle), h(x.a.notes), '', 'accounts:' + x.a.id); }).join('')) }, { id: 'resets', w: 1, html: blk(1, resets) });
  else B.push({ id: 'resets', w: 3, html: blk(3, resets) });
  var t = subsTable('ai', subs);
  B.push({ id: 'all', w: 3, html: blk(3, sectionHead('ai', tr('ai.all'), subs.length, '') + toolbar('ai', [], 'tb.u.plan') + t, 'flat') });
  return html + arrange('ai', B);
}
