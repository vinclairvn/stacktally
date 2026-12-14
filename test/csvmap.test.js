// Bank CSV import in the page (ui/lib/csvmap.js): guessing the layout of a file, building a profile, counting new / duplicate / skipped rows.
// The fixtures are made up: fake merchants and amounts, one shaped like a US bank file and one like a Vietnamese bank statement.
import test from 'node:test';
import assert from 'node:assert/strict';
import { core } from '../src/core/index.js';
import en from '../ui/i18n/en.js';
import vi from '../ui/i18n/vi.js';

globalThis.core = core;
const M = await import('../ui/lib/csvmap.js');
const T = (s) => core.parseT(s);

const US = [
  'Transaction Date,Post Date,Description,Category,Type,Amount,Memo',
  '12/01/2026,12/02/2026,"ACME STREAMING, INC",Entertainment,Sale,-15.99,',
  '12/03/2026,12/04/2026,NORTHWIND COFFEE,Food,Sale,-4.50,',
  '12/05/2026,12/06/2026,PAYROLL EXAMPLE CO,Payment,Payment,2500.00,',
  '12/13/2026,12/14/2026,BRIGHTHOST WEB,Services,Sale,-9.00,',
  ''
].join('\r\n');

// a statement from a bank in Vietnam: semicolons, day first, dot as thousands mark, a debit and a credit column, a balance column
const VN = [
  'Ngay giao dich;Noi dung;Ghi no;Ghi co;So du',
  '05/12/2026;THANH TOAN HOA DON ABC MOBILE;150.000;;8.350.000',
  '06/12/2026;CHUYEN KHOAN TU NGUYEN VAN A;;2.000.000;10.350.000',
  '25/12/2026;SIEU THI XYZ HA NOI;1.250.500;;9.099.500',
  ''
].join('\n');

const emptyDb = () => core.emptyDb();
const apply = (db, ops) => core.applyOps(db, ops, 'test', T('2026-12-07')).db;
const prof = (m, extra) => M.toProfile(m, Object.assign({ id: 'bank_x' }, extra));

test('decodeBuffer: UTF-8 with and without BOM, UTF-16 LE and BE with BOM, UTF-16 LE without BOM', () => {
  const text = 'Date,Desc\n01/12/2026,Café đá\n';
  assert.equal(M.decodeBuffer(Buffer.from(text, 'utf8')), text);
  assert.equal(M.decodeBuffer(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])), text);
  assert.equal(M.decodeBuffer(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])), text);
  const be = Buffer.from(text, 'utf16le'); be.swap16();
  assert.equal(M.decodeBuffer(Buffer.concat([Buffer.from([0xfe, 0xff]), be])), text);
  assert.equal(M.decodeBuffer(Buffer.from(text, 'utf16le')), text, 'no BOM: every other byte is zero');
  assert.equal(M.decodeBuffer(new Uint8Array(0)), '');
});

test('detectDelimiter: comma, semicolon, tab, bar; a comma inside quotes or as a decimal mark does not fool it', () => {
  assert.equal(M.detectDelimiter(US), ',');
  assert.equal(M.detectDelimiter(VN), ';');
  assert.equal(M.detectDelimiter('a\tb\tc\n1\t2\t3\n4\t5\t6\n'), '\t');
  assert.equal(M.detectDelimiter('a|b|c\n1|2|3\n4|5|6\n'), '|');
  assert.equal(M.detectDelimiter('Date;Desc;Amount\n01/12/2026;Cafe;12,50\n02/12/2026;Tea;3,20\n'), ';', 'decimal commas do not make it a comma file');
  assert.equal(M.detectDelimiter('one column only\nsecond line\n'), ',', 'nothing to split: the default');
});

test('guessMapping: the US bank file', () => {
  const m = M.guessMapping(US, { dateFallback: 'DD/MM/YYYY' });
  assert.equal(m.delimiter, ',');
  assert.equal(m.skipRows, 1);
  assert.equal(m.decimal, '.');
  assert.equal(m.dateFormat, 'MM/DD/YYYY', '12/13/2026 can only be month first');
  assert.equal(m.mode, 'one');
  assert.deepEqual({ date: m.cols.date, posted: m.cols.posted, merchant: m.cols.merchant, amount: m.cols.amount }, { date: 0, posted: 1, merchant: 2, amount: 5 });
  assert.equal(m.cols.debit, null);
  assert.equal(m.sign, 'auto');
});

