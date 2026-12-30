# PRD · Funding

How the service pays for itself without getting between the listener and the Quran.

Status: draft
Related: [compliance.md](./compliance.md), [privacy.md](./privacy.md), [sources.md](./sources.md)

## Requirements

- **FUN-1** — Everything is free for everyone. No paid tier, no locked features, no locked content.
- **FUN-2** — Donations are accepted on one page, linked from the footer and the menu. One-time and monthly.
- **FUN-3** — A separate Sponsors page thanks supporters by name, as plain text. No logos, links, slogans or product mentions. Sponsor names appear nowhere else.
- **FUN-4** — Sponsors and donors get no influence over translations, reciters, ordering or features. The owner approves each sponsor and declines any whose business conflicts with the purpose of the service.
- **FUN-5** — Payment happens on the payment provider's own page. No payment or tracking script loads on ours.
- **FUN-6** — A donation needs no account and is never linked to one. We keep only the records the law requires. Donors are anonymous unless they ask to be named.

## Rules / invariants

- No popup, banner, countdown or email asks for money. Nothing appears during or between recitations.
- Donating unlocks nothing.
- The no-ads rule (`CMP-1`) wins any conflict with this file.

## Acceptance

- Listening for an hour shows no request for money.
- The Sponsors page contains no images or outbound links.
- Donor and non-donor accounts see exactly the same app.

## Open questions

- **OQ-18** Legal form for receiving donations, and tax rules, in the operating country — needed before the page goes live.
- **OQ-10** Whether donations may be described as sadaqah or waqf. Don't call them zakat without a scholar's advice.
- **OQ-9** Publishing a yearly summary of income and costs.
