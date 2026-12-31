# P2: review of the sound in the browser

Head of the slice: `2850942`. Read whole, and tried out in Chrome and in WebKit for Linux with a rig of its own (own tones, own server, own reading of the recording), load 4 to 39 on 20 cores.

**Verdict: merge.** No fault of ours was found that skips, cuts or doubles a file, lets two sound at once in one page, or makes it play by itself. Before the test with the iPhone, finding 1 has to be in the guide.

## Findings

1. **Serious, not our code, and nobody would notice it: WebKit for Linux begins a file of more than 2 MB from memory at a wrong place.** `ahead.ts:69-71` gives it as a `blob:`.
   - Heard: files of 2.5, 5, 10, 15 and 25 MB begin with 0.1 to 1 s from the middle or the end, and one stayed there, while `currentTime` counts from 0. Never with 1 MB, never from an address, never in Chrome. A bare `<audio>` does the same.
   - In the player, in the natural order, with files of 160 s at 128 kbps (2.6 MB): 3 of 12 began with 0.2 to 0.3 s from second 132. `REC-11` allows 5 MB for each Ayah, so such files will come.
   - Whether Safari does it is not known. The bench has only small files, and the guide only files of 4 s. Wanted: a file of 3 minutes in the bench page and a row for it in the guide ("does the second long tone begin at its lowest pitch"), and a line in `memory/sound-in-browsers.md`. If a phone does it too, files above 2 MB have to come from their address.
2. **To settle: two tabs of the site sound at the same time**, in both browsers. Nothing in the PRD speaks of it. Recommended: who begins to play tells the others (`BroadcastChannel`), and they pause; for W2, in the output or the page.
3. **Small: the lock screen runs on in a pause.** `lock-screen.ts:72-88`: between two files with a pause of 6 s it shows 3.0 of 3 s of the file that has not begun, since silence and sound both say `playing`. The same while a file stands still. The view would have to say that nothing is heard, or the place be cleared.
4. **Small: `mishap()` in the bench hides a silence of our own** (`listener.ts`), and need not: see below.
5. **Small: the tolerance for a file that lacks its end grows with the lateness of `ended`** (`output.ts:273`, the clock runs until the event is handled). With `ended` up to 250 ms late, up to 490 ms were missing without a word, instead of 250.
6. **Small: pause and play during a stall begin the 15 s anew** (`output.ts:186`) and keep the dead connection. Whoever presses them again and again never gets on.
7. **Small, for the README:** a pause of 0.5 s is heard as 0.8 s in Chrome and 0.6 s in WebKit (median, load 6 to 9), 10 s as 10.2. A jump inside a file needs a server that knows `Range`; without it Chrome starts the file again. A file of variable bitrate without its header is heard whole, but a jump lands up to a second off.
8. **The guide** (`docs/research/iphone-test.md`): the part at the phone can be followed by anybody; "Prepare" cannot (a terminal, Bun, ffmpeg, a firewall): say that a programmer does it. The rows add up to about 35 to 40 minutes. The bench prints an address for each network of the computer, also those a phone cannot reach: say to try them. Missing: a long file (1), the pause of half a second that is the default, and Wi-Fi switched off with the screen locked.

9. **Small: a run of the bench with `--bail` leaves its sound servers running** (`ears.ts`, the handler of `exit` is not called then): four programs and a folder in `/tmp` for each browser. After 32 such runs there were 747 programs. The handler of a signal is there; the end of a failed run needs one too.

## The silent files in WebKit

- Not ours; very sure. In a silent file **`audio.volume` is 0**: WebKit for Linux sets it itself while one sound ends and the next is made (`volumechange` with 0 in the page, "setting volume to 0.000000" in GStreamer's log, a stream with `channelVolumes` 0 in PipeWire).
- On six cores kept busy, three rounds of 120 files each: bare element 26 of 360 silent, bare element that sets the volume each time 19, bare element with all our steps (place twice, address given back before the next) 21, player 23. The volume was 0 at the end of each silent file and of no other. A bare element that puts the volume back at `volumechange`: 0 of 360.
- The same fault gives a file the volume of the one before after a quick jump: the loud file then sounds at full volume, the other at half, in the player and in a bare element (18 of 46 files). Never in Chrome, never in natural order.
- So the bench can tell them apart: volume 0 (or another than was set last) that nobody asked for is the machine; silence with the volume that was set is ours, and must fail. Putting the volume back at `volumechange` ends the silence.

## Seen to be right, in both browsers

- 62 files of 0.5 to 2.4 s (22.05, 44.1, 48 kHz, mono, stereo, cover and tags, constant and variable bitrate, with and without the header of the encoder), pauses of 0, 0.5 and 10 s: all there, in order, whole, never two at once, loudness right from the first moment. The one run with files missing in WebKit (3 of 62, load 26) was before the cause above was known.
- A made-up element under the real output and player, 5,600 random runs: events up to 300 ms late, twice, for nothing; `play()` refused, never answered; files that fail, stall, lack their end; the system pausing; taps. Order right, never by itself.
- Network: HTML with 200, no CORS, a redirect, 403 for a signature that ended, 20 kB/s, no `Range`, an answer that never ends, offline four times for 6 s. Each goes on or offers `retry` and `skip`.
- Taps: play, pause, play within 100 ms with and without the answer; an answer after 8 s still sounds in Chrome with its strictest rule. Back from the cache and frozen (Chrome): at rest, or on without a gap in the order.
- Memory: 1,813 files in Chrome and 1,912 in WebKit: two addresses kept at most, 44 listeners from first to last, script memory flat at 4 MB, the browser 38 and 29 MB larger. With files of 25 MB and ten quick taps: two in memory (50 MB), the other fetches broken off.
- Lock screen: each button, also when nothing is there, far jumps, `stop`, after a call.
- Types, lint and the 174 tests pass.

## Faults put in: 46, noticed 32

Not noticed, worst first: a file at its end that is played again after a pause (`output.ts:189`); the silence that keeps the page awake lasting only 10 s (`:163`); no look when the page comes back (`:85-87`); `freeze` (`:92`); `audioSession` not set (`index.ts:20`, then the ring switch silences an iPhone); fetches not broken off after quick taps (`ahead.ts:59`); a jump 0.3 s off (known); no limit to the tries of fetching ahead; the event `waiting` alone (the clock does it a second later). Harmless, since something else does the same or little hangs on it: the place set only for silences (`:166`), the place noted at rest (`:177`), a failed file taken as in place (`:136`), an answer of 404 kept, the volume left at half after the trial.
The first six deserve a test; each can be had with a small imitation of the browser.

## Not checked

No phone, no Safari, no Android. The tap was only tried in Chrome, since WebKit for Linux plays without one. A background longer than a few seconds was not repeated. A tab that Chrome freezes while it waits for a network is not tried.
