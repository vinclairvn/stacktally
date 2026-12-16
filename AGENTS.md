# AGENTS.md

Guide for coding agents and contributors. Read this first. It is the only agent guide in the repo.

## 1. What this is

stacktally: a local-first tracker for subscriptions, domains, cards and AI plans. "Know what renews."
Plain Node.js 22 (ES modules), vanilla JS UI, zero dependencies, no build step. MIT, a product of VINCLAIR.

## 2. Commands

```sh
# install: nothing (no dependencies)
node bin/stacktally.js --data <dir>     # run the app on a workspace (opens the browser)
node bin/stacktally.js start --no-open --data <dir>   # run without the browser; stop with: ... stop --data <dir>
npm test                                 # node --test "test/*.test.js"
node bin/stacktally.js demo             # fictional demo workspace in %LOCALAPPDATA%\StackTally-demo (~/.stacktally-demo elsewhere), served and opened
node bin/stacktally.js demo --no-open --port 0   # same, without the browser; stop with: ... stop --data <that folder>
npm run check:clean                      # scan files for secrets and private data
npm run check:clean -- --private <dir>   # also scan for identifiers of a real workspace (read at run time)
npm run check:clean -- --private <dir> --history   # the same, over every file version and commit message in git history
npm pack --dry-run                       # see what would be published
```

Always work against the demo workspace, never a real one.

## 3. Where to look

| Need | Path |
|---|---|
| Schema (`SPEC`), validation, secret scan, `applyOps`, money, dates, forecasts, risks, CSV | `src/core/index.js` |
| Reading and writing a workspace: lock, revision, backups | `src/server/store.js` |
| HTTP server, API, Host/Origin/token checks | `src/server/server.js` |
| CLI commands (all of them, including `backups --json` `{ file, date, revision, bytes }` and `restore <file\|latest> [--dry]`) | `src/cli.js` |
| CLI entry: Node 22 check, then loads `src/cli.js` (keep it in old syntax) | `bin/stacktally.js` |
| Demo workspace builder | `src/demo.js` |
| UI (vanilla JS and CSS) | `ui/index.html`, `ui/boot.js`, `ui/app.js` (bootstrap), `ui/app.css`; modules: `ui/state.js` (shared state `S`), `ui/render.js`, `ui/shell.js`, `ui/events.js`, `ui/drawer.js`, `ui/editor.js`, `ui/arrange.js` (Arrange page mode: S/M/L, remove with Undo and an empty slot, the "Add block" panel; a block definition may carry `desc`, an i18n key, else `blk.<page>.<id>`), `ui/csvimport.js` (bank CSV import dialog), `ui/wizard.js` (first-run setup dialog), `ui/lib/` (i18n, dom, csvmap (CSV layout guessing, profile building and import counts), format, records, chips, logos, api, table, chart, todo, claude, rail, layout, tracking (groups and their colour tones), calendar (the Today calendar block), dategroups (date subheads of the Upcoming charges), setup (wizard and checklist logic), templates (typical plans), started (Getting started block), ill (inlined illustrations from `assets/illustrations/`)), `ui/i18n/` (en, vi), `ui/views/` (one file per page) |
| Brand, provider logos, fonts | `assets/` |
| Tests | `test/*.test.js` |
| Release guard | `scripts/check-clean.js` |
| Launchers (double-click to open, also in the release zip) | `start.cmd`, `stop.cmd`, `start.sh`, `stop.sh` at the top of the repository |
| Release and CI | `.github/workflows/ci.yml`, `.github/workflows/release.yml` (publishes only a tag on main whose commit passed every CI job: `scripts/release-ci.js`), `.github/rulesets/` (main and release-tag rulesets, applied by the maintainer) |
| CLI and server text (en, vi) | `src/i18n/cli.js` |
| Layers and the write path | `docs/architecture.md` |
| Collections, fields, operations | `docs/data-model.md` |
| Commands and flags | `docs/cli.md` |
| Security policy | `.github/SECURITY.md` |

## 4. Working principles

- Fix at the layer that owns the problem. Do not patch the UI for a core bug or the CLI for a server bug.
- Make the simplest change that solves it. No new abstraction for one use.
- Add no dependency without asking first. The zero-dependency promise is part of the product.
- The core is the only copy of money, date, FX, validation and risk logic. UI, server, CLI and tests import it. Do not re-implement any of it elsewhere.
- No DOM and no file or network access in `src/core/`.
- Text printed by the CLI, the server API, the store, the logo tools and the release guard lives in `src/i18n/cli.js`, in English and Vietnamese together (a test checks both have the same keys). The web UI has its own tables, `ui/i18n/en.js` and `ui/i18n/vi.js` (same keys; `t(key, params)` and `tn(key, n, params)` from `ui/lib/i18n.js`). No Vietnamese letters anywhere in `ui/` outside `ui/i18n/vi.js`, comments included (a test scans it); write comments in English. The core holds codes only (validation errors are `{code, at, params}`, status labels are `l.<group>.<code>` keys); text is added to both languages in the same change. Language: workspace `settings.lang`, else `STACKTALLY_LANG` (CLI) or the browser language (UI), else `en`.
- A schema change goes in `SPEC`, with a migration if old files would break, a test, and a `CHANGELOG.md` line.
- Read the code before you change it. Run the tests before you say it works.

## 5. Hard rules (NEVER)

