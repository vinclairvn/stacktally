import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { detect as probe, resolveTool, run, runSignIn } from './run.js';

export const id = 'codex';
export const capabilities = {
  mode: 'pull', identity: true, network: true,
  writes: 'Codex may update login state, local databases, logs and session metadata in its home folder.',
};
export const detect = opts => probe('codex', [0, 177, 3], opts);

const error = code => ({ ok: false, code });
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
function check(valid) { if (!valid) throw new Error(); }

export function accountInfo(result) {
  const { account, userId = null } = result;
  if (account === null || (account === undefined && result.requiresOpenaiAuth === true)) return error('logged_out');
  check(object(account) && typeof account.type === 'string');
  if (account.type !== 'chatgpt') return error('not_subscription');
  const { email = null, workspaceName = null, planType = null } = account;
  check([email, workspaceName, userId, planType].every(x => x === null || typeof x === 'string'));
  const display = {};
  if (email) display.email = email;
  if (planType) display.plan = planType;
  return { ok: true, userId, signature: JSON.stringify([userId, email, workspaceName]), display };
}

export function reading(result, expectedIdentity, { userId, display }) {
  const { accountId = null, ordinaryUsageAllowed: allowed = null, rateLimitsByLimitId: map, rateLimits } = result;
  check(accountId === null || (typeof accountId === 'string' && accountId.trim()));
  check(allowed === null || typeof allowed === 'boolean');
  // Without an account id the login's user id stands in, so a switched login is still noticed.
  const provider = accountId ?? (userId && 'user:' + userId);
  const identity = !provider ? null : createHash('sha256').update(id + provider).digest('hex').slice(0, 32);
  if (expectedIdentity !== undefined && expectedIdentity !== identity) return error('identity_changed');
  check(map == null || object(map));
  const buckets = map && Object.keys(map).length ? Object.entries(map) : [[rateLimits?.limitId ?? 'codex', rateLimits]];
  const windows = [];
  for (const [bucket, limits] of buckets) {
    check(object(limits) && typeof bucket === 'string' && /^[\w.-]+$/.test(bucket));
    check(limits.limitId == null || limits.limitId === bucket);
    for (const w of [limits.primary, limits.secondary]) {
      if (w == null) continue;
      const { usedPercent, windowDurationMins: minutes = null, resetsAt = null } = w;
      check(Number.isInteger(usedPercent) && usedPercent >= 0);
      const value = Math.min(usedPercent, 100); // over the limit reads as used up
      check(minutes === null || (Number.isSafeInteger(minutes) && minutes > 0));
      check(resetsAt === null || Number.isSafeInteger(resetsAt));
      const duration = minutes === 300 ? '5h' : minutes === 10080 ? 'week' : 'm' + minutes;
      const key = (bucket === 'codex' ? '' : bucket + ':') + duration;
      check(!windows.some(item => item.key === key));
      windows.push({ key, unit: 'percent', value, minutes,
        resetsAt: resetsAt === null ? null : new Date(resetsAt * 1000).toISOString() });
    }
  }
  return { ok: true, reading: { v: 1, kind: 'usage', adapter: id, identity,
    observedAt: new Date().toISOString(), windows, allowed }, display };
}

export async function collect({ home, expectedIdentity, tool = resolveTool(id), timeout, signal } = {}) {
  let step = 0;
  let before, limits;
  function protocol(message, send) {
    const request = (method, params) => send({ id: ++step, method, params });
    const account = () => request('account/read', { refreshToken: false });
    if (!step) return request('initialize', { clientInfo: { name: 'stacktally', version: '1' } });
    check(object(message));
    if (message.id === undefined && typeof message.method === 'string') return;
    check(message.id === step);
    if (message.error) return error(message.error.code === -32601 ? 'unsupported_version' : 'unavailable');
    check(object(message.result));
    if (step === 1) {
      send({ method: 'initialized' });
      return account();
    }
    if (step === 2) {
      before = accountInfo(message.result);
      if (!before.ok) return before;
      return request('account/rateLimits/read', { excludeResetCreditDetails: true });
    }
    if (step === 3) {
      limits = message.result;
      return account();
    }
    const after = accountInfo(message.result);
    if (after.signature !== before.signature) return error('identity_changed');
    return reading(limits, expectedIdentity, before);
  }
  if (home != null && (typeof home !== 'string' || !home.trim())) return error('unavailable');
  return run(tool, ['app-server'], { home: home && resolve(home), timeout, protocol, signal });
}

export const signIn = ({ tool, folder, signal, onUrl }) => runSignIn(tool, ['login'], { home: folder, signal, onUrl, hosts: ['auth.openai.com'] });
export const signOut = ({ tool, folder }) => run(tool, ['logout'], { home: folder });
export const who = async ({ tool, folder, signal }) => (await collect({ tool, home: folder, signal })).display?.email ?? null;
export default { id, capabilities, detect, collect, signIn, signOut, who };
