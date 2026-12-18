# Changelog

All notable changes to this project are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.4.4] - 2026-12-18

### Fixed
- Sign in: when no browser tab opens, the Sign in window now shows the provider's sign-in link so you can open it yourself. Only an https link on the provider's own sign-in host is shown.

## [0.4.3] - 2026-12-18

### Added
- Chat can propose changes: ask it to update a price, a renewal date, a card or a status, or to add an account, a plan, a domain or a card. The panel shows each field before and after; nothing is written until you press Apply, and Undo puts it back. The assistant cannot delete anything.

### Changed
- The data text sent with a chat question ends each row with a short code (`p1`, `d2`, `a3`…) and now lists accounts and providers. The codes map to records only inside your browser tab.
- The list of editable fields per record moved from the UI into the core (`core.FIELDS`).

## [0.4.2] - 2026-12-17

### Changed
- The README's Install section starts with a message to send to Claude Code, Codex or Antigravity, then the one-line `npx` command.

### Removed
- The desktop icon, and `start.cmd`, `stop.cmd`, `start.sh` and `stop.sh`. stacktally no longer writes to your desktop. An icon made by 0.4.0 or 0.4.1 stops working once its folder is updated: delete it and run `node bin/stacktally.js` in that folder, or `npx github:vinclairvn/stacktally`.

## [0.4.1] - 2026-12-17

### Changed
- The README opens with pictures of the app as it is now and tells what the app is for: why it exists, what renews next, which AI account to use, what to drop, then install. The table of commands moved to `docs/cli.md`.
- The README says the MIT license covers the code; the stacktally name, the logo and the character drawings belong to VINCLAIR.
- The demo workspace is a small web studio: 13 plans, 6 domains, 5 websites, 4 projects, 5-hour and weekly AI quota, and months that differ.

### Fixed
- Vietnamese: the warning before your data is replaced, and its button, had lost their accents and could not be read.
- The note about domains with no website names the page that lists them. It still named a page that 0.4.0 removed.
- A pull request from a fork no longer fails CI because of the email in its commits.
- The Vietnamese README lists every feature that uses the network: AI quota, sign-in and chat were missing.

## [0.4.0] - 2026-12-16

### Added
- Getting started offers a StackTally icon on the desktop. It opens this copy of stacktally with the same data folder, so you do not have to find the folder again. No window stays open: stop stacktally from the status line in its sidebar. Offered only where stacktally runs from a folder you keep, not through npx.
- `start.cmd`, `stop.cmd`, `start.sh` and `stop.sh` sit at the top of the repository: download the ZIP or clone it, then double-click `start.cmd`. The README's Install section walks through it.
- Chat, from the button at the bottom right of every page, answers questions about your plans, domains, cards, spending and AI quota through a linked Codex account: pick a model, read the answer as it is written, ask again, stop. Your stacktally data goes to OpenAI with the question, without full email addresses or card numbers. The panel shows the exact text, and one click leaves your data out. Codex runs with its tools switched off, and only when it is signed in to the linked account.
- See what you paid for AI this month, per currency.

