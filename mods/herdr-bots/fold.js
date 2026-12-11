// Fold a sidebar section down to its header (click its title), and back. Opening one folds the others.
// Folded = its layout block is no taller than the header; the size it had is kept in
// shared "fold" so unfolding restores it. Copied as-is into bots, herdr-bots-spaces and herdr-bots-agents.
import { svg } from "gpui-kit";
import { layout, run, shared, setShared } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}

export function isFolded(id, header) {
  const px = find(layout(), id)?.size?.px;
  return px != null && px <= header + 1;
}

// The sidebar sections and their header heights: an accordion, opening one folds the rest.
const SECTIONS = { bots: 31, spaces: 31, agents: 42 };

export function toggleFold(id, header) {
  const saved = { ...(shared("fold") ?? {}) };
  if (isFolded(id, header)) {
    for (const [other, h] of Object.entries(SECTIONS)) {
      if (other === id || isFolded(other, h)) continue;
      const size = find(layout(), other)?.size ?? {};
      saved[other] = size.px ? { px: size.px } : { weight: size.weight ?? 1 };
      run("layout.resize", { id: other, px: h });
    }
    run("layout.resize", { id, weight: 1 });
    delete saved[id];
  } else {
    const size = find(layout(), id)?.size ?? {};
    saved[id] = size.px ? { px: size.px } : { weight: size.weight ?? 1 };
    run("layout.resize", { id, px: header });
  }
  setShared("fold", saved);
}

export const chevron = (folded, t) =>
  svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim);
