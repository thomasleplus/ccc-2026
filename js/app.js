// UI: hash routing, rendering and event handling. The DOM is built with createElement and
// text nodes; the only markup ever parsed is session abstracts, re-filtered through an allowlist.

import { buildIcs } from "./ics.js";
import {
  conflicts,
  dayKey,
  dayLabel,
  days,
  hhmm,
  isTimed,
  matches,
  nowNext,
  picked,
  prepare,
  roomSlug,
  rooms,
  slots,
} from "./schedule.js";
import {
  addAsMaybe,
  cleanName,
  decodeLink,
  emptyState,
  encodeLink,
  load,
  loadFriends,
  loadProfile,
  merge,
  newToMe,
  PICKS,
  save,
  saveFriends,
  saveProfile,
  shareOf,
  validate,
  validateShare,
} from "./store.js";

const main = document.getElementById("main");
const tabs = document.getElementById("tabs");
const banner = document.getElementById("nownext");

const PICK_LABELS = { must: "Must", maybe: "Maybe", skip: "Skip" };
const filters = {
  query: "",
  track: "",
  language: "",
  friend: "", // "" for everyone, "*" for any friend, or a friend's share ID
  hideSkipped: false,
};
let mineFilter = ""; // My picks: "" for Musts and Maybes, or "must" or "maybe" only

let sessions = [];
let roomInfo = new Map(); // room -> where it is, e.g. "Hall A4"
let byId = new Map();
let dayKeys = [];
let state = load();
let pendingImport = null; // { state, source } waiting for confirmation in the Data view
let friends = loadFriends(); // { [share ID]: { name, picks } }, received from share links
let profile = loadProfile(); // { id, name } for the user's own share links
let pendingShare = null; // { from, name, picks } waiting for confirmation in the Data view

// Debugging aid: "?now=2026-12-28T10:30" pretends the clock is frozen at that time (Hamburg time, UTC+1 in December).
const nowParam = new URLSearchParams(location.search).get("now");
const frozenNow = nowParam
  ? Date.parse(
      /Z|[+-]\d\d:\d\d$/.test(nowParam) ? nowParam : `${nowParam}+01:00`,
    )
  : NaN;
const now = () => (Number.isNaN(frozenNow) ? Date.now() : frozenNow);

// ---------- DOM helpers ----------

/** Flattens nested child lists and drops null/false, so `cond && node` can be used inline. */
const clean = (children) =>
  children.flat(Infinity).filter((c) => c != null && c !== false);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    el.setAttribute(name, value === true ? "" : value);
  }
  el.append(...clean(children));
  return el;
}

/** Replaces an element's content; always use this instead of replaceChildren. */
const fill = (el, ...children) => el.replaceChildren(...clean(children));

const RICH_TAGS = new Set([
  "P",
  "UL",
  "OL",
  "LI",
  "BR",
  "EM",
  "STRONG",
  "B",
  "I",
  "CODE",
  "PRE",
]);

/**
 * Rebuilds abstract HTML from allowlisted tags and plain text only. The only attribute that
 * survives is the href of a web link, which opens in a new tab.
 */
function richText(html) {
  const out = document.createDocumentFragment();
  const copy = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) to.append(node.data);
      else if (node.nodeType === Node.ELEMENT_NODE) {
        const href = node.tagName === "A" && node.getAttribute("href");
        if (href && /^https?:\/\//i.test(href))
          copy(node, to.appendChild(external(href)));
        else if (RICH_TAGS.has(node.tagName))
          copy(
            node,
            to.appendChild(document.createElement(node.tagName.toLowerCase())),
          );
        else copy(node, to);
      }
    }
  };
  copy(new DOMParser().parseFromString(html, "text/html").body, out);
  return out;
}

/** A link that opens in a new tab, or plain text when the URL is not a web URL. */
const external = (href, text, cls) =>
  /^https?:\/\//i.test(href)
    ? h(
        "a",
        { href, class: cls, target: "_blank", rel: "noopener noreferrer" },
        text,
      )
    : h("span", { class: cls }, text);
const slotCode = (ms) => hhmm(ms).replace(":", "");
const slotHref = (s) => `#/day/${s.day}/${slotCode(s.startMs)}`;
const roomHref = (room) => `#/rooms/${roomSlug(room)}`;
/** "Deutsch / English" -> ["Deutsch", "English"]. */
const languagesOf = (s) => (s.language ? s.language.split(" / ") : []);
const byName = ([, a], [, b]) => a.name.localeCompare(b.name);
/** [[share ID, friend]] of the friends who picked a session, by name. */
const friendsOf = (id) =>
  Object.entries(friends)
    .filter(([, f]) => f.picks[id])
    .sort(byName);
