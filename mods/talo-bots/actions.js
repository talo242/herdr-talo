// Bot side effects: homes, waking a bot's space, new chats, writing bots.json.
// A bot with `machine` lives on that machine: its home, checks and space are all there.
import { exec, run, spaces, shared, setShared, notify, home, appHome, readTextFile, writeTextFile } from "herdr";
import { botFolder, isDefaultFolder, newSpaceId, starterClaudeMd, parseBots, setBotField, setBotFields, addBot, removeBot, trashPath, rsyncPath } from "./lib.js";

export const botsPath = () => `${appHome()}/bots.json`;
export const links = () => shared("bots.spaces") ?? {};

// Home folders by machine (null = here). Remote ones are asked once, then known.
const homes = new Map();
export const knownHome = (machine) => (machine ? homes.get(machine) ?? null : home());
export async function homeOf(machine) {
  if (!machine) return home();
  if (homes.has(machine)) return homes.get(machine);
  const r = await exec("/bin/sh", ["-c", 'printf %s "$HOME"'], { on: machine });
  const h = r.stdout.trim();
  if (r.code !== 0 || !h) throw new Error(`no home folder on ${machine}`);
  homes.set(machine, h);
  return h;
}

// Run on the bot's machine; null when it can't be reached.
const on = (machine) => ({ on: machine ?? null });
const ok = async (machine, cmd, args) => (await exec(cmd, args, on(machine)).catch(() => null))?.code === 0;
const where = (machine) => (machine ? ` on ${machine}` : "");

export async function readBots() {
  const text = await readTextFile(botsPath()).catch(() => null);
  return { text, ...parseBots(text) };
}

// The bot's folder, created (with a starter CLAUDE.md) only when it's the default home.
// An explicit folder that's missing is an error: we never create it.
export async function ensureHome(bot) {
  const h = await homeOf(bot.machine).catch((e) => {
    notify({ title: `${bot.name}: can't reach ${bot.machine}`, body: String(e?.message ?? e), level: "error" });
    return null;
  });
  if (!h) return null;
  const dir = botFolder(bot, h);
  if (isDefaultFolder(bot)) {
    await exec("mkdir", ["-p", dir], on(bot.machine));
    await exec("/bin/sh", ["-c", '[ -e "$1" ] || printf %s "$2" > "$1"', "_", `${dir}/CLAUDE.md`, starterClaudeMd(bot.name)], on(bot.machine));
    return dir;
  }
  if (await ok(bot.machine, "test", ["-d", dir])) return dir;
  notify({ title: `${bot.name}: folder missing${where(bot.machine)}`, body: dir, level: "error" });
  return null;
}

// Whether the bot's explicit folder is missing: true / false, or null when its machine can't be asked.
export async function folderMissing(bot) {
  const h = await homeOf(bot.machine).catch(() => null);
  if (!h) return null;
  const r = await exec("test", ["-d", botFolder(bot, h)], on(bot.machine)).catch(() => null);
  return r ? r.code !== 0 : null;
}

const waking = new Set();

// A space for the bot, on its machine, with its first chat running.
// `run` (optional): { task, focus } for a scheduled run: the first chat gets the task, in the background.
export async function wake(bot, cx, run_ = null) {
  if (waking.has(bot.id)) return;
  waking.add(bot.id);
  try {
    const folder = await ensureHome(bot);
    if (!folder) return;
    const before = spaces().map((s) => s.id);
    // machine "": this computer.
    run("space.new", { name: bot.name, folder, argv: bot.agent, machine: bot.machine ?? "", ...(run_ ?? {}) });
    for (let i = 0; i < 50; i++) {
      const id = newSpaceId(before, spaces(), bot.name);
      if (id) { link(bot.id, id); return; }
      await cx.sleep(100);
    }
    notify({ title: `${bot.name}: couldn't find its new space`, level: "error" });
  } finally {
    waking.delete(bot.id);
  }
}

export async function newChat(bot, spaceId) {
  const folder = await ensureHome(bot);
  if (folder) run("tab.new", { space: spaceId, folder, argv: bot.agent });
}

// A scheduled run: a new chat with the bot's task, in its space (woken if asleep), not shown.
export async function runScheduled(bot, spaceId, cx) {
  if (spaceId) {
    const folder = await ensureHome(bot);
    if (!folder) return;
    run("tab.new", { space: spaceId, folder, argv: bot.agent, task: bot.task, focus: false });
  } else await wake(bot, cx, { task: bot.task, focus: false });
  notify({ title: `${bot.name} started its scheduled run`, body: bot.task, level: "info" });
}

