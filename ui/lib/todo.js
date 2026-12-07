import { dueChip } from './chips.js';
import { extBtn, h } from './dom.js';
import { d2, fmtDate, fmtMoney, fmtShort, now } from './format.js';
import { t as tr, tn } from './i18n.js';
import { logoOf, pmLogo } from './logos.js';
import { decisionOf, get, riskRows, subUrl } from './records.js';
import { S } from '../state.js';

// What you need to do: red groups first, each row = logo + what + when/amount + one action
export function todoGroups() {
  var t = now(), dec = core.renewalDecisions(S.db, t), out = [];
  function row(logo, what, sub, acts, open) { return '<div class="trow"' + (open ? ' data-open="' + h(open) + '"' : '') + '>' + logo + '<div class="tw"><b>' + what + '</b><small title="' + h(String(sub).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()) + '">' + sub + '</small></div><span class="acts">' + acts + '</span></div>'; }
  var decide = dec.pending.map(function (x) {
    var mon = x.c === 'subscriptions' ? core.monthlyCost(S.db, x.rec).amount : x.amount ? x.amount / 12 : null;
    return row(logoOf(x.c, x.rec), h(x.rec.name), fmtDate(x.at) + ' · ' + (x.money ? h(fmtMoney(x.money)) : '—') + (mon ? ' ' + tr('todo.mon', { v: fmtShort(mon) }) : '') + ' · ' + dueChip(x.at),
      '<button class="btn sm keep" data-act="decide" data-ref="' + x.c + ':' + h(x.rec.id) + '" data-v="keep" data-for="' + x.when + '">' + tr('seg.keep') + '</button><button class="btn sm dropb" data-act="decide" data-ref="' + x.c + ':' + h(x.rec.id) + '" data-v="drop" data-for="' + x.when + '">' + tr('seg.drop') + '</button>', x.c + ':' + x.rec.id);
  });
  out.push({ k: 'decide', title: tr('todo.g.decide'), icon: 'cal', tone: 'amber', items: decide });
  var off = dec.todos.map(function (x) {
    var pv = get('providers', x.c === 'domains' ? x.rec.registrarId : x.rec.providerId);
    return x.todo === 'turn_off' ? row(logoOf(x.c, x.rec), h(tr('todo.turn_off', { name: x.rec.name })), h(tr('todo.turn_off.sub', { site: pv ? pv.name : tr('todo.provider_page'), date: fmtDate(x.at) })) + ' · ' + dueChip(x.at), extBtn(x.c === 'domains' ? pv && pv.billingUrl : subUrl(x.rec), tr('todo.open_page')) + '<button class="btn sm" data-act="turned-off" data-ref="' + x.c + ':' + h(x.rec.id) + '">' + tr('todo.turned_off') + '</button>', x.c + ':' + x.rec.id)
      : row(logoOf(x.c, x.rec), h(tr('todo.renew_by_hand', { name: x.rec.name })), tr('todo.renew_by_hand.sub', { date: fmtDate(x.at) }) + ' · ' + dueChip(x.at), extBtn(pv && pv.billingUrl, tr('todo.open_page')), x.c + ':' + x.rec.id);
  });
  var cards = [];
  core.cardRisks(S.db, t).forEach(function (r) {
    r.providers.forEach(function (g) {
      var pv = get('providers', g.providerId), first = g.firstAt;
      cards.push(row('<span class="logo">' + pmLogo(r.pm) + '</span>', h(tr('todo.card_expires', { label: r.pm.label, date: d2(r.pm.expMonth) + '/' + r.pm.expYear, site: pv ? pv.name : '?' })),
        tn('todo.n_charges', g.items.length) + (first ? ' · ' + tr('todo.first_charge', { date: fmtDate(first) }) : '') + ': ' + h(g.items.map(function (i) { return i.rec.name; }).slice(0, 2).join(', ')) + (g.items.length > 2 ? '…' : ''), extBtn(pv && pv.billingUrl, tr('todo.open_billing', { name: pv ? pv.name : '' })), 'providers:' + (g.providerId || '')));
    });
  });
  out.push({ k: 'cards', title: tr('todo.g.cards'), icon: 'cards', tone: cards.length && core.cardRisks(S.db, t).some(function (r) { return r.soon; }) ? 'red' : 'amber', items: cards });
  var lose = core.renewals(S.db, t, t + 60 * core.DAY).filter(function (e) { return e.kind === 'domain_expires' && e.domain.autoRenew !== true && decisionOf('domains', e.domain) !== 'drop'; }).map(function (e) {
    var pv = get('providers', e.domain.registrarId);
    return row(logoOf('domains', e.domain), h(e.domain.name), tr('todo.expires', { date: fmtDate(e.at) }) + ' · ' + tr(e.domain.autoRenew === false ? 'todo.auto_off' : 'todo.auto_unknown') + ' · ' + dueChip(e.at), extBtn(pv && pv.billingUrl, tr('todo.open_site', { name: pv ? pv.name : '' })), 'domains:' + e.domain.id);
  });
  out.push({ k: 'lose', title: tr('todo.g.lose'), icon: 'domains', tone: 'red', items: lose });
  var mine = [];
  S.db.subscriptions.forEach(function (s) { if (s.todo) mine.push(row(logoOf('subscriptions', s), h(s.name) + ': ' + h(s.todo), h(s.todoNote || tr('todo.own_default')), extBtn(subUrl(s), tr('todo.open_page')) + '<button class="btn sm" data-act="todo-done" data-ref="subscriptions:' + h(s.id) + '">' + tr('todo.done') + '</button>', 'subscriptions:' + s.id)); });
  core.renewals(S.db, t, t + core.DAY).forEach(function (e) { if (e.kind === 'overdue') mine.push(row(logoOf('subscriptions', e.sub), h(tr('todo.overdue', { name: e.sub.name })), fmtDate(e.at) + ' · ' + tr('todo.overdue.sub'), extBtn(subUrl(e.sub), tr('todo.open_page')), 'subscriptions:' + e.sub.id)); });
  var risks = riskRows(true), riskRed = core.concentrationRisks(S.db, t, S.info || {}).some(function (r) { return r.level === 'red'; });
  out.push({ k: 'risk', title: tr('todo.g.risk'), icon: 'alert', tone: riskRed ? 'red' : 'amber', items: risks });
  out.push({ k: 'mine', title: tr('todo.g.mine'), icon: 'check', tone: 'amber', items: off.concat(mine) });
  return out.sort(function (a, b) { return (b.tone === 'red' && b.items.length ? 1 : 0) - (a.tone === 'red' && a.items.length ? 1 : 0); });
}