/** "9 Must · 5 Maybe" for the sessions of the schedule. */
const pickSummary = (picks) => {
  const known = Object.keys(picks).filter((id) => byId.has(id));
  const count = (p) => known.filter((id) => picks[id] === p).length;
  return `${count("must")} Must · ${count("maybe")} Maybe`;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function download(filename, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------- State ----------

function setPick(id, pick) {
  if (state.picks[id] === pick) delete state.picks[id];
  else state.picks[id] = pick;
  save(state);
  refreshPicks();
}

let noteTimer;
function setNote(id, text) {
  if (text.trim()) state.notes[id] = text;
  else delete state.notes[id];
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => save(state), 300);
  for (const flag of main.querySelectorAll(
    `.card[data-id="${CSS.escape(id)}"] .has-note`,
  ))
    flag.hidden = !state.notes[id];
}

function replaceState(next) {
  state = next;
  save(state);
}

// ---------- Session cards ----------

function sessionCard(s, { showDay = false } = {}) {
  const timed = isTimed(s);
  const when = `${showDay ? `${dayLabel(s.day)} · ` : ""}${timed ? "" : "All day · "}${hhmm(s.startMs)}–${hhmm(s.endMs)}`;
  const meta = [when, s.room, timed && `${s.minutes} min`]
    .filter(Boolean)
    .join(" · ");
  const badges = [s.language, s.format].filter(Boolean);

  const card = h(
    "article",
    { class: "card", "data-id": s.id },
    h(
      "details",
      {},
      h(
        "summary",
        {},
        h("span", { class: "meta" }, meta),
        h("span", { class: "title" }, s.title),
        s.subtitle && h("span", { class: "subtitle" }, s.subtitle),
        s.speakers.length > 0 &&
          h(
            "span",
            { class: "speakers" },
            s.speakers.map((p) => p.name).join(", "),
          ),
        h(
          "span",
          { class: "badges" },
          badges.map((b) => h("span", { class: "badge" }, b)),
          h(
            "span",
            { class: "badge has-note", hidden: !state.notes[s.id] },
            "✎ note",
          ),
          friendsOf(s.id).map(([, f]) =>
            h(
              "span",
              { class: `badge friend friend-${f.picks[s.id]}` },
              `${f.name}: ${PICK_LABELS[f.picks[s.id]]}`,
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "body" },
        s.tracks.length > 0 &&
          h(
            "p",
            { class: "tracks" },
            s.tracks.map((t) => h("span", { class: "chip" }, t)),
          ),
        s.description && richText(s.description),
        s.details && [h("h3", {}, "Details"), richText(s.details)],
        s.speakers.length > 0 && [
          h("h3", {}, "Speakers"),
          h(
            "ul",
            { class: "people" },
            s.speakers.map((p) =>
              h("li", {}, p.url ? external(p.url, p.name) : p.name),
            ),
          ),
        ],
        h(
          "label",
          { class: "note" },
          "My note",
          h(
            "textarea",
            {
              rows: 3,
              maxlength: 4000,
              "data-note": s.id,
              placeholder: "Private: stays on this device",
            },
            state.notes[s.id] ?? "",
          ),
        ),
        h(
          "p",
          { class: "links" },
          h(
            "a",
            { href: roomHref(s.room) },
            [s.room, roomInfo.get(s.room)].filter(Boolean).join(" · "),
          ),
          external(s.url, "Official session page ↗"),
        ),
      ),
    ),
    h(
      "div",
      { class: "picks", role: "group", "aria-label": "Pick" },
      PICKS.map((p) =>
        h(
          "button",
          {
            type: "button",
            class: `pick-${p}`,
            "data-pick": p,
            "aria-pressed": "false",
          },
          PICK_LABELS[p],
        ),
      ),
    ),
  );
  paintCard(card, conflicts(sessions, state.picks));
  return card;
}

function paintCard(card, clash) {
  const id = card.dataset.id;
  const pick = state.picks[id];
  for (const p of PICKS) card.classList.toggle(`is-${p}`, pick === p);
  card.classList.toggle("is-conflict", clash.has(id));
  for (const btn of card.querySelectorAll("[data-pick]"))
    btn.setAttribute("aria-pressed", String(btn.dataset.pick === pick));
}

/** Slot header summary: visible parallel sessions, and how many Musts/Maybes were picked. */
function paintSlots() {
  for (const slot of main.querySelectorAll("[data-slot]")) {
    const shown = [...slot.querySelectorAll(".card")].filter(
      (c) => !c.hidden,
    ).length;
    slot.querySelector(".slot-count").textContent =
      shown > 1 ? `${shown} in parallel` : "";
    const ids = [...slot.querySelectorAll(".card")].map((c) => c.dataset.id);
    const musts = ids.filter((id) => state.picks[id] === "must").length;
    const maybes = ids.filter((id) => state.picks[id] === "maybe").length;
    const status = slot.querySelector(".slot-status");
    status.className = `slot-status${musts > 1 ? " warn" : musts === 1 ? " ok" : ""}`;
    status.textContent =
      musts > 1
        ? `⚠ ${musts} Musts overlap`
        : [musts && "✓ Must picked", maybes && `${maybes} Maybe`]
            .filter(Boolean)
            .join(" · ");
  }
}

function refreshPicks() {
  const clash = conflicts(sessions, state.picks);
  for (const card of main.querySelectorAll(".card")) paintCard(card, clash);
  applyFilters();
  paintSlots();
  paintMineFilter();
  updateBanner();
}

// ---------- Views ----------

function renderDay(day, slot) {
  const tracks = [
    ...new Set(
      sessions
        .filter((s) => isTimed(s) && s.day === day)
        .flatMap((s) => s.tracks),
    ),
  ].sort();
  if (!tracks.includes(filters.track)) filters.track = "";
  const languages = [
    ...new Set(
      sessions.filter((s) => isTimed(s) && s.day === day).flatMap(languagesOf),
    ),
  ].sort();
  if (!languages.includes(filters.language)) filters.language = "";
  if (filters.friend !== "*" && !friends[filters.friend]) filters.friend = "";

  const timeline = h("ol", { class: "timeline" });
  for (const { startMs, sessions: list } of slots(sessions, day))
    timeline.append(slotItem(startMs, list, `slot-${slotCode(startMs)}`));

  fill(
    main,
    h(
      "form",
      { class: "filters", role: "search" },
      h("input", {
        type: "search",
        name: "query",
        value: filters.query,
        placeholder: "Search titles, speakers, abstracts…",
        "aria-label": "Search",
      }),
      h(
        "select",
        { name: "track", "aria-label": "Track" },
        h("option", { value: "" }, "All tracks"),
        tracks.map((t) =>
          h("option", { value: t, selected: t === filters.track }, t),
        ),
      ),
      languages.length > 1 &&
        h(
          "select",
          { name: "language", "aria-label": "Language" },
          h("option", { value: "" }, "All languages"),
          languages.map((l) =>
            h("option", { value: l, selected: l === filters.language }, l),
          ),
        ),
      Object.keys(friends).length > 0 &&
        h(
          "select",
          { name: "friend", "aria-label": "Picked by" },
          h("option", { value: "" }, "All sessions"),
          h(
            "option",
            { value: "*", selected: filters.friend === "*" },
            "Picked by any friend",
          ),
          Object.entries(friends)
            .sort(byName)
            .map(([from, f]) =>
              h(
                "option",
                { value: from, selected: from === filters.friend },
                `Picked by ${f.name}`,
              ),
            ),
        ),
      h(
        "label",
        { class: "toggle" },
        h("input", {
          type: "checkbox",
          name: "hideSkipped",
          checked: filters.hideSkipped,
        }),
        "Hide skipped",
      ),
    ),
    timeline,
    h(
      "p",
      { class: "empty", id: "no-match", hidden: true },
      "No session matches the filters.",
    ),
  );
  applyFilters();

  // Jump to the requested slot, or during the conference to the first slot that is not over yet.
  let target = slot && document.getElementById(`slot-${slot}`);
  if (!target && day === dayKey(now())) {
    const t = now();
    target = [...main.querySelectorAll("[data-slot]")].find((el) =>
      [...el.querySelectorAll(".card")].some(
        (c) => byId.get(c.dataset.id).endMs > t,
      ),
    );
  }
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
}

function applyFilters() {
  const form = main.querySelector(".filters");
  if (!form) return;
  let visible = 0;
  for (const slot of main.querySelectorAll("[data-slot]")) {
    let shown = 0;
    for (const card of slot.querySelectorAll(".card")) {
      const s = byId.get(card.dataset.id);
      card.hidden = !(
        matches(s, filters.query) &&
        (!filters.track || s.tracks.includes(filters.track)) &&
        (!filters.language || languagesOf(s).includes(filters.language)) &&
        (!filters.friend ||
          (filters.friend === "*"
            ? friendsOf(s.id).length > 0
            : friends[filters.friend]?.picks[s.id])) &&
        !(filters.hideSkipped && state.picks[s.id] === "skip")
      );
      if (!card.hidden) shown++;
    }
    slot.hidden = shown === 0;
    visible += shown;
  }
  main.querySelector("#no-match").hidden = visible > 0;
  paintSlots();
}

/** A time slot whose sessions sit side by side in a horizontally scrollable lane. */
function slotItem(startMs, list, id) {
  return h(
    "li",
    { class: "slot", id, "data-slot": startMs },
    h(
      "h2",
      { class: "slot-head" },
      h("span", { class: "slot-time" }, hhmm(startMs)),
      h("span", { class: "slot-count" }),
      h("span", { class: "slot-status" }),
    ),
    h(
      "div",
      { class: "lane" },
      list.map((s) => sessionCard(s)),
    ),
  );
}

function renderMine() {
  const all = picked(sessions, state.picks);
  // With a filter, the other kind of pick counts as no pick, gaps included.
  const picks = mineFilter
    ? Object.fromEntries(
        Object.entries(state.picks).filter(([, p]) => p === mineFilter),
      )
    : state.picks;
  const mine = picked(sessions, picks);
  const mineTimed = mine.filter(isTimed);
  const filterBar = h(
    "div",
    { class: "segmented", role: "group", "aria-label": "Show" },
    ["", "must", "maybe"].map((value) => {
      const b = button("", () => {
        mineFilter = value;
        renderMine();
      });
      b.dataset.show = value;
      b.setAttribute("aria-pressed", String(value === mineFilter));
      return b;
    }),
  );
  const sections = dayKeys.map((day) => {
    const timeline = h("ol", { class: "timeline" });
    for (const { startMs, sessions: list } of slots(sessions, day)) {
      const chosen = picked(list, picks);
      if (chosen.length) {
        timeline.append(slotItem(startMs, chosen));
        continue;
      }
      // Start times are staggered, so a slot is only a gap when no pick is still running then.
      if (mineTimed.some((s) => s.startMs <= startMs && startMs < s.endMs))
        continue;
      timeline.append(
        h(
          "li",
          { class: "slot gap" },
          h(
            "a",
            { href: `#/day/${day}/${slotCode(startMs)}` },
            `${hhmm(startMs)} · ${mineFilter ? `no ${PICK_LABELS[mineFilter]}` : "nothing picked"} · ${plural(list.length, "option")} →`,
          ),
        ),
      );
    }
    return h(
      "section",
      {},
      h("h2", { class: "day-head" }, dayLabel(day)),
      timeline,
    );
  });
  const allDay = mine.filter((s) => !isTimed(s));

  fill(
    main,
    all.length > 0 && filterBar,
    all.length === 0 &&
      h(
        "p",
        { class: "empty" },
        "Nothing picked yet. Mark sessions Must or Maybe in the day views.",
      ),
    all.length > 0 &&
      mine.length === 0 &&
      h("p", { class: "empty" }, `No ${PICK_LABELS[mineFilter]} picked yet.`),
    mine.length > 0 && sections,
    allDay.length > 0 &&
      h(
        "section",
        {},
        h("h2", { class: "day-head" }, "All day"),
        h(
          "div",
          { class: "cards" },
          allDay.map((s) => sessionCard(s)),
        ),
      ),
  );
  paintSlots();
  paintMineFilter();
  window.scrollTo(0, 0);
}

/** Counts on the My picks filter, kept up to date as picks change in the view. */
function paintMineFilter() {
  const count = (p) =>
    Object.keys(state.picks).filter(
      (id) => byId.has(id) && state.picks[id] === p,
    ).length;
  const counts = { must: count("must"), maybe: count("maybe") };
  counts[""] = counts.must + counts.maybe;
  for (const b of main.querySelectorAll(".segmented [data-show]")) {
    const value = b.dataset.show;
    b.textContent = `${value ? PICK_LABELS[value] : "All"} (${counts[value]})`;
  }
}

function renderAllDay() {
  fill(
    main,
    h(
      "p",
      { class: "hint" },
      "Open all day, drop in any time. These stay out of the timeline, the Now / Next banner and the calendar export.",
    ),
    h(
      "div",
      { class: "cards" },
      sessions.filter((s) => !isTimed(s)).map((s) => sessionCard(s)),
    ),
  );
  window.scrollTo(0, 0);
}

/** Room directory: where each room is, what is on now and next, and your picks there. */
function renderRooms(slug) {
  const t = now();
  const list = rooms(sessions);
  const target = list.find((r) => roomSlug(r.room) === slug)?.room;
  // Rooms in the data file's order (largest first), then any other room by name.
  const order = [...roomInfo.keys()];
  const rank = (room) =>
    order.includes(room) ? order.indexOf(room) : order.length;
  list.sort((a, b) => rank(a.room) - rank(b.room));

  const when = (s) =>
    s.day === dayKey(t)
      ? hhmm(s.startMs)
      : `${dayLabel(s.day)} ${hhmm(s.startMs)}`;
  const directory = list.map(({ room, sessions: here }) => {
    const { current, next } = nowNext(here, t);
    const mine = picked(here, state.picks);
    return h(
      "section",
      { class: `panel${room === target ? " attention" : ""}` },
      h("h2", {}, room),
      roomInfo.get(room) && h("p", { class: "hint" }, roomInfo.get(room)),
      current.length > 0 &&
        h(
          "p",
          {},
          `Now: ${current[0].title} · until ${hhmm(current[0].endMs)}`,
        ),
      next.length > 0 &&
        h("p", {}, `Next: ${next[0].title} · ${when(next[0])}`),
      !current.length &&
        !next.length &&
        h("p", { class: "hint" }, "Nothing more scheduled here."),
      mine.length > 0 &&
        h(
          "ul",
          { class: "room-picks" },
          mine.map((s) =>
            h(
              "li",
              {},
              h(
                "a",
                { href: isTimed(s) ? slotHref(s) : "#/allday" },
                h(
                  "span",
                  { class: `tag-${state.picks[s.id]}` },
                  PICK_LABELS[state.picks[s.id]],
                ),
                ` ${dayLabel(s.day)} ${hhmm(s.startMs)} · ${s.title}`,
              ),
            ),
          ),
        ),
    );
  });

  fill(
    main,
    target &&
      h("p", { class: "looking-for" }, "Looking for ", h("strong", {}, target)),
    h("h2", { class: "day-head" }, "Rooms"),
    h(
      "p",
      { class: "hint" },
      "For directions, use c3nav, the venue map linked from ",
      external("https://events.ccc.de/congress/2026/", "events.ccc.de"),
      ".",
    ),
    directory,
  );
  if (target)
    main.querySelector(".panel.attention")?.scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
}

function renderData() {
  const counts = Object.fromEntries(
    PICKS.map((p) => [
      p,
      Object.values(state.picks).filter((v) => v === p).length,
    ]),
  );
  const notes = Object.keys(state.notes).length;
  const knownIds = new Set(byId.keys());

  const importPanel =
    pendingImport &&
    (() => {
      const incoming = pendingImport.state;
      const n = Object.keys(incoming.picks).length;
      const m = Object.keys(incoming.notes).length;
      const finish = (next) => {
        if (next) replaceState(next);
        pendingImport = null;
        renderData();
        updateBanner();
      };
      return h(
        "section",
        { class: "panel attention" },
        h("h2", {}, "Import"),
        h(
          "p",
          {},
          `The ${pendingImport.source} contains ${n} pick${n === 1 ? "" : "s"} and ${m} note${m === 1 ? "" : "s"}.`,
        ),
        h(
          "div",
          { class: "row" },
          button(
            "Merge into mine",
            () => finish(merge(state, incoming)),
            "primary",
          ),
          button(
            "Replace mine",
            () =>
              confirm("Replace all your picks and notes?") && finish(incoming),
          ),
          button("Cancel", () => finish(null)),
        ),
      );
    })();

  const includeMaybe = h("input", { type: "checkbox", checked: true });
  const alarm = h(
    "select",
    {},
    [0, 5, 10, 15].map((m) =>
      h(
        "option",
        { value: m, selected: m === 10 },
        m ? `${m} min before` : "No reminder",
      ),
    ),
  );
  const fileInput = h("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
  });
  fileInput.addEventListener("change", async () => {
    const [file] = fileInput.files;
    if (!file) return;
    try {
      pendingImport = {
        state: validate(JSON.parse(await file.text()), knownIds),
        source: "file",
      };
    } catch {
      alert("That file is not a planner backup.");
    }
    renderData();
  });
  const linkBox = h("input", {
    class: "linkbox",
    readonly: true,
    hidden: true,
    "aria-label": "Transfer link",
  });

  fill(
    main,
    sharePanel(),
    importPanel,
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "My picks"),
      h(
        "p",
        { class: "stats" },
        `${counts.must} Must · ${counts.maybe} Maybe · ${counts.skip} Skip · ${notes} note${notes === 1 ? "" : "s"}`,
      ),
      h(
        "p",
        { class: "hint" },
        "Picks and notes are stored only in this browser. Nothing is sent anywhere.",
      ),
    ),
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "Calendar file (.ics)"),
      h(
        "p",
        { class: "hint" },
        "Downloads your picks as a standard calendar file to open with any calendar app. All-day activities are left out.",
      ),
      h(
        "div",
        { class: "row options" },
        h("label", { class: "toggle" }, includeMaybe, "Include Maybe"),
        h("label", { class: "field" }, "Reminder", alarm),
      ),
      h(
        "div",
        { class: "row" },
        button(
          "Download .ics",
          () =>
            download(
              "40c3.ics",
              "text/calendar",
              buildIcs(sessions, state, {
                includeMaybe: includeMaybe.checked,
                alarmMinutes: Number(alarm.value),
              }),
            ),
          "primary",
        ),
      ),
    ),
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "Backup and transfer"),
      h(
        "p",
        { class: "hint" },
        "Move picks between devices with a backup file or a link. The link carries your picks and notes " +
          "after the #, which browsers never send to the server, but anyone you send the link to can read them.",
      ),
      h(
        "div",
        { class: "row" },
        button("Download backup", () =>
          download(
            "40c3-picks.json",
            "application/json",
            JSON.stringify(state, null, 1),
          ),
        ),
        button("Import backup…", () => fileInput.click()),
        fileInput,
      ),
      h(
        "div",
        { class: "row" },
        button("Copy transfer link", async () => {
          linkBox.value = `${location.origin}${location.pathname}#import=${encodeLink(state)}`;
          linkBox.hidden = false;
          linkBox.select();
          try {
            await navigator.clipboard.writeText(linkBox.value);
          } catch {
            // The link stays selected in the box for a manual copy.
          }
        }),
      ),
      linkBox,
    ),
    shareSection(),
    h(
      "section",
      { class: "panel" },
      h("h2", {}, "Reset"),
      h(
        "div",
        { class: "row" },
        button(
          "Clear all picks and notes",
          () => {
            if (!confirm("Delete all picks and notes on this device?")) return;
            replaceState(emptyState());
            renderData();
            updateBanner();
          },
          "danger",
        ),
      ),
    ),
    h(
      "p",
      { class: "hint" },
      "Schedule data from the official 40C3 Fahrplan on events.ccc.de. All times are Hamburg time. " +
        "As in the Fahrplan, a day runs until 06:00 the next morning.",
    ),
  );
  window.scrollTo(0, 0);
}