test('guessMapping: the statement from Vietnam (semicolons, dot thousands, debit and credit columns)', () => {
  const m = M.guessMapping(VN);
  assert.equal(m.delimiter, ';');
  assert.equal(m.skipRows, 1);
  assert.equal(m.decimal, ',', '1.250.500 is thousands, so the decimal mark is the comma');
  assert.equal(m.dateFormat, 'DD/MM/YYYY', '25/12/2026 can only be day first');
  assert.equal(m.mode, 'two');
  assert.deepEqual({ date: m.cols.date, merchant: m.cols.merchant, debit: m.cols.debit, credit: m.cols.credit, amount: m.cols.amount }, { date: 0, merchant: 1, debit: 2, credit: null, amount: null });
  assert.equal(m.creditSeen, true, 'the credit column exists; the page offers it, but money in is not a refund by default');
});

test('guessColumns: header words with accents, and a file without a header', () => {
  const head = ['Ngày giao dịch', 'Nội dung', 'Ghi nợ', 'Ghi có', 'Số dư'];
  const c = M.guessColumns(head, [], true);
  assert.deepEqual({ d: c.date, m: c.merchant, de: c.debit, cr: c.credit }, { d: 0, m: 1, de: 2, cr: 3 });
  assert.equal(M.fold('Đồng Á'), 'dong a');
  const rows = [['2026-12-01', 'LEMON MARKET', '-12.40', 'USD'], ['2026-12-02', 'PEAR CAFE', '-3.10', 'USD']];
  assert.equal(M.detectHeader(rows), 0, 'a first row with a date is data');
  const g = M.guessColumns(rows[0], rows, false);
  assert.deepEqual({ d: g.date, m: g.merchant, a: g.amount }, { d: 0, m: 1, a: 2 }, 'found from the values');
  assert.equal(M.detectHeader([['Date', 'Description', 'Amount']]), 1);
  assert.equal(M.detectHeader([['Date', 'Description', 'Amount', 'Ref2']]), 1, 'a numbered column name is not an amount');
  const cur = M.guessColumns(['Date', 'Payee', 'Amount', 'Currency', 'Card'], [], true);
  assert.deepEqual({ cur: cur.currency, card: cur.last4 }, { cur: 3, card: 4 });
});

test('guessDecimal and guessDateFormat', () => {
  assert.equal(M.guessDecimal(['1,234.50', '12.00', '-3,000.10']), '.');
  assert.equal(M.guessDecimal(['1.234,50', '12,00', '-3.000,10']), ',');
  assert.equal(M.guessDecimal(['150.000', '2.000.000', '9.099.500']), ',', 'dots in groups of three are thousands');
  assert.equal(M.guessDecimal(['1,250', '12,500']), '.', 'a lone comma with three digits after it is thousands');
  assert.equal(M.guessDecimal(['12,5', '3,25']), ',');
  assert.equal(M.guessDecimal([]), '.');
  assert.equal(M.guessDateFormat(['13/01/2026', '02/01/2026']), 'DD/MM/YYYY');
  assert.equal(M.guessDateFormat(['01/13/2026']), 'MM/DD/YYYY');
  assert.equal(M.guessDateFormat(['01/02/2026', '03/04/2026']), 'DD/MM/YYYY', 'unsure: day first');
  assert.equal(M.guessDateFormat(['01/02/2026'], 'MM/DD/YYYY'), 'MM/DD/YYYY', 'unsure: the fallback');
  assert.equal(M.guessDateFormat(['2026-12-01']), 'DD/MM/YYYY', 'ISO dates are read by the core whatever the format says');
});