### Changed
- Every plan is listed on one page only: AI plans on AI accounts, hosting and domains on Domains & Hosting, the rest on Other software. The page that listed all plans is gone; its old address opens Spending.
- Spending (was Ledger) starts with the fixed cost of a month, split by group and by card; each group opens its own page. Ways to save moved here.
- Domains & Hosting starts with what a year costs, then each hosting plan and each domain with its yearly price, or a button to add the price. "Add hosting" records the plan and the hosting in one form.
- The panel of an AI account has a Sign in button while the account still needs it, and shows its quota first.
- A registrar plan whose domains carry the price no longer counts as "no price" in the monthly total.
- The default port is 7979 (it was 4747). A browser tab still open on the old address has to be opened again.
- Claude quota arrives without typing, also when Claude Code runs in VS Code: stacktally has Claude Code itself fetch the current quota (`claude -p /usage`, which sends nothing to the AI and uses no quota), then reads the number and the login email it belongs to. The login token is never opened.
- Quota is shown as Claude shows it: how much is used, the 5-hour quota first and the weekly one under it, each with its own reset time and a mark for the time already gone.
- The Today and AI pages ask linked accounts for a new number when the last check is more than five minutes old. The button still asks at once.
- Every Claude and ChatGPT account keeps its number current: one window lists them, and Sign in opens the provider's own page once per account. Claude Code or Codex keeps each login in a folder of its own. One Refresh reads them all.
- One Claude Code link now serves every Claude login on this computer. The email of the login says whose number it is, so switching accounts needs no new link and no question. The app asks only when a number carries the weekly reset of another account.
- An AI account is "at the limit" only when all of its quota is used, or when its provider says so. At 90 to 99% used it is "running low" and you can still chat with it. The 90% setting now only decides when the reminder goes out.
- Upcoming charges on Today: near is large, far is small. The total comes first, then the next charge in large type, then the rest of the window one line each. Charges expected in the 30 days after the window sit in one dashed strip, outside the total, that opens on a click. Overdue charges and a card that expires before the charge are red and say what to do; charges paid in the last 7 days are one line with a green check.
- AI quota has one rule on both pages: a current number offers Chat, an old one is grey and offers a refresh, a reached limit says when the account works again.
- A payment card looks like the card in your hand wherever you add, edit or open one, and asks for the last 4 digits only. A longer number is cut to its last 4 digits and the page says so.
- One colour per kind of button: teal goes forward, white goes back or cancels, red deletes. Deleting is confirmed in the app, and the question names what goes.
- One set of sizes for the whole app: five font sizes, three logo sizes, three kinds of row. Large is the page's one answer, normal is what needs you soon, slim is everything else.
- Today: the three money figures share one block, the to-do list has one line for each kind of work, and blocks side by side have the same height.
- The calendar is a ruled month sheet: each charge shows its logo, name and amount on its day, and the last column adds up the week. A domain that expires is marked on its day.
- AI accounts: one answer (the account to use now), then one list of accounts and plans with both quotas, the renewal and the price. Old numbers stand in their own grey group.
- A linked account is never asked to have its number typed. "Enter number" shows only for accounts without a link.
- On a phone each plan is one block.

### Fixed
- A bill added from a file or pasted text asks whether it is paid. An unpaid one is kept as an invoice and does not count as money spent, and the same invoice number is not recorded twice.
- A reached AI limit stays reached until its reset, even when the reading is old.
- On a phone the first-run setup no longer hides its steps behind the page.
- The chat calls an account by the name the pages show. A number after the name ("#2") is left for two accounts of one name at the same provider. A plan you have cancelled is given to the chat with the day it ends, not a charge.
- On Windows the page stacktally opens is connected at once. Before, Explorer dropped the pairing code from the link and the page said "Not connected". That page now explains in plain words how to get a connected one.

## [0.3.0] - 2026-12-14

### Added
- Link a local Codex or Claude Code account with `stacktally usage`. The server refreshes linked sources, and ambiguous weekly resets wait for account selection. A paired browser can also stop the server with explicit confirmation.
- Claude Code can collect quotas with or without an existing status line. The link preserves Git Bash and PowerShell commands on Windows and refuses installation from the temporary npx cache.
- The core can reconcile linked AI usage readings, track each quota window independently and warn when a provider reports usage at the configured limit. Reset reminders give the scheduled time for any provider.
- The AI accounts page leads with a card for the account to use now; every other account has its own card with what is left, when it refills and where the number came from, or a button to enter a new one. Codex and Claude Code are linked there.
- AI quota on Today shows what is left instead of what is used.
- One Add button takes a bank file, a pasted table, a stacktally file or a bill. Saved layouts are recognised, questions come one at a time, and price changes are applied only when ticked.
- The welcome screen of the first-run setup is one picture, one sentence and one button. A mascot replaces the drawings in the setup, in Getting started and on empty pages.
- The setup dialog is as tall as its content and keeps its top edge between steps. Service tiles show the usual price, three to a row.
- An empty Plans page offers twelve common services to tap and the bank file import. An empty Domains page takes the first name and expiry date on the page.
- A merchant you have matched to a plan is proposed for that plan in the next bank file.
- The status line in the sidebar opens a menu to close the page or stop stacktally.
- Automatic usage history is bounded. Collector-only usage writes preserve the existing financial backups.

