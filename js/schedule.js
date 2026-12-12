// Pure schedule helpers, shared by the UI and the tests (no DOM access here).

export const TZ = "Europe/Berlin";
/** Congress days run from 06:00 to 06:00: a talk at 00:15 belongs to the day before, as in the Fahrplan. */
export const DAY_START_HOUR = 6;

const dayKeyFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dayLabelFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
});

/** "2026-12-27" for an instant: its congress day, in conference local time. */
export const dayKey = (ms) => dayKeyFmt.format(ms - DAY_START_HOUR * 3600000);
/** "10:20" for an instant, in conference local time. */
export const hhmm = (ms) => timeFmt.format(ms);
/** "Sun 27 Dec" for a day key. */
export const dayLabel = (key) =>
  dayLabelFmt.format(Date.parse(`${key}T12:00:00Z`));
/** "Workshop Room 1" -> "workshop-room-1", for links to a room. */
export const roomSlug = (room) =>
  room
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** All-day activities (villages) stay out of the timeline, overlap checks and calendar export. */
export const isTimed = (s) => s.kind !== "all-day";

/** Adds parsed timestamps and the congress day to each raw session, sorted by start then room. */
export function prepare(raw) {
  return raw
    .map((s) => {
      const startMs = Date.parse(s.start);
      const endMs = Date.parse(s.end);
      return {
        ...s,
        startMs,
        endMs,
        day: dayKey(startMs),
        minutes: Math.round((endMs - startMs) / 60000),
      };
    })
    .sort((a, b) => a.startMs - b.startMs || a.room.localeCompare(b.room));
}

/** Sorted day keys that have timed sessions. */
export function days(sessions) {
  return [...new Set(sessions.filter(isTimed).map((s) => s.day))].sort();
}

/** Timed sessions of a day grouped by start time: [{ startMs, sessions }]. */
export function slots(sessions, day) {
  const bySlot = new Map();
  for (const s of sessions) {
    if (!isTimed(s) || s.day !== day) continue;
    if (!bySlot.has(s.startMs)) bySlot.set(s.startMs, []);
    bySlot.get(s.startMs).push(s);
  }
  return [...bySlot]
    .sort(([a], [b]) => a - b)
    .map(([startMs, list]) => ({ startMs, sessions: list }));
}

/** Rooms in name order, each with its sessions in start order: [{ room, sessions }]. */
export function rooms(sessions) {
  const byRoom = new Map();
  for (const s of sessions) {
    if (!byRoom.has(s.room)) byRoom.set(s.room, []);
    byRoom.get(s.room).push(s);
  }
  return [...byRoom]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([room, list]) => ({
      room,
      sessions: list.sort((a, b) => a.startMs - b.startMs),
    }));
}

export const overlaps = (a, b) => a.startMs < b.endMs && b.startMs < a.endMs;

/** Map of session id -> ids of other overlapping timed sessions with the given pick. */
export function conflicts(sessions, picks, pick = "must") {
  const chosen = sessions.filter((s) => isTimed(s) && picks[s.id] === pick);
  const result = new Map();
  for (const a of chosen) {
    const others = chosen
      .filter((b) => b !== a && overlaps(a, b))
      .map((b) => b.id);
    if (others.length) result.set(a.id, others);
  }
  return result;
}

const pickRank = { must: 0, maybe: 1 };

/**
 * What is on now and what starts next among the given sessions (input order is kept,
 * so pass `picked()` output to get Musts first). `next` holds every session at the
 * earliest upcoming start.
 */
export function nowNext(list, nowMs) {
  const current = list.filter((s) => s.startMs <= nowMs && nowMs < s.endMs);
  const upcoming = list.filter((s) => s.startMs > nowMs);
  const nextStart = Math.min(...upcoming.map((s) => s.startMs));
  const next = upcoming.filter((s) => s.startMs === nextStart);
  return { current, next };
}

/** Sessions the user picked as Must or Maybe, Musts first within equal start times. */
export function picked(sessions, picks) {
  return sessions
    .filter((s) => picks[s.id] === "must" || picks[s.id] === "maybe")
    .sort(
      (a, b) =>
        a.startMs - b.startMs || pickRank[picks[a.id]] - pickRank[picks[b.id]],
    );
}

/**
 * A day of "My picks": the slots with picked sessions, `{ startMs, sessions }`, and between them
 * the slots where nothing is picked, merged into gaps: `{ gap: true, startMs, lastStartMs, options }`.
 * Start times are staggered, so a slot is only part of a gap when no pick is still running then.
 */
export function agenda(sessions, picks, day) {
  const running = picked(sessions, picks).filter(isTimed);
  const items = [];
  let gap = null;
  for (const { startMs, sessions: list } of slots(sessions, day)) {
    const chosen = picked(list, picks);
    if (chosen.length) {
      items.push({ startMs, sessions: chosen });
      gap = null;
    } else if (
      !running.some((s) => s.startMs <= startMs && startMs < s.endMs)
    ) {
      if (!gap) {
        gap = { gap: true, startMs, lastStartMs: startMs, options: 0 };
        items.push(gap);
      }
      gap.lastStartMs = startMs;
      gap.options += list.length;
    }
  }
  return items;
}

/** Case-insensitive match of every search word against title, speakers, tracks, room and abstract. */
export function matches(s, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = [
    s.title,
    s.room,
    ...s.tracks,
    ...s.speakers.map((p) => p.name),
    s.description.replace(/<[^>]+>/g, " "),
    s.details.replace(/<[^>]+>/g, " "),
  ]
    .join(" ")
    .toLowerCase();
  return words.every((w) => haystack.includes(w));
}
