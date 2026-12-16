import assert from 'node:assert/strict';

// What every chat adapter must do, run against the fake and against the real adapter with a fake program behind it.
// open({ expectedIdentity }) returns openChat()'s result for an adapter whose login is `identity` and whose answer is 'Hello'.
export async function chatContract(t, { open, identity }) {
  await t.test('another login is refused before anything is sent', async () => {
    assert.deepEqual(await open({ expectedIdentity: 'f'.repeat(32) }), { ok: false, code: 'identity_changed' });
  });
  await t.test('two turns share one conversation and each reports its own tokens', async () => {
    const opened = await open({ expectedIdentity: identity });
    assert.equal(opened.ok, true);
    const { session } = opened;
    try {
      assert.ok(session.models.length && session.models.every(m => m.id && m.name && typeof m.isDefault === 'boolean'));
      assert.equal(session.reading.identity, identity);
      assert.equal(typeof session.instructionFiles, 'number');
      const turns = [];
      for (const question of ['one', 'two']) {
        const parts = [];
        const result = await session.send({ text: question, model: session.models[0].id, onText: p => parts.push(p) });
        assert.equal(result.status, 'completed');
        assert.equal(parts.join(''), 'Hello'); // the finished message is not added to the streamed text again
        turns.push(result);
      }
      assert.notEqual(turns[0].turnId, turns[1].turnId);
      for (const { tokens } of turns) {
        assert.deepEqual(Object.keys(tokens).sort(), ['cached', 'input', 'output', 'reasoning', 'total']);
        assert.ok(tokens.cached <= tokens.input && tokens.reasoning <= tokens.output);
        assert.equal(tokens.total, tokens.input + tokens.output);
      }
      assert.deepEqual(turns[0].tokens, turns[1].tokens); // per turn, never the running total
      assert.equal((await session.read()).ok, true);
    } finally { await session.close(); }
    await session.close();
    await session.closed;
    assert.equal((await session.send({ text: 'three', model: session.models[0].id, onText() {} })).status, 'refused');
  });
  await t.test('only one turn runs at a time', async () => {
    const { session } = await open({ expectedIdentity: identity });
    try {
      const first = session.send({ text: 'one', model: session.models[0].id, onText() {} });
      const second = await session.send({ text: 'two', model: session.models[0].id, onText() {} });
      assert.deepEqual([second.status, second.code], ['refused', 'busy']);
      assert.equal((await first).status, 'completed');
    } finally { await session.close(); }
  });
}
