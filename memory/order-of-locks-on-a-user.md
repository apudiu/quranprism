---
name: order-of-locks-on-a-user
description: In which order a transaction locks people and what belongs to them, and what goes wrong otherwise
metadata:
  type: project
---

**The order, the same for everybody:**

1. The people, by their row in `users`, several in the order of their ids.
2. The inbox of a recipient (`LockInbox`, an advisory lock), several in the order of the ids.
3. Everything else: sessions, notifications, the hour of an email, the audit log.

Only the check for the last administrator comes before 1 (`LockLastAdminCheck`). Nobody else takes that lock: `acl.GuardLastAdmin`, for disabling, leaving and erasing by staff.

| Who | Which lock on the person | Why this one |
|---|---|---|
| Whoever changes sessions, password, address, being disabled or the groups of somebody | `LockUser` (`NO KEY UPDATE`) | One at a time, and rows that only refer to the person can still be written |
| Whoever writes rows that refer to people: `notify.Send`, the email worker | `LockPeople` (`KEY SHARE`) | Many at once; only the erasing waits. Who is gone does not come back, so no key fails later |
| Erasing (`personal.All.Erase`) | `LockUserToErase` (`UPDATE`) | Waits for both of the others. `NO KEY UPDATE` lets rows through that refer to the person |

What went wrong without it, each seen in a test:

- A refresh beside "sign out everywhere" puts a new session in after the others were ended, and it lives on.
- The erasing misses what is just being written: the id stays in the inbox of somebody else, or in the audit log.
- The erasing against a sender, and against the email worker: each holds what the other wants, and PostgreSQL ends one of them.
- A key that fails ends the whole transaction of the sender, and writes the id of the erased person into the log of the database.

**What can still meet:** the erasing changes lines in many inboxes, and somebody who sends to several people holds some of them. `db.Again` runs a transaction
again that PostgreSQL has ended for that reason. The erasing is called through it, and so is whoever sends to several people in one transaction.

**Why there is a lock for the inbox:** `updated_at` is taken when a line is written, and a line is seen when its transaction commits. Without the lock a slow
sender commits an older line after a quick one, and "I have read all up to here" marks a line that nobody was shown. So a transaction that sends is short: one
for each recipient, never a long job.

Counting is not protected by a row lock, since there may be no row yet: failed sign-ins and "is this the last administrator" use an advisory lock in the transaction.
