# Herdr Bots: your new friendly work companions

A keyboard-driven layout for the [Herdr](https://herdr.dev) desktop app: a sidebar with
**Bots** (permanent, pictured agent spaces), Spaces and Agents; a tab bar with Files and
Changes panels; pane headers with Claude Code context use; a status bar with Claude usage;
vim-style `ctrl-h/j/k/l` navigation across lists, panes and Neovim splits; a `cmd-p`
telescope picker and a `cmd-k` leader menu.

![Herdr Bots: Bots with Pokémon faces, a working Claude Code pane and the Changes panel](preview.png)

## Install

```sh
git clone https://github.com/talo242/herdr-talo && cd herdr-talo
./install.sh --keys --portraits
herdr-app do layout.switch '{"name":"herdr-bots"}'
```

- `--keys` merges `keys.json` into yours (your existing bindings win; clashes are listed).
- `--portraits` downloads the bots' faces (Pokémon portraits from PMDCollab, CC BY-NC 4.0;
  see `mods/herdr-bots/portraits/CREDITS.md`). They aren't redistributed here.
- `--watch` re-copies on every change, for hacking on this repo.

### Optional extras
- **Claude usage**: set Claude Code's statusLine to
  `~/.config/herdr-app/mods/herdr-bots-claude-usage/tap.sh` (needs `jq`; runs `cship` after if installed).
- **Neovim**: copy `extras/nvim/herdr-nav.lua` into `~/.config/nvim/plugin/` so
  `ctrl-h/j/k/l` moves between nvim splits before leaving nvim.

## What it runs
Mods are trusted code. These run programs on your machine: `herdr-bots` (hc, rsync),
`herdr-bots-files` / `herdr-bots-changes` / `herdr-bots-spaces` (git), `herdr-bots-telescope` (rg, git, hc),
`herdr-bots-nav` (hc, nvim). `herdr-bots` reads and writes `~/.config/herdr-app/bots.json`.
Nothing reaches the network except `portraits/fetch.sh`.