/** Confirmation for a share link that was just opened. */
function sharePanel() {
  if (!pendingShare) return null;
  const share = pendingShare;
  const n = Object.keys(share.picks).length;
  const known = friends[share.from];
  // A friend who shares from a new device has a new share ID: offer to replace them by name.
  const [sameFrom] =
    (!known &&
      Object.entries(friends).find(
        ([, f]) => f.name.toLowerCase() === share.name.toLowerCase(),
      )) ||
    [];
  const finish = (keep, replaced) => {
    if (keep) {
      const name = (known ?? friends[replaced])?.name ?? share.name;
      if (replaced) delete friends[replaced];
      friends[share.from] = { name, picks: share.picks };
      saveFriends(friends);
    }
    pendingShare = null;
    renderData();
  };
  const name = known?.name ?? share.name;
  return h(
    "section",
    { class: "panel attention" },
    h("h2", {}, known ? `New picks from ${name}` : `Picks from ${name}`),
    h(
      "p",
      {},
      `${name} shared ${plural(n, "pick")} (${pickSummary(share.picks)})`,
      known ? `, which replace the ones ${name} shared before.` : ".",
    ),
    h(
      "p",
      { class: "hint" },
      "They are kept apart from your own picks: they show on the session cards, with a filter in the day views.",
    ),
    h(
      "div",
      { class: "row" },
      known
        ? button("Update", () => finish(true), "primary")
        : sameFrom
          ? [
              button(
                `Replace ${friends[sameFrom].name}'s earlier picks`,
                () => finish(true, sameFrom),
                "primary",
              ),
              button("Add as another friend", () => finish(true)),
            ]
          : button("Add", () => finish(true), "primary"),
      button("Cancel", () => finish(false)),
    ),
  );
}

