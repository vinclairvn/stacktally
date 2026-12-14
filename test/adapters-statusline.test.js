import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { gitBash } from '../src/adapters/run.js';
import { installStatusLine, previewStatusLine, removeStatusLine, wrapperCommand } from '../src/adapters/statusline.js';
import { translator } from '../src/i18n/cli.js';

const windows = process.platform === 'win32';
const bash = windows && gitBash();
const ps = windows && path.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');

function settings(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally line '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }));
  const configFile = path.join(home, 'settings.json');
  const command = wrapperCommand(path.join(home, 'demo workspace'), 'src_demo');
  return { home, configFile, command };
}

function reviewed(opts) {
  return { ...opts, digest: previewStatusLine(opts).digest };
}

function execute(shell, home, command, input) {
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.MSYSTEM;
  if (shell === bash) {
    env.MSYSTEM = 'MINGW64';
    env.CLAUDE_CODE_GIT_BASH_PATH = bash;
  }
  const args = shell === ps ? ['-NoProfile', '-NonInteractive', '-Command', command] : ['-c', command];
  const result = spawnSync(shell, args, { env, input, windowsHide: true, timeout: 30000 });
  assert.ifError(result.error);
  assert.equal(result.stderr.toString(), '');
  return { status: result.status, stdout: result.stdout };
}

for (const [name, shell] of [['Git Bash', bash], ['Windows PowerShell', ps]]) {
  test('installed wrapper in ' + name + ' preserves stdin, UTF-8 output, pipes, home paths and status', {
    skip: shell && fs.existsSync(shell) ? false : name + ' is unavailable on this host',
  }, t => {
    const opts = settings(t), { home, configFile, command } = opts;
    assert.match(command, /^node "/);
    assert.ok(!command.includes('\\'));
    const prefix = 'Hạn mức còn lại • ';
    const input = Buffer.from('{"note":"dữ liệu tiếng Việt"}\n');
    const original = shell === bash
      ? '~/"status line.sh" | cat; exit ${PIPESTATUS[0]}'
      : "$label = Get-Content -Raw -Encoding UTF8 '~/status line.txt'\n" +
        '[Console]::In.ReadToEnd() | ForEach-Object { [Console]::Write($label + $_) }\nexit 7';
    fs.writeFileSync(path.join(home, 'status line.sh'), '#!/bin/bash\nprintf "%s" "' + prefix + '"\ncat\nexit 7\n', { mode: 0o700 });
    fs.writeFileSync(path.join(home, 'status line.txt'), prefix);
    const text = JSON.stringify({ statusLine: { type: 'command', command: original } });
    fs.writeFileSync(configFile, text);
    const installed = installStatusLine(reviewed(opts));
    assert.deepEqual(execute(shell, home, installed.after, input), { status: 7, stdout: Buffer.concat([Buffer.from(prefix), input]) });
    removeStatusLine(reviewed(opts));
    assert.equal(fs.readFileSync(configFile, 'utf8'), text);
    fs.unlinkSync(configFile);
    assert.deepEqual(execute(shell, home, installStatusLine(reviewed(opts)).after, input), { status: 0, stdout: Buffer.alloc(0) });
    removeStatusLine(reviewed(opts));
    assert.equal(fs.readFileSync(configFile, 'utf8'), '{}');
  });
}

test('add and remove just the missing entry, including BOM, CRLF, LF and empty objects', t => {
  const opts = settings(t), { configFile } = opts;
  for (const text of ['{}', ' { \r\n } ', '\uFEFF{\r\n "x": [1, {"statusLine":true}]\r\n}\r\n',
    '{\n "x" : "a\\u0041", "y": 12.00\n}\n', '{"statusLine":{"command":""}}']) {
    fs.writeFileSync(configFile, text);
    const before = text.includes('"command"') ? '' : null;
    const { digest, ...preview } = previewStatusLine(opts);
    assert.equal(preview.before, before);
    assert.deepEqual(installStatusLine({ ...opts, digest }), preview);
    const config = JSON.parse(fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, ''));
    assert.equal(config.statusLine.command, preview.after);
    if (before === null) assert.equal(config.statusLine.type, 'command');
    assert.equal(removeStatusLine(reviewed(opts)).after, before);
    assert.deepEqual(fs.readFileSync(configFile), Buffer.from(text));
  }
});

