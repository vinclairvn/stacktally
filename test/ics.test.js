// Calendar export: core.toICS (RFC 5545 text), and `stacktally export ics`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { core } from '../src/core/index.js';
import { buildDemo } from '../src/demo.js';
import { paths } from '../src/server/store.js';

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'stacktally.js');
const NOW = Date.UTC(2026, 11, 8, 3, 0, 0);

// A small parser: unfold, split into components, keep each property as { name, params, value }.
function parse(text) {
  assert.ok(text.endsWith('\r\n'), 'ends with CRLF');
  const lines = text.slice(0, -2).split('\r\n').reduce((acc, l) => { if (l.startsWith(' ')) acc[acc.length - 1] += l.slice(1); else acc.push(l); return acc; }, []);
  const root = { type: 'ROOT', props: [], kids: [] }, stack = [root];
  for (const l of lines) {
    const m = /^BEGIN:(.+)$/.exec(l);
    if (m) { const c = { type: m[1], props: [], kids: [] }; stack.at(-1).kids.push(c); stack.push(c); continue; }
    if (/^END:/.test(l)) { assert.equal(stack.at(-1).type, l.slice(4)); stack.pop(); continue; }
    const i = l.indexOf(':'), head = l.slice(0, i).split(';');
    stack.at(-1).props.push({ name: head[0], params: head.slice(1), value: l.slice(i + 1) });
  }
  assert.equal(stack.length, 1, 'every BEGIN has an END');
  return root.kids[0];
}
const prop = (c, n) => (c.props.find((p) => p.name === n) || {}).value;
const events = (cal) => cal.kids.filter((k) => k.type === 'VEVENT');
const byUid = (cal, id) => events(cal).find((e) => prop(e, 'UID') === core.calendarUid(id));

function mk(subs = [], domains = [], settings = {}) {
  const db = core.emptyDb();
  db.providers.push({ id: 'prov_a', name: 'Acme' });
  db.accounts.push({ id: 'acct_a', providerId: 'prov_a', loginEmailId: 'em_a' });
  db.emails.push({ id: 'em_a', address: 'secret.person@example.com' });
  db.paymentMethods.push({ id: 'pm_a', label: 'Card •9876', last4: '9876' });
  subs.forEach((s) => db.subscriptions.push(Object.assign({ providerId: 'prov_a', accountId: 'acct_a', paymentMethodId: 'pm_a', status: 'active' }, s)));
  domains.forEach((d) => db.domains.push(Object.assign({ status: 'active' }, d)));
  Object.assign(db.settings, settings);
  return db;
}
const ics = (db, o) => core.toICS(db, Object.assign({ nowMs: NOW, version: '9.9.9' }, o));

test('the calendar is CRLF text with the product id and a stable shape', () => {
  const text = ics(mk([{ id: 'sub_1', name: 'Plan', cycle: 'monthly', nextRenewalAt: '2026-12-20', price: { amount: 20, currency: 'USD' } }]));
  assert.ok(!/[^\r]\n/.test(text), 'every line break is CRLF');
  const cal = parse(text);
  assert.equal(cal.type, 'VCALENDAR');
  assert.equal(prop(cal, 'VERSION'), '2.0');
  assert.equal(prop(cal, 'PRODID'), '-//VINCLAIR//stacktally 9.9.9//EN');
  assert.equal(prop(events(cal)[0], 'DTSTAMP'), '20261208T030000Z');
});

test('long lines fold at 75 octets, never inside a character, and unfold to the original', () => {
  const name = 'Très long nom de forfait — ' + 'é'.repeat(60) + ' 日本語'.repeat(10);
  const text = ics(mk([{ id: 'sub_1', name, cycle: 'monthly', nextRenewalAt: '2026-12-20' }]));
  text.split('\r\n').forEach((l) => assert.ok(Buffer.byteLength(l) <= 75, 'line over 75 octets: ' + l));
  assert.ok(text.split('\r\n').some((l) => l.startsWith(' ')), 'something was folded');
  assert.ok(!text.includes('�'));
  assert.ok(prop(events(parse(text))[0], 'SUMMARY').startsWith('Très long nom de forfait — ' + 'é'.repeat(60)));
  assert.ok(prop(events(parse(text))[0], 'SUMMARY').includes('日本語'));
});

test('text is escaped: backslash, semicolon, comma, newline', () => {
  const text = ics(mk([{ id: 'sub_1', name: 'A;B,C\\D\nE', cycle: 'monthly', nextRenewalAt: '2026-12-20' }]));
  const s = prop(events(parse(text))[0], 'SUMMARY');
  assert.ok(s.startsWith('A\\;B\\,C\\\\D\\nE renews'), s);
});

