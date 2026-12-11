// Copy of mods/herdr-bots-claude-usage/usage.js (mods can't import across folders); keep them in sync.
// Claude plan usage, as saved by tap.sh from Claude Code's statusLine JSON.
import { readTextFile, watchFolder, appHome, window } from "herdr";

export const dir = () => `${appHome()}/data/herdr-bots-claude-usage`;
export const STALE_S = 30 * 60;

export const WINDOWS = [
  { key: "five_hour", short: "5h", long: "5h" },
  { key: "seven_day", short: "wk", long: "Weekly" },
];

export async function load() {
  try {
    const text = await readTextFile(`${dir()}/usage.json`);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// Keeps view.usage current: reloads on file changes, and once a minute (so the
// countdowns move, and data still arrives if the folder appeared later). Paused while hidden.
export function follow(view, cx) {
  const reload = async (cx) => { view.usage = await load(); cx.notify(); };
  cx.spawn(async (cx) => {
    await reload(cx);
    for (;;) {
      // The folder may not exist yet (no Claude session since install): the minute tick covers it.
      try { await watchFolder(dir()); } catch { return; }
      await reload(cx);
    }
  });
  cx.timer.every(60_000, (cx) => {
    if (window()?.visible !== false) cx.spawn(async (cx) => reload(cx));
  });
}

// {pct, resetsIn} for one window; a window whose reset has passed counts as 0%.
export function read(usage, key, now = Date.now() / 1000) {
  const w = usage?.rate_limits?.[key];
  if (!w || w.used_percentage == null) return null;
  const left = (w.resets_at ?? 0) - now;
  return left <= 0 ? { pct: 0, resetsIn: null } : { pct: Math.round(w.used_percentage), resetsIn: left };
}

export function duration(s) {
  if (s == null) return "";
  const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d > 0) return `${d}d ${h % 24}h`;
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${Math.max(m, 1)}m`;
}

export function ago(usage, now = Date.now() / 1000) {
  const s = now - (usage?.updated_at ?? 0);
  return s < 90 ? "just now" : `${duration(s)} ago`;
}

export const stale = (usage, now = Date.now() / 1000) => now - (usage?.updated_at ?? 0) > STALE_S;

export const barColor = (t, pct) => (pct >= 90 ? t.blocked : pct >= 70 ? t.ansi3 : t.working ?? t.accent);
