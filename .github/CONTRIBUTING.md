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

CI checks outbound network calls and commit identities and messages, and tests workspace isolation with a second OS account on Linux and Windows.

## Before you push

Run `npm run check:clean` for a basic pattern check of tracked and nonignored working files and their names. For a local privacy check, use either or both private inputs. Keep the list outside the repository. Each nonblank line is a literal identifier.

```sh
node scripts/check-clean.js --private "<workspace>" --private-list "<local list>" --require-private --history --release
```

`--private` also accepts the directory from `STACKTALLY_PRIVATE_DATA`. The scanner reads email addresses, handles, domains, websites and card endings at run time. Findings identify the location and redact matches. Without private input the summary says `private identifiers: not checked`. `--require-private` requires at least one usable term.

`--history` scans the checked-out commit and commits reachable from local branches and tags. It checks every distinct path and blob pairing, raw author and committer identities, commit messages, annotated taggers and tag messages. It also checks local branch, tag and remote-tracking ref names. Narrow the scan with `--refs refs/heads/main,refs/tags/v0.2.2`. `--repo DIR` selects another repository. The counts identify the scope of each run.

`--release` requires a full clone and fails on missing or unreadable input. Each binary exclusion (known extension, embedded NUL, or size over 4 MiB) must match its path and a reviewed SHA-256 in [the binary allowlist](../scripts/binary-allowlist.json). Review new binary content before adding its digest. Earlier versions stay listed so historical scans can verify them.

`--artifact FILE` scans a release ZIP or npm tarball, including names and expanded contents. Give it a directory to check loose release files and archives together. Unsupported formats, links, unsafe paths and ignored entries fail the check. CI runs the basic check plus pinned Gitleaks on history and the release payload. Private inputs stay local.

### Install the optional pre-push hook for this repo

With Git's default hook directory, use `git rev-parse --git-path hooks/pre-push` to locate this repository's hook. If an existing hook is present, rename it to `pre-push.previous` in that directory, preserving its executable bit. If that name is already taken, choose an unused name and adjust the wrapper below. If you use a shared hooks directory, install the wrapper in a repository-specific hooks directory and set `core.hooksPath` with `git config --local`.

Save this wrapper as `pre-push` and mark it executable with `chmod +x`. Both hooks receive the original ref updates on stdin.

```sh
#!/bin/sh
set -eu
updates=$(mktemp)
trap 'rm -f "$updates"' EXIT
cat > "$updates"
previous="$(dirname "$0")/pre-push.previous"
if test -x "$previous"; then "$previous" "$@" < "$updates"; fi
node "$(git rev-parse --show-toplevel)/scripts/pre-push.js" "$@" < "$updates"
```

The hook checks the effective Git author and committer (including environment overrides) with `--identity`. For every outgoing update it checks `--range old..new`, or the full ancestry of a newly created ref. Both addresses must end in `@users.noreply.github.com`. Commit messages with co-author trailers or “Generated with” lines fail. The hook scans the outgoing history, the proposed name (`--push-ref`) and the working files. Set `STACKTALLY_PRIVATE_DIR` locally to add workspace identifiers to these checks.

## Pull requests

- One change per pull request, with a short description of what and why. From a fork, your commits may use any name and email; the identity rules above are for the maintainer.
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

Update the changelog and push the matching version tag. The read-only gate tests the project, builds the ZIP, manifest and notes once, records checksums and scans that payload. The publish job downloads those files, verifies the expected file set and their digests against the gate's checksum, then creates the GitHub Release with the scanned notes.

## Using an AI coding tool

Most coding agents read [AGENTS.md](../AGENTS.md) on their own. Gemini CLI and Aider users: point your tool at `AGENTS.md`.

## Security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).
