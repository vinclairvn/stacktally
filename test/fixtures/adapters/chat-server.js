import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const [, , mode, command, ...flags] = process.argv;
if (command === '--version') {
  console.log('codex-cli ' + (mode === 'old' ? '0.177.2' : '0.177.3'));
  process.exit(0);
}
assert.equal(command, 'app-server');
assert.ok(flags.includes('code_mode_host') && flags.includes('shell_tool'));
const data = name => path.join(process.env.CODEX_HOME, name);
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
let turn = 0, announced = false;
const threadId = 'thread';
const turnId = () => 'turn-' + turn;
const event = (method, params) => send({ method, params: { threadId, turnId: turnId(), ...params } });
const used = n => event('thread/tokenUsage/updated', { tokenUsage: { total: {
  inputTokens: 50 * n, cachedInputTokens: 30 * n, outputTokens: 5 * n, reasoningOutputTokens: 2 * n, totalTokens: 55 * n,
} } });
const finish = (status, error) => event('turn/completed', { turn: { id: turnId(), status, error } });
function answer() {
  if (mode === 'lost') return process.exit(0);
  if (mode === 'tool') return event('item/started', { item: { type: 'commandExecution' } });
  if (mode === 'approval') return send({ id: 99, method: 'item/commandExecution/requestApproval', params: {} });
  if (mode === 'oversize') return process.stdout.write('x'.repeat(1024 * 1024 + 1));
  if (mode === 'limit') return finish('failed', { codexErrorInfo: 'usageLimitExceeded', message: 'private error' });
  if (mode === 'hold' || mode === 'ignore-stop') return event('item/agentMessage/delta', { itemId: 'a', delta: 'ready' });
  if (turn > 1) event('item/agentMessage/delta', { turnId: 'turn-1', itemId: 'a', delta: 'late' });
  event('item/agentMessage/delta', { threadId: 'other', itemId: 'a', delta: 'foreign' });
  if (mode === 'long-answer') {
    for (let i = 0; i < 3; i++) event('item/agentMessage/delta', { itemId: 'a', delta: 'x'.repeat(400000) });
    return;
  }
  if (mode !== 'fallback') event('item/agentMessage/delta', { itemId: 'a', delta: 'Hello' });
  event('item/completed', { item: { type: 'agentMessage', id: 'a', text: 'Hello' } });
  for (const n of [turn * 2 - 1, turn * 2, turn * 2]) used(n);
  finish('completed');
}

for await (const line of readline.createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line);
  appendFileSync(data('methods'), method + '\n');
  const reply = result => send({ id, result });
  switch (method) {
    case 'initialize':
      assert.deepEqual(params.capabilities, { experimentalApi: true, requestAttestation: false });
      reply({});
      break;
    case 'initialized': break;
    case 'account/read':
      // The real CLI announces the login it loads before its first answer.
      if (!announced) { announced = true; event('account/updated', {}); }
      reply({ account: { type: 'chatgpt', workspaceName: existsSync(data('switch')) ? 'other' : 'demo' } });
      break;
    case 'account/rateLimits/read':
      if (existsSync(data('update'))) event('account/updated', {});
      reply({ accountId: mode === 'unknown' ? null : 'fixture', ordinaryUsageAllowed: mode === 'blocked' ? false : null,
        rateLimits: { primary: { usedPercent: mode === 'exhausted' ? 100 : 10 } } });
      break;
    case 'model/list':
      if (params.cursor) reply({ data: [{ id: 'b', displayName: 'B', isDefault: false }], nextCursor: null });
      else reply({ data: [{ id: 'a', displayName: 'A', isDefault: true }, { hidden: true }], nextCursor: 'more' });
      break;
    case 'config/read':
      reply({ config: { mcp_servers: mode.startsWith('mcp') ? { fixture: {} } : {} } });
      break;
    case 'thread/start':
      assert.equal(params.cwd, process.cwd());
      assert.equal(params.ephemeral, true);
      assert.equal(params.sandbox, 'read-only');
      assert.equal(params.approvalPolicy, 'never');
      for (const key of ['environments', 'dynamicTools', 'selectedCapabilityRoots']) assert.deepEqual(params[key], []);
      assert.equal(params.developerInstructions, '');
      if (mode.startsWith('mcp')) assert.deepEqual(params.config.mcp_servers.fixture, { enabled: false });
      if (mode === 'tree') {
        const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
        writeFileSync(data('tree'), JSON.stringify({ pid: child.pid, cwd: process.cwd() }));
      }
      reply({ thread: { id: threadId, ephemeral: true }, sandbox: { type: mode === 'unsafe' ? 'workspaceWrite' : 'readOnly' },
        approvalPolicy: mode === 'approval-policy' ? 'on-request' : 'never', instructionSources: ['demo'] });
      break;
    case 'mcpServerStatus/list':
      assert.equal(params.threadId, threadId);
      reply({ data: { 'mcp-off': [{ name: 'fixture', tools: {} }], 'mcp-tool': [{ name: 'fixture', tools: { read: {} } }], 'mcp-other': [{ name: 'stranger', tools: {} }] }[mode] ?? [] });
      break;
    case 'turn/start':
      turn++;
      if (mode === 'hold') await new Promise(r => setTimeout(r, 50));
      reply({ turn: { id: turnId() } });
      if (mode === 'split') {
        const buf = Buffer.from(JSON.stringify({ method: 'item/agentMessage/delta', params: { threadId, turnId: turnId(), itemId: 'a', delta: 'é' } }) + '\n');
        const cut = buf.indexOf('é') + 1;
        process.stdout.write(buf.subarray(0, cut));
        await new Promise(r => setTimeout(r, 20));
        process.stdout.write(buf.subarray(cut));
        finish('completed');
      } else answer();
      break;
    case 'turn/interrupt':
      assert.equal(params.turnId, turnId());
      reply({});
      used(turn * 2 - 2); // the real CLI repeats the total from before the stopped turn
      if (mode !== 'ignore-stop') finish('interrupted');
      break;
    default: throw Error('Unexpected request');
  }
}
