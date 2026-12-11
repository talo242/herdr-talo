// Vim keys for a sidebar list holding the keyboard: j/k cursor, Enter opens, ctrl-w q / q hides the sidebar.
import { run } from "herdr";
import { isFolded, toggleFold } from "./fold.js";

const DIRS = { "ctrl-h": "left", "ctrl-j": "down", "ctrl-k": "up", "ctrl-l": "right" };
const WIN = { h: "left", j: "down", k: "up", l: "right" };

// Back to the panes (they sit right of the sidebar), then hide it.
export function closeSidebar() {
  run("pane.go", { direction: "right" });
  run("layout.hide", { id: "sidebar" });
}

// view: { items: [{ id, open }], cursor, pending, fold: [section id, header px] }. True when the key was used.
// Space opens the list's section while it's folded.
export function navKey(view, e, cx) {
  if (["shift", "control", "alt", "platform"].includes(e.key)) return false;
  const ch = e.key_char ?? e.key;
  if (view.pending) {
    view.pending = false;
    cx.notify();
    const k = e.keystroke?.startsWith("ctrl-") ? e.keystroke.slice(5) : ch;
    if (k === "q" || k === "c") closeSidebar();
    else if (WIN[k]) run(`herdr-bots-nav.${WIN[k]}`);
    return true;
  }
  if (e.keystroke === "ctrl-w") { view.pending = true; cx.notify(); return true; }
  if (DIRS[e.keystroke]) { run(`herdr-bots-nav.${DIRS[e.keystroke]}`); return true; }
  const m = e.modifiers ?? {};
  if (m.control || m.platform || m.alt) return false;
  if (e.key === "space" && view.fold && isFolded(...view.fold)) { toggleFold(...view.fold); return true; }
  const items = view.items ?? [];
  const i = Math.max(0, items.findIndex((x) => x.id === view.cursor));
  const go = (n) => { const it = items[Math.min(Math.max(n, 0), items.length - 1)]; if (it) view.cursor = it.id; cx.notify(); };
  if (ch === "j" || e.key === "down") go(i + 1);
  else if (ch === "k" || e.key === "up") go(i - 1);
  else if (ch === "g") go(0);
  else if (ch === "G") go(items.length - 1);
  else if (e.key === "enter" || ch === "o") items[i]?.open();
  else if (ch === "q") closeSidebar();
  else if (e.key === "escape") run("pane.go", { direction: "right" });
  else return false;
  return true;
}
