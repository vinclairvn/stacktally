// The contract between the chat service and a chat adapter, as a working fake. A real adapter exports the same openChat().
//
// openChat({ home, expectedIdentity, tool, signal, instructions, timeout })
//   -> { ok: false, code }                       codes: not_installed unsupported_version unavailable logged_out not_subscription
//                                                identity_changed identity_unknown blocked unsafe malformed timeout cancelled
//   -> { ok: true, session }                     the login was checked against expectedIdentity before anything else
// session.models          [{ id, name, isDefault }] exactly what the provider lists for this login
// session.reading         a usage reading, the shape codex.collect() returns
// session.instructionFiles how many instruction files of the user the tool adds by itself
// session.pid             the program's process number
// session.send({ text, model, onText })
//   -> { status, code, turnId, tokens }          status: completed interrupted failed lost (the program ended) refused (nothing was sent)
//                                                tokens: this turn only, { input, cached, output, reasoning, total } or null; cached is inside input,
//                                                reasoning is inside output. One send at a time; a second one gives { status: 'refused', code: 'busy' }.
// session.stop()          asks the program to end the running turn; send() settles with the final status
// session.read()          -> { ok, reading } | { ok: false, code }, without starting a turn
// session.close()         ends the program and everything it started; safe to call twice
// session.closed          a promise that settles when the program is gone
export function fakeChat({ identity = 'a'.repeat(32), allowed = true, percent = 40, answer = ['Hel', 'lo'], gap = 0, refuse = null, loseAfter = null } = {}) {
  const log = { opened: 0, closed: 0, sent: [], stops: 0, reads: 0 };
  const control = { identity, percent, allowed };
  const reading = () => ({ v: 1, kind: 'usage', adapter: 'codex', identity: control.identity, observedAt: new Date().toISOString(),
    windows: [{ key: 'week', unit: 'percent', value: control.percent, minutes: 10080, resetsAt: new Date(Date.now() + 3 * 864e5).toISOString() }], allowed: control.allowed });
  async function openChat({ expectedIdentity }) {
    if (refuse) return { ok: false, code: refuse };
    if (expectedIdentity !== control.identity) return { ok: false, code: 'identity_changed' };
    if (control.allowed === false) return { ok: false, code: 'blocked' };
    log.opened++;
    let turn = null, gone = false, ended;
    const closed = new Promise(resolve => { ended = resolve; });
    const wait = () => new Promise(resolve => { turn.wake = resolve; setTimeout(resolve, gap); });
    const session = {
      models: [{ id: 'model-a', name: 'Model A', isDefault: true }, { id: 'model-b', name: 'Model B', isDefault: false }],
      reading: reading(), instructionFiles: 0, pid: 4242, closed,
      async send({ text, model, onText }) {
        if (gone) return { status: 'refused', code: 'unavailable', turnId: null, tokens: null };
        if (turn) return { status: 'refused', code: 'busy', turnId: null, tokens: null };
        if (expectedIdentity !== control.identity) return { status: 'refused', code: 'identity_changed', turnId: null, tokens: null };
        turn = {};
        const turnId = 'turn-' + (log.sent.push({ text, model }));
        let n = 0;
        for (const part of answer) {
          await wait();
          if (gone || n === loseAfter) { turn = null; return { status: 'lost', code: 'unavailable', turnId, tokens: null }; }
          if (turn.stopped) break;
          n++;
          onText(part);
        }
        const status = turn.stopped ? 'interrupted' : 'completed';
        turn = null;
        return { status, code: null, turnId, tokens: { input: 100, cached: 60, output: 10, reasoning: 4, total: 110 } };
      },
      async stop() { log.stops++; if (turn) { turn.stopped = true; turn.wake?.(); } },
      async read() { log.reads++; return { ok: true, reading: reading() }; },
      async close() { if (gone) return; gone = true; log.closed++; turn?.wake?.(); ended(); },
    };
    return { ok: true, session };
  }
  return { openChat, log, control };
}