- NEVER put real user data in the repo: no real emails, domains, handles, card digits, amounts, and no screenshots made from a real workspace. Use `stacktally demo`.
- NEVER store secrets: passwords, API keys, tokens, cookies, recovery codes, full card numbers, CVV, PIN. `validate` rejects them. Do not weaken it.
- NEVER write `data/stacktally.json` by hand or add a second write path. All writes go through `applyOps`, from the server or, when the server is off, from the CLI holding the file lock.
- NEVER bind the server to anything but `127.0.0.1`. Keep the Host check, the Origin check and the session token on writes. No CORS, no default password.
- NEVER add a CDN, an external font, analytics or any network call to a third party. The only exceptions are opt-ins the user turns on or runs by hand, each off by default and showing what it sends first: `stacktally logo add` (downloads one logo from `cdn.jsdelivr.net` or `thesvg.org` and prints the URL), reminder channels in Settings > Notifications (ntfy or webhook POST to the user's own https URL), and the daily update check (one GET to the GitHub releases API). See docs/architecture.md. Tests never reach the network.
- NEVER push, tag, publish to npm or add a git remote on your own. The maintainer does that.
- NEVER loosen a test, a validator or a threshold to make a check pass.
- NEVER read, print or copy a `.env` file.

## 6. UI rules

Approved design. The look is set; do not restyle without the maintainer.

- One fixed 3-column grid (`g3` + `blk(span)`). A row is 1+1+1, 2+1 or 3. Never 4 or 5 across.
- Every card and button carries the signature: a 2.5px navy outline and a flat bottom lip.
- One amber primary button per page. One hero block (navy lip) per page. A problem card gets a red or amber lip.
- Section colour only on the title icon tile (`sectionHead`). No tinted bands.
- Status colour has one meaning: red = act now, amber = soon, green = fine.
- Same role, same size, same level, same colour. Elements with the same role (filter chip, status chip, group chip, small button, button, primary button, tab or segment, select, search input, icon button, form field) share one height, font size, padding and border/lip, set by the role tokens at the top of `ui/app.css` (table in the comment above `--h-chip`; `test/ui-roles.test.js` checks it). Size a role through its token, never with a one-off number in a component rule. Sibling cards of one type in a row (AI accounts, projects, KPI tiles, ledger cards) have equal height: the block sets `stretch: true` and the row takes the height of the tallest. Colour carries one meaning only, status or group, never "recommended": the only mark on a suggested card is its chip.
- Interface text exists in English and Vietnamese. English: calm, plain, short. Vietnamese: the neutral "bạn". Plain sentences in both: who does what, with which amount, and what happens.
- Vanilla JS and CSS only. Assets come from `assets/`; fonts are local.

## 7. Testing

Before a pull request:

1. `npm test` passes (all tests).
2. `npm run check:clean` passes. With a real workspace, also run it with `--private <dir>`.
3. If you touched a UI page, open it on the demo workspace in the light and the dark theme and look at it.
4. If you changed the package contents, run `npm pack --dry-run` and check the list: no data, no `tmp/`, no `scripts/`, no `docs/`.

What else to check depends on what the change touches. Machine checks (tests, CI, the release gate) cover what code can decide; a human or AI review is for design and threat model, and only when a boundary moves.

| Change touches | Also do |
|---|---|
| UI only | The page on the demo workspace, light and dark, EN and VI. |
| Core or data (schema, money, migration) | Tests for the new and the migrated shape; totals before and after must match on the demo workspace. |
| Network, filesystem, auth, import/export, notifications, credentials | Before coding: what data goes where, who can read it, default off. Tests for the misuse cases, not only the happy path. Add any network use to `.github/SECURITY.md` "What leaves your machine" and to the reviewed call sites in `test/network-boundary.test.js` (that test fails on a new call site until you do; it reads source code and is not a network sandbox). Ask for a review. |
| Release (workflows, `scripts/`) | Tests for the failure cases: the gate must fail closed and publish only what it scanned. Keep every `uses:` pinned to a commit SHA. |

Add a test for every behaviour you change. Core tests in `test/core.test.js`, risk checks in `test/risks.test.js`, server behaviour in `test/server.test.js`. Server tests start a real server on a temporary folder; clean up what you start.

## 8. Naming, commits and pull requests

- Files and folders: lowercase kebab-case. Tests: `*.test.js`. Only GitHub-convention files are uppercase (`README.md`, `LICENSE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`).
- No `-v2`, `-final`, `-old`, `-copy` or `.bak` names. Git keeps history. No `.log` files in the repo.
- Source files are `.js` (the package is `"type": "module"`).
- Commit: short imperative first line, details below. One logical change per commit.
- Pull request: say what and why, list the checks you ran, update `CHANGELOG.md` under `[Unreleased]` for user-visible changes.
- Do not commit `data/`, `backups/`, `imports/`, `exports/`, `logos/` (workspace logos, repo root only; `assets/logos/` is committed), `.stacktally/`, `.env*` or `tmp/` (all in `.gitignore`).
- The repo root holds only: `.github/ assets/ bin/ docs/ scripts/ src/ test/ ui/ .editorconfig .gitattributes .gitignore AGENTS.md CHANGELOG.md LICENSE README.md package.json`. Put anything else in one of those folders.

## 9. Docs

- [README.md](README.md) (English) and [docs/README.vi.md](docs/README.vi.md) (Vietnamese): same sections, same order, same screenshot. Change one, change the other.
- [docs/architecture.md](docs/architecture.md), [docs/data-model.md](docs/data-model.md), [docs/cli.md](docs/cli.md)
- [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md), [.github/SECURITY.md](.github/SECURITY.md), [CHANGELOG.md](CHANGELOG.md)

Gemini CLI and Aider users: point your tool at this file.
