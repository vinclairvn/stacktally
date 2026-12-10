// The release gate publishes only a commit that passed every CI job on that exact SHA.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requiredChecks, checkRuns } from '../scripts/release-ci.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const required = requiredChecks(read('.github/workflows/ci.yml'));
const ok = (name, id = 1) => ({ id, name, status: 'completed', conclusion: 'success', app: 'github-actions', suite: 7 });
const suites = new Set(['7']);

test('required checks come from the CI job name and OS matrix', () => {
  assert.deepEqual(required, ['Node 22 on ubuntu-latest', 'Node 22 on windows-latest', 'Node 22 on macos-latest']);
  assert.throws(() => requiredChecks('jobs:\n  test:\n    runs-on: ubuntu-latest\n'), /not found/);
});

test('the gate fails closed on a missing, pending, failed or foreign run and uses the newest rerun', () => {
  assert.deepEqual(checkRuns(required.map((n) => ok(n)), required, suites), []);
  assert.equal(checkRuns([], required, suites).length, 3);
  assert.equal(checkRuns(required.slice(1).map((n) => ok(n)), required, suites).length, 1);
  const [first] = required, rest = required.slice(1).map((n) => ok(n));
  assert.match(checkRuns([...rest, { ...ok(first), status: 'in_progress', conclusion: null }], required, suites)[0], /in_progress/);
  assert.match(checkRuns([...rest, { ...ok(first), conclusion: 'failure' }], required, suites)[0], /failure/);
  // Another app cannot stand in for the CI job.
  assert.equal(checkRuns([...rest, { ...ok(first), app: 'other-app' }], required, suites).length, 1);
  // A same-named job from another workflow's suite does not count, and no ci.yml suite fails.
  assert.equal(checkRuns([...rest, { ...ok(first), suite: 8 }], required, suites).length, 1);
  assert.deepEqual(checkRuns(required.map((n) => ok(n)), required, new Set()), ['no ci.yml workflow run on this commit']);
  // A rerun counts only when it is the newest run of that job.
  assert.deepEqual(checkRuns([...rest, { ...ok(first, 1), conclusion: 'failure' }, ok(first, 2)], required, suites), []);
  assert.equal(checkRuns([...rest, ok(first, 1), { ...ok(first, 2), conclusion: 'cancelled' }], required, suites).length, 1);
});

test('the command exits 1 on bad input and 0 only when every job passed', () => {
  const script = fileURLToPath(new URL('../scripts/release-ci.js', import.meta.url));
  const run = (input, ids = '7') => spawnSync(process.execPath, [script, '--suites', ids], { input, encoding: 'utf8' }).status;
  assert.equal(run(required.map((n) => JSON.stringify(ok(n))).join('\n')), 0);
  assert.equal(run(''), 1);
  assert.equal(run('not json'), 1);
  assert.equal(run(JSON.stringify(ok(required[0]))), 1);
  assert.equal(run(required.map((n) => JSON.stringify(ok(n))).join('\n'), ''), 1);
  assert.equal(run(required.map((n) => JSON.stringify(ok(n))).join('\n'), '8'), 1);
});

test('the release workflow runs the gate before building, and the main ruleset requires the same checks', () => {
  const release = read('.github/workflows/release.yml');
  const gate = release.indexOf('node scripts/release-ci.js'), build = release.indexOf('node scripts/build-release.js');
  assert.ok(gate > 0 && gate < build);
  assert.match(release, /git merge-base --is-ancestor "\$sha" refs\/remotes\/origin\/main/);
  assert.match(release, /checks: read/);
  const main = JSON.parse(read('.github/rulesets/main.json'));
  const checks = main.rules.find((r) => r.type === 'required_status_checks').parameters.required_status_checks;
  assert.deepEqual(checks.map((c) => c.context), required);
  for (const type of ['deletion', 'non_fast_forward']) assert.ok(main.rules.some((r) => r.type === type));
  const tags = JSON.parse(read('.github/rulesets/release-tags.json'));
  assert.deepEqual(tags.conditions.ref_name.include, ['refs/tags/v*']);
  for (const type of ['creation', 'deletion', 'update']) assert.ok(tags.rules.some((r) => r.type === type));
  // Only the repository admin may create a release tag.
  assert.deepEqual(tags.bypass_actors, [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }]);
  assert.match(release, /actions: read/);
  assert.match(release, /--suites "\$suites"/);
});
