# P1: review

**Not to be merged yet: four serious faults, all with small fixes.** They lie at the edges (joined passages, no language left), not in the plain sequence. The coordinator can check the fixes. Reviewed at `0446938`; lines are those of `packages/player/src/machine.ts` unless another file is named.

**Serious** (each seen by running the row)
1. **Ayahs are left out in one language after the start or a jump.** `:592` writes into `heard` that every language was heard up to the Ayah before, also if nothing was. Row: open 112:4–4 with Arabic; before "play" switch on a translation that joined 1–4; play. Heard: Arabic 4, translation 1–4. Opened with both: Arabic 1–4, translation 1–4. `extended` says "heard 1 to 4". The same after "go" to 2:100 and a translation that joined 98–100, and with a new Reciter. Tried: note as heard only what sounded, and empty `heard` at a jump. Then the row is right and all 110 tests still pass.
2. **Any change of the setup during a Bismillah that only the extension brought in** (`:168`, `:169`: Ayah 0 becomes 1, and the item does not have Ayah 1). Items 108:3–3 and 108:1–2, a translation joined 1–3; play; change a pause or the mix during the Bismillah: the player is in the second item, and the first is never heard. With one item the Bismillah begins again at each change, so at each step of a slider. Tried: look for the part by its own first Ayah.
3. **The place is lost when somebody stopped in an Ayah that only the extension brought in** (`:134` to `:141`). Items 1:1–7 and 2:27–30, a translation joined 26–27; pause in Arabic 26; open again with that position: it begins at 1:1, the start of the whole setup. `go` knows this case, `open` does not.
4. **The place is lost when no language is left for a moment** (`:480`: passage gone, no target kept). Arabic and an English that was withdrawn, at 2:200: switch Arabic off and on: it goes on at the Bismillah of Surah 2. The same after a 404 for the only language and "play". "Pause" meanwhile writes 2:1 over the saved place. Wanted: keep the Ayah as target. Only after another version of the text does the Surah have to begin at its start.

**Small** (seen)
5. A jump while paused is never written: pause at 2:3, go to 2:200, `pause` again: the last position is 2:3 (`:220`). The README's "`pause` before opening something else writes the position" is not true then.
6. After the end, `seek_file` plays the last file of the queue (`:293`). Row: the last language has two files in the passage; switch it off, or change its Reciter, during the second; the player ends, and `seek_file` then loads the first of the two, in the old voice, with `reading` null. And if a setup comes while a file is heard again like this, it ends at once.
7. Range from Ayah 1, chosen while an answer is missing: begins with the Bismillah and turns itself off. A range chosen after the end is dropped at "play".
8. "Passage ×3" with 1 left goes over into what is opened next with 1 left.
9. A language left out with `skip` for want of a network stays out until the Surah is left: `online`, off and on, and the next item of the same Surah do not ask again. Only `anew` does, from the start. The README names `anew` for `other_version` alone.
10. From outside: the first volume is not checked (`player.ts:29`): 150 gives a gain of 1.5, `NaN` gives `NaN`. `tracks: [null]` throws in `check.ts:85`, and the player stays "loading". `go` with `NaN` or 999 leads to the last Ayah.
11. If `write` throws (storage full), `pause` throws too and the page still shows "playing" (`player.ts`).
12. An `ask` that never answers is "loading" for ever; `play`, `retry` and `online` do nothing. The README has to say that `ask` needs a time limit.
13. The long bar runs past its end when pauses are changed while an answer is missing. It is right again with the answer.

**To settle:** a translation that joins 1–4 is switched on while Arabic 4 is *being read* after a jump: Arabic 1–3 stay unread, the other languages read them. The comment at `refit` wants it so; `PB-20` read strictly does not.

