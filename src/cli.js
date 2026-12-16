// stacktally CLI (bin/stacktally.js checks the Node version, then loads this file). `stacktally` = start the local server and open the browser.
// Data workspace: --data <dir>, else STACKTALLY_DATA, else %LOCALAPPDATA%\StackTally (~/.stacktally elsewhere).
// When the server for that workspace is running, writes go through it; otherwise the CLI takes the file lock itself.
// All text goes through src/i18n/cli.js (en, vi): workspace settings.lang, else STACKTALLY_LANG, else en.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { browserCommand } from './browser.js';
const argv = process.argv.slice(2);
const wrapped = argv[0] === 'usage' && argv[1] === 'statusline' && argv.includes('--');
// On the status line's hot path, load workspace code only after returning the user's output.
const normal = specifier => wrapped ? {} : import(specifier);
const { core } = await normal('./core/index.js');
const { defaultDataDir, ensureWorkspace, migrateLegacy, migrateChecked, readDb, applyAndWrite, paths, workspaceInfo, backupInfo, restoreBackup, replaceImport, langOf } = await normal('./server/store.js');
const { checkUpdate } = await normal('./server/reminders.js');
const { createServer, findRunning, requestControl, serverFile, validPort, DEFAULT_PORT, VERSION } = await normal('./server/server.js');
const { ensurePrivateDir, readPrivateFile, safeStat, writePrivateFile } = await normal('./server/private-fs.js');
const { addLogo, findLogo, slugOf } = await normal('./server/logos.js');
const { buildDemo, demoDir, isDemoWorkspace, DemoError } = await normal('./demo.js');
const { translator, fmtMoney, fmtError, fmtImportError, fmtWhy } = await normal('./i18n/cli.js');

const VALUE_FLAGS = ['data', 'port', 'by', 'ev', 'from', 'to', 'card', 'out', 'slug', 'file', 'color', 'source', 'preview', 'candidate', 'account', 'adapter'];

async function statusLine() {
  const { runStatusLine } = await import('./adapters/claude-code.js');
  const split = argv.indexOf('--'), { flags } = parse(argv.slice(0, split));
  const args = argv.slice(split + 1), sourceId = flags.source;
  const powershell = process.platform === 'win32' && !process.env.MSYSTEM;
  const quote = arg => "'" + arg.replaceAll("'", powershell ? "''" : "'\\''") + "'";
  const command = args[0] === '--stacktally-command' ? JSON.parse(Buffer.from(args[1], 'base64url').toString()) ?? ''
    : args.length === 1 ? args[0] : (powershell ? '& ' : '') + args.map(quote).join(' ');
  const result = await runStatusLine({ command, input: process.stdin, async onReading(reading) {
    if (!sourceId || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(sourceId)) return;
    const { defaultDataDir, paths, acquireLock, releaseLock } = await import('./server/store.js');
    const { ensurePrivateDir, readPrivateFile, safeStat, writePrivateFile } = await import('./server/private-fs.js');
    const p = paths(flags.data || defaultDataDir());
    if (!safeStat(p.data)?.isFile() || !safeStat(p.state)?.isDirectory()) return;
    const file = path.join(p.state, 'usage.json'), lock = file + '.lock';
    const token = acquireLock(lock);
    try {
      if (JSON.parse(readPrivateFile(file))[sourceId]?.push !== true) return;
      const inbox = path.join(p.state, 'usage-inbox');
      ensurePrivateDir(inbox);
      writePrivateFile(path.join(inbox, sourceId + '.json'), JSON.stringify({ sourceId, reading }));
    } finally { releaseLock(lock, token); }
  } });
  process.stdout.write(result.stdout);
  process.exitCode = result.exitCode ?? 1;
}

function parse(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) { const k = a.slice(2); const nx = argv[i + 1]; if (VALUE_FLAGS.includes(k)) { out.flags[k] = nx; i++; } else out.flags[k] = true; }
    else out._.push(a);
  }
  return out;
}

// A missing xdg-open or open must never crash the CLI: the address is printed instead.
function openBrowser(url, onFail) {
  const [cmd, args] = browserCommand(url);
  try {
    const child = spawn(cmd, args, { shell: false, detached: true, windowsHide: true, stdio: 'ignore' });
    child.on('error', onFail);
    child.unref();
  } catch { onFail(); }
}

async function write(dir, ops, by, baseRev, t) {
  const r = await requestControl(dir, '/api/ops', { ops, baseRev, by: 'cli' });
  if (r) {
    const j = r.data;
    if (r.status !== 200) throw new Error(j.error || t('serverStatus', { status: r.status }));
    return { rev: j.rev, changes: j.changes, via: 'server' };
  }
  if (fs.existsSync(serverFile(dir))) console.error(t('notRunning'));
  const out = applyAndWrite(dir, ops, by, baseRev);
  return { rev: out.db.meta.revision, changes: out.changes.length, via: 'file' };
}

