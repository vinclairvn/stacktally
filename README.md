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

## Install

stacktally runs on your own computer and opens in your browser at `http://127.0.0.1:7979`. Only you can reach that address. It needs no account and nothing else from the internet.

**1. Install Node.js** (once). Download it from [nodejs.org](https://nodejs.org), version 22 or newer, and install it with the default choices.

**2. Get stacktally.** On this page, press **Code**, then **Download ZIP**. Unzip it into a folder you keep, for example `Documents\stacktally`. With git: `git clone https://github.com/vinclairvn/stacktally`.

**3. Open it.** In that folder, double-click `start.cmd` (Windows). On macOS or Linux, run `./start.sh` in a terminal. Your browser opens stacktally. A small window stays open while it runs: closing it closes stacktally. Your data is kept.

**Next time** do step 3 again. `stop.cmd` (or `./stop.sh`) closes it from outside the browser.

Your data lives in `%LOCALAPPDATA%\StackTally` (Windows) or `~/.stacktally` (macOS, Linux), outside the stacktally folder, so a newer copy of stacktally opens the same data. Pass `--data <folder>` to keep it elsewhere.

**Other ways**
- A fixed version: the zip on [GitHub Releases](https://github.com/vinclairvn/stacktally/releases) holds the same files and changes only when you download a new one.
- From a terminal, without keeping a folder: `npx github:vinclairvn/stacktally` (add `demo` to look around with made-up data). It runs from a temporary folder, so linking Claude Code needs one of the ways above.
- To work on the code, see [CONTRIBUTING](.github/CONTRIBUTING.md).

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
- Network use is off by default. Only ntfy and webhook reminders, the update check, `stacktally logo add`, and the AI accounts you link (quota, sign-in and chat) reach the network, and only after you turn them on or run them. Chat sends your stacktally data with your question unless you switch that off. What each one sends and where: [What leaves your machine](.github/SECURITY.md#what-leaves-your-machine).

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
