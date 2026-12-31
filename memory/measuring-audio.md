---
name: measuring-audio
description: What surprises about loudness, levels and lengths of MP3 files made or read by ffmpeg
metadata:
  type: reference
---

- EBU R 128 counts the speakers: a mono file measures 3 dB lower than the same voice in stereo, though a browser plays both equally loud. `ebur128` needs `dualmono=true`.
- LAME turns a file down by up to 5 % (0.4 dB at 128 kbps). So the cut tops of a clipped recording lie near 0.95 and not at 1, and a test tone is a little quieter than asked for.
- `-ac 2` turns a mono source down by 3 dB; `pan=stereo|c0=c0|c1=c0` does not.
- ffmpeg says nothing about a second file, a wrong number of frames or rubbish inside an MP3, and ends with 0 after frames that it could not decode. That is why `platform/media` counts the frames itself, and reads what ffmpeg says at the level `error`.
- What `ffprobe` prints depends on version and file (`mp3,audio` or `mp3,audio,` with the gain of LAME). We do not use it.
- Files of ffmpeg are not enough for tests: `platform/media/testdata` has some of the real LAME, with the script that made them.
- The end of a file may differ by 24 ms at 22.05 kHz between builds of ffmpeg that **write** it. What they read is the same: 6.1, 8.0 and 9.1 were compared. Development and the worker have 9.1 (`make test-media` tests in the image of the worker), `make test-integration` takes what the machine has, which is 6.1 in CI.
