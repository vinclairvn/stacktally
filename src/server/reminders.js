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
    child.once('close', code => code === 0 ? resolve() : reject());
    child.stdin.on('error', reject);
    child.stdin.end(cmd.input);
  });
}

const enabled = n => Boolean(n && (n.os || n.ntfy.on || n.webhook.on));

export function reminderService(dir, version, { now = Date.now, fetch: request = fetch, notify = nativeNotification } = {}) {
  const log = paths(dir).sent;
  const stop = new AbortController();
  let timer, running, checking;
  function update() {
    if (!checking) checking = checkUpdate(dir, version, { now, fetch: request, signal: stop.signal }).finally(() => { checking = null; });
    return checking;
  }
  // Only evict active-window claims after their occurrence is past. A busy workspace
  // can fill the log; withholding a new claim then avoids re-sending the oldest event.
  function ledger(event) {
    const tm = now();
    let sent, claimed = false;
    changeSidecar(log, [], rows => {
      const keep = rows.filter(row => tm - row.time < 120 * core.DAY);
      sent = keep.map(row => row.key);
      if (event && !sent.includes(event.key)) {
        if (keep.length >= 500) {
          const old = keep.findIndex(row => row.until < tm);
          if (old < 0) return;
          keep.splice(old, 1);
        }
        keep.push({ key: event.key, time: tm, until: event.kind === 'reset' ? tm + 120 * core.DAY : event.at + core.DAY });
        claimed = true;
      }
      if (claimed || keep.length !== rows.length) return keep;
    });
    return { sent, claimed };
  }
  function browserClaim(key) {
    const { db, ok } = readDb(dir);
    if (!ok || enabled(db.settings.notifications)) return false;
    const event = core.dueReminders(db, now()).find(e => e.key === key);
    return event ? ledger(event).claimed : false;
  }
  async function deliver(n, msg) {
    const jobs = [];
    if (n.os) jobs.push(Promise.resolve().then(() => notify(msg, stop.signal)));
    for (const channel of ['ntfy', 'webhook']) {
      if (!n[channel].on) continue;
      const json = channel === 'webhook';
      jobs.push((async () => {
        const res = await request(n[channel].url, { method: 'POST', redirect: 'error',
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]),
          headers: { 'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8' },
          body: json ? JSON.stringify(msg, null, 2) : core.reminderText(msg) });
        await res.body?.cancel();
        if (!res.ok) throw new Error();
      })());
    }
    const results = await Promise.allSettled(jobs);
    return results.length > 0 && results.every(r => r.status === 'fulfilled');
  }
  function example(db) {
    const lang = pickLang(db.settings.lang);
    return core.exampleReminder(translator(lang), lang);
  }
  async function testSend(baseRev) {
    const { db, ok } = readDb(dir);
    if (db.meta.revision !== baseRev) return 'stale';
    if (!ok || !enabled(db.settings.notifications)) return false;
    return deliver(db.settings.notifications, example(db));
  }
  async function processDue() {
    const { db, ok } = readDb(dir), n = db.settings.notifications;
    if (!ok || !enabled(n)) {
      if (fs.existsSync(log)) ledger();
      return;
    }
    const lang = pickLang(db.settings.lang), t = translator(lang);
    const due = core.dueReminders(db, now()), sent = new Set(ledger().sent);
    for (const e of due) {
      if (sent.has(e.key)) continue;
      // A user may disable a channel or replace their data during an earlier delivery.
      if (stop.signal.aborted || readDb(dir).db.meta.revision !== db.meta.revision) return;
      if (ledger(e).claimed) await deliver(n, core.reminderPayload(e, t, lang));
    }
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
