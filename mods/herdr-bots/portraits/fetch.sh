#!/bin/sh
# Rebuild the bundled bot faces: PMDCollab portraits for Pokémon 1-151, the expressions
# mods/herdr-bots shows (Normal, Determined, Joyous, Worried). Writes <0001..0151>/<Emotion>.png and
# index.json ({ "1": ["Normal", ...] }: the faces each one has). Re-runs only fetch faces
# not on disk yet (a 404 just means that Pokémon has no such face). Needs curl.
set -eu
cd "$(dirname "$0")"
BASE=https://raw.githubusercontent.com/PMDCollab/SpriteCollab/master/portrait
EMOTIONS="Normal Determined Joyous Worried"

for id in $(seq 1 151); do
  p=$(printf %04d "$id"); mkdir -p "$p"
  for e in $EMOTIONS; do [ -s "$p/$e.png" ] || echo "$p/$e"; done
done | BASE="$BASE" xargs -P 8 -n 1 sh -c '
  code=$(curl -sL --retry 3 --connect-timeout 10 -o "$1.part" -w "%{http_code}" "$BASE/$1.png") || code=000
  if [ "$code" = 200 ]; then mv "$1.part" "$1.png"; else rm -f "$1.part"; [ "$code" = 404 ] || echo "failed $1 ($code)" >&2; fi
' _

printf '{' > index.json; sep=""
for id in $(seq 1 151); do
  p=$(printf %04d "$id"); faces=""
  for e in $EMOTIONS; do [ -s "$p/$e.png" ] && faces="$faces${faces:+,}\"$e\""; done
  printf '%s"%s":[%s]' "$sep" "$id" "$faces" >> index.json; sep=","
done
printf '}\n' >> index.json
echo "$(find . -name '*.png' | wc -l | tr -d ' ') faces for 151 Pokémon"
