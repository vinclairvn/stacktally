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
        // Recognize npm's relative target, a script or a native program. Never interpret batch instructions.
        const shim = readFileSync(file, 'utf8');
        const match = /"%(?:dp0%|~dp0)[\\/]?(node_modules[\\/][\w@./\\-]+\.(?:m?js|exe))"\s+%\*/i.exec(shim);
        if (!match || match[1].includes('..')) return null;
        const script = realpathSync(path.join(path.dirname(file), match[1]));
        if (!statSync(script).isFile() || !path.relative(realpathSync('.'), path.dirname(script))) return null;
        return /\.exe$/i.test(script) ? { file: script, args: [] } : { file: process.execPath, args: [script] };
      } catch { /* Missing or inaccessible candidate. */ }
    }
  }
  return null;
}

function environment(home, configDir) {
  const env = { PATH: directories(process.env.PATH).join(path.delimiter) };
  for (const key of ['HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'SystemRoot', 'TEMP', 'TMP',
    'TMPDIR', 'LANG', 'LC_ALL', 'CLAUDE_CONFIG_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (home) env.CODEX_HOME = home;
  if (configDir) env.CLAUDE_CONFIG_DIR = configDir;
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

export async function startProgram(tool, args, { home, configDir, passthrough, signal } = {}) {
  if (!tool) return { ok: false, code: 'not_installed' };
  if (!path.isAbsolute(tool.file)) return { ok: false, code: 'unavailable' };
  let cwd;
  try {
    // macOS reaches its temp folder through a link. Use the real path, the one the program itself sees.
    if (!passthrough) cwd = await mkdtemp(path.join(realpathSync(tmpdir()), 'stacktally-run-'));
    if (signal?.aborted) throw new Error();
    const options = passthrough ? { windowsHide: true } : { cwd, env: environment(home, configDir), windowsHide: true };
    const child = spawn(tool.file, [...tool.args, ...args], {
      ...options, detached: !windows, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const exited = new Promise(resolve => {
      child.once('exit', resolve);
      child.once('error', resolve);
    });
    child.stdin.on('error', () => {}); // Early exit can close the pipe.
    let closing;
    function close(endTree = true) {
      return closing ??= (async () => {
        // Keep stdin open until taskkill has enumerated descendants on Windows.
        if (endTree) await terminate(child, { windowsHide: true, timeout: 3000 });
        child.stdin.destroy();
        child.stdout.destroy();
        await exited;
        if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
      })();
    }
    return { ok: true, child, cwd, close };
  } catch {
    if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 3 });
    return { ok: false, code: signal?.aborted ? 'cancelled' : 'unavailable' };
  }
}

export async function run(tool, args = [], { input = '', home, configDir, timeout = 15000, protocol, passthrough, signal } = {}) {
  const program = await startProgram(tool, args, { home, configDir, passthrough, signal });
  if (!program.ok) return program;
  const { child } = program;
  try {
    return await new Promise(resolve => {
      let done = false, drain;
      const timer = setTimeout(() => fail('timeout'), Math.min(timeout, 15000));
      async function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearTimeout(drain);
        signal?.removeEventListener('abort', abort);
        // A status line command may leave its own background refresh running: that is the user's, so only a failed run is ended.
        await program.close(!passthrough || !result.ok).catch(() => {});
        resolve(result);
      }
      const fail = code => finish({ ok: false, code });
      const abort = () => fail('cancelled');
      signal?.addEventListener('abort', abort, { once: true });
      const chunks = [];
      const decoder = new StringDecoder();
      let size = 0;
      let pending = '';
      child.on('error', () => fail('unavailable'));
      child.stdout.on('error', () => fail('unavailable'));
      child.stdout.on('data', chunk => {
        if (done) return;
        drain?.refresh();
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
      function completed(exitCode) {
        if (protocol) fail(pending ? 'malformed' : 'unavailable');
        else finish({ ok: true, stdout: Buffer.concat(chunks), exitCode });
      }
      child.on('close', completed);
      // A background process can inherit the shell's pipe and delay close
      // long after the shell exits. Allow pending output to drain first.
      if (passthrough) child.on('exit', code => {
        if (!done) drain = setTimeout(() => completed(code), 100);
      });
      function send(message) { child.stdin.write(JSON.stringify(message) + '\n'); }
      if (signal?.aborted) abort();
      else if (protocol) protocol(null, send);
      else if (passthrough && input?.pipe) {
        input.once('error', () => fail('unavailable'));
        input.pipe(child.stdin);
      } else child.stdin.end(input);
    });
  } catch {
    await program.close().catch(() => {});
    return { ok: false, code: 'unavailable' };
  }
}

// The provider's own program signs the person in: it opens the provider's page in their browser, waits for the answer and keeps the token
// in its own folder. Stacktally starts and stops it. Of what it prints, only the sign-in page address is read: the first https link on one of
// the provider's sign-in hosts, handed to onUrl so the app can offer it when no browser tab opened. Nothing else is kept.
export function signInLink(text, hosts) {
  for (const m of String(text).matchAll(/https:\/\/[^\s"'<>]+/g)) {
    try { const u = new URL(m[0]); if (u.protocol === 'https:' && !u.username && !u.password && !u.port && hosts.includes(u.hostname)) return u.href; } catch { /* not a link */ }
  }
  return null;
}
export async function runSignIn(tool, args, { home, configDir, signal, hosts = [], onUrl }) {
  const program = await startProgram(tool, args, { home, configDir, signal });
  if (!program.ok) return false;
  const { child, close } = program;
  let seen = '', found = !onUrl || !hosts.length;
  child.stdout.on('data', chunk => {
    if (found) return;
    seen = (seen + chunk).slice(-16384);
    const url = signInLink(seen.slice(0, seen.lastIndexOf('\n') + 1), hosts);
    if (url) { found = true; seen = ''; onUrl(url); }
  });
  const code = await new Promise(resolve => {
    child.once('exit', resolve);
    child.once('error', () => resolve(null));
    signal.addEventListener('abort', () => resolve(null), { once: true });
    if (signal.aborted || child.exitCode !== null) resolve(child.exitCode);
  });
  await close().catch(() => {});
  return code === 0;
}

// Git's launcher sets EXEPATH to its bin directory. Never search PATH for
// bash.exe: Windows also ships a WSL launcher under that name.
export function gitBash(env = process.env) {
  const candidates = [env.CLAUDE_CODE_GIT_BASH_PATH, env.SHELL];
  if (env.EXEPATH) candidates.push(path.join(env.EXEPATH, 'bash.exe'), path.join(env.EXEPATH, 'bin/bash.exe'));
  for (const root of [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]) {
    if (root) candidates.push(path.join(root, 'Git/bin/bash.exe'));
  }
  for (const candidate of candidates) {
    if (!candidate || !/^[a-z]:[\\/]/i.test(candidate) || !/[\\/]bash(?:\.exe)?$/i.test(candidate)) continue;
    try {
      const file = realpathSync.native(/\.exe$/i.test(candidate) ? candidate : candidate + '.exe');
      if (/[\\/](?:system32|sysnative|syswow64)[\\/]/i.test(file) || !statSync(file).isFile()) continue;
      return file;
    } catch { /* Try the next Git location. */ }
  }
  return null;
}

// Only the user's own status line is shell syntax. Keep its cwd, stdin and environment.
export async function runCommand(command, input) {
  if (command === '') return { ok: true, stdout: Buffer.alloc(0), exitCode: 0 };
  const options = { input, passthrough: true };
  if (!windows) return run({ file: '/bin/sh', args: ['-c'] }, [command], options);
  if (process.env.MSYSTEM) {
    const file = gitBash();
    return run(file && { file, args: ['-c'] }, [command], options);
  }
  // Let native commands inherit the original pipe. Piping $input through
  // PowerShell would transcode it and add line endings.
  const utf8 = '[Console]::InputEncoding = [Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)';
  const invoke = /^\s*"[a-z]:[\\/][^"]+\.exe"\s/i.test(command) ? '& ' + command : command;
  const script = utf8 + '\n' + invoke + '\nif ($?) { exit 0 }\nif ($LASTEXITCODE) { exit $LASTEXITCODE }\nexit 1';
  return run({ file: system('WindowsPowerShell/v1.0/powershell.exe'), args: ['-NoProfile', '-NonInteractive', '-Command'] },
    [script], options);
}

export async function detect(name, minimum, { tool = resolveTool(name), signal, home, timeout } = {}) {
  const result = await run(tool, ['--version'], { signal, home, timeout });
  const version = result.ok && result.exitCode === 0
    ? result.stdout.toString().match(/\b\d+\.\d+\.\d+\b/)?.[0] ?? null : null;
  const parts = version?.split('.').map(Number);
  const difference = minimum.findIndex((n, i) => parts?.[i] !== n);
  return { installed: !!tool, version, supported: !!parts && (difference < 0 || parts[difference] > minimum[difference]) };
}
