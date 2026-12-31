---
name: personal-data
description: What a module that keeps something about people has to do, and what an erasure can miss
metadata:
  type: project
---

Whoever asks gets everything, whoever leaves is gone everywhere (`docs/prd/privacy.md`). `modules/privacy` does it with what the modules say of themselves.

**A module that keeps something about people**

- is a `personal.Keeper` (`personal.go` in the module, `personal.Provide`): the places, the export, the erasing. `Export` reads **only with the `q` it gets**, which sees one moment. What may be long is a `personal.Paged`, or a person with 10,000 rows takes the memory of the worker.
- writes the words for its part into `readmeWords` in `privacy/words.go`, in every language.
- says how long rows are kept in `personal/terms.go`, and gives a `personal.Old` (`personal.ProvideOld`) that deletes them in steps. No daily job of its own.
- joins `present_people` in every query that shows somebody to others, or looks somebody up for them. Who is leaving is not there for others, and comes back by signing in.

**What no foreign key leads to**, each with a list that a test compares:

- **Jobs.** River keeps them for a day and longer, with arguments and errors. `queue.Forget` finds the id, the address and the ids of copies as whole values. An id that leads to a person in another way has to be given to it.
- **Redis.** Limits for a person or an address go through `middleware.NewPersonLimit`: only those does `Guard.Forget` know. The key is a hash, and that is personal data too.
- **The store.** `erasures` holds what is still to be removed. A new kind of private file needs its ids there.
- **The audit log**, inside of `changes`: ids of staff in "who decided". They become zeros. Never write a name or an address into it: only the names of who listened or confirmed a voice are there, and become a dash (S92, `recitation/personal.go`).
- **The errors of jobs.** River keeps them for days. `queue.Discreet` takes ids and addresses out of them, and `Forget` leaves out the job that calls it, or it would wait for itself.
- **A former address.** `login_attempts.user_id` says whose attempt it was. An attempt at an address that had none in the last 30 days belongs to nobody.
- **A new column** in a table of theirs, or a new text anywhere: `TestEveryNewColumnIsLookedAt` asks whether the copy has it.
- **The log.** Not the id either in the ordinary life of an account: what is logged cannot be erased.
- **The log of the database**: a constraint that fails writes the values. Lock the person first and look whether they are there.

**Why erasing has two halves.** No transaction holds Redis, the store and a mail. The first half is the transaction: all rows, and a row in `erasures` that says what is left. The second is a job that can run again from the start. A job that runs while its person is erased cannot be deleted, so the second half waits for it.

**Time.** What deletes for good asks the database for the time (`databaseNow`), not the machine. `privacy.Clock` can be set in a test, `privacy.Probe` lets a test kill a job after each step (`internal/app/privacy_integration_test.go`).