### Fixed
- Card numbers are masked whatever number stands beside them and however their groups are spaced. A statement imported before masking adds nothing when it is imported again.
- A status line installation interrupted after Claude Code's settings were written can still be removed.
- A card that mixes readings of different ages shows the age of the oldest one and where that one came from.
- Workspaces whose typed usage entries carry another source label, such as "screenshot", can be saved again.
- Bank imports: when two layouts describe one charge, rows with the same bank reference are matched first, whatever their order. The same reference in another currency is held back instead of added twice. A row you unticked stays unticked when you choose a card or another layout.
- Two merchants that share their first two words are no longer taken for one when a plan is proposed.
- `stacktally usage link codex` shows the login it found and asks before saving the link (`--yes` skips the question). A flag without its value is refused.
- A second Codex login can be linked in the browser. Accounts whose emails start the same way show the whole address.
- A Claude Code settings file saved by another program right before stacktally's change is kept. An interrupted removal of the status line is recognised, and a link saved before a later step failed keeps working.
- A status line command that leaves a background job running no longer waits for the timeout on Linux and macOS.
- The last weekly number is kept when later readings leave it out, unchanged short windows stay current, weekly resets of every model are announced, and a small drift of the reset time no longer repeats a reminder.
- Refunds linked to both a charge and an invoice reduce spending once. Bank imports distinguish purchases on different selected cards and mask card-like digits in references, filenames and import keys.
- Opening AI accounts no longer runs version checks. Status line changes require a local link and a single-use preview ID. The wrapper streams input to your command and skips collection above 256 KiB or while disconnected or paused.
- Restored and imported sources start paused. Reconnect when an unidentified login gains an identity.
- Invalid weekly percentages in old workspaces now show a warning. New entries must be between 0 and 100 percent.
- Linked refunds now reduce the original invoice payment without hiding it.
- CSV imports report matching rows from other profiles and currency conflicts on existing keys. Each stored transaction holds back one matching row. A missing bank reference or card column in one layout no longer hides the match.
- The editor saves date and time fields in the workspace time zone.
- Setup leaves suggested prices and renewal dates unverified until you enter or change them.

## [0.2.3] - 2026-12-10

### Security
- Continuous integration now proves on Windows and Linux that a second account on the same computer cannot read a workspace or use its running server, for a new workspace and for one upgraded from an older version.
- A release is published only from a tag on `main` whose commit passed every CI job (Windows, Linux, macOS) in its newest CI run.

### Fixed
- Spending chart: the amount over the current month no longer covers a taller bar next to it.
- **Import "Add what's missing" no longer attaches records to the wrong item.** When a record in the file has the id of a record here but different content (a provider, account, email, card or anything else), nothing is imported. Before, the existing record was kept and new plans or transactions that pointed to that id were still added, so they were linked to a different provider, account or card. A custom group that plans in the file use, defined differently here, blocks the same way. The preview and `stacktally import` now list each clash with the fields that differ and how many records in the file point to it; the CLI exits with an error. Identical records are still skipped, and a record that differs only in its verification metadata does not block.
- Reminders: a channel that failed before the request left the machine, or got 408, 425, 429 or 5xx, is tried again on the next check, up to 3 attempts. A channel that succeeded is not sent again, and an attempt that may have arrived (timeout, shutdown) is not repeated. Each channel's result is kept in `data/reminders-sent.json`.
- `stacktally logo add` checks each redirect before following it (at most 3, only to cdn.jsdelivr.net and thesvg.org) and stops reading a download once it passes the size limit.
- The release zip and the package include `.github/SECURITY.md`, which the README links to for what leaves your machine.
- README and SECURITY: the reminder URLs you enter are the one place a secret token can be stored; how they are kept in backups and dropped on restore is now written down. SECURITY no longer says the network-boundary test catches every network use: it is a check on source code, not a sandbox.
- The GitHub Release now attaches `release-notes.md`, so every file listed in `SHA256SUMS` can be checked after download.
- README: the privacy section now lists the network features you can turn on (logo download, ntfy and webhook reminders, update check) instead of saying nothing is sent.

## [0.2.2] - 2026-12-08

### Security
- Stacktally restricts access to workspace data, backups, logos and state files on creation and upgrades existing workspace permissions on open.
- Workspace roots can be reached through symlinks or junctions. FAT, exFAT and SMB shares that cannot enforce and verify private permissions are unsupported.
- Starting or stopping Stacktally identifies an older server using the workspace and explains how to close it. On Linux and macOS, browser launch arguments contain only the path to a private redirect file.

