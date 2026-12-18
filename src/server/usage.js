import { recordTurn, turnTotals } from './turn-log.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { core } from '../core/index.js';
import { codex, claudeCode } from '../adapters/index.js';
import { installStatusLine, removeStatusLine, previewStatusLine, wrapperCommand } from '../adapters/statusline.js';
import { resolveTool } from '../adapters/run.js';
import { binding, applyAndWrite, changeSidecar, paths, readDb, StoreError, tFor } from './store.js';
import { safeStat, readPrivateFile, removePrivateFile, writePrivateFile } from './private-fs.js';

const interval = 15 * 60000, minute = 60000, signinTime = 10 * minute;
const fail = code => { throw new StoreError(code, code); };
const adapters = [codex, claudeCode];
const sources = db => (db.settings.sources || []).filter(s => adapters.some(a => a.id === s.adapter));
const active = (db, id) => sources(db).find(s => s.id === id && s.on);
const success = ['new', 'newer', 'duplicate', 'stale', 'account_unsure', 'waiting'];
const idPattern = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/;
const commandHash = command => createHash('sha256').update(command).digest('hex');

function liveReadings(db, entries) {
  return sources(db).filter(s => s.on && entries[s.id]?.binding === binding(s))
    .flatMap(s => {
      const entry = entries[s.id];
      return entry.live ? [entry.live, ...(entry.previousWindows || [])] : [];
    });
}

function editLine(edit, options) {
  try { return edit(options); }
  catch (e) {
    if (e instanceof SyntaxError || e.code === 'ERR_ENCODING_INVALID_ENCODED_DATA') fail('invalid_config');
    throw e;
  }
}