function readInput(dir, file) {
  const folder = path.relative(dir, path.resolve(file)).split(path.sep)[0];
  return ['imports', 'exports', 'backups', 'logos'].includes(folder) ? readPrivateFile(file) : fs.readFileSync(file, 'utf8');
}

async function importJson(dir, file, flags, t, say) {
  if (!file) throw new Error(t('importUsage'));
  let raw;
  try { raw = JSON.parse(readInput(dir, file).replace(/^\uFEFF/, '')); }
  catch { throw new Error(t('importRead')); }
  const format = core.detectImportFormat(raw), dry = !!flags.dry, replace = !!flags.replace;
  if (!format || flags.wallos && format !== 'wallos') throw new Error(t('importFormat'));
  if (replace && format !== 'stacktally') throw new Error(t('importReplace'));
  const p = paths(dir);
  const db = fs.existsSync(p.data) ? readDb(dir).db :
    fs.existsSync(p.legacy) ? migrateChecked(JSON.parse(fs.readFileSync(p.legacy, 'utf8')), t) : core.emptyDb();
  core.configure(db.settings);
  let plan, parts;
  try {
    plan = format === 'wallos' ? core.wallosToOps(db, raw) : core.mergeOps(db, raw, replace);
    parts = format === 'wallos' ? core.wallosBatches(plan.ops) : plan.ops.length ? [plan.ops] : [];
  } catch (e) { throw new Error(fmtImportError(t, e)); }
  const { ops, replacement, ...preview } = plan;
  if (ops.length) {
    const v = core.validate(core.applyOps(db, ops, 'cli').db);
    if (!v.ok) throw new Error(fmtImportError(t, { errors: v.errors }));
  }
  const lines = [t('importSummary', preview), ...preview.rows.map((x) => '  ' + x.name + (x.date ? '  ' + x.date : '')),
    ...preview.issues.map((x) => t('importRow', x)), ...preview.conflicts.map((x) => t('importConflict', { ...x, fields: x.fields.join(', ') }))];
  if (preview.blocked) {
    lines.push(t('importBlocked'));
    if (!dry) throw new Error(lines.join('\n'));
  }
  const result = { ok: !preview.blocked, format, dry, replace, ...preview };
  if (dry || !replace && !ops.length) return say(result, lines.join('\n'));
  ensureWorkspace(dir);
  let rev = db.meta.revision;
  if (replace) {
    const r = await requestControl(dir, '/api/import/replace', { confirm: 'replace', baseRev: rev, data: raw });
    if (r) {
      const j = r.data;
      if (r.status !== 200) throw new Error(j.error || t('serverStatus', { status: r.status }));
      rev = j.rev; result.saved = j.saved;
    } else {
      const out = replaceImport(dir, raw, rev);
      rev = out.newRevision; result.saved = out.saved;
    }
  } else {
    let saved = 0;
    try {
      for (const batch of parts) {
        const out = await write(dir, batch, 'cli', rev, t);
        rev = out.rev; saved += out.changes;
      }
    } catch (e) {
      if (!saved) throw e;
      throw new Error(t('importPartial', { n: saved, msg: e.message }));
    }
  }
  if (result.saved) lines.push(t('importSafety', { file: result.saved }));
  return say({ ...result, revision: rev }, lines.concat(t('importDone', { rev })).join('\n'));
}

// Exports never replace a file and never land inside the workspace's data, backups or server-state folders.
function checkExportTarget(dir, out, t) {
  const real = (p) => { let cur = path.resolve(p); const rest = []; while (!fs.existsSync(cur)) { const up = path.dirname(cur); if (up === cur) break; rest.unshift(path.basename(cur)); cur = up; } return path.join(fs.realpathSync(cur), ...rest); };
  const norm = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const p = paths(dir), target = norm(real(out));
  for (const guarded of [path.dirname(p.data), p.backups, p.state]) {
    const rel = path.relative(norm(real(guarded)), target);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) throw new Error(t('exportInside', { dir: guarded }));
  }
  if (fs.existsSync(out)) throw new Error(t('exportExists', { file: out }));
}

// `open --background` (the desktop icon): the server gets a process of its own with no window, and this one only opens the browser and ends.
// When that server does not come up, the caller goes on in the foreground, where the real error is printed.
async function startHidden(dir, a) {
  if (await findRunning(dir)) return;
  const port = a.flags.port === undefined ? [] : ['--port', String(a.flags.port)];
  const child = spawn(process.execPath, [process.argv[1], 'start', '--no-open', '--data', dir, ...port], { detached: true, windowsHide: true, stdio: 'ignore' });
  let ended = false;
  child.on('error', () => { ended = true; }).on('exit', () => { ended = true; });
  child.unref();
  for (const end = Date.now() + 20000; !ended && Date.now() < end;) {
    if (await findRunning(dir)) return;
    await new Promise(resolve => setTimeout(resolve, 150));
  }
}

