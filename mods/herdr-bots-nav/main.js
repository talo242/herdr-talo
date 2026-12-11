// Wrapping pane moves (ctrl-h/j/k/l, ctrl-w h/j/k/l) over one ring: sidebar lists, terminals, Changes/Files.
// Lives in a 0px block so it's always shown; keys reach it as "herdr-bots-nav.left" etc.
import { View, div } from "gpui-kit";
import { run, focused, panes, agents, hc, exec, home, shared, setShared, nextCommand, openOverlay, closeOverlay } from "herdr";

const OPP = { left: "right", right: "left", up: "down", down: "up" };
const LISTS = ["herdr-bots", "herdr-bots-spaces", "herdr-bots-agents", "herdr-bots-changes", "herdr-bots-files"];
// From a list the edges are known: [direction] -> moves to run; "far-*" walks to that end.
const FIXED = {
  // Sidebar lists top to bottom: bots, herdr-bots-spaces, herdr-bots-agents; up/down wrap around.
  "herdr-bots": { left: "far-right", right: "right", up: "far-down", down: "down" },
  "herdr-bots-spaces": { left: "far-right", right: "right", up: "up", down: "down" },
  "herdr-bots-agents": { left: "far-right", right: "right", up: "up", down: "far-up" },
  "herdr-bots-changes": { left: "left", right: "far-left", up: null, down: null },
  "herdr-bots-files": { left: "left", right: "far-left", up: null, down: null },
};

// nvim panes: ask that nvim over its socket (plugin/herdr-nav.lua) to move between splits.
// Not `hc keys`: it waits until the person stops typing, up to seconds.
const VIM = { left: "h", down: "j", up: "k", right: "l" };


// ctrl-tab / ctrl-shift-tab: cycle the last MAX focused agents, most recent first.
// Presses walk one snapshot while the recent-agents popup is open; it focuses the pick when ctrl is released.
const MAX = 5;

const far = (dir) => { for (let i = 0; i < 10; i++) run("pane.go", { direction: dir }); };

