import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeZip } from '../scripts/build-release.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const actor = {
  GIT_AUTHOR_NAME: 'Example', GIT_COMMITTER_NAME: 'Example',
  GIT_AUTHOR_EMAIL: 'example@users.noreply.github.com', GIT_COMMITTER_EMAIL: 'example@users.noreply.github.com',
};
const env = { ...process.env, ...actor, STACKTALLY_LANG: 'en', STACKTALLY_PRIVATE_DIR: '', STACKTALLY_PRIVATE_DATA: '',
  GIT_CONFIG_GLOBAL: path.join(os.tmpdir(), 'unused-git-config-' + randomUUID()), GIT_CONFIG_NOSYSTEM: '1' };
function git(cwd, args, extra) {
  const r = spawnSync('git', args, { cwd, env: { ...env, ...extra }, encoding: 'utf8' });
  assert.ok(r.status === 0, 'synthetic Git fixture setup failed');
  return r.stdout.trim();
}
function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-gate-'));
  t.after(() => fs.rmSync(tmp, { force: true, recursive: true }));
  const dir = path.join(tmp, 'repo');
  fs.mkdirSync(dir);
  git(dir, ['init', '-q', '-b', 'main']);
  fs.writeFileSync(path.join(dir, 'hello'), 'hello\n');
  fs.writeFileSync(path.join(dir, '.gitignore'), '*.log\n');
  git(dir, ['add', '.']);
  git(dir, ['commit', '-qm', 'first']);
  const term = 'example-' + randomUUID(), list = path.join(tmp, 'terms');
  fs.writeFileSync(list, term + '\n');
  return { tmp, dir, list, term };
}
function scan(dir, args, extra = {}) {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/check-clean.js'), '--repo', dir, ...args],
    { cwd: dir, env: { ...env, ...extra }, encoding: 'utf8' });
  assert.ifError(r.error);
  return { code: r.status, output: r.stdout + r.stderr };
}
function rejected(r, term, kind) {
  assert.ok(r.code !== null && r.code !== 0, 'expected rejection');
  assert.ok(!r.output.includes(term), 'diagnostics exposed planted value');
  if (kind) assert.ok(r.output.split('\n').some(l => l.startsWith(kind + ' ')), 'missing location kind ' + kind);
}
for (const kind of ['author', 'committer', 'tagger', 'tag message', 'message', 'path', 'ref', 'remote ref', 'deleted content']) {
  test('history rejects a private identifier present only in ' + kind, t => {
    const { dir, list, term } = fixture(t);
    const commit = (msg, extra) => git(dir, ['commit', '--allow-empty', '-qm', msg], extra);
    if (kind === 'author') commit('change', { GIT_AUTHOR_NAME: term });
    if (kind === 'committer') commit('change', { GIT_COMMITTER_EMAIL: term + '@example.test' });
    if (kind === 'tagger') git(dir, ['tag', '-a', 'sample', '-m', 'sample'], { GIT_COMMITTER_NAME: term });
    if (kind === 'tag message') git(dir, ['tag', '-a', 'sample', '-m', term]);
    if (kind === 'message') commit(term);
    if (kind === 'path') {
      fs.copyFileSync(path.join(dir, 'hello'), path.join(dir, term));
      git(dir, ['add', '.']); commit('same blob under another path');
    }
    if (kind === 'ref') git(dir, ['branch', term]);
    if (kind === 'remote ref') git(dir, ['update-ref', 'refs/remotes/example/' + term, 'HEAD']);
    if (kind === 'deleted content') {
      fs.writeFileSync(path.join(dir, 'temporary'), term);
      git(dir, ['add', '.']); commit('add file');
      git(dir, ['rm', 'temporary']); commit('remove file');
    }
    const location = { 'tag message': 'message', 'remote ref': 'ref', 'deleted content': 'content' }[kind] || kind;
    const r = scan(dir, ['--history', '--release', '--private-list', list]);
    rejected(r, term, location);
    if (['path', 'ref', 'remote ref'].includes(kind)) assert.ok(r.output.includes('[redacted]'));
  });
}
test('release reports scope and fails closed on incomplete inputs', t => {
  const { tmp, dir } = fixture(t);
  const ok = scan(dir, ['--history', '--release']);
  assert.equal(ok.code, 0);
  assert.match(ok.output, /1 refs, 1 commits, 2 unique blobs, 2 paths, 0 annotated tags/);
  assert.match(ok.output, /private identifiers: not checked/);
  const shallow = path.join(tmp, 'shallow');
  git(dir, ['clone', '-q', '--depth', '1', pathToFileURL(dir).href, shallow]);
  assert.match(scan(shallow, ['--release']).output, /shallow repository/);
  assert.notEqual(scan(shallow, ['--history', '--release']).code, 0);
  for (const flags of [['--require-private'], ['--unknown'], ['--private-list'], ['--history', '--refs', 'refs/heads/missing']]) {
    assert.notEqual(scan(dir, ['--release', ...flags]).code, 0);
  }
  fs.unlinkSync(path.join(dir, 'hello'));
  assert.notEqual(scan(dir, ['--release']).code, 0);
  const id = git(dir, ['rev-parse', 'HEAD:hello']);
  fs.renameSync(path.join(dir, '.git/objects', id.slice(0, 2), id.slice(2)), path.join(tmp, 'hidden-object'));
  assert.notEqual(scan(dir, ['--release', '--history']).code, 0);
});
test('binary release exclusions require an approved hash for that path', t => {
  const { dir } = fixture(t), data = Buffer.from([0, 1, 2]);
  fs.writeFileSync(path.join(dir, 'pic.png'), data);
  assert.notEqual(scan(dir, ['--release']).code, 0);
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts/binary-allowlist.json'), JSON.stringify({ 'pic.png': [createHash('sha256').update(data).digest('hex')] }));
  assert.equal(scan(dir, ['--release']).code, 0);
  fs.appendFileSync(path.join(dir, 'pic.png'), 'changed');
  assert.notEqual(scan(dir, ['--release']).code, 0);
});
test('range checks policy per commit and reads effective environment identity', t => {
  const { dir, term } = fixture(t);
  const base = git(dir, ['rev-parse', 'HEAD']);
  assert.equal(scan(dir, ['--identity', '--range', base]).code, 0);
  for (const kind of ['AUTHOR', 'COMMITTER']) {
    rejected(scan(dir, ['--identity'], { ['GIT_' + kind + '_EMAIL']: term + '@example.test' }), term, kind.toLowerCase());
    git(dir, ['commit', '--allow-empty', '-qm', 'next'], { ['GIT_' + kind + '_EMAIL']: term + '@example.test' });
    rejected(scan(dir, ['--identity', '--range', 'HEAD^..HEAD']), term, kind.toLowerCase());
  }
  for (const message of ['Co-authored-by: Example', 'Generated with Example']) {
    git(dir, ['commit', '--allow-empty', '-qm', message]);
    rejected(scan(dir, ['--range', 'HEAD^..HEAD']), term, 'message');
  }
  git(dir, ['commit', '--allow-empty', '-qm', 'last']);
  assert.equal(scan(dir, ['--range', 'HEAD^..HEAD']).code, 0);
  assert.notEqual(scan(dir, ['--range', base + '..HEAD']).code, 0);
});
test('pre-push checks outgoing history, destination ref and local private input', t => {
  const { dir, tmp, term } = fixture(t);
  const id = git(dir, ['rev-parse', 'HEAD']);
  fs.mkdirSync(path.join(tmp, 'data'));
  fs.writeFileSync(path.join(tmp, 'data/stacktally.json'), JSON.stringify({ accounts: [{ handle: term }] }));
  const hook = dest => spawnSync(process.execPath, [path.join(root, 'scripts/pre-push.js')], {
    cwd: dir, env: { ...env, STACKTALLY_PRIVATE_DIR: tmp }, encoding: 'utf8',
    input: ['refs/heads/main', id, 'refs/heads/' + dest, '0'.repeat(id.length)].join(' ') + '\n',
  });
  assert.equal(hook('main').status, 0);
  const bad = hook(term);
  rejected({ code: bad.status, output: bad.stdout + bad.stderr }, term, 'ref');
});

