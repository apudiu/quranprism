# U7: review

Head 648cdc9, and S92 at 63c1b95 in a section of its own. **Merge after serious 1 is mended, with a test for it.** The rest can follow. Everything was seen with the built program on a stack of its own (PostgreSQL, Redis, file store, worker, Mailpit), unless it says "read".

## Serious

1. **An erasure never ends once the store has failed for a moment** (`privacy/erase.go`, `finishErasure`; `queue/forget.go`). The error of the store names the key, and the key holds the id of the copy. River keeps the error with the job. At the next try `queue.Forget` counts every job whose errors name that id, and finds the job it runs in: `left` is 1, it snoozes for 5 seconds, for ever. Seen: store stopped for 12 seconds, 15 snoozes later the row in `erasures` with the address is still there, the zip is still in the bucket, no last mail. The daily job does not help: `queue.Once` finds the job that waits. After 68 minutes: 734 snoozes, the address still there. Read: the zip would go on the next day as an orphan, the address never. A way out: do not count the job itself, or look only at the arguments when counting what runs.

## Middle

2. **An address that somebody had before stays in `login_attempts`** (`login_attempts.sql`, `DeleteLoginAttemptsOfUser`; `erase.go`). Attempts are found by the address of now. After a change of the address those to the old one are not in the copy, and stay up to 30 days after the erasing, although the last mail says that the address is deleted. Seen: 5 rows.

## Small

3. `README.txt` says that all times are in UTC; `data.json` has them in the zone of the machine (`+06:00` here). Right only while the worker runs in UTC.
4. The copy does not say that the account is disabled, although whoever is disabled gets it from staff.
5. **The test over the schema does not notice a new column in a table that is claimed already** (`personal_integration_test.go`). `users.birth_year`, `users.country`, `bookmarks.colour`: all tests stay green, and the copy silently lacks them. Later slices add such columns. Also not noticed: a text column with a name that does not sound like a person (`plays.listener TEXT`). Noticed: a table with a key to `users`, one with an id and no key, an argument of a job, a module that takes Redis or the store.
6. Each erasing reads all of `river_job` three times and all of the audit log. With 50,000 entries it began at 13 people a second and was at 4 after 7,000 people, since the jobs that are done stay for a day; my other tests ran beside it, so not all of that is its own. 10,000 people took 23 minutes (load 15 to 28); the job may take 30, and goes on at its next try. Harmless at the size of today.
7. A question, no fault: somebody who is disabled while leaving cannot sign in, so they cannot stop the deletion, and are erased.

## Seen to be right

- What is left (point 1): a person with rights, groups, decisions, notifications both ways, tokens, two addresses and a third waiting, a copy. Searched after the erasing in a dump of all tables, Redis, both buckets, the output of api, worker and cron and the log of PostgreSQL, for ids, addresses, name and their hashes: only finding 2.
- Fetching (3): guest 401; disabled 403; somebody else's id in query or body changes nothing; after its time (set by hand in the row) 404 and the file goes; after an erasing the old link finds nothing; the link cannot be made longer or turned to another key; `private, no-store`.
- Leaving (4): without the password 422; twice, and beside five refreshes at once: no session lives on; a new password by link does not stop it, signing in does, with a mail; the last administrator gets 409.

- Signing in while the job runs (4): 600 people, six rounds, each at a random moment: 96 kept their account, 504 were gone, none in between. Two administrators at the same moment, 15 rounds: always one stays.
- The copy (2): ten people, four requests each at once: ten copies, the others 409; each compared with the database, nothing of another, no hash; the README in five languages; a second one within a day 429. 50 MB of notes (28 MB packed): 6.5 s, the worker used at most 72 MB of memory; the older file was removed.
- Somebody who cannot be erased (6): 59 others are, the log has an error with the id, the job is tried again. Staff see it only in the log. Redis away: tried again, and done when it is back.
- The commands (8): a wrong id, no reason, an empty reason, no terminal, a wrong address: nothing done, code 1. The file is 0600 also with umask 000, and never written over another. The address stands neither in the shell's history nor in the log, only on the screen; after an erasing the log keeps the reason of `user.erase` and not whom.
- Mails (9): 45 mails, all kinds in five languages, text and HTML: tokens only as `#token=`, no link to the file. Sending a change again: five an hour, the old link ends, 404 without one, 401 for a guest.
- Cleaning (7): each term on its edge (a minute before, five seconds after): right for all nine. 397,000 of a million attempts in 14 s, 1000 at a time, each step some 35 ms (load 25).
- The worker killed with SIGKILL (6), 120 times at random moments while 40 copies were made and 120 people erased, then three erasing jobs at once: all copies there, nobody half erased, no row, waiting job or file left. A second round with 43 kills counted the last mails: 12 people erased by then, one mail each.

## S92, read and tried at 63c1b95 (not part of 648cdc9)

Tried on a database of its own with both migrations and `qp user:erase`. **Nothing serious.**

- Right: without `qp.erased_person` a confirmation, a check and the audit log refuse the dash. With it they let the dash through and nothing beside it: another name, an end, a withdrawal made or taken back, another fingerprint, a delete, a commissioned voice, another action or other changes in the log are all refused. The setting ends with its transaction. The proof keeps its row, date and force.
- It does not say whose name: in such a transaction the dash can be put over any name. Only code of ours sets it, so no way in; but the triggers do not protect others from a fault in `forgetName`.
- **S92-1 (middle), others lose their name.** (a) Two members of staff with the same name: the check that the other one wrote down herself, and whose account goes on, gets the dash too (`ForgetNameInListeningChecks`, `listened_by = ANY`). The row knows it: `created_by` is somebody else of that name. (b) Whoever writes down that a colleague listened takes the colleague's name along (`created_by = user_id`). The builder says so in the report; the contract "what belongs to others stays" says otherwise. A way out: leave a row whose `created_by`, or whose name, belongs to another account that is there.
- **S92-2 (small), the name does not go everywhere.** Another form of it in `voice_confirmations.confirmed_by` stays, in the table and in the audit log ("Fatima Noor" for the account "Fatima N."), also after somebody renamed the account. So do names in `withdrawn_reason`. No program can know them; `docs/RUNNING.md` should tell staff to look, and `user:erase` could list the confirmations that this person wrote down.

## Faults put in

60, one at a time in a copy of the source; 53 noticed. Three were built a second time, since they did not compile at first; for one the test of its own was run again alone. Not noticed:
- the first `queue.Forget` in `erase` left out; and without the address: no test has a job with the address waiting. Worth a test: the second half does not look for the address.
- the errors of jobs not looked at: nothing tests it, and it is what serious 1 comes from.
- `DeleteLoginAttemptsOfNobody` also for whoever has the address now: takes away what belongs to somebody else. Worth a test.
- `meant` in `eraseDue` without the comparison with the 30 days (somebody who came back and left again between the list and the lock).
- `restartErasures` hides its error; `Refresh` without its look at the leaving (the sessions have ended anyway). Harmless.

`TestACopyIsOfOneMoment` failed once although the fault was elsewhere, and passed 8 times alone. The output is gone; read: it does not wait for the first pair before it asks for the copy, and `m == 0` counts as a failure.

## Not checked

The clock set back or forward (read only: who leaves is found by the clock of the worker, so a clock 30 days ahead erases everybody who is leaving); SIGKILL aimed at each single step (it was at random moments, 163 times); the pages of the web app; other zip programs than `unzip` and Python; whether the words in fr, zh-Hans, fa and bn are right; real S3 or R2; S92 through the API, only with SQL and the command.
