<p align="center"><img src="docs/images/banner.webp" width="100%" alt="stacktally. Know what renews. A smiling stack of banknotes rings a bell and points at a date circled on a calendar."></p>

<p align="center">
  <a href="#install"><img src="docs/images/button-download.webp" height="40" alt="Download"></a>
  <a href="#try-it-with-made-up-data"><img src="docs/images/button-demo.webp" height="40" alt="Try the demo"></a>
  <a href="docs/README.vi.md"><img src="docs/images/button-vi.webp" height="40" alt="Tiếng Việt"></a>
</p>

<p align="center"><kbd>Free</kbd> &nbsp;<kbd>Runs on your computer</kbd> &nbsp;<kbd>No account</kbd> &nbsp;<kbd>Windows, macOS, Linux</kbd></p>

<p align="center">stacktally shows which AI plans, apps and domains renew next, how much they cost, and which card pays.</p>

<p align="center">
  <a href="https://github.com/vinclairvn/stacktally/actions/workflows/ci.yml"><img src="https://github.com/vinclairvn/stacktally/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node 22 or newer">
  <br>A product of <b>VINCLAIR</b>
</p>

## Why it exists

Each plan is small, so it is easy to lose track. One is on this card and another on that one. Some charge every month, and some only once a year, long after you stopped thinking about them. Often the message from your bank is the first reminder that you still pay for something.

stacktally puts all of them on one page: AI plans, apps, domains, hosting, bills, insurance, memberships and loans. Open it in the morning and you know what will be charged, when, and on which card, while there is still time to change your mind.

## What renews next?

The Today page starts with one number: everything that will be charged in the next 14 days. In the demo that is $94.43. The next charge stands right under it in large type: Claude Pro, $20, in 3 days, on the Visa. The later ones follow, one line each.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/today-dark.webp"><img src="docs/images/today.webp" width="100%" alt="The Today page on made-up demo data: the total of the next 14 days, the next charge in large type, the charges after it, and AI quota beside them"></picture></p>

A card that expires before its next charge turns red, so you can change it before the payment fails. When a charge has gone through, press <kbd>Mark paid</kbd>. stacktally records it and moves the plan to its next date.

## Which AI account can I use now?

If you pay for more than one AI account, you know the moment when one stops in the middle of your work. stacktally keeps the 5-hour and the weekly quota of every account side by side, and puts the one with the most left at the top.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/ai-dark.webp"><img src="docs/images/ai.webp" width="100%" alt="A drawn character turns a dial beside the Use now panel: account studio, 22 percent of the 5-hour quota and 38 percent of the weekly quota used"></picture></p>

Link Claude Code or Codex once and the numbers arrive by themselves. It never opens your login token. For any other account you type the number in. When an account has run out, you see the day and time it works again.

## What can I drop?

Plans outlive the work they were bought for. Tell stacktally which project uses which plan, and it points out the ones that only serve projects you have paused or closed. In the demo, Buffer still costs $6 a month for a project that is on hold. It also shows prices that went up, with the old price beside the new one.

<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/save-dark.webp"><img src="docs/images/save.webp" width="100%" alt="The Ways to save panel beside a drawn character holding up one of four cards"></picture></p>

Before a yearly plan renews, it asks you to choose <kbd>Keep</kbd> or <kbd>Drop</kbd>.

> [!NOTE]
> stacktally does not cancel anything for you. After you choose Drop, it reminds you to turn off the renewal at the provider.

## The rest of the app

<table>
  <tr>
    <td width="34%"><img src="assets/illustrations/track.webp" width="100%" alt="The character ticks a checklist"></td>
    <td width="66%"><b>Spending</b><br><br>Your fixed cost of a month, split by group and by card, and then what you really paid, month by month. Drop in a CSV file from your bank and it matches each line to its plan, so you notice a charge you do not recognise.</td>
  </tr>
  <tr>
    <td width="34%"><img src="assets/illustrations/empty-domains.webp" width="100%" alt="The character beside a globe"></td>
    <td width="66%"><b>Domains &amp; Hosting</b><br><br>Every domain with its registrar, its yearly price and its renewal date. The ones that will not renew by themselves are marked.</td>
  </tr>
  <tr>
    <td width="34%"><img src="assets/illustrations/cards.webp" width="100%" alt="The character holds a payment card beside an alarm clock"></td>
    <td width="66%"><b>Accounts, email and cards</b><br><br>Where too much hangs on one thing: one email that logs into most of your accounts, or one card that pays for nearly everything and is about to expire.</td>
  </tr>