/** Sharing the user's picks, and the friends' picks received so far. */
function shareSection() {
  const knownIds = new Set(byId.keys());
  const nameInput = h("input", {
    name: "name",
    value: profile.name,
    maxlength: 40,
    required: true,
    pattern: ".*\\S.*", // not only spaces
    autocomplete: "nickname",
  });
  const linkBox = h("input", {
    class: "linkbox",
    readonly: true,
    hidden: true,
    "aria-label": "Share link",
  });
  const status = h("p", { class: "hint", role: "status" });
  const form = h(
    "form",
    {},
    h(
      "div",
      { class: "row" },
      h("label", { class: "field" }, "Your name", nameInput),
      h("button", { type: "submit", class: "btn primary" }, "Share my picks"),
    ),
  );
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    profile.name = cleanName(nameInput.value);
    saveProfile(profile);
    const share = shareOf(state, profile);
    if (!share.must.length && !share.maybe.length) {
      status.textContent = "Pick sessions as Must or Maybe first.";
      return;
    }
    const url = `${location.origin}${location.pathname}#share=${encodeLink(share)}`;
    linkBox.value = url;
    linkBox.hidden = false;
    if (navigator.share) {
      try {
        await navigator.share({ title: `${profile.name}'s 40C3 picks`, url });
        status.textContent = "";
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
        // Sharing is not allowed here: fall back to copying.
      }
    }
    linkBox.select();
    try {
      await navigator.clipboard.writeText(url);
      status.textContent =
        "Link copied. Paste it into a message to your friends.";
    } catch {
      status.textContent = "Copy the link above and send it to your friends.";
    }
  });

  const list = Object.entries(friends).sort(byName);
  return h(
    "section",
    { class: "panel" },
    h("h2", {}, "Share with friends"),
    h(
      "p",
      { class: "hint" },
      "Sends a link with your name and your Must and Maybe picks, so friends see them next to theirs. " +
        "Notes and Skips stay private. The link is a snapshot: share again after changing your picks.",
    ),
    form,
    linkBox,
    status,
    list.length > 0 && [
      h("h3", {}, "Friends' picks"),
      h(
        "ul",
        { class: "friends" },
        list.map(([from, f]) => {
          const fresh = newToMe(state, f, knownIds).length;
          const add = button(
            fresh ? `Add ${fresh} as Maybe` : "All in my picks",
            () => {
              if (
                !confirm(
                  `Add ${plural(fresh, "session")} that ${f.name} picked to your picks as Maybe? Your own picks stay as they are.`,
                )
              )
                return;
              addAsMaybe(state, f, knownIds);
              save(state);
              renderData();
              updateBanner();
            },
          );
          add.disabled = fresh === 0;
          return h(
            "li",
            {},
            h("strong", {}, f.name),
            h("span", { class: "hint" }, ` · ${pickSummary(f.picks)}`),
            h(
              "div",
              { class: "row" },
              add,
              button("Rename", () => {
                const name = cleanName(prompt("Name", f.name) ?? "");
                if (!name) return;
                f.name = name;
                saveFriends(friends);
                renderData();
              }),
              button(
                "Remove",
                () => {
                  if (!confirm(`Remove ${f.name}'s picks from this device?`))
                    return;
                  delete friends[from];
                  saveFriends(friends);
                  renderData();
                },
                "danger",
              ),
            ),
          );
        }),
      ),
    ],
  );
}