test('US file: the sign rule decides what is spending; the pay row is skipped, and the same file again is all duplicates', () => {
  const m = M.guessMapping(US), db = emptyDb();
  m.currency = 'USD';
  const auto = M.dryRun(db, US, prof(m, { paymentMethodId: null }));
  assert.equal(auto.sign, 'debit-negative');
  assert.deepEqual([auto.nNew, auto.nDup, auto.skipped, auto.income, auto.unreadable], [3, 0, 1, 1, 0]);
  assert.equal(auto.ops[0].set.merchant, 'ACME STREAMING, INC', 'a quoted field keeps its comma');
  assert.deepEqual(auto.ops[0].set.original, { amount: 15.99, currency: 'USD' });
  assert.equal(auto.ops[0].set.txnAt, '2026-12-01', 'month first');
  // the sign set by hand
  const neg = M.dryRun(db, US, prof(Object.assign({}, m, { sign: 'debit-negative' })));
  assert.equal(neg.nNew, 3);
  const pos = M.dryRun(db, US, prof(Object.assign({}, m, { sign: 'debit-positive' })));
  assert.deepEqual([pos.nNew, pos.skipped], [4, 0], 'read the other way, the three debits become refunds and the pay a charge');
  assert.equal(pos.ops.filter((o) => o.set.type === 'refund').length, 3);
  // import, then the same file again
  const after = apply(db, auto.ops);
  const again = M.dryRun(after, US, prof(m));
  assert.deepEqual([again.nNew, again.nDup, again.skipped], [0, 3, 1]);
  // a longer statement that repeats the file: only the new row counts
  const longer = US.trimEnd() + '\r\n12/20/2026,12/21/2026,CORNER BAKERY,Food,Sale,-6.25,\r\n';
  const next = M.dryRun(after, longer, prof(m));
  assert.deepEqual([next.nNew, next.nDup, next.skipped], [1, 3, 1]);
  assert.equal(next.total, next.nNew + next.nDup + next.skipped);
});

test('Vietnam file: decimal comma, debit and credit columns, and the credit column as an option', () => {
  const m = M.guessMapping(VN), db = emptyDb();
  const debitOnly = M.dryRun(db, VN, prof(m, { id: 'vn_bank' }));
  assert.deepEqual([debitOnly.nNew, debitOnly.nDup, debitOnly.skipped, debitOnly.unreadable], [2, 0, 1, 1]);
  assert.deepEqual(debitOnly.ops.map((o) => o.set.original.amount), [150000, 1250500]);
  assert.equal(debitOnly.ops[0].set.original.currency, 'VND', 'no currency given: the core default');
  assert.equal(debitOnly.ops[0].set.chargedVND, 150000);
  assert.equal(debitOnly.ops[1].set.txnAt, '2026-12-25');
  const both = M.dryRun(db, VN, prof(Object.assign({}, m, { cols: Object.assign({}, m.cols, { credit: 3 }) }), { id: 'vn_bank' }));
  assert.deepEqual([both.nNew, both.skipped], [3, 0]);
  assert.equal(both.ops.filter((o) => o.set.type === 'refund').length, 1, 'a credit is imported as a refund when the owner maps it');
  const after = apply(db, debitOnly.ops);
  const again = M.dryRun(after, VN, prof(m, { id: 'vn_bank' }));
  assert.deepEqual([again.nNew, again.nDup, again.skipped], [0, 2, 1]);
});

test('a single amount column with a decimal comma and semicolons', () => {
  const csv = 'Datum;Omschrijving;Bedrag\n02-12-2026;GROCER ONE;-12,50\n03-12-2026;FUEL TWO;-1.234,56\n04-12-2026;REFUND SHOP;5,00\n';
  const m = M.guessMapping(csv);
  assert.deepEqual([m.delimiter, m.decimal, m.mode, m.cols.amount], [';', ',', 'one', 2]);
  const r = M.dryRun(emptyDb(), csv, prof(m, { id: 'nl' }));
  assert.equal(r.sign, 'debit-negative');
  assert.deepEqual(r.ops.map((o) => o.set.original.amount), [12.5, 1234.56]);
  assert.deepEqual([r.nNew, r.income], [2, 1]);
});

test('duplicates: two identical rows in one file are both new; a second import finds both; a file with a repeated row counts only the extra', () => {
  const csv = 'Date,Desc,Amount\n02/12/2026,COFFEE,4.5\n02/12/2026,COFFEE,4.5\n03/12/2026,BOOK,12\n';
  const m = Object.assign(M.guessMapping(csv), { dateFormat: 'DD/MM/YYYY' });
  const db = emptyDb(), one = M.dryRun(db, csv, prof(m, { id: 'b' }));
  assert.deepEqual([one.nNew, one.nDup], [3, 0]);
  const after = apply(db, one.ops);
  assert.deepEqual([M.dryRun(after, csv, prof(m, { id: 'b' })).nNew, M.dryRun(after, csv, prof(m, { id: 'b' })).nDup], [0, 3]);
  const once = apply(db, M.dryRun(db, 'Date,Desc,Amount\n02/12/2026,COFFEE,4.5\n', prof(m, { id: 'b' })).ops);
  const r = M.dryRun(once, csv, prof(m, { id: 'b' }));
  assert.deepEqual([r.nNew, r.nDup], [2, 1]);
  const other = prof(m, { id: 'other' }), held = M.dryRun(after, csv, other);
  assert.deepEqual([held.nNew, held.skipped, held.otherProfile, held.unreadable], [0, 3, 3, 0]);
  const partial = M.dryRun(once, csv, other);
  assert.deepEqual([partial.nNew, partial.otherProfile], [2, 1]);
  assert.equal(M.dryRun(apply(once, partial.ops), csv, other).nNew, 0);
});

