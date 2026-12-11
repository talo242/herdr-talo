import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, openOverlay } from "herdr";
import { follow, read, duration, stale, barColor } from "./usage.js";

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    this.usage = null;
    follow(this, cx);
  }

  // Claude plan usage: icon, 5h mini bar, "11% 2h 26m · 12% 3d 4h". Click: details.
  usageItem(t) {
    const five = read(this.usage, "five_hour"), week = read(this.usage, "seven_day");
    if (!five && !week) return null;
    const old = stale(this.usage);
    const part = (r, label) => r && h_flex().gap(4).items_center()
      .child(div().text_color(old ? t.dim : t.foreground).child(`${r.pct}%`))
      .child(div().text_color(t.dim).child(r.resetsIn ? duration(r.resetsIn) : label));
    const lead = five ?? week;
    return h_flex().id("claude-usage").gap(7).items_center().px(6).rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => openOverlay({ mod: "herdr-bots-claude-usage", kind: "popup", at: "pointer", width: 340, height: old ? 210 : 186 }))
      .child(image("icons/claude.svg").w(13).h(13).flex_none().opacity(old ? 0.5 : 1))
      .child(div().w(36).h(4).rounded(2).bg(t.border)
        .child(div().h_full().w(Math.round((36 * Math.min(lead.pct, 100)) / 100)).rounded(2).bg(old ? t.dim : barColor(t, lead.pct))))
      .when(Boolean(five), (el) => el.child(part(five, "5h")))
      .when(Boolean(five && week), (el) => el.child(div().text_color(t.dim).child("·")))
      .when(Boolean(week), (el) => el.child(part(week, "wk")));
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  render() {
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const usage = this.usageItem(t);
    const needs = list.filter(a => a.status === "blocked").length;
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().bg(t.chrome).border_t(1).border_color(t.border).text_size(11.8).text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))))
      .child(div().flex_1())
      .when(Boolean(usage), (el) => el.child(usage))
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