function tar(name, data, type = '0') {
  const h = Buffer.alloc(512);
  h.write(name); h.write(data.length.toString(8).padStart(11, '0'), 124);
  h.fill(32, 148, 156); h.write(type, 156);
  h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148);
  return zlib.gzipSync(Buffer.concat([h, data, Buffer.alloc((512 - data.length % 512) % 512 + 1024)]));
}
test('ZIP, tarball and directory scans reject ignored entries, private data and unsafe structures', t => {
  const { dir, tmp, list, term } = fixture(t);
  const file = path.join(tmp, 'input');
  fs.writeFileSync(file, term);
  const zip = name => makeZip([{ name, file }]);
  const archive = (ext, bytes) => {
    const payload = path.join(tmp, 'payload.' + ext);
    fs.writeFileSync(payload, bytes);
    return scan(dir, ['--release', '--artifact', payload, '--private-list', list]);
  };
  rejected(archive('zip', zip('package/hello')), term, 'content');
  rejected(archive('tgz', tar('package/hello', Buffer.from(term))), term, 'content');
  fs.writeFileSync(file, 'clean');
  rejected(archive('zip', zip('package/' + term)), term, 'path');
  rejected(archive('zip', zip('package/assets/ignored.log')), term, 'path');
  assert.equal(archive('zip', zip('package/hello')).code, 0);
  assert.equal(archive('tgz', tar('package/hello', Buffer.from('clean'))).code, 0);
  const symlink = zip('package/hello');
  symlink.writeUInt32LE(0o120777 * 65536, symlink.indexOf(Buffer.from('504b0102', 'hex')) + 38);
  assert.notEqual(archive('zip', symlink).code, 0);
  const traversal = zip('ok/x');
  for (const i of [traversal.indexOf('ok/x'), traversal.lastIndexOf('ok/x')]) traversal.write('..', i);
  assert.notEqual(archive('zip', traversal).code, 0);
  assert.notEqual(archive('zip', zip('package/hello').subarray(0, -1)).code, 0);
  for (const [name, type] of [['/bad', '0'], ['../bad', '0'], ['package/link', '2']]) {
    assert.notEqual(archive('tgz', tar(name, Buffer.alloc(0), type)).code, 0);
  }
  const folder = path.join(tmp, 'dist');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'release-notes.md'), term);
  rejected(scan(dir, ['--release', '--artifact', folder, '--private-list', list]), term, 'content');
});