test('CSV identity includes payment method, card, reference, signed amount and currency', () => {
  const p = { id: 'one', cols: { date: 0, merchant: 1, amount: 2, ref: 3, last4: 4, currency: 5 }, skipRows: 0, sign: 'debit-positive' };
  const row = '2026-12-02,SHOP,20,abc,1234,USD';
  const db = apply(emptyDb(), M.dryRun(emptyDb(), row, p).ops);
  const other = { ...p, id: 'two' };
  assert.deepEqual(core.csvToOps(db, row, other).skippedReasons, [{ line: 1, reason: 'other_profile' }]);
  for (const [before, after] of Object.entries({ ',20,': ',-20,', '1234': '5678', abc: 'def', SHOP: 'STORE', '12-02': '12-03' })) {
    const text = row.replace(before, after);
    assert.equal(M.dryRun(db, text, other).nNew, 1, text);
  }
  // the same bank reference in another currency is the same charge read another way: held back, never added twice
  assert.deepEqual(core.csvToOps(db, row.replace('USD', 'EUR'), other).skippedReasons, [{ line: 1, reason: 'currency_mismatch' }]);
  db.transactions[0].paymentMethodId = 'pm_one';
  assert.equal(M.dryRun(db, row, { ...other, paymentMethodId: 'pm_two' }).nNew, 1);
  assert.equal(M.dryRun(db, row, { ...other, paymentMethodId: 'pm_one' }).otherProfile, 1);
});

test('a currency conflict on an existing CSV key is reported separately', () => {
  const p = { id: 'bank', cols: { date: 0, merchant: 1, amount: 2 }, skipRows: 0, currency: 'USD' };
  const row = '2026-12-02,SHOP,20', db = apply(emptyDb(), M.dryRun(emptyDb(), row, p).ops);
  const eur = { ...p, currency: 'EUR' };
  assert.deepEqual(core.csvToOps(db, row, eur).skippedReasons, [{ line: 1, reason: 'currency_mismatch' }]);
  const r = M.dryRun(db, row, eur);
  assert.deepEqual([r.nNew, r.nDup, r.skipped, r.currencyMismatch, r.unreadable], [0, 0, 1, 1, 0]);
  assert.equal(db.transactions[0].original.currency, 'USD');
});

test('unreadable rows are counted with their reason', () => {
  const csv = 'Date,Desc,Amount\n02/12/2026,COFFEE,4.5\nnot a date,TEA,3\n03/12/2026,ZERO,0\n04/12/2026,BLANK,\n';
  const r = M.dryRun(emptyDb(), csv, prof(Object.assign(M.guessMapping(csv), { dateFormat: 'DD/MM/YYYY' }), { id: 'b' }));
  assert.deepEqual([r.nNew, r.nDup, r.skipped, r.unreadable, r.income], [1, 0, 3, 3, 0]);
});

test('card column: the cards in the file, and importing the rows of one card only', () => {
  const csv = 'Date,Description,Amount,Card\n02/12/2026,AAA,-5,1111\n03/12/2026,BBB,-6,2222\n04/12/2026,CCC,-7,1111\n05/12/2026,DDD,-8,"**** 2222"\n';
  const m = M.guessMapping(csv);
  assert.equal(m.cols.last4, 3);
  const rows = core.parseCSV(csv, ',');
  assert.deepEqual(M.cardsInFile(rows, 1, 3), [{ last4: '1111', n: 2 }, { last4: '2222', n: 2 }]);
  assert.deepEqual(M.cardsInFile(rows, 1, null), []);
  const p = prof(Object.assign(m, { dateFormat: 'DD/MM/YYYY' }), { id: 'b' });
  assert.equal(M.dryRun(emptyDb(), csv, p).nNew, 4);
  const one = M.dryRun(emptyDb(), csv, p, { last4: '2222' });
  assert.deepEqual([one.nNew, one.otherCard, one.total], [2, 2, 2]);
  assert.deepEqual(one.ops.map((o) => o.set.merchant), ['BBB', 'DDD']);
});

