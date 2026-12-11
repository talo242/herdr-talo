#!/bin/sh
# Claude Code statusLine wrapper: saves rate_limits for Herdr's usage bar, then runs cship.
# Writes only when the numbers change, or at most once a minute (to keep "updated" fresh).
in=$(cat)
dir="$HOME/.config/herdr-app/data/herdr-bots-claude-usage"
f="$dir/usage.json"
new=$(printf '%s' "$in" | jq -c '.rate_limits // empty | select(. != {})' 2>/dev/null)
if [ -n "$new" ]; then
  old=$(jq -c '.rate_limits' "$f" 2>/dev/null)
  if [ "$new" != "$old" ] || [ -z "$(find "$f" -mmin -1 2>/dev/null)" ]; then
    mkdir -p "$dir"
    tmp="$dir/.usage.$$"
    jq -nc --argjson r "$new" '{rate_limits: $r, updated_at: (now | floor)}' > "$tmp" && mv -f "$tmp" "$f"
  fi
fi
# Per-session context use, keyed by Herdr terminal (HC_TERMINAL_ID), for the pane header.
if [ -n "$HC_TERMINAL_ID" ]; then
  ctx=$(printf '%s' "$in" | jq -c '.context_window // empty
    | (.context_window_size // 200000) as $size
    | ((.current_usage // {}) | (.input_tokens // 0) + (.cache_creation_input_tokens // 0) + (.cache_read_input_tokens // 0)) as $used
    | {pct: ((.used_percentage // ($used * 100 / $size)) | floor), used: $used, size: $size}' 2>/dev/null)
  if [ -n "$ctx" ]; then
    cdir="$dir/context"
    cf="$cdir/$HC_TERMINAL_ID.json"
    sid=$(printf '%s' "$in" | jq -r '.session_id // ""' 2>/dev/null)
    newc=$(printf '%s' "$ctx" | jq -c --arg s "$sid" '. + {session: $s}')
    oldc=$(jq -c 'del(.updated_at)' "$cf" 2>/dev/null)
    if [ "$newc" != "$oldc" ]; then
      mkdir -p "$cdir"
      tmp="$cdir/.ctx.$$"
      printf '%s' "$newc" | jq -c '. + {updated_at: (now | floor)}' > "$tmp" && mv -f "$tmp" "$cf"
    fi
  fi
fi
if command -v cship >/dev/null 2>&1; then
  printf '%s' "$in" | cship
else
  # Plain fallback: model · folder · 5h / weekly usage.
  printf '%s' "$in" | jq -r '[
      .model.display_name,
      (.workspace.current_dir // .cwd | split("/") | last),
      (.rate_limits.five_hour.used_percentage | select(. != null) | "5h \(floor)%"),
      (.rate_limits.seven_day.used_percentage | select(. != null) | "wk \(floor)%")
    ] | map(select(. != null and . != "")) | join(" · ")' 2>/dev/null
fi
