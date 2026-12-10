// Release gate: the tagged commit passed every CI job on this exact SHA.
//   gh api --paginate repos/<owner>/<repo>/commits/<sha>/check-runs?per_page=100 \
//     --jq '.check_runs[] | {id, name, status, conclusion, app: .app.slug, suite: .check_suite.id}' |
//     node scripts/release-ci.js --suites <check suite ids of the ci.yml workflow runs on that SHA, comma separated>
// Reads one check run per line (JSON) on stdin. The required job names come from .github/workflows/ci.yml
// (its job name template and OS matrix), so CI and the gate cannot drift apart. For each name the newest run
// from GitHub Actions in a ci.yml check suite counts: it must be completed with success. A same-named job from another
// workflow does not count. Anything missing, pending or failed, or no ci.yml suite at all, exits 1.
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

// runs: [{ id, name, status, conclusion, app }]. Returns the problems; an empty list means the gate passes.
export function checkRuns(runs, required, suites) {
  const problems = [];
  if (!suites || !suites.size) return ['no ci.yml workflow run on this commit'];
  for (const name of required) {
    const mine = runs.filter((r) => r && r.name === name && r.app === 'github-actions' && suites.has(String(r.suite)));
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
  let runs;
  try { runs = parseLines(fs.readFileSync(0, 'utf8')); }
  catch { console.error('release-ci: could not read the check runs'); process.exit(1); }
  const i = process.argv.indexOf('--suites');
  const suites = new Set((i > 0 ? process.argv[i + 1] || '' : '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)));
  const problems = checkRuns(runs, required, suites);
  if (problems.length) {
    console.error('release-ci: CI has not passed on this commit:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  console.log('release-ci: passed on this commit: ' + required.join(', '));
}
