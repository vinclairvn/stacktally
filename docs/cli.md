# Command line

```
node bin/stacktally.js [command] [--data <dir>] [--json]
```

From a clone use `node bin/stacktally.js`. Through npx it is `npx github:vinclairvn/stacktally [command]`. At the top of the repository and of the release zip, `start.cmd` / `start.sh` and `stop.cmd` / `stop.sh` wrap `start` and `stop`. The examples below write `stacktally` for whichever way you run it.

## Workspace

Every command works on one workspace folder, chosen in this order:

1. `--data <dir>`
2. the `STACKTALLY_DATA` environment variable
3. `%LOCALAPPDATA%\StackTally` on Windows, `~/.stacktally` elsewhere

The data file is `data/stacktally.json`. Commands other than `open`, `start`, `demo`, `stop`, `status` and `help` need it to exist. Run `stacktally` once to create an empty workspace, or run `stacktally demo` for a fictional one.

A workspace from before the rename holds `data/acc.json`. The first command that opens it copies it into `backups/`, renames it to `data/stacktally.json` and prints one line to stderr. If both files exist, the command stops with an error and changes nothing.

## Commands

Every command accepts `--json`. Messages are English unless `settings.lang` or `STACKTALLY_LANG` says `vi`.

| Command | What it does |
|---|---|
| `stacktally` / `open` | Start the local server and open the browser |
| `stacktally start [--port N] [--no-open]` | Run the server and keep this window open |
| `stacktally stop` / `status` / `doctor` | Stop it, show its state, check the setup |
| `stacktally demo` | Build a fictional workspace in your user folder (`StackTally-demo`) and open it |
| `stacktally validate` | Check all data |
| `stacktally apply ops.json [--dry]` | Write a batch of changes (backed up and logged) |
| `stacktally find <text>` | Find records |
| `stacktally summary` | AI quota, charges in the next 30 days, this month's spend, risks |
| `stacktally risks` | Where too much depends on one place |
| `stacktally import-csv <profile> <file.csv>` | Import a bank statement |
| `stacktally match` | Suggest matches between bank transactions and plans |
| `stacktally export <table>` | Export CSV (`ledger`, `subscriptions`, `domains`, `accounts`, `websites`) |
| `stacktally inbox` / `backups` | Files waiting to import / list backups |
| `stacktally logo list` / `logo add <provider>` | Providers without a logo / download one logo |

With the npx form, put the command after the package: `npx github:vinclairvn/stacktally summary`.

## AI usage

`stacktally usage` shows each account's windows, reset times in UTC, age in minutes, reading source and link IDs. All management commands accept `--data` and `--json`. They use the authenticated server when running. Otherwise they use the workspace locally.

| Command | Effect |
|---|---|
| `usage link codex <account-id> [--candidate .codex-work] [--yes]` | Check the Codex version. Use the default Codex home or choose a folder by name. Your Codex contacts OpenAI with your login and may update its own files. The command shows the login and quota it found and asks before it saves the link. `--yes` links without asking; without a terminal or with `--json` it is required, else the command stops with `need_confirm`. |
| `usage link claude-code <account-id> [--candidate .claude-work]` | Check the Claude Code version and link its usual login, or the login in a folder of its own (see below). |
| `usage statusline preview --source <id>` | Show the preview ID and proposed change to the Claude Code status line. A missing command appears as `null` in JSON. |
| `usage statusline install --source <id> --preview <preview-id> --yes` | Wrap your command or add a silent status line. Stacktally keeps a private copy of any existing settings file beside it. |
| `usage statusline remove --source <id> --preview <preview-id> --yes` | Restore the original command or remove the entry Stacktally added. Do this before unlinking Claude Code or moving Stacktally. |
| `usage refresh [--source <id>]` | Collect now, including any waiting Claude reading. |
| `usage unlink <id>` | Stop collecting and remove the link. Existing readings remain. |

### Several accounts of one provider

Claude Code and Codex keep one login per folder. On the AI accounts page press Sign in to an account: the installed program opens its provider's sign-in page in your browser and keeps the login in a new folder, `.claude-<name>` or `.codex-<name>`, in your user folder. Stacktally never sees the password and does not read the token. Your usual login stays as it is. One Refresh then reads every linked account.

Without the page, sign in with `CLAUDE_CONFIG_DIR` set to such a folder and `claude auth login` (`CODEX_HOME` and `codex login` for Codex), then link it with `--candidate`.