test('toProfile and fromProfile: what the page saves is what the command line reads; one amount column or debit and credit, never both', () => {
  const m = M.guessMapping(US);
  m.currency = 'USD';
  const p = M.toProfile(m, { id: 'us_bank', bank: 'US Bank', paymentMethodId: 'pm_visa' });
  assert.deepEqual(p, { id: 'us_bank', bank: 'US Bank', delimiter: ',', decimal: '.', dateFormat: 'MM/DD/YYYY', skipRows: 1, sign: 'auto', currency: 'USD', paymentMethodId: 'pm_visa', cols: { date: 0, posted: 1, merchant: 2, amount: 5 } });
  const back = M.fromProfile(p);
  assert.equal(back.mode, 'one');
  assert.deepEqual(M.toProfile(back, { id: 'us_bank', bank: 'US Bank', paymentMethodId: 'pm_visa' }), p, 'a round trip changes nothing');
  const two = M.toProfile({ delimiter: ';', decimal: ',', dateFormat: 'DD/MM/YYYY', skipRows: 1, mode: 'two', sign: 'auto', currency: '', cols: { date: 0, merchant: 1, amount: 4, debit: 2, credit: 3 } }, { id: 'vn' });
  assert.deepEqual(two.cols, { date: 0, merchant: 1, debit: 2, credit: 3 });
  assert.equal('sign' in two, false, 'the sign only applies to one amount column');
  assert.equal('currency' in two, false);
  assert.equal(M.fromProfile({ cols: { date: 0, debit: 2 } }).mode, 'two');
  // the core accepts the profile
  assert.equal(core.csvToOps(emptyDb(), US, p, null).ops.length, 3);
});

test('profile ids and the saved list: same name, same id; saving again replaces', () => {
  assert.equal(M.profileId('My Bank (USD)'), 'my-bank-usd');
  assert.equal(M.profileId('Ngân hàng Đông Á'), 'ngan-hang-dong-a');
  assert.equal(M.profileId('  '), 'csv-import');
  const a = { id: 'a', bank: 'A' }, b = { id: 'b' };
  assert.deepEqual(M.mergeProfile([a, b], { id: 'a', bank: 'A2' }).map((p) => p.bank || p.id), ['b', 'A2']);
  assert.deepEqual(M.mergeProfile(undefined, a), [a]);
  // the settings op that stores it is the same one the command line profiles use
  const db = apply(emptyDb(), [{ op: 'setting', key: 'csvProfiles', value: M.mergeProfile(emptyDb().settings.csvProfiles, M.toProfile(M.guessMapping(US), { id: 'us' })) }]);
  assert.equal(db.settings.csvProfiles[0].id, 'us');
  assert.equal(core.validate(db).ok, true);
});

test('batches: split by operation count and by size, in order, nothing lost', () => {
  const ops = Array.from({ length: 25 }, (_, i) => ({ op: 'upsert', c: 'transactions', id: 'txn_' + String(i).padStart(2, '0'), set: { merchant: 'x'.repeat(100) } }));
  const one = M.batches(ops, 1e6, 2000);
  assert.equal(one.length, 1);
  const byCount = M.batches(ops, 1e6, 10);
  assert.deepEqual(byCount.map((b) => b.length), [10, 10, 5]);
  const size = JSON.stringify(ops[0]).length + 1, bySize = M.batches(ops, size * 4 + 2, 2000);
  assert.deepEqual(bySize.map((b) => b.length), [4, 4, 4, 4, 4, 4, 1]);
  assert.deepEqual([].concat(...bySize).map((o) => o.id), ops.map((o) => o.id));
  assert.deepEqual(M.batches([], 10, 10), []);
  assert.equal(M.batches([{ op: 'upsert', c: 'x', id: 'big', set: { s: 'y'.repeat(500) } }], 100, 10).length, 1, 'one operation larger than the limit still goes, alone');
  // every batch of a 5,000-row import stays far under the 5 MB the server accepts
  const rows = Array.from({ length: 5000 }, (_, i) => '02/12/2026,SHOP ' + i + ',' + (i + 1)).join('\n'), csv = 'Date,Desc,Amount\n' + rows + '\n';
  const r = M.dryRun(emptyDb(), csv, prof(Object.assign(M.guessMapping(csv), { dateFormat: 'DD/MM/YYYY' }), { id: 'big' }));
  assert.equal(r.nNew, 5000);
  const parts = M.batches(r.ops, 1000000, 2000);
  assert.ok(parts.length >= 3);
  for (const p of parts) assert.ok(JSON.stringify({ baseRev: 1, ops: p }).length < 1100000);
  assert.equal(core.validate(apply(emptyDb(), r.ops)).ok, true);
});

