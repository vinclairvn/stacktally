import { loadFromServer, loadText, poll } from './lib/api.js';
import { countdown, fmtDate, fmtMoney, fmtRep, now } from './lib/format.js';
import { t } from './lib/i18n.js';
import { loadIllustrations } from './lib/ill.js';
import { claudeAccounts } from './lib/records.js';
import { ALIAS, VIEWS, render } from './render.js';
import { LS, S, lsGet } from './state.js';
import './events.js'; // registers the click, submit, input, change, key and hashchange handlers

// ---------- ticking: countdowns, notifications, file polling ----------
setInterval(function () {
  document.querySelectorAll('[data-until]').forEach(function (el) { var u = +el.dataset.until; el.textContent = countdown(u); if (u <= now()) { render(); } });
}, 1000);
setInterval(poll, 5000);
setInterval(notify, 60000);
function notify() {
  if (!S.db || !window.Notification || Notification.permission !== 'granted') return;
  var tm = now(), today = core.isoVN(tm).slice(0, 10), sent = JSON.parse(lsGet(LS.notified) || '{}'), msgs = [];
  claudeAccounts().forEach(function (x) { if (x.st.state === 'likely_reset') msgs.push(['reset:' + x.a.id + ':' + x.st.lastResetAt, t('notify.reset', { who: x.email ? x.email.address : x.a.handle }), t('notify.reset_body')]); });
  // one reminder per charge for each of the days chosen in settings.alertDays (default 7, 14 and 30 days before): the nearest threshold the charge is inside of
  var days = (S.db.settings.alertDays || [7, 14, 30]).filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; }), win = days.length ? days[days.length - 1] : 7;
  core.renewals(S.db, tm, tm + win * core.DAY).forEach(function (e) { if (e.kind === 'charge' || e.kind === 'domain_autorenew') { var left = Math.ceil((e.at - tm) / core.DAY), th = days.find(function (x) { return x >= left; }) || win; msgs.push(['renew:' + (e.sub || e.domain).id + ':' + e.at + ':' + th, t('notify.renews', { name: e.sub ? e.sub.name : e.domain.name, date: fmtDate(e.at) }), (e.money ? fmtMoney(e.money) : '') + (e.amount != null && e.estimated ? ' ≈ ' + fmtRep(e.amount) : '')]); } });
  // a trial that ends inside the same window: the same alert days, until you decided
  core.renewals(S.db, tm, tm + win * core.DAY).forEach(function (e) { if (e.kind === 'trial_ends' && !e.late && !e.decision) { var left = Math.ceil((e.at - tm) / core.DAY), th = days.find(function (x) { return x >= left; }) || win; msgs.push(['trial:' + e.sub.id + ':' + e.at + ':' + th, t('notify.trial_ends', { name: e.sub.name, date: fmtDate(e.at) }), e.after ? t('notify.trial_after', { price: fmtMoney(e.after) }) : t('notify.trial_no_price')]); } });
  msgs.forEach(function (m) { if (sent[m[0]]) return; new Notification(m[1], { body: m[2], tag: m[0] }); sent[m[0]] = today; });
  Object.keys(sent).forEach(function (k) { if (sent[k] < core.isoVN(tm - 30 * core.DAY).slice(0, 10)) delete sent[k]; });
  localStorage.setItem(LS.notified, JSON.stringify(sent));
}
// ---------- boot ----------
(function boot() {
  var th = lsGet(LS.theme) || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = th;
  var hm = location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?/) || [], v = hm[1] || lsGet(LS.view); v = ALIAS[v] || v; S.view = VIEWS[v] ? v : 'today';
  if (S.view === 'subs' && hm[2]) S.subsGroup = hm[2] === 'all' ? '' : hm[2]; // a Plans page opened by its address keeps its group
  loadIllustrations(render); render();
  loadFromServer().then(function () { notify(); });
})();
window.stacktallyUI = { S: S, loadText: loadText, render: render };
