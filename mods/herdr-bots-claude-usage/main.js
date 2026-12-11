// The detail popup opened from the status bar's usage item.
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, settings } from "herdr";
import { follow, read, duration, ago, stale, barColor, WINDOWS } from "./usage.js";

export default class ClaudeUsage extends View {
  init(_props, cx) {
    this.usage = null;
    this.track = 0;
    follow(this, cx);
  }

  row(t, w) {
    const r = read(this.usage, w.key);
    if (!r) return null;
    const fill = Math.round((this.track * Math.min(r.pct, 100)) / 100);
    return v_flex().gap(7)
      .child(h_flex().items_center().gap(4)
        .child(div().font_semibold().text_color(t.foreground).child(w.long))
        .child(div().text_color(t.muted).child(r.resetsIn ? `· resets in ${duration(r.resetsIn)}` : "· reset"))
        .child(div().flex_1())
        .child(div().font_semibold().text_color(t.foreground).child(`${r.pct}%`)))
      .child(div().id(`track-${w.key}`).h(6).w_full().rounded(3).bg(t.border)
        .on_size_change((s, cx) => {
          const px = s.width / (settings().zoom ?? 1);
          if (Math.abs(px - this.track) > 1) { this.track = px; cx.notify(); }
        })
        .child(div().h_full().w(fill).rounded(3).bg(barColor(t, r.pct))));
  }

  render() {
    const t = theme();
    const u = this.usage;
    const rows = WINDOWS.map((w) => this.row(t, w)).filter(Boolean);
    return v_flex().size_full().p(14).gap(12).text_size(13)
      .child(h_flex().items_center().gap(8)
        .child(image("icons/claude.svg").w(16).h(16).flex_none())
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child("Claude"))
        .child(div().flex_1())
        .when(Boolean(u), (el) => el.child(div().text_size(12).text_color(stale(u) ? t.ansi3 : t.dim).child(`Updated ${ago(u)}`))))
      .child(rows.length
        ? v_flex().gap(14).p(12).rounded(8).border(1).border_color(t.border).bg(t.surface).children(rows)
        : div().text_color(t.muted).child("No usage yet. It shows up once a Claude Code session draws its status line."))
      .when(Boolean(u) && stale(u), (el) => el.child(div().text_size(11.5).text_color(t.dim)
        .child("Numbers refresh while a Claude Code session is running.")));
  }
}