test('RRULE follows the cycle; one-time and term plans do not repeat; usage and lifetime without a date have no event', () => {
  const db = mk([
    { id: 'sub_m', name: 'M', cycle: 'monthly', nextRenewalAt: '2026-12-20' },
    { id: 'sub_q', name: 'Q', cycle: 'quarterly', nextRenewalAt: '2026-12-20' },
    { id: 'sub_y', name: 'Y', cycle: 'yearly', nextRenewalAt: '2027-03-01' },
    { id: 'sub_w', name: 'W', cycle: 'weekly', nextRenewalAt: '2026-12-10' },
    { id: 'sub_o', name: 'O', cycle: 'one-time', nextRenewalAt: '2026-12-25' },
    { id: 'sub_t', name: 'T', cycle: 'term', termMonths: 24, nextRenewalAt: '2027-01-05' },
    { id: 'sub_u', name: 'U', cycle: 'usage' },
    { id: 'sub_l', name: 'L', cycle: 'lifetime' },
    { id: 'sub_31', name: 'M31', cycle: 'monthly', nextRenewalAt: '2026-12-31' },
    { id: 'sub_30', name: 'M30', cycle: 'monthly', nextRenewalAt: '2026-12-30' }]);
  const cal = parse(ics(db)), r = (id) => prop(byUid(cal, id), 'RRULE');
  assert.equal(r('sub_m'), 'FREQ=MONTHLY');
  assert.equal(r('sub_q'), 'FREQ=MONTHLY;INTERVAL=3');
  assert.equal(r('sub_y'), 'FREQ=YEARLY');
  assert.equal(r('sub_w'), 'FREQ=WEEKLY');
  assert.equal(r('sub_o'), undefined);
  assert.equal(r('sub_t'), undefined);
  assert.ok(byUid(cal, 'sub_o') && byUid(cal, 'sub_t'));
  assert.equal(byUid(cal, 'sub_u'), undefined);
  assert.equal(byUid(cal, 'sub_l'), undefined);
  assert.equal(r('sub_31'), 'FREQ=MONTHLY;BYMONTHDAY=28,29,30,31;BYSETPOS=-1');
  assert.equal(r('sub_30'), 'FREQ=MONTHLY;BYMONTHDAY=28,29,30;BYSETPOS=-1');
});

test('events are all-day: DTSTART is a date and DTEND is the next day', () => {
  const e = byUid(parse(ics(mk([{ id: 'sub_1', name: 'P', cycle: 'monthly', nextRenewalAt: '2026-12-31' }]))), 'sub_1');
  const st = e.props.find((p) => p.name === 'DTSTART'), en = e.props.find((p) => p.name === 'DTEND');
  assert.deepEqual([st.params, st.value], [['VALUE=DATE'], '20261231']);
  assert.equal(en.value, '20270101');
});

test('a canceling plan is one event on its end date with no repeat and no amount; paused, canceled and expired plans are left out', () => {
  const db = mk([
    { id: 'sub_c', name: 'Going', status: 'canceling', cycle: 'monthly', nextRenewalAt: '2026-12-20', cancelsAt: '2026-12-20', price: { amount: 9, currency: 'USD' } },
    { id: 'sub_p', name: 'Paused', status: 'paused', cycle: 'monthly', nextRenewalAt: '2026-12-20' },
    { id: 'sub_x', name: 'Gone', status: 'canceled', cycle: 'monthly', nextRenewalAt: '2026-12-20' },
    { id: 'sub_e', name: 'Old', status: 'expired', cycle: 'monthly', nextRenewalAt: '2026-12-20' }]);
  const cal = parse(ics(db)), e = byUid(cal, 'sub_c');
  assert.equal(events(cal).length, 1);
  assert.equal(prop(e, 'SUMMARY'), 'Going ends');
  assert.equal(prop(e, 'RRULE'), undefined);
  assert.equal(e.props.find((p) => p.name === 'DTSTART').value, '20261220');
});

test('an active plan with a planned end stops repeating the day before it', () => {
  const e = byUid(parse(ics(mk([{ id: 'sub_1', name: 'P', cycle: 'monthly', nextRenewalAt: '2026-12-20', cancelsAt: '2027-03-20' }]))), 'sub_1');
  assert.equal(prop(e, 'RRULE'), 'FREQ=MONTHLY;UNTIL=20270319');
});