test('toCsvText quotes what needs it, and the core reads it back', () => {
  const rows = [['a', 'b;c', 'd"e'], ['1', '2\n3', '']];
  const text = M.toCsvText(rows, ';');
  assert.deepEqual(core.parseCSV(text, ';'), [['a', 'b;c', 'd"e'], ['1', '2\n3', '']].map((r) => r).filter((r) => r.some((x) => x !== '')));
});

test('the dialog texts exist in both languages, with plural pairs', () => {
  const keys = Object.keys(en).filter((k) => k.startsWith('csvin.'));
  assert.ok(keys.length > 60);
  for (const k of keys) assert.ok(vi[k] && vi[k].length, 'vi ' + k);
  for (const k of keys.filter((x) => /\.one$/.test(x))) assert.ok(en[k.replace(/\.one$/, '.other')], k + ' has an .other');
});

test('an ambiguous date reads day first when the file looks European or Vietnamese, and the page can name an example', () => {
  const semi = 'Ngay;Noi dung;So tien\n01/12/2026;COFFEE SHOP;500.000,00\n03/12/2026;GRAB;250.000,00\n';
  const g = M.guessMapping(semi, { dateFallback: 'MM/DD/YYYY' });
  assert.equal(g.delimiter, ';'); assert.equal(g.decimal, ',');
  assert.equal(g.dateFormat, 'DD/MM/YYYY', 'semicolons and a decimal comma: day first even for an English page');
  const comma = 'Date,Description,Amount\n01/12/2026,COFFEE,-4.50\n03/12/2026,BUS,-2.00\n';
  assert.equal(M.guessMapping(comma, { dateFallback: 'MM/DD/YYYY' }).dateFormat, 'MM/DD/YYYY', 'no hint: the page default');
  assert.equal(M.guessMapping(semi, { dateFallback: 'MM/DD/YYYY', dateKeep: true }).dateFormat, 'MM/DD/YYYY', 'a format the user picked is kept');
  assert.deepEqual(M.dateAmbiguity(['01/01/2026', '01/12/2026', '03/12/2026']), { text: '01/12/2026', a: 1, b: 12 });
  assert.equal(M.dateAmbiguity(['01/12/2026', '13/12/2026']), null, 'one row above 12 settles it');
  assert.equal(M.dateAmbiguity(['05/05/2026', '2026-12-01']), null, 'same day and month: nothing to ask');
  assert.equal(M.guessDateFormat(['01/12/2026', '25/12/2026'], 'MM/DD/YYYY', false), 'DD/MM/YYYY');
});

test('a Vietnamese-looking file with no currency column is guessed as VND; a euro file is not', () => {
  const vn = 'Ngay;Noi dung;So tien\n01/12/2026;COFFEE;500.000,00\n13/12/2026;GRAB;1.250.000,00\n';
  assert.equal(M.guessMapping(vn, {}).currency, 'VND');
  const eur = 'Datum;Text;Betrag\n13/12/2026;SHOP;1.234,50\n14/12/2026;BUS;2,00\n';
  assert.equal(M.guessMapping(eur, {}).currency, '');
  const withCol = 'Ngay;Noi dung;So tien;Loai tien\n13/12/2026;COFFEE;500.000,00;VND\n';
  assert.equal(M.guessMapping(withCol, {}).currency, '', 'a currency column decides, so no file-wide guess');
});

