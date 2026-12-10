import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const review = 'Document the new network use in .github/SECURITY.md "What leaves your machine" and add it to the allowlist.';

// A source-level guard, not a network sandbox: it catches known request APIs outside the reviewed call sites,
// not every way to reach the network, and not where a reviewed site sends data.
// Remove each reviewed site once. A second call in the same module still needs review.
const sites = {
  'src/server/logos.js': ['fetch: request = fetch } = {}', "await request(u.href, { signal, redirect: 'manual',"],
  'src/server/reminders.js': [
    'fetch: request = fetch, signal', 'fetch: request = fetch, notify',
    'fetch: request, signal: stop.signal',
    "await request(RELEASE, { method: 'GET',", "await request(n[channel].url, { method: 'POST',",
  ],
  'src/server/server.js': [
    "import http from 'node:http'",
    "http.request({ hostname: '127.0.0.1', port: info.port, path, agent, ...options },",
  ],
  // pairing.test.js exercises apiRequest's path validation and same-origin fetch options.
  'ui/lib/api.js': ['const r = await fetch(path, init);'],
  'ui/lib/ill.js': ["fetch('assets/illustrations/' + n + '.svg', { cache: 'force-cache' })"],
};

const networkReferences = [
  /\bfetch\b/,
  /\b(?:https?|net)\s*\.\s*(?:get|request|connect|createConnection)\b/,
  // Check imports as well as calls so a local alias still triggers review.
  /\b(?:from|import|require)\s*\(?\s*['"](?:node:)?(?:https?|net|tls|dgram|undici)(?:\/[^'"]*)?['"]/,
  /\b(?:WebSocket|dgram|undici)\b/,
  // Includes shell strings and argument arrays supplied to child_process.
  /\b(?:curl|wget)\b/i,
];

function* sources(folder) {
  for (const entry of fs.readdirSync(new URL(folder, root), { withFileTypes: true })) {
    const name = folder + entry.name;
    if (entry.isDirectory()) yield* sources(name + '/');
    else if (entry.isFile() && name.endsWith('.js')) yield name;
  }
}

test('outbound network sites are reviewed and UI fetches use local paths', () => {
  for (const folder of ['src/', 'ui/']) {
    for (const name of sources(folder)) {
      let source = fs.readFileSync(new URL(name, root), 'utf8');
      for (const site of sites[name] || []) source = source.replace(site, '');
      if (folder === 'ui/') {
        source = source.replace(/\bfetch\s*\(\s*(['"])(\/api\/(?:[a-z0-9-]+\/)*[a-z0-9-]+(?:\.svg)?)\1\s*(?=[,)])/g, '');
      }
      // Modules that take fetch as an injected `request` also need their alias calls reviewed.
      const rules = ['src/server/reminders.js', 'src/server/logos.js'].includes(name) ? [...networkReferences, /\brequest\s*\(/] : networkReferences;
      for (const rule of rules) {
        const match = rule.exec(source);
        if (match) assert.fail(name + ':' + source.slice(0, match.index).split('\n').length + ' ' + review);
      }
    }
  }
});
