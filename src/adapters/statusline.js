import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { safeStat, writePrivateFile, StoreError } from '../server/private-fs.js';

const marker = ' -- --stacktally-command ';
// PowerShell -Command maps a native failure to 1 unless told to return its
// code. In Git Bash LASTEXITCODE is unset, so bare exit keeps node's status.
const forwardExit = '; exit $LASTEXITCODE';
const fail = code => { throw new StoreError(code, code); };
const fingerprint = text => createHash('sha256').update(text).digest('hex');

// Both PowerShell and Git Bash must find this node, without a shim or a
// relative PATH entry selecting another program in Claude's working directory.
function nodeOnPath() {
  for (const entry of (process.env.PATH || '').split(path.delimiter)) {
    if (!entry) continue;
    if (!path.isAbsolute(entry)) return false;
    if (['node', 'node.ps1', 'node.com', 'node.cmd', 'node.bat'].some(name => fs.existsSync(path.join(entry, name)))) return false;
    const exe = path.join(entry, 'node.exe');
    if (fs.existsSync(exe)) {
      return fs.statSync(exe).isFile() && !path.relative(fs.realpathSync.native(exe), fs.realpathSync.native(process.execPath));
    }
  }
  return false;
}

const cli = fileURLToPath(new URL('../../bin/stacktally.js', import.meta.url));
export function wrapperCommand(dir, source, bin = cli) {
  if (/(?:^|[\\/])_npx[\\/]/i.test(bin)) fail('temporary_install');
  function quote(value) {
    if (process.platform !== 'win32') return "'" + value.replaceAll("'", "'\\''") + "'";
    if (/["$\x60%!\u201c-\u201e\x00-\x1f]/.test(value)) fail('invalid_command');
    return '"' + value.replaceAll('\\', '/') + '"';
  }
  if (process.platform === 'win32' && !nodeOnPath()) fail('node_not_on_path');
  const node = process.platform === 'win32' ? 'node' : quote(process.execPath);
  return node + ' ' + quote(bin) + ' usage statusline --source ' + quote(source) + ' --data ' + quote(dir);
}

// Walk the validated JSON's string and container tokens. Keep even the original
// command's escape sequences so uninstall can restore that one token verbatim.
function commandToken(text) {
  const config = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (!config || typeof config !== 'object' || Array.isArray(config)) fail('invalid_config');
  if (!Object.hasOwn(config, 'statusLine')) return { index: text.indexOf('{') + 1, comma: Object.keys(config).length ? ',' : '' };
  if (typeof config.statusLine?.command !== 'string') fail('missing_command');
  const tokens = text.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]]/g);
  let depth = 0, inside = false, found, start, end, fields = 0;
  for (const token of tokens) {
    const value = token[0];
    if (value === '{' || value === '[') depth++;
    else if (value === '}' || value === ']') {
      if (--depth === 1 && inside) {
        end = token.index + 1;
        inside = false;
      }
    } else if (/^\s*:/.test(text.slice(token.index + value.length))) {
      const key = JSON.parse(value);
      if (depth === 1 && key === 'statusLine') {
        if (start !== undefined) fail('invalid_config');
        start = token.index;
        inside = true;
      } else if (inside && depth === 2) {
        fields++;
        if (key !== 'command') continue;
        if (found) fail('invalid_config');
        found = tokens.next().value;
      }
    }
  }
  if (!found || JSON.parse(found[0]) !== config.statusLine.command) fail('invalid_config');
  return { index: found.index, raw: found[0], start, end, generatedShape: fields === 2 && config.statusLine.type === 'command' };
}

const entry = raw => '"statusLine":{"type":"command","command":' + raw + '}';

function removeEntry(text, { start, end, generatedShape }) {
  // Accept reformatting, but never delete fields added after installation.
  if (!generatedShape) fail('config_changed');
  const left = text.slice(0, start), right = text.slice(end);
  if (/^\s*,/.test(right)) return left + right.replace(/^(\s*),/, '$1');
  return left.replace(/,(\s*)$/, '$1') + right;
}

function edit({ configFile, command, dry = false, digest }, action) {
  const stat = safeStat(configFile);
  if (stat ? !stat.isFile() : !safeStat(path.dirname(configFile))?.isDirectory()) fail('invalid_config');
  const text = stat ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(configFile)) : '{}';
  const token = commandToken(text), before = token.raw ? JSON.parse(token.raw) : null;
  const split = before?.lastIndexOf(marker) ?? -1;
  if (action === 'preview') action = split < 0 ? 'install' : 'remove';
  let replacement, next;
  if (action === 'remove') {
    if (split < 0) fail('missing_wrapper');
    const payload = before.slice(split + marker.length);
    const encoded = payload.endsWith(forwardExit) ? payload.slice(0, -forwardExit.length) : payload;
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) fail('invalid_config');
    replacement = Buffer.from(encoded, 'base64url').toString();
    if (replacement === 'null') next = removeEntry(text, token);
    else if (!/^"(?:\\.|[^"\\])*"$/.test(replacement) || typeof JSON.parse(replacement) !== 'string') fail('invalid_config');
  } else {
    if (typeof command === 'function') command = command();
    if (split >= 0 || !command) fail('invalid_command');
    const encoded = Buffer.from(token.raw ?? 'null').toString('base64url');
    replacement = JSON.stringify(command + marker + encoded + (process.platform === 'win32' ? forwardExit : ''));
    if (before === null) next = text.slice(0, token.index) + entry(replacement) + token.comma + text.slice(token.index);
  }
  const after = JSON.parse(replacement);
  next ??= text.slice(0, token.index) + replacement + text.slice(token.index + token.raw.length);
  const key = fingerprint(configFile + '\0' + (stat ? text : '') + '\0' + next);
  if (dry) return { action, before, after, digest: key };
  if (!digest) fail('need_preview');
  if (digest !== key) fail('config_changed');
  if (stat) {
    writePrivateFile(configFile + '.stacktally-' + randomUUID(), text, { exclusive: true });
  }
  // Claude Code takes no lock, and preparing a private file can take a while. Look again right before the swap, so a save made meanwhile stays.
  const same = () => { if (fs.readFileSync(configFile, 'utf8') !== text) fail('config_changed'); };
  writePrivateFile(configFile, next, stat ? { before: same } : { exclusive: true });
  return { action, before, after };
}

export const installStatusLine = options => edit(options, 'install');
export const removeStatusLine = options => edit(options, 'remove');
export const previewStatusLine = options => edit({ ...options, dry: true }, 'preview');
