# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- English web interface, with Vietnamese kept as an option. The language is `settings.lang` when set, else the browser language (`vi*` gives Vietnamese, anything else English); the switch is in Settings > Appearance and saves `settings.lang` like any other change. Dates, numbers and the `<html lang>` follow it. All interface text lives in `ui/i18n/en.js` and `ui/i18n/vi.js`.

- Today: the upcoming charges block leads with the total in the report currency, the split by card with share bars, and one row per charge; the nearest charge is tinted and has a countdown chip. Plans, Domains, Ledger and Today now show two aligned money columns, "Original" (the provider's own currency) and "≈ <report currency>", and the converted column adds up to the total shown. With no exchange rate the cell says so and the total gets "≥".
- Today: the right column is "AI quota" for every provider that has usage readings (`usageStatus(db, accountId, nowMs)` in the core, state `ready`, `low`, `limit` or `unknown`). With no readings it shows the next block that has data: payment cards, domains expiring, savings hints.
- "Arrange page" on every page: drag blocks (or use the arrow keys on a handle), hide or show them, set each to 1, 2 or 3 columns. The layout is saved as `settings.ui.layout[page]` through the normal write path, and `validate` checks its shape. "Reset to default" removes it. A layout that is broken, or names a block that no longer exists, falls back to the default for that page.
- Payment cards and Domains expiring are normal Today blocks (arrangeable, hideable); a block can sit under another in the same column. In arrange mode the handle, eye and 1/2/3 sit in each block's own header. A row that no longer fits shares its row instead of leaving an empty slot, and Done saves the layout at once.
- "What you track": the app follows what you track. Seven groups (apps, AI, domains, bills, insurance, memberships, loans) plus groups of your own; `settings.tracking = { groups, custom: [{ id: "grp_...", name }] }`, set in Settings. The sidebar shows AI and Domains only when that group is on, gives each other group on a page (Plans filtered to it, with one filter chip per group), and says what is hidden. Today leaves out the blocks of a hidden group. Hiding changes no data and the Ledger still counts the money paid. With no setting, `core.trackingOf(db)` turns on every group that has data and writes nothing.
- Plan categories `bill`, `insurance`, `membership` and `loan`; an optional `groupId` (a custom group) and `priceVaries: true` for a bill that changes every month (the price is a typical amount, totals that include it show "≈"). New validation codes `bad_tracking`, `bad_tracking_custom`, `duplicate_tracking_group`, `unknown_tracking_group`, `dangling_group`, `bad_price_varies`.
- `core.convertColumn(db, entries, to)`: converts one table column and returns the rows and a total that add up exactly.
- `stacktally summary` lists every account with usage readings (`usage` in `--json`), not only Claude.

### Changed
- The web UI writes the Vietnamese dong as the letter d with a stroke instead of the dong sign, whose underline made figures look like links.
- `core.claudeStatus` is now a thin alias of `usageStatus` and keeps its old state names; it is removed in 0.3. In `summary --json`, `claude` stays for one release; read `usage` instead.
- The NameSilo logo is cropped to its mark so it is the same size as the other logos.
- `validate` returns each error and warning as `{code, at, params}` instead of a Vietnamese sentence. The UI and the CLI write the sentence in their language, so an English CLI no longer prints Vietnamese validation messages. `validate --json` and `apply --json` now list these objects. Match hints, verification reasons and savings hints are codes too, and the core no longer holds the Vietnamese status labels (`core.L`, `core.COLL_NAME` are gone; `exportCols` takes the translator).

## [0.1.0] - 2026-12-07

First public version.

### Added
- Local server on `127.0.0.1` with Host, Origin and session-token checks, serving a vanilla JavaScript interface with eight pages in the sidebar plus the verification queue, in light and dark themes. The interface is Vietnamese for now and reports in VND.
- Shared core (`src/core/index.js`): schema, validation, secret scan, operations with audit log, money and FX, renewal dates, month forecast, savings hints, CSV import and export.
- Concentration risk checks: one email logging into many accounts, one card paying most costs, one registrar login holding many domains, a password file next to the data, backups in one place only.
- Single-writer store with lock file, revision check, 30 rolling backups and atomic replace.
- Command line: `open`, `start`, `stop`, `status`, `doctor`, `demo`, `validate`, `apply`, `find`, `summary`, `risks`, `import-csv`, `match`, `export`, `inbox`, `backups`, `logo list` and `logo add`, all with `--json`.
- `stacktally demo` builds a fictional workspace in `%LOCALAPPDATA%\StackTally-demo` (Windows) or `~/.stacktally-demo` (per user, mode 0700; it refuses a symlink, a folder owned by another user, and anything that is not a demo), serves it and opens the browser. It never overwrites a workspace that is not a demo.
- Run from GitHub with `npx github:vinclairvn/stacktally`, or from the zip attached to a GitHub Release with `start.cmd` (Windows) or `./start.sh` (macOS, Linux). Nothing is published to npm.
- CLI and server messages in English and Vietnamese (`src/i18n/cli.js`). Language: `settings.lang` in the workspace (`en` or `vi`), else `STACKTALLY_LANG`, else English.
- `stacktally logo add <provider>` downloads a brand logo once (Simple Icons or theSVG) or reads a local SVG with `--file`, checks it, and saves it under `<workspace>/logos/`. `stacktally logo list` shows which providers have none. The server serves `/logos/<slug>.svg` from the workspace first, then from the bundled set. A provider with no logo shows a tile with its first letters. `providers.logo` is validated as a plain file name.
- Release guard (`scripts/check-clean.js`): scans files for secrets and, with `--private <data dir>`, for the identifiers of a real workspace; `--history` scans every file version and commit message in git history. It prints locations only.
- GitHub Actions: tests and release guard on Ubuntu, Windows and macOS, a smoke test that installs the packed tarball, and a release workflow that builds `stacktally-<version>.zip` from a `v*` tag.
- Test suite for the core, the risk checks, the server, the store, languages, the demo workspace and the release guard.

### Changed
- The data file is `data/stacktally.json` (it was `data/acc.json`). A workspace that only has `data/acc.json` is copied into `backups/` and renamed on first open; if both files exist, or a program of the old version is still running on the workspace, the command stops and changes nothing. The copy in `backups/` is created new (never over an existing file), owner-only, and flushed to disk before the rename. Backup files are named `stacktally.<time>.r<revision>.json`; the old `acc.` names are still recognised.
- The core is exported as `core` (it was `ACC`), and the browser keys moved from `acc:*` to `stacktally:*` (old values are read once).
- Bundled brand logos are Simple Icons (CC0) in the brand colour (darkened to at least 3:1 contrast on the white tile), plus Ideogram from theSVG (MIT). NameSilo and netcup keep only their glyph, without the filled square. Sources and versions: `assets/logos/sources.json`. OpenAI and Link have no CC0 or MIT file, and DistroKid has only a thin wordmark; they show a letter tile.
- Repository layout: `CONTRIBUTING.md` and `SECURITY.md` moved to `.github/`, the Vietnamese README to `docs/README.vi.md`, the Windows launchers to `scripts/launch/`. The npm package contains only `bin/`, `src/`, `ui/` and `assets/`.

### Security
- Money values from the data file are escaped before they reach the page. The page loads its start-up code from `boot.js`, and the Content-Security-Policy does not allow inline scripts.
- `export --out` never overwrites a file and refuses paths inside the data, backups and server-state folders.
- A collection of the wrong type (for example `accounts` as an object) is rejected instead of being replaced by an empty list.
- The write lock records its owner. It is taken over only when it is old and its owner process is gone, and it is released only by its owner. Temp files have unique names and are flushed to disk before the rename.
- Every write to `/api/ops` must carry an integer `baseRev`.
- Backup rotation touches only generated backup files, orders them by revision number and runs after the new file is saved.

### Fixed
- Edits made while a save is in flight are kept and saved next.
- A missing `xdg-open` or `open` no longer crashes the CLI; the address is printed instead.

[Unreleased]: https://github.com/vinclairvn/stacktally/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/vinclairvn/stacktally/releases/tag/v0.1.0
