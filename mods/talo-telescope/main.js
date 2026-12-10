// Telescope-style fuzzy finder: props.source = "files" | "grep" | "agents" | "spaces". Prompt, results, preview.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Editor, EditorState } from "gpui-base";
import { agents, spaces, panes, focused, exec, hc, home, readTextFile, run, theme, settings, props, closeOverlay, nextCommand } from "herdr";

const TITLE = { files: "Find Files", grep: "Live Grep", agents: "Agents", spaces: "Spaces & Tabs" };
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const ROW = 26, MAX_FILES = 60000, MAX_SHOWN = 200;
// Smart case like rg: any capital makes it case-sensitive. Outside a git repo, plain grep.
const GREP = 'q="$1"; c=-i; case "$q" in *[[:upper:]]*) c=;; esac; if git rev-parse --git-dir >/dev/null 2>&1; then git grep -n --column -I --no-color --untracked -E $c -e "$q" -- . ; else grep -rnIE -s -D skip $c --exclude-dir=.git --exclude-dir=node_modules -e "$q" . | sed "s|^\\./||"; fi | head -n 1000';
const LIST = 'git ls-files --cached --others --exclude-standard 2>/dev/null || rg --files 2>/dev/null || find . -type f -not -path "*/.git/*" -not -path "*/node_modules/*" | sed "s|^\\./||"';

// fzf-like: every query char in order; bonus for runs, word starts and the basename.
function score(text, q) {
  if (!q) return 0;
  const t = text.toLowerCase(), base = t.lastIndexOf("/") + 1;
  let ti = 0, s = 0, run = 0;
  for (const c of q) {
    const i = t.indexOf(c, ti);
    if (i < 0) return -1;
    run = i === ti ? run + 1 : 0;
    s += 1 + run * 3 + (i === 0 || "/-_. ".includes(t[i - 1]) ? 4 : 0) + (i >= base ? 2 : 0) - Math.min(i - ti, 10) * 0.1;
    ti = i + 1;
  }
  return s - t.length * 0.01;
}