Without `--yes`, status line changes are previews. Use the source ID from `usage link` or `usage`. Each preview replaces the previous one for that link and works once within five minutes. Preview again before removal. The preview shows the old command, and the new line contains a reversible copy. Keep both private. If the link is gone, remove the stacktally entry by hand in Claude Code settings or restore your previous command. Stacktally can create `settings.json` in an existing `.claude` folder. If you had no status line, the link collects quotas silently. Removing it leaves any other settings intact and an otherwise new file contains `{}`. Invalid settings or a change during confirmation stops the edit. Claude Code reloads the file when it changes.

Use the downloaded ZIP or a clone for this link. Stacktally refuses to install from the temporary npx cache (`temporary_install`). On Windows, put the same Node.js installation first on PATH (`node_not_on_path`). The wrapper uses Git Bash when launched by Git Bash and PowerShell otherwise.

For manual setup use `stacktally usage statusline --source <id> [--data <dir>] -- <command>`. The wrapper passes input to your command and returns its standard output and exit status even if the workspace is unavailable. It never adds CLI output. Your command has 15 seconds and 1 MiB of output: past either limit the wrapper prints nothing and exits with 1. It does not pass on what your command writes to stderr. Only the latest reading waits in the local inbox. Paused and missing links drop readings. Input over 256 KiB goes only to your command. Restore and replacement import leave all sources paused. Resume them on the AI accounts page.

## Language

CLI and server messages are English or Vietnamese. The language is, in this order: `settings.lang` in the workspace (`en` or `vi`), the `STACKTALLY_LANG` environment variable, then `en`. The web UI follows the same `settings.lang` (else the browser language) and has a language switch in Settings. `validate --json` and `apply --json` list errors as `{code, at, params}`, not sentences; the text view writes them in the workspace language. Money in CLI text is shown in VND (the core keeps every amount in VND for reports).

## Common flags

| Flag | Meaning |
|---|---|
| `--data <dir>` | Workspace folder |
| `--json` | Print JSON instead of text |
| `--help` | Print the command list (same as `help`) |
| `--no-open` | With `open`, `start` and `demo`, print a single-use pairing URL valid for 60 seconds and the command for a fresh link. Without this flag, macOS and Linux open a private temporary redirect file. Windows opens the URL directly. |

## Commands

