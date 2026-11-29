#!/usr/bin/env bash
# Generates synthetic "screen recording" fixtures with ffmpeg (CI / local only).
# - Static UI-like layout with CONCENTRATED activity (a box moving in the top-right panel 1s–4s),
#   then a FULL-SCREEN change at ~5s (simulated page switch), then activity bottom-left 6s–9s.
set -euo pipefail
OUT="$(dirname "$0")/generated"
mkdir -p "$OUT"
D=10
FILTER="color=c=0xf4f5f7:s=1920x1080:d=$D:r=30[bg];\
color=c=0x1f6feb:s=120x80:d=$D:r=30,split[box1][box2];\
color=c=0x2a2f3a:s=1920x1080:d=$D:r=30[dark];\
[bg]drawbox=x=0:y=0:w=1920:h=72:color=0xe3e6eb:t=fill,drawbox=x=0:y=72:w=320:h=1008:color=0xeceff3:t=fill,\
drawbox=x=1240:y=140:w=600:h=380:color=0xffffff:t=fill,drawbox=x=380:y=640:w=700:h=360:color=0xffffff:t=fill[ui];\
[ui][box1]overlay=x='if(between(t,1,4),1260+mod(t*240,440),1260)':y='if(between(t,1,4),180+mod(t*90,260),180)'[a];\
[a][box2]overlay=x='if(between(t,6,9),400+mod(t*260,540),400)':y='if(between(t,6,9),660+mod(t*70,240),660)'[b];\
[b][dark]overlay=enable='between(t,4.9,5.4)'[v]"
ffmpeg -y -loglevel error -filter_complex "$FILTER;sine=f=440:d=$D[s]" -map "[v]" -map "[s]" \
  -c:v libvpx-vp9 -b:v 2M -deadline realtime -cpu-used 8 -pix_fmt yuv420p -c:a libopus -b:a 96k "$OUT/screen.webm"
ffmpeg -y -loglevel error -filter_complex "$FILTER;sine=f=330:d=$D[s]" -map "[v]" -map "[s]" \
  -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart "$OUT/screen.mp4"
ffmpeg -y -loglevel error -f lavfi -i "testsrc2=s=640x480:r=30:d=$D" -c:v libvpx -b:v 800k -deadline realtime "$OUT/webcam.webm"
ffmpeg -y -loglevel error -filter_complex "$FILTER" -map "[v]" -frames:v 1 -ss 2 "$OUT/screenshot.png"
ls -la "$OUT"
