// Generic iCalendar (RFC 5545) export of picked sessions, built entirely in the browser.

import { isTimed, picked } from "./schedule.js";

const VENUE = "Hamburg Messe";

/** Escapes a TEXT property value. */
export function escapeText(value) {
  return (
    String(value)
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      // Every line break, a lone CR included, so that a note can never start a new property.
      .replace(/\r\n|\r|\n/g, "\\n")
      // Other control characters are not allowed in TEXT values.
      .replace(/(?!\t)\p{Cc}/gu, "")
  );
}

const utf8Length = (ch) => {
  const cp = ch.codePointAt(0);
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
};

/** Folds a content line to at most 75 octets per physical line, never splitting a character. */
export function fold(line) {
  const parts = [];
  let current = "";
  let size = 0;
  let limit = 75;
  for (const ch of line) {
    const n = utf8Length(ch);
    if (size + n > limit) {
      parts.push(current);
      current = "";
      size = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** 20261212T100000Z */
export const utcStamp = (ms) =>
  new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

/**
 * Builds an .ics file for the picked timed sessions (all-day activities are left out).
 * Options: includeMaybe (default true), alarmMinutes (0 = no reminder), now (ms, for DTSTAMP).
 */
export function buildIcs(
  sessions,
  state,
  { includeMaybe = true, alarmMinutes = 10, now = Date.now() } = {},
) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ccc-2026//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:40C3",
  ];
  for (const s of picked(sessions, state.picks).filter(isTimed)) {
    const pick = state.picks[s.id];
    if (pick === "maybe" && !includeMaybe) continue;
    const description = [
      s.speakers.length &&
        `Speakers: ${s.speakers.map((p) => p.name).join(", ")}`,
      s.tracks.length && `Tracks: ${s.tracks.join(", ")}`,
      state.notes[s.id] && `Note: ${state.notes[s.id]}`,
      s.url,
    ]
      .filter(Boolean)
      .join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${s.id}@ccc-2026`,
      `DTSTAMP:${utcStamp(now)}`,
      `DTSTART:${utcStamp(s.startMs)}`,
      `DTEND:${utcStamp(s.endMs)}`,
      `SUMMARY:${escapeText(pick === "maybe" ? `[Maybe] ${s.title}` : s.title)}`,
      `LOCATION:${escapeText(`${s.room}, ${VENUE}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      `URL:${s.url}`,
      `STATUS:${pick === "maybe" ? "TENTATIVE" : "CONFIRMED"}`,
    );
    if (alarmMinutes > 0) {
      lines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeText(s.title)}`,
        `TRIGGER:-PT${alarmMinutes}M`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
