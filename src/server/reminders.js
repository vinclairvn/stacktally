import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { core } from '../core/index.js';
import { changeSidecar, paths, readDb } from './store.js';
import { pickLang, translator } from '../i18n/cli.js';

const RELEASE = 'https://api.github.com/repos/vinclairvn/stacktally/releases/latest';
const TAG = /^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const POLL = 15 * 60 * 1000;

function available(tag, version) {
  if (!TAG.test(tag) || !TAG.test(version)) return null;
  const newer = tag.match(TAG).slice(1).map(Number), current = version.match(TAG).slice(1).map(Number);
  const i = newer.findIndex((part, index) => part !== current[index]);
  return i >= 0 && newer[i] > current[i] ? { version: newer.join('.'), url: 'https://github.com/vinclairvn/stacktally/releases/tag/' + tag } : null;
}

export async function checkUpdate(dir, version, { now = Date.now, fetch: request = fetch, signal } = {}) {
  const { db, ok } = readDb(dir);
  if (!ok || !db.settings.notifications?.updateCheck) return null;
  const file = path.join(paths(dir).state, 'update-check.json'), checked = now();
  let due = false, tag;
  try {
    changeSidecar(file, {}, cache => {
      tag = cache.tag;
      if (Number.isFinite(cache.checked) && checked - cache.checked < core.DAY) return;
      due = true;
      return { checked, tag };
    });
    if (due) {
      const timeout = AbortSignal.timeout(8000);
      const res = await request(RELEASE, { method: 'GET', headers: { 'User-Agent': 'stacktally/' + version },
        redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (!res.ok) { await res.body?.cancel(); return available(tag, version); }
      const latest = (await res.json()).tag_name;
      if (typeof latest === 'string' && TAG.test(latest)) {
        tag = latest;
        changeSidecar(file, {}, cache => cache.checked === checked ? { checked, tag } : undefined);
      }
    }
  } catch { /* Keep the last known release and the attempt time through network failures. */ }
  return available(tag, version);
}

const windowsToast = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
$m = [Console]::In.ReadToEnd() | ConvertFrom-Json
$manager = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]
$template = [Windows.UI.Notifications.ToastTemplateType, Windows.UI.Notifications, ContentType=WindowsRuntime]::ToastText02
$xml = $manager::GetTemplateContent($template)
$text = $xml.GetElementsByTagName('text')
[void]$text.Item(0).AppendChild($xml.CreateTextNode($m.title))
[void]$text.Item(1).AppendChild($xml.CreateTextNode($m.body))
$toast = [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType=WindowsRuntime]::new($xml)
$manager::CreateToastNotifier('Microsoft.Windows.PowerShell').Show($toast)
`;
const appleScript = 'on run argv\n display notification (item 2 of argv) with title (item 1 of argv)\nend run';

export function osCommand(platform, { title, body }) {
  if (platform === 'win32') return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand',
    Buffer.from(windowsToast, 'utf16le').toString('base64')], input: JSON.stringify({ title, body }) };
  if (platform === 'darwin') return { file: '/usr/bin/osascript', args: ['-e', appleScript, '--', title, body] };
  if (platform === 'linux') return { file: 'notify-send', args: ['--', title, body] };
  return null;
}

function nativeNotification(msg, signal) {
  return new Promise((resolve, reject) => {
    const cmd = osCommand(process.platform, msg);
    if (!cmd) return reject();
    const child = spawn(cmd.file, cmd.args, { shell: false, windowsHide: true, timeout: 8000, signal, stdio: ['pipe', 'ignore', 'ignore'] });
    child.once('error', reject);
    // Killed by the timeout after launch: the notification may already be on screen.
    child.once('close', (code, sig) => code === 0 ? resolve() : reject(Object.assign(new Error(), { shown: sig ? 'maybe' : 'no' })));
    child.stdin.on('error', reject);
    child.stdin.end(cmd.input);
  });
}

const enabled = n => Boolean(n && (n.os || n.ntfy.on || n.webhook.on));
const CHANNELS = ['os', 'ntfy', 'webhook'];
const on = (n, c) => c === 'os' ? Boolean(n.os) : Boolean(n[c].on);
const MAX_TRIES = 3;
// 408 and 425 say the server did not process the request; 429 and 5xx ask to come back later.
const RETRY_STATUS = new Set([408, 425, 429]);
// Errors raised before any byte of the request left this machine.
const NOT_SENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'UND_ERR_CONNECT_TIMEOUT']);

export function reminderService(dir, version, { now = Date.now, fetch: request = fetch, notify = nativeNotification, live = () => [] } = {}) {
  const log = paths(dir).sent;
  const stop = new AbortController();
  let timer, running, checking;
  function update() {
    if (!checking) checking = checkUpdate(dir, version, { now, fetch: request, signal: stop.signal }).finally(() => { checking = null; });
    return checking;
  }
  // The sent log holds one row per reminder: { key, time, until, ch? }. ch has one entry per channel picked when the
  // reminder was first claimed: { s: state, n: attempts }. States: pending (being sent), sent, retry (a transient
  // failure; sent again on a later tick, MAX_TRIES attempts in all), failed (refused, or out of attempts) and unknown
  // (the attempt may have arrived: a timeout, a shutdown, or a run that stopped mid-delivery; never sent again).
  // A row without ch (browser claims, older versions) is finished. A channel that succeeded is never sent again.
  // Only evict active-window claims after their occurrence is past. A busy workspace
  // can fill the log; withholding a new claim then avoids re-sending the oldest event.
  function ledger(event, fresh) {
    const tm = now();
    let sent, row = null, claimed = false;
    changeSidecar(log, [], rows => {
      const keep = rows.filter(row => tm - row.time < 120 * core.DAY);
      sent = keep.map(row => row.key);
      let changed = keep.length !== rows.length;
      if (event) row = keep.find(r => r.key === event.key) || null;
      if (event && !row) {
        if (keep.length >= 500) {
          const old = keep.findIndex(row => row.until < tm);
          if (old < 0) return changed ? keep : undefined;
          keep.splice(old, 1);
        }
        row = { key: event.key, time: tm, until: event.kind === 'reset' ? tm + 120 * core.DAY : event.at + core.DAY };
        if (fresh) row.ch = Object.fromEntries(fresh.map(c => [c, { s: 'retry', n: 0 }]));
        keep.push(row);
        claimed = changed = true;
      }
      if (row?.ch && fresh) {
        for (const [c, st] of Object.entries(row.ch)) {
          if (st.s === 'pending') { st.s = 'unknown'; changed = true; }
          else if (st.s === 'retry' && fresh.includes(c)) { st.s = 'pending'; st.n++; changed = true; }
        }
      }
      if (changed) return keep;
    });
    const todo = row?.ch ? Object.keys(row.ch).filter(c => row.ch[c].s === 'pending') : [];
    return { sent, claimed, todo };
  }
  function settle(key, outcome) {
    changeSidecar(log, [], rows => {
      const row = rows.find(r => r.key === key);
      if (!row?.ch) return;
      for (const [c, s] of Object.entries(outcome)) {
        const st = row.ch[c];
        if (st?.s === 'pending') st.s = s === 'retry' && st.n >= MAX_TRIES ? 'failed' : s;
      }
      return rows;
    });
  }
  function browserClaim(key) {
    const { db, ok } = readDb(dir);
    if (!ok || enabled(db.settings.notifications)) return false;
    const event = core.dueReminders(db, now(), live()).find(e => e.key === key);
    return event ? ledger(event).claimed : false;
  }
  // A network error before the request was sent, or a status that says "try later", is worth another try.
  // A timeout or a shutdown after sending may have delivered, so it is not repeated.
  function failure(err) {
    if (stop.signal.aborted) return 'unknown';
    return NOT_SENT.has(err?.cause?.code) || NOT_SENT.has(err?.code) ? 'retry' : 'unknown';
  }
  async function deliver(n, msg, only = CHANNELS.filter(c => on(n, c))) {
    const jobs = only.map(async channel => {
      if (channel === 'os') {
        try { await notify(msg, stop.signal); return 'sent'; } catch (err) { return stop.signal.aborted || err?.shown === 'maybe' ? 'unknown' : 'retry'; }
      }
      const json = channel === 'webhook';
      try {
        const res = await request(n[channel].url, { method: 'POST', redirect: 'error',
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]),
          headers: { 'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8' },
          body: json ? JSON.stringify(msg, null, 2) : core.reminderText(msg) });
        // The status decides; a body that fails to close is cleanup, not the outcome.
        try { await res.body?.cancel(); } catch { }
        if (res.ok) return 'sent';
        return RETRY_STATUS.has(res.status) || res.status >= 500 ? 'retry' : 'failed';
      } catch (err) { return failure(err); }
    });
    const results = await Promise.all(jobs);
    return Object.fromEntries(only.map((c, i) => [c, results[i]]));
  }
  function example(db) {
    const lang = pickLang(db.settings.lang);
    return core.exampleReminder(translator(lang), lang);
  }
  async function testSend(baseRev) {
    const { db, ok } = readDb(dir);
    if (db.meta.revision !== baseRev) return 'stale';
    if (!ok || !enabled(db.settings.notifications)) return false;
    const outcome = Object.values(await deliver(db.settings.notifications, example(db)));
    return outcome.length > 0 && outcome.every(s => s === 'sent');
  }
  async function processDue() {
    const { db, ok } = readDb(dir), n = db.settings.notifications;
    if (!ok || !enabled(n)) {
      if (fs.existsSync(log)) ledger();
      return;
    }
    const lang = pickLang(db.settings.lang), t = translator(lang), channels = CHANNELS.filter(c => on(n, c));
    const rows = new Map(readSent().map(row => [row.key, row]));
    for (const e of core.dueReminders(db, now(), live())) {
      const row = rows.get(e.key);
      if (row && !(row.ch && Object.values(row.ch).some(st => st.s === 'retry' || st.s === 'pending'))) continue;
      // A user may disable a channel or replace their data during an earlier delivery.
      if (stop.signal.aborted || readDb(dir).db.meta.revision !== db.meta.revision) return;
      const { todo } = ledger(e, channels);
      if (todo.length) settle(e.key, await deliver(n, core.reminderPayload(e, t, lang), todo));
    }
  }
  // Applies the retention limit on every tick, even when nothing is due.
  function readSent() {
    const tm = now();
    let rows = [];
    changeSidecar(log, [], r => {
      rows = r.filter(row => tm - row.time < 120 * core.DAY);
      if (rows.length !== r.length) return rows;
    });
    return rows;
  }
  function tick() {
    if (!running && !stop.signal.aborted) running = Promise.allSettled([
      processDue(), update()
    ]).finally(() => { running = null; });
    return running;
  }
  return { tick, update, sent: () => ledger().sent, browserClaim, testSend, example,
    start() { if (timer) return; tick(); timer = setInterval(tick, POLL); timer.unref(); },
    close() { clearInterval(timer); stop.abort(); } };
}
