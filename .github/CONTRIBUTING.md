# Contributing to stacktally

Thanks for helping. stacktally is small on purpose: Node 22, no dependencies, no build step. Please keep it that way.

## Set up

You need [Node.js](https://nodejs.org) 22 or newer. Nothing to install.

```sh
git clone https://github.com/vinclairvn/stacktally.git
cd stacktally
```

## Run on demo data

```sh
node bin/stacktally.js demo
```

`stacktally demo` builds a made-up workspace in `%LOCALAPPDATA%\StackTally-demo` (Windows) or `~/.stacktally-demo`, a per-user folder next to your real data folder, never inside it (every name, email and number in it is fictional), serves it and opens the browser. Stop it with `node bin/stacktally.js stop --data <that folder>`; the command prints the exact line. Use it for screenshots too. Always develop against the demo workspace, never against your real data.

## Test

```sh
npm test
```

Runs `node --test "test/*.test.js"`. Add a test for every behaviour you change: core logic in `test/core.test.js`, server behaviour in `test/server.test.js`, the store in `test/store.test.js`. Tests that start a server use a temporary folder and clean up.

## Before you push

```sh
npm run check:clean -- --private <your data dir> --history
```

This scans every file git would commit, and with `--history` every file version and commit message in git history, for secrets and for the emails, domains, handles and card digits of your real workspace (read at run time, never written anywhere). It prints locations only. Without a real workspace, run `npm run check:clean` for the generic key and token rules.

## Pull requests

- One change per pull request, with a short description of what and why.
- `npm test` and `npm run check:clean` pass. CI runs on Linux, Windows and macOS.
- If you touched the interface, check the pages you changed in the light and the dark theme on the demo workspace.
- No new dependencies without asking in an issue first.
- No real user data, and no screenshots made from real data.
- Do not store secrets anywhere: passwords, API keys, tokens, cookies, recovery codes, full card numbers, CVV, PIN.
- All writes to `data/stacktally.json` go through `applyOps` in the core. Do not add another write path.
- CLI and server text goes in `src/i18n/cli.js`, and web UI text in `ui/i18n/en.js` and `ui/i18n/vi.js`: English and Vietnamese together, same keys.
- Update `CHANGELOG.md` under `[Unreleased]` for anything a user would notice.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `test:`, `refactor:`. A short imperative first line (`fix: renewal date on leap day`), details below if needed.

## Naming

- Files and folders are lowercase kebab-case: `check-clean.js`.
- Tests are named `*.test.js`.
- Only files GitHub treats by convention are uppercase: `README.md`, `LICENSE`, `CHANGELOG.md`, `CONTRIBUTING.md`, `SECURITY.md`, `AGENTS.md`.
- No `-v2`, `-final`, `-old`, `-copy` or `.bak` names. Git keeps history.
- The repo root holds only `.github/ assets/ bin/ docs/ scripts/ src/ test/ ui/` and a few config and doc files. Put new files in one of those folders.

## Releasing (maintainer)

Update `CHANGELOG.md`, push a tag `vX.Y.Z`. The release workflow runs the tests, builds `stacktally-X.Y.Z.zip` and creates the GitHub Release. Nothing is published to npm.

## Using an AI coding tool

Claude Code, Codex, Copilot and Cursor read [AGENTS.md](../AGENTS.md) on their own. Gemini CLI and Aider users: point your tool at `AGENTS.md`.

## Security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