function button(label, onClick, kind = "") {
  const b = h("button", { type: "button", class: `btn ${kind}`.trim() }, label);
  b.addEventListener("click", onClick);
  return b;
}

// ---------- Now / next banner ----------

function updateBanner() {
  if (!sessions.length) return;
  const t = now();
  const mine = picked(sessions, state.picks).filter(isTimed);
  const pool = mine.length ? mine : sessions.filter(isTimed);
  const { current, next } = nowNext(pool, t);

  const describe = (list) =>
    mine.length || list.length === 1
      ? `${list[0].title}${list.length > 1 ? ` (+${list.length - 1})` : ""} · ${list[0].room}`
      : `${list.length} sessions`;
  const startsIn = (ms) => {
    const min = Math.round((ms - t) / 60000);
    if (min >= 12 * 60) return `${dayLabel(dayKey(ms))} ${hhmm(ms)}`;
    return `${hhmm(ms)} · in ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`}`;
  };
  const row = (cls, label, list, when) =>
    h(
      "a",
      { class: `nn-row ${cls}`, href: slotHref(list[0]) },
      h("span", { class: "nn-label" }, label),
      h("span", { class: "nn-text" }, describe(list)),
      h("span", { class: "nn-when" }, when),
    );

  fill(
    banner,
    // Unpicked sessions end at staggered times, so a single "until" only fits picks or one session.
    current.length > 0 &&
      row(
        "now",
        "Now",
        current,
        mine.length || current.length === 1
          ? `until ${hhmm(current[0].endMs)}`
          : "",
      ),
    next.length > 0 && row("next", "Next", next, startsIn(next[0].startMs)),
    !current.length &&
      !next.length &&
      h(
        "p",
        {},
        mine.length ? "All your picked sessions are over." : "40C3 is over.",
      ),
    !mine.length &&
      next.length > 0 &&
      h("p", {}, "Pick sessions to see them here."),
  );
}

// ---------- Routing ----------

function renderTabs(active) {
  const items = [
    ...dayKeys.map((d) => [
      `#/day/${d}`,
      dayLabel(d).replace(/ \w+$/, ""),
      `day/${d}`,
    ]),
    ["#/mine", "My picks", "mine"],
    sessions.some((s) => !isTimed(s)) && ["#/allday", "All day", "allday"],
    ["#/rooms", "Rooms", "rooms"],
    ["#/data", "Data", "data"],
  ];
  fill(
    tabs,
    ...items
      .filter(Boolean)
      .map(([href, label, key]) =>
        h("a", { href, "aria-current": key === active ? "page" : null }, label),
      ),
  );
  tabs
    .querySelector("[aria-current]")
    ?.scrollIntoView({ inline: "nearest", block: "nearest" });
}