export default class Nav extends View {
  init(_p, cx) {
    this.mru = [];
    try { this.mru = JSON.parse(localStorage.getItem("mru") ?? "[]"); } catch {}
    this.cycle = null; // { list, i, at }
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // The ctrl-w popup names the list it was opened over; wait for the keyboard to return there.
        const from = shared("nav.from");
        if (from) { setShared("nav.from", null); await cx.sleep(80); }
        if (OPP[c]) await this.go(c, cx, from);
        else if (c === "recent_next" || c === "recent_prev") this.recent(c === "recent_next" ? 1 : -1);
        else if (c === "close") this.close(from);
        else if (c === "grep") openOverlay({ mod: "herdr-bots-telescope", kind: "popup", at: "top", offset: 60, width: 0.8, height: 0.75, props: { source: "grep" } });
        else if (c === "goto") { await cx.sleep(80); this.goto(shared("nav.goto")); }
        else if (c === "new_chat") this.newChat();
        else if (c === "new_tab") this.newTab();
      }
    });
  }

  // Into a sidebar list or the right panel: walk to that edge, then pick the list.
  goto(kind) {
    if (kind === "changes" || kind === "files") return far("right");
    far("left");
    if (kind === "bots") return far("up");
    far("down");
    if (kind === "spaces") run("pane.go", { direction: "up" });
  }

  // A new tab; in a bot's space it runs the bot's agent in the bot's folder (published by mods/herdr-bots).
  newChat() {
    const space = focused()?.space;
    const bot = space ? shared("bots.chat")?.[space] : null;
    if (bot) run("tab.new", { space, folder: bot.folder, argv: bot.argv });
    else run("tab.new");
  }

  // cmd-t: a shell tab; in a bot's space it starts in the bot's folder, not the focused pane's.
  newTab() {
    const space = focused()?.space;
    const bot = space ? shared("bots.chat")?.[space] : null;
    if (bot) run("tab.new", { space, folder: bot.folder });
    else run("tab.new");
  }

  // ctrl-w q over a list: back to the panes, then hide the sidebar or the right panel.
  close(list) {
    const side = list === "herdr-bots" || list === "herdr-bots-spaces" || list === "herdr-bots-agents";
    run("pane.go", { direction: side ? "right" : "left" });
    run("layout.hide", { id: side ? "sidebar" : "panel" });
  }

  // true when nvim moved (or kept the key); false at its edge, or when it can't be reached.
  async nvim(terminal, dir) {
    this.pids ??= new Map();
    for (let tries = 0; tries < 2; tries++) {
      let pid = this.pids.get(terminal);
      if (!pid) {
        const r = await hc(["get", terminal, "--json"]).catch(() => null);
        try { pid = JSON.parse(r.stdout).foreground?.pid; } catch {}
        if (!pid) return false;
        this.pids.set(terminal, pid);
      }
      const r = await exec("nvim", ["--clean", "--headless", "--server", `${home()}/.local/state/herdr-nvim/${pid}.sock`, "--remote-expr", `v:lua.HerdrNavMove('${VIM[dir]}')`]).catch(() => null);
      if (r?.code === 0 && /^[01]$/.test(r.stdout.trim())) return r.stdout.trim() === "1";
      this.pids.delete(terminal); // stale pid (nvim restarted): look it up once more
    }
    return false;
  }

  async go(dir, cx, from) {
    const list = from ?? LISTS.find((m) => shared(`kbd.${m}`));
    if (list) {
      const m = FIXED[list][dir];
      if (m?.startsWith("far-")) far(m.slice(4));
      else if (m) run("pane.go", { direction: m });
      return;
    }
    // From a terminal: try the move; focus settles a moment later. Lists stamp "kbd.at" when entered.
    const pane = focused()?.pane, at = shared("kbd.at");
    const p = pane ? panes().find((x) => x.pane === pane) : null;
    if (p?.program?.key === "nvim" && p.terminal && await this.nvim(p.terminal, dir)) return;
    if (p?.zoomed) return; // zoomed: stay put
    run("pane.go", { direction: dir });
    await cx.sleep(60);
    if (focused()?.pane === pane && shared("kbd.at") === at) far(OPP[dir]);
  }

  // Called from render: move the focused agent to the front (not while cycling), drop gone ones.
  track() {
    if (this.cycle) return;
    const live = new Set(agents().map((a) => a.address));
    const t = focused()?.terminal;
    const next = [...(live.has(t) ? [t] : []), ...this.mru.filter((a) => a !== t && live.has(a))].slice(0, MAX);
    if (next.join() === this.mru.join()) return;
    this.mru = next;
    try { localStorage.setItem("mru", JSON.stringify(next)); } catch {}
  }

  recent(step) {
    // The popup ends a cycle by clearing "nav.recent" (ctrl released, Esc, click).
    if (!this.cycle || !shared("nav.recent")) {
      this.cycle = null;
      this.track();
      if (this.mru.length < 2) return;
      // Unread = done when the cycle starts; snapshot before the pick marks it seen.
      const unread = agents().filter((a) => a.status === "done").map((a) => a.address);
      this.cycle = { list: this.mru.slice(), unread, i: 0 };
    }
    const c = this.cycle, n = c.list.length;
    c.i = (c.i + step + n) % n;
    setShared("nav.recent", { list: c.list, unread: c.unread, i: c.i });
    // key: opening again replaces any window left over (e.g. from before a reload).
    c.popup ??= openOverlay({ mod: "herdr-bots-recent-agents", kind: "window", key: "herdr-bots-recent-agents" });
  }

  render() {
    if (this.cycle && !shared("nav.recent")) this.cycle = null; // the popup finished it
    this.track();
    return div().size_full();
  }
}
