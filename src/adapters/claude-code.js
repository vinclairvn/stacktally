import { finished } from 'node:stream/promises';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { detect as probe, run, runCommand, startProgram } from './run.js';

export const id = 'claude-code';
export const capabilities = {
  mode: 'push', identity: true, network: true,
  writes: 'Claude Code updates its own .claude.json. Your existing status line command may write its own files.',
};
export const detect = opts => probe('claude', [2, 1, 337], opts);

const limit = 256 * 1024, drainTime = 1000;
const malformed = { ok: false, code: 'malformed' };
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);

export function collect({ input } = {}) {
  try {
    if (typeof input !== 'string' && !Buffer.isBuffer(input)) return malformed;
    if (Buffer.byteLength(input) > limit) return { ok: false, code: 'too_large' };
    const payload = JSON.parse(input.toString());
    if (!object(payload)) return malformed;
    const limits = payload.rate_limits;
    if (limits == null) return { ok: false, code: 'unavailable' };
    if (!object(limits)) return malformed;
    const windows = [];
    for (const [field, key, minutes] of [['five_hour', '5h', 300], ['seven_day', 'week', 10080]]) {
      const w = limits[field];
      if (w == null) continue;
      const { used_percentage: used, resets_at: reset = null } = w;
      if (!Number.isFinite(used) || used < 0) return malformed;
      const value = Math.min(used, 100); // over the limit reads as used up
      if (reset !== null && !Number.isSafeInteger(reset)) return malformed;
      windows.push({ key, unit: 'percent', value, minutes,
        resetsAt: reset === null ? null : new Date(reset * 1000).toISOString() });
    }
    if (!windows.length) return { ok: false, code: 'unavailable' };
    return { ok: true, reading: { v: 1, kind: 'usage', adapter: id, identity: null,
      observedAt: new Date().toISOString(), windows, allowed: null }, display: {} };
  } catch { return malformed; }
}

// Claude Code keeps the last quota it fetched in its own .claude.json, also when it runs in an editor, where no status line exists.
// Only that entry and the login's email are used. The login token is in another file, which is never opened.
// The entry is not documented: whatever does not look as expected counts as no number.
export function cached(file) {
  const none = { ok: false, code: 'waiting' };
  try {
    if (fs.statSync(file).size > 16 * 1024 * 1024) return none;
    const { cachedUsageUtilization: entry, oauthAccount: login } = JSON.parse(fs.readFileSync(file, 'utf8'));
    // After a change of login the entry can still be the previous account's.
    if (!object(entry) || !object(entry.utilization) || !Number.isSafeInteger(entry.fetchedAtMs) || typeof login?.emailAddress !== 'string' ||
        !login.accountUuid || entry.accountUuid !== login.accountUuid) return none;
    const windows = [];
    for (const [field, key, minutes] of [['five_hour', '5h', 300], ['seven_day', 'week', 10080]]) {
      const w = entry.utilization[field];
      if (w == null) continue;
      const reset = w.resets_at == null ? null : Math.round(Date.parse(w.resets_at) / 1000) * 1000;
      if (!Number.isFinite(w.utilization) || w.utilization < 0 || Number.isNaN(reset)) return none;
      windows.push({ key, unit: 'percent', value: Math.min(w.utilization, 100), minutes, resetsAt: reset === null ? null : new Date(reset).toISOString() });
    }
    if (!windows.length) return none;
    return { ok: true, email: login.emailAddress, reading: { v: 1, kind: 'usage', adapter: id, identity: null,
      observedAt: new Date(entry.fetchedAtMs).toISOString(), windows, allowed: null } };
  } catch { return none; }
}

