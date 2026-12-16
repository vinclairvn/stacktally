// A "StackTally" icon on the desktop that opens this copy of stacktally with this data folder, so nobody has to find the folder again.
// It passes --background: stacktally runs without a window and is stopped from its own page. Windows: a .lnk to start.cmd, whose window is minimized
// and closes by itself once the browser is open. macOS: a .command file. Linux: a .desktop entry. Made only when the person asks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { defaultDataDir } from './store.js';
import { StoreError } from './private-fs.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const execute = promisify(execFile);
const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
// The paths come in through the environment, never inside the script text, so no folder name can become a command.
const WRITE = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:ST_LNK);$s.TargetPath=$env:ST_TARGET;$s.Arguments=$env:ST_ARGS;" +
  "$s.WorkingDirectory=$env:ST_ROOT;$s.WindowStyle=7;$s.IconLocation=$env:ST_ICON;$s.Description='StackTally';$s.Save()";

// opts (tests): platform, root, desktop, run(program, args, env)
export function shortcutService(dir, { platform = process.platform, root = ROOT, desktop, run = (f, a, env) => execute(f, a, { env: { ...process.env, ...env }, windowsHide: true, timeout: 20000 }) } = {}) {
  const win = platform === 'win32';
  const name = win ? 'StackTally.lnk' : platform === 'darwin' ? 'StackTally.command' : 'stacktally.desktop';
  const launcher = path.join(root, win ? 'start.cmd' : 'start.sh');
  let where = desktop;
  // The desktop can be moved (OneDrive, another drive); Windows knows where it is.
  async function desk() {
    if (where) return where;
    if (win) where = (await run(powershell(), ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetFolderPath('Desktop')"], {})).stdout.trim();
    else where = path.join(os.homedir(), 'Desktop');
    return where;
  }
  // npx runs from a folder that is deleted later; an icon there would open nothing.
  const temporary = () => /(?:^|[\\/])_npx[\\/]/i.test(root) || !fs.existsSync(launcher);
  const own = path.resolve(dir) === path.resolve(defaultDataDir());
  const quote = (p) => '"' + p + '"';
  async function status() {
    if (temporary()) return { can: false, made: false };
    const d = await desk().catch(() => null);
    return { can: !!d, made: !!d && fs.existsSync(path.join(d, name)) };
  }
  async function make() {
    if (temporary()) throw new StoreError('temporary_install', 'temporary_install');
    const d = await desk();
    if (!d || !fs.statSync(d, { throwIfNoEntry: false })?.isDirectory()) throw new StoreError('no_desktop', 'no_desktop');
    const file = path.join(d, name), data = '--background' + (own ? '' : ' --data ' + quote(path.resolve(dir)));
    if (win) await run(powershell(), ['-NoProfile', '-NonInteractive', '-Command', WRITE], { ST_LNK: file, ST_TARGET: launcher, ST_ARGS: data, ST_ROOT: root, ST_ICON: path.join(root, 'assets', 'brand', 'stacktally.ico') });
    else if (platform === 'darwin') fs.writeFileSync(file, '#!/bin/sh\nexec ' + quote(launcher) + ' ' + data + '\n', { mode: 0o755 });
    else fs.writeFileSync(file, '[Desktop Entry]\nType=Application\nName=StackTally\nExec=' + quote(launcher) + ' ' + data + '\nIcon=' + path.join(root, 'assets', 'brand', 'icon-512.png') + '\nTerminal=true\n', { mode: 0o755 });
    return { made: true, file };
  }
  return { status, make };
}
