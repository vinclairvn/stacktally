# Architecture

stacktally is a small Node.js program (Node 22 or newer, no dependencies) that serves a vanilla JavaScript interface from your own machine. All data sits in one folder, the workspace.

```
 browser UI (ui/)  ──HTTP──┐
                           ▼
 CLI (src/cli.js)  ──►  server (src/server/server.js) ──► store (src/server/store.js) ──► <workspace>/data/stacktally.json
        │                                                   ▲
        └── server is off: CLI takes the file lock itself ──┘
 every layer imports the same logic: src/core/index.js
```

## Layers

| Layer | Path | Owns |
|---|---|---|
| Core | `src/core/index.js` | The schema (`SPEC`), validation, the secret scan, `applyOps`, money and FX, renewal dates, forecasts, risk checks, CSV import and export columns. Pure functions: no DOM, no file or network access. |
| Store | `src/server/store.js` | Reading and writing the workspace: lock file, revision check, backups, atomic replace. |
| Server | `src/server/server.js` | Static files, the JSON API, the Host/Origin/token checks, the pid and port file. |
| CLI | `bin/stacktally.js`, `src/cli.js` | `bin/stacktally.js` is a guard: it checks for Node 22 in old syntax, then loads `src/cli.js`, which holds every command. The CLI parses commands, calls core and store, or sends writes to the running server. |
| Messages | `src/i18n/cli.js` | The text of the CLI, the server API, the store, the logo tools and the release guard, in English and Vietnamese. Language: workspace `settings.lang`, else `STACKTALLY_LANG`, else `en`. The core returns codes only (validation errors `{code, at, params}`, match hints, status codes); the CLI and the UI turn them into words. |
| Demo | `src/demo.js` | Builds the fictional workspace for `stacktally demo`, tests and screenshots. Refuses a folder with real data. |
| UI | `ui/index.html`, `ui/boot.js`, `ui/app.js`, `ui/app.css`, `ui/lib/`, `ui/views/` | Vanilla JS and CSS, no framework, no build step. Plain ES modules the browser imports: `boot.js` imports the core and sets `window.core`, then `app.js` (bootstrap) pulls in the rest. Shared state `S` lives in `ui/state.js`; one file per page in `ui/views/`; helpers in `ui/lib/`. The UI text is in `ui/i18n/en.js` and `ui/i18n/vi.js` (one flat key-to-text table each, `{placeholders}`, `.one` and `.other` for counts); `ui/lib/i18n.js` exports `t(key, params)`, `tn(key, n, params)` and the current language. Language: workspace `settings.lang`, else the browser language (`vi*` gives Vietnamese, anything else English); the switch is in Settings and saves `settings.lang` through the normal write path. Dates and numbers go through `ui/lib/format.js`. |

The core is a single file written as an IIFE with an ES module export at the end. The server serves it to the browser as `/core.js`, so the UI, the server, the CLI and the tests all run the same copy of the money, date and validation logic.

## Private workspace files

On first open, the store tightens access to existing data, backups, state, imports, workspace exports and logos, including their contents. A permission upgrade preserves file bytes, revisions and backup names. An existing user-chosen workspace root keeps its permissions. Store writes use owner-only directories (0700) and files (0600) on POSIX. Windows uses protected directory DACLs that grant inheritable full control to the current user, SYSTEM and Administrators. Stacktally checks the resulting permissions and refuses the operation if it cannot verify them.

The store resolves the selected workspace root to its physical path when opening it, including roots reached through a symlink, junction or mapped drive. It rejects links in the data and state directories. It reports and skips linked entries inside imports, exports, backups and logos. The server checks file identity and timestamps on subsequent reads and verifies changed entries before use.

Use a filesystem that enforces private access. FAT and exFAT volumes and SMB shares where Windows cannot set and verify the DACL are unsupported. Choose workspace and export locations where other users cannot rename or replace directories along the path. On macOS the store also removes extended ACLs that could grant access beyond the mode bits. System administrators, processes running as the same user, previously opened handles and existing copies remain outside this protection.

## Workspace layout

```
<workspace>/
  data/stacktally.json        the database (one JSON file; called data/acc.json before 0.1.0, renamed on first open)
  data/stacktally.json.lock   exists only while a write is running
  backups/             rotated by time (see cli.md) (stacktally.<time>.r<revision>.json)
  imports/             files you drop in (statements, invoices); imports/inbox is listed by `stacktally inbox`
  exports/             CSV files written by `stacktally export`
  logos/               logos added with `stacktally logo add`
  .stacktally/         server.json: pid, port, private CLI control credential, start time
```

