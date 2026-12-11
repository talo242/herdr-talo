// Pure bot logic: no imports, so `node --test lib.test.mjs` can run it.

// Bot faces: the first 151 Pokémon's PMDCollab portraits, one per expression, bundled in
// mods/herdr-bots/portraits (rebuilt by its fetch.sh; index.json says which faces each one has).
export const POKEMON = 151;
const pad = (id) => String(id).padStart(4, "0");
export const portraitPath = (id, emotion) => `mods/herdr-bots/portraits/${pad(id)}/${emotion}.png`;

// A random Pokémon not in `used` (any, once all 151 are taken).
export function pickPokemon(used, rand = Math.random) {
  const free = [];
  for (let id = 1; id <= POKEMON; id++) if (!used.has(id)) free.push(id);
  const from = free.length ? free : Array.from({ length: POKEMON }, (_, i) => i + 1);
  return from[Math.min(from.length - 1, Math.floor(rand() * from.length))];
}

// The expression for a bot's status, among the faces this Pokémon has (Normal when it lacks it).
const FACE = { working: "Determined", idle: "Joyous", needs: "Worried" };
export function faceFor(kind, have) {
  const want = FACE[kind] ?? "Normal";
  if (have.includes(want)) return want;
  return have.includes("Normal") ? "Normal" : null;
}

export function parseBots(text) {
  if (text == null) return { bots: [], errors: ["bots.json not found"] };
  let doc;
  try { doc = JSON.parse(text); } catch (e) { return { bots: [], errors: [`bots.json: ${e.message}`] }; }
  const list = Array.isArray(doc?.bots) ? doc.bots : null;
  if (!list) return { bots: [], errors: ['bots.json: expected { "bots": [...] }'] };
  const bots = [], errors = [], seen = new Set();
  list.forEach((b, i) => {
    if (typeof b?.id !== "string" || !b.id || typeof b.name !== "string" || !b.name) {
      errors.push(`bot ${i + 1}: needs "id" and "name"`);
      return;
    }
    if (seen.has(b.id)) { errors.push(`bot ${i + 1}: duplicate id "${b.id}"`); return; }
    seen.add(b.id);
    bots.push({
      id: b.id,
      name: b.name,
      picture: typeof b.picture === "string" ? b.picture : null,
      folder: typeof b.folder === "string" && b.folder ? b.folder : null,
      agent: Array.isArray(b.agent) && b.agent.length ? b.agent.map(String) : ["claude"],
      pokemon: Number.isInteger(b.pokemon) && b.pokemon >= 1 && b.pokemon <= POKEMON ? b.pokemon : null,
      // Another machine (a name from `hc machine ls`); null = this computer.
      machine: typeof b.machine === "string" && b.machine ? b.machine : null,
      ...scheduleOf(b, errors),
    });
  });
  return { bots, errors };
}

// A bot's optional schedule: "schedule" (cron) and "task" (the first message of each run).
// Invalid ones are reported and the bot stays, unscheduled.
function scheduleOf(b, errors) {
  if (b.schedule == null) return { schedule: null, task: null, cron: null };
  try {
    if (typeof b.schedule !== "string") throw new Error("must be a string");
    if (typeof b.task !== "string" || !b.task.trim()) throw new Error('needs a "task"');
    return { schedule: b.schedule, task: b.task, cron: parseCron(b.schedule) };
  } catch (e) {
    errors.push(`${b.id} schedule: ${e.message}`);
    return { schedule: null, task: null, cron: null };
  }
}

export function botFolder(bot, home) {
  if (!bot.folder) return `${home}/.herdr/bots/${bot.id}`;
  if (bot.folder === "~") return home;
  return bot.folder.startsWith("~/") ? `${home}/${bot.folder.slice(2)}` : bot.folder;
}

export const isDefaultFolder = (bot) => !bot.folder;

export function resolveSpace(botId, links, spaces) {
  const id = links?.[botId];
  return id && spaces.some((s) => s.id === id) ? id : null;
}

