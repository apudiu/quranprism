# U2 and U3: review

Head reviewed: `5f75ec6`, against `465f447`. Tried out on the real modules with PostgreSQL 18.7, Redis, River and Mailpit. Paths are below `apps/api/internal` unless they say more.

**Verdict: merge after 1, 2 and 3.** Nothing of one person reached another, no mail went to the wrong one, and erasing took everything but one id (6). What is open is a notification that gets lost unseen, a mail that stays away for hours, and five missing tests where a slip would hand out things of somebody else.

**Before the merge**
1. **Marked as read, never shown** (`db/queries/notifications.sql`, `MarkNotificationsRead`, `MarkNotificationsSeen`; promised in `modules/notify/dto.go:43`). `updated_at` is the time of the statement, not of the commit. Sender A writes and does not commit yet, B writes later and commits; Bob sees only B's line, A commits, Bob marks all with the `up_to` of B. A's line is then read and seen, the bell says 0, and its email is dropped too, because it counts as read. The same when an existing line changes again. While paging, such a line is on no page and `newer` is false. For one share that is milliseconds; a job that tells many owners in one transaction (U4) keeps it open for as long as it runs. Possible way, not tried: `Send` takes `pg_advisory_xact_lock` on the recipient in a statement of its own first, so that times and commits have one order.
2. **A failed email can hold the hour for three hours** (`modules/notify/email.go:61`). The server refuses once, Bob reads the line before the second try, the job ends at the early `return nil`, and its row in `notification_emails` keeps `sent_at` empty. The next share brought no mail. The same after switching off and on, or when the actor is disabled. The early way out has to give the turn back.
3. **Faults that no test notices, where they matter:** the export with the sessions (with their browsers), the consents or the sign-in attempts of everybody (three faults: `TestExportingAPerson` looks only for names); one click that switches off another type than the mail was about; a new name refused because somebody else uses it (`BookmarkCategoryNameTaken` without its owner). The code is right today.

**Small**
4. Erased while something is sent: `Send` fails with an error of the foreign key and takes the caller's transaction along, though its comment says "dropped". So it is for a recipient erased at that moment and for every actor who is gone. `PUT /me/notification-preferences` answers 500 once. Each time PostgreSQL logs the id of the erased person, against the rule in `apps/api/AGENTS.md`.
5. Two deadlocks, each shown on purpose: the erasing against a sender whose actor is among the five of a line but not the last; the erasing against the email worker (`email.go:73`), where the erasing lost. U7 has to try again, or both take the row in `users` first.
6. `audit_log.subject_id` keeps the id of an erased person on whom staff acted (`user.disable`). `modules/audit/personal.go:14` says so on purpose; S76 says "without the person", no place claims it, and `leaveTraces` has no such row. A word for the lawyer.
7. The test of the claims does not see `owner_id UUID`, `created_by UUID`, `contact_email TEXT` or ids in JSONB when there is no foreign key. It does see any foreign key, `…user_id`, CITEXT and UUID lists. Every UUID column without a key could be claimed or listed as "nobody".
8. The error of a job keeps the address when the mail server writes it in capitals, or only the part before the @ (`platform/mailer/mailer.go:133`). The log masks the first and not the second.
9. A cursor made by hand with a `Began` far in the past is a 500 (`transport/http/pagination/cursor.go:64` checks only the upper end).
10. `?category=00000000-0000-0000-0000-000000000000` filters nothing and returns all own bookmarks (`modules/bookmark/service.go:185`).
11. The contract of the two unsubscribe operations names 200 and 404; a token over 200 characters or with a NUL is a 422 in JSON, too many are a 429.
12. Also unnoticed: `newer` that looks at everybody's inbox, old `data` that stays, `mark-all-seen` without `up_to`, the hour counted from the claim and not from the sending (two mails within an hour after retries), a mail cut off when the worker stops.

**Seen to be right**
- Eleven operations with ids of somebody else and with unknown ones: same status, same body, same time (0.31 to 0.33 ms); a foreign cursor opens nothing; 401 without a token; `private, no-store` on every answer behind the sign-in, errors included. No note, name, address, token, Surah or Ayah in the log of the API.
- Notes: 512 characters of four bytes pass, 513 do not; script, direction marks and spaces come back as typed, and the contract says not to trust them; NUL is refused; broken UTF-8 becomes U+FFFD, as JSON does it.
- A sender taken back leaves nothing, and the one who waited counts alone. 20 senders to six recipients beside readers who mark: no failure.
- 15 real mails in five languages with a hostile name: no other recipient, no link, no markup, Persian from right to left, no reason of staff, both headers of RFC 8058.
- Unsubscribe: GET, also with the body, changes nothing; POST works as form, multipart and without cookies; cut, changed, in capitals, the stored hash, a reset token, after erasing: 404 and nothing changes. The token is no session and stands in no log.
- Four people erased while eight loops wrote about them: afterwards their id and address stood in no table and no job, but for 6.

**Faults:** 63 put in, one at a time and outside the worktree. One changes nothing (a line break is removed twice), 51 are noticed, 11 are not: five in 3, five in 12, and tagging the bookmark of somebody else, which the statement before it and the keys refuse as well.

**Not checked:** the whole integration suite, lint and `make drift`; the web; a real mail provider and real mail programs; the translations; time and load with many rows; a worker killed in the middle of sending (only the state it leaves).
