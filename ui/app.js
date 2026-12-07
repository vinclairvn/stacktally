import { api, loadFromServer, loadText, poll } from './lib/api.js';
import { countdown, fmtDate, fmtMoney, fmtVND, now } from './lib/format.js';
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