| Command | What it does |
|---|---|
| (none) / `open` | Start or reuse the server and open the browser with a new pairing code. Pair again after restarting the server. With `--background` the server runs without a window and the command ends once the browser is open; stop it from the status line at the bottom of the sidebar, or with `stop`. The desktop icon uses this. |
| `start [--port N] [--no-open]` | Start the server and keep running in this terminal. `--port` sets the first port to try (default 7979). `--no-open` skips the browser. |
| `demo [--port N] [--no-open] [--data dir]` | Build a fictional workspace in `%LOCALAPPDATA%\StackTally-demo` (Windows) or `~/.stacktally-demo` (or `--data dir`; per user, mode 0700, and it refuses a symlink, a folder owned by another user, or one that is not a demo), start the server on it and open the browser. It refuses a folder that holds real data (only a workspace marked `meta.demo` is rebuilt). It prints the `stop` command to run. |
| `stop` | Ask the running server for this workspace to shut down. |
| `status` | Show whether a server runs for this workspace, and on which port. |
| `doctor` | Check Node version, data validity, backups, a stray `.env` in the data folder, and the server state. Exit code 1 if a check fails. |
| `validate` | Validate all data. Exit code 1 on errors. |
| `summary` | Renewals in the next 30 days (a trial end shows with the price charged after it), plans and domains whose price went up in the last 60 days and were not dismissed with "Got it" (`priceRises` in `--json`, each with `kind` `plan` or `domain`), bank charges made after you canceled a plan (`chargedAfterCancel` in `--json`), quota of every account with usage readings (`usage` in `--json`), this month's spend and forecast, fixed monthly cost, items needing verification, risks. |
| `risks` | Concentration risks (see [data-model.md](data-model.md#risk-checks)), then one red `charged_after_cancel` line per bank charge dated after a plan was canceled (see [data-model.md](data-model.md#charged-after-cancel-and-forgotten-recurring-charges)). In `--json` these have `kind`, `level: red`, `plan`, `txn`, `at`, `money`, `matched`. |
| `apply <ops.json> [--dry] [--by name]` | Apply a batch of operations. `--dry` shows the changes and writes nothing. The file is an array of operations or `{ "ops": [...] }`. |
| `find <text>` | Case-insensitive search across all collections except the audit log. |
| `import-csv <profile> <file.csv> [--ev id] [--dry]` | Import transactions with a CSV profile from `settings.csvProfiles`. `--ev` links an evidence record. Rows it skips are listed by line number; `--json` adds `skippedReasons` and the `sign` it used. See [CSV import and the sign of amounts](#csv-import-and-the-sign-of-amounts). |
| `import <file.json> [--wallos] [--replace] [--dry]` | Import missing records from a stacktally or Wallos export. `--wallos` requires a Wallos file. `--replace` restores a stacktally export with a safety copy first. `--dry` previews counts, skipped fields and conflicts without writing. A record whose id is taken here by different content stops the import with an error, and nothing is written. See [JSON import](data-model.md#json-import). |
| `match` | Suggest which plan each unmatched transaction belongs to, and list suspected duplicates. Nothing is changed. |
| `export <view> [--from date] [--to date] [--card id] [--out file]` | Write a CSV. `view` is `ledger`, `subscriptions`, `domains`, `accounts` or `websites`. Default output is `<workspace>/exports/`. |
| `export ics [--out file]` | Write one calendar file (`.ics`, RFC 5545). Each active or trial plan and each domain with a date is an all-day event that repeats with its cycle (weekly, monthly, quarterly, yearly); a plan that is ending is one event on its end date; a trial with `trialEndsAt` is one event on that day ("Trial ends · then $20.00/mo", with no amount when the price after the trial is not set). Each event has a reminder for every day in `settings.alertDays` (default 7, 14, 30). The file holds plan or domain name, provider, amount and date only. It is a snapshot: export again after you change plans or domains. Default output is `<workspace>/exports/stacktally.ics`; it never overwrites. |
| `inbox` | List files waiting in `imports/inbox`. |
| `backups` | List backup files, oldest first: date, revision, size, file name (`--json`: `{ file, date, revision, bytes }`). Works even when the data file is damaged. |
| `restore <backup-file\|latest> [--dry]` | Put a backup back as the data file. See [Backup and restore](#backup-and-restore). |
| `help` | Print the command list. An unknown command prints it too and exits with 2. |
| `logo list` | For each provider: its `logo` value and where the file is. With `--json`, `status` is one of `workspace`, `bundled`, `missing_file`, `unlinked` (a file exists under the provider's name but is not linked) or `none`. |
| `logo add <provider> [--slug s] [--from simpleicons\|thesvg] [--file f.svg] [--color #rrggbb] [--force]` | Download a logo once and link it to the provider. See below. |

## Logos

`logo add` downloads a logo, and only because you ran it. It prints every URL it fetches. (Other commands that can lead to a request: `usage link codex` and `usage refresh` start your own Codex, which contacts OpenAI; `doctor` checks for a new release when you turned that on.) `<provider>` is a provider id or name (case-insensitive); with no match the logo is still saved and the command says how to link it.

1. The file name is `--slug`, or the provider name in lowercase letters and digits (`WP Rocket` becomes `wprocket`).
2. `--from simpleicons` (default) downloads `icons/<slug>.svg` and the brand colour from a pinned Simple Icons release on `cdn.jsdelivr.net`. `--from thesvg` downloads `https://thesvg.org/icons/<slug>/default.svg` (or `mono.svg`). No other host is contacted. Check the icon's licence on `https://thesvg.org/icon/<slug>` yourself before you share a workspace.
3. `--file f.svg` reads a local file instead and uses no network. `--color` sets the colour; without it the brand colour is used, or navy `#14213D` when that colour is too light for a white tile.
4. The SVG is refused when it is over 100 KB, or has `<script`, an `on...=` event attribute, a `javascript:` address, `<foreignObject>`, `<iframe>`/`<object>`/`<embed>`, a DOCTYPE, or an `href`, `xlink:href` or `url()` that points outside the file.
5. It is saved as `<workspace>/logos/<slug>.svg` (an existing file is replaced only with `--force`) and `providers.logo` is set to the slug through the normal write path.

The paired browser loads workspace logos from the authenticated `/api/logos/<slug>.svg` route. These take priority over bundled logos, which are public at `/logos/<slug>.svg`. The server validates each workspace SVG and sends it with a restrictive Content-Security-Policy. If a file is missing or fails to load, the page shows the provider's initials.

## CSV import and the sign of amounts

A bank statement writes a debit (money you spent) with a plus sign at some banks and a minus sign at others. A profile with one `amount` column says which with `sign`:

| `sign` | Meaning |
|---|---|
| `debit-positive` | A positive amount is a charge. A negative amount is a refund. (Typical for Vietnamese banks.) |
| `debit-negative` | A negative amount is a charge. A positive amount is money coming in (pay, a transfer, a refund the bank cannot tell apart), so the row is **not imported** and is not counted as spending. (Typical for US banks.) |
| `auto` (default when `sign` is missing) | Looks at the file. If at least two rows are negative and negative rows outnumber positive ones, it uses `debit-negative`; otherwise `debit-positive`, which is how profiles worked before `sign` existed. |

A file with very few rows can fool `auto` (one lone refund, or one lone debit). Set `sign` yourself when you know it. With separate `debit` and `credit` columns, `sign` is not used.

Skipped rows are reported in `skipped` (line numbers, counted from the first line of the file) and in `skippedReasons`: `{ "line": 4, "reason": "income" }` for a row that is money in, or `"reason": "unreadable"` for a row without a readable date or amount (or with amount 0). `--json` also returns `sign`: the one that was used. The text output says how many rows were skipped as incoming money.

The preview and CLI count two more reasons for holding rows back. `other_profile` means another profile imported the same date, merchant, signed amount, reference, card and currency with the same payment method or with neither method set. Each stored transaction accounts for one occurrence. `currency_mismatch` means the import key already exists with a different currency. Neither case changes the stored transaction.

Example profile for a US bank:

```json
{ "id": "us_bank", "delimiter": ",", "decimal": ".", "dateFormat": "MM/DD/YYYY", "skipRows": 1, "currency": "USD", "sign": "debit-negative",
  "cols": { "date": 0, "merchant": 1, "amount": 2 }, "paymentMethodId": "pm_visa" }
```

The import key uses the signed amount from the file and the selected payment method alongside any card column. A key stored without the selected payment method still matches when its card column is unchanged and the stored card is the same or unknown. If the card column itself was added to a layout later, the older rows of that layout do not match: exclude them in the Add dialog, or use a new layout name, which compares the rows with those of other layouts. Card-like digit runs in references and keys become their last four digits. Two otherwise identical rows from separate files can then match if these digits coincide.

## Backup and restore

Every write that changes something first copies the old file to `<workspace>/backups/stacktally.<date>-<time>.r<revision>.json`. Backups are kept by time, not by revision number: the newest 30, plus the newest of each of the last 14 days, plus the newest of each of the last 8 weeks. Files in `backups/` that this program did not make (other names) are never touched.

`stacktally restore <backup-file|latest> [--dry]`:

1. `<backup-file>` is a name in `backups/` or a path to any copy of the data file. `latest` is the newest backup that is valid (a damaged one is skipped).
2. The backup is checked first: it must be JSON, from a format this version reads, and pass `validate`. Otherwise nothing is changed and the command says why. `--dry` stops after this check.
3. The file you have now is saved in `backups/` (even if it is damaged), then the backup is written as the data file through the same lock and temp-file rename as every other write. The revision goes up (the highest of the two plus one), never back, so a browser that is open sees the change. One `restore` entry is added to the audit log.
4. It refuses while a server runs for the workspace (`stacktally stop` first). `--dry` is allowed. It works when the current data file is damaged, or was made by a newer stacktally.

After a restore the older timeline is not lost: its backups stay, and the backups of the new writes sort after them by time.

## Node version and older servers

stacktally needs Node.js 22 or newer. `bin/stacktally.js` checks this before it loads anything else and, on an older Node, prints one plain message with the download address (https://nodejs.org) and exits with code 1. `start.cmd` and `start.sh` check it too. When a server is already running for the workspace but is a different version than the one you just started (for example after unzipping a new release), `start`, `open` and `demo` say so and exit with code 1 instead of opening the old one: run `stacktally stop`, then start again.

A data file made by a newer stacktally (`meta.schemaVersion` higher than this version knows) is never opened for writing: every command that reads it stops with "made by a newer stacktally, update first", and the file is not changed. Keys this version does not know are kept when it writes.

## Writes

`apply`, `import-csv`, add-missing JSON imports and ordinary browser saves write through `applyOps` (see [architecture.md](architecture.md#single-writer)). JSON replacement shares the backup restore path. The CLI verifies the listener's proof against the private control credential in `.stacktally/server.json` before sending that credential or workspace data. If discovery finds no authenticated server, offline writes take the workspace file lock. Each write is validated first, backed up, and logged in the audit collection.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | A check failed (`validate`, `doctor`, invalid `apply`) or an error occurred |
| 2 | No data found for the workspace, or an unknown command |

## Example

```sh
stacktally demo --no-open --port 0       # prints the address and the data folder
stacktally summary --data <demo folder>
stacktally apply my-changes.json --dry --data <demo folder>
stacktally stop --data <demo folder>
```

When update checks are enabled under Settings → About, `stacktally doctor` reports a newer release and its GitHub link in both text and JSON output. It shares the server’s 24-hour check interval, including when the server is stopped. Installing an update is a separate manual action.