function takeImportLink() {
  try {
    const incoming = validate(
      decodeLink(location.hash.slice("#import=".length)),
      new Set(byId.keys()),
    );
    pendingImport = { state: incoming, source: "link" };
  } catch {
    alert("This import link is damaged.");
  }
  history.replaceState(
    null,
    "",
    `${location.pathname}${location.search}#/data`,
  );
}

function takeShareLink() {
  let share = null;
  try {
    share = validateShare(
      decodeLink(location.hash.slice("#share=".length)),
      new Set(byId.keys()),
    );
  } catch {
    // Reported below.
  }
  if (!share) alert("This share link is damaged.");
  else if (share.from === profile.id && profile.name)
    alert("This is your own share link: send it to your friends.");
  else pendingShare = share;
  history.replaceState(
    null,
    "",
    `${location.pathname}${location.search}#/data`,
  );
}

function route() {
  if (location.hash.startsWith("#import=")) takeImportLink();
  if (location.hash.startsWith("#share=")) takeShareLink();
  const [, view, arg, slot] =
    location.hash.match(/^#\/(\w+)(?:\/([\w-]+))?(?:\/(\d{4}))?$/) ?? [];
  // Timelines use the full screen width for side-by-side sessions; other views stay readable.
  main.classList.toggle("narrow", view !== "day" && view !== "mine");
  if (view === "day" && dayKeys.includes(arg)) {
    renderTabs(`day/${arg}`);
    renderDay(arg, slot);
  } else if (
    view === "mine" ||
    view === "data" ||
    (view === "allday" && sessions.some((s) => !isTimed(s)))
  ) {
    renderTabs(view);
    ({ mine: renderMine, allday: renderAllDay, data: renderData })[view]();
  } else if (view === "rooms") {
    renderTabs(view);
    renderRooms(arg);
  } else {
    const today = dayKey(now());
    location.replace(`#/day/${dayKeys.includes(today) ? today : dayKeys[0]}`);
  }
}

// ---------- Events ----------

main.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-pick]");
  if (btn) setPick(btn.closest(".card").dataset.id, btn.dataset.pick);
});