### Added
- Arrange page: each block has a drag handle, a size switch S / M / L (1, 2 or 3 columns, replacing the 1/2/3 switch) and a "-" button that takes the block off the page (it is only hidden; your data is not touched). A toast says "<Block> removed" with Undo, and an empty dashed slot stays where the block was until you press Done. "Add block" opens a panel on the right that lists every block of the page: the ones on the page ("Added"), the ones you removed and the optional ones the page hides by default, each with an icon, a one-line description and an Add button. Add puts the block back into its own slot, else into the first empty slot, else at the end. In arrange mode "Done" is the only amber button of the page. A block definition may carry `desc` (an i18n key) for its description (else `blk.<page>.<id>`, else its name). The saved layout (`settings.ui.layout[page]`) keeps its format.
- Every section head has a thin line after its title that runs to the right edge of the block (before its link or buttons), on every page.
- Ledger shows spending by tracking group and the five highest-spend providers for the selected month, plus a month-over-month change chip. The monthly chart labels only the selected, highest and current bars and shows amounts on hover and keyboard focus. A single bracket marks the forecast.
- Optional desktop, ntfy and HTTPS webhook reminders while the local server runs. Settings previews a sample and can send a test. Browser and server share a persistent delivery log. Settings and `stacktally doctor` can also report newer releases through an opt-in daily check.
- Group colours: each tracking group has its own hue (apps cyan, AI indigo, domains brown, bills violet, insurance lime, memberships plum, loans slate, your own groups grey) in light and dark, as the tokens `--g-<group>-ink`, `-soft` and `-solid` in `ui/app.css`. They appear only as accents: the group tiles in the sidebar and on section heads, a group chip (icon and name) on each Today charge and each plan, the dots and bars of the "split by group" strip on Today, and the segments of the Ledger spend strip. Sections, rows and KPI tiles are not tinted. A test computes the contrast of every token pair (ink on soft 4.5:1, solid on the card 3:1).
- Status chips have one colour per urgency and always an icon: amber with a clock for a charge within 3 days, neutral with a calendar for later, red with an exclamation for overdue, green with a check for fine. The nearest charge on Today is no longer tinted.
- Today > Upcoming charges is grouped by date: This week, Next week, Later this month, Next month, Later (weeks run Monday to Sunday; Overdue comes first). Each subhead shows how many charges and their total in your report currency; the groups add up to the total at the foot. The "Paid" button is quieter. The strip above the list now splits the total by group instead of by card.
- Calendar block on Today (`calendar` in `settings.ui.layout.today`, arrange, resize and hide like any block): a Monday-to-Sunday month grid with up to two logos and a "+N" badge per day, today circled, the day of the next charge selected, that day's charges listed with Paid, the month total below, previous and next month, and a "View all" link to Plans. Charges come from the same schedule as the rest of the app; a trial ending and an overdue plan show as markers. Arrow keys move between days, Home and End go to the start and end of the week, Page Up and Page Down change the month. On a workspace with few items (6 or fewer live plans and domains, nothing red) the calendar and the hints take the bottom row and the To do list waits in Arrange page; otherwise it sits under To do. An empty workspace shows an empty calendar with the one "Add your first plan" button.
- "Dismiss all" under the savings hints on Today hides the listed hints for good: their keys (`kind:id`) go to `settings.ui.hintsDismissed`.
- Import stacktally and Wallos JSON from Settings or with `stacktally import`. The Settings dialog previews plans, skipped fields, currency issues and conflicts. Inactive Wallos plans import as paused. Before replacing a workspace, the preview lists record counts for the current workspace and the incoming file. Stacktally saves a safety copy before replacement.
- Price history and "Price went up": a plan's price over time is read from what is already stored (the audit log of `price` and `expectedRenewal` changes, plus invoices and bank charges linked to the plan), so nothing new is saved. The plan drawer lists it ("Price history", newest first, with the percent change). A live plan whose newest price is higher than the one before it, in the same currency and within the last 60 days, appears on Today in the to-do list under "Price went up" (old → new), and in `stacktally summary` (`priceRises` in `--json`). A change of currency is not counted as a rise. Core: `priceHistory(db, subId)` and `priceRises(db, nowMs, days?)`.
- Free trials: a plan with status `trial` can have `trialEndsAt` (a date). It gives one "trial ends" event with the price charged after it (`expectedRenewal`, else `price`; an unknown price stays unknown). Today lists it under "Trials ending" with Keep and Drop, and the browser reminds you on your alert days until you decide. A trial with `cancelsAt` on or before its end, or already marked keep, is not asked again. The plan editor shows the field only while the status is Trial. The event carries no money, so no total changes (`renewals()` kind `trial_ends`).