export function ago(ms) {
  const m = Math.floor(ms / 60e3);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export function botStatus(space, agents, now, missing = false) {
  if (!space) return missing ? { kind: "missing", label: "folder missing" } : { kind: "asleep", label: "asleep" };
  const mine = agents.filter((a) => a.space === space.id);
  const needs = mine.filter((a) => a.status === "blocked" || a.status === "done").length;
  if (needs) return { kind: "needs", label: `${needs} needs you` };
  if (mine.some((a) => a.status === "working")) return { kind: "working", label: "working…" };
  const at = Math.max(0, ...space.tabs.map((t) => t.changed_at ?? 0));
  return { kind: "idle", label: at ? `idle · ${ago(now - at)}` : "idle" };
}

// The space a wake made: new since `beforeIds` and, when given, carrying the bot's name
// (so a space made meanwhile by another wake or by hand isn't claimed).
export function newSpaceId(beforeIds, spaces, name = null) {
  const before = new Set(beforeIds);
  return spaces.find((s) => !before.has(s.id) && (name == null || s.name === name))?.id ?? null;
}

// Spaces the Spaces list should hide: those of bots still defined, while they're live.
export function hiddenSpaces(bots, links, spaces) {
  const live = new Set(spaces.map((s) => s.id));
  return bots.map((b) => links?.[b.id]).filter((id) => id && live.has(id));
}

export const starterClaudeMd = (name) =>
  `# ${name}\nYou are ${name}, one of Ricardo's Herdr bots. <job: edit me>\n`;

export function setBotField(text, id, field, value) {
  return setBotFields(text, id, { [field]: value });
}

// Several fields at once; null removes a field (the bot falls back to its default).
export function setBotFields(text, id, fields) {
  const doc = JSON.parse(text);
  for (const b of doc.bots ?? []) if (b.id === id)
    for (const [k, v] of Object.entries(fields)) { if (v == null) delete b[k]; else b[k] = v; }
  return JSON.stringify(doc, null, 2) + "\n";
}

// Where a removed home goes: the Mac's Trash here, the freedesktop Trash on another machine.
export function trashPath(machine, home, id, now) {
  return machine ? `${home}/.local/share/Trash/files/${id}-${now}` : `${home}/.Trash/${id}-${now}`;
}

// An rsync path: local as is, another machine's as `<ssh target>:<path>`.
export const rsyncPath = (target, path) => (target ? `${target}:${path}/` : `${path}/`);

// Append a bot named `name`; its id is a slug of the name, made unique, and it gets a random
// Pokémon no other bot has. `text` null = no file yet.
export function addBot(text, name, rand = Math.random) {
  const doc = text ? JSON.parse(text) : { bots: [] };
  doc.bots ??= [];
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "bot";
  const taken = new Set(doc.bots.map((b) => b.id));
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  doc.bots.push({ id, name, pokemon: pickPokemon(new Set(doc.bots.map((b) => b.pokemon)), rand) });
  return { id, text: JSON.stringify(doc, null, 2) + "\n" };
}

export function removeBot(text, id) {
  const doc = JSON.parse(text);
  doc.bots = (doc.bots ?? []).filter((b) => b.id !== id);
  return JSON.stringify(doc, null, 2) + "\n";
}



// mods/herdr-bots/portraits/index.json -> { id: faces[] }; unreadable = no faces (bots keep their pictures).
export function parseFaceIndex(text) {
  try { return JSON.parse(text) ?? {}; } catch { return {}; }
}

// ---- Schedules: 5-field cron in local time (min hour day-of-month month day-of-week) ----
// Fields take *, n, a-b, */s, a-b/s and comma lists; day-of-week 0-7 (0 and 7 = Sunday).
// Aliases: @hourly, @daily, @weekly. When both day fields are restricted, either may match (as cron).
const CRON_ALIAS = { "@hourly": "0 * * * *", "@daily": "0 0 * * *", "@weekly": "0 0 * * 0" };
const CRON_RANGE = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];

function cronField(text, [lo, hi]) {
  const out = new Set();
  for (const part of text.split(",")) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw new Error(`bad field "${text}"`);
    const a = m[1] === "*" ? lo : Number(m[2]);
    const b = m[1] === "*" ? hi : m[3] != null ? Number(m[3]) : m[4] != null ? hi : a;
    const step = m[4] != null ? Number(m[4]) : 1;
    if (a < lo || b > hi || a > b || step < 1) throw new Error(`"${part}" is outside ${lo}-${hi}`);
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}

// { min, hour, dom, month, dow, domAny, dowAny } or throws with why.
export function parseCron(expr) {
  const text = CRON_ALIAS[expr.trim()] ?? expr.trim();
  const f = text.split(/\s+/);
  if (f.length !== 5) throw new Error(`"${expr}": expected 5 fields`);
  const [min, hour, dom, month, dow] = f.map((x, i) => cronField(x, CRON_RANGE[i]));
  if (dow.has(7)) dow.add(0);
  return { min, hour, dom, month, dow, domAny: f[2] === "*", dowAny: f[4] === "*" };
}

export function cronMatches(c, d) {
  if (!c.min.has(d.getMinutes()) || !c.hour.has(d.getHours()) || !c.month.has(d.getMonth() + 1)) return false;
  const dom = c.dom.has(d.getDate()), dow = c.dow.has(d.getDay());
  if (c.domAny && c.dowAny) return true;
  if (c.domAny) return dow;
  if (c.dowAny) return dom;
  return dom || dow;
}

// The latest scheduled minute in (after, now], as ms, or null. Looks back at most 31 days.
export function lastDue(c, after, now) {
  const MIN = 60e3, stop = Math.max(Math.floor(after / MIN), Math.floor(now / MIN) - 31 * 1440);
  for (let m = Math.floor(now / MIN); m > stop; m--) if (cronMatches(c, new Date(m * MIN))) return m * MIN;
  return null;
}

// The next scheduled minute after `now`, as ms, or null within 31 days (for display).
export function nextDue(c, now) {
  const MIN = 60e3, start = Math.floor(now / MIN) + 1;
  for (let m = start; m < start + 31 * 1440; m++) if (cronMatches(c, new Date(m * MIN))) return m * MIN;
  return null;
}
