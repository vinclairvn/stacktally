// The domain hint: "no project attached" only says something once the user has made a project.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';

globalThis.core = core;
globalThis.document = { getElementById: () => ({ addEventListener() {} }), addEventListener() {}, documentElement: { dataset: {} }, querySelector: () => null };
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { S } = await import('../ui/state.js');
const { hintText } = await import('../ui/lib/records.js');
const { t } = await import('../ui/lib/i18n.js');

test('no_website: without projects the sentence drops the project part', () => {
  S.db = core.emptyDb(); S._ix = null;
  assert.equal(hintText({ kind: 'no_website' }), t('hint.no_website_only'));
  S.db = { ...core.emptyDb(), projects: [{ id: 'proj_a', name: 'A', status: 'active' }] }; S._ix = null;
  assert.equal(hintText({ kind: 'no_website' }), t('hint.no_website'));
  assert.notEqual(t('hint.no_website_only'), t('hint.no_website'));
});

test('AI quota card: the line under the name says which AI and which plan', async () => {
  const { aiLabel } = await import('../ui/lib/rail.js');
  S.db = { ...core.emptyDb(), providers: [{ id: 'prov_x', name: 'Mistral (Le Chat)' }] }; S._ix = null;
  assert.equal(aiLabel({ a: { platform: 'chatgpt' }, tier: 'Plus' }), 'ChatGPT · Plus');
  assert.equal(aiLabel({ a: { platform: 'claude' }, tier: '' }), 'Claude', 'no plan: the AI alone');
  assert.equal(aiLabel({ a: { providerId: 'prov_x' }, tier: 'Pro' }), 'Mistral · Pro', 'other AI: the provider name without its brackets');
  assert.equal(aiLabel({ a: {}, tier: '' }), '');
});