main.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches("textarea[data-note]")) setNote(t.dataset.note, t.value);
  else if (t.closest(".filters")) {
    filters[t.name] = t.type === "checkbox" ? t.checked : t.value;
    applyFilters();
  }
});

main.addEventListener("submit", (e) => e.preventDefault());

// Flush a pending note save when the app is backgrounded or closed.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    clearTimeout(noteTimer);
    save(state);
  } else updateBanner();
});

// Another tab changed the picks or the friends.
window.addEventListener("storage", () => {
  state = load();
  friends = loadFriends();
  profile = loadProfile();
  route();
  updateBanner();
});

window.addEventListener("hashchange", route);

// ---------- Start ----------

async function start() {
  // Inside another site's frame, buttons could be clicked by trickery (clickjacking): refuse to run.
  if (window.top !== window.self) {
    fill(main, h("p", { class: "empty" }, "Open the planner in its own tab."));
    return;
  }
  try {
    const response = await fetch("data/sessions.json");
    if (!response.ok) throw new Error(response.statusText);
    const data = await response.json();
    sessions = prepare(data.sessions);
    roomInfo = new Map((data.rooms ?? []).map((r) => [r.room, r.about]));
  } catch {
    fill(
      main,
      h(
        "p",
        { class: "empty" },
        "Could not load the schedule. Open the app once while online.",
      ),
    );
    return;
  }
  byId = new Map(sessions.map((s) => [s.id, s]));
  dayKeys = days(sessions);
  route();
  updateBanner();
  setInterval(updateBanner, 30000);

  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
}

start();
