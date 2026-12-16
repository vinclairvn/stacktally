// First-run setup: when the wizard opens, the plan templates, the operations it writes, and the Getting started checklist.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { core } from '../src/core/index.js';
import en from '../ui/i18n/en.js';
import vi from '../ui/i18n/vi.js';

globalThis.core = core; // the UI modules read the core from the page
const S = await import('../ui/lib/setup.js');
const T = await import('../ui/lib/templates.js');
const G = S; // the checklist logic lives with the setup logic
const NOW = Date.parse('2026-12-07T10:00:00+07:00');
const tt = (k) => k; // the wizard passes its translator; the ops only carry the text through
const ctx = (db = core.emptyDb()) => ({ db, now: NOW, locale: 'en-US', tz: 420, t: tt });
const secretFree = (ops) => { const bad = []; (function walk(o, p) { if (o && typeof o === 'object') Object.keys(o).forEach((k) => { if (/^(password|passwd|pass|pwd|cvv|cvc|pin|secret|token|apikey|api_key|cookie|recoverycode|cardnumber|pan)$/i.test(k)) bad.push(p + k); walk(o[k], p + k + '.'); }); })(ops, ''); return bad; };

test('the wizard opens on an empty workspace that was never set up, and on nothing else', () => {
  const db = core.emptyDb();
  assert.equal(S.needsSetup(db), true);
  // a setting written before the first record (the language) puts a line in the audit log; that is still empty
  const lang = core.applyOps(db, [{ op: 'setting', key: 'lang', value: 'vi' }], 'ui').db;
  assert.ok(lang.audit.length > 0);
  assert.equal(S.needsSetup(lang), true);
  // set up or skipped
  assert.equal(S.needsSetup(core.applyOps(db, [{ op: 'setting', key: 'onboarded', value: '2026-12-07' }], 'ui').db), false);
  // any record in any collection
  for (const c of core.COLLECTIONS.filter((x) => x !== 'audit')) {
    const d = core.emptyDb(); d[c].push({ id: 'x_1' });
    assert.equal(S.needsSetup(d), false, c + ' holds a record');
  }
  assert.equal(S.needsSetup(null), false);
});

