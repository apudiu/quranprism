#!/bin/sh
# Writes the files beside it with the real LAME (3.100 of Alpine 3.25), whose header differs
# from that of ffmpeg: it holds a gain. Tones only.
#   docker run --rm -v "$PWD:/out" -w /out alpine:3.25 sh make.sh
set -eu
apk add --no-cache lame ffmpeg >/dev/null
wav=$(mktemp) cover=$(mktemp).png
ffmpeg -v error -y -f lavfi -i 'aevalsrc=0.3*sin(2*PI*220*t)*(1-0.5*sin(2*PI*3*t)):s=44100:d=1,afade=out:st=0.8:d=0.2' -f wav "$wav"
ffmpeg -v error -y -f lavfi -i color=red:s=16x16 -frames:v 1 "$cover"
lame --quiet -m m -b 64 "$wav" lame-cbr.mp3
lame --quiet -m m -V 6 -p "$wav" lame-vbr-crc.mp3
lame --quiet -m m --abr 64 --tt Tone --ta Nobody --add-id3v2 --ti "$cover" "$wav" lame-abr-cover.mp3
lame --quiet -m m -b 64 -t "$wav" lame-no-header.mp3
lame --quiet -m m --freeformat -b 60 "$wav" lame-free-format.mp3
chown "$(stat -c %u:%g .)" ./*.mp3
