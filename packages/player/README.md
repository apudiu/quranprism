# @qp/player

What is heard next, and why. No DOM, no network, no clock, no framework: events go in, a new state and commands come out (`src/machine.ts`). It works on the shapes of
`src/contracts.ts` and on nothing else from the API. The rules are in `docs/prd/playback.md`.

| File | What |
|---|---|
| `check.ts` | What comes in is read or refused; only a volume is clamped, to 0 to 100 |
| `plan.ts` | Passages, their files and the timeline |
| `state.ts` | State, events, commands: the whole vocabulary |
| `machine.ts` | `step(state, event, now)` |
| `view.ts` | What a page shows |
| `player.ts` | Joins the machine to an output, the API and the page |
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

## For an output

Fill `AudioOutput` (`src/output.ts`). It decides nothing.

- It holds **one** sound or **one** silence. `load` and `silence` take the place of what was there and are at rest until `play`. They carry a number, and each report carries the number it is about. Old numbers do no harm.
- `load` with the address that is in place is a jump inside the file. `offset_ms` is where it begins.
- `silence` has to run and end like a file, also with the screen locked: a timer sleeps there. The player also waits between two tries with it, so that the page stays awake.
- `play` with nothing in place comes from a tap: use it to be allowed to make sound later. After `stop` more is still to come as long as no `pause` followed: stay awake.
- `prepare` names the file that probably comes next. It may be fetched, never heard.
- Report `time` a few times each second (it moves the bar and writes the position), `ended` once, `failed` for a file that does not load or stalls too long, `interrupted` when the system or the browser stopped the sound or refused to begin.
- `gain` is a number from 0 to 1, or null if `can_set_volume` is false.
- What the lock screen shows is in the `View` (`reading`, `surah`, `passage`); its buttons are the events `play`, `pause`, `previous` and `next`.

## Tests

`properties.test.ts` plays random setups and random listeners, and compares what is heard with `testing-model.ts`, which follows the PRD by hand. `testing-owed.ts` knows no rule of the player: it only says which Ayahs and rounds must have been heard. When a rule changes, change both from the PRD, never from the machine. `testing-room.ts` checks the state after each event. `bun run test:long` runs 25 times as many cases. In `FakeOutput`, `foretold` says which files were named by `prepare` before they were loaded.
