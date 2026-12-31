---
name: sound-in-browsers
description: What browsers do with one audio element and many files, and how to hear and hide a page in a test
metadata:
  type: reference
---

**The element**

- At the end of an MP3 whose data are cut off, Chrome sets `currentTime` to the length from the header and fires `ended`, as if all had been heard. WebKit tells the truth.
- An event may arrive after the next file was put in: `ended` then speaks of the old one while the element already has the new one. Look at the element, not at the event.
- WebKit keeps `readyState` at 3 and fires no `waiting` when data stop coming. Only a place that does not move shows it.
- WebKit's player does not use what `fetch` put into the cache; a `blob:` address needs no network in either engine.
- WebKit for Linux begins a file of more than 2 MB that lies in memory (`blob:`) with 0.1 to 1 s from its middle or its end, while `currentTime` counts from 0. Never with 1 MB, never from an address, never in Chrome. Not known of Safari. So files above 1 MB are played from their address (S85).
- WebKit for Linux sets `audio.volume` itself while it changes files: to 0 (then the file is silent) or to that of the file before. `volumechange` says so; put it back there. Without that 5 of 525 files were silent on a busy machine, with it none.
- WebKit cannot jump in a file whose server does not say its length, and says nothing about it.
- Playing from the end starts the file again, in WebKit even if `currentTime` was set to the announced length, because it plays files a little longer.
- A `currentTime` set before the file is known survives a new `src`, in both: the next file begins there. Set it anew after each `src`.

**In tests**

- Playwright starts Chrome with `--mute-audio`: leave it out, or nothing reaches the sound server. `--disable-back-forward-cache` too, if a page is to come back.
- Playwright tells each page that it is in front, so `visibilityState` never becomes `hidden`. Without Playwright, through `--remote-debugging-port`, a second tab hides the first (`packages/player/bench/background.test.ts`).
- PipeWire keeps the volume of a program by its name, and gives it to the next one. In a sound server for tests switch `node.stream.restore-props` off.
- When something looks like a fault of the browser, try a page that has only an `<audio>` before you look for it in ours.
- `Bun.serve` leaves out `Content-Length` when an answer comes in pieces, also if it is set. `node:http` in Bun keeps it.
- Do not let `pw-record` write to a disk: when the disk is busy the recording has holes. Through a pipe it has none.
- What a run starts has to end with it: with `--bail` and after a crash no `exit` handler runs. A small shell that waits for the end of its input notices every kind of end (`packages/player/bench/guard.ts`).
- Headless WebKit plays without a tap; Chrome does too unless told `--autoplay-policy=user-gesture-required`.
