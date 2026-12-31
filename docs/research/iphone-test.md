# Does the player go on with the screen locked? A test for a real iPhone

For OQ-20 and `PB-27`. Written 2026-12-31; nobody has run it yet. The sounds are test tones, not recitation.

- **Who has the computer** prepares it in 10 minutes, if Bun and ffmpeg are there. This is work for somebody who knows a terminal.
- **Anybody** can do the part at the phone. It takes **a good hour**: about 30 minutes for part 1 and 35 for part 2. In half of that the phone only lies there and plays, but somebody has to listen.

Needed: an iPhone with a current iOS, a second phone to call it, a computer with this repository in the same Wi-Fi, and headphones if there are any.

**Why:** in web apps on the home screen of an iPhone, the next file is reported not to start while the screen is locked ([WebKit 261858](https://bugs.webkit.org/show_bug.cgi?id=261858), open since iOS 17, no answer from WebKit). In Safari itself it is said to work.

## Prepare: for whoever has the computer

1. In a terminal: `bun install`, then `cd packages/player && bun run bench`. Leave it running until all is done. The computer must not go to sleep.
2. It prints one or more addresses "From a phone": one for each network of the computer, also those a phone cannot reach. **Try them on the phone, one after the other**, until a page with the button "Play" opens. The one that begins like the phone's own address (Settings, Wi-Fi, the "i") is the right one.
3. If none opens, the firewall of the computer has to let port 8790 through, or the Wi-Fi keeps its guests apart: then use another one.
4. Give the address that works to whoever has the phone.

## At the phone: for anybody

1. Open the address in **Safari**.
2. Turn Low Power Mode off, the volume to the middle, and the switch for silent mode **on**, so that we see whether it matters.
3. Write down: model and iOS version (Settings, General, About), and the line under the buttons ("may set the volume", "Installed").

The page writes down what happens, newest line first; "(hidden)" means that it was not in front. The same lines appear on the computer, as long as the phone can reach it. "Choose" means the list under the buttons.

## Part 1: in Safari (30 minutes)

| | Do this | Write down |
|---|---|---|
| 1 | Choose "Three languages, no pauses", press Play, listen for half a minute | Is a tone cut, doubled, or on top of another? The "gap" lines: smallest and largest |
| 2 | Lock the screen for **two minutes** | Does it go on? If not: after how many tones did it stop? |
| 3 | On the lock screen | Title "105:0", "105:1" and so on, does it follow? Our icon? Buttons: previous and next, or "10 seconds"? Do pause, play, next and previous work? |
| 4 | Choose "pauses of half a second", Play, lock for two minutes. **Most listeners will have it like this** | Does it go on? Does the lock screen flicker between two tones? |
| 5 | Choose "pauses of ten seconds", Play, lock for two minutes | Does the tone after a pause come? What does the lock screen show in the pause? |
| 6 | Choose "Two long tones of three minutes", Play, lock (7 minutes). First comes a short tone, then two long ones that climb slowly from low to high, then a short one | Does **each** long tone begin low and climb evenly, or is there first a moment of a higher tone? Does the second one come, and the short one after it? |
| 7 | Choose "Three languages, no pauses", Play, lock. Swipe down from the top right corner, **turn Wi-Fi off**, wait a minute, turn it on again. The screen stays locked | One or two more tones, then silence. After Wi-Fi is back: does it go on by itself, after how many seconds, and with the tone that was next? |
| 8 | Unlock, play, open another app for a minute, come back | Does it go on meanwhile? Does the page show the right thing? |
| 9 | Let somebody call you; decline. Then once more and take the call for ten seconds | Does it stop? Afterwards the page has to say "paused" and stay silent until you press Play |
| 10 | Pull out the headphones, or switch the Bluetooth ones off | It has to stop, and the page has to say so |
| 11 | Start music in another app, come back and press Play | Does our tone come? Does the page ever say "playing" while nothing is heard? |

## Part 2: installed (35 minutes)

Share, "Add to Home Screen", open it from there. "Installed" has to say yes. Do rows **1 to 9** again. Row 2 is the one that matters most: do it **three times**, once with "One language, no pauses", and once for five minutes.

## Then

Remove the page from the home screen. Whoever has the computer copies its lines into the task, with the answers, and stops the bench with Ctrl+C.

- **All rows good in both parts**: OQ-20 is answered, and the way we play stays.
- **Row 2, 4 or 5 fails only when installed**: the bug is there. Until it is solved the app can advise to listen in Safari, or we play in the other way below.
- **It fails in Safari too**: the other way below, before the launch.
- **Row 6 begins wrong**: then an iPhone has the fault of WebKit for Linux also with files from their address (S85), and long files need another way before the launch.
- **Row 7 does not go on**: the page sleeps without a sound to play. Then the page has to say so when it is opened again.
- **"May set the volume: not"** is what we expect. Then nothing is evened out on an iPhone (S34).

## The other way, if the bug strikes

Not built. What is reported to stop the sound is the moment when a file ends and the next is put into the element. So the element would get **one stream that never ends**: `ManagedMediaSource` (Safari from iOS 17.1, only with AirPlay from the page switched off; `MediaSource` elsewhere), into which our code writes the files one after the other, with silences between them. It would be another `AudioOutput`; the rest of the player stays as it is.

- **Costs**: a second output of about the size of this one plus a reader of MP3 frames, some 500 lines, and the tests of the bench once more for it. Each file has to be cut into its frames in the browser, and its start and end trimmed to the sample, or there is a click or a gap. MP3 at different sample rates cannot simply follow each other in one stream: the files would have to be prepared in one format on the server, but `CMP-3` and `REC-11` want them served as they are, so this needs a decision. A silence has to exist as encoded sound of the same kind.
- **Gets harder**: a jump, "next" and a new order of languages have to throw away what was already written ahead. The place on the lock screen is that of the stream, not of the file. `ended` no longer exists; the position in the stream says which file is heard.
- **Gains**: no gap at all, and the volume could be evened out only if the files were changed, which we do not do.
- **Before that, one cheap thing to try**: a music player reports that it goes on if a file never reaches its natural end, with `loop` switched on and the change made when it jumps back to 0 ([report](https://dev.to/amsyeung/getting-my-iphone-music-app-to-keep-playing-on-the-lock-screen-91f)). The first moments of the file may then be heard twice, which we would have to rule out before using it.
- **Web Audio is no way out**: WebKit counts it as sound that stops in the background ([198277](https://bugs.webkit.org/show_bug.cgi?id=198277)), and playing an element through it was broken before ([203435](https://bugs.webkit.org/show_bug.cgi?id=203435)).
- **A thin native app** solves it for certain, and is the last way: the stores, updates and two more programs to look after.
