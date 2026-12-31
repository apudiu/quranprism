---
name: sending-mail
description: Where a mail can go out twice or say more than it should, and what stops it
metadata:
  type: project
---

**Twice.** Between "the server took it" and "we noted it" a worker can die, and no order of the two steps closes that gap.

- The row in `notification_emails` says "sent" before the mail goes out and is emptied when the server refuses it. A worker that dies in between leaves "sent": rather none than two, since the inbox has it anyway.
- go-mail also reports an error when only closing the connection failed. `mailer` asks `IsDelivered`, or the job would send again.
- Sending does not hang on the context of the job, and its limit (15 s) is shorter than `queue.SoftStop`: a stop never cuts it in the middle.
- The `Message-ID` comes from the job, so most mailboxes show a mail that did come twice once.

- A job that ends without having sent gives its turn back, whatever the reason, or the next mail waits for hours.

**Too much.**

- Mail programs turn `evil.example` in a plain text into a link. `mailer.Name` puts a blank after each dot and takes out `/ : @` and invisible signs, but not the joiners that Persian and Bangla are spelt with.
- What a mail server answers often repeats the address, in capitals or without what comes after the @, and River keeps the error of a job. `mailer` takes it out.
- Scanners open every link in a mail: a GET changes nothing.
- Of text and HTML, programs show the last part they can: HTML comes last.
