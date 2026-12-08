// The release guard: file scan, --private, and --history on a tiny temp repository. Output never carries the matched text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'check-clean.js');
const git = (cwd, ...args) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
function guard(...args) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { ...process.env, STACKTALLY_LANG: '', STACKTALLY_PRIVATE_DATA: '' } });
  // Keep assertion diagnostics safe even if the guard itself regresses.
  const output = r.stdout + r.stderr;
  const leaked = /someone\.private|leaky-value-123|x{10}/.test(output) || args.includes('--private') && output.includes('9876');
  assert.ok(!leaked, 'fixture identifier exposed');
  return r;
}
// built at run time so this file does not look like a leaked key itself
const FAKE_KEY = 'sk-' + 'ant-' + 'x'.repeat(30);

function temp(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function repo(t) {
  const dir = temp(t, 'stacktally-cc-');
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'fine\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'first');
  return dir;
}

test('a secret that was committed and later deleted: clean tree, but --history finds it by location only', (t) => {
  const dir = repo(t);
  fs.writeFileSync(path.join(dir, 'config.txt'), 'ok\nkey=' + FAKE_KEY + '\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'oops');
  const bad = git(dir, 'rev-parse', '--short=10', 'HEAD').trim();
  git(dir, 'rm', '-q', 'config.txt'); git(dir, 'commit', '-q', '-m', 'remove it');
  let r = guard('--repo', dir);
  assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /clean/);
  r = guard('--repo', dir, '--history');
  assert.equal(r.status, 1); assert.match(r.stdout, new RegExp(bad + ':config\\.txt:2'));
  assert.doesNotMatch(r.stdout + r.stderr, /x{10}/, 'the matched text is never printed');
  assert.match(r.stdout, /3 commits/);
});

test('--history on a clean repository exits 0; a bad commit message is found', (t) => {
  const dir = repo(t);
  assert.equal(guard('--repo', dir, '--history').status, 0);
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'token ' + FAKE_KEY);
  const r = guard('--repo', dir, '--history');
  assert.equal(r.status, 1); assert.match(r.stdout, /\(commit message\):1/);
  assert.doesNotMatch(r.stdout, /x{10}/);
});

test('--private reads identifiers from stacktally.json (or the old acc.json) and --history applies them to old versions', (t) => {
  const dir = repo(t), data = temp(t, 'stacktally-cc-data-');
  fs.mkdirSync(path.join(data, 'data'));
  fs.writeFileSync(path.join(data, 'data', 'acc.json'), JSON.stringify({ emails: [{ address: 'someone.private@example.org' }], paymentMethods: [{ last4: '9876' }] }));
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'mail someone.private@example.org\ncard ending 9876\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'notes');
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'clean now\n'); git(dir, 'commit', '-q', '-am', 'scrub');
  let r = guard('--repo', dir, '--private', data);
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /private words/);
  r = guard('--repo', dir, '--private', data, '--history');
  assert.equal(r.status, 1); assert.match(r.stdout, /notes\.txt:1/); assert.match(r.stdout, /notes\.txt:2/);
  assert.doesNotMatch(r.stdout, /someone\.private|9876/);
  fs.renameSync(path.join(data, 'data', 'acc.json'), path.join(data, 'data', 'stacktally.json'));
  assert.equal(guard('--repo', dir, '--private', data, '--history').status, 1);
  assert.equal(guard('--repo', dir, '--private', path.join(data, 'missing')).status, 2);
});

test('a private word in a file name is redacted in the normal and the --history report', (t) => {
  const dir = repo(t), data = temp(t, 'stacktally-cc-data-');
  fs.mkdirSync(path.join(data, 'data'));
  fs.writeFileSync(path.join(data, 'data', 'stacktally.json'), JSON.stringify({ emails: [{ address: 'someone.private@example.org' }] }));
  fs.writeFileSync(path.join(dir, 'someone.private-notes.txt'), 'mail someone.private@example.org\n');
  git(dir, 'add', '.'); git(dir, 'commit', '-q', '-m', 'notes');
  let r = guard('--repo', dir, '--private', data);
  assert.equal(r.status, 1); assert.match(r.stdout, /\[redacted\]-notes\.txt:1/); assert.doesNotMatch(r.stdout + r.stderr, /someone\.private/);
  r = guard('--repo', dir, '--private', data, '--history');
  assert.equal(r.status, 1); assert.match(r.stdout, /:\[redacted\]-notes\.txt:1/); assert.doesNotMatch(r.stdout + r.stderr, /someone\.private/);
});

test('a private data file that is not valid JSON gives a fixed message that does not echo its content', (t) => {
  const dir = repo(t), data = temp(t, 'stacktally-cc-data-');
  fs.mkdirSync(path.join(data, 'data'));
  fs.writeFileSync(path.join(data, 'data', 'stacktally.json'), '{ "emails": [ "leaky-value-123" oops');
  const r = guard('--repo', dir, '--private', data);
  assert.equal(r.status, 2); assert.match(r.stderr, /not valid JSON/); assert.doesNotMatch(r.stdout + r.stderr, /leaky-value-123|position|Unexpected/);
});