**Held**
- 100,000 random setups against an own model written from the PRD: files, order, pauses, Bismillah and the sums of the bar are the same in all.
- 180,000 random rows of up to 75 events (a copy with 1, 2 and the second half of 6 mended, so that others could show): no stand-still, no state in which "play" does not work, never two sounds, nothing changed by an old number, late or doubled reports without effect. What the rows still showed was 6, 13, the point to settle, or a slip of my own check; I looked at one or two rows of each kind, not at every one.
- Files that play 120 ms longer than they say; the long seek at 815 places around borders; 837 gains, never above 1; repeat with counts; both sleep timers; about five minutes (299 s, 11 tries) without a network.
- Speed in Chrome, Surah 2 in five languages, median (worst of 40): planning 0.2 ms (1.7) at 4 times slower, 0.1 (7.2) at 6 times; last answer until the view 0.9 (7.6); change of the setup 0.3 (9.0). The computer was busy with other work.
- P2 can fill `AudioOutput` and a page the rest without reaching inside (read, not built). Nothing found that nobody needs.

**Faults put in: 58, noticed 49** (each alone, taken back; the unchanged code passes the same run). No test noticed these nine:
- `prepare` is never sent. No test names it, and gapless playing on a phone depends on it (P2). The most important gap.
- Coming back in the middle of a file of the *first* language begins it anew (`arrive`). Tested only with the second.
- A silence that the output reports as `failed` stands still.
- Reports that come while a command runs are not put in a row (`player.ts`).
- "The same text" without a look at how the files are cut (`isSameText`).
- "Previous" counts only the file that plays, not the passage; the volume is not kept within 0 to 100; the sleep timer is a second late; after the sleep timer "play" begins with a pause.

**Not checked:** a real output, sound, phone or WebKit; the images; the use in `apps/web`; whether the tests themselves are well written, beyond the faults above.

## Second look (at `add730c`; not finished, broken off because the computer was needed)

**So far: serious 1 to 4 are gone, and so are the nine small ones. Two relatives of them are left, 14 and 15; both should be mended before the merge.** Lines are those of `machine.ts`.

The rows of serious 1 to 4 and of the small ones 5 to 10 and 13 were run again, and all are right now. 11 and 12 were only read (`player.ts`, README).

**Found**
14. **An item is left out when no language is left for a moment, in an Ayah or a Bismillah that only the extension brought in** (`:571`; a relative of 2 and 4). Items 108:3–3 and 108:1–2, Arabic and a translation that joined 1–3; play; during the Bismillah or Arabic 1 change to a Reciter who was withdrawn (nothing to play), then to Arabic alone. The place is Ayah 1, which the first item no longer has, so the player goes to the second item; 108:3 is never heard. Moving to another item is right for a position from outside (`open`), not for a place kept in the same item.
15. **Coming back inside a passage leaves out what lies before the place** (`:584`: `at > 0` begins at the file of the place; a relative of 1). Items 112:2–4, Arabic at 2, not played yet; change to a withdrawn Reciter, then to Arabic with a translation that joined 1–2. Heard: Arabic 2, translation 1–2; Arabic 1 never. By reading, the same after `open` with a saved position if a joining translation was switched on since; not run. S65 says for this case that the passage starts anew. If the place lies in a passage that did not change, going on inside it is right.

**Small**
16. S65 in a range: the passage starts anew with the Bismillah, and that turns the range off (`:630`, `:707`). 112:1–4, `go` to 3, range 3–4 three times, switch on a translation that joined 1–3: the range is "off".
17. S65 after the sleep timer has run out: `go` to 3, the time runs out during 3, the same translation is switched on: the Bismillah is read, then it stops. Neither 3 nor the new passage is heard to its end.

**Is `testing-model.ts` independent?** Only partly. The passages, the order and what an Ayah's files are it works out by itself, but for changes and for coming back it takes the same decisions in the same words: `at > 0 || (at === 0 && place.at_ms > 0)` (`:318`) and the move to another item (`:308`) are those of `arrive`, so it can notice neither 14 nor 15.

**Random rows of my own** (setups that change many times while something plays, waits, is paused or has ended; repeats, sleep timer, "previous"): 60,000 rows with the last form of my check, no stand-still, "play" always works, no voice that is off is heard. 90 rows are still marked "left out" or "twice" and were not traced (12 of them, with a withdrawn Reciter, look like 15); in the forms before, such marks were slips of my check except for 15.

**Still to be tried:** those 90 rows (one: items 1:1–7 and 1:3–5, play, English 2, one file, then Arabic 2 and English 1); 15 through `open`; S65 with "previous" and with the end of the Surah as timer looked at one by one; ten new faults put into the changed places.
