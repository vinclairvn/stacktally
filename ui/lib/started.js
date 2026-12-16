import { calendarOwnsFirstPlan } from './calendar.js';
import { blk, h, ic, sectionHead } from './dom.js';
import { t } from './i18n.js';
import { ill } from './ill.js';
import { showStarted, startedItems } from './setup.js';
import { S } from '../state.js';
import { api } from './api.js';
import { toast } from './dom.js';
import { render } from '../render.js';

// ---------- the "Getting started" checklist on Today: a normal block of the right-hand column; which items are ticked is decided in lib/setup.js ----------
var ICON = { plan: 'subs', card: 'cards', rate: 'wallet', reminders: 'bell', backup: 'download', icon: 'monitor' };
// Is there a desktop icon, and can one be made here? Asked once per page load; the answer comes from the server.
function iconState() {
  if (S.shortcut === undefined) { S.shortcut = null; api('/api/shortcut').then(function (j) { if (j._status === 200) { S.shortcut = j; render(); } }).catch(function () { }); }
  return S.shortcut;
}
export async function makeIcon(btn) {
  if (btn) btn.disabled = true;
  var j = await api('/api/shortcut', { method: 'POST', body: {} }).catch(function () { return null; });
  if (j && j._status === 200) { S.shortcut = { can: true, made: true }; toast(t('gs.icon_done')); } else toast(t('gs.icon_failed'));
  render();
}
export function startedBlock() {
  if (!S.db || !showStarted(S.db)) return null;
  var notif = window.Notification ? Notification.permission : 'unsupported', items = startedItems(S.db, { notif: notif, icon: iconState() }), done = items.filter(function (i) { return i.done; }).length, all = done === items.length;
  var skipPlan = calendarOwnsFirstPlan(), rows = items.map(function (i) {
    var text = t('gs.i_' + i.id, { cur: i.cur }), btn = '';
    if (!i.done) {
      if (i.id === 'plan') btn = skipPlan ? '' : '<button class="btn sm" data-act="new" data-c="subscriptions">' + t('gs.add') + '</button>';
      else if (i.id === 'card') btn = '<button class="btn sm" data-act="new" data-c="paymentMethods">' + t('gs.add') + '</button>';
      else if (i.id === 'rate') btn = '<button class="btn sm" data-act="fx-add">' + t('gs.add') + '</button>';
      else if (i.id === 'reminders') btn = i.notif === 'default' ? '<button class="btn sm" data-act="notif">' + t('gs.turn_on') + '</button>' : '<small class="muted">' + t(i.notif === 'denied' ? 'gs.blocked' : 'gs.unsupported') + '</small>';
      else if (i.id === 'icon') btn = '<button class="btn sm" data-act="make-icon">' + t('gs.make') + '</button>';
      else if (i.id === 'backup') btn = '<button class="btn sm" data-act="backup-seen">' + t('gs.check') + '</button>';
    }
    return '<li class="gs-i' + (i.done ? ' done' : '') + '"><span class="gs-ck" aria-hidden="true">' + (i.done ? ic('check') : '') + '</span><span class="gs-t">' + ic(ICON[i.id]) + '<span>' + h(text) + '</span><span class="vh">' + h(t(i.done ? 'gs.is_done' : 'gs.is_open')) + '</span></span>' + btn + '</li>';
  }).join('');
  var head = sectionHead('check', t('gs.title'), null, '', '<button class="ib" data-act="started-hide" title="' + h(t('gs.hide')) + '" aria-label="' + h(t('gs.hide')) + '">×</button>', null, 'save');
  var body = '<div class="gs-top">' + ill('getting-started') + '<div class="gs-prog"><b>' + h(t('gs.progress', { done: done, total: items.length })) + '</b><div class="bar"><i style="width:' + Math.round(done * 100 / items.length) + '%"></i></div></div></div><ul class="gs-l">' + rows + '</ul>' +
    (all ? '<div class="gs-end"><span>' + h(t('gs.all_done')) + '</span><button class="btn sm" data-act="started-hide">' + t('gs.hide_btn') + '</button></div>' : '');
  return { id: 'started', w: 1, stretch: true, html: blk(1, head + body) };
}
