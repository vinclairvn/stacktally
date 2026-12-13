# Security

## What stacktally protects

- **Local browser pairing.** The server listens on `127.0.0.1` and checks Host and Origin. A CLI with access to the private workspace state file verifies the listener's HMAC proof and obtains a single-use code. The browser has 60 seconds to exchange that code. Its credential stays in local storage for that origin, including the port, and is sent only on explicit API requests. Workspace data and custom logos require authentication. Writes also require the CSRF header. Restarting invalidates the credentials and pending codes.
- **No secrets in the data, with one exception.** `validate` rejects field names and values that look like passwords, API keys, tokens, cookies, recovery codes, full card numbers, CVV or PIN. Cards keep only the last 4 digits and expiry month. The exception is the ntfy and webhook URLs you enter for reminders: they may contain a secret token, and they are saved as you typed them in `data/stacktally.json`, so every copy in `backups/` holds them too. Settings shows them masked, JSON exports and the audit log leave them out, and restoring a backup or replacing the workspace from a file turns reminders off and drops the URLs, so an old destination never comes back by itself. To remove a URL, turn that channel off in Settings, clear the URL and save. That save copies the previous file, URL included, into `backups/` like every save does, so the URL stays in older backups until they rotate out or you delete them.
- **One writer.** Only the server (or the CLI holding the file lock when the server is off) writes `data/stacktally.json`. Each write re-checks the revision, validates, copies the old file to `backups/` and swaps in a temp file, so a crash never leaves half a file.

## What leaves your machine

This list is the contract; a new network feature must be added here and to the reviewed call sites in `test/network-boundary.test.js`. That test is a source-level guard, not a network sandbox: it fails when a known way of making a request (`fetch`, the `http`, `https`, `net`, `tls` and `dgram` modules, `WebSocket`, `undici`, `curl`, `wget`) appears outside a reviewed call site. It cannot catch every way code could reach the network, and it does not check where a reviewed call site sends data; code review does that.

Everything below is off until you turn it on in Settings or run the command yourself. The browser and the server talk over `127.0.0.1` only.

| Feature | Turned on by | Sends | To |
|---|---|---|---|
| Desktop notification | Settings → reminders | Nothing over the network. The title and body go to your OS notification tool. | Your computer |
| ntfy reminder | Settings → reminders, with an HTTPS URL you enter | Plain text: reminder title and body (plan or domain name, due date, amount) | The ntfy URL you entered |
| Webhook reminder | Settings → reminders, with an HTTPS URL you enter | JSON with `title`, `body`, `at`, `kind` only | The webhook URL you entered |
| Update check | Settings → enable update checks | A GET with User-Agent `stacktally/<version>`. No workspace data. | `api.github.com` (stacktally releases) |
| Logo download | You run `stacktally logo add` | A GET for the logo you name | `cdn.jsdelivr.net` or `thesvg.org` only |
| Codex quota | Preview a Codex home or enable a linked source | Stacktally starts your own Codex. Codex contacts OpenAI with your login to read account and rate limits. Codex may update login state, local databases, logs and session metadata in that home. | OpenAI |
| Claude Code quota | Confirm the status line link | No network request from Stacktally. It reads only the quota numbers Claude Code supplies to the status line. After confirmation it changes only the `statusLine` entry and keeps a private copy of any existing settings file. Your own command still receives its original input. | Your computer |

Reminder titles leave out account emails and card numbers. The saved ntfy and webhook URLs can contain a secret token: Settings shows them masked, and failed deliveries never print the URL. Request details are in [docs/architecture.md](https://github.com/vinclairvn/stacktally/blob/main/docs/architecture.md#reminders-and-outbound-requests).

## Data piled in one place

A tracker like this is, by design, a map of your accounts: which email logs into what, which card pays what, which registrar holds which domains. Keep that map away from the keys:

1. **Never keep passwords next to the data folder.** Use a password manager (Bitwarden, KeePassXC, 1Password). stacktally warns you if it sees a `.env` file in the data folder. It checks only that the file exists and never opens it.
2. **Keep a backup on another disk.** `backups/` sits next to your data, so a dead disk or ransomware takes both. Copy an encrypted backup to a USB drive or another disk. Automatic off-disk backup is not built yet; it is tracked as an open issue.
3. **Keep code and data apart.** Never put your data folder inside a git repository you push. `.gitignore` blocks `data/`, `backups/`, `imports/` and `.env`, and `npm run check:clean` scans files before a release.
4. **Screenshots leak too.** Use the demo workspace (`stacktally demo`) for screenshots you share.

The **Rủi ro dồn một chỗ** (concentration risks) panel in the app and `stacktally risks` check your own data for the same pattern: one email logging into many accounts, a recovery email that is the login email itself, one card paying most of your recurring costs, one registrar login holding many domains.

## Known limitations

- **OS account access.** Pairing relies on the workspace files and browser profile being private. Programs running as the same OS user that can read those files, and administrators or root, can access the workspace. On Windows the one-time code is passed directly to Explorer, whose command line is visible to the same user and administrators. On Linux and macOS the opener receives the path of an owner-only redirect file. The CLI prints the URL in the user's terminal with `--no-open` or if the opener fails to launch. Anyone who obtains the code before use or expiry can pair for the lifetime of that server.

## Reporting a vulnerability

Open a private security advisory on GitHub (Security → Report a vulnerability). Please do not open a public issue for a security problem.
