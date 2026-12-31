---
name: files-and-audio
description: What whoever takes, measures, shows or plays an audio file has to know about platform/storage and platform/media
metadata:
  type: reference
---

**Taking a file**

- Read the body as a stream (a resolver with `ctx.BodyReader()`) into `storage.Receive`. Huma's own form for files writes temporary files that nobody clears away after a kill, and its limit of 1 MB for a body is too small.
- `Guard.Uploads` has four places in each process and gives a sender five minutes. Who finds none gets 503 `uploads_busy` and `Retry-After`.

**Measuring**

- `Measure` starts ffmpeg twice, each for at most two minutes. Give the job a `Timeout()` of five minutes and more: with less, a long file ends the job each time and never says why.
- `Refusal.Code` is for the program, `Message` for staff. The list is at the type.
- `Findings` do not refuse: `cover`, `tags`, `trailing_bytes`, `silence_unclear`. Staff see them, because the file is served as it is (`REC-11`). `CoverOf` gives the picture with its true type.
- With `silence_unclear` the three silences are worth nothing: a noise lies too close below the voice. `NoiseDB` says how loud it is.
- `damaged` finds frames that cannot be decoded, not every fault: MP3 has no sum over its sound. Of 120 files with 1 to 20 bits changed at random, 14 were refused; the rest had a short noise at most, which only a listener finds. Whole frames of rubbish were found 30 times out of 30.
- `FullScaleSamples` proves nothing alone. A clean file close to full scale has some (1,426 in 30 seconds at -0.1 dB, where a clipped one had 361,357), and one that was turned down after it was clipped has none.
- `AbruptEnd` is not seen when 100 ms of silence or more lie behind the cut.
- A click of up to 30 ms alone in a silence is part of the silence.

**Playing**

- `DurationMS` is what ffmpeg and the header of the encoder say. WebKit plays files whose header ffmpeg wrote longer: 42 ms at 44.1 kHz, 68 at 22.05, 184 at 8. The player goes on at the event `ended`, never at a time.

**What ffmpeg can still do in the worker**: it has none of our environment and cannot read ours, writes no file, and has limits on memory and time. It runs as the same user in the same network, so a hole in it could read the other files in `/tmp` and open connections. Let the worker reach only the store, PostgreSQL, Redis, NATS and the mail server.
