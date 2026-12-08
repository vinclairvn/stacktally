// stand-in, replaced at merge
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

export function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

export function writePrivateFile(file, text, { exclusive = false } = {}) {
  const target = exclusive ? file : file + '.' + randomUUID();
  const fd = fs.openSync(target, 'wx', 0o600);
  try {
    try { fs.writeFileSync(fd, text); } finally { fs.closeSync(fd); }
    if (!exclusive) fs.renameSync(target, file);
  } catch (e) {
    fs.rmSync(target, { force: true });
    throw e;
  }
}