// The saved entry is renewed only when somebody looks at the usage screen, so stacktally opens that screen without a window.
// It is a built-in command: no message goes to a model and no quota is used. Claude Code saves the new number in about a second and
// then reads its own session logs for long; nobody needs that part, so the program is stopped once the number is there.
const usageScreen = ['-p', '/usage', '--output-format', 'json', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--tools', ''];
export async function renew({ file, tool, signal, timeout, configDir }) {
  // Before 2.1.337 the words could have been sent to a model as a question.
  if (!(await detect({ tool, signal })).supported) return false;
  const time = () => Date.parse(cached(file).reading?.observedAt) || 0;
  const before = time(), stop = new AbortController();
  const watch = setInterval(() => { if (time() > before) stop.abort(); }, 200);
  try { await run(tool, usageScreen, { signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal, timeout, configDir }); }
  finally { clearInterval(watch); }
  return time() > before;
}

export async function runStatusLine({ input, command, onReading }) {
  // Pipe the entire byte stream with backpressure. Retain only a bounded
  // candidate for the collector, including when there is no prior command.
  if (input?.pipe) {
    const stream = input, bytes = Buffer.alloc(limit);
    let size = 0;
    const drained = finished(stream).catch(() => { size = Infinity; });
    stream.on('data', chunk => {
      if (size + chunk.length <= limit) chunk.copy(bytes, size);
      size += chunk.length;
    });
    const result = await runCommand(command, stream);
    stream.resume(); // the command may have exited without reading stdin
    // The command is done. Whoever left stdin open does not hold its output back; that reading is dropped.
    let late;
    await Promise.race([drained, new Promise(resolve => { late = setTimeout(() => { size = Infinity; resolve(); }, drainTime); })]);
    clearTimeout(late);
    if (size === Infinity) stream.destroy();
    input = size <= limit ? bytes.subarray(0, size) : null;
    return output(result, input, onReading);
  }
  return output(await runCommand(command, input), input, onReading);
}

function output(result, input, onReading) {
  // Return control to the output writer before running even a synchronous hook.
  setImmediate(() => {
    const parsed = collect({ input });
    if (parsed.ok) Promise.resolve().then(() => onReading(parsed.reading)).catch(() => {});
  });
  if (!result.ok) return { stdout: Buffer.alloc(0), exitCode: 1 };
  return { stdout: result.stdout, exitCode: result.exitCode };
}

export async function login({ tool, signal, configDir }) {
  const result = await run(tool, ['auth', 'status', '--json'], { signal, configDir });
  if (!result.ok) return result;
  try {
    const { loggedIn, email, orgId, subscriptionType } = JSON.parse(result.stdout);
    if (loggedIn === false) return { ok: false, code: 'logged_out' };
    if (result.exitCode !== 0 || loggedIn !== true || typeof email !== 'string' || !email.trim() ||
        typeof orgId !== 'string' || !orgId.trim() || (subscriptionType != null && typeof subscriptionType !== 'string'))
      return { ok: false, code: 'malformed' };
    const identity = createHash('sha256').update(id + JSON.stringify([orgId, email.trim().toLowerCase()])).digest('hex').slice(0, 32);
    return { ok: true, code: 'waiting', identity, display: { email, plan: subscriptionType } };
  } catch { return { ok: false, code: 'malformed' }; }
}
// Claude Code signs the person in by itself: it opens Anthropic's page in their browser, waits for the answer and keeps the token in its
// own folder. Stacktally starts and stops the program, and reads nothing it prints.
export async function signIn({ tool, configDir, email, signal }) {
  const program = await startProgram(tool, ['auth', 'login', '--claudeai', '--email', email], { configDir, signal });
  if (!program.ok) return false;
  const { child, close } = program;
  child.stdout.resume();
  const code = await new Promise(resolve => {
    child.once('exit', resolve);
    child.once('error', () => resolve(null));
    signal.addEventListener('abort', () => resolve(null), { once: true });
    if (signal.aborted || child.exitCode !== null) resolve(child.exitCode);
  });
  await close().catch(() => {});
  return code === 0;
}
export const signOut = ({ tool, configDir }) => run(tool, ['auth', 'logout'], { configDir });
export default { id, capabilities, detect, collect, login, cached, renew, signIn, signOut };
