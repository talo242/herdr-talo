// The ctrl-tab switcher: the recent agents nav is cycling through, the selected one highlighted.
// nav opens it as a window and drives it through shared("nav.recent") = { list, i }.
// It holds the keyboard so it hears ctrl being released: then it focuses the pick and ends the cycle.
// Esc cancels; a click picks that row; any key pressed without ctrl also picks (a missed release).
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, shared, setShared, theme, props, run, closeOverlay } from "herdr";

const LABEL = { working: "Working", blocked: "Needs you", done: "Done", idle: "Idle" };

function icon(p, color) {
  if (!p?.icon) return div().size(16).flex_none();
  return p.tint ? svg(p.icon).size(16).flex_none().text_color(color) : image(p.icon).w(16).h(16).flex_none();
}

function status(t, s) {
  const color = t[s] ?? t.dim;
  const mark = s === "working"
    ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(color).spin(900)
    : s === "idle"
      ? div().size(7).mx(2).flex_none().rounded(4).border(1.5).border_color(color)
      : div().size(7).mx(2).flex_none().rounded(4).bg(color);
  return h_flex().gap(6).flex_none().items_center().text_size(11.5).text_color(color)
    .child(mark).child(LABEL[s] ?? s ?? "");
}

export default class RecentAgents extends View {
  init(_p, cx) {
    this.h = cx.focus_handle();
    this.h.focus();
    cx.timer.after(60, () => this.h.focus()); // focus settles after the window opens
  }

  // addr: the agent to focus, or null to cancel.
  finish(addr) {
    if (this.done) return;
    this.done = true;
    if (addr) run("agent.focus", { terminal: addr });
    setShared("nav.recent", null);
    const id = props()?.overlay;
    if (id) closeOverlay(id);
  }

  render() {
    const t = theme();
    const st = shared("nav.recent");
    const by = new Map(agents().map((a) => [a.address, a]));
    const unread = new Set(st?.unread ?? []);
    const rows = (st?.list ?? []).map((addr) => by.get(addr)).filter(Boolean);
    // Nothing to show (cycle over, or a window nav lost track of): close instead of drawing an empty frame.
    if (!rows.length) {
      const id = props()?.overlay;
      if (!this.closing && id) { this.closing = true; closeOverlay(id); }
      return div();
    }
    const pick = st.list[st.i];
    return v_flex().id("root").w(380).p(6).gap(2).text_size(13)
      .track_focus(this.h)
      .on_modifiers_changed((e) => { if (!e.modifiers.control) this.finish(pick); })
      .on_key_down((e, cx) => {
        if (e.key === "escape") this.finish(null);
        else if (!e.modifiers.control) this.finish(pick);
        else return; // ctrl-tab etc.: let the global keys reach nav
        cx.stop_propagation();
      })
      .children(
      rows.map((a) => {
        const sel = a.address === st.list[st.i];
        const where = [a.space_name, a.tab_name || `${a.tab_index + 1}`].filter(Boolean).join(" · ");
        return h_flex().id(`r-${a.address}`).gap(10).px(10).py(7).rounded(6).items_center()
          .on_click(() => this.finish(a.address))
          .when(sel, (el) => el.bg(t.selected))
          // Unread (finished while you weren't looking): a green dot, kept for the whole cycle.
          .child(div().size(8).flex_none().rounded(4).when(unread.has(a.address), (el) => el.bg(t.done)))
          .child(icon(a.program, sel ? t.foreground : t.muted))
          .child(v_flex().flex_1().min_w(0)
            .child(div().truncate().text_color(sel ? t.foreground : t.muted).child(a.title || a.program?.name || a.address))
            .child(div().truncate().text_size(11.5).text_color(t.dim).child(where)))
          .child(status(t, a.status));
      }));
  }
}
