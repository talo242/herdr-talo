import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "./lib.js";

test("parseBots: missing and invalid", () => {
  assert.deepEqual(L.parseBots(null), { bots: [], errors: ["bots.json not found"] });
  const r = L.parseBots("{");
  assert.equal(r.bots.length, 0);
  assert.ok(r.errors[0].startsWith("bots.json: "));
});

test("parseBots: defaults", () => {
  assert.deepEqual(L.parseBots('{"bots":[{"id":"o11y","name":"o11y"}]}').bots[0],
    { id: "o11y", name: "o11y", picture: null, folder: null, agent: ["claude"], pokemon: null, machine: null, schedule: null, task: null, cron: null });
});

test("parseBots: duplicate id and missing name skipped", () => {
  const r = L.parseBots('{"bots":[{"id":"a","name":"A"},{"id":"a","name":"B"},{"id":"c"}]}');
  assert.deepEqual(r.bots.map((b) => b.name), ["A"]);
  assert.equal(r.errors.length, 2);
});

test("botFolder", () => {
  assert.equal(L.botFolder({ id: "o11y", folder: null }, "/Users/t"), "/Users/t/.herdr/bots/o11y");
  assert.equal(L.botFolder({ id: "x", folder: "~/www/x" }, "/Users/t"), "/Users/t/www/x");
  assert.equal(L.isDefaultFolder({ folder: null }), true);
});

test("resolveSpace", () => {
  assert.equal(L.resolveSpace("a", { a: "s1" }, [{ id: "s2" }]), null);
  assert.equal(L.resolveSpace("a", { a: "s1" }, [{ id: "s1" }]), "s1");
});

test("botStatus", () => {
  const now = 10_000_000;
  assert.equal(L.botStatus(null, [], now).kind, "asleep");
  const sp = { id: "s1", tabs: [{ changed_at: now - 31 * 60e3 }] };
  assert.deepEqual(L.botStatus(sp, [{ space: "s1", status: "blocked" }, { space: "s1", status: "done" }, { space: "s2", status: "blocked" }], now), { kind: "needs", label: "2 needs you" });
  assert.deepEqual(L.botStatus(sp, [{ space: "s1", status: "working" }], now), { kind: "working", label: "working…" });
  assert.deepEqual(L.botStatus(sp, [{ space: "s1", status: "idle" }], now), { kind: "idle", label: "idle · 31m" });
  assert.deepEqual(L.botStatus({ id: "s1", tabs: [{ changed_at: null }] }, [], now), { kind: "idle", label: "idle" });
});

test("ago", () => {
  assert.equal(L.ago(10e3), "<1m");
  assert.equal(L.ago(5 * 60e3), "5m");
  assert.equal(L.ago(3 * 3600e3), "3h");
  assert.equal(L.ago(2 * 86400e3), "2d");
});

test("newSpaceId", () => {
  assert.equal(L.newSpaceId(["a"], [{ id: "a" }, { id: "b" }]), "b");
  assert.equal(L.newSpaceId(["a"], [{ id: "a" }]), null);
});

test("starterClaudeMd", () => {
  assert.equal(L.starterClaudeMd("o11y"), "# o11y\nYou are o11y, one of Ricardo's Herdr bots. <job: edit me>\n");
});

test("setBotField", () => {
  const text = '{"bots":[{"id":"a","name":"A"},{"id":"b","name":"B"}]}';
  const out = JSON.parse(L.setBotField(text, "a", "folder", "/x"));
  assert.equal(out.bots[0].folder, "/x");
  assert.deepEqual(out.bots[1], { id: "b", name: "B" });
});

test("newSpaceId matches the bot's name (I3)", () => {
  const sp = [{ id: "a", name: "x" }, { id: "b", name: "Other" }, { id: "c", name: "o11y" }];
  assert.equal(L.newSpaceId(["a"], sp, "o11y"), "c");
  assert.equal(L.newSpaceId(["a"], sp.slice(0, 2), "o11y"), null);
});

test("hiddenSpaces only for defined bots with live spaces (I2)", () => {
  const bots = [{ id: "a" }];
  assert.deepEqual(L.hiddenSpaces(bots, { a: "s1", gone: "s2" }, [{ id: "s1" }, { id: "s2" }]), ["s1"]);
  assert.deepEqual(L.hiddenSpaces([], { a: "s1" }, [{ id: "s1" }]), []);
});

