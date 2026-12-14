import { createInterface } from 'node:readline';
import { spawn } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [, , mode, command] = process.argv;
if (command === '--version') {
  console.log('codex-cli 0.177.3');
} else if (mode === 'tree' || mode === 'status') {
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore', detached: mode === 'status' });
  if (mode === 'tree') {
    console.log(child.pid);
  } else {
    console.log(JSON.stringify({ pid: child.pid, cwd: process.cwd(), value: process.env.STACKTALLY_TEST_PRIVATE }));
    child.unref();
  }
} else if (mode === 'count') {
  let size = 0;
  for await (const chunk of process.stdin) size += chunk.length;
  process.stdout.write(String(size));
} else if (mode === 'echo') {
  process.stdin.pipe(process.stdout);
  process.exitCode = 7;
} else if (mode === 'hang') {
  if (process.env.CODEX_HOME) writeFileSync(join(process.env.CODEX_HOME, 'started'), '');
  setTimeout(() => {}, 30000);
} else if (mode === 'huge') {
  process.stdout.write('x'.repeat(2 * 1024 * 1024));
} else if (mode === 'garbage') {
  console.log('broken');
} else {
  assert.equal(command, 'app-server');
  assert.deepEqual(readdirSync('.'), []);
  assert.equal(process.env.STACKTALLY_TEST_PRIVATE, undefined);
  if (mode === 'home') assert.equal(process.env.CODEX_HOME, process.argv[1]);
  const primary = { usedPercent: 22, windowDurationMins: 300, resetsAt: 1 };
  const secondary = { usedPercent: 90, windowDurationMins: 10080 };
  const account = { type: 'chatgpt', planType: 'plus', email: 'fake@example.invalid' };
  const limits = { accountId: 'made-up', rateLimits: { secondary } };
  if (mode === 'multi') {
    limits.ordinaryUsageAllowed = false;
    limits.rateLimitsByLimitId = {
      codex: { primary, secondary },
      extra: { primary: { usedPercent: 0, windowDurationMins: 60 }, secondary: { usedPercent: 5 } },
    };
  }
  if (mode === 'missing') delete limits.accountId;
  if (mode === 'bad') secondary.usedPercent = -1;
  if (mode === 'over') secondary.usedPercent = 104;
  let index = 0;
  for await (const line of createInterface({ input: process.stdin })) {
    const { id, method, params } = JSON.parse(line);
    assert.equal(method, ['initialize', 'initialized', 'account/read', 'account/rateLimits/read', 'account/read'][index++]);
    if (method === 'initialized') continue;
    let result = {};
    if (method === 'initialize') assert.ok(params.clientInfo.name);
    if (method === 'account/read') {
      assert.deepEqual(params, { refreshToken: false });
      result = { account, userId: mode === 'swap' && index === 5 ? 'other' : 'first' };
      if (mode === 'out') result.account = null;
      if (mode === 'key') result.account = { type: 'apiKey' };
    }
    if (method === 'account/rateLimits/read') {
      assert.deepEqual(params, { excludeResetCreditDetails: true });
      console.log(JSON.stringify({ method: 'account/rateLimits/updated', params: {} }));
      result = limits;
    }
    console.log(JSON.stringify({ id, result }));
  }
}
