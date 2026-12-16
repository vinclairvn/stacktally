import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeChat } from './fixtures/fake-chat.js';
import { chatContract } from './fixtures/chat-contract.js';

test('the fake chat adapter keeps the contract', t => {
  const fake = fakeChat();
  return chatContract(t, { open: fake.openChat, identity: 'a'.repeat(32) });
});

test('a stopped turn and a lost program are told apart', async () => {
  const slow = fakeChat({ gap: 20, answer: ['a', 'b', 'c', 'd'] });
  const { session } = await slow.openChat({ expectedIdentity: 'a'.repeat(32) });
  const turn = session.send({ text: 'x', model: 'model-a', onText: () => session.stop() });
  assert.equal((await turn).status, 'interrupted');
  const lost = fakeChat({ loseAfter: 1 });
  const second = (await lost.openChat({ expectedIdentity: 'a'.repeat(32) })).session;
  assert.equal((await second.send({ text: 'x', model: 'model-a', onText() {} })).status, 'lost');
});
