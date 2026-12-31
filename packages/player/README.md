# @qp/player

What is heard next, and why. Outside `src/browser` there is no DOM, no network and no clock, and nowhere a framework: events go in, a new state and commands come out (`src/machine.ts`). It works on the shapes of
`src/contracts.ts` and on nothing else from the API. The rules are in `docs/prd/playback.md`.

| File | What |
|---|---|
| `check.ts` | What comes in is read or refused; only a volume is clamped, to 0 to 100 |
| `plan.ts` | Passages, their files and the timeline |
| `state.ts` | State, events, commands: the whole vocabulary |
| `machine.ts` | `step(state, event, now)` |
| `view.ts` | What a page shows |
| `player.ts` | Joins the machine to an output, the API and the page |
| `browser/` | The sound in a browser, and the lock screen (`@qp/player/browser`) |
| `testing.ts` | A fake output with a clock set by hand, and fake answers (`@qp/player/testing`) |

## For a page

```ts
const player = createPlayer({ output, ask, write, report, now: () => Date.now(), changed: setView, volume: 100 });
player.send({ type: "open", setup, position }); // loads, silent
player.send({ type: "play" });                  // inside the tap
```

- Make one player, outside the router. `ask` calls the API for one Reciter's Surah and answers with it, or with `"withdrawn"` (404), `"blocked"` (451), `"text"` (the text is closed) or `"network"`. **It has to give up by itself after some 20 seconds** and say `"network"`: the player has no timer for it.
- `report` gets what `write`, `changed` or the output threw. The player goes on.
- Read setups and positions from an address or the device with `readSetup` and `readPosition`. A setup that cannot be played makes `send` throw.
- **Every change of the setup is one event**, `setup`, with the whole new one. A language that is off is not in `layers`. What was heard is not heard again.
- `write` gets `{ position }`. Keep the position as a whole and hand it back to `open`. It goes on in the middle of a passage only if Reciter, `passage_from` and `passage_to` still fit; else, or if one of them is null, the passage starts anew (`PB-12`, S70). Null for `reciter` is on purpose: something before the place was not heard yet. It is written while playing, at `pause`, and at once for a jump while paused. Send `pause` before you open something else.
- With no language left the passage is kept with what was heard of it, and it goes on there, in the same item, when one comes back.
- Draw only from the `View`. `lines` hold the words of the very files that are heard; no other translation text belongs beside them. Passage 0 is the Bismillah.
- `trouble` says why nothing is heard. While it is not `stuck`, the player tries by itself. If it is, offer `retry` and `skip`: `file` (a file), `network`, `nothing_to_play` (no language is left; `skip` goes to the next Surah).
- `missing` names the languages that are left out of this Surah, and why. One left out with `skip` for want of a network is asked for again with the next passage, a jump, or `online`. Offer `anew` only for `other_version`: it starts the Surah from its beginning.
- `extended` is set when joined Ayahs make the part longer than what was asked for.
- Send `online` when the browser says so. Hide every volume control if `can_set_volume` is false.
- Which of the two bars is shown is the page's own matter: `seek_surah` and `seek_file`. After the end there is no file to seek in.
- A jump (`go`) to an Ayah that is not in the setup does nothing.

## The sound in a browser

```ts
const output = await createBrowserOutput();                    // once, before the tap
const lock = createLockScreen({ send: player.send, words, icons }); // `words(view)` says title, artist and album
// in `changed`: setView(view); lock.show(view);
```

- Load `@qp/player/browser` and make the output with the first sign that somebody will play, not in the tap: it takes 50 ms to find out whether the volume can be set, and a browser allows a sound only shortly after a tap. `send({ type: "play" })` itself has to run inside the tap.
- There is one `<audio>` in the page, for good. Files, silences and the wait for answers all go through it. Nobody else may touch it or play anything beside it.
- **What an event of the browser says is not believed.** Events come late, twice, or for the file before; each is only the moment to look at the element. What the system does (a call, headphones, another app) shows as an element that rests although it should play: `interrupted`. An element that plays although it should not is stopped.
- The next file is fetched whole as soon as the current one no longer needs the line, and played from memory. So the files have to answer with CORS `*`, and the policy of the page needs `blob:` in `media-src` and the host of the files in `connect-src`. Without that it still plays, each file from its address, with a longer gap.
- **A file above 1 MB (about a minute) is played from its address, in every browser** (S85). WebKit for Linux began files of more than 2 MB that lay in memory with a piece from their middle or their end, and nobody knows whether an iPhone does. Only the size is asked for ahead. Between two such files the gap is as long as the line needs.
- The files need a server that knows `Range` and says their length. Without `Range` Chrome begins the file again at a jump, without the length WebKit does not jump at all. A file of variable bitrate without its header is heard whole, but a jump in it lands up to a second off.
- **Two tabs do not sound at once** (S86): the one that begins tells the others through a `BroadcastChannel`, and they pause like after a call. If two begin in the same moment, the later one goes on. In a browser without it both sound.
- WebKit for Linux sets the volume of the element to 0, or to that of the file before, while it changes files. What was set is put back, fifty times at most for a file, and never where the page may not set the volume.
- The place on the lock screen is taken away when nothing has been heard for a second (a pause, a file that does not come), because the system would let it run on. `heard` in the `View` says whether a file sounds.
- At the end of a file whose second half is missing, Chrome says that it played all of it. The output therefore also counts the time since it last saw the file move, and calls it `failed` if more than 250 ms are missing. Near the end it looks every 50 ms, so that an event that comes late does not hide more.
- A place set while the browser does not know the file yet sticks to the element, in Chrome and WebKit, and the **next** file would begin there. So each new file gets its own place, 0 included. A file that is more than a second further than the clock allows has passed something over: it `failed`, and is taken up again where it was last heard.
- A file that neither moves nor comes any further for 15 s has `failed`, also if somebody pauses and plays it meanwhile. While it stands still, `status` is `loading`.
- Between two files `status` is `loading` for some 20 to 200 ms. Show a sign of waiting only after half a second.
- Whoever taps and is gone to another tab within a moment hears nothing: Chrome loads no sound for a page in the back that never played. `status` then says `loading`, then `waiting`, and it goes on when the page is seen again or with `retry`.
- When the page is left (`pagehide`) the player pauses and writes the position. A page that comes back is at rest.

