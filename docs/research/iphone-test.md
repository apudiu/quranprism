# Does the player go on with the screen locked? A test for a real iPhone

For OQ-20 and `PB-27`. Takes 30 minutes. Written 2026-12-31; nobody has run it yet. Needed: an iPhone with a current iOS, a computer with this repository, Bun and ffmpeg, both in the same Wi-Fi, and headphones if there are any. The sounds are test tones, not recitation.

**Why:** in web apps on the home screen of an iPhone, the next file is reported not to start while the screen is locked ([WebKit 261858](https://bugs.webkit.org/show_bug.cgi?id=261858), open since iOS 17, no answer from WebKit). In Safari itself it is said to work.

## Prepare (5 minutes)

1. On the computer: `cd packages/player && bun run bench`. It prints one or more addresses "From a phone". The firewall of the computer has to let port 8790 through.
2. On the iPhone: open that address in **Safari**. Turn Low Power Mode off, the volume to the middle, and the switch for silent mode **on**, so that we see whether it matters.
3. Write down: model, iOS version (Settings, General, About), and the two lines under the buttons ("may set the volume", "Installed").

The page writes down what happens, newest line first; "(hidden)" means that it was not in front. The same lines appear on the computer, as long as the phone still lets the page talk.

## Part 1: in Safari (10 minutes)

| | Do this | Write down |
|---|---|---|
| 1 | Choose "Three languages, no pauses", press Play, listen for half a minute | Is a tone cut, doubled, or on top of another? The "gap" lines: smallest and largest |
| 2 | Lock the screen for **two minutes** | Does it go on? If not: after how many tones did it stop? |
| 3 | On the lock screen | Title "105:0", "105:1" and so on, does it follow? Our icon? Buttons: previous and next, or "10 seconds"? Do pause, play, next and previous work? |
| 4 | Choose "pauses of ten seconds", Play, lock for two minutes | Does the tone after a pause come? |
| 5 | Unlock, play, open another app for a minute, come back | Does it go on meanwhile? Does the page show the right thing? |
| 6 | Let somebody call you; decline. Then once more and take the call for ten seconds | Does it stop? Afterwards the page has to say "paused" and stay silent until you press Play |
| 7 | Pull out the headphones, or switch the Bluetooth ones off | It has to stop, and the page has to say so |
| 8 | Start music in another app, come back and press Play | Does our tone come? Does the page ever say "playing" while nothing is heard? |

## Part 2: installed (10 minutes)

Share, "Add to Home Screen", open it from there. "Installed" has to say yes. Do rows **1 to 6** again. Row 2 is the one that matters most: do it **three times**, once with "One language, no pauses", and once for five minutes.

## Then

Copy the lines on the computer into the task, with the answers, and stop the bench with Ctrl+C. Remove the page from the home screen.

- **All rows good in both parts**: OQ-20 is answered, and the way we play stays.
- **Row 2 or 4 fails only when installed**: the bug is there. Until it is solved the app can advise to listen in Safari, or we play in the other way below.
- **It fails in Safari too**: the other way below, before the launch.
- **"May set the volume: not"** is what we expect. Then nothing is evened out on an iPhone (S34).

## The other way, if the bug strikes

Not built. What is reported to stop the sound is the moment when a file ends and the next is put into the element. So the element would get **one stream that never ends**: `ManagedMediaSource` (Safari from iOS 17.1, only with AirPlay from the page switched off; `MediaSource` elsewhere), into which our code writes the files one after the other, with silences between them. It would be another `AudioOutput`; the rest of the player stays as it is.

- **Costs**: a second output of about the size of this one plus a reader of MP3 frames, some 500 lines, and the tests of the bench once more for it. Each file has to be cut into its frames in the browser, and its start and end trimmed to the sample, or there is a click or a gap. MP3 at different sample rates cannot simply follow each other in one stream: the files would have to be prepared in one format on the server, but `CMP-3` and `REC-11` want them served as they are, so this needs a decision. A silence has to exist as encoded sound of the same kind.
- **Gets harder**: a jump, "next" and a new order of languages have to throw away what was already written ahead. The place on the lock screen is that of the stream, not of the file. `ended` no longer exists; the position in the stream says which file is heard.
- **Gains**: no gap at all, and the volume could be evened out only if the files were changed, which we do not do.
- **Before that, one cheap thing to try**: a music player reports that it goes on if a file never reaches its natural end, with `loop` switched on and the change made when it jumps back to 0 ([report](https://dev.to/amsyeung/getting-my-iphone-music-app-to-keep-playing-on-the-lock-screen-91f)). The first moments of the file may then be heard twice, which we would have to rule out before using it.
- **Web Audio is no way out**: WebKit counts it as sound that stops in the background ([198277](https://bugs.webkit.org/show_bug.cgi?id=198277)), and playing an element through it was broken before ([203435](https://bugs.webkit.org/show_bug.cgi?id=203435)).
- **A thin native app** solves it for certain, and is the last way: the stores, updates and two more programs to look after.
