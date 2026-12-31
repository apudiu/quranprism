# U2 and U3: review

Head reviewed: `5f75ec6`, against `465f447`. Tried out against the real API, PostgreSQL 18.7, Redis and Mailpit. In progress: the faults are still running.

**Seen so far**
- Something that is being written while a page is read can be marked as read without ever having been shown.
- A failed email whose job then ends without sending holds the hour of its type for up to three hours.
- The recipient or actor erased during `Send`, or while a preference is changed: an error of a foreign key and not a quiet end; the log of the database keeps the id.
- Two deadlocks between erasing and the sender or the email worker.