The default workspace is `%LOCALAPPDATA%\StackTally` on Windows and `~/.stacktally` elsewhere. `--data <dir>` or the `STACKTALLY_DATA` environment variable overrides it.

## Single writer

Only two things write `data/stacktally.json`, and both go through `applyOps` in the core:

1. The **server**, when it is running.
2. The **CLI**, when no server runs for that workspace. It takes the lock file first.

If a server is running, the CLI does not write the file itself; it posts its operations to the server.

Every write does the same steps, in `applyAndWrite` in the store:

1. Take the lock file (`wx` open; a lock older than 30 seconds is treated as stale).
2. Re-read the file and compare its `meta.revision` with the revision the caller started from. A mismatch is a conflict (HTTP 409) and the caller gets the current file back.
3. Run `applyOps`, then `validate` on the result. Invalid data is never written.
4. Copy the old file to `backups/` unless the writer is `collector` and every change is to `usageObs`. These usage-only writes also skip rotation. Keep the newest 30 backups, the newest of each of the last 14 days, and the newest of each of the last 8 weeks.
5. Write a temp file and rename it over `stacktally.json`, so a crash cannot leave half a file.

`applyOps` appends one audit entry per change and raises `meta.revision` by one. Nothing edits `stacktally.json` by hand.

The core [reconciles usage readings](data-model.md#usage-readings-schema-2) in memory. The caller submits the resulting operations, including retention deletes, through this write path. Only server or CLI code can designate the writer as `collector`. The HTTP operations endpoint accepts only the UI and CLI roles. Collector usage audit entries contain the operation, record reference, actor and time without copies of the readings. The newest 200 survive. All other changes retain their ordinary audit history.

## Local server

- Binds `127.0.0.1` only. The default port is 7979; if it is busy, the next free port up to 20 ports away is used. A busy port belongs to another program and is left alone.
- Every request must carry a `Host` of `127.0.0.1:<port>` or `localhost:<port>`, and any `Origin` must be the same. This blocks other websites and DNS rebinding.
- The CLI reads the port and a fresh 32-byte control credential from the private state file. It challenges the listener with a random 16-byte nonce, checks its HMAC-SHA256 proof, and uses the same connection to send `x-stacktally-token`. It checks the workspace path before sending operations.
- Each browser launch gets a single-use code in the URL fragment. The page removes it from browser history, exchanges it within 60 seconds and keeps its browser credential in origin-scoped local storage. Workspace API requests carry `x-stacktally-auth`. The client uses relative API paths and refuses redirects. A restart invalidates both credentials and all pending codes.
- On macOS and Linux the opener receives a random HTML filename inside the private state folder. The owner-only file redirects to the pairing URL and is removed after 60 seconds or on the next open. Windows passes the URL to its own URL handler (`rundll32 url.dll,FileProtocolHandler`). With `--no-open`, the CLI prints the link in the user's terminal.
- A live process recorded in workspace state reserves the workspace. If the listener cannot prove possession of the current control credential, the CLI uses public health information to identify older servers. Close the old server window or stop the unverified process before starting another server.
- Workspace reads and writes require authentication. Every write also needs `x-stacktally: 1`. The server issues no cookies. An unpaired visitor sees instructions to run `stacktally open`.
- No CORS, no default password, no CDN, no remote fonts, no analytics. The page is served with a Content-Security-Policy that allows only its own origin.
- Responses are `no-store`.

### API

| Method and path | Purpose |
|---|---|
| `GET /api/health?nonce=…` | Public discovery challenge returning only `{ name, proof }` |
| `GET /api/control` | CLI-only PID, version and workspace path |
| `POST /api/pair/new` | CLI-only issuance of a fresh bootstrap code |
| `POST /api/pair` | Exchanges `{ code }` exactly once for a browser credential |
| `GET /api/logos/<slug>.svg` | Authenticated, validated workspace SVG |
| `GET /api/info` | Version, server start time (`startedAt`) and workspace facts (data folder, backup count, `.env` present) |
| `GET /api/rev` | Current `meta.revision` |
| `GET /api/db` | The database text, its revision, and validation errors |
| `POST /api/ops` | Body `{ ops, baseRev, by }`. Returns `{ text, rev, changes }`; 409 on a stale revision, 422 on invalid data, 423 when locked |
| `GET /api/backups` | The backup list, newest first (`file`, `at`, `revision`, `bytes`), and the keep numbers (last 30, daily 14 days, weekly 8 weeks) |
| `POST /api/restore` | Body `{ file, baseRev }`, a name from the backup list (anything else is 404). Checks the confirmed revision under the write lock (409 on mismatch), flushes a safety copy, then restores at a higher revision |
| `POST /api/wipe` | Body `{ confirm: "delete", baseRev }` (400 without it). Checks the confirmed revision under the write lock (409 on mismatch), flushes a safety copy, then writes an empty workspace at the next revision and keeps `settings.lang` |
| `GET /api/usage` | Tool availability, capabilities, localized `writes` disclosures, candidate names and IDs (`linked` for a home in use), sources, check results and pending account choices. `live` carries observed windows with their account, time, source and allowance. `turns` gives today and the last seven workspace days per account, including the count of turns with unknown tokens. Claude Code links include `statusLineInstalled`. |
| `POST /api/usage/preview` | Pass `{ adapter, candidate }` for Codex or `{ adapter: "claude-code" }`. Returns `{ previewId, display, windows, code }`. |
| `POST /api/usage/link` | Pass `{ previewId, accountId, baseRev }` to save the link and any initial reading together. |
| `POST /api/usage/refresh` | Pass `{}` for all active links or `{ source }` for one. Concurrent requests share the run for each source. A manual check within ten seconds reuses its result. An account choice can be reused only while its question is available. Returns `{ results }`. |
| `POST /api/usage/unlink`, `POST /api/usage/pause` | Both take `{ source, baseRev }`. Pause also takes `on`, false to pause and true to resume. |
| `POST /api/usage/assign` | Pass `{ unsure, accountId, baseRev }` for a pending reading. |
| `POST /api/usage/statusline` | Preview with `{ action: "preview", source }`. Add `expect` (`install` or `remove`) to be refused, without replacing the previous preview, when the settings call for the other action. Send the same source, the returned action (`install` or `remove`), `previewId` and `confirm: "install"` to apply. A preview works once, expires after five minutes and replaces the previous preview for this link. |
| `POST /api/chat/open` | Body `{ source }`. Starts the linked tool, checks the login and returns `{ chat, accountId, models, instructionFiles }`. `chat` is a random 256-bit key: every other chat request needs it, so another tab cannot read or continue the conversation. |
| `POST /api/chat/send` | Body `{ chat, text, model, request, share? }`. Repeating a `request` id never sends twice. `share` is the digest of the data text from `/api/chat/share`, sent along with the question; 409 when the data changed. Returns `{ after }`. |
| `POST /api/chat/stream` | Body `{ chat, after }`. Newline-delimited JSON events after that number. Ends when no turn is running. |
| `POST /api/chat/stop`, `POST /api/chat/close` | Body `{ chat }`. End the running answer, or the conversation and its program. |
| `POST /api/chat/share` | Returns `{ text, digest, refs, rev }`: the exact workspace text that would be sent (`core.chatShare`), and, for the tab only, the map from the short codes in that text (`p1`, `a2`…) to records and the revision it was read at. |
| `POST /api/shutdown` | Stop with the CLI credential, or with a paired browser and `{ confirm: "stop" }`. The response goes out before the server drains active requests. |

Usage requests accept JSON up to 8 KiB. The server lists Codex home names without opening their contents. Only server-issued candidate IDs select a home. Status checks start no programs. After the user reviews the disclosure and presses Connect, the preview checks the selected tool with `--version`. A Codex preview then runs the user's Codex, which contacts OpenAI using its own login. Email and plan are returned once for display. Only the normalized reading and selected home wait in memory for five minutes. Claude Code preview checks the local login with `claude auth status --json` and displays email and plan once. Only a hash of organization and email is kept. Each check runs `claude -p /usage` with fixed arguments, no user settings, no MCP servers and no tools. This built-in command calls no model. Claude Code saves the fetched quota in `.claude.json` within about a second and then scans its session logs, so stacktally stops it once the saved time moves forward (15 seconds at most). The saved entry counts only when its account ID is the one signed in. If nothing new arrives, the old entry keeps its own time, so the page shows its real age. Readings from the status line are still accepted.

The page saves the Claude Code link before previewing the command because the command includes the source ID. Closing the preview leaves setup available on the link. After confirmation the server records a hash of the installed command in the private workspace state. The page checks that command again before offering removal and unlinks after removal. If the command has changed, the page explains why it left the settings alone and still unlinks.

A folder named `.claude-<name>` in the user folder that holds a `.claude.json` is a Claude login of its own. Its link runs Claude Code with `CLAUDE_CONFIG_DIR` set to that folder, reads that folder's `.claude.json` and has no status line. `POST /api/usage/signin` first looks for that login among the folders that are not linked. Otherwise it creates a folder and starts the installed, unmodified `claude auth login` or `codex login` in it (a link that was signed out is signed in again in its own folder); the program opens the browser and stores the token itself, and stacktally discards its output. `GET /api/usage` reports the sign-in as `waiting`, `done`, `other` (a different account signed in: it is signed out again) or `failed`. It stops after ten minutes or when the dialog closes, and an unfinished sign-in removes the folder it created. One link of the usual folder serves every login used there. Each check asks `claude auth status` who is logged in and finds the account with that login email at the same provider. A reading counts only when it was taken between two checks that saw the same login; the first one after a switch is dropped. When its weekly reset is another account's, a person is asked. A login whose email is on no account, or on several, reports `identity_changed` (or asks, for a link saved without an identity).

The private `.stacktally/usage.json` holds local home selections, link fingerprints, check times, result codes and failure counts. The server and CLI store a status line preview ID, expiry, action and digest here. Confirmation checks both the settings and proposed replacement under the sidecar lock. Wiping clears permission to collect. Restored and imported sources start paused. A database without the matching local link cannot start a collector. The server checks enabled sources at startup and every 15 minutes. It skips recent Codex checks on restart and backs off to hourly after three consecutive Codex failures. Each tick still accepts new Claude inbox files. A number under a minute old is not fetched again, and after a Claude Code try that brought nothing the timer waits an hour. An open, visible Today or AI page also requests a refresh when the last check is over five minutes old and did not fail. Concurrent requests share a collection. A revision race triggers one reconciliation against fresh data. Closing the server aborts running tools.

Chat routes accept only a paired browser, never the CLI credential. `src/server/chat.js` keeps at most three conversations in memory, one tool process each, and ends them after 15 idle minutes or when the server closes. Closing a tab does not stop an answer and a reload reads it again; neither sends the question again. A turn writes token counts once, and one quota read follows it.

The assistant cannot write. It may end an answer with one `<stacktally-change>` block that names records by the short codes of the text it read (`core.chatGuide` tells it how). The tab turns the block into upsert ops with `core.chatProposal`: only records with a code or created in the same block, only the fields in `core.FIELDS` that hold text, numbers, dates, money, yes/no, a fixed value or a code, no delete and no settings, and the result must pass `validate`. The person sees each field before and after and presses Apply; the ops then go through the normal write path with Undo. A proposal read from older data than the tab has is refused.

The status line streams the original bytes to the user's command with backpressure. It collects only inputs up to 256 KiB. It checks the local sidecar for an enabled push link under the same lock and atomically publishes only the source ID and normalized reading in `.stacktally/usage-inbox/`. The server checks the source and reading before applying it. Ambiguous readings wait in server memory for assignment. On Windows, `MSYSTEM` selects Git Bash by absolute path. Otherwise the wrapper uses Windows PowerShell without profiles or interactive prompts. The wrapper passes raw stdin to the shell and forwards stdout and exit status.

After confirmation, Stacktally keeps a private sibling copy of existing Claude settings and replaces just the command token. The wrapper stores that token in base64url so removal can restore the original JSON escapes. A missing entry uses a separate `null` marker and a silent command. Removal deletes just the added entry. A missing settings file starts as `{}` and is created exclusively in the existing Claude folder. The preview digest distinguishes a missing file from an existing empty object.

Static routes (GET only; anything else gets 405):

| Path | File |
|---|---|
| `/` and `/index.html` | Public app shell |
| `/boot.js` | `ui/boot.js` |
| `/app.js` | `ui/app.js` |
| `/<name>.js`, `/lib/<name>.js`, `/views/<name>.js` | the same path under `ui/` (name is `a-z0-9-` only, so no path leaves `ui/`) |
| `/app.css` | `ui/app.css` |
| `/core.js` | `src/core/index.js` |
| `/assets/*` | files under `assets/` (brand, fonts, bundled logos) |
| `/logos/<slug>.svg` | Bundled logo from `assets/logos/` |

Unknown routes return 404 after any applicable authentication checks.

## UI

The UI loads the database text from `/api/db`, keeps it in memory, and computes every number through the core. Edits become operations sent to `/api/ops` with the revision they started from. On a conflict the UI rebases its pending operations onto the newer file (`rebase` in the core) and asks only when the same field changed on both sides.

Design rules for the UI are in [AGENTS.md](../AGENTS.md).

## Release and CI

`.github/workflows/ci.yml` runs the tests and the release guard on Ubuntu, Windows and macOS (Node 22), then packs the package, installs the tarball in an empty folder and runs `stacktally --help`. Pushing a tag `v*` runs `.github/workflows/release.yml`. It first checks that the tagged commit is on `main` and that every CI job (one per OS in the `ci.yml` matrix) passed on that exact commit (`scripts/release-ci.js`); otherwise it stops. Then tests, then `stacktally-<version>.zip` (bin, src, ui, assets, README, LICENSE, CHANGELOG, `.github/SECURITY.md`) attached to a GitHub Release with the CHANGELOG section as notes. Nothing is published to npm.

## Tests

`npm test` runs `node --test "test/*.test.js"`: core logic, risk checks, the server (headers, token, conflicts, broken file, busy port), the store and the data-file migration, messages and languages, the demo workspace, and the release guard. Server tests start a real server on a temporary workspace.

## Release guard

`npm run check:clean` lists every file git would commit and scans it for secret patterns. With `--private <workspace>` it also reads identifiers from a real workspace at run time (emails, handles, domains, last 4 digits of cards) and fails if any appear in the repo. Those identifiers are never written anywhere. With `--history` it scans every file version in every commit and every commit message instead of the working tree. Hits print as `commit:file:line` and never show the matched text. `--repo <folder>` scans another repository (the tests use it).

## Reminders and outbound requests

The running server checks at startup and every 15 minutes. Core builds renewal, domain auto-renewal, undecided trial and usage reminders from the workspace clock and alert days. Titles omit account identifiers. A financial reminder contains a plan or domain name, date and available amount. For any provider, a reset reminder gives the time the limit was due to reset. A program reading at or above `usageReadyMaxPct` (default 90) generates one generic threshold reminder per account and reset cycle. When the reset time is unknown, a reading below the threshold ends the cycle. Only local claim keys contain account IDs.

With desktop, ntfy or webhook enabled, the server delivers to each selected channel. Otherwise a permitted browser tab can deliver while open. Authenticated `GET /api/reminders/sent` lists local claim keys. `POST` with `{ "key": "…" }` checks current eligibility and reserves one key under a lock. Both paths use the same durable claim before attempting delivery. The server records each channel's result in that claim: `sent`, `retry`, `failed` or `unknown`. A channel that failed before the request left the machine (DNS, connection refused, unreachable) or got 408, 425, 429 or 5xx is tried again on the next check, every 15 minutes, up to 3 attempts in all, while the reminder is still due; after that it is `failed`. A channel that got any other HTTP error is `failed` at once. A timeout, a shutdown or a crash during delivery may have reached the receiver, so that attempt is `unknown` and never repeated. A channel that succeeded is never sent again, even when another channel is retried. Exactly-once delivery is not promised: a retry after a 5xx can repeat a message the receiver did process, and an `unknown` attempt may never have arrived. A browser claim stays claimed whatever happens in the tab. The log in `data/reminders-sent.json` holds at most 500 claims for up to 120 days. When all 500 are still due, new reminders wait for space.

Desktop uses a local OS utility. Settings shows an example before enabling either HTTPS destination. ntfy receives a plain-text POST containing the title and body. The webhook receives a JSON POST with only `title`, `body`, `at` (event time in ISO 8601) and `kind`. The test button posts the displayed fictional example to the saved channels after checking the workspace revision. The local status and test routes share the normal session and write protections.

The optional release check sends a GET to `https://api.github.com/repos/vinclairvn/stacktally/releases/latest` with User-Agent `stacktally/<version>`. The server and doctor share an atomic attempt timestamp in `.stacktally/update-check.json`, including failed attempts. They can report a newer release and link to its GitHub page. All notification channels and release checks default to off. Outbound requests reject redirects. The only other request stacktally makes itself is the CLI logo download you run. A Codex preview or an enabled Codex link also leads to one: stacktally starts your own Codex, and Codex contacts OpenAI (see the usage requests above).
