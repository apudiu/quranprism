---
name: jobs-and-messages
description: Which work goes to River and which to NATS, and what NATS JetStream loses without a word
metadata:
  type: project
---

Jobs go to **River**: `InsertTx` puts them into the transaction of the change, so there is never one without the other. Telling others (fan-out between
instances, browsers) goes through **NATS**. Jobs on NATS would need an outbox table and a ledger of what was done, only to get back what River has.

What was tried on JetStream 2.14, and why nothing that must happen may hang on it:

- A scheduled message is lost without a trace when its stream is full or `MaxAge` passes.
- Repeated schedules that were missed while the server was down are skipped.
- It writes to disk every two minutes unless told otherwise, so a confirmed message can be lost in a power cut. `sync_interval: always` costs about 2 ms for each one.
