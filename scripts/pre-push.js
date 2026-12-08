#!/usr/bin/env node
// Git supplies local-ref local-oid remote-ref remote-oid on stdin, one update per line.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scanner = fileURLToPath(new URL('./check-clean.js', import.meta.url));
const privateDir = process.env.STACKTALLY_PRIVATE_DIR;
const base = [scanner, '--repo', process.cwd(), ...(privateDir ? ['--private', privateDir, '--require-private'] : [])];
function check(...args) {
  const child = spawnSync(process.execPath, [...base, ...args], { stdio: 'inherit' });
  if (child.status !== 0) process.exit(child.status || 2);
}

const input = fs.readFileSync(0, 'utf8').trimEnd();
for (const line of input ? input.split(/\r?\n/) : []) {
  const parts = line.split(' ');
  const [localRef, local, remoteRef, remote] = parts;
  const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
  if (parts.length !== 4 || !oid.test(local) || !oid.test(remote) || !remoteRef.startsWith('refs/')) {
    console.error('Invalid pre-push input');
    process.exit(2);
  }
  if (/^0+$/.test(local)) continue; // Deletion sends no objects.
  const range = /^0+$/.test(remote) ? local : remote + '..' + local;
  check('--release', '--identity', '--range', range, '--history', '--refs', local, '--push-ref', remoteRef);
  if (localRef.startsWith('refs/') && localRef !== remoteRef) check('--identity', '--push-ref', localRef);
}
if (input) check();
