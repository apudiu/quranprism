---
name: order-of-locks-on-a-user
description: Whoever changes the sessions, password or address of a user locks the row of the user first, and what goes wrong otherwise
metadata:
  type: project
---

`LockUser` (`FOR NO KEY UPDATE`) comes first in every transaction that changes somebody's sessions, password, email address or being disabled, before any other
row is touched. Without it:

- A refresh that runs beside "sign out everywhere" puts a new session in after the others were ended, and it lives on. The tests showed this.
- Two requests that take the rows in different order can wait for each other until PostgreSQL ends one.

`NO KEY`, because plain `FOR UPDATE` also stops inserts that only refer to the user.

Counting is not protected by a row lock, since there may be no row yet: failed sign-ins and "is this the last administrator" use an advisory lock in the transaction.