test('the demo workspace and a workspace with data never see the wizard', async () => {
  const { buildDemo } = await import('../src/demo.js');
  const os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stk-setup-'));
  try {
    buildDemo(dir, { lang: 'en' });
    const db = core.migrate(JSON.parse(fs.readFileSync(path.join(dir, 'data', 'stacktally.json'), 'utf8')));
    assert.equal(S.needsSetup(db), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('templates are only offered for the groups that are on, and every one is a valid plan', () => {
  assert.deepEqual(T.templatesFor(['bills', 'domains', 'grp_pets']).map((x) => x.group), ['bills'], 'no templates for domains or a group of your own');
  assert.deepEqual(T.templatesFor([]), []);
  assert.deepEqual(T.templatesFor(['loans', 'apps']).map((x) => x.group), ['loans', 'apps'], 'the order asked for is kept');
  const ids = new Set(), spec = core.SPEC.subscriptions.enums;
  for (const g of Object.keys(T.TEMPLATES)) {
    assert.ok(core.TRACK_GROUPS.includes(g), g + ' is a group of the core');
    for (const x of T.TEMPLATES[g]) {
      assert.ok(!ids.has(x.id), 'unique id ' + x.id); ids.add(x.id);
      assert.ok(/^[a-z0-9-]+$/.test(x.id));
      assert.ok(x.name || x.nameKey, x.id + ' has a name');
      if (x.nameKey) { assert.ok(en[x.nameKey], 'en ' + x.nameKey); assert.ok(vi[x.nameKey], 'vi ' + x.nameKey); }
      assert.ok(spec.category.includes(x.cat), x.id + ' category');
      assert.ok(spec.cycle.includes(x.cycle), x.id + ' cycle');
      assert.equal(core.groupOfPlan({ category: x.cat }), g, x.id + ' lands in its own group');
      assert.ok(x.usd >= 0 && x.days > 0);
    }
  }
});

test('basics: the currency follows the locale, the time zone is minutes from UTC', () => {
  assert.equal(S.currencyForLocale('vi-VN'), 'VND');
  assert.equal(S.currencyForLocale('en-US'), 'USD');
  assert.equal(S.currencyForLocale('en-GB'), 'GBP');
  assert.equal(S.currencyForLocale('de-DE'), 'EUR');
  assert.equal(S.currencyForLocale('ja'), 'JPY');
  assert.equal(S.currencyForLocale('not a locale'), 'USD');
  assert.equal(S.currencyForLocale(''), 'USD');
  assert.equal(S.tzOffsetNow(new Date()), -new Date().getTimezoneOffset() || 0);
  assert.equal(S.offsetLabel(420), 'UTC+07:00');
  assert.equal(S.offsetLabel(-210), 'UTC-03:30');
  assert.ok(S.offsetChoices(345).includes(345) && S.offsetChoices(420).includes(420));
  assert.ok(S.currencyChoices('VND', ['EUR'])[0] === 'VND' && S.currencyChoices('VND').includes('USD'));
  assert.equal(S.samplePrice('USD'), 15.99);
  assert.ok(S.samplePrice('VND') > 1000);
});

function fullDraft() {
  const c = ctx(), d = S.newDraft(c);
  d.currency = 'USD'; d.tz = 420; d.done = { 2: true, 3: true, 4: true, 5: true };
  S.toggleGroup(d, 'bills'); S.toggleGroup(d, 'memberships');
  const pets = S.addCustomGroup(d, 'Pet care');
  for (const id of ['netflix', 'electricity', 'gym']) { const tp = T.findTemplate(id); d.rows.push(S.templateRow(tp, tp.name || id, c, d.currency)); }
  d.rows.push(Object.assign(S.blankRow(pets, c, 'USD', 1), { name: 'Dog food box', amount: '32.5', cycle: 'monthly' }));
  d.cards.push({ id: 'c1', label: 'Everyday Visa', network: 'visa', last4: '4242', expMonth: 9, expYear: 2028 });
  d.rows[0].cardId = 'c1'; d.days = [7, 30]; d.budget = '250';
  return { c, d, pets };
}

test('the setup operations pass validate and carry the source "typed by you in setup", status verified', () => {
  const { c, d, pets } = fullDraft();
  const ops = S.buildSetupOps(d, c), res = core.applyOps(c.db, ops, 'ui'), v = core.validate(res.db);
  assert.deepEqual(v.errors, []);
  const db = res.db;
  assert.equal(db.settings.reportCurrency, 'USD');
  assert.equal(db.settings.tzOffsetMin, 420);
  assert.deepEqual(db.settings.tracking.groups, ['apps', 'bills', 'memberships', pets]);
  assert.deepEqual(db.settings.tracking.custom, [{ id: pets, name: 'Pet care' }]);
  assert.deepEqual(db.settings.alertDays, [7, 30]);
  assert.deepEqual(db.settings.budgets, [{ id: 'b_scope_personal', scope: 'scope', key: 'personal', monthly: 250, currency: 'USD' }]);
  assert.equal(db.settings.onboarded, '2026-12-07');
  assert.equal(db.subscriptions.length, 4);
  const net = db.subscriptions.find((s) => s.name === 'Netflix'), elec = db.subscriptions.find((s) => s.name === 'electricity'), dog = db.subscriptions.find((s) => s.name === 'Dog food box');
  assert.equal(net._meta.status, 'verified');
  assert.deepEqual(net._meta.sources, ['ev_setup']);
  assert.equal(net._meta.fields.price.status, 'unverified');
  assert.equal(net._meta.fields.nextRenewalAt.status, 'unverified');
  assert.equal(dog._meta.fields.price.status, 'verified');
  assert.equal(net.nextRenewalAt, '2027-01-03', 'a template date is counted from today');
  assert.equal(net.paymentMethodId, db.paymentMethods[0].id);
  assert.equal(elec.priceVaries, true);
  assert.equal(dog.groupId, pets);
  assert.equal(core.groupOfPlan(dog), pets);
  assert.deepEqual(db.evidence.map((e) => [e.id, e.type]), [['ev_setup', 'manual']]);
  const pm = db.paymentMethods[0];
  assert.deepEqual([pm.label, pm.network, pm.last4, pm.expMonth, pm.expYear], ['Everyday Visa', 'visa', '4242', 9, 2028]);
  assert.deepEqual(secretFree(ops), [], 'no field named like a secret');
  assert.equal(ops.filter((o) => o.op === 'upsert').every((o) => o.c === 'evidence' || o.status === 'verified'), true);
  assert.equal(db.evidence[0].ref, 'setup.ev_ref', 'the source says the person typed it');
  assert.deepEqual(core.verificationQueue(db, NOW).map((x) => x.rec.id), db.subscriptions.map(s => s.id));
  // the wizard is over: nothing sets it up again
  assert.equal(S.needsSetup(db), false);
  // every record the plans point to is there
  assert.ok(db.providers.some((p) => p.id === net.providerId));
});

test('a skipped step writes nothing; a second run adds records and never overwrites one', () => {
  const c = ctx(), d = S.newDraft(c);
  d.rows.push(S.templateRow(T.findTemplate('spotify'), 'Spotify', c, 'USD'));
  const ops = S.buildSetupOps(d, c);
  assert.deepEqual(ops.map((o) => o.op === 'setting' ? o.key : o.c), ['onboarded'], 'nothing from steps that were not continued, and no source record without a record');
  const { c: c2, d: d2 } = fullDraft();
  const first = core.applyOps(c2.db, S.buildSetupOps(d2, c2), 'ui').db;
  const again = core.applyOps(first, S.buildSetupOps(d2, ctx(first)), 'ui').db;
  assert.equal(again.subscriptions.length, 8);
  assert.equal(new Set(again.subscriptions.map((s) => s.id)).size, 8, 'ids are unique');
  assert.equal(new Set(again.paymentMethods.map((s) => s.id)).size, 2);
  assert.deepEqual(core.validate(again).errors, []);
});

test('a card never keeps more than the last 4 digits, and the expiry is read as MM/YY', () => {
  assert.equal(S.last4Of('4242 4242 4242 4242'), '4242');
  assert.equal(S.last4Of('1234567812345678'), '5678');
  assert.equal(S.last4Of('12ab'), '12');
  assert.deepEqual(S.parseExpiry('09/28'), { m: 9, y: 2028 });
  assert.deepEqual(S.parseExpiry('9/2028'), { m: 9, y: 2028 });
  assert.equal(S.parseExpiry('13/28'), null);
  assert.equal(S.parseExpiry('soon'), null);
  assert.equal(S.cardFromForm({ label: '', network: 'visa', last4: '42', exp: '' }, 'Visa').err, 'last4');
  assert.equal(S.cardFromForm({ label: '', network: 'visa', last4: '4242', exp: '99/99' }, 'Visa').err, 'exp');
  const ok = S.cardFromForm({ label: '', network: 'visa', last4: '4242', exp: '09/28' }, 'Visa').card;
  assert.deepEqual(Object.keys(ok).sort(), ['expMonth', 'expYear', 'label', 'last4', 'network']);
  assert.ok(ok.label.includes('4242'));
  // a full number typed as the label is refused by validate: the wizard cannot store it
  const c = ctx(), d = S.newDraft(c); d.done = { 5: true }; d.cards.push({ id: 'c1', label: '4111 1111 1111 1111', network: 'visa', last4: null });
  assert.ok(core.validate(core.applyOps(c.db, S.buildSetupOps(d, c), 'ui').db).errors.length > 0);
});

test('the total in step 4 goes through the core: typical USD prices, a rate or none', () => {
  const c = ctx(), d = S.newDraft(c); d.currency = 'USD'; S.toggleGroup(d, 'ai');
  d.rows.push(S.templateRow(T.findTemplate('chatgpt-plus'), 'ChatGPT Plus', c, 'USD'), S.templateRow(T.findTemplate('microsoft-365'), 'Microsoft 365', c, 'USD'));
  const t = S.setupTotal(d, c);
  assert.equal(t.n, 2); assert.equal(t.currency, 'USD'); assert.equal(t.unknown, 0);
  assert.ok(Math.abs(t.monthly - (20 + 99.99 / 12)) < 0.02, 'a yearly price counts a twelfth');
  d.currency = 'VND';
  assert.equal(S.setupTotal(d, c).unknown, 2, 'no rate from USD to VND: unknown, not made up');
  const withRate = core.applyOps(c.db, [{ op: 'setting', key: 'fx', value: [{ date: '2026-12-01', USD_VND: 25000, source: 'test' }] }], 'ui').db, c2 = ctx(withRate);
  const row = S.templateRow(T.findTemplate('chatgpt-plus'), 'ChatGPT Plus', c2, 'VND');
  assert.deepEqual([row.amount, row.currency, row.typical, row.approx], [500000, 'VND', false, true], 'with a rate the typical price is shown in the report currency, marked approximate');
  d.rows = [Object.assign({}, row)]; assert.equal(S.setupTotal(d, c2).unknown, 0);
});

test('Getting started: ticked from the data, the rate item only when another currency is in use', () => {
  const none = core.emptyDb(), items = (db, notif = 'default') => Object.fromEntries(G.startedItems(db, { notif }).map((i) => [i.id, i.done]));
  assert.deepEqual(items(none), { plan: false, card: false, reminders: false, backup: false });
  const { c, d } = fullDraft(); d.currency = 'VND';
  const db = core.applyOps(c.db, S.buildSetupOps(d, c), 'ui').db;
  assert.deepEqual(items(db, 'granted'), { plan: true, card: true, rate: false, reminders: true, backup: false });
  const withRate = core.applyOps(db, [{ op: 'setting', key: 'fx', value: [{ date: '2026-12-01', USD_VND: 25000 }] }, { op: 'setting', key: 'ui', value: { backupChecked: '2026-12-07' } }], 'ui').db;
  assert.deepEqual(items(withRate), { plan: true, card: true, rate: true, reminders: false, backup: true });
  d.currency = 'USD'; const usd = core.applyOps(core.emptyDb(), S.buildSetupOps(d, c), 'ui').db;
  assert.equal('rate' in items(usd), false, 'everything is in the report currency: no rate item');
  // the desktop icon: only where one can be made, ticked once it is there
  const icon = (st) => G.startedItems(none, { notif: 'default', icon: st }).find((i) => i.id === 'icon');
  assert.equal(icon(null), undefined); assert.equal(icon({ can: false, made: false }), undefined);
  assert.equal(icon({ can: true, made: false }).done, false); assert.equal(icon({ can: true, made: true }).done, true);
  // shown after the setup, until hidden; never on a workspace that did not run it
  assert.equal(G.showStarted(none), false);
  assert.equal(G.showStarted(db), true);
  assert.equal(G.showStarted(core.applyOps(db, [{ op: 'setting', key: 'ui', value: { gettingStartedDone: '2026-12-07' } }], 'ui').db), false);
});

test('the setup text exists in both languages and has no Vietnamese letters in the code', () => {
  for (const f of ['ui/wizard.js', 'ui/lib/setup.js', 'ui/lib/templates.js', 'ui/lib/started.js', 'ui/lib/empty.js']) {
    const src = fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
    for (const m of src.matchAll(/\bt\('((?:wz|gs|emp|tpl|setup)\.[a-z0-9_.]+)'(?=\s*[,)])/g)) { const k = m[1]; assert.ok(k in en || (k + '.other') in en, f + ': en ' + k); assert.ok(k in vi || (k + '.other') in vi, f + ': vi ' + k); }
    for (const m of src.matchAll(/\btn\('((?:wz|gs|emp)\.[a-z0-9_.]+)'(?=\s*,)/g)) assert.ok((m[1] + '.other') in en && (m[1] + '.one') in en, f + ': plural ' + m[1]);
  }
  for (const n of ['welcome', 'basics', 'track', 'plans', 'cards', 'getting-started', 'empty', 'empty-domains']) assert.ok(fs.existsSync(new URL('../assets/illustrations/' + n + '.webp', import.meta.url)));
});

test('no rate: the price opens empty in the report currency, with the USD figure as a hint; nothing local is invented', () => {
  const c = ctx(), tp = T.findTemplate('netflix');
  const vnd = S.templateRow(tp, 'Netflix', c, 'VND');
  assert.deepEqual([vnd.amount, vnd.currency, vnd.hint, vnd.typical, vnd.approx], ['', 'VND', 15.49, false, false]);
  const usd = S.templateRow(tp, 'Netflix', c, 'USD');
  assert.deepEqual([usd.amount, usd.currency, usd.hint, usd.typical], [15.49, 'USD', null, true], 'in USD the typical price is filled in');
  // an empty price is saved as no price, counted as unknown, never as 0
  const d = S.newDraft(c); d.currency = 'VND'; d.done = { 2: true, 4: true };
  d.rows.push(vnd, Object.assign(S.templateRow(T.findTemplate('spotify'), 'Spotify', c, 'VND'), { amount: '119000' }));
  const db = core.applyOps(c.db, S.buildSetupOps(d, c), 'ui').db, net = db.subscriptions.find((s) => s.name === 'Netflix'), sp = db.subscriptions.find((s) => s.name === 'Spotify');
  assert.equal(net.price, undefined, 'no price saved');
  assert.deepEqual(sp.price, { amount: 119000, currency: 'VND' });
  assert.deepEqual(core.validate(db).errors, []);
  const r = core.recurring(db);
  assert.equal(r.unknown, 1); assert.ok(Math.abs(r.monthly - 119000) < 1, 'the typed price is added, the empty one is not 0 in the sum');
  // the footer: counts what is typed, says what is missing
  let tot = S.setupTotal(d, c);
  assert.deepEqual([tot.n, tot.unknown, tot.noPrice, tot.missing], [2, 1, 1, null]);
  d.rows[1].amount = ''; tot = S.setupTotal(d, c);
  assert.deepEqual([tot.unknown, tot.noPrice, tot.missing], [2, 2, null], 'no price typed at all');
  d.rows[1].amount = '10'; d.rows[1].currency = 'USD'; d.rows[0].amount = ''; tot = S.setupTotal(d, c);
  assert.equal(tot.missing, 'USD', 'a USD price with no USD to VND rate');
});

test('monthly budget: no prefill; only a typed amount makes a budget', () => {
  const c = ctx(), d = S.newDraft(c); d.done = { 5: true };
  assert.equal(d.budget, '');
  assert.ok(!S.buildSetupOps(d, c).some((o) => o.key === 'budgets'));
  d.budget = '  '; assert.ok(!S.buildSetupOps(d, c).some((o) => o.key === 'budgets'));
  d.budget = '0'; assert.ok(!S.buildSetupOps(d, c).some((o) => o.key === 'budgets'));
  d.budget = '300,5'; assert.equal(S.buildSetupOps(d, c).find((o) => o.key === 'budgets').value[0].monthly, 300.5);
  assert.equal(S.budgetSample('USD'), 250); assert.ok(S.budgetSample('VND') >= 1000000);
});

test('Add card clears the form, and the same card never shows twice', () => {
  const c = ctx(), d = S.newDraft(c); d.rows.push(S.templateRow(T.findTemplate('netflix'), 'Netflix', c, 'USD'));
  d.card = { label: 'Everyday Visa', network: 'visa', last4: '4242', exp: '09/28' };
  const first = S.submitCardForm(d, 'Visa');
  assert.ok(first.added); assert.equal(d.cards.length, 1);
  assert.deepEqual(d.card, { label: '', network: 'visa', last4: '', exp: '' }, 'the form is empty again');
  assert.equal(d.rows[0].cardId, first.added, 'the first card pays for the plans picked so far');
  assert.ok(S.submitCardForm(d, 'Visa').empty, 'Finish with an empty form adds nothing'); assert.equal(d.cards.length, 1);
  d.card = { label: 'Everyday Visa', network: 'visa', last4: '4242', exp: '09/28' };
  assert.ok(S.submitCardForm(d, 'Visa').dup, 'the same card again is not added'); assert.equal(d.cards.length, 1);
  assert.equal(d.card.label, '');
  d.card = { label: 'Travel', network: 'mastercard', last4: '5454', exp: '' };
  assert.ok(S.submitCardForm(d, 'Mastercard').added); assert.equal(d.cards.length, 2);
  assert.equal(d.rows[0].cardId, first.added, 'a second card does not take the plans of the first');
  d.card = { label: 'x', network: 'visa', last4: '12', exp: '' };
  assert.equal(S.submitCardForm(d, 'Visa').err, 'last4'); assert.equal(d.cards.length, 2);
  // two cards in the ops, each once
  d.done = { 5: true, 4: true }; d.card = { label: '', network: 'visa', last4: '', exp: '' };
  const db = core.applyOps(c.db, S.buildSetupOps(d, c), 'ui').db;
  assert.deepEqual(db.paymentMethods.map((p) => p.label).sort(), ['Everyday Visa', 'Travel']);
});

test('dates typed in the setup rows are read the way the app language writes them', () => {
  assert.equal(S.parseDateText('07/12/2026', 'vi'), '2026-12-07', 'vi: day first');
  assert.equal(S.parseDateText('7/12/2026', 'en'), '2026-07-12', 'en: month first');
  assert.equal(S.parseDateText('25/12/2026', 'en'), '2026-12-25', 'a number over 12 can only be the day');
  assert.equal(S.parseDateText('12/25/2026', 'vi'), '2026-12-25');
  assert.equal(S.parseDateText('Dec 7, 2026', 'en'), '2026-12-07');
  assert.equal(S.parseDateText('2026-12-07', 'vi'), '2026-12-07');
  assert.equal(S.parseDateText('7.1.27', 'vi'), '2027-01-07');
  for (const bad of ['', 'soon', '31/02/2026', '32/1/2026', '00/00/0000', 'Dec 40, 2026', '1/1/1999']) assert.equal(S.parseDateText(bad, 'en'), null, bad);
  assert.equal(S.parseDateText('Dec 7, 2026', 'vi'), null, 'vi does not guess month names');
});

test('common currencies come first, once each; the time zone label hides the inverted Etc names', () => {
  const g = S.currencyGroups('USD', []);
  assert.deepEqual(g.common.slice(0, 9), ['USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'SGD', 'VND']);
  assert.equal(new Set(g.common.concat(g.other)).size, g.common.length + g.other.length, 'no currency twice');
  assert.ok(g.other.every((c) => !g.common.includes(c)));
  const k = S.currencyGroups('KRW', ['NOK', 'USD']);
  assert.deepEqual(k.common, ['KRW', 'USD', 'EUR', 'GBP', 'JPY', 'CAD', 'AUD', 'CHF', 'SGD', 'VND', 'NOK'], 'the suggested one first, the rate table last in the common group');
  assert.equal(S.tzLabel('Etc/GMT-7', 420), 'UTC+07:00');
  assert.equal(S.tzLabel('Asia/Ho_Chi_Minh', 420), 'Asia/Ho_Chi_Minh');
  assert.equal(S.tzLabel('', -300), 'UTC-05:00');
});

test('the catalog: about 80 services, 4 to 6 tiles per group where there are that many, every logo a slug, every name or key present', () => {
  const all = Object.values(T.TEMPLATES).flat();
  assert.ok(all.length >= 60 && all.length <= 90, 'catalog size ' + all.length);
  for (const g of ['apps', 'ai', 'bills']) { const n = T.topOf(g).length; assert.ok(n >= 4 && n <= 6, g + ' shows ' + n + ' tiles'); }
  for (const g of Object.keys(T.TEMPLATES)) assert.ok(T.topOf(g).length <= 6 && T.topOf(g).length >= 1, g);
  for (const x of all) { if (x.logo) assert.match(x.logo, /^[a-z0-9]+$/, x.id + ' logo slug'); assert.ok(x.usd > 0, x.id + ' has a typical price'); }
  const slugs = new Set(all.map((x) => x.logo));
  for (const s of ['netflix', 'spotify', 'youtube', 'icloud', 'google', 'microsoft', 'perplexity', 'googlegemini', 'notion', 'canva', 'adobe', 'dropbox', 'figma', 'github', 'duolingo', 'amazonprime', 'disneyplus', 'applemusic', 'audible', 'grammarly', 'slack', 'zoom', '1password', 'bitwarden', 'nordvpn', 'expressvpn', 'anthropic', 'google']) assert.ok(slugs.has(s), 'a template uses the logo ' + s);
});

test('search: starts-with first, then a word start, then contains; accents ignored; only the groups that are on', () => {
  const nm = (x) => x.name || en[x.nameKey];
  const names = (q, gs = ['apps', 'ai']) => T.searchTemplates(q, gs, nm).map((x) => x.name);
  assert.equal(names('notion')[0], 'Notion');
  assert.deepEqual(names(''), []);
  assert.deepEqual(names('zzzz'), []);
  const mus = names('mus');
  assert.ok(mus.includes('Apple Music') && mus.indexOf('Apple Music') < mus.length, 'a word start matches');
  const pl = names('pl'); assert.ok(pl.indexOf('PlayStation Plus') < pl.indexOf('Apple TV+') || !pl.includes('Apple TV+'), 'a name that starts with it comes before one that only contains it');
  assert.deepEqual(names('pet insurance'), [], 'insurance is off: no suggestion from it');
  assert.deepEqual(names('pet insurance', ['insurance']), ['Pet insurance'].map(() => en['tpl.pet_ins']));
  assert.equal(T.fold('Điện  Thoại'), 'dien thoai');
  assert.ok(T.searchTemplates('x', ['apps', 'ai', 'bills'], nm, 3).length <= 3);
  assert.equal(T.searchTemplates('claude', ['ai'], nm)[0].tpl.group, 'ai');
});

test('typing in the search box: a suggestion adds its plan once; text with no match adds a plain row with that exact name', () => {
  const c = ctx(), d = S.newDraft(c); d.currency = 'USD';
  const n = T.findTemplate('notion');
  let r = S.addFromTemplate(d, n, 'Notion', c);
  assert.equal(d.rows.length, 1); assert.equal(r.row.tpl, 'notion'); assert.equal(r.row.amount, 10); assert.equal(r.row.typical, true);
  r = S.addFromTemplate(d, n, 'Notion', c); assert.ok(r.have && d.rows.length === 1, 'the same plan twice adds nothing');
  r = S.addTyped(d, '  Pet insurance ', c);
  assert.equal(r.row.name, 'Pet insurance'); assert.equal(r.row.tpl, null); assert.equal(r.row.group, 'apps', 'no current group of its own: apps');
  assert.deepEqual(S.addTyped(d, 'pet INSURANCE', c).have, d.rows[1], 'the same name is not added twice');
  assert.deepEqual(S.addTyped(d, '   ', c), {});
  // the current group is the one of the plan added last, when it is on
  S.toggleGroup(d, 'insurance'); S.addFromTemplate(d, T.findTemplate('pet-insurance'), 'Pet insurance 2', c);
  assert.equal(S.currentGroup(d), 'insurance');
  assert.equal(S.addTyped(d, 'Dental plan', c).row.group, 'insurance');
  S.toggleGroup(d, 'insurance'); assert.equal(S.currentGroup(d), 'apps', 'a group switched off is not current');
  // a typed row in a group is saved in that group's category, so it lands in the group it was typed into
  d.groups.push('bills'); const b = S.addTyped(Object.assign(d, { curGroup: 'bills' }), 'Parking', c).row; assert.equal(b.group, 'bills');
  d.done = { 4: true }; const res = core.applyOps(core.emptyDb(), S.buildSetupOps(d, c), 'ui');
  assert.equal(core.groupOfPlan(res.db.subscriptions.find((x) => x.name === 'Parking')), 'bills');
  assert.deepEqual(core.validate(res.db).errors, []);
});

test('fresh setup queues only suggested fields, keeping typed values verified', () => {
  const c = ctx(), d = S.newDraft(c); d.currency = 'USD'; d.done = { 2: true, 3: true, 4: true, 5: true };
  for (const id of ['netflix', 'spotify']) { const tp = T.findTemplate(id); d.rows.push(S.templateRow(tp, tp.name, c, 'USD')); }
  d.rows.push(Object.assign(S.blankRow('apps', c, 'USD', 1), { name: 'Pet insurance' }));
  d.rows[0].amount = '17';
  d.rows[1].date = '2027-03-02';
  d.cards.push({ id: 'c1', label: 'Visa', network: 'visa', last4: '4242', expMonth: 9, expYear: 2028 });
  const db = core.applyOps(c.db, S.buildSetupOps(d, c), 'ui').db;
  assert.equal(db.providers.length, 3); assert.equal(db.subscriptions.length, 3);
  assert.deepEqual(core.verificationQueue(db, NOW).map(x => x.reasons.map(r => r.field)), [['nextRenewalAt'], ['price'], ['nextRenewalAt']]);
  assert.equal(db.subscriptions[0]._meta.fields.price.status, 'verified');
  assert.equal(db.subscriptions[1]._meta.fields.nextRenewalAt.status, 'verified');
  for (const r of [].concat(db.providers, db.subscriptions, db.paymentMethods)) assert.equal(r._meta.status, 'verified', r.id);
  const ev = db.evidence[0]; assert.equal(ev.type, 'manual'); assert.equal(ev.ref, 'setup.ev_ref');
});

test('the new setup text exists in both languages and a typed-by-you source', () => {
  for (const k of ['wz.search_ph', 'wz.sug_add', 'wz.sug_added', 'wz.sug_have', 'wz.sug_none', 'setup.ev_ref']) { assert.ok(en[k] && vi[k], k); }
  assert.match(en['setup.ev_ref'], /typed by you/i);
  assert.ok(!('ai.accounts' in en) && !('ai.accounts' in vi));
});

test('a provider made by setup keeps the template brand logo slug: Spotify, Notion, and a typed name that matches a brand; no brand, no logo', () => {
  const c = ctx(), d = S.newDraft(c);
  d.done = { 2: true, 3: true, 4: true }; d.currency = 'USD';
  for (const id of ['spotify', 'notion']) { const tp = T.findTemplate(id); d.rows.push(S.templateRow(tp, tp.name, c, 'USD')); }
  d.rows.push(Object.assign(S.blankRow('apps', c, 'USD', 1), { name: 'netflix', amount: '9' }));
  d.rows.push(Object.assign(S.blankRow('apps', c, 'USD', 2), { name: 'Pet insurance', amount: '12' }));
  const res = core.applyOps(c.db, S.buildSetupOps(d, c), 'ui'), prov = (n) => res.db.providers.find((p) => p.name.toLowerCase() === n.toLowerCase());
  assert.deepEqual(core.validate(res.db).errors, []);
  assert.equal(prov('Spotify').logo, 'spotify');
  assert.equal(prov('Notion').logo, 'notion');
  assert.equal(prov('netflix').logo, 'netflix');
  assert.equal(prov('Pet insurance').logo, undefined);
  assert.equal(T.logoFor('  SPOTIFY '), 'spotify');
  assert.equal(T.logoFor('Nothing like it'), null);
});

test('step 4 keeps the rows in the order they were added: template, typed, template, typed', () => {
  const c = ctx(), d = S.newDraft(c); d.groups = ['apps']; d.currency = 'USD';
  S.addFromTemplate(d, T.findTemplate('notion'), 'Notion', c);
  S.addTyped(d, 'Pet insurance', c);
  S.addFromTemplate(d, T.findTemplate('spotify'), 'Spotify', c);
  S.addTyped(d, 'Aquarium club', c);
  S.addTyped(d, 'pet insurance', c); // already there: no new row, no move
  assert.deepEqual(d.rows.map((r) => r.name), ['Notion', 'Pet insurance', 'Spotify', 'Aquarium club']);
});