export default class Telescope extends View {
  init(_props, cx) {
    this.source = props()?.source ?? "files";
    const f = focused();
    this.origin = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
    this.cwd = this.origin?.cwd || f?.cwd || spaces().find((s) => s.active)?.folder;
    this.on = spaces().find((s) => s.active)?.machine ?? null;
    this.files = null;
    this.at = 0;
    this.input = InputState.new({ placeholder: "", value: props()?.query ?? "" });
    this.grep = { items: [], gen: 0 };
    this.texts = new Map();
    this.input.on("change", (_e, cx) => { this.at = 0; if (this.source === "grep") this.search(cx); cx.notify(); });
    this.input.on("submit", () => this.open("enter"));
    this.input.focus();
    cx.timer.after(60, () => this.input.focus());
    if (this.source === "files") this.loadFiles(cx);
    else if (this.source === "grep" && this.input.value()) this.search(cx, 0);
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "down") this.move(1);
        else if (c === "up") this.move(-1);
        else if (["vsplit", "split", "tab"].includes(c)) this.open(c);
        else if (c === "toggle") this.toggle(cx);
        cx.notify();
      }
    });
  }

  loadFiles(cx) {
    if (this.files !== null || this.loadingFiles) return;
    this.loadingFiles = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", LIST], { cwd: this.cwd, on: this.on });
        this.files = r.stdout.split("\n").filter(Boolean).slice(0, MAX_FILES);
      } catch (e) { this.error = String(e); this.files = []; }
      cx.notify();
    });
  }

  // Tab: files <-> grep, keeping the prompt.
  toggle(cx) {
    if (this.source !== "files" && this.source !== "grep") return;
    this.source = this.source === "files" ? "grep" : "files";
    this.at = 0; this.top = 0; this.previewKey = undefined; this.error = null;
    if (this.source === "files") this.loadFiles(cx);
    else if (this.source === "grep" && this.input.value()) this.search(cx, 0); else this.search(cx, 0);
  }

  // Live grep, debounced; only the newest query's answer lands.
  search(cx, wait = 140) {
    const g = ++this.grep.gen, q = this.input.value();
    if (!q.trim()) { this.grep.items = []; this.grep.running = false; this.error = null; return; }
    this.grep.running = true;
    cx.timer.after(wait, (cx) => {
      if (g !== this.grep.gen) return;
      cx.spawn(async (cx) => {
        try {
          const r = await exec("sh", ["-c", GREP, "grep", q], { cwd: this.cwd, on: this.on });
          if (g !== this.grep.gen) return;
          const items = [];
          for (const l of r.stdout.split("\n")) {
            const m = l.match(/^(.+?):(\d+):(?:(\d+):)?(.*)$/);
            if (m) items.push({ key: `${m[1]}:${m[2]}:${m[3] ?? 1}`, text: m[4], path: m[1], line: +m[2], col: +(m[3] ?? 1) });
          }
          this.grep.items = items;
          this.error = !items.length && r.stderr.trim() ? r.stderr.trim().split("\n")[0] : null;
        } catch (e) { if (g === this.grep.gen) this.error = String(e); }
        finally { if (g === this.grep.gen) { this.grep.running = false; this.at = 0; cx.notify(); } }
      });
    });
  }

  items() {
    if (this.source === "grep") return this.grep.items;
    if (this.source === "files") return (this.files ?? []).map((p) => ({ key: p, text: p, path: p }));
    if (this.source === "agents") return agents().map((a) => ({
      key: a.address, text: `${a.title || a.program?.name || "agent"}  ${a.space_name} › ${a.tab_name}`, agent: a,
    }));
    const out = [];
    for (const s of spaces()) {
      out.push({ key: s.id, text: s.name, space: s });
      for (const t of s.tabs) out.push({ key: t.id, text: `${s.name} › ${t.name}`, space: s, tab: t });
    }
    return out;
  }

  results() {
    const q = this.input.value().toLowerCase().replace(/\s+/g, "");
    const all = this.items();
    if (this.source === "grep") { this.count = all.length; return all.slice(0, MAX_SHOWN); }
    if (!q) return all.slice(0, MAX_SHOWN);
    const scored = [];
    for (const it of all) { const s = score(it.text, q); if (s >= 0) scored.push([s, it]); }
    scored.sort((a, b) => b[0] - a[0]);
    this.count = scored.length;
    return scored.slice(0, MAX_SHOWN).map((x) => x[1]);
  }

  move(d) {
    const n = this.shown?.length ?? 0;
    if (n) this.at = (this.at + d + n) % n;
  }

  close() { this.code?.release(); closeOverlay(props()?.overlay); }

  // Over the socket plugin/herdr-nav.lua opens; `hc send` would wait for typing to pause, then paste.
  async editInNvim(abs, line) {
    const r = await hc(["get", this.origin.terminal, "--json"]).catch(() => null);
    let pid; try { pid = JSON.parse(r.stdout).foreground?.pid; } catch {}
    if (!pid) return false;
    const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
    const e = await exec("nvim", ["--clean", "--headless", "--server", `${home()}/.local/state/herdr-nvim/${pid}.sock`, "--remote-expr", `v:lua.HerdrEdit(${q(abs)}, ${line})`]).catch(() => null);
    return e?.code === 0 && e.stdout.trim() === "1";
  }

  async open(how) {
    const it = this.shown?.[this.at];
    if (!it) return;
    // Before close(): the overlay's view may not outlive it.
    const inNvim = how === "enter" && !it.agent && !it.space && this.origin?.program?.key === "nvim" && this.origin.terminal
      && await this.editInNvim(`${this.cwd}/${it.path}`, it.line ?? 1);
    this.close();
    if (inNvim) return;
    if (it.agent) return run("pane.focus", { pane: it.agent.pane });
    if (it.space) return it.tab ? run("tab.select", { id: it.tab.id }) : run("space.select", { id: it.space.id });
    const abs = `${this.cwd}/${it.path}`;
    // Not opened in an nvim pane above: nvim opens beside.
    const line = it.line ?? 1;
    const argv = ["sh", "-c", 'if command -v nvim >/dev/null; then exec nvim "+$2" "$1"; else exec "${EDITOR:-vi}" "+$2" "$1"; fi', "edit", abs, String(line)];
    if (how === "tab") run("tab.new", { name: it.path.split("/").pop(), argv });
    else run("pane.split", { direction: how === "split" ? "down" : "right", argv, ...(this.origin ? { pane: this.origin.pane } : {}) });
  }

  preview(it, cx) {
    if (this.previewKey === it?.key) return;
    this.previewKey = it?.key;
    this.code?.release(); this.code = null; this.previewText = null; this.lines = null;
    if (!it) return;
    const key = it.key;
    cx.spawn(async (cx) => {
      try {
        if (it.line) {
          let text = this.texts.get(it.path);
          if (text === undefined) {
            text = await readTextFile(`${this.cwd}/${it.path}`, { on: this.on });
            if (this.texts.size > 50) this.texts.clear();
            this.texts.set(it.path, text);
          }
          if (this.previewKey !== key) return;
          this.lines = text === null ? null : text.split("\n");
          if (!this.lines) this.previewText = "Unreadable file";
        } else if (it.path) {
          const text = await readTextFile(`${this.cwd}/${it.path}`, { on: this.on });
          if (this.previewKey !== key) return;
          if (text === null || text.includes("\0")) { this.previewText = "Binary or unreadable file"; return; }
          const t = theme(), ext = it.path.includes(".") ? it.path.split(".").pop() : "txt";
          this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true, value: text.split("\n").slice(0, 400).join("\n"),
            font_family: settings().font_family, font_size: 12,
            syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        } else if (it.agent) {
          const r = await hc(["read", it.agent.address, "--lines", "60"]);
          if (this.previewKey === key) this.previewText = r.stdout.replace(/\s+$/, "");
        } else {
          const s = it.space;
          this.previewText = [`${s.name}${s.branch ? `  (${s.branch})` : ""}`, s.folder || "~", "",
            ...s.tabs.map((t) => `${t.active ? "▸" : " "} ${t.index}. ${t.name}${t.status ? `  [${t.status}]` : ""}  ${t.panes} pane${t.panes > 1 ? "s" : ""}`)].join("\n");
        }
      } catch (e) { if (this.previewKey === key) this.previewText = String(e); }
      finally { cx.notify(); }
    });
  }

  render(cx) {
    const t = theme();
    const res = this.shown = this.results();
    this.at = Math.min(this.at, Math.max(0, res.length - 1));
    const sel = res[this.at];
    this.preview(sel, cx);
    const fit = Math.max(1, Math.floor((this.listH ?? 400) / ROW));
    this.top = Math.min(Math.max(this.top ?? 0, this.at - fit + 1), this.at);
    const total = this.input.value() ? this.count ?? 0 : this.items().length;
    // The frame is a child, not the box's own border: GPUI paints a div's border over its children.
    const box = (title, el) => v_flex().min_h(0).relative()
      .child(div().absolute().top(0).left(0).right(0).bottom(0).rounded(8).border_1().border_color(t.input))
      .child(el).child(div().absolute().top(-9).left(12).max_w(600).truncate().px(4).bg(t.popover).text_size(11).text_color(t.accent).child(title));
    const grepRow = (it, i) => {
      const on = i === this.at;
      return h_flex().id(`ts-${it.key}`).h(ROW).flex_none().px(8).gap(8).items_center().rounded(4)
        .when(on, (el) => el.bg(t.selected)).cursor_pointer()
        .on_click(() => { this.at = i; this.open("enter"); })
        .child(div().w(10).flex_none().text_color(t.accent).child(on ? "›" : ""))
        .child(div().flex_none().max_w(260).truncate().text_size(11.5).text_color(t.ansi4).child(`${it.path}:${it.line}`))
        .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(it.text.trim()));
    };
    const grepPreview = (it) => {
      const lh = 19, n = Math.max(5, Math.floor((this.previewH ?? 500) / lh));
      const start = Math.max(0, Math.min(it.line - 1 - Math.floor(n / 3), this.lines.length - n));
      return v_flex().id("ts-grep-prev").flex_1().min_h(0).p(8).pt(12).overflow_hidden().font_family(settings().font_family).text_size(12)
        .on_size_change((sz, cx) => { const h = sz.height / (settings().zoom ?? 1) - 20; if (Math.abs(h - (this.previewH ?? 0)) > 2) { this.previewH = h; cx.notify(); } })
        .children(this.lines.slice(start, start + n).map((l, j) => {
          const ln = start + j + 1, hit = ln === it.line;
          return h_flex().h(lh).flex_none().gap(10).rounded(3).when(hit, (el) => el.bg(t.selected))
            .child(div().w(40).flex_none().text_right().text_color(hit ? t.accent : t.dim).child(String(ln)))
            .child(div().flex_1().min_w(0).truncate().text_color(hit ? t.foreground : t.muted).child(l.replace(/\t/g, "  ") || " "));
        }));
    };
    const row = (it, i) => {
      const on = i === this.at, text = it.text, cut = it.path ? text.lastIndexOf("/") + 1 : 0;
      return h_flex().id(`ts-${it.key}`).h(ROW).flex_none().px(8).gap(8).items_center().rounded(4)
        .when(on, (el) => el.bg(t.selected)).cursor_pointer()
        .on_click((_e, cx) => { this.at = i; this.open("enter"); })
        .child(div().w(10).flex_none().text_color(t.accent).child(on ? "›" : ""))
        .when(Boolean(it.agent), (el) => el.child(div().w(10).flex_none().text_color(t[it.agent.status] ?? t.dim).child("●")))
        .when(Boolean(it.space && !it.tab), (el) => el.child(div().flex_none().text_color(t.ansi5).child("◆")))
        .child(div().flex_none().text_color(on ? t.foreground : t.muted).child(text.slice(cut)))
        .when(cut > 0, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(text.slice(0, cut - 1))));
    };
    return h_flex().id("telescope").w_full().h(580).p(16).pt(20).gap(14).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { this.close(); cx.stop_propagation(); }
        else if (e.key === "down" || e.key === "up") { this.move(e.key === "down" ? 1 : -1); cx.stop_propagation(); cx.notify(); }
      })
      .child(v_flex().w_1_2().h_full().min_w(0).gap(16)
        .child(box(`${TITLE[this.source]}  ${total ? `${res.length ? this.at + 1 : 0}/${total}` : this.files === null && this.source === "files" ? "loading…" : this.grep.running && this.source === "grep" ? "…" : "0"}${this.source === "grep" && total >= 1000 ? "+" : ""}`,
          h_flex().h(34).px(10).gap(8).items_center()
            .child(div().text_color(t.accent).child(">"))
            .child(Input.new(this.input).flex_1().h_full().text_size(13).text_color(t.foreground))))
        .child(box("Results", v_flex().id("ts-list").flex_1().min_h(0).p(6).pt(12).overflow_hidden()
          .on_size_change((s, cx) => { this.listH = s.height / (settings().zoom ?? 1) - 18; cx.notify(); })
          .on_scroll_wheel((e, cx) => { this.move(e.delta.y < 0 ? 1 : -1); cx.notify(); })
          .children(res.slice(this.top, this.top + fit).map((it, j) => (this.source === "grep" ? grepRow : row)(it, this.top + j)))
          .when(this.source === "grep" && !res.length && !this.error, (el) => el.child(div().p(8).text_color(t.dim).child(this.grep.running ? "searching…" : this.input.value().trim() ? "no matches" : "type to grep file contents (regex, smart case)")))
          .when(Boolean(this.error), (el) => el.child(div().p(8).text_color(t.blocked).child(this.error)))).flex_1())
        .child(div().text_size(11).text_color(t.dim).child(this.source === "files" || this.source === "grep"
          ? "enter open · ctrl-v vsplit · ctrl-x split · ctrl-t tab · ctrl-n/p move · tab files/grep · esc"
          : "enter go · ctrl-n/p move · esc")))
      .child(box(sel?.line ? `${sel.path}:${sel.line}` : sel?.path ?? (sel ? sel.text : "Preview"), sel?.line && this.lines ? grepPreview(sel) : this.code
        ? Editor.new(this.code).flex_1().min_h(0).m(6)
        : div().id("ts-prev").flex_1().min_h(0).p(10).overflow_hidden().font_family(settings().font_family).text_size(12).text_color(t.muted)
          .children((this.previewText ?? "").split("\n").map((l) => div().child(l || " ")))).flex_1().h_full().min_w(0));
  }
}
