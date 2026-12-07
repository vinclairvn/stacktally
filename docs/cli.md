# Command line

```
node bin/stacktally.js [command] [--data <dir>] [--json]
```

From a clone use `node bin/stacktally.js`. Through npx it is `npx github:vinclairvn/stacktally [command]`. In the zip from GitHub Releases, `start.cmd` / `start.sh` and `stop.cmd` / `stop.sh` wrap `start` and `stop` (they also live in `scripts/launch/`). The examples below write `stacktally` for whichever way you run it.

## Workspace

Every command works on one workspace folder, chosen in this order:

1. `--data <dir>`
2. the `STACKTALLY_DATA` environment variable
3. `%LOCALAPPDATA%\StackTally` on Windows, `~/.stacktally` elsewhere

The data file is `data/stacktally.json`. Commands other than `open`, `start`, `demo`, `stop`, `status` and `help` need it to exist. Run `stacktally` once to create an empty workspace, or run `stacktally demo` for a fictional one.

A workspace from before the rename holds `data/acc.json`. The first command that opens it copies it into `backups/`, renames it to `data/stacktally.json` and prints one line to stderr. If both files exist, the command stops with an error and changes nothing.

## Language

CLI and server messages are English or Vietnamese. The language is, in this order: `settings.lang` in the workspace (`en` or `vi`), the `STACKTALLY_LANG` environment variable, then `en`. The web UI follows the same `settings.lang` (else the browser language) and has a language switch in Settings. `validate --json` and `apply --json` list errors as `{code, at, params}`, not sentences; the text view writes them in the workspace language. Money in CLI text is shown in VND (the core keeps every amount in VND for reports).

## Common flags

| Flag | Meaning |
|---|---|
| `--data <dir>` | Workspace folder |
| `--json` | Print JSON instead of text |
| `--help` | Print the command list (same as `help`) |
| `--no-open` | With `open`, `start` and `demo`: do not open the browser |

## Commands

| Command | What it does |
|---|---|
| (none) / `open` | Start the server if it is not running and open the browser. If it is running, only open the browser. |
| `start [--port N] [--no-open]` | Start the server and keep running in this terminal. `--port` sets the first port to try (default 4747). `--no-open` skips the browser. |
| `demo [--port N] [--no-open] [--data dir]` | Build a fictional workspace in `%LOCALAPPDATA%\StackTally-demo` (Windows) or `~/.stacktally-demo` (or `--data dir`; per user, mode 0700, and it refuses a symlink, a folder owned by another user, or one that is not a demo), start the server on it and open the browser. It refuses a folder that holds real data (only a workspace marked `meta.demo` is rebuilt). It prints the `stop` command to run. |
| `stop` | Ask the running server for this workspace to shut down. |
| `status` | Show whether a server runs for this workspace, and on which port. |
| `doctor` | Check Node version, data validity, backups, a stray `.env` in the data folder, and the server state. Exit code 1 if a check fails. |
| `validate` | Validate all data. Exit code 1 on errors. |
| `summary` | Renewals in the next 30 days, quota of every account with usage readings (`usage` in `--json`), this month's spend and forecast, fixed monthly cost, items needing verification, risks. |
| `risks` | Concentration risks (see [data-model.md](data-model.md#risk-checks)). |
| `apply <ops.json> [--dry] [--by name]` | Apply a batch of operations. `--dry` shows the changes and writes nothing. The file is an array of operations or `{ "ops": [...] }`. |
| `find <text>` | Case-insensitive search across all collections except the audit log. |
| `import-csv <profile> <file.csv> [--ev id] [--dry]` | Import transactions with a CSV profile from `settings.csvProfiles`. `--ev` links an evidence record. |
| `match` | Suggest which plan each unmatched transaction belongs to, and list suspected duplicates. Nothing is changed. |
| `export <view> [--from date] [--to date] [--card id] [--out file]` | Write a CSV. `view` is `ledger`, `subscriptions`, `domains`, `accounts` or `websites`. Default output is `<workspace>/exports/`. |
| `inbox` | List files waiting in `imports/inbox`. |
| `backups` | List backup files. |
| `help` | Print the command list. An unknown command prints it too and exits with 2. |
| `logo list` | For each provider: its `logo` value and where the file is. With `--json`, `status` is one of `workspace`, `bundled`, `missing_file`, `unlinked` (a file exists under the provider's name but is not linked) or `none`. |
| `logo add <provider> [--slug s] [--from simpleicons\|thesvg] [--file f.svg] [--color #rrggbb] [--force]` | Download a logo once and link it to the provider. See below. |

## Logos

`logo add` is the only command that touches the network, and only because you ran it. It prints every URL it fetches. `<provider>` is a provider id or name (case-insensitive); with no match the logo is still saved and the command says how to link it.

1. The file name is `--slug`, or the provider name in lowercase letters and digits (`WP Rocket` becomes `wprocket`).
2. `--from simpleicons` (default) downloads `icons/<slug>.svg` and the brand colour from a pinned Simple Icons release on `cdn.jsdelivr.net`. `--from thesvg` downloads `https://thesvg.org/icons/<slug>/default.svg` (or `mono.svg`). No other host is contacted. Check the icon's licence on `https://thesvg.org/icon/<slug>` yourself before you share a workspace.
3. `--file f.svg` reads a local file instead and uses no network. `--color` sets the colour; without it the brand colour is used, or navy `#14213D` when that colour is too light for a white tile.
4. The SVG is refused when it is over 100 KB, or has `<script`, an `on...=` event attribute, a `javascript:` address, `<foreignObject>`, `<iframe>`/`<object>`/`<embed>`, a DOCTYPE, or an `href`, `xlink:href` or `url()` that points outside the file.
5. It is saved as `<workspace>/logos/<slug>.svg` (an existing file is replaced only with `--force`) and `providers.logo` is set to the slug through the normal write path.

The server answers `/logos/<slug>.svg` from `<workspace>/logos/` first, then from `assets/logos/`. It sends only files whose name is `a-z0-9-` plus `.svg`, re-checks them with the same rules, and adds `Content-Type: image/svg+xml`, `nosniff` and a locked-down Content-Security-Policy. Without a file, or when it fails to load, the page shows a tile with the provider's first letters.

## Writes

`apply`, `import-csv` and the browser all write through `applyOps` (see [architecture.md](architecture.md#single-writer)). When a server runs for the workspace, the CLI posts to it with the session token from `.stacktally/server.json`. When it does not, the CLI takes the file lock and writes directly. Each write is validated first, backed up, and logged in the audit collection.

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
