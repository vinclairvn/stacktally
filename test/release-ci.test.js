// The release gate publishes only a commit whose newest ci.yml run passed every job on that exact SHA.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requiredChecks, checkRuns, latestRun } from '../scripts/release-ci.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const required = requiredChecks(read('.github/workflows/ci.yml'));
const ok = (name, id = 1, suite = 7) => ({ id, name, status: 'completed', conclusion: 'success', app: 'github-actions', suite });
const run = (id, suite, status = 'completed', conclusion = 'success') => ({ id, status, conclusion, suite });
const passed = run(100, 7);

test('required checks come from the CI job name and OS matrix', () => {
  assert.deepEqual(required, ['Node 22 on ubuntu-latest', 'Node 22 on windows-latest', 'Node 22 on macos-latest']);
  assert.throws(() => requiredChecks('jobs:\n  test:\n    runs-on: ubuntu-latest\n'), /not found/);
});

test('the gate fails closed on a missing, pending, failed or foreign job and uses the newest rerun', () => {
  assert.deepEqual(checkRuns(required.map((n) => ok(n)), required, passed), []);
  assert.equal(checkRuns([], required, passed).length, 3);
  assert.equal(checkRuns(required.slice(1).map((n) => ok(n)), required, passed).length, 1);
  const [first] = required, rest = required.slice(1).map((n) => ok(n));
  assert.match(checkRuns([...rest, { ...ok(first), status: 'in_progress', conclusion: null }], required, passed)[0], /in_progress/);
  assert.match(checkRuns([...rest, { ...ok(first), conclusion: 'failure' }], required, passed)[0], /failure/);
  // Another app, or a same-named job in another suite, cannot stand in for the CI job.
  assert.equal(checkRuns([...rest, { ...ok(first), app: 'other-app' }], required, passed).length, 1);
  assert.equal(checkRuns([...rest, ok(first, 1, 8)], required, passed).length, 1);
  // A rerun counts only when it is the newest run of that job.
  assert.deepEqual(checkRuns([...rest, { ...ok(first, 1), conclusion: 'failure' }, ok(first, 2)], required, passed), []);
  assert.equal(checkRuns([...rest, ok(first, 1), { ...ok(first, 2), conclusion: 'cancelled' }], required, passed).length, 1);
  assert.deepEqual(checkRuns(required.map((n) => ok(n)), required, null), ['no ci.yml workflow run on this commit']);
});

test('an older successful ci.yml run does not pass the gate while the newest run is queued or failed', () => {
  const older = required.map((n) => ok(n, 1, 7));
  for (const newest of [run(200, 8, 'queued', null), run(200, 8, 'completed', 'failure')]) {
    const selected = latestRun([passed, newest]);
    assert.equal(selected.id, 200);
    assert.equal(checkRuns(older, required, selected).length, 1);
  }
  // The newest run passed: only its own jobs count.
  const selected = latestRun([passed, run(200, 8)]);
  assert.equal(checkRuns(older, required, selected).length, 3);
  assert.deepEqual(checkRuns([...older, ...required.map((n, i) => ok(n, 10 + i, 8))], required, selected), []);
  assert.equal(latestRun([]), null);
});

test('the command exits 1 on bad input and 0 only when every job passed', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-release-ci-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../scripts/release-ci.js', import.meta.url));
  const runsFile = (rows) => { const f = path.join(tmp, 'runs-' + Math.random().toString(36).slice(2)); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n')); return f; };
  const exec = (input, args) => spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8' }).status;
  const all = required.map((n) => JSON.stringify(ok(n))).join('\n');
  assert.equal(exec(all, ['--runs', runsFile([passed])]), 0);
  assert.equal(exec(all, []), 1);
  assert.equal(exec(all, ['--runs', path.join(tmp, 'missing')]), 1);
  assert.equal(exec(all, ['--runs', runsFile([])]), 1);
  assert.equal(exec(all, ['--runs', runsFile([passed, run(200, 8, 'queued', null)])]), 1);
  assert.equal(exec('not json', ['--runs', runsFile([passed])]), 1);
  assert.equal(exec(JSON.stringify(ok(required[0])), ['--runs', runsFile([passed])]), 1);
});

test('the release workflow runs the gate before building; rulesets require the CI jobs and keep tags immutable', () => {
  const release = read('.github/workflows/release.yml');
  const gate = release.indexOf('node scripts/release-ci.js'), build = release.indexOf('node scripts/build-release.js');
  assert.ok(gate > 0 && gate < build);
  assert.match(release, /git merge-base --is-ancestor "\$sha" refs\/remotes\/origin\/main/);
  assert.match(release, /checks: read/);
  assert.match(release, /actions: read/);
  assert.match(release, /actions\/workflows\/ci\.yml\/runs\?head_sha=\$sha/);
  assert.match(release, /--runs "\$RUNNER_TEMP\/ci-runs\.jsonl"/);
  const main = JSON.parse(read('.github/rulesets/main.json'));
  const checks = main.rules.find((r) => r.type === 'required_status_checks').parameters.required_status_checks;
  assert.deepEqual(checks.map((c) => c.context), required);
  for (const type of ['deletion', 'non_fast_forward']) assert.ok(main.rules.some((r) => r.type === type));
  // A bypass skips every rule in its ruleset, so creation (admin may bypass) and immutability (no one may) are separate.
  const creation = JSON.parse(read('.github/rulesets/release-tag-creation.json'));
  const immutable = JSON.parse(read('.github/rulesets/release-tag-immutability.json'));
  for (const r of [creation, immutable]) {
    assert.equal(r.target, 'tag');
    assert.deepEqual(r.conditions.ref_name.include, ['refs/tags/v*']);
  }
  assert.deepEqual(creation.rules, [{ type: 'creation' }]);
  assert.deepEqual(creation.bypass_actors, [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }]);
  assert.deepEqual(immutable.rules.map((r) => r.type).sort(), ['deletion', 'non_fast_forward', 'update']);
  assert.deepEqual(immutable.bypass_actors, []);
  assert.deepEqual(fs.readdirSync(new URL('../.github/rulesets/', import.meta.url)).sort(),
    ['main.json', 'release-tag-creation.json', 'release-tag-immutability.json']);
});
