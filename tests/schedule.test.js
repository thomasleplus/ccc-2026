import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  agenda,
  conflicts,
  dayKey,
  dayLabel,
  days,
  hhmm,
  matches,
  nowNext,
  picked,
  prepare,
  roomSlug,
  rooms,
  slots,
} from "../js/schedule.js";

const data = JSON.parse(
  readFileSync(new URL("../data/sessions.json", import.meta.url), "utf8"),
);
const sessions = prepare(data.sessions);
const byTitle = (t) => sessions.find((s) => s.title.startsWith(t));
const slotAt = (time, day = "2026-12-28") =>
  slots(sessions, day).find((x) => hhmm(x.startMs) === time).sessions;

test("formats times in Hamburg time", () => {
  assert.equal(hhmm(Date.parse("2026-12-28T10:50:00Z")), "11:50");
  assert.equal(dayKey(Date.parse("2026-12-28T10:50:00Z")), "2026-12-28");
  assert.equal(dayLabel("2026-12-27"), "Sun 27 Dec");
  assert.equal(roomSlug("Workshop Room 1"), "workshop-room-1");
});

test("congress days run from 06:00 to 06:00", () => {
  assert.equal(dayKey(Date.parse("2026-12-28T23:30:00Z")), "2026-12-28"); // 00:30
  assert.equal(dayKey(Date.parse("2026-12-29T04:59:00Z")), "2026-12-28"); // 05:59
  assert.equal(dayKey(Date.parse("2026-12-29T05:00:00Z")), "2026-12-29"); // 06:00
  // Summer time, to prove the zone is applied: 06:30 in Berlin is 05:30 in UTC+1.
  assert.equal(dayKey(Date.parse("2026-07-10T04:30:00Z")), "2026-07-10");
});

test("groups all sessions by room", () => {
  const list = rooms(sessions);
  const names = list.map((r) => r.room);
  assert.deepEqual(
    names,
    [...names].sort((a, b) => a.localeCompare(b)),
  );
  assert.deepEqual(names, [
    "access",
    "distribute",
    "fork",
    "inspect",
    "modify",
  ]);
  assert.equal(new Set(names.map(roomSlug)).size, names.length);
  for (const { room, sessions: here } of list) {
    assert.ok(here.every((s) => s.room === room));
    assert.ok(
      here.every((s, i) => i === 0 || s.startMs >= here[i - 1].startMs),
    );
  }
  assert.equal(list.flatMap((r) => r.sessions).length, sessions.length);
});

test("says where every room is", () => {
  const described = new Map(data.rooms.map((r) => [r.room, r.about]));
  for (const { room } of rooms(sessions)) assert.ok(described.get(room), room);
  assert.equal(described.get("access"), "Hall A4");
  assert.equal(data.rooms[0].room, "access", "largest room first");
});

test("prepares the real data", () => {
  assert.deepEqual(days(sessions), [
    "2026-12-27",
    "2026-12-28",
    "2026-12-29",
    "2026-12-30",
  ]);
  for (const s of sessions) {
    assert.ok(s.endMs > s.startMs, s.title);
    assert.ok(
      s.url.startsWith("https://events.ccc.de/congress/2026/hub/event/"),
      s.title,
    );
    assert.ok(["English", "Deutsch"].includes(s.language), s.title);
  }
  const first = slots(sessions, "2026-12-27");
  assert.equal(hhmm(first[0].startMs), "11:00");
  assert.equal(first[0].sessions[0].title, "40C3: Opening Ceremony");
  assert.ok(
    first.every((slot, i) => i === 0 || slot.startMs > first[i - 1].startMs),
  );
  assert.ok(sessions.every((s) => s.kind === "talk"));
  assert.ok(!sessions.some((s) => s.room === "Späti x Komona"));
});

test("late-night sessions stay on the day they started", () => {
  const quiz = byTitle("Science Pub Quiz");
  assert.equal(quiz.start, "2026-12-29T00:25:00+01:00");
  assert.equal(quiz.day, "2026-12-28");
  const day2 = slots(sessions, "2026-12-28");
  assert.equal(day2.at(-1).sessions[0], quiz, "last slot of the day");
});