// Start the server for `dir` and keep running. `demo` = the fictional workspace was just built (or is already running).
async function serve(dir, a, t, cmd) {
  const run = await findRunning(dir);
  let srv, port;
  if (run) {
    if (run.kind) throw new Error(run.message);
    port = run.port;
    const url = `http://127.0.0.1:${port}/`;
    // a server left running from an older copy would show the old app on the new files: say so instead of opening it
    if (run.version !== VERSION) { console.error(t('oldServer', { running: run.version || '?', current: VERSION, url })); process.exitCode = 1; return; }
  } else {
    srv = createServer(dir);
    port = await srv.start(a.flags.port === undefined ? DEFAULT_PORT : Number(a.flags.port));
  }
  try {
    const redirect = !a.flags['no-open'] && process.platform !== 'win32';
    const r = await requestControl(dir, '/api/pair/new', { redirect });
    if (!r || !validPort(port) || r.port !== port) throw new Error(t('notRunning'));
    if (r.status !== 200 || typeof r.data?.code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(r.data.code)) throw new Error(t('srvSession'));
    const url = `http://127.0.0.1:${port}/`, link = url + '#pair=' + r.data.code;
    console.log(t(run ? 'alreadyRunning' : 'started', { url, dir }));
    if (cmd === 'demo') console.log(t('startedDemo', { dir }));
    const printLink = () => console.log(t('pairLink', { link }) + '\n' + t('pairAgain', { dir }));
    if (a.flags['no-open']) printLink();
    else if (redirect) {
      if (!/^pair-[a-f0-9]{32}\.html$/.test(r.data.name)) throw new Error(t('srvSession'));
      openBrowser(path.join(paths(dir).state, r.data.name), printLink);
    } else openBrowser(link, printLink);
  } catch (e) {
    if (srv) await new Promise(resolve => srv.close(resolve));
    throw e;
  }
  if (srv) {
    const bye = () => srv.close(() => process.exit(0));
    process.on('SIGINT', bye); process.on('SIGTERM', bye);
  }
}

