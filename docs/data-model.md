# Data model

The database is one JSON file, `data/stacktally.json` (named `data/acc.json` before 0.1.0; the first run renames it and keeps a copy in `backups/`). The schema lives in one place: `SPEC` in [`src/core/index.js`](../src/core/index.js). This page describes it; the code is the source of truth.

## File shape

```json
{
  "meta": { "schemaVersion": 2, "revision": 12, "updatedAt": "...", "updatedBy": "ui" },
  "settings": { "fx": [], "budgets": [], "csvProfiles": [], "alertDays": [7, 14, 30], "tzOffsetMin": 420 },
  "providers": [], "projects": [], "emails": [], "accounts": [], "paymentMethods": [],
  "subscriptions": [], "transactions": [], "invoices": [], "domains": [], "websites": [],
  "hostings": [], "usageObs": [], "evidence": [], "audit": []
}
```

- `settings` holds the workspace options. Fixed values: `lang` (`en` or `vi`, optional) picks the language of CLI and server messages and of the web UI (unset: the `STACKTALLY_LANG` variable for the CLI, the browser language for the UI, then `en`); `tzOffsetMin` is the time zone. The rest is free-form: `fx`, `budgets`, `csvProfiles`, `alertDays`, `staleDays` and so on.
- `meta.revision` goes up by one on every write that changes something. It is the optimistic-lock value.
- `meta.schemaVersion` is the schema version. `migrate` upgrades older files step by step when they are loaded. A file with no number counts as version 1. A number that is not a positive whole number, or is higher than this version knows, is refused with a clear error (`newer_schema`, `bad_schema_version`) and the file is not written. A top-level key this version does not know is kept on every write.
- `settings.tracking` says which kinds of recurring cost the app shows: `{ "groups": ["apps", "bills"], "custom": [{ "id": "grp_pet_care", "name": "Pet care" }] }`. Groups are `apps`, `ai`, `domains`, `bills`, `insurance`, `memberships`, `loans`, and the ids of the custom groups; `groups` lists those that are on. A plan belongs to its custom group (`groupId`) or, by `category`: ai is `ai`; domain and hosting are `domains`; bill, insurance, membership and loan are the group of the same name; saas, social, email, wp-license, other and none are `apps`. Domains, websites and hostings belong to `domains`. Unset, `core.trackingOf(db)` turns on every group that has data (an empty workspace gets `apps`) and writes nothing. A group that is off is only left out of its own views; its records stay and the ledger still counts the money paid. A plan may set `priceVaries: true` (a bill whose amount changes every month): its price is a typical amount and every total that includes it is marked estimated.
- `settings.notSubscriptions` is a list of merchant keys (lower-case letters, digits and spaces, at most 500) that the owner marked "Not a subscription" in the Ledger; `recurringSuspects` skips them. `validate` rejects any other shape (`bad_setting`).
- `settings.ui.layout` stores the page layouts set with "Arrange page": `{ "layout": { "today": [{ "id": "upcoming", "w": 2, "hidden": false }] } }`. A page key is lower-case letters; each entry has a block `id` and, optionally, `w` (1, 2 or 3 columns) and `hidden`. `validate` rejects any other shape; the UI drops block ids it no longer knows and appends new blocks. `hidden: true` is both "removed with the minus button" and "optional block the page hides by default"; the "Add block" panel lists both and Add sets it back to false (and may move the entry to the empty slot or to the end of the list). The empty slot a removed block leaves lasts only until Done and is not saved.
- Today's blocks have these ids: `upcoming`, `aiquota`, `cards`, `domains_exp`, `started`, `spent`, `forecast`, `recurring`, `todo`, `savings` (shown as "Ways to save") and `calendar`. `settings.ui.hintsDismissed` is a list of `kind:id` keys of savings hints the owner dismissed with "Dismiss all" (at most 200); a hint that is not in the list shows again.
- `settings.onboarded` is the date (`2026-12-07`) the first-run setup finished or was skipped. The setup wizard opens only on a workspace with no record in any collection (the audit log does not count) and no `onboarded`; a workspace with data never sees it. "Run setup again" in Settings opens it on any workspace and writes the date again.
- `settings.ui.gettingStartedDone` (date) hides the "Getting started" list on Today, which shows once `onboarded` is set. `settings.ui.backupChecked` (date) ticks its "check where your backups go" item. Both sit next to `layout` in `settings.ui`; a page layout save keeps them.
- `settings.alertDays` (a list of 7, 14 and 30) are the days before a charge for which the browser shows a reminder, once per charge and day. The setup writes it from the "Remind me before a charge" buttons. `settings.tzOffsetMin` is a fixed offset in minutes east of UTC; the setup writes this computer's offset at that moment (it does not follow daylight saving).
- Records made by the setup carry `status: unverified`, the source `ev_setup` (evidence type `manual`, ref "Typed in setup") and `scope: personal`. Typical prices come from `ui/lib/templates.js` in USD; a card keeps only its label, network, last 4 digits and expiry.
- Dates are ISO strings. A date without a time (`2026-03-01`) is read as midnight in the workspace time zone (`settings.tzOffsetMin`, minutes east of UTC).
- Money is `{ "amount": 12.5, "currency": "USD" }`, always in the currency the provider charges. Totals are shown in one **report currency**: `settings.reportCurrency` (an ISO 4217 code such as `USD`, `EUR`, `VND`). Unset, it is `VND` when the data has anything in VND, else the currency most amounts use, else `USD`.
- `settings.fx` is a list of dated rates. Each entry holds one or more pairs `"AAA_BBB": n` (one AAA buys n BBB), for example `{ "date": "2026-01-01", "USD_VND": 25000, "EUR_USD": 1.08 }`. A conversion uses the pair, else its inverse, else a cross through one shared currency (EUR → USD → VND). The rate in force on a date is the latest one dated on or before it; with none, the earliest later rate stands in and the result is marked as estimated. A missing rate gives `null`, never a guess.
- `settings.budgets` items are `{ id, scope, key, monthly, currency }` (schema 2; schema 1 files with `monthlyVND` are migrated on load, the number kept in VND).
- `transactions[].chargedVND` is what a Vietnamese bank actually took, in VND. It wins over the converted original when the report currency is VND.
- Monthly and longer cycles may store `subscriptions[].billingAnchorDay` as `29`, `30` or `31`. It preserves the scheduled day across a shorter month. Editing the renewal date starts a new anchor.
- A CSV occurrence key includes the mapped card suffix when available. Files without that column retain their original keys.
- `transactions[].cycleKey` (`<plan id>@<due day>`, for example `sub_plus@2026-12-17`; a string matching `sub_<id>@YYYY-MM-DD`) says which bill of which plan a transaction paid, and `transactions[].markedPaid` (boolean) is true on a "Paid" entry that no bank line has replaced yet. Validation rejects a bad `cycleKey` (`bad_pattern`), a non-boolean `markedPaid` (`bad_boolean`) and two non-refund transactions with the same `cycleKey` (`duplicate_cycle_key`). At most one transaction counts a bill: "Paid" on a renewal writes a transaction with `markedPaid: true`, id `txn_paid_<plan>_<yyyymmdd>`, the plan's price as `original` (field status `inferred`) and `recon: matched`, and moves the plan's `nextRenewalAt` one cycle on. Confirming a bank line for a bill that was marked paid replaces that entry (the money is counted once) and does not move the plan again; confirming a line for the plan's next bill moves it one cycle past that bill; an older bill only gets the link. Nothing moves a renewal date without the owner's action: an overdue plan stays overdue until "Paid" or a confirmed match. The helpers are `payOps`, `matchOps`, `invertOps` (the ops that undo a batch, settings included), `cancelOps` and `resumeOps` in the core; they only build ops.
- Cancel renewal on a plan: "use it until the end of the period" sets `status: canceling`, `autoRenew: false`, `cancelsAt` = the next renewal date and `renewDecision` drop for that date; "stop today" sets `status: canceled`, `autoRenew: false`, `cancelsAt` = today. "Renew again" and "Reactivate" set `status: active` and clear `cancelsAt` and `renewDecision`.
- Price history (nothing is stored): `priceHistory(db, subId)` returns `[{ at, amount, currency, source, ref }]`, oldest first. It reads the audit log (each change of `price` or `expectedRenewal`, and the value before the first one), invoices linked to the plan (not failed, refunded or void, and not already covered by a bank line), and `charge` transactions linked to the plan (not the `markedPaid` copies of the price). A point that repeats the price before it is dropped. A plan whose price no audit entry ever touched has one point, `source: plan`, dated by its metadata. `priceRises(db, nowMs, days = 60, all = false)` lists live plans (`active`, `trial`) and active domains not paid through a plan, whose newest point is higher than the one before it in the same currency and dated inside the window: `{ c, rec, sub | domain, old, new, percent, at, source }`, newest first (`c` is `subscriptions` or `domains`). A domain's history is its `renewalPrice` in the audit log only (a registration or transfer charge is not the renewal price). An invoice with tax can differ from the list price, so a rise that comes from an invoice is a prompt to look at the bill. "Got it" (`priceRiseSeenOps(db, c, id, opts)`) writes `priceRiseSeenAt` (a date-time, the date of that rise) on the plan or domain; a rise dated on or before it is left out, a newer rise shows again, and `all = true` lists everything. It is an ordinary upsert, so Undo works and the audit log keeps it. `priceRiseSeenAt` is not a price change and never enters the history.
- Trial: a plan with `status: trial` may have `trialEndsAt` (a date; `bad_date` otherwise). The calendar export (`toICS`) gives such a plan one event on that day, "Trial ends · then $20.00/mo" (no amount when the price after the trial is not set), instead of a repeating event on `nextRenewalAt`. `renewals()` then gives one `trial_ends` event on that day: `{ sub, at, money: null, after, afterAmount, late, decision }`. `after` is `expectedRenewal`, else `price` (a missing or 0 amount stays `null`); `late` is true when the date has passed and the plan is still a trial; `decision` is `keep` or `drop` when `renewDecision` was set for that day, and `cancel` when `cancelsAt` is on or before it. The event has no `money`, so forecasts and totals ignore it; the plan's own charge (`nextRenewalAt`) still counts. Reminders use `settings.alertDays`.
- <a id="charged-after-cancel-and-forgotten-recurring-charges"></a>Charged after cancel: `chargedAfterCancel(db, nowMs, days = 90)` lists bank charges (type `charge`, not a `markedPaid` entry, not `refunded` or `disputed`, not refunded by a `refundOf` transaction) dated more than 2 days after a plan was canceled and inside the last `days` days: `{ sub, txn, at, money, amount, cancelAt, matched, score }`, newest first. The plan is `canceled`, or `canceling` once its end date has passed; the cancel date is `cancelsAt`, or for a `canceled` plan without one the day the audit log recorded the status `canceled`; with neither the date is unknown and nothing is flagged. A charge linked to the plan counts (`matched: true`). A charge not linked to any plan counts only when `matchCandidates` ranks that canceled plan first with score 70 or more and the merchant words agree (`matched: false`, a suggestion). Today lists them in a red "Charged after you canceled" group (with an Open transaction button) and `stacktally risks` and `summary` print them.
- Forgotten recurring charges: `recurringSuspects(db, nowMs)` groups bank charges that no plan, domain or invoice owns (`recon` unmatched, possible or amount_mismatch, not `markedPaid`) by merchant key (the first two words of the merchant that are not common filler or numbers, lower case, for example `zetaflix`). A group is a suspect when it has at least 3 charges, every gap between charges is about a week (5 to 9 days), a month (27 to 34) or a year (350 to 380), every amount is within 15% of the median (in the report currency), the last charge is not older than about two cycles, and no existing plan already explains the merchant (`matchCandidates` agrees on the merchant). It returns `{ key, merchant, n, cycle, money, amount, paymentMethodId, providerId, last, next, txnIds }`, newest first; `money` is the latest charge as the bank stated it, `next` is the last charge plus one cycle, `providerId` is a provider whose first name word equals the merchant's. The Ledger shows them under "Not matched" as "Looks like a subscription": "Add as plan" opens the plan form filled in (name, cycle, amount, currency, card, next date; the provider is picked or created in the form) and "Not a subscription" adds the key to `settings.notSubscriptions` (`notSubscriptionOps`). Nothing is created or linked on its own.
- `matchCandidates(db, txn, prep?)` ranks plans by the words of the bank line against the provider name, its aliases and the plan name, plus card, amount and date. A merchant text already confirmed for exactly one plan (`recon: matched`, numbers ignored) is proposed for that plan again: the confirmed transactions are the memory, there is no separate rule list. Build `prep = matchPrep(db)` once when matching many lines.
- Schema 1 amounts without a currency retain their value in VND during migration. Budget currencies count toward report currency inference.
- CSV imports use the row currency, then the profile currency, then VND. Only a VND row supplies a bank amount in VND.
- Conversion rounds decimal ties away from zero at the report currency's precision. A cross rate records both quote dates in leg order and reports the later date. Either leg can mark the rate as a future fallback.
- A refund that links an invoice to its charge through `refundOf` reduces that charge once. The invoice supplies the original payment only if the ledger lacks the charge. A full refund nets to zero.
- Paid totals count matching rows with unknown amounts in `unknown`. An unknown refund sets `partial` because the known net can exceed the final net. Budgets apply these flags after matching their scope.
- The ledger counts one paid invoice per issuer and exact invoice number, including copies with different record IDs. A charge covers the invoice through a record link in either direction, or an exact invoice number or bank reference with the same issuer (linked provider or matching merchant name). Transactions retain their own amounts and dates. A refund can inherit its AI category through the charge or invoice it references. All of this is calculated when reading the records.
- `duplicateSuspects(db)` returns pairs of record IDs for review. Two charges, a charge and an uncovered invoice, or two uncovered invoices can qualify when their amounts agree, their dates are within one day and merchant, card or provider evidence supports a match. Distinct invoice numbers from one issuer distinguish separate invoices. Each unresolved row still contributes to spend. The bill form saves a charge and currently omits the source invoice number and status.
- `currentMonth(nowMs)` returns the inclusive start and exclusive end of the calendar month in the configured workspace offset. Pass those milliseconds to `aiSpend(db, from, to)` for paid ledger rows in category `ai`. Original-currency totals show gross paid, positive refunded, net and movement count. Provider rows show net and count per currency. Bank VND supplies the amount when the original is absent. Rows without any money contribute to the report's unknown count. The report-currency amount is the known net, with an estimate flag for converted amounts and a count of missing amounts or rates. `invoiceOnly` and `review` count distinct period rows backed only by an invoice or flagged for duplicate review, respectively.
- `aiSpendText(summary, lang, text)` renders that summary as plain sentences in English or Vietnamese, for the user to read before it is sent. `text` is the translator from `src/i18n/cli.js`. Provider names are quoted and cut to 60 characters, and providers beyond the first 20 are combined by currency.

