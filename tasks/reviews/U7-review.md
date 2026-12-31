# U7: review

Head 648cdc9. Work in progress; the verdict stands here when it is done.

## Serious

1. **An erasure never ends once the store has failed for a moment** (`privacy/erase.go`, `finishErasure`; `queue/forget.go`). The error of the store names the key, and the key holds the id of the copy. River keeps the error with the job. At the next try `queue.Forget` counts every job whose errors name that id, and finds the job it runs in: `left` is 1, it snoozes for 5 seconds, for ever. Seen with the built program: store stopped for 12 seconds, 15 snoozes later the row in `erasures` with the address is still there, the zip is still in the bucket, no last mail. The daily job does not help: `queue.Once` finds the job that waits.
