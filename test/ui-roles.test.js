// Rule: elements with the same role have the same height, font size, padding, border and lip. ui/app.css declares one token set per role
// (the table in the comment at the top of :root) and the role's own rules read it. This test keeps that true: the tokens exist, the role rules use them,
// and no other rule re-sizes a role element with a literal number.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const raw = fs.readFileSync(new URL('../ui/app.css', import.meta.url), 'utf8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
const root = css.slice(css.indexOf(':root{'), css.indexOf('[data-theme=dark]{'));
const rules = [...css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ sels: m[1].split(',').map((x) => x.trim()), body: m[2] }));
const has = (sel, token) => rules.some((r) => r.sels.includes(sel) && r.body.includes('var(' + token + ')'));

// selector -> the tokens its rule must read
const ROLES = {
  '.chip': ['--h-chip', '--fs-chip', '--px-chip'],
  '.cnt': ['--h-chip', '--fs-chip', '--px-chip'],
  '.fchip': ['--h-filter', '--fs-filter', '--px-filter'],
  '.regtabs button': ['--h-filter', '--fs-filter', '--px-filter'],
  '.btn': ['--h-btn', '--fs-btn', '--px-btn'],
  '.btn.sm': ['--h-btn-sm', '--fs-btn-sm', '--px-btn-sm'],
  '.btn.quiet': ['--h-btn-link', '--px-btn-link'],
  '.btn.txt': ['--h-btn-link', '--px-btn-link'],
  '.linkbtn': ['--h-btn-link'],
  '.viewsw': ['--h-seg'], '.seg3': ['--h-seg'], '.ab-seg': ['--h-seg'],
  '.utabs button': ['--h-seg', '--fs-seg', '--px-seg'], '.viewsw button': ['--h-seg', '--fs-seg', '--px-seg'], '.seg3 button': ['--h-seg', '--fs-seg', '--px-seg'], '.ab-seg button': ['--h-seg', '--fs-seg', '--px-seg'],
  '.fsel': ['--h-select', '--fs-select', '--px-select'], '.lsel': ['--h-select', '--fs-select', '--px-select'],
  '.tq': ['--h-search', '--fs-select', '--px-select'],
  '.ib': ['--h-ib', '--fs-ib'], '.x': ['--h-ib', '--fs-ib'],
  '.form input': ['--h-field', '--fs-field', '--px-field'], '.form select': ['--h-field', '--fs-field', '--px-field'], '.search input': ['--h-field', '--fs-field']
};

test('every role token is declared once in :root', () => {
  const names = new Set(Object.values(ROLES).flat());
  for (const n of names) assert.match(root, new RegExp(n + ':\\d+(\\.\\d+)?px'), n + ' is declared in :root');
  assert.equal(new Set(Object.values(ROLES).flat().filter((n) => !n.startsWith('--px'))).size > 10, true);
});

test('the main role rules read their tokens', () => {
  for (const [sel, tokens] of Object.entries(ROLES)) for (const t of tokens) assert.ok(has(sel, t), sel + ' reads ' + t);
});

test('no rule gives a role element its own height or font size', () => {
  const roleLast = new Set(['.chip', '.cnt', '.fchip', '.btn', '.ib', '.tq', '.fsel', '.lsel', '.viewsw', '.seg3', '.ab-seg', '.linkbtn', '.gchip']);
  const bad = [];
  for (const r of rules) {
    const m = /(?:^|;)\s*(height|font-size)\s*:\s*([^;}]+)/g; let x;
    while ((x = m.exec(r.body))) {
      if (x[2].includes('var(')) continue;
      for (const s of r.sels) {
        const last = s.split(/[\s>+~]+/).pop().replace(/:[a-z-]+(\([^)]*\))?/g, '');
        if (roleLast.has(last) || /^\.btn(\.(sm|pri|quiet|txt|ghost|danger|keep|go))+$/.test(last) && !/\.opt/.test(last)) bad.push(s + '{' + x[1] + ':' + x[2].trim() + '}');
      }
    }
  }
  assert.deepEqual(bad, [], 'size a role through its tokens, not in a one-off rule');
});

test('colour carries status or group only: the AI card has no "recommended" lip or ring', () => {
  assert.ok(!/\.cl\.pick/.test(css), 'no .cl.pick rule');
  const lip = rules.filter((r) => r.sels.some((s) => /^\.cl\b/.test(s)) && /box-shadow/.test(r.body));
  for (const r of lip) assert.ok(r.body.includes('var(--lip-c'), 'the card lip is the status colour: ' + r.sels.join(','));
});

test('network logos sit on a light tile in the dark theme', () => {
  assert.ok(rules.some((r) => r.sels.includes('[data-theme=dark] .card-chip img') && /background:#fff/.test(r.body)));
});

test('a view switch is the .utabs tab component; the boxed segment is only for choices that change data, layout or settings', () => {
  const dir = new URL('../ui/', import.meta.url);
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = new URL(e.name + (e.isDirectory() ? '/' : ''), d); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js')) files.push(p); } };
  walk(dir);
  for (const f of files) assert.ok(!/class="tabs"/.test(fs.readFileSync(f, 'utf8')), 'no boxed .tabs in ' + f.pathname);
  assert.ok(!css.includes('.tabs{') && !/(^|[,\s])\.tabs\b/.test(css.replace(/\.(reg|u)tabs/g, '')), 'no dead .tabs rule');
  const arrange = fs.readFileSync(new URL('../ui/arrange.js', import.meta.url), 'utf8'), chips = fs.readFileSync(new URL('../ui/lib/chips.js', import.meta.url), 'utf8');
  assert.ok(arrange.includes('class="ab-seg"') && chips.includes('class="seg3"'));
  assert.ok(rules.some((r) => r.sels.includes('.seg3') && r.sels.includes('.ab-seg')), 'seg3 and ab-seg share one box rule');
  assert.ok(rules.some((r) => r.sels.includes('.seg3 button') && r.sels.includes('.ab-seg button')), 'seg3 and ab-seg share one button rule');
});

test('five font sizes, three logo sizes and one set of row heights: no rule outside :root brings its own', () => {
  const body = css.slice(css.indexOf('*{box-sizing'));
  assert.deepEqual([...body.matchAll(/font-size:\s*([^;}]*\d(?:\.\d+)?px[^;}]*)/g)].map((m) => m[1]), [], 'a literal font size');
  assert.deepEqual([...root.matchAll(/--(fs(?:-sm|-h3|-h2|-big)?):/g)].map((m) => m[1]), ['fs-sm', 'fs', 'fs-h3', 'fs-h2', 'fs-big']);
  const sized = rules.filter((r) => r.sels.some((s) => /(?<!sh-ic)\.(logo|tile)(\.\w+)*$/.test(s)) && /(?:^|;)\s*(width|height):\d|--ts:\d/.test(r.body));
  assert.deepEqual(sized.map((r) => r.sels.join()), [], 'a literal logo size');
  for (const s of ['.rw', '.lr', '.trow', '.cd-r', '.aq-r']) assert.ok(has(s, '--h-row'), s);
  assert.ok(has('.rw.slim', '--h-row-s'));
});