## Collections

Every record has an `id` that starts with the collection prefix and an underscore (`sub_…`). Required fields, references and enums are checked by `validate`.

| Collection | Prefix | Required | What it is |
|---|---|---|---|
| `providers` | `prov` | `name`, `kind` | A company: AI vendor, registrar, host, bank, SaaS. `kind` is one of `ai social registrar hosting saas bank payment email affiliate ads analytics webmaster cms other`. Optional `logo`: a file name without `.svg` (`a-z`, `0-9`, `-`, up to 64 characters) in `<workspace>/logos/` or `assets/logos/`; `stacktally logo add` sets it. |
| `projects` | `proj` | `name`, `status` | Something you run (a site, a product). Status `active building paused closed`; scope `business` or `personal`. |
| `emails` | `em` | `address` | An email address you log in or recover with. Tracks `twoFA` (`on off unknown`) and status. |
| `accounts` | `acct` | `providerId` | A login at a provider. Points to a provider, a login email, a recovery email and the projects that use it. |
| `paymentMethods` | `pm` | `label` | A card or wallet. Holds only the last 4 digits (`last4`), expiry month and year, network, status. |
| `subscriptions` | `sub` | `providerId`, `name`, `status` | A recurring plan: price, cycle, next renewal, card, account, projects. Status `active trial canceling canceled paused expired unknown`. |
| `transactions` | `txn` | `type` | One bank or card movement (`charge refund fee`) with a reconciliation state (`matched unmatched possible amount_mismatch duplicate_suspected disputed partially_refunded refunded`). |
| `invoices` | `inv` | `date` | An invoice, optionally linked to a subscription, transaction, card or domain. |
| `domains` | `dom` | `name` | A domain: registrar account, expiry, auto-renew date, renewal price, project. |
| `websites` | `web` | `name` | A website, linked to a domain, a hosting plan and a project. |
| `hostings` | `host` | `providerId`, `name` | A hosting plan. |
| `usageObs` | `uo` | `accountId`, `observedAt` | A reading of usage for an account (for example a quota percentage). |
| `evidence` | `ev` | `type` | Where a fact came from: `screenshot invoice csv chat manual email`. |
| `audit` | `au` | `at`, `op` | Written by `applyOps` only. Collector usage entries omit before and after and keep only the newest 200. |

