import { finished } from 'node:stream/promises';
import { detect as probe, runCommand } from './run.js';

export const id = 'claude-code';
export const capabilities = {
  mode: 'push', identity: false, network: false,
  writes: 'The collector writes no usage files. Your existing status line command may write its own files.',
};
export const detect = opts => probe('claude', [2, 1, 337], opts);

const limit = 256 * 1024, drainTime = 1000;
const malformed = { ok: false, code: 'malformed' };
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);

export function collect({ input } = {}) {
  try {
    if (typeof input !== 'string' && !Buffer.isBuffer(input)) return malformed;
    if (Buffer.byteLength(input) > limit) return { ok: false, code: 'too_large' };
    const payload = JSON.parse(input.toString());
    if (!object(payload)) return malformed;
    const limits = payload.rate_limits;
    if (limits == null) return { ok: false, code: 'unavailable' };
    if (!object(limits)) return malformed;
    const windows = [];
    for (const [field, key, minutes] of [['five_hour', '5h', 300], ['seven_day', 'week', 10080]]) {
      const w = limits[field];
      if (w == null) continue;
      const { used_percentage: used, resets_at: reset = null } = w;
      if (!Number.isFinite(used) || used < 0) return malformed;
      const value = Math.min(used, 100); // over the limit reads as used up
      if (reset !== null && !Number.isSafeInteger(reset)) return malformed;
      windows.push({ key, unit: 'percent', value, minutes,
        resetsAt: reset === null ? null : new Date(reset * 1000).toISOString() });
    }
    if (!windows.length) return { ok: false, code: 'unavailable' };
    return { ok: true, reading: { v: 1, kind: 'usage', adapter: id, identity: null,
      observedAt: new Date().toISOString(), windows, allowed: null }, display: {} };
  } catch { return malformed; }
}

export async function runStatusLine({ input, command, onReading }) {
  // Pipe the entire byte stream with backpressure. Retain only a bounded
  // candidate for the collector, including when there is no prior command.
  if (input?.pipe) {
    const stream = input, bytes = Buffer.alloc(limit);
    let size = 0;
    const drained = finished(stream).catch(() => { size = Infinity; });
    stream.on('data', chunk => {
      if (size + chunk.length <= limit) chunk.copy(bytes, size);
      size += chunk.length;
    });
    const result = await runCommand(command, stream);
    stream.resume(); // the command may have exited without reading stdin
    // The command is done. Whoever left stdin open does not hold its output back; that reading is dropped.
    let late;
    await Promise.race([drained, new Promise(resolve => { late = setTimeout(() => { size = Infinity; resolve(); }, drainTime); })]);
    clearTimeout(late);
    if (size === Infinity) stream.destroy();
    input = size <= limit ? bytes.subarray(0, size) : null;
    return output(result, input, onReading);
  }
  return output(await runCommand(command, input), input, onReading);
}

function output(result, input, onReading) {
  // Return control to the output writer before running even a synchronous hook.
  setImmediate(() => {
    const parsed = collect({ input });
    if (parsed.ok) Promise.resolve().then(() => onReading(parsed.reading)).catch(() => {});
  });
  if (!result.ok) return { stdout: Buffer.alloc(0), exitCode: 1 };
  return { stdout: result.stdout, exitCode: result.exitCode };
}

export default { id, capabilities, detect, collect };
