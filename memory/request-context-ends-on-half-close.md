---
name: request-context-ends-on-half-close
description: The context of a request ends as soon as the client closes its sending side, though it still reads the answer
metadata:
  type: project
---

`net/http` cancels `r.Context()` when the client closes the sending half of the connection. A client can do that on purpose and still get its answer. So
whatever runs on that context after the decisive step can be skipped by the caller: a wrong password that is answered and not counted, a stolen
refresh token that is refused without ending its family.

What must happen runs on `context.WithTimeout(context.WithoutCancel(ctx), …)`, as `Refresh` in `modules/auth/sessions.go` does. Not for ordinary
work: a caller who has gone should free the connection.

Test it by closing the write half of a real TCP connection (`TestAStolenTokenCannotHurryPastTheEndOfItsFamily`). Cancelling a context by hand proves less.
