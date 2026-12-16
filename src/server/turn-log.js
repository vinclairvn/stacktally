import path from 'node:path';
import { createHash } from 'node:crypto';
import { paths, readDb, changeSidecar } from './store.js';
import { readPrivateFile, safeStat } from './private-fs.js';

const dayMs = 86400000;
const fields = ['input', 'cached', 'output', 'reasoning', 'total'];
const empty = () => ({ turns: 0, unknown: 0, tokens: { input: 0, cached: 0, output: 0, reasoning: 0, total: 0 } });
const fileFor = dir => path.join(paths(dir).state, 'turns.json');
const dayOf = (dir, ms) => Math.floor((ms + (readDb(dir).db.settings.tzOffsetMin ?? 420) * 60000) / dayMs);

function advance(log, day) {
  if (day <= log.latest) return false;
  log.latest = day;
  log.days = log.days.filter(row => row.day >= day - 89);
  for (const [key, seen] of Object.entries(log.ids)) if (seen < day - 1) delete log.ids[key];
  return true;
}

export function recordTurn(dir, { sourceId, accountId, turnId, at, tokens }) {
  const ms = new Date(at).getTime();
  if (!Number.isFinite(ms) || ![sourceId, accountId, turnId].every(x => typeof x === 'string' && x.length))
    throw new TypeError('invalid');
  if (tokens !== null && !fields.every(k => Number.isSafeInteger(tokens?.[k]) && tokens[k] >= 0)) throw new TypeError('invalid');
  const day = dayOf(dir, ms);
  const id = createHash('sha256').update(JSON.stringify([sourceId, accountId, turnId])).digest('hex');
  changeSidecar(fileFor(dir), { days: [], ids: {} }, log => {
    const advanced = advance(log, day);
    if (day < log.latest - 89 || Object.hasOwn(log.ids, id)) return advanced ? log : undefined;
    log.ids[id] = log.latest;
    let row = log.days.find(row => row.day === day && row.accountId === accountId);
    if (!row) log.days.push(row = { day, accountId, ...empty() });
    row.turns++;
    if (tokens === null) row.unknown++;
    else for (const k of fields) row.tokens[k] += tokens[k];
    return log;
  });
}

export function turnTotals(dir, now = Date.now()) {
  const file = fileFor(dir), totals = Object.create(null);
  if (!safeStat(file)) return totals;
  const today = dayOf(dir, now);
  let log = JSON.parse(readPrivateFile(file));
  if (today > log.latest) changeSidecar(file, { days: [], ids: {} }, current => {
    log = current;
    if (advance(current, today)) return current;
  });
  for (const row of log.days) {
    if (row.day < today - 6 || row.day > today) continue;
    const account = totals[row.accountId] ??= { today: empty(), last7: empty() };
    for (const sum of row.day === today ? [account.today, account.last7] : [account.last7]) {
      sum.turns += row.turns;
      sum.unknown += row.unknown;
      for (const k of fields) sum.tokens[k] += row.tokens[k];
    }
  }
  return totals;
}
