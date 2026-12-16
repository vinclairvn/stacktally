English | [Tiếng Việt](docs/README.vi.md)

<p align="center"><img src="assets/brand/stacktally.svg" width="72" height="72" alt="stacktally"></p>

<h1 align="center">stacktally</h1>
<p align="center"><b>Know what renews.</b></p>
<p align="center">A product of <b>VINCLAIR</b></p>

<p align="center">
  <a href="https://github.com/vinclairvn/stacktally/actions/workflows/ci.yml"><img src="https://github.com/vinclairvn/stacktally/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node 22 or newer">
</p>

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/today-dark.png"><img src="docs/images/today.png" width="900" alt="The Today page of stacktally on made-up demo data: next charges, AI quota, this month's spend"></picture></p>

stacktally tracks everything you pay for on repeat: software and AI subscriptions, domains, hosting, bills, insurance, memberships, loans, and the cards they charge. Your data stays in one folder on your machine. No account, no cloud. Nothing goes over the network unless you turn it on.

The web UI is in English or Vietnamese. It follows your browser language until you pick one under Settings > Appearance > Language. Totals are in the report currency you choose, in any ISO currency, with rate pairs you set for the conversions.

## Features

- **What renews next**: how much, on which card, in how many days. The Today page leads with the total of upcoming charges, and two money columns show each price as "Original" and as "≈ your report currency".
- **What you spent this month**, the full-month forecast, and your fixed monthly cost, in the currency you choose (USD, EUR, VND or any other ISO code).
- **AI quota**: for any AI provider with usage readings, how much of the weekly limit you have used and when it resets.
- **Track what matters to you**: apps, AI, domains, bills, insurance, memberships, loans, or groups you name yourself. Turn a group off and its pages and blocks leave the interface; the data stays.
- **Your own layout**: the Arrange page lets you drag blocks, hide them, and give each one 1, 2 or 3 columns on every page.
- **What to cut**: plans no project uses anymore, domains with no website, plans that just got more expensive.
- **Where one loss breaks many things**: one email logging into too many accounts, one card paying almost everything, one registrar login holding a whole batch of domains.
- **A first-run setup**: a five-step setup on an empty workspace; skippable; a demo workspace stays separate.
- **A command line for scripts and AI agents**: every command can print JSON, and every write is validated, backed up and logged.

## Quick start

You need [Node.js](https://nodejs.org) 22 or newer. There is nothing else to install: no dependencies.

**1. For everyday use: download a release**

Download the zip from [GitHub Releases](https://github.com/vinclairvn/stacktally/releases), unzip it into a folder you keep, then run `start.cmd` (Windows, double-click) or `./start.sh` (macOS, Linux). This is the stable version, and it changes only when you download a new one.

**2. To try it: run it from GitHub**

```sh
npx github:vinclairvn/stacktally demo
```

Your browser opens the app with made-up data. Leave out `demo` to start with your own. This runs the newest code, which can be ahead of the last release; add a release tag to run that version: `npx github:vinclairvn/stacktally#v0.3.0`. Linking Claude Code needs the release from step 1, because npx runs from a temporary folder.

Your data lives in `%LOCALAPPDATA%\StackTally` (Windows) or `~/.stacktally` (macOS, Linux) unless you pass `--data <folder>`. To work on the code, see [CONTRIBUTING](.github/CONTRIBUTING.md).

## Command line

Every command accepts `--json`. Messages are English unless `settings.lang` or `STACKTALLY_LANG` says `vi`. The web UI uses the same `settings.lang` (else your browser language), and you can switch it in Settings. Full reference: [docs/cli.md](docs/cli.md).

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

## Data and privacy

- One folder holds everything: `data/stacktally.json`, `backups/` (a copy on every save; the last 30, plus one per day for 14 days and one per week for 8 weeks, are kept) and `imports/` (invoices and statements you drop in).
- The server listens on `127.0.0.1` only and checks every request.
- It refuses to store passwords, API keys, tokens, cookies, recovery codes, full card numbers, CVV and PIN. Cards keep only the last 4 digits and the expiry month. One exception: an ntfy or webhook URL you enter for reminders may contain a secret token. It is saved in `data/stacktally.json` and in every backup made while it is set, is masked in Settings, and is left out of exports. Restoring a backup or replacing your data turns reminders off and drops it.
- Network use is off by default. Only ntfy and webhook reminders, the update check and `stacktally logo add` reach the network, and only after you turn them on or run them. What each one sends and where: [What leaves your machine](.github/SECURITY.md#what-leaves-your-machine).

More in [SECURITY](.github/SECURITY.md) and [docs/architecture.md](docs/architecture.md).

## Logos

Brand icons in `assets/logos/` come from [Simple Icons](https://github.com/simple-icons/simple-icons) (CC0 1.0) and from [theSVG](https://github.com/glincker/thesvg) (Ideogram, Canva, Adobe, Slack, Disney+, Microsoft and a few others). The licence of a drawing covers only the file; the marks themselves stay with their owners. Versions and sources are in `assets/logos/sources.json`. Logos are trademarks of their owners and are used only to identify the services. A provider with no logo shows a tile with its first letters.

To add a logo we do not ship: `stacktally logo add "Provider name"` downloads it once from Simple Icons (or theSVG with `--from thesvg`) into `<workspace>/logos/` and links it to the provider. See [docs/cli.md](docs/cli.md#logos).

## Contributing

Small on purpose: Node 22, no dependencies, no build step. Read [CONTRIBUTING](.github/CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Docs: [architecture](docs/architecture.md), [data model](docs/data-model.md), [CLI](docs/cli.md), [changelog](CHANGELOG.md).

MIT © 2026 VINCLAIR. Nunito font under the SIL Open Font License 1.1.

## By VINCLAIR

stacktally is a product of VINCLAIR.

- Website: [vinclair.cloud](https://vinclair.cloud)
- Threads: [@vinclair.93](https://www.threads.net/@vinclair.93)