export function link(botId, spaceId) {
  const next = { ...links() };
  if (spaceId) next[botId] = spaceId; else delete next[botId];
  setShared("bots.spaces", next);
}

// Append a new bot to bots.json (creating the file if needed); returns its id.
export async function addNew(name) {
  const text = await readTextFile(botsPath()).catch(() => null);
  const r = addBot(text, name);
  await writeTextFile(botsPath(), r.text, text);
  setShared("bots.rev", Date.now());
  return r.id;
}

// A default home to its machine's Trash (recoverable). Returns whether it went.
async function trashHome(bot, dir) {
  const h = await homeOf(bot.machine).catch(() => null);
  if (!h || !await ok(bot.machine, "test", ["-d", dir])) return false;
  const to = trashPath(bot.machine, h, bot.id, Date.now());
  if (bot.machine) await exec("mkdir", ["-p", to.slice(0, to.lastIndexOf("/"))], on(bot.machine)).catch(() => null);
  if (await ok(bot.machine, "mv", [dir, to])) return true;
  notify({ title: `${bot.name}: couldn't move its folder to the Trash${where(bot.machine)}`, body: dir, level: "error" });
  return false;
}

// Remove a bot: its bots.json entry and space link. Its space stays open as an ordinary space.
// A default home goes to the Trash (recoverable); a folder it was moved to is never touched.
export async function remove(bot) {
  const text = await readTextFile(botsPath());
  await writeTextFile(botsPath(), removeBot(text, bot.id), text);
  link(bot.id, null);
  setShared("bots.rev", Date.now());
  if (!isDefaultFolder(bot)) return;
  const h = await homeOf(bot.machine).catch(() => null);
  if (h) await trashHome(bot, botFolder(bot, h));
}

// The ssh target Herdr reaches a machine with (`hc machine ls`).
async function sshTarget(machine) {
  const r = await exec("hc", ["machine", "ls", "--json"]);
  const m = JSON.parse(r.stdout).machines?.find((x) => x.name === machine);
  if (!m || m.via) throw new Error(m ? `${machine} isn't reached with plain ssh` : `unknown machine ${machine}`);
  return m.target;
}

// Move a bot to another machine (null = here): copy its folder into the default home there,
// point bots.json at it and unlink its old space (which stays open in Spaces).
// A default home is then moved to the old machine's Trash; an explicit folder is left alone.
export async function moveToMachine(bot, to) {
  const from = bot.machine ?? null;
  to = to ?? null;
  if (from === to) return;
  const fail = (body) => notify({ title: `${bot.name}: couldn't move to ${to ?? "this Mac"}`, body, level: "error" });
  if (from && to) return fail("Move it to this Mac first: copying between two other machines isn't supported.");
  try {
    const src = await ensureHome(bot);
    if (!src) return;
    const dst = botFolder({ id: bot.id, folder: null }, await homeOf(to));
    if (await ok(to, "/bin/sh", ["-c", '[ -n "$(ls -A "$1" 2>/dev/null)" ]', "_", dst]))
      return fail(`${dst} already has files${where(to)}; empty or remove it first.`);
    await exec("mkdir", ["-p", dst], on(to));
    const target = await sshTarget(from ?? to);
    const r = await exec("rsync", ["-a", rsyncPath(from && target, src), rsyncPath(to && target, dst)], { timeout: 600000 });
    if (r.code !== 0) return fail((r.stderr || r.stdout).trim().slice(-400) || `rsync exited ${r.code}`);
    const text = await readTextFile(botsPath());
    await writeTextFile(botsPath(), setBotFields(text, bot.id, { machine: to, folder: null }), text);
    link(bot.id, null);
    setShared("bots.rev", Date.now());
    if (isDefaultFolder(bot)) await trashHome(bot, src);
    notify({ title: `${bot.name} moved to ${to ?? "this Mac"}`, body: "Its next chat starts there. The old space stays in Spaces until you close it.", level: "success" });
  } catch (e) {
    fail(String(e?.message ?? e));
  }
}

// Write one field of one bot; every copy re-reads on the bumped revision.
export async function setField(botId, field, value) {
  const text = await readTextFile(botsPath());
  await writeTextFile(botsPath(), setBotField(text, botId, field, value), text);
  setShared("bots.rev", Date.now());
}