**Gap between two files with a pause of 0** (recorded, median and range of 10 gaps, load 6 to 11 on 20 cores):

| Line | Chrome, from memory | Chrome, no fetching ahead | WebKit, from memory | WebKit, no fetching ahead |
|---|---|---|---|---|
| this machine | 40 (30–60) ms | 40 (30–50) | 100 (80–170) | 80 (60–120) |
| 60 ms, 500 kB/s | 40 (30–60) | 190 (180–190) | 80 (70–100) | 250 (240–270) |
| 300 ms, 60 kB/s | 40 (30–80) | 830 (830–1,060) | 80 (70–130) | 850 (840–990) |
| 600 ms, 12 kB/s | 40 (30–60) | 2,750 (2,700–3,770) | 100 (70–120) | 2,770 (2,740–3,770) |

**Before a long file** (160 s, 2.6 MB, from its address; median and range of 6, load 16 to 25; between short files it was 110 and 150 ms in the same runs):

| Line | Chrome | WebKit |
|---|---|---|
| this machine | 130 (110–150) ms | 150 (140–190) |
| 60 ms, 500 kB/s | 240 (240–300) | 900 (700–910) |
| 300 ms, 60 kB/s | 1,010 (1,010–1,080) | about 2,400 (one try) |

WebKit asks three times before it begins such a file. After a long file the gap is as short as after any other. A jump far ahead in one waits in WebKit for Linux until all before it has come.

A pause of 0.5 s is heard as 0.8 s in Chrome and 0.6 s in WebKit, one of 10 s as 10.2 s (median, load 6 to 9).

The cache of the browser is no way out: in Chrome it is as good, but WebKit asks for the file again (21 requests for 11 files) and waits as if nothing had been fetched. From memory each file is fetched once, unless it is not whole yet when its turn comes: then it is asked for again from its address, and what had come is lost.

### The bench

`bun run bench` in this folder opens a page with the real player, a made-up API and tones, also for a phone in the same network: `docs/research/iphone-test.md`.

`bun run test:browser` plays it in Chrome and WebKit and **records what comes out of them**, with a sound server of its own (PipeWire) that has no loudspeaker. Each file is a tone with its own pitch, which rises from its start to its end, so the recording tells which file was heard, which part of it, when and how loud. It takes about three minutes. `MINUTES=5 bun test bench/background.test.ts` leaves a tab in the background for that long. WebKit for Linux loses up to 0.1 s at the end of a file. Its sound path (GStreamer and PulseAudio, which no phone has) also crashes now and then after many quick changes. Only then the bench repeats a test, twice at most, and says so: "Once more." Whatever ends a run, its programs and folders end with it (`bench/guard.ts`).

## For an output

Fill `AudioOutput` (`src/output.ts`). It decides nothing.

- It holds **one** sound or **one** silence. `load` and `silence` take the place of what was there and are at rest until `play`. They carry a number, and each report carries the number it is about. Old numbers do no harm.
- `load` with the address that is in place is a jump inside the file. `offset_ms` is where it begins.
- `silence` has to run and end like a file, also with the screen locked: a timer sleeps there. The player also waits between two tries with it, so that the page stays awake.
- `play` with nothing in place comes from a tap: use it to be allowed to make sound later. After `stop` more is still to come as long as no `pause` followed: stay awake.
- `prepare` names the file that probably comes next. It may be fetched, never heard.
- Report `time` a few times each second (it moves the bar and writes the position), `ended` once, `failed` for a file that does not load or stalls too long, `waiting` when it stands still and may still go on, `interrupted` when the system or the browser stopped the sound or refused to begin; its number is null if nothing was in place.
- `gain` is a number from 0 to 1, or null if `can_set_volume` is false.
- What the lock screen shows is in the `View` (`reading`, `surah`, `passage`); its buttons are the events `play`, `pause`, `previous` and `next`.

## Tests

`properties.test.ts` plays random setups and random listeners, and compares what is heard with `testing-model.ts`, which follows the PRD by hand. `testing-owed.ts` knows no rule of the player: it only says which Ayahs and rounds must have been heard. When a rule changes, change both from the PRD, never from the machine. `testing-room.ts` checks the state after each event. `bun run test:long` runs 25 times as many cases. In `FakeOutput`, `foretold` says which files were named by `prepare` before they were loaded.
