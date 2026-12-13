import { spawn, execFile } from 'node:child_process';
import { constants, accessSync, realpathSync, statSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { StringDecoder } from 'node:string_decoder';

const windows = process.platform === 'win32';
const system = name => path.join(process.env.SystemRoot, 'System32', name);
const execute = promisify(execFile);
const directories = search => (search || '').split(path.delimiter).filter(dir => {
  try { return path.isAbsolute(dir) && path.relative(realpathSync('.'), realpathSync(dir)) !== ''; }
  catch { return false; }
});

export function resolveTool(name, search = process.env.PATH) {
  if (!/^[a-z0-9_-]+$/i.test(name)) return null;
  for (const dir of directories(search)) {
    for (const suffix of windows ? ['.exe', '.cmd'] : ['']) {
      try {
        const file = realpathSync(path.join(dir, name + suffix));
        if (!statSync(file).isFile() || !path.relative(realpathSync('.'), path.dirname(file))) continue;
        accessSync(file, constants.X_OK);
        if (suffix !== '.cmd') return { file, args: [] };
        // Recognize npm's relative JS target. Never interpret batch instructions.
        const shim = readFileSync(file, 'utf8');
        const match = /"%(?:dp0%|~dp0)[\\/]?(node_modules[\\/][\w@./\\-]+\.m?js)"\s+%\*/i.exec(shim);
        if (!match || match[1].includes('..')) return null;
        const script = realpathSync(path.join(path.dirname(file), match[1]));
        if (!statSync(script).isFile() || !path.relative(realpathSync('.'), path.dirname(script))) return null;
        return { file: process.execPath, args: [script] };
      } catch { /* Missing or inaccessible candidate. */ }
    }
  }
  return null;
}

function environment(home) {
  const env = { PATH: directories(process.env.PATH).join(path.delimiter) };
  for (const key of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'SystemRoot', 'TEMP', 'TMP',
    'TMPDIR', 'LANG', 'LC_ALL', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (home) env.CODEX_HOME = home;
  return env;
}

// Ends the program and everything it started, while it is still running. Once a program has exited on its own, Windows keeps only its
// process number, which may already belong to something else, so nothing is looked up or ended by that number afterwards.
async function terminate(child, options) {
  if (!child.pid) return;
  if (!windows) {
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    return;
  }
  if (child.exitCode !== null || child.signalCode !== null) return;
  try { await execute(system('taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], options); } catch { child.kill(); }
}

export async function run(tool, args = [], { input = '', home, timeout = 15000, protocol, passthrough } = {}) {
  if (!tool) return { ok: false, code: 'not_installed' };
  if (!path.isAbsolute(tool.file)) return { ok: false, code: 'unavailable' };
  let cwd;
  try {
    if (!passthrough) cwd = await mkdtemp(path.join(tmpdir(), 'stacktally-run-'));
    const options = passthrough ? { windowsHide: true } : { cwd, env: environment(home), windowsHide: true };
    return await new Promise(resolve => {
      const child = spawn(tool.file, [...tool.args, ...args], {
        ...options, windowsVerbatimArguments: tool.verbatim, detached: !windows, stdio: ['pipe', 'pipe', 'ignore'],
      });
      let done = false;
      const timer = setTimeout(() => fail('timeout'), Math.min(timeout, 15000));
      async function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        child.stdin.end();
        child.stdout.destroy();
        // A status line command may leave its own background refresh running: that is the user's, so only a failed run is ended.
        if (!passthrough || !result.ok) await terminate(child, { windowsHide: true, timeout: 3000 });
        resolve(result);
      }
      const fail = code => finish({ ok: false, code });
      const chunks = [];
      const decoder = new StringDecoder();
      let size = 0;
      let pending = '';
      child.on('error', () => fail('unavailable'));
      child.stdin.on('error', () => {}); // Early exit can close stdin before consuming input.
      child.stdout.on('error', () => fail('unavailable'));
      child.stdout.on('data', chunk => {
        if (done) return;
        size += chunk.length;
        if (size > 1024 * 1024) return fail('too_large');
        if (!protocol) return chunks.push(chunk);
        pending += decoder.write(chunk);
        let end;
        while (!done && (end = pending.indexOf('\n')) >= 0) {
          try {
            const line = pending.slice(0, end);
            pending = pending.slice(end + 1);
            const result = protocol(JSON.parse(line), send);
            if (result) finish(result);
          } catch { fail('malformed'); }
        }
      });
      child.on('close', exitCode => {
        if (protocol) fail(pending ? 'malformed' : 'unavailable');
        else finish({ ok: true, stdout: Buffer.concat(chunks), exitCode });
      });
      function send(message) { child.stdin.write(JSON.stringify(message) + '\n'); }
      if (protocol) protocol(null, send);
      else child.stdin.end(input);
    });
  } catch { return { ok: false, code: 'unavailable' }; }
  finally {
    if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}

// Only the user's own status line is shell syntax, supplied by that user. It keeps the folder and environment it was started with.
export function runCommand(command, input) {
  const tool = windows ? { file: system('cmd.exe'), args: ['/d', '/s', '/c'], verbatim: true }
    : { file: '/bin/sh', args: ['-c'] };
  return run(tool, [windows ? '"' + command + '"' : command], { input, passthrough: true });
}

export async function detect(name, minimum, { tool = resolveTool(name) } = {}) {
  const result = await run(tool, ['--version']);
  const version = result.ok && result.exitCode === 0
    ? result.stdout.toString().match(/\b\d+\.\d+\.\d+\b/)?.[0] ?? null : null;
  const parts = version?.split('.').map(Number);
  const difference = minimum.findIndex((n, i) => parts?.[i] !== n);
  return { installed: !!tool, version, supported: !!parts && (difference < 0 || parts[difference] > minimum[difference]) };
}
