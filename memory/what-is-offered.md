---
name: what-is-offered
description: How to ask whether a Surah of a voice may be heard and where, how to change that rule, and how to hear that it stopped
metadata:
  type: reference
---

**Asking**

- The view `offered_recitation` (migration `20261231170000`) says what may be heard now, `blocked_in(reciter, country)` where not; NULL or an unknown country is the strictest. Nobody joins Sources, permissions or states for that a second time. A country is not in the view: whoever serves listeners asks both.
- `selectable` false (Language disabled) means: not in lists and new choices, but still playable.
- `offer_of_reciter` and `offer_of_surah` name what is missing, in the words that `obstacles` in `recitation/offers.go` explains to staff. A new word needs its line there.
- `published` in `reciter_surahs` or `reciters` alone says nothing: a permission can have ended since.

**Changing the rule**

- Write each point as `CASE WHEN met THEN NULL ELSE 'name' END`, so that NULL counts as missing.
- Change the second version of it in `offers_rule_integration_test.go` (`broken`, `needs`, `blockedIn`) by the words of the contract, not by the SQL. A new column in a table of the rule fails `TestEveryColumnOfTheRuleWasThoughtAbout` until somebody says whether it matters.
- `OFFSET 0` in the view and `jit = off` of the pool are there for speed: without them a list takes eight times as long, and the 114 Surahs of a Reciter two seconds.
- To see that the tests notice a fault, put it into the function in the running test database. Run the tests once **without** a fault first: one that leaves the database in demo mode makes every later test fail, which looks like success.

**Files, checks, publishing**

- What changes a file, a listening check, a name or what is read calls `withdrawFallen` in its transaction. Whoever forgets it is stopped by a trigger at the end of the transaction, with an error 500.
- The verses of disjoint letters alone (2:1 and 19 more, `is_disjoint_letters`) have no usual length. The list is compared with the text by a test.
- An audio check holds for one fingerprint of files. New findings that appear later (the same bytes elsewhere, another pace) do not withdraw a Surah.

**Hearing that it stopped**: implement `recitation.OfferListener` and register it with `recitation.ListensToOffers`. It is called in a transaction, with all that ended since the last time, again after an error, and for a reason that nobody caused (a permission that ran out) within five minutes. Each Surah is told once for each time that it ends, and once for each reason in countries: one cause that ends four Surahs is four endings, and they may come in several looks, as when the check of the night takes one Reciter after the other. What came and went between two looks was never seen and is told to nobody, so whoever copies files for listeners goes by `offers_seen`. A listener that is new hears only of what ends from then on, so it needs a first sweep of its own. `catalog.Withdrawals` is taken: it only wakes this job.
