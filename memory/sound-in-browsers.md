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
- Playing from the end starts the file again, in WebKit even if `currentTime` was set to the announced length, because it plays files a little longer.
- A `currentTime` set before the file is known survives a new `src`, in both: the next file begins there. Set it anew after each `src`.

**In tests**

- Playwright starts Chrome with `--mute-audio`: leave it out, or nothing reaches the sound server. `--disable-back-forward-cache` too, if a page is to come back.
- Playwright tells each page that it is in front, so `visibilityState` never becomes `hidden`. Without Playwright, through `--remote-debugging-port`, a second tab hides the first (`packages/player/bench/background.test.ts`).
- PipeWire keeps the volume of a program by its name, and gives it to the next one. In a sound server for tests switch `node.stream.restore-props` off.
- On a busy machine (load 15 and more on 20 cores) WebKit for Linux plays a few files in a thousand in silence, with a bare `<audio>` too (4 of 1,680; with the player 11 of 2,640). Compare with a page that has only an `<audio>` before you look for the fault in ours.
- Headless WebKit plays without a tap; Chrome does too unless told `--autoplay-policy=user-gesture-required`.
