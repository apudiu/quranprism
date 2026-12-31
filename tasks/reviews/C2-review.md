# C2: review

Slice `f2673f7..5c5c974`, reviewed by somebody who did not build it. Faults were put into a copy, never into the branch.

**Verdict: merge after 1 and 2 are put right.** Both are small. 3 to 6 before the first real file or before live.

## Serious

1. **A damaged MP3 passes, with numbers that cannot be.** `media.go:144` refuses only when more than about a quarter of a second is missing, and nobody reads what the decoder says.
   Of 36 files with 1 to 5 broken frames (of 193) all passed, and ffmpeg had reported errors for 34 of them. Eight got a loudness of +13 LUFS and true peaks of +23 to +83 dB.
   The player would turn such a file down by 33 dB. Chrome did not play the one that was tried to its end. Of 60 files with 1 to 200 wrong bytes four got true peaks of +9 to +38 dB.
   Refuse as `damaged` when the decoder reports an error (of 90 files that rightly pass, whole or cut, ffmpeg reported something for one: the one with a Lyrics3 tag behind the sound), and a true peak that no recording has.
2. **Files made by LAME itself are refused as `not_mp3` by ffmpeg 6.1 and 8.0.** `media.go:218` compares with `mp3,audio`, and these versions write `mp3,audio,` when LAME's header holds a gain. Nine of nine such files. With 9.1, the version of the worker's image, they pass (but for the one with a cover).
   So `make worker` on a machine and the CI refuse the most common files there are. The tests see nothing, because their files are written by ffmpeg, whose header has no gain. Read the answer in a way that does not hang on commas, and add a file with LAME's header to the tests.

## Middle

3. **Over HTTPS nothing checks a body that is put.** `storage.go:94` says that the signature covers its SHA-256. Seen against a TLS server: the client sends `UNSIGNED-PAYLOAD` and no checksum. True only over HTTP, so in development. Send the SHA-256 that is known already as the checksum, or sign the payload.
4. **The keys of the API can overwrite in `private`**, and that destroys as well as deleting does. Not through `Store`, but with the same keys a plain put, a copy onto a key and a multipart upload all replaced a file. `docs/RUNNING.md:87` promises only "no delete". For live: versions, or a rule that refuses a put without `If-None-Match`.
5. **Silence is not found where the room is less than about 30 dB below the voice** (`levels.go:12`). A pause of 3 s with noise at -50 dBFS under a voice near -23 LUFS: no silence at the start, inside or at the end, and no word that it could not be judged. `ADM-20` would pass such a file. The rule is sound for clean recordings; C5 needs the level of the noise, or a limit that follows it.
6. **Tests give an operation the keys of the worker** (`apptest.go:113`). One that deletes from `private` or writes to `public` passes every test and fails live.

## Small

- `duration_ms` is what Chrome plays, to the millisecond. WebKit (on Linux) plays files whose header is by ffmpeg 42 ms longer at 44.1 kHz, 68 at 22 kHz, 184 at 8 kHz. The player has to go on at `ended`, not at `duration_ms`.
- River ends a job after one minute unless it says otherwise, and nothing here does. `media` allows 2 minutes for each program: the jobs of C5 need a time limit of their own.
- `Fetch` from a store that stops in the middle of a file waits as long as its context allows, and then does not say `ErrUnreachable`.
- A process that is killed leaves `qp-file-*` in the temporary folder, and nothing removes it. Nothing limits how many uploads lie there at once: for C5.
- ffmpeg gets an empty environment, but runs as the same user and could read ours from `/proc`. No network by its options only, not by the system.
- `FullScaleSamples`: "a few at most" is not so for a clean file brought to -0.1 dB (1,426 in 30 s; the clipped one had 361,357). Clipped and then turned down by 3 dB: 0.
- A click of 5 ms halves a silence of 10 s. An abrupt end with 120 ms of silence behind it is not seen.
- After `a/b`, development refuses the key `a` as `ErrUnreachable`. Our keys do not do that.

