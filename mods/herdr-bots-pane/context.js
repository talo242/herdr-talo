// Claude Code context use for one terminal, saved by mods/herdr-bots-claude-usage/tap.sh
// (data/herdr-bots-claude-usage/context/<terminal>.json) each time the session draws its status line.
import { readTextFile, watchFolder, appHome, checking } from "herdr";

const dir = () => `${appHome()}/data/herdr-bots-claude-usage/context`;

async function load(terminal) {
  if (!terminal || terminal.includes("/")) return null; // remote terminals write on their own machine
  try {
    const text = await readTextFile(`${dir()}/${terminal}.json`);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

// Keeps view.context current for the terminal returned by term(). Reloads on folder changes,
// and every 30 s as a fallback (the folder may not exist yet).
export function followContext(view, term, cx) {
  view.context = null;
  if (checking()) return;
  const reload = async (cx) => {
    const c = await load(term());
    if (JSON.stringify(c) !== JSON.stringify(view.context)) { view.context = c; cx.notify(); }
  };
  cx.spawn(async (cx) => {
    await reload(cx);
    for (;;) {
      try { await watchFolder(dir()); } catch { return; }
      await reload(cx);
    }
  });
  cx.timer.every(30_000, (cx) => cx.spawn(async (cx) => reload(cx)));
}

export function contextColor(t, pct) {
  return pct > 50 ? t.ansi1 : pct > 25 ? t.ansi3 : t.muted;
}

export function tokens(n) {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n ?? 0);
}