function inboxReading(state, id) {
  if (!idPattern.test(id)) return { code: 'invalid' };
  const file = path.join(state, 'usage-inbox', id + '.json');
  const stat = safeStat(file);
  if (!stat) return { code: 'waiting' };
  if (!stat.isFile()) return { code: 'invalid' };
  // Claim the current file only. A simultaneous status line can publish the next one.
  const claimed = file + '.' + randomUUID();
  fs.renameSync(file, claimed);
  try {
    if (stat.size > 8192n) return { code: 'invalid' };
    const { sourceId, reading } = JSON.parse(readPrivateFile(claimed));
    if (sourceId !== id || reading?.adapter !== claudeCode.id || reading.identity !== null || reading.allowed !== null ||
        !Array.isArray(reading.windows) || !reading.windows.every(w => ['week', '5h'].includes(w?.key))) return { code: 'invalid' };
    return { reading, retry() {
      // A newer status line always wins. A short-lived CLI has no page to answer a question.
      try { writePrivateFile(file, JSON.stringify({ sourceId, reading }), { exclusive: true }); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
    } };
  } catch { return { code: 'invalid' }; }
  finally { removePrivateFile(claimed); }
}

export function usageService(dir, options = {}) {
  const { offline = false, home = os.homedir(), codexHome = process.env.CODEX_HOME || path.join(home, '.codex'),
    configFile = path.join(home, '.claude', 'settings.json'),
    claudeFile = path.join(options.home ? home : process.env.CLAUDE_CONFIG_DIR || home, '.claude.json'), now = Date.now, tools = {}, write = applyAndWrite } = options;
  const state = paths(dir).state, file = path.join(state, 'usage.json');
  const stop = new AbortController();
  const renewals = new Map(); // .claude.json of a login -> the last time Claude Code was asked for a new number
  // Claude Code signs in to one account per folder. The usual folder is stored as no home: its .claude.json sits beside it, not inside.
  const claudeHome = path.resolve(options.home ? path.join(home, '.claude') : process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'));
  const claudeOwn = folder => folder && folder !== claudeHome ? folder : undefined;
  let signin = null; // the one sign-in under way, or the last one
  const homes = new Map(), previews = new Map(), running = new Map(), pending = new Map();
  let timer;
  const opts = adapter => ({
    tool: tools[adapter] === undefined ? resolveTool(adapter === codex.id ? 'codex' : 'claude') : tools[adapter],
    signal: stop.signal
  });
  const local = () => safeStat(file) ? JSON.parse(readPrivateFile(file)) : {};
  function remember(id, entry) {
    changeSidecar(file, {}, entries => {
      if (entry) return { ...entries, [id]: entry };
      delete entries[id];
      return entries;
    });
  }
  function folders(adapter) {
    const found = new Set([path.resolve(adapter === codex.id ? codexHome : claudeHome)]);
    for (const d of fs.readdirSync(home, { withFileTypes: true })) {
      const folder = path.join(home, d.name);
      if (!d.isDirectory()) continue;
      // Other tools also name their folders .claude-something: only one that Claude Code has used counts.
      if (adapter === codex.id ? /^\.codex(?:-.+)?$/.test(d.name) : /^\.claude-.+$/.test(d.name) && fs.existsSync(path.join(folder, '.claude.json'))) found.add(folder);
    }
    return found;
  }
  function candidates(adapter = codex.id) {
    const found = folders(adapter);
    for (const [id, item] of homes) if (item.adapter === adapter && !found.has(item.folder)) homes.delete(id);
    return [...found].map(folder => {
      let id = [...homes].find(([, item]) => item.adapter === adapter && item.folder === folder)?.[0];
      if (!id) { id = randomUUID(); homes.set(id, { adapter, folder }); }
      return { id, name: path.basename(folder) };
    });
  }
  async function status() {
    const t = tFor(dir);
    const tools = adapters.map(a => {
      const { mode, network } = a.capabilities;
      return { adapter: a.id, installed: !!opts(a.id).tool, mode, network,
        writes: t(a === codex ? 'usageCodexWrites' : 'usageClaudeWrites'), candidates: candidates(a.id) };
    });
    const { db } = readDb(dir), entries = local();
    for (const { adapter, candidates } of tools) {
      const used = new Set(sources(db).filter(s => s.adapter === adapter && entries[s.id]?.binding === binding(s)).map(s => entries[s.id].home ?? claudeHome));
      for (const c of candidates) c.linked = used.has(homes.get(c.id).folder);
    }
    const links = sources(db).map(source => {
      const { id, adapter, accountId, on } = source;
      const entry = entries[id]?.binding === binding(source) ? entries[id] : null;
      const line = adapter === claudeCode.id && !entry?.home ? { statusLineInstalled: installed(entry) } : {};
      return { id, adapter, accountId, on, ...line, checkedAt: entry?.last?.at ?? null,
        code: entry ? entry.last?.code ?? null : 'unlinked' };
    });
    const unsure = [];
    for (const [id, item] of pending) {
      const source = active(db, item.sourceId);
      if (!source || binding(source) !== item.binding) { pending.delete(id); continue; }
      const { adapter, windows } = item.reading;
      unsure.push({ id, adapter, windows, accountIds: item.accountIds });
    }
    const live = liveReadings(db, entries);
    return { tools, sources: links, unsure, live, signin: signin && { id: signin.id, state: signin.state, adapter: signin.adapter, email: signin.email, candidate: signin.candidate, got: signin.got, url: signin.state === 'waiting' ? signin.url ?? null : null }, turns: turnTotals(dir, now()) };
  }
  // A further account gets a folder of its own, so the usual login stays as it is.
  function folderFor(adapter, email) {
    const clean = s => s.toLowerCase().replace(/[^a-z0-9._-]/g, '-'), [name, domain] = email.split('@');
    for (const tail of [clean(name), clean(name + '-' + domain), randomUUID()]) {
      const folder = path.join(home, (adapter === codex.id ? '.codex-' : '.claude-') + tail);
      if (!fs.existsSync(folder)) return folder;
    }
  }
  const sameMail = (a, b) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  async function startSignin({ adapter, email, cancel }) {
    if (cancel !== undefined) { if (signin?.id === cancel) signin.stop.abort(); return {}; }
    const kind = adapters.find(a => a.id === adapter);
    if (!kind) fail('invalid_candidate');
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@"'<>-][^\s@"'<>]*@[^\s@"'<>]+\.[^\s@"'<>]+$/.test(email)) fail('invalid_email');
    const { tool } = opts(adapter), check = await kind.detect({ tool, signal: stop.signal });
    if (!check.installed) fail('not_installed');
    if (!check.supported) fail('unsupported_version');
    signin?.stop.abort();
    await signin?.done;
    const item = { id: randomUUID(), state: 'waiting', adapter, email, stop: new AbortController() };
    signin = item;
    const signal = AbortSignal.any([stop.signal, item.stop.signal, AbortSignal.timeout(signinTime)]);
    const candidateOf = folder => candidates(adapter).find(c => homes.get(c.id).folder === folder)?.id;
    const own = folder => adapter === claudeCode.id ? claudeOwn(folder) : folder; // the usual Claude folder is used without naming it
    const usual = adapter === claudeCode.id ? claudeHome : path.resolve(codexHome);
    const attempt = async () => {
      // Signed in on this computer already, only not linked: nothing to open.
      const { db } = readDb(dir), entries = local(), linked = sources(db).filter(s => s.adapter === adapter && entries[s.id]?.binding === binding(s));
      const used = new Set(linked.map(s => entries[s.id].home ?? usual));
      for (const c of candidates(adapter)) {
        const folder = homes.get(c.id).folder;
        if (!used.has(folder) && sameMail(await kind.who({ tool, folder: own(folder), signal }), email)) { item.candidate = c.id; return 'done'; }
        if (signal.aborted) return 'failed';
      }
      // A link whose login has ended gets it back in the same folder.
      const ended = linked.find(s => entries[s.id].last?.code === 'logged_out' &&
        sameMail(db.emails.find(e => e.id === db.accounts.find(a => a.id === s.accountId)?.loginEmailId)?.address, email));
      const folder = ended ? entries[ended.id].home ?? usual : folderFor(adapter, email), fresh = !fs.existsSync(folder);
      if (fresh) fs.mkdirSync(folder, { mode: 0o700 });
      let state = 'failed';
      try {
        const onUrl = url => { if (signin === item) item.url = url; };
        const got = await kind.signIn({ tool, folder: own(folder), email, signal, onUrl }) ? await kind.who({ tool, folder: own(folder), signal }) : null;
        if (sameMail(got, email)) { item.candidate = candidateOf(folder); if (item.candidate) state = 'done'; }
        // The browser was signed in to somebody else: that login is undone, so the folder never holds an account nobody chose.
        else if (got) { await kind.signOut({ tool, folder: own(folder) }); item.got = got; state = 'other'; }
      } finally {
        if (fresh && state !== 'done') try { fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 }); } catch { /* an unused folder may stay behind */ }
      }
      return state;
    };
    item.done = attempt().catch(() => 'failed').then(state => { item.state = state; });
    return { id: item.id };
  }
  async function preview(adapter, candidate) {
    let folder;
    if (!adapters.some(a => a.id === adapter)) fail('invalid_candidate');
    if (adapter === codex.id || candidate != null) {
      if (!candidates(adapter).some(c => c.id === candidate)) fail('invalid_candidate');
      folder = homes.get(candidate).folder;
      if (adapter === claudeCode.id) folder = claudeOwn(folder);
    }
    const options = opts(adapter);
    const check = await (adapter === codex.id ? codex : claudeCode).detect(options);
    if (!check.installed) return { code: 'not_installed' };
    if (!check.supported) return { code: 'unsupported_version' };
    const result = adapter === codex.id ? await codex.collect({ ...options, home: folder }) : await claudeCode.login({ ...options, configDir: folder });
    const previewId = result.ok ? randomUUID() : null;
    if (previewId) {
      const expiry = setTimeout(() => previews.delete(previewId), 300000).unref();
      previews.set(previewId, { adapter, home: folder, reading: result.reading, identity: result.identity, verifiedAt: now(), expires: now() + 300000, expiry });
    }
    return { previewId, display: result.display || {}, windows: result.reading?.windows || [], code: result.code || 'ok' };
  }
  function current(baseRev) {
    if (!Number.isSafeInteger(baseRev) || baseRev < 0) fail('need_revision');
    const { db } = readDb(dir);
    if (baseRev !== db.meta.revision) fail('conflict');
    return db;
  }
  function link(previewId, accountId, baseRev) {
    const item = previews.get(previewId);
    if (!item || item.expires <= now()) fail('expired_preview');
    const db = current(baseRev), id = 'src_' + randomUUID();
    if (!db.accounts.some(a => a.id === accountId && a.status !== 'closed')) fail('invalid_account');
    const source = { id, adapter: item.adapter, accountId, on: true, linkedAt: new Date(now()).toISOString(),
      identity: item.reading?.identity ?? item.identity ?? null };
    const ops = core.linkSourceOps(db, source);
    let code = 'waiting';
    if (item.reading) {
      const linked = core.applyOps(db, ops, 'collector').db;
      const plan = core.reconcile(linked, [item.reading], { now: now(), sourceId: id });
      code = plan.outcomes[0].code;
      if (!success.includes(code) || code === 'account_unsure' || plan.outcomes[0].accountId !== accountId) fail(code === 'invalid' ? code : 'account_unsure');
      ops.push(...plan.ops);
    }
    // A copied database alone must never start a local collector.
    remember(id, { binding: binding(source), home: item.home ?? null, verifiedAt: item.verifiedAt, last: { at: source.linkedAt, code }, failures: 0,
      ...(item.reading && { live: liveRow(accountId, item.reading), result: { source: id, code, accountId } }) });
    let out;
    try { out = write(dir, ops, 'collector', baseRev); }
    catch (e) {
      // The database may already hold the link when a later step fails. Then the local half stays too.
      let saved = true;
      try { saved = sources(readDb(dir).db).some(s => s.id === id); } catch { /* unknown: keep it, an unused entry does nothing */ }
      if (!saved) remember(id, null);
      throw e;
    }
    clearTimeout(item.expiry);
    previews.delete(previewId);
    return { source: id, rev: out.db.meta.revision, code };
  }
  function forget(id) {
    for (const [key, item] of pending) if (item.sourceId === id) pending.delete(key);
  }
  function change(id, on, baseRev, remove) {
    const db = current(baseRev), source = sources(db).find(s => s.id === id);
    if (!source || (!remove && typeof on !== 'boolean')) fail('invalid_source');
    const ops = remove ? core.unlinkSourceOps(db, id) : core.linkSourceOps(db, { ...source, on });
    if (!remove && !on && source.identity && source.adapter === claudeCode.id) {
      changeSidecar(file, {}, entries => {
        if (entries[id]?.binding !== binding(source)) return;
        entries[id].verifiedAt = null;
        delete entries[id].result;
        return entries;
      });
    }
    const out = write(dir, ops, 'cli', baseRev);
    if (remove) remember(id, null);
    if (remove || !on) forget(id);
    return { source: id, rev: out.db.meta.revision };
  }
  function liveRow(accountId, { adapter: source, observedAt, windows, allowed }) {
    return { accountId, source, observedAt, windows, allowed };
  }
  function reconcile(source, reading, assignedAccountId, baseRev, unverifiedInbox = false, loginAccountId) {
    const id = source.id;
    for (let attempt = 0; ; attempt++) {
      const db = baseRev === undefined ? readDb(dir).db : current(baseRev);
      const live = active(db, id);
      if (!live || binding(live) !== binding(source)) return { code: 'unknown_account' };
      const entries = local(), entry = entries[id];
      if (entry?.binding !== binding(source)) return { code: 'unlinked' };
      const { ops, outcomes: [outcome] } = core.reconcile(db, [reading], { now: now(), sourceId: id, assignedAccountId,
        loginAccountId, unverifiedInbox, live: liveReadings(db, entries) });
      if (assignedAccountId !== undefined && outcome.accountId !== assignedAccountId) fail('invalid_account');
      try {
        const out = ops.length ? write(dir, ops, 'collector', db.meta.revision) : { db };
        if (['new', 'newer', 'duplicate'].includes(outcome.code)) changeSidecar(file, {}, entries => {
          const current = entries[id];
          if (current?.binding !== binding(source) || Date.parse(current.live?.observedAt) > Date.parse(reading.observedAt)) return;
          const keys = new Set(reading.windows.map(w => w.key));
          current.previousWindows = [current.live, ...(current.previousWindows || [])].filter(Boolean).flatMap(row => {
            const windows = row.windows.filter(w => row.accountId !== outcome.accountId || !keys.has(w.key));
            return windows.length ? [{ ...row, windows }] : [];
          });
          current.live = liveRow(outcome.accountId, reading);
          return entries;
        });
        return { ...outcome, rev: out.db.meta.revision };
      } catch (e) {
        if (e.code !== 'conflict' || attempt || baseRev !== undefined) throw e;
      }
    }
  }
  function checked(id, result) {
    const { code } = result;
    changeSidecar(file, {}, entries => {
      if (!Object.hasOwn(entries, id)) return;
      const entry = entries[id];
      entry.result = { source: id, ...result };
      entry.last = { at: new Date(now()).toISOString(), code };
      entry.failures = success.includes(code) ? 0 : (entry.failures || 0) + 1;
      return entries;
    });
    return { source: id, ...result };
  }
  // One link serves every Claude login its folder ever holds. The login's email says which account is in use now.
  function accountOf(source, email) {
    const { db } = readDb(dir), linked = db.accounts.find(a => a.id === source.accountId), address = email.trim().toLowerCase();
    const found = db.accounts.filter(a => a.status !== 'closed' && a.providerId === linked?.providerId &&
      db.emails.find(e => e.id === a.loginEmailId)?.address?.trim().toLowerCase() === address);
    return found.length === 1 ? found[0].id : undefined;
  }
  // Claude Code itself keeps a number for a minute. After a try that brought nothing, the timer waits an hour; a person does not.
  async function renewClaude(file, configDir, scheduled) {
    const own = claudeCode.cached(file), age = now() - Date.parse(own.reading?.observedAt), last = renewals.get(file);
    if (age >= 0 && age < minute) return;
    if (scheduled && last && !last.ok && now() - last.at < 4 * interval) return;
    const at = now(), ok = await claudeCode.renew({ file, configDir, ...opts(claudeCode.id) });
    renewals.set(file, { at, ok });
  }
  async function collect(source, entry, scheduled) {
    const { id, adapter, identity } = source;
    if (entry?.binding !== binding(source) || (adapter === codex.id && !path.isAbsolute(entry.home || ''))) return { source: id, code: 'unlinked' };
    const configDir = adapter === claudeCode.id ? entry.home ?? undefined : undefined, savedFile = configDir ? path.join(configDir, '.claude.json') : claudeFile;
    let result, sample, loginAccountId, saved, unverifiedInbox = false;
    try {
      if (adapter === claudeCode.id) await renewClaude(savedFile, configDir, scheduled);
      sample = adapter === codex.id ? await codex.collect({ ...opts(adapter), home: entry.home, expectedIdentity: identity })
        : inboxReading(state, id);
      if (stop.signal.aborted) return { source: id, code: 'cancelled' };
      if (!active(readDb(dir).db, id)) return { source: id, code: 'unknown_account' };
      if (adapter === claudeCode.id) {
        // The number Claude Code saved names its own account, so it needs no second check.
        const own = claudeCode.cached(savedFile), target = own.ok && accountOf(source, own.email);
        if (target) saved = reconcile(source, own.reading, target, undefined, true);
      }
      if (adapter === claudeCode.id && (sample.reading || !saved)) {
        const login = await claudeCode.login({ ...opts(adapter), configDir });
        const own = login.ok && !!identity && login.identity === identity;
        loginAccountId = own || !login.ok ? undefined : accountOf(source, login.display.email);
        const verified = own || loginAccountId !== undefined;
        // Only a reading between two checks that saw the same login belongs to that login.
        const previous = (entry.verifiedLogin ?? identity) === login.identity ? entry.verifiedAt : null;
        const verifiedAt = now();
        changeSidecar(file, {}, entries => {
          if (entries[id]?.binding !== binding(source)) return;
          entries[id].verifiedAt = verified ? verifiedAt : null;
          entries[id].verifiedLogin = verified ? login.identity : undefined;
          return entries;
        });
        if (loginAccountId !== undefined) {
          const at = Date.parse(sample.reading?.observedAt);
          if (sample.reading && (previous == null || !(at > previous && at <= verifiedAt))) result = { code: 'waiting' };
        } else if (!identity) { /* linked before logins were checked: the weekly reset decides, or a person does */ }
        else if (!verified) result = { code: login.ok ? 'identity_changed' : login.code };
        else if (sample.reading) {
          const at = Date.parse(sample.reading.observedAt);
          unverifiedInbox = previous == null || !(at > previous && at <= verifiedAt);
          if (!unverifiedInbox) loginAccountId = source.accountId;
        }
      }
      result ??= sample.reading ? reconcile(source, sample.reading, undefined, undefined, unverifiedInbox, loginAccountId) : { code: sample.code };
      if (saved && !['new', 'newer'].includes(result.code)) result = saved;
      if (result.code === 'account_unsure' && offline) sample.retry?.();
      else if (result.code === 'account_unsure') {
        forget(id);
        pending.set(randomUUID(), {
          sourceId: id, binding: entry.binding, reading: sample.reading, accountIds: result.accountIds,
          unverifiedInbox: unverifiedInbox || loginAccountId !== undefined
        });
      }
    } catch (e) {
      result = { code: ['locked', 'conflict'].includes(e.code) ? e.code : 'unavailable' };
      sample?.retry?.();
    }
    return checked(id, result);
  }
  function refresh(id, scheduled = false) {
    const { db, ok } = readDb(dir);
    if (!ok) fail('invalid');
    const list = sources(db).filter(s => s.on && (id === undefined || s.id === id));
    if (id !== undefined && !list.length) fail('invalid_source');
    if (!list.length) return Promise.resolve([]);
    const entries = local();
    const jobs = [];
    for (const source of list) {
      const entry = entries[source.id];
      // Startup can follow a recent check. Normal ticks are already spaced by the timer.
      // Newly arrived inbox files of Claude Code are always taken; asking it for a new number has its own pause.
      if (scheduled && source.adapter === codex.id) {
        const delay = entry?.failures >= 3 ? 4 * interval : scheduled === 'startup' ? interval : 0;
        if (now() - Date.parse(entry?.last?.at) < delay) continue;
      }
      const age = now() - Date.parse(entry?.last?.at);
      const hasResult = entry?.result && (entry.result.code !== 'account_unsure' ||
        [...pending.values()].some(item => item.sourceId === source.id));
      if (!scheduled && !running.has(source.id) && entry?.binding === binding(source) && hasResult && age >= 0 && age < 10000) {
        jobs.push(entry.result);
        continue;
      }
      if (!running.has(source.id)) {
        const job = collect(source, entry, scheduled).finally(() => running.delete(source.id));
        running.set(source.id, job);
      }
      jobs.push(running.get(source.id));
    }
    return Promise.all(jobs);
  }
  function assign(id, accountId, baseRev) {
    const item = pending.get(id);
    if (!item?.accountIds.includes(accountId)) fail('invalid_account');
    const source = active(current(baseRev), item.sourceId);
    if (!source || binding(source) !== item.binding) fail('invalid_source');
    const result = reconcile(source, item.reading, accountId, baseRev, item.unverifiedInbox);
    if (!success.includes(result.code)) fail(result.code);
    pending.delete(id);
    return checked(source.id, result);
  }
  // An edit interrupted after Claude's settings were written: the command there is the one this link was about to put there.
  function finished(entry) {
    const { installing, removing } = entry || {};
    if (!installing && !removing) return null;
    try {
      const { action, before } = editLine(previewStatusLine, { configFile, command: () => 'unused' });
      return action === (installing ? 'remove' : 'install') && commandHash(before ?? '') === (installing || removing) ? installing || removing : null;
    } catch { return null; }
  }
  const installed = entry => entry?.removing ? !finished(entry) : !!(entry?.commandHash || finished(entry));
  function settle(entry) {
    const hash = finished(entry);
    if (hash && entry.removing) delete entry.commandHash;
    else if (hash) entry.commandHash = hash;
    delete entry.installing;
    delete entry.removing;
  }
  function statusline({ action, confirm, source: id, previewId, expect }) {
    // Only the usual folder has a status line of ours; an account with its own folder is read from that folder.
    const entries = local(), source = sources(readDb(dir).db).find(s => s.adapter === claudeCode.id && !entries[s.id]?.home);
    if (!source) fail('no_local_link');
    if (source.id !== id || !idPattern.test(id)) fail('invalid_source');
    const options = { configFile, command: () => wrapperCommand(dir, id) };
    let result, failure;
    // One outstanding preview per link, shared by the server and offline CLI.
    // Keep only the digest, never the contents of the user's settings.
    changeSidecar(file, {}, (entries, save) => {
      const entry = entries[id];
      if (entry?.binding !== binding(source)) fail('no_local_link');
      settle(entry);
      if (action === 'preview') {
        const { digest, ...preview } = editLine(previewStatusLine, options);
        if (expect !== undefined && expect !== preview.action) fail('invalid_command'); // the preview already given stays usable
        if (preview.action === 'remove' ? commandHash(preview.before) !== entry.commandHash : entry.commandHash) fail('config_changed');
        const previewId = randomUUID();
        entry.preview = { previewId, digest, action: preview.action, hash: commandHash(preview.after ?? ''), expires: now() + 300000 };
        result = { ...preview, previewId };
      } else {
        if (!['install', 'remove'].includes(action) || confirm !== 'install') fail('need_confirm');
        const saved = entry.preview;
        if (!previewId || saved?.previewId !== previewId) fail('need_preview');
        delete entry.preview;
        try {
          if (!(saved.expires > now())) fail('expired_preview');
          if (saved.action !== action || (action === 'remove') !== !!entry.commandHash) fail('config_changed');
          entry[action === 'install' ? 'installing' : 'removing'] = saved.hash;
          save(entries);
          result = editLine(action === 'install' ? installStatusLine : removeStatusLine, { ...options, digest: saved.digest });
          if (action === 'remove') delete entry.commandHash;
        } catch (e) { failure = e; } // consume a failed confirmation too
        settle(entry);
      }
      return entries;
    });
    if (failure) throw failure;
    return result;
  }
  async function request(action, body = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail('invalid');
    switch (action) {
      case 'status': return status();
      case 'preview': return preview(body.adapter, body.candidate);
      case 'signin': return startSignin(body);
      case 'link': return link(body.previewId, body.accountId, body.baseRev);
      case 'refresh': return { results: await refresh(body.source) };
      case 'unlink': return change(body.source, false, body.baseRev, true);
      case 'pause': return change(body.source, body.on, body.baseRev, false);
      case 'assign': return assign(body.unsure, body.accountId, body.baseRev);
      case 'statusline': return statusline(body);
      default: fail('invalid');
    }
  }
  async function tick(schedule = true) { if (!stop.signal.aborted) return refresh(undefined, schedule); }
  function connectedSource(sourceId) {
    const source = active(readDb(dir).db, sourceId);
    if (!source) fail('invalid_source');
    const entry = local()[sourceId];
    if (entry?.binding !== binding(source) || (source.adapter === codex.id && !path.isAbsolute(entry.home || ''))) fail('unlinked');
    if (!source.identity) fail('account_unsure');
    return { source, home: entry.home };
  }
  function connection(sourceId) {
    const { source: { adapter, accountId, identity }, home } = connectedSource(sourceId);
    return { sourceId, adapter, accountId, home, identity };
  }
  function observe(sourceId, reading) {
    const { source } = connectedSource(sourceId);
    return reconcile(source, reading);
  }
  // A finished chat turn: counts only, filed under the account the chat was opened with.
  function turn({ sourceId, accountId }, counts) { recordTurn(dir, { sourceId, accountId, ...counts }); }
  function live() { return liveReadings(readDb(dir).db, local()); }
  return { connection, observe, turn, live, candidates, status, preview, link, refresh, assign, request, tick,
    start() {
      const check = async schedule => {
        try { await tick(schedule); } catch { /* A busy or damaged workspace can be checked again next tick. */ }
        if (!stop.signal.aborted) timer = setTimeout(check, interval).unref();
      };
      check('startup');
    },
    close() {
      clearTimeout(timer);
      stop.abort();
      for (const { expiry } of previews.values()) clearTimeout(expiry);
      previews.clear();
      pending.clear();
      return Promise.allSettled([...running.values(), signin?.done]);
    }
  };
}
