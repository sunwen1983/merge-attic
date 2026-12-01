#!/bin/bash
# Assemble a CrazyGames preview video: 1s static cover + real gameplay frames.
# Usage: assemble.sh <landscape|portrait> <fps> <cover.png> <outW> <outH>
set -e
KIND=$1; FPS=$2; COVER=$3; OW=$4; OH=$5
FR=/tmp/merge-attic-frames/$KIND
OUT=/home/hatch/workspace/merge-mart/assets/preview-$KIND.mp4
N=$(ls $FR/frame-*.jpg | wc -l)
MAXF=$((FPS * 18))
if [ "$N" -gt "$MAXF" ]; then
  mkdir -p ${FR}-extra
  for f in $FR/frame-*.jpg; do
    n=$(basename "$f" .jpg | sed 's/frame-//')
    if [ $((10#$n)) -gt $MAXF ]; then mv "$f" ${FR}-extra/; fi
  done
  N=$MAXF
fi
echo "$KIND: $N gameplay frames @ ${FPS}fps = $(echo "$N $FPS" | awk '{printf "%.1f", $1/$2}')s + 1s cover"
ffmpeg -y -v error -loop 1 -t 1 -i "$COVER" -vf "scale=$OW:$OH" -c:v libx264 -pix_fmt yuv420p -r $FPS /tmp/merge-attic-cover-$KIND.mp4
ffmpeg -y -v error -framerate $FPS -i $FR/frame-%04d.jpg -c:v libx264 -pix_fmt yuv420p -r $FPS /tmp/merge-attic-game-$KIND.mp4
ffmpeg -y -v error -i /tmp/merge-attic-cover-$KIND.mp4 -i /tmp/merge-attic-game-$KIND.mp4 \
  -filter_complex "[0:v][1:v]concat=n=2:v=1:a=0[out]" -map "[out]" \
  -c:v libx264 -pix_fmt yuv420p -movflags +faststart "$OUT"
echo "built $OUT"
ffprobe -v error -show_entries format=duration,size -show_entries stream=codec_type,codec_name,width,height -of default=nw=1 "$OUT"