test('the summary has the amount in the plan own currency, and no amount when it is unknown', () => {
  const db = mk([
    { id: 'sub_a', name: 'ChatGPT Plus', cycle: 'monthly', nextRenewalAt: '2026-12-20', price: { amount: 20, currency: 'USD' } },
    { id: 'sub_b', name: 'Euro Plan', cycle: 'monthly', nextRenewalAt: '2026-12-20', expectedRenewal: { amount: 12.5, currency: 'EUR' } },
    { id: 'sub_c', name: 'No Price', cycle: 'monthly', nextRenewalAt: '2026-12-20' },
    { id: 'sub_d', name: 'Trial Plan', status: 'trial', cycle: 'monthly', nextRenewalAt: '2026-12-20', price: { amount: 5, currency: 'USD' } }]);
  const cal = parse(ics(db)), s = (id) => prop(byUid(cal, id), 'SUMMARY');
  assert.equal(s('sub_a'), 'ChatGPT Plus renews · $20.00');
  assert.equal(s('sub_b'), 'Euro Plan renews · €12.50');
  assert.equal(s('sub_c'), 'No Price renews');
  assert.equal(s('sub_d'), 'Trial Plan trial ends · $5.00');
});

test('the wording comes from the translator when one is given', () => {
  const t = (k, p) => ({ 'ics.renews': '{name} tới kỳ' }[k] || k).replace('{name}', p.name);
  const e = events(parse(ics(mk([{ id: 'sub_1', name: 'Gói', cycle: 'monthly', nextRenewalAt: '2026-12-20' }]), { t })))[0];
  assert.equal(prop(e, 'SUMMARY'), 'Gói tới kỳ');
});

test('one alarm per alertDays value, 09:00 local, and the default 7, 14, 30', () => {
  const sub = { id: 'sub_1', name: 'P', cycle: 'monthly', nextRenewalAt: '2026-12-20' };
  const triggers = (db) => byUid(parse(ics(db)), 'sub_1').kids.filter((k) => k.type === 'VALARM').map((a) => prop(a, 'TRIGGER'));
  assert.deepEqual(triggers(mk([sub], [], { alertDays: [3, 1] })), ['-P2DT15H', '-P0DT15H']);
  assert.deepEqual(triggers(mk([sub])), ['-P6DT15H', '-P13DT15H', '-P29DT15H']);
  assert.deepEqual(triggers(mk([sub], [], { alertDays: [] })), []);
  const a = byUid(parse(ics(mk([sub]))), 'sub_1').kids[0];
  assert.equal(prop(a, 'ACTION'), 'DISPLAY');
  assert.ok(prop(a, 'DESCRIPTION'));
  assert.deepEqual(triggers(mk([{ id: 'sub_1', name: 'P', cycle: 'weekly', nextRenewalAt: '2026-12-20' }])), ['-P0DT15H'], 'a weekly plan is not reminded before the previous charge');
});

test('domains: auto-renewing ones repeat yearly with the price, others are one expiry; a domain billed by its plan is not listed twice', () => {
  const db = mk([{ id: 'sub_h', name: 'Hosting', cycle: 'yearly', nextRenewalAt: '2027-02-01', price: { amount: 100, currency: 'USD' } }], [
    { id: 'dom_a', name: 'example.com', autoRenew: true, autoRenewAt: '2027-01-10', expiresAt: '2027-01-17', renewalPrice: { amount: 12, currency: 'USD' }, registrarId: 'prov_a' },
    { id: 'dom_b', name: 'example.org', autoRenew: false, expiresAt: '2027-05-02' },
    { id: 'dom_c', name: 'example.net', autoRenew: true, expiresAt: '2027-06-02', subscriptionId: 'sub_h' },
    { id: 'dom_d', name: 'nodate.dev' },
    { id: 'dom_e', name: 'gone.dev', status: 'expired', expiresAt: '2026-01-02' }]);
  const cal = parse(ics(db));
  assert.equal(prop(byUid(cal, 'dom_a'), 'SUMMARY'), 'example.com renews · $12.00');
  assert.equal(prop(byUid(cal, 'dom_a'), 'RRULE'), 'FREQ=YEARLY');
  assert.equal(byUid(cal, 'dom_a').props.find((p) => p.name === 'DTSTART').value, '20270110');
  assert.equal(prop(byUid(cal, 'dom_b'), 'SUMMARY'), 'example.org expires');
  assert.equal(prop(byUid(cal, 'dom_b'), 'RRULE'), undefined);
  assert.equal(byUid(cal, 'dom_c'), undefined);
  assert.equal(byUid(cal, 'dom_d'), undefined);
  assert.equal(byUid(cal, 'dom_e'), undefined);
});

