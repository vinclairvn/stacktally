import { resolve } from 'node:path';
import { accountInfo, detect, reading } from './codex.js';
import { resolveTool, startProgram } from './run.js';

const MB = 1024 * 1024;
const handshakeMs = 20_000;
// A read-only sandbox still exposes executable tools. Disable their hosts before initialization.
const disabled = [
  'shell_tool', 'unified_exec', 'apps', 'plugins', 'remote_plugin', 'hooks', 'multi_agent',
  'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'computer_use', 'image_generation',
  'in_app_browser', 'goals', 'tool_suggest', 'skill_mcp_dependency_install', 'view_image',
  'workspace_dependencies', 'shell_snapshot', 'sleep_tool', 'memories', 'code_mode_host', 'daemon_auto_start',
  'multi_agent_v2', 'tool_call_mcp_elicitation', 'model_catalog_lookup', 'plugin_sharing',
];
const config = [
  'web_search="disabled"', 'mcp_servers={}', 'project_doc_max_bytes=0', 'history.persistence="none"',
  'notify=[]', 'analytics.enabled=false', 'skills.include_instructions=false', 'skills.bundled.enabled=false',
  'agents.enabled=false', 'include_apps_instructions=false', 'include_collaboration_mode_instructions=false',
  'include_permissions_instructions=false', 'include_environment_context=false', 'tools.update_plan.enabled=false',
  'tools.experimental_request_user_input.enabled=false',
];
const args = ['app-server', ...disabled.flatMap(f => ['--disable', f]), ...config.flatMap(c => ['-c', c])];
class Failure extends Error {}
const fail = code => { throw new Failure(code); };
const codeOf = e => e instanceof Failure ? e.message : 'malformed';
const check = condition => { if (!condition) fail('malformed'); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const error = code => ({ ok: false, code });
const refused = code => ({ status: 'refused', code, turnId: null, tokens: null });
const blocked = r => r.allowed === false || (r.allowed === null && r.windows.some(w => w.value === 100));
const tokenFields = { input: 'inputTokens', cached: 'cachedInputTokens', output: 'outputTokens',
  reasoning: 'reasoningOutputTokens', total: 'totalTokens' };

export async function openChat({ home, expectedIdentity, tool = resolveTool('codex'), signal, instructions,
  timeout = handshakeMs } = {}) {
  if (!tool) return error('not_installed');
  if (home != null && (typeof home !== 'string' || !home.trim())) return error('unavailable');
  home = home && resolve(home);
  const deadline = AbortSignal.timeout(Math.min(timeout, handshakeMs));
  const opening = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const interrupted = () => signal?.aborted ? 'cancelled' : 'timeout';
  const version = await detect({ home, tool, signal: opening });
  if (opening.aborted) return error(interrupted());
  if (!version.supported) return error(version.version ? 'unsupported_version' : 'unavailable');
  const program = await startProgram(tool, args, { home, signal: opening });
  if (!program.ok) return opening.aborted ? error(interrupted()) : program;

  const { child, cwd } = program;
  const pending = new Map();
  const closed = Promise.withResolvers();
  let seq = 0, generation = 0, signature, threadId, current, ended;
  let totals = {};
  function finish(t, status, code = null) {
    clearTimeout(t.timer);
    clearTimeout(t.grace);
    current = null;
    t.done.resolve({ status, code, turnId: t.id, tokens: t.tokens });
  }
  function shutdown(code) {
    if (ended) return closed.promise;
    ended = code;
    signal?.removeEventListener('abort', abort);
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Failure(code));
    }
    pending.clear();
    if (current) finish(current, ['unsafe', 'malformed', 'too_large'].includes(code) ? 'failed' : 'lost', code);
    program.close().then(closed.resolve, closed.reject);
    return closed.promise;
  }
  const abort = () => shutdown('cancelled');
  const expired = () => shutdown('timeout');
  function write(m) { child.stdin.write(JSON.stringify(m) + '\n'); }
  function rpc(method, params, receive = value => value) {
    if (ended) return Promise.reject(new Failure(ended));
    const id = ++seq;
    const p = Promise.withResolvers();
    const timer = setTimeout(() => shutdown('timeout'), handshakeMs);
    pending.set(id, { ...p, timer, receive });
    write({ id, method, params });
    return p.promise;
  }
  function interrupt(t) {
    t.stopped = true;
    if (!t.id || t.grace || ended) return;
    t.grace = setTimeout(() => shutdown('unavailable'), 5000);
    rpc('turn/interrupt', { threadId, turnId: t.id }).catch(() => {
      if (current === t) shutdown('unavailable');
    });
  }
  function emit(t, part) {
    check(typeof part === 'string');
    t.bytes += Buffer.byteLength(part);
    if (t.bytes > MB) fail('too_large');
    if (part) t.onText(part);
  }
  function safeItem(item) {
    if (!['userMessage', 'agentMessage', 'reasoning'].includes(item?.type)) fail('unsafe');
  }
  function message(m) {
    check(object(m));
    if (m.id !== undefined) {
      if (m.method !== undefined) fail('unsafe');
      const p = pending.get(m.id);
      check(p);
      clearTimeout(p.timer);
      pending.delete(m.id);
      try {
        if (m.error) fail(m.error.data?.codexErrorInfo === 'usageLimitExceeded' ? 'limit_reached' : 'unavailable');
        check(object(m.result));
        p.resolve(p.receive(m.result));
      } catch (e) {
        p.reject(e);
        if (codeOf(e) === 'malformed' || codeOf(e) === 'unsafe') throw e;
      }
      return;
    }
    const { method, params } = m;
    if (method === 'account/updated') generation++;
    if (method === 'item/started' || method === 'item/completed') safeItem(params.item);
    params?.turn?.items?.forEach(safeItem);
    const t = current;
    if (!t?.id || params?.threadId !== threadId || (params.turnId ?? params.turn?.id) !== t.id) return;
    if (method === 'item/agentMessage/delta') {
      if (params.delta) t.seen.add(params.itemId);
      emit(t, params.delta);
    } else if (method === 'item/completed' && params.item.type === 'agentMessage' && !t.seen.has(params.item.id)) {
      t.seen.add(params.item.id);
      emit(t, params.item.text);
    } else if (method === 'thread/tokenUsage/updated') {
      const next = {}, delta = {};
      for (const [key, field] of Object.entries(tokenFields)) {
        const n = params.tokenUsage.total[field];
        check(Number.isSafeInteger(n) && n >= (t.baseline[key] ?? 0));
        next[key] = n;
        delta[key] = n - (t.baseline[key] ?? 0);
      }
      totals = next;
      // A stopped turn repeats the old total: what it used is unknown, not zero.
      t.tokens = delta.total ? delta : null;
    } else if (method === 'error' && params.error?.codexErrorInfo === 'usageLimitExceeded') {
      t.error = 'limit_reached';
    } else if (method === 'turn/completed') {
      const { status, error } = params.turn;
      check(['failed', 'completed', 'interrupted'].includes(status));
      finish(t, status, status === 'failed'
        ? (error?.codexErrorInfo === 'usageLimitExceeded' ? 'limit_reached' : t.error ?? 'unavailable') : null);
    }
  }

  let parts = [], bytes = 0;
  child.stdout.on('data', chunk => {
    try {
      let start = 0;
      while (!ended && start < chunk.length) {
        const end = chunk.indexOf(10, start);
        const part = chunk.subarray(start, end < 0 ? chunk.length : end);
        bytes += part.length;
        if (bytes > MB) fail('too_large');
        parts.push(part);
        if (end < 0) break;
        const line = Buffer.concat(parts, bytes);
        parts = []; bytes = 0;
        message(JSON.parse(line.toString('utf8')));
        start = end + 1;
      }
    } catch (e) { shutdown(codeOf(e)); }
  });
  child.once('error', () => shutdown('unavailable'));
  child.stdout.once('error', () => shutdown('unavailable'));
  child.once('exit', () => shutdown('unavailable'));
  signal?.addEventListener('abort', abort, { once: true });
  deadline.addEventListener('abort', expired, { once: true });

  async function account() {
    // Codex announces the login it just loaded right before its first answer. Only a notice after the answer is a change.
    let seen;
    const a = accountInfo(await rpc('account/read', { refreshToken: false }, r => { seen = generation; return r; }));
    if (!a.ok) fail(a.code);
    if (signature !== undefined && a.signature !== signature) fail('identity_changed');
    return { ...a, seen };
  }
  async function snapshot() {
    const a = await account(), checked = a.seen;
    const limits = await rpc('account/rateLimits/read', { excludeResetCreditDetails: true });
    const r = reading(limits, undefined, a).reading;
    if (!r.identity || expectedIdentity == null) fail('identity_unknown');
    if (r.identity !== expectedIdentity) fail('identity_changed');
    if ((await account()).signature !== a.signature) fail('identity_changed');
    if (generation !== checked) fail('identity_unknown');
    return { reading: r, signature: a.signature, generation: checked };
  }
  async function send({ text, model, onText }) {
    if (ended) return refused('unavailable');
    if (current) return refused('busy');
    const t = current = { id: null, baseline: totals, tokens: null, bytes: 0, seen: new Set(), onText,
      done: Promise.withResolvers() };
    let starting = false;
    try {
      const s = await snapshot();
      if (s.generation !== generation) fail('identity_unknown');
      if (blocked(s.reading)) fail('blocked');
      starting = true;
      t.timer = setTimeout(() => interrupt(t), 600_000);
      await rpc('turn/start', { threadId, model, input: [{ type: 'text', text }] }, r => {
        check(typeof r.turn?.id === 'string' && r.turn.id);
        r.turn.items?.forEach(safeItem);
        t.id = r.turn.id;
        if (t.stopped) interrupt(t);
      });
    } catch (e) {
      if (current === t) finish(t, starting ? 'failed' : 'refused', codeOf(e));
    }
    return t.done.promise;
  }

  try {
    if (opening.aborted) fail(interrupted());
    await rpc('initialize', { clientInfo: { name: 'stacktally', version: '1' },
      capabilities: { experimentalApi: true, requestAttestation: false } });
    write({ method: 'initialized' });
    const s = await snapshot();
    signature = s.signature;
    if (blocked(s.reading)) fail('blocked');
    const models = [], cursors = new Set();
    let cursor = null;
    do {
      const page = await rpc('model/list', { cursor });
      check(Array.isArray(page.data));
      for (const m of page.data.filter(m => !m.hidden)) {
        check(typeof m.id === 'string' && m.id && typeof m.displayName === 'string' && typeof m.isDefault === 'boolean');
        models.push({ id: m.id, name: m.displayName, isDefault: m.isDefault });
      }
      cursor = page.nextCursor;
      check(cursor == null || (typeof cursor === 'string' && cursor && !cursors.has(cursor)));
      cursors.add(cursor);
    } while (cursor);
    // The CLI merges empty tables. Disable each configured server before creating the thread.
    // An unscoped status request can itself start MCP, so inspect only the locked thread.
    const effective = (await rpc('config/read', { cwd, includeLayers: false })).config;
    if (!object(effective) || !object(effective.mcp_servers)) fail('unsafe');
    const mcpServers = Object.fromEntries(Object.keys(effective.mcp_servers).map(name => [name, { enabled: false }]));
    if (s.generation !== generation) fail('identity_unknown');
    const r = await rpc('thread/start', { ephemeral: true, cwd, approvalPolicy: 'never', sandbox: 'read-only',
      config: { mcp_servers: mcpServers },
      environments: [], dynamicTools: [], selectedCapabilityRoots: [], baseInstructions: instructions ?? 'Answer in plain text.',
      developerInstructions: '' });
    if (r.sandbox?.type !== 'readOnly' || r.approvalPolicy !== 'never' || r.thread?.ephemeral !== true) fail('unsafe');
    check(typeof r.thread.id === 'string' && r.thread.id && Array.isArray(r.instructionSources));
    threadId = r.thread.id;
    const inventory = await rpc('mcpServerStatus/list', { threadId });
    // A disabled server is never started, but the CLI still lists its name. Anything else, or one with a tool, is not ours to allow.
    if (!Array.isArray(inventory.data) || inventory.nextCursor != null || inventory.data.some(x =>
      !Object.hasOwn(mcpServers, x?.name) || !object(x.tools) || Object.keys(x.tools).length)) fail('unsafe');
    if (s.generation !== generation) fail('identity_unknown');
    if (ended) fail(ended);
    return { ok: true, session: { models, reading: s.reading, instructionFiles: r.instructionSources.length,
      pid: child.pid, closed: closed.promise, send, async stop() { if (current) interrupt(current); },
      async read() {
        try { return { ok: true, reading: (await snapshot()).reading }; }
        catch (e) { return error(codeOf(e)); }
      },
      close: () => shutdown('unavailable'),
    } };
  } catch (e) {
    const code = ended ?? codeOf(e);
    await shutdown(code);
    return error(code === 'too_large' ? 'malformed' : code);
  } finally { deadline.removeEventListener('abort', expired); }
}
