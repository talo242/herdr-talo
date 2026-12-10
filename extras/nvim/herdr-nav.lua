-- ctrl-h/j/k/l between splits. In Herdr its nav mod calls HerdrNavMove over this socket and moves panes at the edge.
for _, k in ipairs({ 'h', 'j', 'k', 'l' }) do
  vim.keymap.set({ 'n', 'x' }, '<C-' .. k .. '>', '<C-w>' .. k, { desc = 'Window ' .. k })
end

-- 1 = handled here, 0 = at the edge. Outside normal/visual mode the key keeps its usual meaning.
function _G.HerdrNavMove(k)
  if not vim.fn.mode():match('^[nvV\22]') then
    vim.api.nvim_input('<C-' .. k .. '>')
    return 1
  end
  local win = vim.api.nvim_get_current_win()
  vim.cmd.wincmd(k)
  return win ~= vim.api.nvim_get_current_win() and 1 or 0
end

if vim.env.HC_TERMINAL_SOCKET then
  -- Named after the TUI's pid: that's the terminal's foreground pid in herdr-core.
  local dir = vim.fn.expand('~/.local/state/herdr-nvim')
  vim.fn.mkdir(dir, 'p')
  local sock = ('%s/%d.sock'):format(dir, vim.uv.os_getppid())
  os.remove(sock)
  if pcall(vim.fn.serverstart, sock) then
    vim.api.nvim_create_autocmd('VimLeavePre', { callback = function() os.remove(sock) end })
  end
end

-- Telescope's Enter in Herdr: open the file here, at that line.
function _G.HerdrEdit(path, line)
  vim.cmd('stopinsert')
  vim.cmd.edit(vim.fn.fnameescape(path))
  pcall(vim.api.nvim_win_set_cursor, 0, { line, 0 })
  vim.cmd('normal! zz')
  return 1
end