const workflows = path.join(root, '.github/workflows');
function allActionsPinned(yaml) {
  for (const line of yaml.split(/\r?\n/)) {
    if (line.trimStart().startsWith('#') || !/(?:^|[\s{,])["']?uses["']?\s*:/.test(line)) continue;
    // Require a standalone scalar so an alias, folded value or expression cannot hide the ref.
    if (!/^\s*(?:-\s+)?["']?uses["']?\s*:\s*(["']?)[\w./-]+@[0-9a-f]{40}\1(?:\s+#.*)?\s*$/.test(line)) return false;
  }
  return true;
}
test('every workflow action uses an immutable commit', () => {
  for (const file of fs.readdirSync(workflows).filter(f => /\.ya?ml$/.test(f))) {
    const yaml = fs.readFileSync(path.join(workflows, file), 'utf8');
    assert.ok(allActionsPinned(yaml), file);
    assert.ok(!allActionsPinned(yaml.replace(/@[0-9a-f]{40}/, '@v4')), 'policy must reject a mutable uses');
  }
});
test('actual publish step checks the sealed file set before invoking a fake publisher', t => {
  const { dir, tmp } = fixture(t);
  const dist = path.join(tmp, 'dist');
  fs.mkdirSync(dist);
  const names = ['stacktally-1.0.0.zip', 'MANIFEST.json', 'release-notes.md'];
  const hash = name => createHash('sha256').update(fs.readFileSync(path.join(dist, name))).digest('hex');
  for (const name of names) fs.writeFileSync(path.join(dist, name), name);
  fs.writeFileSync(path.join(dist, names[0]), makeZip([{ name: 'package/hello', file: path.join(dir, 'hello') }]));
  const sums = path.join(dist, 'SHA256SUMS');
  const sign = () => fs.writeFileSync(sums, names.map(name => hash(name) + '  ' + name + '\n').join(''));
  sign();
  assert.equal(scan(dir, ['--release', '--artifact', dist]).code, 0);
  const checksum = hash('SHA256SUMS');
  const workflow = fs.readFileSync(path.join(workflows, 'release.yml'), 'utf8').replaceAll('\r\n', '\n');
  const step = workflow.split('  publish:\n')[1].split('        run: |\n')[1].replace(/^ {10}/gm, '');
  const bash = process.platform === 'win32' ? path.join(process.env.ProgramFiles, 'Git/bin/bash.exe') : 'bash';
  function publish() {
    const r = spawnSync(bash, ['--noprofile', '--norc', '-s'], { cwd: dist, encoding: 'utf8',
      env: { ...env, GITHUB_REF_NAME: 'v1.0.0', GITHUB_REPOSITORY: 'example/example', EXPECTED_CHECKSUM: checksum },
      input: 'if ! command -v sha256sum >/dev/null; then sha256sum() { shasum -a 256 "$@"; }; fi\n' +
        'gh() { echo FAKE_PUBLISH "$@"; }\n' + step });
    assert.ifError(r.error);
    return r;
  }
  const ok = publish();
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /FAKE_PUBLISH.*--notes-file release-notes\.md/);
  assert.match(ok.stdout, /FAKE_PUBLISH .*MANIFEST.json release-notes.md SHA256SUMS/, "every file named in SHA256SUMS is attached");
  const blocked = () => {
    const r = publish();
    assert.notEqual(r.status, 0);
    assert.doesNotMatch(r.stdout, /FAKE_PUBLISH/);
  };
  fs.writeFileSync(path.join(dist, '.extra'), 'extra'); blocked();
  fs.unlinkSync(path.join(dist, '.extra'));
  fs.appendFileSync(path.join(dist, names[0]), 'post-scan change'); blocked();
  sign(); blocked(); // Modifying the artifact and its checksum list together still fails.
});