test("finds conflicts between overlapping Musts only", () => {
  const [a, b, c] = slotAt("13:25");
  const picks = { [a.id]: "must", [b.id]: "must", [c.id]: "maybe" };
  const result = conflicts(sessions, picks);
  assert.deepEqual(result.get(a.id), [b.id]);
  assert.deepEqual(result.get(b.id), [a.id]);
  assert.equal(result.has(c.id), false);
});

test("staggered sessions conflict, consecutive ones do not", () => {
  const ads = byTitle("Online Ads and Mercenary Spyware");
  const next = byTitle("Uncovering Global Exploitation");
  const lightning = byTitle("Lightning Talks – Tag 2");
  assert.equal(
    conflicts(sessions, { [ads.id]: "must", [next.id]: "must" }).size,
    0,
  );
  assert.deepEqual(
    conflicts(sessions, { [next.id]: "must", [lightning.id]: "must" }).get(
      next.id,
    ),
    [lightning.id],
  );
});

test("all-day activities never conflict", () => {
  const talk = byTitle("Online Ads and Mercenary Spyware");
  const [assembly] = prepare([
    {
      ...data.sessions[0],
      id: "ALLDAY",
      kind: "all-day",
      start: "2026-12-28T10:00:00+01:00",
      end: "2026-12-28T18:00:00+01:00",
    },
  ]);
  assert.equal(
    conflicts([assembly, talk], { [assembly.id]: "must", [talk.id]: "must" })
      .size,
    0,
  );
});

test("now/next follows picks, Musts first", () => {
  const at1100 = slotAt("11:00");
  const at1405 = slotAt("14:05");
  const picks = {
    [at1100[0].id]: "maybe",
    [at1100[1].id]: "must",
    [at1405[0].id]: "must",
  };
  const list = picked(sessions, picks);
  assert.deepEqual(
    list.slice(0, 2).map((s) => s.id),
    [at1100[1].id, at1100[0].id],
  );

  const during = nowNext(list, Date.parse("2026-12-28T10:20:00Z"));
  assert.deepEqual(
    during.current.map((s) => s.id),
    [at1100[1].id, at1100[0].id],
  );
  assert.deepEqual(
    during.next.map((s) => s.id),
    [at1405[0].id],
  );

  const after = nowNext(list, Date.parse("2026-12-31T09:00:00Z"));
  assert.deepEqual(after, { current: [], next: [] });
});

test("search matches every word across fields", () => {
  const s = byTitle("Hello Again");
  assert.ok(matches(s, ""));
  assert.ok(matches(s, "windows werling"));
  assert.ok(matches(s, "security hacking modify"));
  assert.ok(matches(s, "winbond"), "searches the details too");
  assert.ok(!matches(s, "windows bluetooth"));
});

test("My picks merges empty slots into gaps, and no gap while a pick runs", () => {
  const day = "2026-12-28";
  const all = slots(sessions, day);
  assert.deepEqual(agenda(sessions, {}, day), [
    {
      gap: true,
      startMs: all[0].startMs,
      lastStartMs: all.at(-1).startMs,
      options: all.reduce((n, x) => n + x.sessions.length, 0),
    },
  ]);

  const [talk] = slotAt("13:25");
  const [before, mine, after, ...rest] = agenda(
    sessions,
    { [talk.id]: "must" },
    day,
  );
  assert.deepEqual(rest, []);
  assert.equal(before.startMs, all[0].startMs);
  assert.ok(before.gap && before.lastStartMs < talk.startMs);
  assert.deepEqual(mine, { startMs: talk.startMs, sessions: [talk] });
  assert.ok(
    all.some((x) => x.startMs > talk.startMs && x.startMs < talk.endMs),
    "some slots start while the talk runs",
  );
  assert.ok(after.gap && after.startMs >= talk.endMs);
  assert.equal(after.lastStartMs, all.at(-1).startMs);
});
