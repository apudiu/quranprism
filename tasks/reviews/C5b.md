# C5b · Offered or not: state of the work

Not finished. This file is kept up to date while the work goes on; the last part says what comes next.

- **Done**: migration `20261231170000_create_offers.sql` (the rule `offer_of_reciter` and `offer_of_surah`, the view `offered_recitation`, `blocked_in`, `reciter_surahs`, audio check, findings, endings), queries `offers.sql`, module code `recitation/offers.go`, `audiocheck.go`, `endings.go`, command `qp check:catalog`, permission `reciter:publish`, `openapi.json` and client. Tests `offers_*_integration_test.go` in `internal/app`: the rule against its second version, each point alone, the columns that the rule asks for, the way from files to listeners, Arabic, findings, races, demo, endings, what ends within 60 days; the older tests know the new tables and routes.
- **Not done**: faults on purpose with a control run that passes, measurements with 500,000 files, integration tests with the race detector, memory notes, merge of `work/v1`, the final form of this report.
- **Decided**: in a demo a Source still has to be `approved`, `recording` is still needed for what was commissioned, and so is the listening check: contracts 1 names none of them among what is skipped.
- **Next step**: the faults and the measurements.