References (`providerId`, `accountId`, `paymentMethodId`, `projectIds`, and so on) must point at an existing record. `validate` reports dangling ones.

## Usage readings (schema 2)

`settings.sources` is an optional list of `{ id, adapter, accountId, identity, on, linkedAt }`. Each source ID and each adapter and identity pair is unique. IDs and identities are opaque identifiers. Keep paths and email addresses out of them. A null identity means the adapter supplied none. Closing an account turns its sources off. Deleting an account removes its links. Other references still have to be resolved before deletion.

`linkSourceOps(db, source)` adds or replaces a link by ID. Supply a UTC `linkedAt` and an existing account. The link defaults to on. `unlinkSourceOps(db, sourceId)` removes it. Both return setting operations.

A link without a login fingerprint needs an explicit account choice whenever its provider has several open accounts. With one open account, a weekly reset more than ten minutes away from the known weekly schedule also requires confirmation. A matching reset never identifies a login. A fingerprinted Claude inbox reading needs matching login checks on both sides of its observation time. After a missed match, the next matching check starts a new interval.

An omitted window still limits readiness until a later nonempty window report from the same adapter for the same account is more than one freshness interval past that window's last observation. Sub-day windows use their duration. Other windows use `usageStaleHours` (24 hours by default). Time passing alone leaves the old number visible as waiting. The private usage sidecar holds the newest accepted sample per source and carries omitted windows with their original times, including small changes omitted from database history.