</table>

There is also a calendar you can export to Google Calendar or Outlook, reminders, and a chat about your own numbers through a Codex account you link. You choose the currency, English or Vietnamese, light or dark, and which blocks each page shows. Scripts and AI agents can use the [command line](docs/cli.md).

## Install

<table>
  <tr>
    <td width="26%"><img src="assets/illustrations/getting-started.webp" width="100%" alt="The character walks and waves"></td>
    <td width="74%"><b>Ask the AI you already use</b><br><br>Claude Code, Codex or Antigravity can install stacktally for you. Copy the lines below and send them.</td>
  </tr>
</table>

```
Install stacktally for me:
https://github.com/vinclairvn/stacktally
1. Clone it into a folder I will keep.
2. Check that I have Node.js 22 or newer.
3. Run: node bin/stacktally.js
```

Or open it yourself with one line, if you have [Node.js](https://nodejs.org) 22 or newer:

```
npx github:vinclairvn/stacktally
```

To link Claude Code, use the first way: the link needs a folder that stays, and npx runs from a temporary one.

Your browser opens stacktally at `http://127.0.0.1:7979`, an address that other computers cannot reach. A short setup asks what you pay for and suggests common plans with their usual price, so you correct a number instead of typing everything. You can skip it.

stacktally runs until you close that terminal window. To open it again, run the same command.

### Try it with made-up data

```
npx github:vinclairvn/stacktally demo
```

It opens the workspace you see in the pictures, apart from your own data.

## Data and privacy

A list like this says a lot about you, so it stays on your computer, in one folder you can copy or delete.

<table>
  <tr>
    <td width="26%"><b>Where it is</b></td>
    <td width="74%"><code>%LOCALAPPDATA%\StackTally</code> on Windows, <code>~/.stacktally</code> on macOS and Linux. Every save makes a backup there.</td>
  </tr>
  <tr>
    <td width="26%"><b>Never stored</b></td>
    <td width="74%">Passwords, API keys, full card numbers, CVV and PIN. Of a card it keeps the last 4 digits and the expiry month. A reminder address you enter may hold a secret token, and it is saved with your data.</td>
  </tr>
  <tr>
    <td width="26%"><b>Network</b></td>
    <td width="74%">Off until you turn on a feature that needs it: reminders, the update check, logo downloads, and the AI accounts you link.</td>
  </tr>
  <tr>
    <td width="26%"><b>Chat</b></td>
    <td width="74%">Sends your stacktally data with your question, unless you switch that off.</td>
  </tr>
</table>

What each feature sends, and where, is listed in [what leaves your machine](.github/SECURITY.md#what-leaves-your-machine).

> [!IMPORTANT]
> Copy the data folder to another disk now and then. The backups sit beside your data, so a broken disk takes both.

## Questions

<details>
<summary><b>Does it connect to my bank?</b></summary>

No. You add plans yourself, or drop in a CSV statement that you downloaded from your bank.

</details>

<details>
<summary><b>Can I open it on my phone?</b></summary>

Not over the network. Only the computer it runs on can open it. You can export the calendar and see the dates on your phone.

</details>

<details>
<summary><b>What happens to my data when I install a new version?</b></summary>

It stays. Your data lives outside the stacktally folder, so the new version opens the same data.

</details>

<details>
<summary><b>How do I remove it?</b></summary>

Delete the stacktally folder if you cloned it, and the data folder if you no longer want the data. If you linked Claude Code, disconnect it on the AI accounts page first.

</details>

## Contributing

Bug reports, ideas and pull requests are welcome: start with [CONTRIBUTING](.github/CONTRIBUTING.md). How it works: [architecture](docs/architecture.md), [data model](docs/data-model.md), [changelog](CHANGELOG.md).

MIT © 2026 VINCLAIR · [vinclair.cloud](https://vinclair.cloud) · [Threads](https://www.threads.net/@vinclair.93)

The MIT license covers the code. The stacktally name, the logo and the character drawings are not part of it and belong to VINCLAIR.

Service logos belong to their owners and only identify the services ([sources](assets/logos/sources.json)). Nunito font: SIL Open Font License 1.1.