- "Price went up" also lists domains (`renewalPrice` changes from the audit log) and has a "Got it" button. It stores the date of the rise on the plan or domain (`priceRiseSeenAt`, in the schema and validated as a date) with an Undo toast; a later rise shows again. `priceRises` now returns `{ c, rec, sub | domain, ... }` and takes `all`; `priceRiseSeenOps(db, c, id)` builds the write. `stacktally summary` marks each rise as plan or domain.
- Calendar export: a trial with `trialEndsAt` is one event on the day the trial ends ("Trial ends · then $20.00/mo"; no amount when the price after the trial is unknown) instead of a repeating event on the next charge.
- "Charged after you canceled": a bank charge dated more than 2 days after a plan was canceled (linked to the plan, or an unlinked line that strongly matches it) appears in a red group on Today with an Open transaction button, and in `stacktally risks` and `summary`. Core: `chargedAfterCancel(db, nowMs, days = 90)`.
- "Looks like a subscription" in the Ledger's Not matched block: bank charges with the same merchant, at least 3 times, spaced like a week, month or year, with similar amounts and no plan. "Add as plan" opens the plan form filled in; "Not a subscription" is remembered in `settings.notSubscriptions` and can be undone. Nothing is created or linked on its own. Core: `recurringSuspects(db, nowMs)`, `notSubscriptionOps(db, key)`.
- Undo now also reverses setting changes (`invertOps` handles `setting` ops).

### Changed
- Plans and Domains toolbars: the page head has Arrange page, Export .ics, Export CSV and one amber primary (Add plan, Add domain; Export .ics is new on Domains). Group tabs (Plans), registrar tabs with logos and the By month / Full table switch (Domains) are one tab component with icon or logo, label and count; the selected tab has a light teal tint and a teal underline. Filter chips have an icon, label and count; an active chip has a teal outline, a light tint and an x, and a "Clear filters" link appears only while one is on. The status select and the card title that repeated a count are gone; "Show canceled (N)" is one chip. Add website and Add hosting moved to the Websites & hosting card.
- Today's calendar shows ledger payments and totals for up to 24 months, with paid and upcoming amounts shown separately in the current month. Empty days preview the next scheduled charge, and the empty calendar shares a row with Getting started.
- One size, level and colour per role: filter chips, status chips, group chips, count pills, buttons, small buttons, tabs and segments, selects, search boxes, icon buttons and form fields each have one height, font size, padding and border/lip, set by role tokens at the top of `ui/app.css`. The Today and Calendar tabs, the Keep/Not yet/Drop switch, the view switches and the arrange 1/2/3 switch are now one segment control; registrar tabs are filter chips; the AI card status and "Use this one" marks are ordinary chips. Colour keeps one meaning: the "use this one" card no longer has a navy lip and amber ring.
- Cards of one type in a row (AI accounts, projects, KPI tiles) have equal height, also in arrange mode; the icon buttons of an AI account card sit at the bottom.

### Fixed
- Plans > All plans: the Keep / Not yet / Drop switch is no longer cut off at the right edge of the table.
- Dark theme: the Visa, Mastercard and American Express logos in card chips sit on a light tile and can be read.
- Arrange page: a saved block width (1, 2 or 3 columns) now applies outside edit mode. The pattern that swaps the column class in a block's html contained a stray backspace character, so it never matched and blocks kept their default width. `withWidth` moved to `ui/lib/layout.js` with a test.
- Month-end payments keep their billing day across short months. Matching a bank charge replaces the recorded manual payment for that bill.
- Restore and wipe require the confirmed workspace revision and a flushed safety copy before replacement. Undo checks for intervening edits.
- CSV imports distinguish cards and reconcile interrupted batches with the saved workspace before retrying.
- Calendar exports stop renewal events at cancellation, use stable opaque event IDs and redact card suffixes from names.
- `transactions.cycleKey` and `transactions.markedPaid` are now in the schema. Validation refuses a malformed `cycleKey`, a `markedPaid` that is not true or false, and two non-refund transactions with the same `cycleKey` (`duplicate_cycle_key`).

## [0.2.1] - 2026-12-08

