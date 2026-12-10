// Window numbers in screen order, like nvim's (nvim-tree counts too): sidebar lists, this tab's panes, right panel.
import { layout, panes, focused } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

export function ring(tab = focused()?.tab) {
  const l = layout(), hidden = (id) => { const n = find(l, id); return !n || Boolean(n.hidden); };
  const out = [];
  if (!hidden("sidebar")) {
    if (!hidden("bots")) out.push({ kind: "bots" });
    if (!hidden("spaces")) out.push({ kind: "spaces" });
    if (!hidden("agents")) out.push({ kind: "agents" });
  }
  for (const p of panes()) if (p.tab === tab) out.push({ kind: "pane", pane: p.pane });
  if (!hidden("panel")) out.push({ kind: find(l, "panel-body")?.active === "changes" ? "changes" : "files" });
  return out;
}

// 1-based number of the matching entry, 0 when not shown.
export const numberOf = (match, tab) => ring(tab).findIndex(match) + 1;
