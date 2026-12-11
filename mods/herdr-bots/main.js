// Bots: permanent, pictured spaces defined in ~/.config/herdr-app/bots.json.
// Each bot is linked to a live space (shared "bots.spaces"); without one it's asleep
// and a click wakes it (a new space running its agent in its folder). Its chats are
// the space's tabs. A bot with "schedule" (cron, local time) and "task" gets a new chat
// running that task each time it comes due, in the background. Right-click for its menu. The same mod draws that menu as a popup
// (props.menu); the menu hands slow work back to the list through shared "bots.do".

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, agents, machines, run, openOverlay, closeOverlay, theme, shared, setShared, nextCommand, layout, props, pickFolder, exec, home, appHome, readTextFile, checking, notify } from "herdr";
import { navKey } from "./nav.js";
import { numberOf } from "./ring.js";
import { isFolded, toggleFold, chevron } from "./fold.js";
import { botFolder, botStatus, resolveSpace, isDefaultFolder, ago, hiddenSpaces, faceFor, portraitPath, parseFaceIndex, lastDue, nextDue } from "./lib.js";
import { readBots, links, wake, newChat, link, setField, addNew, remove, runScheduled, knownHome, folderMissing, moveToMachine } from "./actions.js";

const MARK = ["#22a99a", "#e3814f", "#5b8def", "#8b7cf6", "#3fae6a", "#d9649a"];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}
// " · next Mon 09:00" (today: just the time), or "" with no schedule.
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function nextLabel(ms) {
  if (!ms) return "";
  const d = new Date(ms), hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return ` · next ${d.toDateString() === new Date().toDateString() ? "" : DAYS[d.getDay()] + " "}${hm}`;
}
// Chats marked unread by hand ({ [tab id]: { wasShown } }). Herdr can't un-see an agent,
// so this list shows the chat as done until you open it again or its agent starts working.
const unread = () => shared("chats.unread") ?? {};
function setUnread(tab, on, shown = false) {
  const u = { ...unread() };
  if (on) u[tab] = { wasShown: shown };
  else delete u[tab];
  setShared("chats.unread", u);
}
// Drops marks that have run their course: the chat was opened (after being away),
// an agent in it is working or blocked, or the tab is gone.
function settleUnread(sp, ag) {
  const u = unread();
  let next = null;
  const tabs = new Map(sp.flatMap((s) => s.tabs.map((t) => [t.id, s.active && t.active])));
  for (const [id, m] of Object.entries(u)) {
    const shown = tabs.get(id);
    if (shown === undefined && sp.length) { (next ??= { ...u }); delete next[id]; continue; }
    if (ag.some((a) => a.tab === id && (a.status === "working" || a.status === "blocked"))) { (next ??= { ...u }); delete next[id]; continue; }
    if (shown && !m.wasShown) { (next ??= { ...u }); delete next[id]; }
    else if (!shown && m.wasShown) (next ??= { ...u })[id] = { wasShown: false };
  }
  if (next) setShared("chats.unread", next);
}
// Agents as this list shows them: an idle agent in an unread chat counts as done.
function seenAgents() {
  const u = unread();
  return agents().map((a) => (u[a.tab] && a.status === "idle" ? { ...a, status: "done" } : a));
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

export default class Bots extends View {
  init(_props, cx) {
    this.fold = ["bots", 31];
    this.bots = [];
    this.errors = [];
    this.handle = cx.focus_handle();
    this.load(cx);
    if (props()?.mode === "add") {
      this.input = InputState.new({ value: "" });
      this.input.on("submit", () => this.submitAdd());
      this.input.focus();
      cx.timer.after(300, () => this.input.focus());
      return;
    }
    if (props()?.menu) { this.handle.focus(); return; }
    // "/" filter, as in vim: typing narrows the list; Enter goes back to j/k over the matches,
    // Esc clears it.
    this.query = "";
    this.searching = false;
    this.search = InputState.new({ placeholder: "Filter bots and chats" });
    this.search.on("change", (_e, cx) => {
      // The "/" that opened the filter can land in it: drop it.
      if (this.fresh && this.search.value() === "/") { this.fresh = false; this.search.set_value(""); return; }
      this.fresh = false;
      this.query = this.search.value();
      cx.notify();
    });
    this.search.on("submit", (_e, cx) => this.endSearch(false, cx));
    this.search.on("blur", (_e, cx) => { this.searching = false; cx.notify(); });
    this.lastDo = shared("bots.do")?.n ?? null;
    // bots.json is edited by hand or by agents: look for changes every 2s (one small read).
    cx.timer.every(2000, (cx) => {
      cx.spawn(async (cx) => {
        const r = await readBots();
        if (r.text !== this.text) { this.apply(r); await this.checkFolders(); cx.notify(); }
      });
    });
    // Scheduled runs: twice a minute, start any bot whose schedule came due since its last run.
    // A run missed while Herdr was closed fires once on the next check (only the latest).
    this.checked = {};
    cx.timer.every(30000, (cx) => this.tick(cx));
    cx.timer.after(3000, (cx) => this.tick(cx));
    // Tell nav whether this list holds the keyboard (as herdr-bots-spaces does).
    cx.timer.every(50, () => {
      const f = this.handle.is_focused();
      if (f !== this.kb) { this.kb = f; setShared("kbd.herdr-bots", f); }
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") {
          setShared("kbd.at", Date.now());
          this.pending = false;
          this.handle.focus();
          if (!this.items?.some((x) => x.id === this.cursor)) this.cursor = this.items?.[0]?.id;
        } else if (c === "chat") {
          // New chat for the bot under the cursor (wakes it when asleep).
          const it = this.items?.find((x) => x.id === this.cursor) ?? this.items?.[0];
          if (it) setShared("bots.do", { op: "chat", bot: it.bot.id, n: Date.now() });
        } else if (c === "ctrlw") {
          if (this.handle.is_focused()) this.pending = true;
          else run("mod.open", { name: "herdr-bots-window" });
        }
        cx.notify();
      }
    });
  }

  load(cx) {
    this.rev = shared("bots.rev") ?? null;
    cx.spawn(async (cx) => {
      this.apply(await readBots());
      cx.notify();
      await this.checkFolders();
      cx.notify();
    });
  }

  // Last runs live in shared "bots.runs" ({ botId: ms }), kept across restarts. A bot seen for
  // the first time with a schedule starts counting from now (no run for times before it).
  tick(cx) {
    if (checking()) return;
    try { this.tickNow(cx); } catch (e) { notify({ title: "Bots: schedule check failed", body: String(e?.stack ?? e), level: "error" }); }
  }

  tickNow(cx) {
    const now = Date.now(), runs = { ...(shared("bots.runs") ?? {}) };
    let changed = false;
    const due = [];
    for (const bot of this.bots) {
      if (!bot.cron) continue;
      if (runs[bot.id] == null) { runs[bot.id] = now; changed = true; continue; }
      const from = Math.max(runs[bot.id], this.checked[bot.id] ?? 0);
      const at = lastDue(bot.cron, from, now);
      this.checked[bot.id] = now;
      if (at == null) continue;
      runs[bot.id] = now; changed = true;
      due.push(bot);
    }
    this.next = Object.fromEntries(this.bots.filter((b) => b.cron).map((b) => [b.id, nextDue(b.cron, now)]));
    if (changed) setShared("bots.runs", runs);
    cx.notify();
    for (const bot of due) cx.spawn(async (cx) => runScheduled(bot, resolveSpace(bot.id, links(), spaces()), cx));
  }

  apply(r) {
    this.text = r.text;
    this.bots = r.bots;
    this.errors = r.errors;
  }

  // Which faces each Pokémon has, from the bundled portraits/index.json (read once).
  fetchFaces(cx) {
    if (this.faces) return;
    this.faces = {};
    cx.spawn(async (cx) => {
      this.faces = parseFaceIndex(await readTextFile(`${appHome()}/mods/herdr-bots/portraits/index.json`).catch(() => null));
      cx.notify();
    });
  }

  // Explicit folders that don't exist, on each bot's machine (default homes are created on
  // wake; an unreachable machine counts as not missing). Also learns remote homes for publish.
  async checkFolders() {
    const missing = new Set();
    for (const b of this.bots) {
      if (isDefaultFolder(b) && !b.machine) continue;
      const gone = await folderMissing(b);
      if (gone && !isDefaultFolder(b)) missing.add(b.id);
    }
    this.missing = missing;
  }

  // Leave the filter: keep it (Enter) or clear it (Esc), and hand the keyboard back to the list.
  endSearch(clear, cx) {
    this.searching = false;
    if (clear) { this.query = ""; this.search.set_value(""); }
    this.handle.focus();
    this.cursor = this.visibleFirst;
    cx.notify();
  }

  // Rows whose bot name or chat label contains the query (case ignored). A bot that matches
  // keeps all its chats; otherwise only its matching chats show.
  filter(rows, ag) {
    const q = this.query?.trim().toLowerCase();
    if (!q) return rows;
    const hit = (s) => s.toLowerCase().includes(q);
    return rows.flatMap((r) => {
      if (hit(r.bot.name)) return [r];
      const chats = r.chats.filter((c) => hit(this.chatLabel(c, ag)));
      return chats.length ? [{ ...r, chats }] : [];
    });
  }

  chatLabel(tab, ag) {
    return tab.named ? tab.name : (ag.find((a) => a.tab === tab.id)?.title || `Chat ${tab.index}`);
  }

  // The list is going away: it no longer holds the keyboard (nav reads this flag).
  async close() {
    setShared("kbd.herdr-bots", false);
  }

  // Work the menu asked for, run here where it can outlive the popup.
  // From the + dialog: hand the name to the list, which writes bots.json and wakes the bot.
  submitAdd() {
    const name = this.input.value().trim();
    if (!name) return;
    closeOverlay(props().overlay);
    setShared("bots.do", { op: "add", name, n: Date.now() });
  }

  perform(req, cx) {
    if (req.op === "add") {
      cx.spawn(async (cx) => {
        const id = await addNew(req.name);
        this.apply(await readBots());
        const bot = this.bots.find((b) => b.id === id);
        if (bot) await wake(bot, cx);
        cx.notify();
      });
      return;
    }
    const bot = this.bots.find((b) => b.id === req.bot);
    if (!bot) return;
    const spaceId = resolveSpace(bot.id, links(), spaces());
    cx.spawn(async (cx) => {
      if (req.op === "chat") spaceId ? await newChat(bot, spaceId) : await wake(bot, cx);
      else if (req.op === "move") {
        const to = await pickFolder({ prompt: "Move bot here" });
        if (!to) return;
        const from = botFolder(bot, home());
        await setField(bot.id, "folder", to);
        const has = async (p) => (await exec("test", ["-e", p]).catch(() => null))?.code === 0;
        if (isDefaultFolder(bot) && await has(`${from}/CLAUDE.md`) && !await has(`${to}/CLAUDE.md`))
          openOverlay({ mod: "herdr-bots", kind: "dialog", width: 360, height: 150, props: { menu: bot.id, mode: "copy", from, to } });
      } else if (req.op === "machine") {
        await moveToMachine(bot, req.to);
        this.apply(await readBots());
      } else if (req.op === "delete") {
        await remove(bot);
        this.apply(await readBots());
      } else if (req.op === "copy") await exec("cp", ["-n", `${req.from}/CLAUDE.md`, `${req.to}/CLAUDE.md`]);
      cx.notify();
    });
  }

  // Bot rows and their chats, in bots.json order.
  rows() {
    const sp = spaces(), ag = seenAgents(), now = Date.now(), l = links();
    return this.bots.map((bot, i) => {
      const id = resolveSpace(bot.id, l, sp);
      const space = id ? sp.find((s) => s.id === id) : null;
      return { bot, i, space, status: botStatus(space, ag, now, this.missing?.has(bot.id)), chats: space?.tabs ?? [] };
    });
  }

  // What nav's new-chat key needs, keyed by space: published only when it changes.
  publish(rows) {
    const chat = {};
    for (const r of rows) if (r.space) {
      const h = knownHome(r.bot.machine);
      chat[r.space.id] = { ...(h ? { folder: botFolder(r.bot, h) } : {}), argv: r.bot.agent };
    }
    const json = JSON.stringify(chat);
    if (json !== JSON.stringify(shared("bots.chat") ?? {})) setShared("bots.chat", chat);
    // Spaces the Spaces list hides: only those of bots defined now (a removed bot's space comes back).
    const hidden = hiddenSpaces(this.bots, links(), spaces());
    if (JSON.stringify(hidden) !== JSON.stringify(shared("bots.hidden") ?? [])) setShared("bots.hidden", hidden);
  }

  // Awake: show it. Asleep: wake it (in perform, so it can wait for the new space).
  open(r) {
    if (r.space) run("space.select", { id: r.space.id });
    else setShared("bots.do", { op: "chat", bot: r.bot.id, n: Date.now() });
  }

  menu(bot, chat = null) {
    openOverlay({ mod: "herdr-bots", kind: "popup", at: "pointer", width: 220, height: chat ? 290 : 255, props: { menu: bot.id, mode: "main", chat } });
  }

  avatar(bot, i, size, t, kind) {
    const have = bot.pokemon && this.faces?.[bot.pokemon];
    const face = Array.isArray(have) && faceFor(kind, have);
    if (face) return image(portraitPath(bot.pokemon, face)).size(size).flex_none().rounded(size * 0.21);
    if (bot.picture) return image(bot.picture).size(size).flex_none().rounded(size * 0.21);
    return h_flex().size(size).flex_none().rounded(size * 0.21).bg(MARK[i % MARK.length]).items_center().justify_center()
      .text_size(size * 0.45).font_bold().text_color("#ffffff").child([...bot.name][0]?.toUpperCase() ?? "?");
  }

  tone(t, status, ag) {
    if (status.kind === "needs") return ag.some((a) => a.status === "blocked") ? t.blocked : t.done;
    if (status.kind === "working") return t.working;
    return t.dim;
  }

  dot(t, status) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    if (status === "blocked") return div().size(7).mx(2).flex_none().rounded(4).bg(t.blocked);
    if (status === "done") return div().size(7).mx(2).flex_none().rounded(4).bg(t.done);
    if (status === "idle") return div().size(7).mx(2).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(2).flex_none();
  }

  botRow(r, i, t, ag) {
    const { bot, space, status } = r;
    const id = `b:${bot.id}`;
    return h_flex().id(id).gap(10).px(7).py(5).flex_none().items_center().rounded(10)
      .when(space?.active, (el) => el.bg(t.selected))
      .when(!space?.active, (el) => el.hover((s) => s.bg(t.hover)))
      .border(1).border_color(this.active && this.cursor === id ? t.accent : "#00000000")
      .on_click(() => this.open(r))
      .on_mouse_down("right", () => this.menu(bot))
      .child(div().when(!space, (el) => el.opacity(0.55)).child(this.avatar(bot, i, 40, t, status.kind)))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().min_w(0).gap(6).items_center()
          .child(div().min_w(0).truncate().text_size(14).text_color(t.foreground).when(status.kind === "needs", (el) => el.font_semibold()).child(bot.name))
          .when(Boolean(bot.machine), (el) => el.child(div().flex_none().px(5).h(16).flex().items_center().rounded(4)
            .bg(t.raised).text_size(10.5).text_color(t.muted).child(bot.machine))))
        .child(div().truncate().text_size(12).text_color(this.tone(t, status, ag.filter((a) => a.space === space?.id)))
          .child(status.label + nextLabel(this.next?.[bot.id]))));
  }

  chatRow(r, tab, t, ag, now) {
    const id = `c:${tab.id}`;
    const mine = ag.filter((a) => a.tab === tab.id);
    const label = this.chatLabel(tab, ag);
    const status = ["blocked", "done", "working", "idle"].find((s) => mine.some((a) => a.status === s)) ?? (unread()[tab.id] ? "done" : null);
    const on = r.space.active && tab.active;
    return h_flex().id(id).h(28).pl(61).pr(7).gap(8).flex_none().items_center().rounded(8)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .border(1).border_color(this.active && this.cursor === id ? t.accent : "#00000000")
      .on_click(() => { run("space.select", { id: r.space.id }); run("tab.select", { id: tab.id }); })
      .on_mouse_down("right", () => this.menu(r.bot, tab.id))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(on || status === "done" ? t.foreground : t.muted).when(status === "done" && !on, (el) => el.font_semibold()).child(label))
      .when(Boolean(tab.changed_at), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(ago(now - tab.changed_at))))
      .child(this.dot(t, status));
  }

  compactRow(r, i, t, ag) {
    const id = `b:${r.bot.id}`;
    // Every row keeps a 1px border (transparent unless selected or under the cursor), so nothing shifts.
    const on = r.space?.active, cur = this.active && this.cursor === id;
    return v_flex().id(id).w(42).ml(-3).p(6).flex_none().items_start().rounded(10).relative()
      .border(1).border_color(on || cur ? t.accent : "#00000000")
      .when(on, (el) => el.bg(t.selected))
      .hover((s) => s.bg(t.hover))
      .on_click(() => this.open(r))
      .on_mouse_down("right", () => this.menu(r.bot))
      .child(div().when(!r.space, (el) => el.opacity(0.55)).child(this.avatar(r.bot, i, 28, t, r.status.kind)))
      .when(r.status.kind === "needs" || r.status.kind === "working", (el) => el.child(
        div().absolute().top(3).left(30).size(8).rounded(4).bg(this.tone(t, r.status, ag.filter((a) => a.space === r.space?.id)))));
  }

  // The popup menu (props.menu = bot id).
  renderMenu(t) {
    const p = props();
    const bot = this.bots.find((b) => b.id === p.menu);
    const close = () => closeOverlay(p.overlay);
    const ask = (op, extra = {}) => { close(); setShared("bots.do", { op, bot: p.menu, ...extra, n: Date.now() }); };
    const item = (id, label, fn, muted = false) => h_flex().id(id).h(30).px(10).items_center().rounded(6)
      .text_size(13).text_color(muted ? t.dim : t.foreground).hover((s) => s.bg(t.hover)).on_click(fn).child(label);
    const box = (children) => v_flex().id("bots-menu").track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape") { close(); cx.stop_propagation(); } })
      .size_full().p(6).gap(1).bg(t.popover).children(children);
    if (p.mode === "add") return v_flex().id("bots-add").size_full().p(16).gap(10).bg(t.popover)
      .on_key_down((e, cx) => { if (e.key === "escape") { close(); cx.stop_propagation(); } })
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("New bot"))
      .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.accent).bg(t.background).text_size(13).text_color(t.foreground))
      .child(div().text_size(11.5).text_color(t.dim).child("Enter creates it in ~/.herdr/bots and starts a chat. Esc cancels."));
    if (!bot) return box([item("none", "Loading…", close, true)]);
    if (p.mode === "copy") return box([
      div().p(10).text_size(13).text_color(t.foreground).child(`Copy ${bot.name}'s CLAUDE.md to its new folder?`),
      div().px(10).pb(6).text_size(11.5).text_color(t.dim).truncate().child(p.to),
      item("copy", "Copy it", () => ask("copy", { from: p.from, to: p.to })),
      item("keep", "Leave it", close),
    ]);
    if (p.mode === "delete") {
      const trash = isDefaultFolder(bot);
      return box([
        div().p(10).text_size(13).text_color(t.foreground).child(`Delete ${bot.name}?`),
        div().px(10).pb(6).text_size(11.5).text_color(t.dim).child(trash
          ? `Its home folder goes to the Trash. Its space stays open in Spaces.`
          : `Its folder (${bot.folder}) is kept. Its space stays open in Spaces.`),
        item("delete-yes", "Delete bot", () => ask("delete")),
        item("delete-no", "Cancel", close),
      ]);
    }
    const bound = new Set(Object.values(links()));
    if (p.mode === "attach") {
      const free = spaces().filter((s) => !bound.has(s.id));
      return box([
        div().px(10).py(6).text_size(11.5).text_color(t.dim).child(`Attach a space to ${bot.name}`),
        ...(free.length ? free.map((s) => item(`s-${s.id}`, s.name, () => { close(); link(bot.id, s.id); }))
          : [item("none", "No free spaces", close, true)]),
      ]);
    }
    if (p.mode === "machine") {
      const here = bot.machine ?? null;
      const all = [null, ...machines().map((m) => m.name).filter((n) => n)];
      return box([
        div().px(10).py(6).text_size(11.5).text_color(t.dim).child(`Move ${bot.name} to…`),
        ...all.map((m) => {
          const label = m ?? "This Mac";
          const off = machines().find((x) => x.name === m)?.layout === "unavailable";
          if (m === here) return item(`m-${label}`, `${label} (now)`, close, true);
          if (off) return item(`m-${label}`, `${label} (offline)`, close, true);
          return item(`m-${label}`, label, () => ask("machine", { to: m }));
        }),
        div().px(10).pt(4).text_size(11).text_color(t.dim).child("Copies its folder there; a default home leaves for the Trash."),
      ]);
    }
    const linked = resolveSpace(bot.id, links(), spaces());
    const chatItems = [];
    if (p.chat) {
      const sp = spaces().find((s) => s.tabs.some((t) => t.id === p.chat));
      const tab = sp?.tabs.find((t) => t.id === p.chat);
      const mine = agents().filter((a) => a.tab === p.chat);
      if (unread()[p.chat]) chatItems.push(item("mark-read", "Mark as read", () => { close(); setUnread(p.chat, false); }));
      else if (mine.some((a) => a.status === "done")) chatItems.push(item("mark-na", "Unread already", close, true));
      else if (mine.some((a) => a.status === "working" || a.status === "blocked")) chatItems.push(item("mark-na", "Can't mark: it's busy", close, true));
      else if (tab) chatItems.push(item("mark-unread", "Mark as unread", () => { close(); setUnread(p.chat, true, Boolean(sp.active && tab.active)); }));
      chatItems.push(div().h(1).mx(6).my(3).bg(t.border));
    }
    return box([
      ...chatItems,
      item("chat", "New chat", () => ask("chat")),
      ...(bot.machine ? [] : [item("move", "Move to folder…", () => ask("move"))]),
      item("machine", "Move to machine…", () => { close(); openOverlay({ mod: "herdr-bots", kind: "popup", at: "pointer", width: 260, height: 200, props: { menu: bot.id, mode: "machine" } }); }),
      item("attach", "Attach a space…", () => { close(); openOverlay({ mod: "herdr-bots", kind: "popup", at: "pointer", width: 260, height: 320, props: { menu: bot.id, mode: "attach" } }); }),
      ...(linked ? [item("unlink", "Unlink space", () => { close(); link(bot.id, null); })] : []),
      item("delete", "Delete bot…", () => { close(); openOverlay({ mod: "herdr-bots", kind: "dialog", width: 380, height: 170, props: { menu: bot.id, mode: "delete" } }); }),
      item("edit", "Edit bots.json", () => { close(); run("tab.new", { argv: ["nvim", `${appHome()}/bots.json`], folder: appHome() }); }),
    ]);
  }

  render(cx) {
    const t = theme();
    if ((shared("bots.rev") ?? null) !== this.rev) this.load(cx);
    if (props()?.menu) return this.renderMenu(t);
    this.fetchFaces(cx);
    const req = shared("bots.do");
    if (req && req.n !== this.lastDo) { this.lastDo = req.n; this.perform(req, cx); }
    const collapsed = narrow();
    this.active = this.handle?.is_focused();
    const rows = this.rows();
    this.publish(rows);
    settleUnread(spaces(), agents());
    const ag = seenAgents(), now = Date.now();
    const shown = this.filter(rows, ag);
    this.items = shown.flatMap((r) => [
      { id: `b:${r.bot.id}`, bot: r.bot, open: () => this.open(r) },
      ...(collapsed ? [] : r.chats.map((c) => ({ id: `c:${c.id}`, bot: r.bot, open: () => { run("space.select", { id: r.space.id }); run("tab.select", { id: c.id }); } }))),
    ]);
    const body = [
      ...this.errors.map((e, i) => div().id(`err-${i}`).px(8).py(4).text_size(12).text_color(t.blocked).child(e)),
      ...shown.flatMap((r) => collapsed ? [this.compactRow(r, r.i, t, ag)]
        : [this.botRow(r, r.i, t, ag), ...r.chats.map((c) => this.chatRow(r, c, t, ag, now))]),
      ...(this.query && !shown.length ? [div().id("no-match").px(8).py(6).text_size(12).text_color(t.dim).child("No matches")] : []),
    ];
    this.visibleFirst = this.items[0]?.id;
    return v_flex().id("bots-root").track_focus(this.handle)
      .on_key_down((e, cx) => {
        const m = e.modifiers ?? {};
        if (this.searching) {
          // Typing belongs to the filter field; only Esc is ours.
          if (e.key === "escape") { this.endSearch(true, cx); cx.stop_propagation(); }
          return;
        }
        const plain = !this.pending && !m.control && !m.platform && !m.alt;
        if (plain && (e.key_char ?? e.key) === "/" && !collapsed) {
          this.searching = true;
          this.fresh = true;
          this.search.focus();
          cx.stop_propagation();
          cx.notify();
        } else if (plain && e.key === "escape" && this.query) {
          this.endSearch(true, cx);
          cx.stop_propagation();
        } else if (!this.pending && (e.key_char ?? e.key) === "n" && !m.control && !m.platform && !m.alt) {
          const it = this.items.find((x) => x.id === this.cursor);
          if (it) setShared("bots.do", { op: "chat", bot: it.bot.id, n: Date.now() });
          cx.stop_propagation();
        } else if (navKey(this, e, cx)) cx.stop_propagation();
      })
      .size_full().min_h(0).bg(t.chrome).text_size(13)
      .when(!(collapsed && isFolded("bots", 31)), (el) => el.child(h_flex().h(31).pl(collapsed ? 13 : 16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(!collapsed, (el) => el.child(h_flex().id("bots-fold").gap(7).items_center().cursor_pointer()
          .on_click(() => toggleFold("bots", 31))
          .child(div().flex_none().min_w(16).h(16).px(3).rounded(4).flex().items_center().justify_center()
            .bg(this.active ? t.accent : t.raised).text_size(10.5).font_semibold()
            .text_color(this.active ? t.accent_foreground : t.muted).child(String(numberOf((x) => x.kind === "bots"))))
          .child(div().text_color(this.active ? t.accent : t.dim).child(this.active && this.pending ? "Bots  ctrl-w…" : "Bots")).child(chevron(isFolded("bots", 31), t))))
        .child(div().id("bots-add").size(26).flex_none().flex().items_center().justify_center().rounded(6)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => openOverlay({ mod: "herdr-bots", kind: "dialog", width: 360, height: 150, props: { menu: "new", mode: "add" } }))
          .child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      .when(!collapsed && (this.searching || Boolean(this.query)), (el) => el.child(
        h_flex().mx(8).mb(4).h(28).px(8).gap(6).flex_none().items_center().rounded(8).border(1)
          .border_color(this.searching ? t.accent : t.border).bg(t.background)
          .child(div().flex_none().text_size(13).text_color(t.dim).child("/"))
          .child(Input.new(this.search).flex_1().h_full().text_size(13).text_color(t.foreground))))
      .when(!(collapsed && isFolded("bots", 31)), (el) => el.child(v_flex().flex_1().min_h(0).px(8).pb(14).gap(2).overflow_y_scrollbar().children(body)));
  }
}