test('money coming in under a debit and credit layout is counted as money in, not as unreadable', () => {
  const text = 'Date,Description,Debit,Credit\n12/13/2026,COFFEE,4.50,\n12/14/2026,PAYROLL,,2500.00\n12/15/2026,,,\n';
  const g = M.guessMapping(text, { dateFallback: 'MM/DD/YYYY' });
  assert.equal(g.mode, 'two'); assert.equal(g.cols.credit, null); assert.equal(g.creditCol, 3);
  const r = M.dryRun(core.emptyDb(), text, M.toProfile(g, { id: 'x' }), { creditCol: g.creditCol });
  assert.deepEqual([r.nNew, r.income, r.unreadable, r.skipped], [1, 1, 1, 2]);
  const r2 = M.dryRun(core.emptyDb(), text, M.toProfile(g, { id: 'x' }), {});
  assert.deepEqual([r2.income, r2.unreadable], [0, 2], 'without the unmapped credit column the row stays unreadable');
});

test('card-filtered imports keep distinct occurrences and recognize a cardless legacy key', () => {
  let db = core.emptyDb();
  const text = 'Date,Merchant,Amount,Card\n2027-01-31,SHOP,10,1234\n2027-01-31,SHOP,10,5678\n';
  const profile = { id: 'demo', cols: { date: 0, merchant: 1, amount: 2, last4: 3 } };
  for (const last4 of ['1234', '5678']) {
    const r = M.dryRun(db, text, profile, { last4 });
    assert.equal(r.nNew, 1);
    db = core.applyOps(db, r.ops, 'test').db;
  }
  assert.equal(M.dryRun(db, text, profile).nDup, 2);
  delete profile.cols.last4;
  const cardIds = { ...profile, cols: { ...profile.cols, cardId: 3 } };
  const ids = M.dryRun(core.emptyDb(), text.replace('1234', 'pm_first').replace('5678', 'pm_second'), cardIds);
  assert.deepEqual(ids.ops.map(op => op.set.importKey.split('|').at(-1)), ['card:pm_first', 'card:pm_second']);
  db.transactions = [{ id: 'txn_old', importKey: 'demo|2027-01-31|SHOP|10|' }];
  assert.equal(M.dryRun(db, 'Date,Merchant,Amount\n2027-01-31,SHOP,10\n', profile).nDup, 1);
});

test('another layout that adds a bank reference or a card column still finds the copies', () => {
  const plain = { id: 'a', skipRows: 0, sign: 'debit-negative', cols: { date: 0, merchant: 1, amount: 2 }, currency: 'USD', dateFormat: 'YYYY-MM-DD', paymentMethodId: null };
  const rich = { ...plain, id: 'b', cols: { ...plain.cols, ref: 3, last4: 4 } };
  const save = (db, text, profile) => core.applyOps(db, core.csvToOps(db, text, profile).ops, 'test').db;
  const count = (db, text, profile) => core.csvToOps(db, text, profile).ops.length;
  const old = save(core.emptyDb(), '2026-12-09,Shop,-22', plain);
  assert.equal(count(old, '2026-12-09,Shop,-22,R1,4242', rich), 0);
  assert.equal(count(old, '2026-12-09,Shop,-22,R1,4242\n2026-12-09,Shop,-22,R2,4242', rich), 1, 'one stored charge holds back one row');
  const known = save(core.emptyDb(), '2026-12-09,Shop,-22,R1,4242', rich);
  assert.equal(count(known, '2026-12-09,Shop,-22', plain), 0);
  assert.equal(count(known, '2026-12-09,Shop,-22,R2,4242', { ...rich, id: 'c' }), 1, 'two different references are two charges');
  assert.equal(count(known, '2026-12-09,Shop,-22,R1,5454', { ...rich, id: 'c' }), 1, 'two different cards are two charges');
  for (const rows of [['', 'R1'], ['R1', '']]) {
    const r = core.csvToOps(known, rows.map(ref => '2026-12-09,Shop,-22,' + ref + ',').join('\n'), { ...rich, id: 'c' });
    assert.deepEqual(r.ops.map(op => op.set.bankRef), [null], 'the row that names the reference is the copy, in either order');
    assert.deepEqual(r.lines, [rows.indexOf('') + 1]);
  }
  const euro = { ...rich, id: 'c', currency: 'EUR' };
  const held = core.csvToOps(known, '2026-12-09,Shop,-22,R1,4242\n2026-12-09,Shop,-22,R2,4242\n2026-12-09,Shop,-22,,4242', euro);
  assert.deepEqual(held.skippedReasons, [{ line: 1, reason: 'currency_mismatch' }]);
  assert.equal(held.ops.length, 2);
});