test("botStatus: missing folder (I4)", () => {
  assert.deepEqual(L.botStatus(null, [], 0, true), { kind: "missing", label: "folder missing" });
  assert.equal(L.botStatus(null, [], 0, false).kind, "asleep");
});

test("addBot: slug id, unique, keeps others", () => {
  const text = '{"bots":[{"id":"o11y","name":"o11y"}]}';
  const r = L.addBot(text, "Release Captain!", () => 0);
  assert.equal(r.id, "release-captain");
  assert.deepEqual(JSON.parse(r.text).bots, [{ id: "o11y", name: "o11y" }, { id: "release-captain", name: "Release Captain!", pokemon: 1 }]);
  assert.equal(L.addBot(text, "o11y").id, "o11y-2");
  assert.deepEqual(JSON.parse(L.addBot(null, "Bob", () => 0).text), { bots: [{ id: "bob", name: "Bob", pokemon: 1 }] });
  assert.equal(L.addBot(text, "🦊").id, "bot");
});

test("removeBot: drops only that bot", () => {
  const text = '{"bots":[{"id":"a","name":"A"},{"id":"b","name":"B"}]}';
  assert.deepEqual(JSON.parse(L.removeBot(text, "a")).bots, [{ id: "b", name: "B" }]);
  assert.deepEqual(JSON.parse(L.removeBot(text, "zz")).bots.length, 2);
});

test("parseBots keeps pokemon 1..151 only", () => {
  const r = L.parseBots('{"bots":[{"id":"a","name":"A","pokemon":25},{"id":"b","name":"B","pokemon":999}]}');
  assert.equal(r.bots[0].pokemon, 25);
  assert.equal(r.bots[1].pokemon, null);
});

test("pickPokemon skips used ones", () => {
  assert.equal(L.pickPokemon(new Set([1, 2]), () => 0), 3);
  assert.equal(L.pickPokemon(new Set(), () => 0.999), 151);
  const all = new Set(Array.from({ length: 151 }, (_, i) => i + 1));
  assert.ok(L.pickPokemon(all, () => 0.5) >= 1);
});

test("addBot avoids other bots' pokemon", () => {
  const text = '{"bots":[{"id":"a","name":"A","pokemon":1}]}';
  assert.equal(JSON.parse(L.addBot(text, "B", () => 0).text).bots[1].pokemon, 2);
});

test("faceFor: status to expression, Normal fallback", () => {
  const all = ["Normal", "Determined", "Joyous", "Worried"];
  assert.equal(L.faceFor("working", all), "Determined");
  assert.equal(L.faceFor("needs", all), "Worried");
  assert.equal(L.faceFor("idle", all), "Joyous");
  assert.equal(L.faceFor("asleep", all), "Normal");
  assert.equal(L.faceFor("asleep", ["Normal", "Worried"]), "Normal");
  assert.equal(L.faceFor("working", ["Normal"]), "Normal");
  assert.equal(L.faceFor("working", []), null);
});

test("portraitPath", () => {
  assert.equal(L.portraitPath(25, "Happy"), "mods/herdr-bots/portraits/0025/Happy.png");
});



test("parseFaceIndex: bundled index.json to id -> faces", () => {
  assert.deepEqual(L.parseFaceIndex('{"1":["Normal"],"2":[]}'), { 1: ["Normal"], 2: [] });
  assert.deepEqual(L.parseFaceIndex(null), {});
  assert.deepEqual(L.parseFaceIndex("{"), {});
});

test("parseBots: machine", () => {
  const r = L.parseBots('{"bots":[{"id":"a","name":"A","machine":"server"},{"id":"b","name":"B","machine":""},{"id":"c","name":"C","machine":3}]}');
  assert.deepEqual(r.bots.map((b) => b.machine), ["server", null, null]);
});

