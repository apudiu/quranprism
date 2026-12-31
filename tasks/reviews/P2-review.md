# P2: review of the sound in the browser

Head of the slice: `2850942`. Read whole, and tried out in Chrome and in WebKit for Linux with a rig of its own (own tones, own server, own reading of the recording). In work; the verdict comes last.

## The silent files in WebKit

- They are not a loss in the sound server. In a silent file **`audio.volume` is 0**: WebKit for Linux sets it itself while one sound ends and the next is made (`volumechange` with 0, seen in the page, in GStreamer's log as "setting volume to 0.000000", and in PipeWire as a stream with `channelVolumes` 0). Nobody in the page set it. It comes with a bare element too.
- So they can be told apart in the bench: volume 0 that nobody asked for is the machine; a silent file whose element has the volume that was set is ours.
