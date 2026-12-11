# Herdr Bots

A keyboard-first Herdr layout for living with many agents. The sidebar's top
section is **Bots**: permanent, named agents with Pokémon faces whose
expression follows their status, each with its own folder, agent command,
machine and optional cron schedule. Below the Bots are Spaces and Agents. The work area has a
tab bar, card-framed panes with a Claude Code context meter in every header,
an optional Files / Changes panel and a status bar with Claude usage. Every
list and pane sits on one navigation ring: `ctrl-h/j/k/l` walks it (through
Neovim splits too), `ctrl-w` and `cmd-k` open Neovim-style window and leader
menus, `cmd-p` opens a Telescope-style finder.

![Herdr Bots](preview.png)

## What you see

Left to right, top to bottom (sizes at zoom 1):

- **Sidebar** (268 px, `chrome` background, resizable 44–480, 1 px `border`
  divider to the work area). Below 160 px every sidebar mod draws a compact
  rail of avatars; the fold button switches between the rail and the last width.
  - **Brand row** (46 px): the Herdr mark and name, a search button (opens the
    shipped `picker`) and the fold button. On macOS it leaves room for the
    traffic lights (`titlebar: none`, `traffic_lights: [12, 16]`).
  - **Bots** (weight 1, min 31): numbered heading `1 Bots ⌄` with a `+`. Each
    bot is a 46 px rounded portrait, its name, an optional machine badge
    (`build-box`) and a status line: `working…` in `working` blue, `N needs you` in `blocked` amber (`done` green when the news is only a
    finished, unread chat), `idle · 3m` / `asleep` in `idle` grey, plus
    ` · next Mon 09:00` when scheduled. Its chats (the space's tabs) are
    indented rows under it with age and a status dot or spinner. The selected chat has a
    `selected` background.
  - **Spaces** (weight 1, min 31) and **Agents** (weight 1, min 42): numbered,
    foldable sections (`2 Spaces ›`, `3 Agents ›`). Spaces shows colored
    avatars, worktrees nested under their checkout, and branch and ahead/behind only
    where unusual. Spaces linked to a bot are hidden here. Agents can be
    viewed by priority or grouped by space. A parent agent shows its
    most urgent sub-agent's status.
  - **Footer** (69 px): Settings and Add machine rows.
- **Work column** on `canvas` (#16161e in Tokyo Night):
  - **Tab bar** (42 px, shipped `tabs` mod): program icon + tab name, a
    spinner while working, an amber dot when blocked; `+`, Files and Changes
    toggles on the right.
  - **Body** (8 px padding): the active tab's panes as cards (8 px gap,
    radius 10, `background` fill, 1 px `border`, 1 px `accent` when focused,
    framed even when alone). Terminal padding is 14 × 12. Each pane has a 30 px
    `herdr-bots-pane` header: window number badge (accent when focused), program
    icon, agent or title, folder (dim), and for Claude Code a context meter
    (bar + %, amber past half) and status spinner. Split, zoom and close
    buttons appear on hover.
  - **Right panel** (368 px, 280–900, hidden by default): a stack with
    `herdr-bots-files` (lazy tree + read-only preview of the focused pane's folder)
    and `herdr-bots-changes` (changed files with +/− counts, a diff, commit box).
  - **Status bar** (28 px, `herdr-bots-status`): machine, branch, agent count with
    `· N needs you` in amber. On the right: the Claude 5-hour and weekly usage bars
    with reset times, and the palette hint `⌘⇧; commands`.
  - **herdr-bots-nav** (0 px block): invisible; it receives the navigation keys.

## How it behaves

- **Agent status**: working = blue spinner / `working…`; blocked = amber dot,
  `needs you`, counted in the status bar; done = green until looked at, then
  idle; idle = grey, with time since. A bot's face follows its most urgent chat:
  Determined (working), Worried (needs you: blocked or unread), Joyous (idle), Normal otherwise
  or when that face doesn't exist.
- **Bots**: click a sleeping bot to wake it: a new space on its machine named after it,
  running its `agent` (default `["claude"]`) in its `folder` (default
  `~/.herdr/bots/<id>`). Clicking a chat shows it. `cmd-shift-t` in a bot's
  space opens a new chat with its agent and folder, and `cmd-t` opens a shell
  there. The `+` asks for a name and adds a bot with a random free Pokémon.
  Right-click: New chat, Mark as read/unread, Move to folder…, Move to
  machine… (rsyncs the home), Attach a space…, Unlink space, Delete bot…
  (the home goes to the Trash), Edit bots.json. A bot with `schedule` (cron,
  local time) and `task` gets a new background chat with that task each time it's due. A run
  missed while Herdr was closed fires once. `bots.json` is reread every 2 s.
- **Ring navigation** (`ctrl-h/j/k/l`): moves focus between Bots, Spaces,
  Agents, the panes and the right panel, and wraps at the edges. In a Neovim pane it
  first moves between nvim splits (needs `extras/nvim/herdr-nav.lua`).
  Lists take `j/k` and Enter when focused. Section and pane numbers are the ring
  positions.
- **`ctrl-w`** popup (Neovim window keys): `h j k l` focus, `H J K L` swap,
  `v s` split, `q c` close, `o` zoom, `1-9` go to window n, `:` palette.
- **`cmd-k`** leader popup: `t` new tab, `n p` next/prev tab, `1-9` tab,
  `q` close tab, `r R` rename tab/space, `N P` next/prev space, `g` git…,
  `w` worktree… (shipped `worktree` dialog), `f` find… (telescope), `a s e`
  focus agents/spaces/sidebar, `b` toggle sidebar, `:` palette.
- **`cmd-p`** telescope over files (`ctrl-n/p` or `ctrl-j/k` move, `ctrl-v`
  split right, `ctrl-x` split down, `ctrl-t` new tab, `tab` switches source:
  files, grep, agents, spaces). `cmd-shift-f` opens it on grep (rg, smart case).
- **`ctrl-tab` / `ctrl-shift-tab`**: cycle the 5 most recently focused
  agents in a switcher window (`herdr-bots-recent-agents`); releasing ctrl picks.
- **Other keys**: `cmd-]` / `cmd-[` next/prev agent, `cmd-shift-]` /
  `cmd-shift-[` tabs, `cmd-alt-]` / `cmd-alt-[` spaces, `cmd-1..9` tab,
  `ctrl-1..9` space, `cmd-d` / `cmd-shift-d` split, `cmd-shift-enter` zoom,
  `cmd-b` sidebar, `cmd-shift-p` or `cmd-shift-;` palette.
- **Usage**: clicking the status bar's usage opens `herdr-bots-claude-usage`, a
  popup with both windows, reset times and when the data was last updated.

## Built from

- **Layout** `layouts/herdr-bots.json` (cloned from `main`): root row (`canvas`,
  `titlebar: none`) → `sidebar` column [`brand` herdr-bots-chrome, `sidebar-lists`
  column [`bots` herdr-bots, `spaces` herdr-bots-spaces, `agents` herdr-bots-agents],
  `sidebar-footer` herdr-bots-chrome `{footer: true}`] + `work` column [`tabs`
  (shipped tabs), `work-body` row [`main` `{tab: "active"}` with the pane
  style above and header `herdr-bots-pane`, `panel` column → `panel-body` stack
  [`files` herdr-bots-files, `changes` herdr-bots-changes]], `status` herdr-bots-status, `nav`
  herdr-bots-nav (0 px)]. Layout node ids (`sidebar`, `bots`, `spaces`, `agents`,
  `panel`, `panel-body`) are read by the mods, so keep them.
- **Mods**: `herdr-bots-chrome`, `herdr-bots-agents`, `herdr-bots-spaces`, `herdr-bots-files`,
  `herdr-bots-changes`, `herdr-bots-pane`, `herdr-bots-status` are clones of shipped mods
  (`workspace-chrome`, `agents`, `spaces`, `files`, `changes`, `pane`,
  `workspace-status`). Original: `herdr-bots`, `herdr-bots-nav`, `herdr-bots-window`,
  `herdr-bots-leader`, `herdr-bots-telescope`, `herdr-bots-recent-agents`, `herdr-bots-claude-usage`.
  `ring.js` (the shared navigation order, built from the layout ids) is copied into
  each mod that needs it, because mods can't import across folders.
- **Shared state**: `bots.spaces` (bot id → space id), `bots.chat`,
  `bots.hidden`, `bots.do`, `bots.rev`, `bots.runs`; `kbd.<mod>` (which list holds
  the keyboard) and `kbd.at`; `nav.from`, `nav.goto`, `nav.recent`; `fold`;
  `sidebar.width`.
- **Commands used**: `space.new`, `tab.new`, `pane.go`, `pane.swap`,
  `pane.split`, `pane.zoom`, `layout.toggle`/`show`/`hide`/`resize`/`select`,
  `mod.open`, `agent.focus`, `terminal.peek`; `setAgentOrder` from the agents list.
- **Programs**: `git` (files, changes, spaces), `rg` (telescope grep), `hc`
  (bots, nav, telescope), `rsync` (moving a bot between machines), `nvim`
  `--remote-expr` over `~/.local/state/herdr-nvim/<pid>.sock`.
- **Claude usage**: `mods/herdr-bots-claude-usage/tap.sh` is a Claude Code
  `statusLine` command. It writes `data/herdr-bots-claude-usage/usage.json` (rate
  limits) and `context/<HC_TERMINAL_ID>.json` (context use), then prints
  `cship`'s line, or a plain one if `cship` isn't installed. Needs `jq`.
- **Art**: PMDCollab SpriteCollab portraits for Pokémon 1–151 (Normal,
  Determined, Joyous, Worried), downloaded by `portraits/fetch.sh`
  (CC BY-NC 4.0, not committed). Lucide-style SVG icons in each mod.
- **Theme**: `themes/tokyonight.json`. The layout sets no theme of its own,
  so pick Tokyo Night in Settings or use any theme.

## Watch out

- Mod names appear in code: `herdr-bots-nav` and `herdr-bots-window` list the lists by
  mod name (`kbd.<mod>`), and `keys.json` targets `herdr-bots-nav.*` and
  `herdr-bots-telescope.*`. Rename a mod and you must update all of these.
- Herdr does not hot-reload symlinked mod folders: copy them (`install.sh`,
  `--watch` while editing).
- Without the portraits, bots fall back to their `picture` (an image path)
  or an initial.
- `herdr-bots-status/usage.js` is a copy of `herdr-bots-claude-usage/usage.js`; keep
  them in sync.
- The Neovim integration is optional, but without it `ctrl-h/j/k/l` inside
  nvim leaves the pane instead of moving between splits.
- `cmd-k`, `ctrl-w` and `ctrl-h/j/k/l` are taken from terminal programs (`ctrl-w`
  deletes a word in shells, `ctrl-l` clears). Remove those bindings if you
  rely on them.
- Built and tested on macOS; the rail and brand row assume macOS traffic
  lights, and moving a bot's home uses `~/.Trash` locally.

## Done when

- `herdr-app check` passes for every `mods/herdr-bots*` folder, and
  `node --test mods/herdr-bots/lib.test.mjs` passes.
- `layout.switch {name: "herdr-bots"}` shows the sidebar with Bots, Spaces and Agents, the tab bar,
  a framed pane with its header, and the status bar, with no `layout.error`.
- Adding a bot with `+` writes it to `bots.json`; clicking it opens a space
  running `claude` in `~/.herdr/bots/<id>`, and its face turns Determined
  while the agent works.
- `ctrl-l` from the Bots list lands in the pane; `ctrl-h` from the leftmost
  pane lands back in a sidebar list; inside nvim with the plugin it moves
  between nvim splits first.
- `cmd-p` lists the repo's files and opens the chosen one; `cmd-k` then `t` opens a tab.
- With `tap.sh` as the statusLine, the pane header shows a context % for
  Claude Code panes and the status bar shows the 5-hour and weekly usage.