### Added
- "Paid" on each Today row for a plan's next bill: it adds a ledger entry for the plan's price and moves the renewal one cycle. Nothing moves on its own; an overdue plan moves one cycle per click. Each bill has a key (`transactions.cycleKey = <planId>@<due day>`, plus `markedPaid: true`), so "Paid" and a later bank match never move the same bill twice; confirming a bank line for a bill already marked paid replaces the Paid entry.
- Calendar export: "Export to calendar (.ics)" on the Plans page and in Settings > Data, and `stacktally export ics [--out file]`. Each live plan and each domain is an all-day event that repeats with its cycle, with reminders at your alert days (default 7, 14 and 30 days before, at 09:00). An ending plan is one "ends" event. Only names, providers, amounts and dates go into the file, no emails or card digits. Export again after changes.
- Bank CSV import in the page (Ledger > Import bank CSV), with no command line: choose or drop a file (UTF-8, UTF-8 with BOM or UTF-16), see the first 10 rows, match the columns (the page guesses them from the header words, in English or Vietnamese: separator, decimal mark, date order, date, description, amount or debit and credit, currency, card last 4), pick which sign is spending, and read "N new, M duplicates, K skipped" before anything is written. Import saves in batches of at most 2,000 rows (about 1 MB), so a big statement stays under the server's 5 MB request limit. "Save as profile" stores the choices in `settings.csvProfiles`, where `stacktally import-csv` reads them too; saved profiles are offered next time. A debit/credit file imports only the debit column unless you map the credit column (a credit is read as a refund).
- Undo for Paid, Match and cancel actions: a toast with Undo for 9 seconds reverses every record the action changed.
- Cancel renewal in the plan drawer: "Use until <date>" (status `canceling`, `cancelsAt` = next renewal) or "Stop today" (`canceled`). A plan that is ending can be resumed; a canceled plan can be turned back on. The AI and Plans tables have "Show N canceled plans".
- The sidebar shows the app version next to VINCLAIR.
- Settings > Backups lists every backup (date, revision, size) with Restore, and has "Delete all data", which needs a typed word. Both save the current file first. Server routes: `GET /api/backups`, `POST /api/restore`, `POST /api/wipe` (token required).
- Exchange rates: each rate shows its age ("rate from 63 days ago"); a cross rate shows the older of its two dates. Switching the report currency when a rate is missing opens the rate form first. "Rates your prices use" lists every currency your prices need.
- Each GitHub Release has a `SHA256SUMS` file, so a download can be checked with `sha256sum -c SHA256SUMS`.

### Changed
- Matching a bank line: the button names the plan ("Match to ChatGPT Plus"); candidates are ranked by the merchant words against the provider name, aliases and plan name, then card, amount and date. Confirming a match for a plan's next bill moves the renewal forward.

### Fixed
- Bank CSV import: a semicolon or decimal-comma file with dates like 01/12/2026 is read day first even on the English page, and the dialog says when a date reads two ways (1 Dec or 12 Jan). A file with a currency column no longer shows a second currency box; a Vietnamese-looking file with no currency column is read as VND. Rows that are money in (a credit column left unmapped) are counted as "money in (not a charge)", not as unreadable. The dialog fits a 360 px screen and scrolls to the top for a new file.
- The page asks the server for a logo only when the server has that file (`/api/info` lists the slugs), so a bundled-set gap such as OpenAI no longer shows as a 404 in the console. Logos added with `stacktally logo add` still show.
- Narrow screens: the table toolbar on Plans and Ledger wraps instead of overlapping, the plan drawer rows stay inside their card, and the cancel choice is as wide as the cards below it. The Plans table keeps space to the right of the Keep / Not yet / Drop control in Vietnamese. Backup times in Settings use the app's date style (DD/MM/YYYY in Vietnamese).
- Ledger: an "Import bank CSV" button in the Paid items header.
- A bank line dated on the plan's own next renewal day was treated as the following cycle and never matched.
- README: backups are kept by time (the last 30, one per day for 14 days, one per week for 8 weeks), not only the last 30.
- Logo notes no longer say the bundled logos are "MIT or CC0 only". The file licence covers only the drawing; every logo is a trademark of its owner, used only to name the service.

## [0.2.0] - 2026-12-08

