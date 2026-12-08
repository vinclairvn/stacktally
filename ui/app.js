import { api, connectBrowser, loadFromServer, loadText, poll } from './lib/api.js';
import { countdown, now } from './lib/format.js';
import { locale, t } from './lib/i18n.js';
import { loadIllustrations } from './lib/ill.js';
import { ALIAS, VIEWS, render } from './render.js';
import { LS, S, lsGet } from './state.js';
import { reminderStatus } from './views/settings.js';
import './events.js';

// ---------- ticking: countdowns, notifications, file polling ----------
setInterval(function () {
  document.querySelectorAll('[data-until]').forEach(function (el) { var u = +el.dataset.until; el.textContent = countdown(u); if (u <= now()) { render(); } });
}, 1000);
setInterval(function () {
  poll();
  if (S.db && S.view === 'settings') reminderStatus();
}, 5000);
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
  loadFromServer().then(function () { notify(); });
})();
window.stacktallyUI = { S: S, loadText: loadText, render: render };
