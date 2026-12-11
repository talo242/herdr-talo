#!/bin/sh
# Install the Herdr Bots layout and its mods into the Herdr app's home.
#
#   ./install.sh              copy layouts/, mods/herdr-bots*, themes/ (never touches keys.json)
#   ./install.sh --keys       also merge keys.json: adds missing bindings, keeps yours, lists clashes
#   ./install.sh --portraits  also download the bots' Pokémon faces (CC BY-NC, ~2 MB, needs curl)
#   ./install.sh --watch      copy again whenever a file here changes (for editing this repo)
#
# HERDR_APP_HOME picks another Herdr home (default ~/.config/herdr-app).
set -eu

SRC=$(cd "$(dirname "$0")" && pwd)
DEST=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
KEYS=0 PORTRAITS=0 WATCH=0
for arg in "$@"; do
  case $arg in
    --keys) KEYS=1 ;;
    --portraits) PORTRAITS=1 ;;
    --watch) WATCH=1 ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

[ -d "$DEST" ] || { echo "No Herdr home at $DEST (start Herdr once, or set HERDR_APP_HOME)." >&2; exit 1; }
command -v rsync >/dev/null || { echo "install.sh needs rsync." >&2; exit 1; }

copy() {
  mkdir -p "$DEST/layouts" "$DEST/themes" "$DEST/mods"
  cp "$SRC/layouts/herdr-bots.json" "$DEST/layouts/herdr-bots.json"
  cp "$SRC/themes/tokyonight.json" "$DEST/themes/tokyonight.json"
  for mod in "$SRC"/mods/herdr-bots*/; do
    name=$(basename "$mod")
    # --delete drops files removed here; Herdr's own files and fetched portraits stay.
    rsync -a --delete \
      --exclude gpui-kit.d.ts --exclude jsconfig.json --exclude .DS_Store \
      --exclude '/portraits/[0-9]*/' \
      "$mod" "$DEST/mods/$name/"
  done
}

merge_keys() {
  command -v jq >/dev/null || { echo "--keys needs jq." >&2; exit 1; }
  if [ ! -f "$DEST/keys.json" ]; then cp "$SRC/keys.json" "$DEST/keys.json"; echo "keys.json: installed"; return; fi
  clashes=$(jq -r --slurpfile mine "$DEST/keys.json" '
    to_entries[] as $s | $s.value | to_entries[]
    | select(($mine[0][$s.key] // {})[.key] != null and ($mine[0][$s.key][.key] != .value))
    | "  \($s.key) \(.key): yours \($mine[0][$s.key][.key] | tojson), Herdr Bots \(.value | tojson)"' "$SRC/keys.json")
  cp "$DEST/keys.json" "$DEST/keys.json.before-herdr-bots"
  # Theirs first, then yours on top: your existing bindings win.
  jq -s '.[0] * .[1]' "$SRC/keys.json" "$DEST/keys.json.before-herdr-bots" > "$DEST/keys.json.tmp"
  mv "$DEST/keys.json.tmp" "$DEST/keys.json"
  echo "keys.json: merged (backup in keys.json.before-herdr-bots)"
  [ -z "$clashes" ] || printf 'Kept your binding where Herdr Bots wanted the key:\n%s\n' "$clashes"
}

copy
echo "Installed the Herdr Bots layout and $(ls -d "$SRC"/mods/herdr-bots*/ | wc -l | tr -d ' ') mods into $DEST"
[ $KEYS = 0 ] || merge_keys
[ $PORTRAITS = 0 ] || sh "$DEST/mods/herdr-bots/portraits/fetch.sh"

if command -v herdr-app >/dev/null; then
  for mod in "$DEST"/mods/herdr-bots*/; do herdr-app check "$mod" >/dev/null 2>&1 || echo "check failed: $mod" >&2; done
fi

if [ $WATCH = 1 ]; then
  echo "Watching $SRC (ctrl-c to stop)"
  stamp=$(mktemp)
  while sleep 1; do
    if [ -n "$(find "$SRC/layouts" "$SRC/mods" "$SRC/themes" -newer "$stamp" -type f \
        ! -name gpui-kit.d.ts ! -name jsconfig.json ! -path '*/portraits/0*' -print -quit)" ]; then
      touch "$stamp"; copy; echo "$(date +%T) copied"
    fi
  done
fi
