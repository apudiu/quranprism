---
name: measuring-audio
description: What surprises about loudness, levels and lengths of MP3 files made or read by ffmpeg
metadata:
  type: reference
---

- EBU R 128 counts the speakers: a mono file measures 3 dB lower than the same voice in stereo, though a browser plays both equally loud. `ebur128` needs `dualmono=true`.
- LAME turns a file down by up to 5 % (0.4 dB at 128 kbps). So the cut tops of a clipped recording lie near 0.95 and not at 1, and a test tone is a little quieter than asked for.
- `-ac 2` turns a mono source down by 3 dB; `pan=stereo|c0=c0|c1=c0` does not.
- ffmpeg says nothing about a second file, a wrong number of frames or rubbish inside an MP3; it plays on. That is why `platform/media/frames.go` counts the frames itself.
- The end of a file may differ by 24 ms at 22.05 kHz between builds of ffmpeg that **write** it. What they read is the same: 6.1, 8.0 and 9.1 were compared.
