// Neovim ctrl-w: ctrl-w opens this popup, the next key runs a window command.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, theme, shared, setShared } from "herdr";
import { ring } from "./ring.js";

const GROUPS = [
  ["Move", [
    ["h j k l", "focus ←↓↑→ (wraps)"],
    ["H J K L", "swap ←↓↑→"],
  ]],
  ["Window", [
    ["v s", "split right / down"],
    ["q c", "close pane"],
    ["o", "zoom (only)"],
    ["1-9", "go to window n"],
    [":", "palette"],
  ]],
];

const ACTIONS = {
  h: ["pane.go", { direction: "left" }], j: ["pane.go", { direction: "down" }],
  k: ["pane.go", { direction: "up" }], l: ["pane.go", { direction: "right" }],
  H: ["pane.swap", { direction: "left" }], J: ["pane.swap", { direction: "down" }],
  K: ["pane.swap", { direction: "up" }], L: ["pane.swap", { direction: "right" }],
  v: ["pane.split", { direction: "right" }], s: ["pane.split", { direction: "down" }],
  q: ["pane.close", {}], c: ["pane.close", {}], o: ["pane.zoom", {}],
  ":": ["app.palette", {}],
};

export default class Window extends View {
  init(_props, cx) {
    // Opened over a sidebar list or the right panel? Their flags still say so for a moment.
    this.from = ["herdr-bots", "herdr-bots-spaces", "herdr-bots-agents", "herdr-bots-changes", "herdr-bots-files"].find((m) => shared(`kbd.${m}`));
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(50, () => this.handle.focus());
  }

  fire(key, cx) {
    const dir = { h: "left", j: "down", k: "up", l: "right" }[key];
    closeOverlay(props().overlay);
    // ctrl-w <n>: the window numbered n in the badges (nvim's <n> ctrl-w w).
    if (/^[1-9]$/.test(key)) {
      const target = ring()[Number(key) - 1];
      if (target?.kind === "pane") run("pane.focus", { pane: target.pane });
      else if (target) { setShared("nav.goto", target.kind); run("herdr-bots-nav.goto"); }
      return;
    }
    if (this.from) {
      // Over a list only moves and close make sense; nav acts once the list has the keyboard back.
      const c = dir ?? (key === "q" || key === "c" ? "close" : null);
      if (c) { setShared("nav.from", this.from); run(`herdr-bots-nav.${c}`); }
      return;
    }
    if (dir) return run(`herdr-bots-nav.${dir}`);
    const a = ACTIONS[key];
    if (a) run(a[0], a[1]);
  }

  render(cx) {
    const t = theme();
    const row = ([k, label]) =>
      h_flex().gap(10).child(div().w(52).text_color(t.accent).font_semibold().child(k)).child(div().text_color(t.muted).child(label));
    return v_flex()
      .id("window")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        if (["shift", "control", "alt", "platform"].includes(e.key)) return;
        if (e.key === "escape" || e.keystroke === "ctrl-w") closeOverlay(props().overlay);
        // ctrl-w ctrl-v works like ctrl-w v, as in nvim
        else if (m.control && !m.platform && !m.alt && !m.shift) this.fire(e.key, cx);
        else if (m.control || m.platform || m.alt) closeOverlay(props().overlay);
        else this.fire(e.key_char ?? e.key, cx);
        cx.stop_propagation();
      })
      .size_full().p(16).gap(10).bg(t.popover).text_size(13)
      .child(h_flex().justify_between()
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("ctrl-w"))
        .child(div().text_size(11).text_color(t.dim).child("Esc to cancel")))
      .child(h_flex().gap(20).items_start().children(GROUPS.map(([title, rows]) =>
        v_flex().gap(4)
          .child(div().text_size(11).text_color(t.dim).child(title))
          .children(rows.map(row)))));
  }
}