test('UIDs are opaque and do not change between exports', () => {
  const db = mk([{ id: 'sub_1', name: 'P', cycle: 'monthly', nextRenewalAt: '2026-12-20' }], [{ id: 'dom_1', name: 'a.com', expiresAt: '2027-01-01' }]);
  const uids = (text) => events(parse(text)).map((e) => prop(e, 'UID'));
  uids(ics(db)).forEach(uid => assert.match(uid, /^[0-9a-f]{16}@stacktally$/));
  assert.deepEqual(uids(ics(db, { nowMs: NOW + 86400000 })), uids(ics(db)));
  assert.equal(new Set(uids(ics(db))).size, 2);
});

test('no email, card digits or account data in the file, even when a name holds an email', () => {
  const db = mk([{ id: 'sub_1', name: 'Seat for boss@corp.example', cycle: 'monthly', nextRenewalAt: '2026-12-20', price: { amount: 3, currency: 'USD' } }]);
  const text = ics(db);
  assert.ok(!/@(?!stacktally)/.test(text), 'an email');
  for (const bad of ['secret.person', 'corp.example', '9876', 'acct_a', 'pm_a', 'em_a']) assert.ok(!text.includes(bad), 'leaked ' + bad);
  assert.equal(prop(events(parse(text))[0], 'SUMMARY'), 'Seat for renews · $3.00');
});

test('the demo workspace exports a calendar that parses, with no emails or card digits', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-ics-'));
  try {
    buildDemo(dir, { lang: 'en' });
    const db = core.migrate(JSON.parse(fs.readFileSync(paths(dir).data, 'utf8')));
    const text = core.toICS(db, { version: '0.0.0', nowMs: Date.now() }), cal = parse(text), ev = events(cal);
    assert.ok(ev.length >= db.subscriptions.filter((s) => s.status === 'active').length);
    ev.forEach((e) => {
      ['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY'].forEach((n) => assert.ok(prop(e, n), n + ' on ' + prop(e, 'UID')));
      assert.match(prop(e, 'DTSTART'), /^\d{8}$/);
      assert.ok(e.kids.every((k) => k.type === 'VALARM'));
    });
    assert.equal(new Set(ev.map((e) => prop(e, 'UID'))).size, ev.length, 'UIDs are unique');
    assert.ok(!/@(?!stacktally)/.test(text.replace(/\r\n /g, '')), 'no email');
    db.paymentMethods.forEach((p) => p.last4 && assert.ok(!text.includes(p.last4), 'card digits ' + p.last4));
    assert.ok(parse(text.replace(/\r\n /g, '')).kids.length > 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stacktally export ics writes the file, refuses to overwrite it, and counts the events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stacktally-ics-cli-')), out = path.join(dir, 'out', 'cal.ics');
  try {
    const w = path.join(dir, 'w');
    buildDemo(w, { lang: 'en' });
    const run = () => spawnSync(process.execPath, [CLI, 'export', 'ics', '--data', w, '--out', out, '--json'], { encoding: 'utf8', env: Object.assign({}, process.env, { STACKTALLY_LANG: 'en' }) });
    const r = run();
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.file, out);
    const text = fs.readFileSync(out, 'utf8');
    assert.equal(events(parse(text)).length, j.events);
    assert.ok(/PRODID:-\/\/VINCLAIR\/\/stacktally \d+\.\d+\.\d+\/\/EN/.test(text));
    assert.notEqual(run().status, 0, 'the second run does not overwrite');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('renewals on or after the cancellation day have no event', () => {
  for (const stop of ['2027-01-30', '2027-01-31', '2027-01-31T23:00:00+07:00']) {
    const db = mk([{ id: 'sub_plan', name: 'Plan', cycle: 'monthly', nextRenewalAt: '2027-01-31', cancelsAt: stop }]);
    assert.equal(events(parse(ics(db))).length, 0);
  }
});

test('calendar redacts card markers and uses a stable opaque UID after a rename', () => {
  const db = mk([{ id: 'sub_private', name: 'Plan card 9876 •234 *3456 x789', nextRenewalAt: '2027-02-01' }]);
  const e = events(parse(ics(db)))[0];
  assert.doesNotMatch(prop(e, 'SUMMARY'), /9876|234|3456|789/);
  assert.doesNotMatch(ics(db), /sub_private/);
  db.subscriptions[0].name = 'Renamed';
  assert.equal(prop(events(parse(ics(db)))[0], 'UID'), prop(e, 'UID'));
});