test('settings saved by another program just before the swap are kept', t => {
  const opts = settings(t), text = JSON.stringify({ statusLine: { command: 'echo mine' } }), theirs = JSON.stringify({ theme: 'dark' });
  fs.writeFileSync(opts.configFile, text);
  const ready = reviewed(opts), close = fs.closeSync;
  t.mock.method(fs, 'closeSync', fd => {
    close(fd);
    // the new text is written and closed; only the swap is left
    if (fs.readdirSync(opts.home, { recursive: true }).some(f => /export$|\.tmp$/.test(f) && fs.statSync(path.join(opts.home, f)).size > text.length)) fs.writeFileSync(opts.configFile, theirs);
  });
  assert.throws(() => installStatusLine(ready), { code: 'config_changed' });
  t.mock.restoreAll();
  assert.equal(fs.readFileSync(opts.configFile, 'utf8'), theirs);
});

test('refuse stale creation, invalid entries and removal of user-added fields', t => {
  const opts = settings(t), { configFile } = opts;
  const first = previewStatusLine(opts);
  assert.equal(first.before, null);
  assert.throws(() => installStatusLine(opts), { code: 'need_preview' });
  assert.equal(fs.existsSync(configFile), false);
  fs.writeFileSync(configFile, '{}');
  assert.throws(() => installStatusLine({ ...opts, digest: first.digest }), { code: 'config_changed' });
  for (const text of ['[]', 'null', '{"statusLine":null}', '{"statusLine":{},"statusLine":{"command":"x"}}']) {
    fs.writeFileSync(configFile, text);
    assert.throws(() => previewStatusLine(opts));
    assert.equal(fs.readFileSync(configFile, 'utf8'), text);
  }
  fs.unlinkSync(configFile);
  const installed = installStatusLine(reviewed(opts));
  const removal = reviewed(opts);
  const text = JSON.stringify({ statusLine: { type: 'command', command: installed.after, padding: 5 } });
  fs.writeFileSync(configFile, text);
  assert.throws(() => removeStatusLine(removal), { code: 'config_changed' });
  assert.equal(fs.readFileSync(configFile, 'utf8'), text);
  const added = JSON.stringify({ command: installed.after, type: 'command' }, null, 2);
  fs.writeFileSync(configFile, '{"other": 1.00, "statusLine": ' + added + '}');
  removeStatusLine(reviewed({ configFile, command: () => assert.fail('removal must not resolve Node') }));
  assert.equal(fs.readFileSync(configFile, 'utf8'), '{"other": 1.00 }');
});

test('reject npx cache installations with recovery instructions in both languages', () => {
  for (const bin of ['/cache/_npx/123/bin/stacktally.js', 'C:\\cache\\_NPX\\123\\bin\\stacktally.js']) {
    assert.throws(() => wrapperCommand('demo', 'src_demo', bin), { code: 'temporary_install' });
  }
  for (const lang of ['en', 'vi']) {
    assert.match(translator(lang)('usageError', { code: 'temporary_install' }), /ZIP.*clone.*temporary_install/);
  }
});

test('Windows rejects shell expansion, WSL bash and a missing or different Node', { skip: !windows }, t => {
  const { home } = settings(t);
  assert.equal(gitBash({ SHELL: 'bash.exe', CLAUDE_CODE_GIT_BASH_PATH: path.join(process.env.SystemRoot, 'System32/bash.exe') }), null);
  for (const char of ['$', '"', '!', '\x60', '\n', '\u201d']) {
    assert.throws(() => wrapperCommand(home + char, 'src_demo'), { code: 'invalid_command' });
  }
  const search = process.env.PATH;
  t.after(() => { process.env.PATH = search; });
  process.env.PATH = home;
  assert.throws(() => wrapperCommand(home, 'src_demo'), { code: 'node_not_on_path' });
  fs.writeFileSync(path.join(home, 'node.exe'), '');
  process.env.PATH += path.delimiter + search;
  assert.throws(() => wrapperCommand(home, 'src_demo'), { code: 'node_not_on_path' });
});