Chat turn counts live in the private turn sidecar. Each account has 90 workspace calendar days of daily totals. A digest of the source, account and turn ID prevents duplicate delivery for two workspace days. Token counts retain input, cached input, output, reasoning output and total separately. Cached input and reasoning output are already included in their respective totals. A turn with unknown tokens increments the turn count and the unknown count.

`reconcile(db, readings, { now, sourceId })` takes a clock in milliseconds and readings for one link. Each reading has `v: 1`, `kind: 'usage'`, an `adapter` of `codex`, `claude-code` or `manual`, an `identity` or null, UTC `observedAt`, `windows` and a boolean or null `allowed`. The identity must match the link, including null. If an unidentified login gains an identity, reconnect it. Times over five minutes ahead, unknown fields and duplicate window keys are invalid.

- Each window has a `key` of `5h`, `week` or `m<minutes>`, optionally prefixed with a bucket and a colon. It holds an optional `model`, `unit: 'percent'`, numeric `value` from 0 through 100, `minutes` and UTC `resetsAt`. Duration and reset may be null. Missing windows retain their own last observation.
- The result contains `ops` and one entry in `outcomes` per input, in input order. Only `new` and `newer` produce changes. Other outcomes are `duplicate` (including coalesced samples), `stale`, `unknown_account`, `identity_changed`, `conflict` for disagreement at the same instant, and `invalid`.
- A program reading stores only `accountId`, `observedAt`, `windows`, the adapter as `source` and `allowed`, plus the usual ID and metadata. Typed weekly entries still use `weekPct`, `resetWeekday` and `resetTime`; any `source` text on them is kept and they count as typed. Existing invalid percentages give a warning and count as unknown. New out-of-range edits fail validation.
- `usageStatus` returns the most restrictive current window and its source. Window times are milliseconds. Once a reset is due, that window has `state: 'likely_reset'` and `expected: true` until observed again. A current denial forces `limit`. Readings older than `settings.usageStaleHours` (default 24) carry `stale: true`. Sub-day windows use their own duration.
- Within six hours (or the window's own freshness limit when that is shorter), changes below five percentage points and reset shifts of at most two minutes coalesce while state and window details stay the same. Program records remain in full for 3 days, then only the last per account and workspace day survives through day 400, together with the latest reading of each window that later readings leave out. Manual records stay.

## Record metadata

Every record except `evidence` and `audit` can carry `_meta`:

```json
{ "status": "verified", "sources": ["ev_x"], "capturedAt": "...", "verifiedAt": "...",
  "fields": { "price": { "status": "unverified", "ev": "ev_x", "at": "..." } } }
```

Status is `verified`, `unverified`, `inferred` or `superseded`. The app lists records and fields that are not verified, or were last verified too long ago (`settings.staleDays`), as a verification queue. A value you cannot confirm is stored as `null` with an `unverified` field status, never invented.

## Operations (the only write path)

`applyOps(db, ops, by)` returns a new database and a list of changes. An operation is one of:

```json
{ "op": "upsert", "c": "subscriptions", "id": "sub_example",
  "set": { "name": "Example plan", "providerId": "prov_example", "status": "active" },
  "unset": ["oldField"], "status": "verified",
  "fieldStatus": { "price": "unverified" }, "ev": "ev_x", "note": "why" }

{ "op": "delete", "c": "subscriptions", "id": "sub_example", "note": "why" }

{ "op": "setting", "key": "alertDays", "value": [7, 14, 30] }
```

An `ops.json` file for `stacktally apply` is either an array of these or `{ "ops": [...] }`. Operations that change nothing produce no change and no revision bump. Unknown collections, missing ids and bad enums are rejected before anything is written.

## Validation

`validate(db)` returns `{ ok, errors, warnings }`:

- required fields, enums, id prefixes, duplicate ids, references and array references;
- date fields are real dates: `2026-13-45` and `2026-02-30` are `bad_date`; `last4` is exactly 4 digits;
- a money amount (`{ amount, currency }`) is a finite number, or empty (`bad_amount`); `settings.tzOffsetMin` is a whole number of minutes from -720 to 840 (`bad_tz_offset`);
- the **secret scan**: field names such as `password`, `token`, `apiKey`, `cookie`, `cvv`, `pin`, `recoveryCode`, `privateKey`, `cardNumber`, and values that look like an API key, a token, a private key or a full card number are errors. A card number is a run of 13 to 19 digits (single spaces or dashes between groups allowed) that passes the Luhn check, found in any text except a reference or id field (`id`, `ref`, `bankRef`, `importKey`, `invoiceNo`, and any field ending in `Id`, `Ids`, `Ref` or `Key`). A match in an existing `ref`, `bankRef` or `importKey` produces a `card_reference` warning. A card number in a note still blocks validation. The field-name rules (`cvv`, `pin`, `cardNumber`, ...) do not depend on the value.

A write with any error is refused. Warnings (for example a record with no `_meta`) do not block.

## Risk checks

`concentrationRisks(db, now, workspaceInfo)` returns places where one failure breaks many things:

| Kind | Meaning |
|---|---|
| `email_hub` | One email logs into many accounts (red when it has no 2FA) |
| `self_recovery` | An account whose recovery email is its own login email |
| `card_hub` | One card pays most of the recurring cost (red when it expires soon) |
| `registrar_hub` | One registrar login holds many domains |
| `secrets_with_data` | A `.env` file sits in the data folder (existence only; the file is never opened) |
| `backup_one_place` | Backups exist only next to the data |

## CSV

Bank statements are imported with a CSV profile stored in `settings.csvProfiles` (delimiter, skipped rows, date format, decimal mark, column positions, target card). Rows already imported are skipped by a stable import key. The key includes the selected payment method even if two cards have the same last four digits. Older keys still match unless the stored and selected cards differ. The first row with a given key keeps it; a second identical row in the same file (the same card, day, merchant, amount and reference: two real charges) gets the occurrence number added to its key (`...|#2`), so both import and importing the same file again adds nothing. `sign` (`debit-positive`, `debit-negative` or `auto`) says whether a charge is written as a plus or a minus in a single `amount` column; money coming in is skipped (see [cli.md](cli.md#csv-import-and-the-sign-of-amounts)). `skipRows` is the number of header rows to skip; `0` means the file has none (left out, it is 1). Imported rows start as `unmatched`; `stacktally match` suggests which plan each belongs to, and you confirm.

**Add** on Today and Payments accepts bank files, pasted tables, bills and Stacktally exports up to 40 MB. **Import bank CSV** opens the same dialog. Files are read on this computer. The app keeps the file name as evidence.

The bank preview uses the same CSV rules as the CLI. The first successful batch saves the layout in `settings.csvProfiles`. An optional `headerKey` contains the column count and a digest of the normalized header. A single matching layout applies automatically. Use **Check the columns** to change it or select a legacy layout. Renaming a saved layout keeps its import key. A card column lets you filter a file by the last four digits.

You can exclude charges, resolve uncertain matches and opt into individual price changes. Saving confirms the proposed links with the same matching rules as Payments. Possible copies from another layout stay out of the import. So does a row whose day, merchant, amount and bank reference are already here in another currency, in this layout or another one. Each revision-checked batch contains up to 2,000 rows and keeps a charge with its related edits. The dialog offers Undo for a single save of up to 100 operations.

CSV and bill imports replace Luhn-valid runs of 13 to 19 digits in filenames, bank references and import keys with their last four digits before saving. About one in ten uniformly random references of that length passes the check. Repeat imports still match, but otherwise identical charges in different files can collide when masked references end alike.

A bill opens beside the transaction fields. PDFs appear by name only. Pictures are for visual reference. Text and supported invoice or order fields can fill controls marked as read from the text. You supply missing dates, amounts and currencies.

## JSON import

Use **Settings > Data > Import data…** or `stacktally import`. The browser previews the first ten plans and checks the workspace revision again when you confirm.

- A stacktally export has `meta.schemaVersion`. **Add what's missing** skips records that already exist with the same content and copies new records with their verification metadata. If a record in the file has the id of a record here but different content, the two are different things, and new records that point to that id would be attached to the wrong one. Then nothing is imported: the preview and `stacktally import` (which exits with an error) list each clash with the fields that differ and how many records in the file point to it. Fix or remove those records in the file, or use **Replace everything**. A custom group is checked the same way: a group id that plans in the file use, defined differently here (another name, for example), blocks the import. A record that differs only in its verification metadata is reported and does not block. It keeps the destination settings and audit history. If a plan refers to a custom group that is absent from the destination, the plan is added without that group and the preview lists the omission. **Replace everything** imports the records, settings and audit history, first backing up the current workspace and then recording the restore at a new revision.
- A Wallos subscription export adds plans and reuses providers by name. A card is linked when its label matches the payment method unambiguously. Wallet details and accounts are left empty. Weekly, monthly, quarterly and yearly cycles are supported, and longer monthly or yearly intervals become plans with a term in months. Daily and multi-week intervals are flagged as skipped fields. Unambiguous currency codes and symbols keep their amount in the original currency. A price with an ambiguous symbol such as `$` is left empty and listed in the preview. Prices with known currencies and missing exchange rates are saved in their original currency.
- Wallos adds are sent in batches. If a later batch fails, review the file again to see what is still missing. A stacktally merge uses one write so references across collections stay valid. The server limits each request to 5 MB. For bigger stacktally files, stop the server and import from the CLI.

## Adding or changing a field

1. Change `SPEC` (and the UI form if the field is editable).
2. If existing files would break, raise `SCHEMA_VERSION` and add a step to `MIGRATIONS`.
3. Add a test in `test/core.test.js`.
4. Describe the change in `CHANGELOG.md`.

### Notification settings

The optional `settings.notifications` object has this default for existing and new workspaces.

```json
{
  "os": false,
  "ntfy": { "on": false, "url": "" },
  "webhook": { "on": false, "url": "" },
  "updateCheck": false
}
```

Enabled destinations require an absolute HTTPS URL. A URL may contain a private topic or token in its path or query. The local database and its local backups contain the saved URL. Settings masks it after saving. The audit trail records only the setting name. JSON export omits notification settings, and CSV and calendar exports use record fields only. A replacement import or backup restore starts with all channels and update checks off.