async function main(argv) {
  const a = parse(argv), cmd = a._[0] || 'open', rest = a._.slice(1), json = !!a.flags.json;
  const selected = path.resolve(a.flags.data || (cmd === 'demo' ? demoDir() : defaultDataDir()));
  const dir = cmd === 'demo' ? selected : paths(selected).dir;
  const say = (obj, text) => { if (json) console.log(JSON.stringify(obj, null, 2)); else console.log(text); };
  if (cmd === 'help' || a.flags.help) { console.log(translator(langOf(dir))('help')); return; }

  if (cmd === 'demo') {
    const t0 = translator(langOf(dir));
    // a running workspace is reused only when it is a demo; otherwise it is real data and the command stops
    if (await findRunning(dir)) { if (!isDemoWorkspace(dir)) throw new DemoError(t0('demoReal', { dir })); }
    else { const r = buildDemo(dir); console.log(t0('demoBuilt', { file: r.file, n: r.records })); }
    return serve(dir, a, translator(langOf(dir)), 'demo');
  }
  if (cmd === 'import') return importJson(dir, rest[0], a.flags, translator(langOf(dir)), say);
  const discovery = ['open', 'start', 'stop', 'status', 'usage'].includes(cmd);
  if (!discovery) migrateLegacy(dir);
  let cur = 'USD'; // the report currency; set once the data is read
  const lang = langOf(dir, { discovery }), t = translator(lang), money = (n) => fmtMoney(lang, n, cur);
  const fmtT = (ms) => (ms == null ? '—' : core.isoVN(ms).slice(0, 16).replace('T', ' '));

  if (cmd === 'open' && a.flags.background) await startHidden(selected, a);
  if (cmd === 'open' || cmd === 'start') return serve(selected, a, t, cmd);
  if (cmd === 'stop') {
    const run = await requestControl(selected, '/api/shutdown', {});
    if (!run) return say({ running: false }, t('notRunning'));
    if (run.kind) return say({ stopped: false, kind: run.kind, message: run.message }, run.message);
    if (run.status !== 200) throw new Error(t('serverStatus', { status: run.status }));
    return say({ stopped: true, port: run.port }, t('stopped', { port: run.port }));
  }
  if (cmd === 'status') {
    const run = await findRunning(selected);
    if (run?.kind) return say({ running: run.kind === 'legacy' ? true : null, kind: run.kind, pid: run.pid, version: run.version, port: run.port, dataDir: dir, message: run.message }, run.message);
    return say({ running: !!run, port: run ? run.port : null, dataDir: dir }, run ? t('statusRunning', { port: run.port, dir }) : t('statusStopped', { dir }));
  }

  if (cmd === 'backups') {
    const p2 = (n) => String(n).padStart(2, '0'), day = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; };
    const list = backupInfo(dir).map((x) => ({ file: x.file, date: day(x.at), revision: x.revision, bytes: x.bytes }));
    return say(list, list.map((x) => `${x.date}  r${String(x.revision).padEnd(5)} ${String(Math.max(1, Math.round(x.bytes / 1024))).padStart(6)} KB  ${x.file}`).join('\n') || t('noBackups'));
  }
  if (cmd === 'restore') {
    const ref = rest[0]; if (!ref) throw new Error(t('restoreUsage'));
    // the server may hold the file open and show the old data to the browser: no restore while it runs (a dry run only reads)
    if (!a.flags.dry && await findRunning(dir)) throw new Error(t('restoreRunning'));
    const r = restoreBackup(dir, ref, { dry: !!a.flags.dry });
    if (r.dry) return say({ ok: true, dry: true, file: r.file, revision: r.revision }, t('restoreDry', { name: r.name, rev: r.revision }));
    return say({ ok: true, file: r.file, revision: r.revision, newRevision: r.newRevision, saved: r.saved }, r.saved ? t('restoreDone', { name: r.name, rev: r.revision, newRev: r.newRevision, saved: r.saved }) : t('restoreDoneNoSaved', { name: r.name, rev: r.revision, newRev: r.newRevision }));
  }
  if (cmd === 'usage' && fs.existsSync(paths(dir).legacy)) migrateLegacy(dir); // moves an old file, or stops when both files are there
  if (!fs.existsSync(paths(dir).data)) { console.error(t('noData', { dir })); process.exitCode = 2; return; }
  if (cmd === 'usage') return usage(dir, rest, a.flags, t, say);
  const { db, ok, errors } = readDb(dir), now = Date.now();
  cur = core.reportCurrencyOf(db);
  if (core.COLLECTIONS.some((k) => !Array.isArray(db[k]))) { console.error([t('badShape')].concat(core.COLLECTIONS.filter((k) => !Array.isArray(db[k])).map((c) => t('notArray', { c }))).join('\n')); process.exitCode = 1; return; }

  if (cmd === 'doctor') {
    const info = workspaceInfo(dir), run = await findRunning(dir), major = +process.versions.node.split('.')[0];
    const checks = [
      [t('doctorNode'), major >= 22, process.versions.node],
      [t('doctorValid'), ok, ok ? t('doctorRevision', { rev: db.meta.revision }) : errors.slice(0, 3).map((e) => fmtError(t, e)).join('; ')],
      [t('doctorBackups'), info.backups > 0, t('doctorBackupsN', { n: info.backups })],
      [t('doctorEnv'), !info.hasEnvFile, info.hasEnvFile ? t('doctorEnvBad') : 'ok'],
      [t('doctorServer'), true, run ? t('doctorServerOn', { port: run.port }) : t('doctorServerOff')]];
    if (ok && db.settings.notifications?.updateCheck) {
      let release;
      if (run) {
        try {
          const status = await requestControl(dir, '/api/reminders/status');
          if (status?.status === 200) release = status.data.update;
        } catch { /* A server that just stopped can still have a cached check. */ }
      }
      if (release === undefined) release = await checkUpdate(dir, VERSION);
      if (release) checks.push([t('doctorUpdate'), true, t('releaseAvailable', release) + ' ' + release.url]);
    }
    if (json) return console.log(JSON.stringify({ dataDir: dir, checks: checks.map(([name, pass, detail]) => ({ name, pass, detail })) }, null, 2));
    console.log(t('doctorData', { dir })); checks.forEach(([n, p, d]) => console.log(`${p ? t('doctorOk') : t('doctorFail')} ${n}: ${d}`));
    process.exitCode = checks.every((c) => c[1]) ? 0 : 1; return;
  }
  if (cmd === 'validate') {
    const v = core.validate(db);
    if (json) { console.log(JSON.stringify({ ok: v.ok, revision: db.meta.revision, errors: v.errors, warnings: v.warnings }, null, 2)); process.exitCode = v.ok ? 0 : 1; return; }
    v.errors.forEach((e) => console.log(t('tagError') + fmtError(t, e))); v.warnings.forEach((e) => console.log(t('tagWarn') + fmtError(t, e)));
    console.log(`${v.ok ? 'OK' : 'FAIL'} revision=${db.meta.revision} ${core.COLLECTIONS.map((c) => `${c}=${db[c].length}`).join(' ')}`);
    process.exitCode = v.ok ? 0 : 1; return;
  }
  if (cmd === 'apply') {
    const file = rest[0]; if (!file) throw new Error(t('missingOps'));
    const raw = JSON.parse(readInput(dir, file)), ops = Array.isArray(raw) ? raw : raw.ops, by = a.flags.by || 'cli';
    const res = core.applyOps(db, ops, by, now), v = core.validate(res.db);
    const lines = res.changes.map((c) => `${c.op.padEnd(7)} ${c.c || 'settings'} ${c.id || c.key}${c.fields ? ' [' + c.fields.join(',') + ']' : ''}`);
    if (!v.ok) { say({ ok: false, errors: v.errors }, lines.concat(v.errors.map((e) => t('tagError') + fmtError(t, e))).join('\n')); process.exitCode = 1; return; }
    if (a.flags.dry || !res.changes.length) return say({ ok: true, dry: !!a.flags.dry, changes: res.changes.length }, lines.concat([a.flags.dry ? t('dryResult', { n: res.changes.length }) : t('noChanges')]).join('\n'));
    const w = await write(dir, ops, by, db.meta.revision, t);
    return say({ ok: true, revision: w.rev, changes: w.changes, via: w.via }, lines.concat([t('written', { rev: w.rev, n: w.changes, via: w.via })]).join('\n'));
  }
  if (cmd === 'find') {
    const q = rest.join(' ').toLowerCase(), hits = [];
    core.COLLECTIONS.filter((c) => c !== 'audit').forEach((c) => db[c].forEach((r) => { if (JSON.stringify(r).toLowerCase().includes(q)) hits.push({ c, id: r.id, rec: Object.fromEntries(Object.entries(r).filter(([k]) => k !== '_meta')) }); }));
    return say(hits, hits.map((x) => `${x.c}\t${x.id}\t${JSON.stringify(x.rec)}`).join('\n') || t('nothing'));
  }
  if (cmd === 'risks') {
    const r = core.concentrationRisks(db, now, workspaceInfo(dir));
    const ac = core.chargedAfterCancel(db, now).map((x) => ({ kind: 'charged_after_cancel', level: 'red', n: 1, plan: x.sub.name, txn: x.txn.id, at: x.at, money: x.money, matched: x.matched }));
    const lines = r.map((x) => `${x.level.toUpperCase().padEnd(6)} ${x.kind}${x.n ? ' ×' + x.n : ''}${x.email ? ' ' + x.email.address : ''}${x.pm ? ' ' + x.pm.label : ''}`);
    ac.forEach((x) => lines.push('RED    ' + t('riskAfterCancel', { plan: x.plan, date: fmtT(x.at).slice(0, 10), amount: x.money ? x.money.amount + ' ' + x.money.currency : '—', txn: x.txn })));
    return say(r.map((x) => ({ kind: x.kind, level: x.level, n: x.n || null })).concat(ac), lines.join('\n') || t('noRisks'));
  }
  if (cmd === 'summary') {
    const ix = core.index(db), p = core.vn(now), rec = core.recurring(db), f = core.forecastMonth(db, p.y, p.m, now);
    const usage = core.usageAccounts(db).map((x) => { const u = core.usageStatus(db, x.id, now), em = ix.emails[x.loginEmailId], pv = ix.providers[x.providerId]; return { provider: pv ? pv.name : null, who: em ? em.address : x.handle || x.id, state: u.state, pct: u.pct, resetAt: u.resetAt, observedAt: u.observedAt }; });
    const claude = db.accounts.filter((x) => x.platform === 'claude' || x.providerId === 'prov_anthropic').map((x) => {
      const s = core.claudeStatus(db, x.id, now), em = ix.emails[x.loginEmailId];
      return { who: em ? em.address : x.handle || x.id, state: s.state, pct: s.pct, resetAt: s.resetAt };
    });
    const due = core.renewals(db, now, now + 30 * core.DAY).map((e) => ({ at: e.at, kind: e.kind, name: e.sub ? e.sub.name : e.domain.name, money: e.money || e.after || null, amount: e.amount != null ? e.amount : e.afterAmount }));
    const rises = core.priceRises(db, now).map((x) => ({ plan: x.rec.name, kind: x.c === 'domains' ? 'domain' : 'plan', old: x.old, new: x.new, percent: x.percent, at: x.at, source: x.source }));
    const after = core.chargedAfterCancel(db, now), risks = core.concentrationRisks(db, now, workspaceInfo(dir)).filter((x) => x.level !== 'info');
    const obj = { revision: db.meta.revision, usage, claude, due30: due, priceRises: rises, chargedAfterCancel: after.map((x) => ({ plan: x.sub.name, txn: x.txn.id, at: x.at, money: x.money, matched: x.matched })), currency: cur, month: { spent: f.actual, spentUnknown: f.actualUnknown, forecast: f.total, forecastUnknown: f.unknown, partial: f.partial, recurringMonthly: rec.monthly, recurringUnknown: rec.unknown }, verify: core.verificationQueue(db, now).length, risks: risks.map((x) => x.kind) };
    if (json) return console.log(JSON.stringify(obj, null, 2));
    console.log(t('sumHead', { rev: db.meta.revision, time: fmtT(now) }));
    if (usage.length) { console.log('\n' + t('sumClaude')); usage.forEach((c) => console.log(`  ${(c.provider ? c.provider + ' ' : '') + c.who}`.padEnd(40) + ` ${c.state.padEnd(8)} ${c.pct != null ? c.pct + '%' : '  '} reset ${fmtT(c.resetAt)}`)); }
    console.log('\n' + t('sumDue')); due.forEach((e) => console.log(`  ${fmtT(e.at).slice(0, 10)} ${e.kind.padEnd(16)} ${e.name.padEnd(30)} ${e.money ? e.money.amount + ' ' + e.money.currency : '—'} ≈ ${money(e.amount)}`));
    if (rises.length) { console.log('\n' + t('sumPriceUp', { d: core.PRICE_RISE_DAYS })); rises.forEach((x) => console.log('  ' + t('sumPriceUpRow', { name: x.plan, old: x.old.amount + ' ' + x.old.currency, new: x.new.amount + ' ' + x.new.currency, pct: x.percent, date: fmtT(x.at).slice(0, 10) }))); }
    if (after.length) { console.log('\n' + t('sumAfterCancel')); after.forEach((x) => console.log('  ' + t('riskAfterCancel', { plan: x.sub.name, date: fmtT(x.at).slice(0, 10), amount: x.money ? x.money.amount + ' ' + x.money.currency : '—', txn: x.txn.id }))); }
    const net = (amount, unknown) => f.partial ? t('sumPartial', { amount: money(amount) }) : (unknown ? '≥ ' : '') + money(amount);
    console.log('\n' + t('sumMonth', { m: p.m, spent: net(f.actual, f.actualUnknown), forecast: net(f.total, f.unknown), rec: (rec.unknown ? '≥ ' : '') + money(rec.monthly) }) + (rec.unknown ? t('sumUnknown', { n: rec.unknown }) : ''));
    console.log(t('sumVerify', { n: obj.verify, r: risks.length }));
    return;
  }
  if (cmd === 'import-csv') {
    const [profileId, file] = rest, profile = (db.settings.csvProfiles || []).find((x) => x.id === profileId);
    if (!profile) throw new Error(t('noProfile', { id: profileId }));
    const res = core.csvToOps(db, readInput(dir, file).replace(new RegExp('^' + String.fromCharCode(0xfeff)), ''), profile, a.flags.ev || null);
    const reasonKeys = { income: 'csvIncome', other_profile: 'csvOtherProfile', currency_mismatch: 'csvCurrencyMismatch' };
    let skipNote = '';
    for (const [reason, key] of Object.entries(reasonKeys)) {
      const n = res.skippedReasons.filter(x => x.reason === reason).length;
      if (n) skipNote += ' ' + t(key, { n });
    }
    if (a.flags.dry || !res.ops.length) return say({ newTransactions: res.ops.length, skipped: res.skipped, skippedReasons: res.skippedReasons, sign: res.sign, dry: true }, t('csvDry', { n: res.ops.length, skipped: res.skipped.join(',') || t('csvNone') }) + skipNote);
    const w = await write(dir, res.ops, 'cli', db.meta.revision, t);
    return say({ newTransactions: res.ops.length, skipped: res.skipped, skippedReasons: res.skippedReasons, sign: res.sign, revision: w.rev }, t('csvWritten', { n: res.ops.length, rev: w.rev }) + skipNote);
  }
  if (cmd === 'match') {
    const out = db.transactions.filter((x) => ['unmatched', 'possible', 'amount_mismatch'].includes(x.recon)).map((x) => ({ id: x.id, merchant: x.merchant, amount: core.txnAmount(db, x).amount, candidates: core.matchCandidates(db, x).map((m) => ({ score: m.score, subscriptionId: m.sub.id, why: m.why })) }));
    const dup = core.duplicateSuspects(db);
    if (json) return console.log(JSON.stringify({ unmatched: out, duplicateSuspects: dup }, null, 2));
    out.forEach((x) => { console.log(`${x.id} ${x.merchant} ${money(x.amount)}`); x.candidates.forEach((m) => console.log(`   ${String(m.score).padStart(3)} ${m.subscriptionId} (${fmtWhy(t, m.why)})`)); });
    dup.forEach((d) => console.log(t('dupSuspect', { pair: d.join(' ~ ') })));
    return;
  }
  if (cmd === 'export' && rest[0] === 'ics') {
    const out = path.resolve(a.flags.out || path.join(dir, 'exports', 'stacktally.ics'));
    checkExportTarget(dir, out, t);
    const text = core.toICS(db, { version: VERSION, t, locale: lang === 'vi' ? 'vi-VN' : 'en-US' }), n = (text.match(/^BEGIN:VEVENT$/gm) || []).length;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    try { writePrivateFile(out, text, { exclusive: true }); }
    catch (e) { if (e.code === 'EEXIST') throw new Error(t('exportExists', { file: out })); throw e; }
    return say({ events: n, file: out }, t('exportIcsDone', { n, file: out }));
  }
  if (cmd === 'export') {
    const view = rest[0], cols = core.exportCols(db, view, t);
    if (!cols) throw new Error(t('noView', { view }));
    let rows;
    if (view === 'ledger') { rows = core.ledger(db, a.flags.from ? core.parseT(a.flags.from) : null, a.flags.to ? core.parseT(a.flags.to) : null); if (a.flags.card) rows = rows.filter((x) => x.paymentMethodId === a.flags.card); }
    else rows = db[view];
    const out = path.resolve(a.flags.out || path.join(dir, 'exports', `${view}${a.flags.from ? '_' + a.flags.from : ''}${a.flags.to ? '_' + a.flags.to : ''}.csv`));
    checkExportTarget(dir, out, t);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    try { writePrivateFile(out, core.toCSV(rows, cols), { exclusive: true }); }
    catch (e) { if (e.code === 'EEXIST') throw new Error(t('exportExists', { file: out })); throw e; }
    const total = view === 'ledger' ? rows.reduce((s, x) => s + (x.amount || 0), 0) : null;
    return say({ rows: rows.length, currency: cur, total, file: out }, t('exportDone', { n: rows.length, total: total != null ? t('exportTotal', { total: money(total) }) : '', file: out }));
  }
  if (cmd === 'inbox') {
    const inbox = path.join(paths(dir).imports, 'inbox');
    if (fs.lstatSync(inbox, { throwIfNoEntry: false }) && !safeStat(inbox)) return say([], t('inboxEmpty'));
    ensurePrivateDir(paths(dir).imports);
    ensurePrivateDir(inbox);
    const files = fs.readdirSync(inbox).filter(f => !f.startsWith('.')).flatMap(file => {
      const st = safeStat(path.join(inbox, file));
      return st?.isFile() ? [{ file, kb: Math.round(Number(st.size) / 1024), modified: fmtT(Number(st.mtimeMs)) }] : [];
    });
    return say(files, files.length ? files.map((f) => `${f.file}\t${f.kb} KB\t${f.modified}`).join('\n') + '\n' + t('inboxCount', { n: files.length }) : t('inboxEmpty'));
  }
  if (cmd === 'logo') {
    const sub = rest[0];
    // status codes are the same in every language; the text view translates them
    const status = (p) => { const f = p.logo ? findLogo(dir, p.logo) : null; return p.logo ? (f ? f.where : 'missing_file') : (findLogo(dir, slugOf(p.name)) ? 'unlinked' : 'none'); };
    const label = { missing_file: t('logoStMissing'), unlinked: t('logoStUnlinked'), none: t('logoStNone') };
    if (sub === 'list') {
      const rows = db.providers.map((p) => ({ id: p.id, name: p.name, logo: p.logo || null, status: status(p) }));
      return say(rows, rows.map((r) => `${r.id.padEnd(24)} ${String(r.name).padEnd(24)} ${(r.logo || '—').padEnd(16)} ${label[r.status] || r.status}`).join('\n') + '\n' + t('logoListFooter', { n: rows.filter((r) => r.status === 'none' || r.status === 'missing_file').length, total: rows.length }));
    }
    if (sub === 'add') {
      const q = rest.slice(1).join(' ').trim(); if (!q) throw new Error(t('logoNeedName'));
      const matches = db.providers.filter((p) => p.id === q || String(p.name).toLowerCase() === q.toLowerCase());
      if (matches.length > 1) throw new Error(t('logoAmbiguous', { n: matches.length, q }));
      const prov = matches[0] || null, lines = [];
      const res = await addLogo({ dir, lang, name: prov ? prov.name : q, slug: a.flags.slug, from: a.flags.from || 'simpleicons', file: a.flags.file, color: a.flags.color, force: !!a.flags.force, log: (m) => lines.push(m) });
      lines.push(t('logoSaved', { file: res.file, color: res.color }));
      let w = null;
      if (!prov) lines.push(t('logoUnlinked', { q, slug: res.slug }));
      else if (prov.logo !== res.slug) { w = await write(dir, [{ op: 'upsert', c: 'providers', id: prov.id, set: { logo: res.slug } }], 'cli', db.meta.revision, t); lines.push(t('logoLinked', { slug: res.slug, name: prov.name, rev: w.rev })); }
      else lines.push(t('logoAlready', { name: prov.name, slug: res.slug }));
      lines.push(t('logoTrademark'));
      return say({ ok: true, provider: prov ? prov.id : null, slug: res.slug, file: res.file, source: res.source, color: res.color, revision: w ? w.rev : db.meta.revision }, lines.join('\n'));
    }
    throw new Error(t('logoUsage'));
  }
  console.log(t('help')); process.exitCode = 2;
}

