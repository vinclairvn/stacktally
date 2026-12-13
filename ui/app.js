import { api, connectBrowser, loadFromServer, loadText, poll } from './lib/api.js';
import { countdown, now } from './lib/format.js';
import { loadUsage } from './connections.js';
import { updateStatus } from './shell.js';
import { locale, t } from './lib/i18n.js';
import { loadIllustrations } from './lib/ill.js';
import { ALIAS, VIEWS, render } from './render.js';
import { LS, S, lsGet } from './state.js';
import { reminderStatus } from './views/settings.js';
import './events.js';

// ---------- ticking: countdowns, notifications, file polling ----------
setInterval(function () {
  let due = false;
  document.querySelectorAll('[data-until]').forEach(function (el) { var u = +el.dataset.until; el.textContent = countdown(u); if (u <= now()) due = true; });
  document.querySelectorAll('.ai-table [data-reset]').forEach(el => { if (+el.dataset.reset <= now()) due = true; });
  if (due && !S.modal && !S.setup) render();
}, 1000);
setInterval(function () {
  poll();
  if (!S.stopped && S.db && S.view === 'settings') reminderStatus();
}, 5000);
function checkUsage() {
  if (!S.db || S.stopped || S.offline || S.modal || S.arrange || S.usageBusy || S.mode === 'none') return;
  if (S.view === 'ai') loadUsage();
}
window.addEventListener('stacktally-status', updateStatus);
window.addEventListener('hashchange', checkUsage);
setInterval(function () {
  if (S.db && !S.modal && !S.arrange && !S.stopped && !S.drawer &&
      !document.activeElement?.closest('input,select,textarea,details,dialog')) {
    if (S.view === 'today' || S.view === 'ai') render();
    checkUsage();
  }
}, 60000);
setInterval(notify, 60000);
async function notify() {
  if (!S.db || S.mode !== 'rw' || S.offline || !window.Notification || Notification.permission !== 'granted') return;
  var n = S.db.settings.notifications;
  if (n && (n.os || n.ntfy.on || n.webhook.on)) return;
  try {
    var due = core.dueReminders(S.db, now());
    if (!due.length) return;
    var log = await api('/api/reminders/sent');
    if (log._status !== 200) return;
    var sent = new Set(log.sent), legacy = {};
    try { legacy = JSON.parse(lsGet(LS.notified) || '{}') || {}; } catch { /* Discard an unreadable old tab log. */ }
    var cutoff = core.dayKey(now() - 30 * core.DAY);
    for (var e of due) {
      if (sent.has(e.key)) continue;
      var claim = await api('/api/reminders/sent', { method: 'POST', body: { key: e.key } });
      if (!claim.claimed || legacy[e.key] >= cutoff) continue;
      var msg = core.reminderPayload(e, t, locale());
      new Notification(msg.title, { body: msg.body, tag: e.key });
    }
  } catch { /* A tab without a confirmed claim waits for the next tick. */ }
}
// ---------- boot ----------
function showUnpaired() {
  document.getElementById('app').hidden = true;
  const screen = document.getElementById('unpaired');
  screen.firstElementChild.textContent = t('pair.disconnected');
  screen.hidden = false;
  S.mode = 'none';
  S.offline = true;
}
window.addEventListener('stacktally-disconnected', showUnpaired);
window.addEventListener('hashchange', () => { if (location.hash.startsWith('#pair=')) location.reload(); });
(async function boot() {
  const connecting = connectBrowser().catch(() => false);
  var th = lsGet(LS.theme) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = th;
  if (!await connecting) { showUnpaired(); return; }
  var hm = location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?/) || [], v = hm[1] || lsGet(LS.view); v = ALIAS[v] || v; S.view = VIEWS[v] ? v : 'today';
  if (S.view === 'subs' && hm[2]) S.subsGroup = hm[2] === 'all' ? '' : hm[2]; // a Plans page opened by its address keeps its group
  loadIllustrations(render); render();
  loadFromServer().then(function () { notify(); checkUsage(); });
})();
window.stacktallyUI = { S: S, loadText: loadText, render: render };
