# P2: review of the sound in the browser

Head of the slice: `2850942`. Read whole, and tried out in Chrome and in WebKit for Linux with a rig of its own (own tones, own server, own reading of the recording). In work; the verdict comes last.

## The silent files in WebKit

- Not ours. In a silent file **`audio.volume` is 0**: WebKit for Linux sets it itself while one sound ends and the next is made (`volumechange` with 0 in the page, "setting volume to 0.000000" in GStreamer's log, a stream with `channelVolumes` 0 in PipeWire). Nobody in the page set it.
- On six cores kept busy, 120 files each, three rounds: bare element 26 of 360 silent, bare element that sets the volume each time 19, bare element with all our steps 21, player 23. In every one of them the volume at the end of the file was 0, and in no heard one. A bare element that puts the volume back at `volumechange`: 0 of 360.
- So they can be told apart in the bench: volume 0 that nobody asked for is the machine; a silent file whose element has the volume that was set is ours.

## In WebKit for Linux a file of more than 2 MB from memory does not begin at its start

- Heard with files of 2.5, 5, 10, 15 and 25 MB: in most of them 0.1 to 1 s from the middle or the end first, and sometimes it stays there, while `currentTime` counts from 0. With 1 MB never, from an address never, in Chrome never. A bare element does the same, so it is WebKit's.
- In the player too, in the natural order of files of 160 s at 128 kbps (2.6 MB): 3 of 12 began with 0.2 to 0.3 s from second 132.
- The bench cannot see it: its files are small. The guide for the iPhone has only files of 4 s, so nobody would hear it there either.

## Seen in Chrome and WebKit

- 62 files of 0.5 to 2.4 s, 22.05/44.1/48 kHz, mono and stereo, with and without cover, tags, header of the encoder, constant and variable bitrate: with no pause all there, in order, whole, never two at once (load 7 to 9). Loudness right from the first moment.
- A made-up element with events late, twice, for nothing, `play()` refused, never answered, files that fail, stall or lack their end, 5,600 random runs: order always right, never two, never by itself.
- Two tabs of the site play at the same time, in both.
- Lock screen: in the pause between two files its place runs on although nothing is heard.