async function usage(dir, [action, arg, account], flags, t, say) {
  const { usageService } = await import('./server/usage.js');
  const local = usageService(dir, { offline: true });
  const bare = ['source', 'preview', 'candidate', 'account', 'adapter'].some(k => Object.hasOwn(flags, k) && (!flags[k] || flags[k].startsWith('--')));
  const call = async (name, body) => {
    const response = await requestControl(dir, '/api/usage' + (name === 'status' ? '' : '/' + name), body);
    if (!response) return local.request(name, body);
    if (response.status !== 200) throw new Error(response.data.error, { cause: response.data.code });
    return response.data;
  };
  try {
    if (bare) throw new Error('missing_value'); // without its value, `refresh --source` would collect every source
    const server = await requestControl(dir, '/api/db');
    const db = server ? core.migrate(JSON.parse(server.data.text)) : readDb(dir).db;
    const baseRev = db.meta.revision;
    if (!action) {
      const now = Date.now();
      const rows = db.accounts.filter(a => a.status !== 'closed').map(a => {
        const status = core.usageStatus(db, a.id, now);
        const windows = status.windows.map(w => ({ ...w, ageMinutes: Math.max(0, Math.floor((now - w.observedAt) / 60000)) }));
        return { accountId: a.id, state: status.state, windows,
          sources: (db.settings.sources || []).filter(s => s.accountId === a.id).map(s => s.id) };
      }).filter(row => row.windows.length || row.sources.length);
      return say(rows, rows.map(r => [r.accountId, r.state, ...r.sources, ...r.windows.map(w =>
        t('usageWindow', { ...w, value: w.value ?? '—', reset: w.resetsAt == null ? '—' : new Date(w.resetsAt).toISOString() }))].join(' ')).join('\n') || t('usageEmpty'));
    }
    let out;
    if (action === 'refresh') out = await call('refresh', { source: flags.source || arg });
    else if (action === 'unlink') out = await call('unlink', { source: flags.source || arg, baseRev });
    else if (action === 'link') {
      const adapter = flags.adapter || arg, accountId = flags.account || account;
      if (!db.accounts.some(a => a.id === accountId && a.status !== 'closed')) throw new Error('invalid_account');
      let candidate;
      if (adapter === 'codex' || flags.candidate) {
        const { tools } = await call('status');
        const tool = tools.find(a => a.adapter === adapter);
        candidate = (flags.candidate ? tool?.candidates.find(c => [c.name, c.id].includes(flags.candidate)) : tool.candidates[0])?.id;
        if (!candidate) throw new Error('invalid_candidate');
      }
      if (adapter === 'codex') console.error(t('usageCodexWrites'));
      else if (adapter === 'claude-code') console.error(t('usageClaudeWrites'));
      const preview = await call('preview', { adapter, candidate });
      if (!preview.previewId) throw new Error(preview.code);
      if (adapter === 'codex' && !flags.yes) {
        // A computer can hold several logins: the link is saved only once the person has seen which one answered.
        const found = [[preview.display.email, preview.display.plan].filter(Boolean).join(' · '),
          preview.windows.map(w => w.key + ' ' + w.value + '%').join(', ')].filter(Boolean).join('\n');
        console.error(t('usageFound', { found, account: accountId }));
        if (!process.stdin.isTTY || flags.json) throw new Error('need_confirm');
        const { createInterface } = await import('node:readline/promises');
        const rl = createInterface({ input: process.stdin, output: process.stderr });
        const answer = await rl.question(t('usageAsk')).finally(() => rl.close());
        if (!/^y(es)?$/i.test(answer.trim())) throw new Error('need_confirm');
      }
      out = await call('link', { previewId: preview.previewId, accountId, baseRev });
    } else if (action === 'statusline') {
      const source = flags.source;
      if (flags.yes && arg !== 'preview') {
        out = await call('statusline', { action: arg || 'install', source, previewId: flags.preview, confirm: 'install' });
      } else {
        out = await call('statusline', { action: 'preview', source, expect: arg && arg !== 'preview' ? arg : undefined });
        out.notice = t('usageLineNotice');
      }
      if (arg && arg !== 'preview' && arg !== out.action) throw new Error('invalid_command');
      return say(out, (out.previewId ? out.notice + '\n' + t('usagePreview', { id: out.previewId }) + '\n' : '') + t('usageCommand', { ...out, before: out.before ?? '—', after: out.after ?? '—' }));
    } else throw new Error('invalid_command');
    return say(out, (out.results || [out]).map(r => [r.source, r.code, r.accountId, r.code === 'identity_changed' && t('usageReconnect')].filter(Boolean).join(' ')).join('\n') || t('usageEmpty'));
  } catch (e) {
    const reason = e.cause || e.code || e.message;
    const code = /^[a-z_]+$/.test(reason) ? reason : 'unavailable';
    const error = t('usageError', { code });
    process.exitCode = 1;
    say({ code, error }, error);
  } finally { await local.close(); }
}

if (wrapped) statusLine().catch(() => { process.exitCode = 1; });
else main(argv).catch((e) => { console.error(e.message); process.exitCode = 1; });