test("setBotFields: sets and removes", () => {
  const text = JSON.stringify({ bots: [{ id: "a", name: "A", folder: "/x" }, { id: "b", name: "B" }] });
  const doc = JSON.parse(L.setBotFields(text, "a", { machine: "server", folder: null }));
  assert.deepEqual(doc.bots[0], { id: "a", name: "A", machine: "server" });
  assert.deepEqual(doc.bots[1], { id: "b", name: "B" });
  assert.deepEqual(JSON.parse(L.setBotFields(L.setBotFields(text, "a", { machine: "server" }), "a", { machine: null })).bots[0],
    { id: "a", name: "A", folder: "/x" });
});

test("trashPath", () => {
  assert.equal(L.trashPath(null, "/Users/t", "x", 5), "/Users/t/.Trash/x-5");
  assert.equal(L.trashPath("server", "/home/t", "x", 5), "/home/t/.local/share/Trash/files/x-5");
});

test("rsyncPath", () => {
  assert.equal(L.rsyncPath(null, "/Users/t/.herdr/bots/x"), "/Users/t/.herdr/bots/x/");
  assert.equal(L.rsyncPath("server", "/home/t/.herdr/bots/x"), "server:/home/t/.herdr/bots/x/");
});

// Local-time dates, so these hold in any time zone.
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();

test("parseCron: fields, ranges, steps, aliases", () => {
  const c = L.parseCron("*/15 9-17 * * 1-5");
  assert.deepEqual([...c.min], [0, 15, 30, 45]);
  assert.equal(c.hour.size, 9);
  assert.deepEqual([...L.parseCron("@daily").hour], [0]);
  assert.ok(L.parseCron("0 0 * * 7").dow.has(0));
  assert.throws(() => L.parseCron("0 9 * *"), /5 fields/);
  assert.throws(() => L.parseCron("60 9 * * *"), /outside/);
  assert.throws(() => L.parseCron("0 9 * * mon"), /bad field/);
});

test("cronMatches: weekdays 9:00 (2026-11-26 is a Thursday)", () => {
  const c = L.parseCron("0 9 * * 1-5");
  assert.equal(L.cronMatches(c, new Date(at(2026, 11, 26, 9, 0))), true);
  assert.equal(L.cronMatches(c, new Date(at(2026, 11, 26, 9, 1))), false);
  assert.equal(L.cronMatches(c, new Date(at(2026, 11, 28, 9, 0))), false); // Saturday
});

test("cronMatches: both day fields restricted = either", () => {
  const c = L.parseCron("0 9 1 * 1");
  assert.equal(L.cronMatches(c, new Date(at(2026, 12, 1, 9, 0))), true);  // the 1st (Tue)
  assert.equal(L.cronMatches(c, new Date(at(2026, 11, 30, 9, 0))), true); // a Monday
  assert.equal(L.cronMatches(c, new Date(at(2026, 12, 2, 9, 0))), false);
});

test("lastDue / nextDue", () => {
  const c = L.parseCron("0 9 * * 1-5");
  // Wednesday 18:00 -> Thursday 10:00: Thursday 9:00 is due.
  assert.equal(L.lastDue(c, at(2026, 11, 25, 18, 0), at(2026, 11, 26, 10, 0)), at(2026, 11, 26, 9, 0));
  // Already ran at 9:00: nothing due.
  assert.equal(L.lastDue(c, at(2026, 11, 26, 9, 0), at(2026, 11, 26, 10, 0)), null);
  // Missed several days: only the latest is returned.
  assert.equal(L.lastDue(c, at(2026, 11, 20, 0, 0), at(2026, 11, 26, 10, 0)), at(2026, 11, 26, 9, 0));
  assert.equal(L.nextDue(c, at(2026, 11, 27, 10, 0)), at(2026, 11, 30, 9, 0)); // Fri -> Mon
});

test("parseBots: schedule", () => {
  const ok = L.parseBots('{"bots":[{"id":"a","name":"A","schedule":"0 9 * * 1-5","task":"go"}]}');
  assert.equal(ok.bots[0].task, "go");
  assert.ok(ok.bots[0].cron);
  const bad = L.parseBots('{"bots":[{"id":"a","name":"A","schedule":"0 9 * * 1-5"},{"id":"b","name":"B","schedule":"x","task":"t"}]}');
  assert.equal(bad.bots.length, 2);
  assert.equal(bad.bots[0].cron, null);
  assert.deepEqual(bad.errors.map((e) => e.split(":")[0]), ["a schedule", "b schedule"]);
});
