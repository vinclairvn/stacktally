// Release gate: the tagged commit passed every CI job on this exact SHA.
//   gh api --paginate repos/<owner>/<repo>/actions/workflows/ci.yml/runs?head_sha=<sha> \
//     --jq '.workflow_runs[] | {id, status, conclusion, suite: .check_suite_id}' > runs.jsonl
//   gh api --paginate repos/<owner>/<repo>/commits/<sha>/check-runs?filter=all \
//     --jq '.check_runs[] | {id, name, status, conclusion, app: .app.slug, suite: .check_suite.id}' |
//     node scripts/release-ci.js --runs runs.jsonl
// Reads one check run per line (JSON) on stdin. The required job names come from .github/workflows/ci.yml
// (its job name template and OS matrix), so CI and the gate cannot drift apart. The newest ci.yml workflow run on the
// SHA decides: it must be completed with success, and so must the newest run of each required job in its check suite
// (a rerun of a job counts when it is the newest). An older successful run never stands in for a newer one that is
// still queued or failed. Anything missing, pending or failed exits 1.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function requiredChecks(ciYaml) {
  const name = /^\s+name:\s*(.*\$\{\{\s*matrix\.os\s*\}\}.*)$/m.exec(ciYaml);
  const os = /^\s+os:\s*\[([^\]]+)\]\s*$/m.exec(ciYaml);
  if (!name || !os) throw new Error('ci.yml: job name template or OS matrix not found');
  const list = os[1].split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) throw new Error('ci.yml: empty OS matrix');
  return list.map((o) => name[1].trim().replace(/\$\{\{\s*matrix\.os\s*\}\}/, o));
}

// workflows: [{ id, status, conclusion, suite }] (ci.yml runs on the SHA). Returns the newest, or null.
export function latestRun(workflows) {
  const list = workflows.filter((w) => w && Number.isSafeInteger(Number(w.id)));
  return list.length ? list.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a)) : null;
}

// runs: [{ id, name, status, conclusion, app, suite }]; workflow: latestRun(...). Returns the problems; empty means pass.
export function checkRuns(runs, required, workflow) {
  if (!workflow || workflow.suite == null) return ['no ci.yml workflow run on this commit'];
  if (workflow.status !== 'completed' || workflow.conclusion !== 'success') {
    return ['ci.yml run ' + workflow.id + ': ' + (workflow.status !== 'completed' ? workflow.status : workflow.conclusion)];
  }
  const problems = [];
  for (const name of required) {
    const mine = runs.filter((r) => r && r.name === name && r.app === 'github-actions' && String(r.suite) === String(workflow.suite));
    if (!mine.length) { problems.push(name + ': no run on this commit'); continue; }
    const last = mine.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a));
    if (last.status !== 'completed' || last.conclusion !== 'success') problems.push(name + ': ' + (last.status !== 'completed' ? last.status : last.conclusion));
  }
  return problems;
}

export function parseLines(text) {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => JSON.parse(l));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const required = requiredChecks(fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'));
  const i = process.argv.indexOf('--runs');
  let runs, workflows;
  try {
    if (i < 0 || !process.argv[i + 1]) throw new Error();
    runs = parseLines(fs.readFileSync(0, 'utf8'));
    workflows = parseLines(fs.readFileSync(process.argv[i + 1], 'utf8'));
  } catch { console.error('release-ci: could not read the check runs or the ci.yml runs'); process.exit(1); }
  const problems = checkRuns(runs, required, latestRun(workflows));
  if (problems.length) {
    console.error('release-ci: CI has not passed on this commit:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  console.log('release-ci: passed on this commit: ' + required.join(', '));
}
