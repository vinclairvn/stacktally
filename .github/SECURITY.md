# Security

## What stacktally protects

- **Local only.** The server listens on `127.0.0.1`. It checks the `Host` and `Origin` headers, so other websites and DNS-rebinding tricks cannot call it. Every write needs the session token the server makes at start (an HttpOnly, SameSite=Strict cookie for the browser; the CLI reads it from the data folder). There is no default password and no CORS.
- **No secrets in the data.** `validate` rejects field names and values that look like passwords, API keys, tokens, cookies, recovery codes, full card numbers, CVV or PIN. Cards keep only the last 4 digits and expiry month.
- **One writer.** Only the server (or the CLI holding the file lock when the server is off) writes `data/stacktally.json`. Each write re-checks the revision, validates, copies the old file to `backups/` and swaps in a temp file, so a crash never leaves half a file.

## Data piled in one place

A tracker like this is, by design, a map of your accounts: which email logs into what, which card pays what, which registrar holds which domains. Keep that map away from the keys:

1. **Never keep passwords next to the data folder.** Use a password manager (Bitwarden, KeePassXC, 1Password). stacktally warns you if it sees a `.env` file in the data folder. It checks only that the file exists and never opens it.
2. **Keep a backup on another disk.** `backups/` sits next to your data, so a dead disk or ransomware takes both. Copy an encrypted backup to a USB drive or another disk. Automatic off-disk backup is not built yet; it is tracked as an open issue.
3. **Keep code and data apart.** Never put your data folder inside a git repository you push. `.gitignore` blocks `data/`, `backups/`, `imports/` and `.env`, and `npm run check:clean` scans files before a release.
4. **Screenshots leak too.** Use the demo workspace (`stacktally demo`) for screenshots you share.

The **Rủi ro dồn một chỗ** (concentration risks) panel in the app and `stacktally risks` check your own data for the same pattern: one email logging into many accounts, a recovery email that is the login email itself, one card paying most of your recurring costs, one registrar login holding many domains.

## Known limitations

- **The server trusts every process on the same machine.** It listens on `127.0.0.1` and checks `Host`, `Origin` and a session token, but any program running on your computer can read the token file in the data folder or call the local port. On a shared computer with several user accounts, another local user could read your workspace while stacktally is running. Use stacktally on a computer you do not share, or keep the data folder private to your own account. A fix is planned and tracked in a GitHub issue.

## Reporting a vulnerability

Open a private security advisory on GitHub (Security → Report a vulnerability). Please do not open a public issue for a security problem.