### Added
- English web interface, with Vietnamese as an option. The language is `settings.lang` when set, else the browser language (`vi*` gives Vietnamese, anything else English). Switch it in Settings > Appearance; it saves `settings.lang` like any other change. Dates, numbers and `<html lang>` follow it. All interface text lives in `ui/i18n/en.js` and `ui/i18n/vi.js`.
- Any report currency. `settings.reportCurrency` is an ISO 4217 code and sets the currency of every total. `settings.fx` holds dated rate pairs such as `USD_VND` or `EUR_USD`; a conversion uses the pair, its inverse, or a cross through one shared currency, and a missing rate stays unknown. Settings has a report currency selector, a rate-pair editor and budgets in their own currency. The demo workspace reports in USD.
- Today page redesign. The total of upcoming charges is the largest number on the page, split by card with share bars. The nearest charge leads the list and has a countdown chip. Plans, Domains, Ledger and Today show two aligned money columns, "Original" (the provider's own currency) and "≈ report currency", and the converted column adds up to the total above it. With no rate, the cell says so and the total gets "≥".
- "AI quota" block for any provider that has usage readings (`core.usageStatus(db, accountId, nowMs)`, state `ready`, `low`, `limit` or `unknown`). With no readings, the right column shows the next block that has data: payment cards, domains expiring, savings hints. `stacktally summary` lists every account with usage readings (`usage` in `--json`).
- Arrange page on every page: drag blocks (or use the arrow keys on a handle), hide or show them, and set each to 1, 2 or 3 columns. The layout is saved as `settings.ui.layout[page]` through the normal write path, and `validate` checks its shape. "Reset to default" removes it. A broken layout, or one naming a block that no longer exists, falls back to the default for that page. Payment cards and Domains expiring are normal Today blocks.
- Tracking groups. `settings.tracking` picks what the app follows: apps, AI, domains, bills, insurance, memberships, loans, and groups of your own (`custom: [{ id: "grp_...", name }]`). The sidebar, Plans filters, chips and Today follow the groups that are on, and Settings has a "What you track" section. Hiding a group changes no data; its upcoming charges still show on Today, and the Ledger still counts the money paid. With no setting, `core.trackingOf(db)` turns on every group that has data and writes nothing.
- Plan categories `bill`, `insurance`, `membership` and `loan`; an optional `groupId` (a custom group); `priceVaries: true` for a bill that changes every month (the price is a typical amount and totals that include it show "≈"). New validation codes: `bad_tracking`, `bad_tracking_custom`, `duplicate_tracking_group`, `unknown_tracking_group`, `dangling_group`, `bad_price_varies`.
- Page titles that name the page, light and dark favicons, a web app manifest, and basic accessibility labels.
- Onboarding illustrations for empty pages.
- First-run setup on an empty workspace, in five skippable steps: welcome, basics (language, report currency, time zone), what you track, your plans (typical prices to edit, or a bank CSV), cards and reminders. Nothing is written until Finish. With no exchange rate, typical prices are shown as a hint and never invented in another currency. Cards keep only label, network, last 4 digits and expiry. New settings: `onboarded`, `ui.gettingStartedDone`, `ui.backupChecked`.
- "Getting started" checklist on Today after setup (an arrangeable block that can be hidden); empty Plans and Domains pages show an illustration and one action; Settings has "Run setup again". The demo stays separate: `stacktally demo`.
- "+ New provider…" in the plan form, so a first plan can be added on an empty workspace.
- `core.convertColumn(db, entries, to)` converts one table column and returns rows and a total that add up exactly.

- Brand logos: 27 more bundled logos (Canva, Adobe, Slack, Disney+, Microsoft and others, MIT or CC0 only) and the Visa, Mastercard and American Express logos. Setup template tiles and card pickers show them; a provider made in setup or with "+ New provider…" keeps its template's logo.
- Type to add a service: setup step 4 has a search box over a catalog of about 80 common services (logo, group, typical price); Enter adds anything not listed under its own name.
- Common currencies first: currency lists start with USD, EUR, GBP, JPY, CAD, AUD, CHF, SGD and VND. A time zone like `Etc/GMT-7` is shown as UTC+07:00.
- `stacktally restore <backup-file|latest> [--dry]`, and `backups` shows date, revision and size (`--json`: `{ file, date, revision, bytes }`).
- CSV profiles take `sign` (`debit-positive`, `debit-negative`, `auto`; default `auto`) for a single `amount` column. A US-style statement (debits negative) now imports as charges, and incoming money such as pay is skipped instead of counted as spending. `import-csv --json` returns `skippedReasons` and `sign`. See [docs/cli.md](docs/cli.md#csv-import-and-the-sign-of-amounts).
- `core.forecastWindow(db, fromMs, toMs, nowMs)`: every charge and domain auto-renewal inside a window, repeats included.

### Changed
- Schema version 2. On load, `settings.budgets` items with `monthlyVND` become `{ monthly, currency }`, keeping the number in VND, and amounts saved without a currency are stamped VND (their meaning in 0.1). Older files migrate on their own; a file saved by 0.2.0 has schema 2.
- Report currency default: with no `settings.reportCurrency`, a workspace with any VND data stays in VND, a new one follows the currency most amounts use, else USD. Totals on a real VND workspace are unchanged (checked on 303 totals over 25 months).
- Neutral money field names (`amount`, `total`, `monthly`). `core.toVND` is deprecated and kept until 0.3.
- `core.claudeStatus` is now a thin alias of `usageStatus` and keeps its old state names; it is removed in 0.3. In `summary --json`, `claude` stays for one release; read `usage` instead.
- One money formatter (`Intl`) for the web UI and the CLI. Amounts never break across lines. "≈" marks only conversions and forecasts; "≥" marks totals with a missing price or rate.
- `validate` returns each error and warning as `{code, at, params}` instead of a Vietnamese sentence. The UI and the CLI write the sentence in their language, so an English CLI no longer prints Vietnamese validation messages. `validate --json` and `apply --json` list these objects. Match hints, verification reasons and savings hints are codes too, and the core no longer holds the Vietnamese status labels (`core.L` and `core.COLL_NAME` are gone; `exportCols` takes the translator).
- The UI is split into plain ES modules (`ui/state.js`, `ui/render.js`, `ui/views/`, `ui/lib/` and others). The server serves `/lib/<name>.js` and `/views/<name>.js` (names `a-z0-9-` only).
- Browser reminders follow `settings.alertDays` (default 7, 14 and 30 days), once per charge and threshold.
- Cards keep their content height outside Today's first row. The NameSilo logo is cropped to its mark so it matches the other logos.

### Fixed
- The Ledger forecast "Expected charges in the next 3 months" counted each plan once (or not at all) instead of every renewal, so 1.4M a month showed as about 300k. `core.renewals` treated the start of a future window as "now" and called every plan that renews before it overdue, so none of its repeats were counted. The window now counts each renewal (`forecastWindow`); the dates of overdue plans are still not rolled forward. Month totals on Today (`forecastMonth`) were not affected.
- Bank CSV: a statement where debits are negative no longer turns every debit into a refund and every payroll row into spending (see `sign` above).
- Card-number scan needs a Luhn-valid run and skips id and reference fields, so a bank reference no longer blocks every save.
- A data file from a newer stacktally opens read-only and is never written; top-level keys this version does not know survive a save.
- Backups rotate by time (newest 30, one a day for 14 days, one a week for 8 weeks) instead of by count.
- `validate` rejects impossible dates, non-numeric amounts and a time zone offset out of range.
- CSV import keeps identical same-day charges (each gets an occurrence number in its key), and `skipRows: 0` stays 0.
- Every `/api` route except `/api/health` needs the session token, reads included; requests over the size limit get 413.
- The CLI and the launchers check for Node 22, and for an older server already running on the workspace.
- Setup: records typed in setup count as verified (source "typed by you in setup"), so they no longer fill the verify queue; verify chips are grouped by name.
- Money uses the narrow currency symbol (`$` instead of `US$` in Vietnamese).
- Card chips fit without cutting, selected card networks and reminder days use an outline and a check, typed rows get a price placeholder, and a hero with no prices shows "—".
- Bank CSV rows without a currency column use the profile currency, then VND; they no longer take the report currency.
- Editing a record in a currency outside the short list (for example GBP) no longer rewrites its price as USD; untouched money fields are not saved again.
- Stored values are escaped wherever they reach the page (usage percentages, card expiry, audit fields, sidebar links).
- A rate dated after the money falls back to the earliest later quote; cross rates keep both dates; conversion and display round the same way.
- Totals and budgets count amounts that could not be converted; a total with an unconverted refund is marked partial instead of "≥".
- `validate` rejects currency codes that are not three letters and card day, month or year fields out of range.
- Layout: toolbars wrap instead of overflowing, "Export CSV" stays on the toolbar row, "(N charges)" never splits, long emails are cut with the full address on hover, and the backup note is one sentence.
- Wording pass in both languages: one "Matched / Not matched" wording, "Unknown provider", shorter Ledger intro, "Chưa chốt" for an open renewal decision, and no doubled "Tháng" on month cards.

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

[0.4.4]: https://github.com/vinclairvn/stacktally/compare/v0.4.3...v0.4.4
[0.4.3]: https://github.com/vinclairvn/stacktally/compare/v0.4.2...v0.4.3
[0.4.2]: https://github.com/vinclairvn/stacktally/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/vinclairvn/stacktally/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/vinclairvn/stacktally/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/vinclairvn/stacktally/compare/v0.2.3...v0.3.0
[0.2.3]: https://github.com/vinclairvn/stacktally/compare/v0.2.2...v0.2.3
[0.2.2]: https://github.com/vinclairvn/stacktally/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/vinclairvn/stacktally/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/vinclairvn/stacktally/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/vinclairvn/stacktally/releases/tag/v0.1.0