## What happens to honest files (ffmpeg 9.1)

| Passes | Refused |
|---|---|
| ID3v1, v2.3, v2.4, two ID3v2 in a row, up to 64 KB of tags; APEv2 with a header behind the sound, also with ID3v1; Lyrics3; TAG+ | **a cover picture of any size** (`foreign_data`) |
| CBR, ABR, VBR of LAME and ffmpeg, with checksums, without any header; 8 to 48 kHz; 32 to 320 kbps | more than 64 KB of tags or padding (`foreign_data`) |
| a header without a number of frames, or with 0 | APE tag in front (`not_mp3`), APEv1 behind (`foreign_data`) |
| two files joined, both without tags and headers | two files joined with their tags (`foreign_data`) |
| up to 64 KB of zeros in front | one byte, a line end or half a frame behind the last frame; bytes between frames (`foreign_data`) |
| the last frame not whole (reported as abrupt end) | anything in front: a byte order mark, half a frame, RIFF (`not_mp3`) |
| | free format (`not_mp3`); a header left over from before the file was cut (`false_length`) |

The cover picture is the one that will come up, since publishers add them. The brief can be read either way: a question for the product owner. Recommended: let one attached picture pass, because it is not heard and the file has to stay as delivered (`REC-11`).

## Seen to be right

- **Rights.** Without a key: only `GET` and `HEAD` of a file in `public`; list, put, delete, policy, uploads and everything on `private` 403. Keys of the API: no delete, also not several at once; nothing in `public`; no rights, policy, CORS or life cycle. No object can be opened by an ACL.
- **Signed addresses**: 403 for `HEAD`, `PUT`, `DELETE`, another key, another bucket, a longer life, an added content type. No CORS on `private`.
- 21 odd keys came back whole by both kinds of address; `..` never gets from one bucket to the other. Ranges and CORS from another origin in Chrome and WebKit. A full disk leaves nothing behind.
- **Duration**: the same count of samples as mpg123, for 14 files. **Loudness**: within 0.05 LU of an own calculation by BS.1770 over mpg123's samples, mono, stereo, one side only and opposite phase. Peak the same.
- The same numbers with 8.0 and 9.1, and 40 times at once. +3 dB for mono is right. Repeating to 3 s gives no jump at 3 s (2.9 and 3.1 s of a tone with pauses and changing level lie in one range).
- ffmpeg opened no socket. Names with `-`, `%d`, `:`, quotes, and links do no harm; a playlist is refused. 5 MB at 8 kbps (87 minutes) took 14 s. No ffmpeg was left after its worker was killed.
- Images: worker 243 MB, starts as user 65532 without any capability and with 256 MB; the API 34 MB without ffmpeg, and as a worker it says why it does not start. `make infra` from nothing, again, and after `down`: the files are still there. SeaweedFS Apache 2.0; ffmpeg of Alpine is GPL, which matters only if the image is given to others. Keys of development stand only in files of development; those of live are `REPLACE_ME`.

## Faults put in: 43, noticed 30

Not noticed:
- storage: `Fetch` does not compare the fingerprint; CORS allows `PUT` and `DELETE`; no end for an exchange; no limit for the first answer.
- media: **no memory limit** (`TestMemoryHasALimit` passes without it, so it proves nothing; tried by hand, the limit works: 300 MB are given, 700 MB are not); no processor limit; frames that hold nothing pass (`media.go:144`); a change of channels passes; endless output is read on until the time limit; only the left side counts for silence; processor instructions not switched off; no list of protocols; not only MP3 (each of the last two is covered by the other checks).

## Not checked

- Real AWS S3 and R2, and Safari on a real iPhone. Real recordings: how many have a cover, other rubbish or a noisy room is not known; all sounds here were tones and noise.
- ARM. The CI itself. The whole stack in Docker (`make up`) and the other integration tests: only those of `media` and `storage` were run, and the images by hand.
