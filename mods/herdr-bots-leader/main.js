// Neovim-style leader: cmd-k opens this popup, the next key runs a command or opens a group.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, focused, panes, theme, setShared } from "herdr";

const GROUPS = [
  ["Tabs / spaces", [
    ["t", "new tab"],
    ["n p", "next / prev tab"],
    ["1-9", "go to tab"],
    ["q", "close tab"],
    ["r R", "rename tab / space"],
    ["N P", "next / prev space"],
  ]],
  ["Groups", [
    ["g", "git…"],
    ["w", "worktree…"],
    ["f", "find / files…"],
  ]],
  ["Misc", [
    ["a", "agents list (focus)"],
    ["s", "spaces list (focus)"],
    [":", "palette"],
    ["b", "toggle sidebar"],
    ["e", "sidebar (focus)"],
  ]],
];

const ACTIONS = {
  t: ["tab.new", {}], n: ["tab.next", {}], p: ["tab.prev", {}], q: ["tab.close", {}],
  r: ["tab.rename", {}], R: ["space.rename", {}],
  N: ["space.next", {}], P: ["space.prev", {}],
  ":": ["app.palette", {}],
  b: ["layout.toggle", { id: "sidebar" }],
};
for (let i = 1; i <= 9; i++) ACTIONS[String(i)] = ["tab.select", { index: i }];

// The built-in worktree dialog, as the space menu opens it.
const SIZE = { open: { width: 560, height: 480 }, new: { width: 460, height: 280 }, remove: { width: 440, height: 260 } };
const worktree = (action) => () => openOverlay({
  mod: "worktree", kind: "dialog", ...SIZE[action],
  props: { space: focused()?.space, folder: panes().find((p) => p.focused)?.cwd, action },
});

const telescope = (source) => () => openOverlay({ mod: "herdr-bots-telescope", kind: "popup", at: "top", offset: 60, width: 0.8, height: 0.75, props: { source } });

// Show the right panel on Files; herdr-bots-files moves the keyboard into it once it's on screen.
function files() {
  run("layout.show", { id: "panel" });
  run("layout.select", { stack: "panel-body", child: "files" });
}

// Show the right panel on Changes; herdr-bots-changes moves the keyboard into it once it's on screen.
function changes() {
  run("layout.show", { id: "panel" });
  run("layout.select", { stack: "panel-body", child: "changes" });
}

// Second-level keys, like which-key groups: cmd-k g c, cmd-k w o.
const SUBS = {
  g: { title: "Git", rows: [["c", "changes panel"]], keys: { c: changes } },
  f: {
    title: "Find",
    rows: [["f", "files (telescope)"], ["g", "live grep (telescope)"], ["a", "agents (telescope)"], ["s", "spaces & tabs (telescope)"], ["e", "files panel"], ["p", "old picker"]],
    keys: { f: telescope("files"), g: telescope("grep"), a: telescope("agents"), s: telescope("spaces"), e: files, p: () => run("mod.open", { name: "picker" }) },
  },
  w: {
    title: "Worktree",
    rows: [["o", "open worktree…"], ["n", "new worktree…"], ["d", "remove worktree…"]],
    keys: { o: worktree("open"), n: worktree("new"), d: worktree("remove") },
  },
};

export default class Leader extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(50, () => this.handle.focus());
  }

  fire(key, cx) {
    if (this.sub) {
      if (key === "backspace") { this.sub = null; return cx.notify(); }
      const f = SUBS[this.sub].keys[key];
      closeOverlay(props().overlay);
      return f?.();
    }
    if (SUBS[key]) { this.sub = key; return cx.notify(); }
    closeOverlay(props().overlay);
    if (key === "a" || key === "s" || key === "e") {
      // Like nvim-tree's <leader>e. herdr-bots-agents moves the keyboard in once the sidebar is on screen.
      run("layout.show", { id: "sidebar" });
      if (key === "a") run("layout.show", { id: "agents" });
      if (key === "s") run("layout.show", { id: "spaces" });
      setShared("sidebar.grab", { target: { a: "agents", s: "spaces" }[key] ?? "any", at: Date.now() });
      return;
    }
    const a = ACTIONS[key];
    if (a) run(a[0], a[1]);
  }

  render(cx) {
    const t = theme();
    const row = ([k, label]) =>
      h_flex().gap(10).child(div().w(52).text_color(t.accent).font_semibold().child(k)).child(div().text_color(t.muted).child(label));
    return v_flex()
      .id("leader")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt) {
          if (e.keystroke === "cmd-k") closeOverlay(props().overlay);
        } else if (e.key === "escape") closeOverlay(props().overlay);
        else if (["shift", "control", "alt", "platform"].includes(e.key)) return;
        else this.fire(e.key === "backspace" ? "backspace" : e.key_char ?? e.key, cx);
        cx.stop_propagation();
      })
      .size_full().p(16).gap(10).bg(t.popover).text_size(13)
      .child(h_flex().justify_between()
        .child(div().text_size(14).font_semibold().text_color(t.foreground).child(this.sub ? `Leader › ${SUBS[this.sub].title}` : "Leader"))
        .child(div().text_size(11).text_color(t.dim).child(this.sub ? "Backspace back · Esc cancel" : "Esc to cancel")))
      .child(h_flex().gap(20).items_start().children((this.sub ? [[SUBS[this.sub].title, SUBS[this.sub].rows]] : GROUPS).map(([title, rows]) =>
        v_flex().gap(4)
          .child(div().text_size(11).text_color(t.dim).child(title))
          .children(rows.map(row)))));
  }

}
