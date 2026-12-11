// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { numberOf } from "./ring.js";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, run, nextCommand, layout, setShared } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = find(child, id); if (f) return f; }
  return null;
}
// The right panel is open on this tab.
const shown = () => { const l = layout(), p = find(l, "panel"); return Boolean(p) && !p.hidden && find(l, "panel-body")?.active === "files"; };

// While this panel holds the keyboard, keep showing the folder of the pane we came from.
let held = null;
function location() {
  return held ?? here();
}
function here() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000, MATCHES = 300;
const LIST = 'git ls-files --cached --others --exclude-standard 2>/dev/null || rg --files 2>/dev/null || find . -type f -not -path "*/.git/*" -not -path "*/node_modules/*" | sed "s|^\\./||"';
// fzf-like: every query char in order; bonus for runs, word starts and the basename.
function score(text, q) {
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

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(10000, cx => this.refresh(cx));
    this.handle = cx.focus_handle();
    // Tell nav whether this panel holds the keyboard (it wraps from here by fixed edges).
    cx.timer.every(50, () => {
      const f = this.handle.is_focused();
      if (f !== this.kb) { this.kb = f; setShared("kbd.herdr-bots-files", f); }
    });
    // Opening the panel (button or leader) walks right into it, as nvim focuses a new split.
    this.wasShown = shown();
    cx.timer.every(150, () => {
      const now = shown();
      if (now && !this.wasShown) for (let i = 0; i < 8; i++) run("pane.go", { direction: "right" });
      this.wasShown = now;
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") { this.pending = false; setShared("kbd.at", Date.now()); held = this.last ?? here(); this.handle.focus(); }
        else if (c === "todo") await this.doTodo(cx);
        else if (c === "ctrlw") {
          // mod: key sections fire while the panel is merely shown; without focus, ctrl-w is the panes' one.
          if (this.handle.is_focused()) this.pending = true;
          else run("mod.open", { name: "herdr-bots-window" });
        }
        cx.notify();
      }
    });
  }

  // Tasks spawned from a key handler never ran (folders opened only on the 10s refresh),
  // so keys queue the work and the command loop below runs it.
  later(kind, path) {
    this.todo = { kind, path };
    run("herdr-bots-files.todo");
  }

  async doTodo(cx) {
    const t = this.todo;
    this.todo = null;
    if (!t) return;
    if (t.kind === "show") return this.show(t.path, cx);
    if (t.kind === "close") return this.toggle(t.path, cx);
    if (t.kind === "list") return this.listAll(cx);
    if (t.kind === "reveal") return this.reveal(t.path, cx);
    if (this.folders.has(t.path)) return;
    const context = this.context;
    this.folders.add(t.path);
    cx.notify();
    try { if (!this.entries.has(t.path)) await this.loadFolder(t.path, context); }
    catch (e) { if (this.current(context)) this.error = String(e); }
  }

  // nvim-tree's <C-v>/<C-x>/<C-t>: open a file in nvim (else $EDITOR) beside, below, or in a new tab.
  edit(path, where) {
    const abs = `${this.root}/${path}`;
    const argv = ["sh", "-c", 'if command -v nvim >/dev/null; then exec nvim "$1"; else exec "${EDITOR:-vi}" "$1"; fi', "edit", abs];
    held = null;
    if (where === "tab") run("tab.new", { name: path.split("/").pop(), argv });
    else run("pane.split", { direction: where, argv });
  }

  // neo-tree's "/": fuzzy filter over every file under the root (git ls-files), not just open folders.
  async listAll(cx) {
    if (this.all?.root === this.root) return;
    const root = this.root, on = this.on;
    this.all = { root, files: null };
    try { const r = await exec("sh", ["-c", LIST], { cwd: root, on }); if (this.all.root === root) this.all.files = r.stdout.split("\n").filter(Boolean); }
    catch (e) { if (this.all.root === root) { this.all.files = []; this.error = String(e); } }
    cx.notify();
  }

  // Leave the filter and show the file in the tree: open its folders, put the cursor on it.
  async reveal(path, cx) {
    const context = this.context, parts = path.split("/");
    this.query = ""; this.filtering = false;
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      this.folders.add(dir);
      try { if (!this.entries.has(dir)) await this.loadFolder(dir, context); } catch {}
      if (!this.current(context)) return;
    }
    this.cursor = path;
    cx.notify();
  }

  matches() {
    const q = (this.query ?? "").toLowerCase().replace(/\s+/g, "");
    if (!q) return null;
    const out = [];
    for (const f of this.all?.files ?? []) { const s = score(f, q); if (s >= 0) out.push([s, f]); }
    out.sort((a, b) => b[0] - a[0]);
    this.matchCount = out.length;
    return out.slice(0, MATCHES).map((x) => x[1]);
  }

  filterKey(e, ch, cx) {
    const ks = e.keystroke, items = this.visible ?? [];
    const i = Math.max(0, items.findIndex((x) => x.path === this.cursor));
    const go = (n) => { const x = items[Math.min(Math.max(n, 0), items.length - 1)]; if (x) this.cursor = x.path; };
    if (e.key === "escape") { this.query = ""; this.filtering = false; }
    else if (e.key === "enter") { if (this.filtering && items.length) this.filtering = false; else if (items[i]) this.later("reveal", items[i].path); }
    else if (e.key === "down" || ks === "ctrl-n" || ks === "ctrl-j") go(i + 1);
    else if (e.key === "up" || ks === "ctrl-p" || ks === "ctrl-k") go(i - 1);
    else if (!this.filtering) return false;
    else if (e.key === "backspace") { this.query = this.query.slice(0, -1); if (!this.query) this.filtering = false; }
    else if (ks === "ctrl-u") this.query = "";
    else if (ch && ch.length === 1 && !e.modifiers?.control && !e.modifiers?.platform) { this.query += ch; this.cursor = null; }
    else return false;
    cx.notify();
    return true;
  }

  leave(hide) {
    held = null;
    run("pane.go", { direction: "left" });
    if (hide) run("layout.hide", { id: "panel" });
  }

  // nvim-tree keys: j/k move, l/Enter open, h close folder or go to parent; in a preview h/Esc go back.
  vimKey(e, cx) {
    if (["shift", "control", "alt", "platform"].includes(e.key)) return false;
    const ch = e.key_char ?? e.key, ks = e.keystroke;
    if (this.pending) {
      this.pending = false; cx.notify();
      const k = ks?.startsWith("ctrl-") ? ks.slice(5) : ch;
      const dir = { h: "left", j: "down", k: "up", l: "right" }[k];
      if (k === "q" || k === "c") this.leave(true);
      else if (dir) { if (dir === "left") held = null; run(`herdr-bots-nav.${dir}`); }
      return true;
    }
    if (!this.file && (this.filtering || this.query) && this.filterKey(e, ch, cx)) return true;
    if (ks === "ctrl-w") { this.pending = true; cx.notify(); return true; }
    const nav = { "ctrl-h": "left", "ctrl-j": "down", "ctrl-k": "up", "ctrl-l": "right" }[ks];
    if (nav) { if (nav === "left") held = null; run(`herdr-bots-nav.${nav}`); return true; }
    const m = e.modifiers ?? {};
    if (m.control || m.platform || m.alt) return false;
    if (ch === "q") { this.leave(true); return true; }
    const where = { v: "right", s: "down", t: "tab" }[ch];
    if (where && this.file) { this.edit(this.file, where); return true; }
    if (this.file) {
      if (ch === "h" || e.key === "escape" || e.key === "backspace") { this.show(null); this.handle.focus(); cx.notify(); return true; }
      return false;
    }
    const items = this.visible ?? [];
    const i = Math.max(0, items.findIndex((x) => x.path === this.cursor));
    const it = items[i];
    const go = (n) => { const x = items[Math.min(Math.max(n, 0), items.length - 1)]; if (x) this.cursor = x.path; cx.notify(); };
    if (ch === "j" || e.key === "down") go(i + 1);
    else if (ch === "k" || e.key === "up") go(i - 1);
    else if (ch === "/") { this.filtering = true; this.query = ""; this.later("list"); }
    else if (ch === "g") go(0);
    else if (ch === "G") go(items.length - 1);
    else if (ch === "l" || ch === "o" || e.key === "enter") {
      if (!it) return true;
      if (it.dir) { if (!this.folders.has(it.path)) this.later("open", it.path); }
      else this.later("show", it.path);
    } else if (where) {
      if (it && !it.dir) this.edit(it.path, where);
    } else if (ch === "h") {
      if (it?.dir && this.folders.has(it.path)) this.later("close", it.path);
      else if (it?.path.includes("/")) go(items.findIndex((x) => x.path === it.path.slice(0, it.path.lastIndexOf("/"))));
    } else if (e.key === "escape") this.leave(false);
    else return false;
    return true;
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    const context = this.context;
    cx.spawn(async cx => {
      try { while (this.context === context) { await watchFolder(root); if (this.current(context)) this.refresh(cx); } }
      catch { if (this.context === context) this.watched = null; }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    if (next !== this.context?.key) {
      if (this.context) this.saved.set(this.context.key, { folders: this.folders, file: this.file });
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.watched = null; this.error = null; this.limited = false;
      this.loading = false; this.query = ""; this.filtering = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    if (!cwd || this.loading) return;
    const context = this.context;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        const marks = {};
        if (top?.code === 0) {
          // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would refresh again.
          const status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd, on }).catch(() => null);
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${top.stdout.trim()}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        }
        if (!this.current(context)) return;
        this.marks = marks; this.error = null; this.watch(cwd, cx);
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.loading = false; cx.notify(); }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          font_family: settings().font_family, font_size: 12,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  matchRows(found, t) {
    this.visible = found.map((path) => ({ path, dir: false }));
    return found.map((path) => {
      const cut = path.lastIndexOf("/") + 1, cur = this.active && path === this.cursor;
      return h_flex().id(`match-${path}`).when(cur, el => el.border(1).border_color(t.accent)).h(28).flex_none().px(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => this.reveal(path, cx))
        .child(svg("mods/herdr-bots-files/file.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_none().child(path.slice(cut)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(path.slice(0, Math.max(0, cut - 1))));
    });
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      (this.visible ??= []).push({ path, dir: entry.dir });
      const cur = this.active && path === this.cursor;
      out.push(h_flex().id(`file-${path}`).when(cur, el => el.border(1).border_color(t.accent)).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
        .child(entry.dir ? svg(`mods/herdr-bots-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/herdr-bots-files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    this.active = this.handle.is_focused();
    if (!this.active) { held = null; this.last = here(); }
    if (key() !== this.context?.key) this.refresh(cx);
    const t = theme();
    this.visible = [];
    const found = this.file ? null : this.matches();
    const tree = this.file ? [] : found ? this.matchRows(found, t) : this.rows("", 0, [], t);
    if (this.active && !this.visible.some((x) => x.path === this.cursor)) this.cursor = this.visible[0]?.path;
    return v_flex().id("files").track_focus(this.handle)
      .on_key_down((e, cx) => { if (this.vimKey(e, cx)) cx.stop_propagation(); })
      .size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null); cx.notify(); }).child("←")))
        .child(div().flex_none().min_w(16).h(16).px(3).rounded(4).flex().items_center().justify_center().bg(this.active ? t.accent : t.raised).text_size(10.5).font_semibold().text_color(this.active ? t.accent_foreground : t.muted).child(String(numberOf((x) => x.kind === "files"))))
        .child(div().font_semibold().text_color(this.active ? t.accent : t.foreground).child(this.pending && this.active ? "Files  ctrl-w…" : "Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? "")))
      .when(!this.file && (this.filtering || Boolean(this.query)), el => el.child(h_flex().h(30).flex_none().px(14).gap(6).items_center().border_b(1).border_color(t.border).text_size(12.5)
        .child(div().text_color(t.accent).child("/"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child((this.query ?? "") + (this.filtering ? "▏" : "")))
        .child(div().text_size(11).text_color(t.dim).child(this.all?.files === null ? "indexing…" : this.query ? `${Math.min(this.matchCount ?? 0, MATCHES)}/${this.matchCount ?? 0}` : "type to filter"))))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(tree)
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code ? Editor.new(this.code).flex_1().min_h(0) : div().p(12).text_color(t.dim).child(this.fileError || "Loading file…")));
  }
}
