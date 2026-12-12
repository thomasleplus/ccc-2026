// Picks and notes, kept only in this browser's localStorage. Never sent anywhere.

const STORAGE_ITEM = "40c3-planner.v1";
export const PICKS = ["must", "maybe", "skip"];
const MAX_NOTE = 4000;
const ID = /^[\w-]{1,40}$/;

export const emptyState = () => ({ picks: {}, notes: {} });

/** Returns a clean copy of untrusted state (from storage, a file or a link). */
export function validate(input, knownIds) {
  const state = emptyState();
  const ok = (id) => ID.test(id) && (!knownIds || knownIds.has(id));
  const isObject = (o) => o && typeof o === "object" && !Array.isArray(o);
  if (!isObject(input)) return state;
  if (isObject(input.picks)) {
    for (const [id, pick] of Object.entries(input.picks)) {
      if (ok(id) && PICKS.includes(pick)) state.picks[id] = pick;
    }
  }
  if (isObject(input.notes)) {
    for (const [id, note] of Object.entries(input.notes)) {
      if (ok(id) && typeof note === "string" && note.trim())
        state.notes[id] = note.slice(0, MAX_NOTE);
    }
  }
  return state;
}

/** Entries of `incoming` win over `base`. */
export function merge(base, incoming) {
  return {
    picks: { ...base.picks, ...incoming.picks },
    notes: { ...base.notes, ...incoming.notes },
  };
}

export function load(storage = globalThis.localStorage) {
  try {
    return validate(JSON.parse(storage.getItem(STORAGE_ITEM) ?? "null"));
  } catch {
    return emptyState();
  }
}

export function save(state, storage = globalThis.localStorage) {
  storage.setItem(STORAGE_ITEM, JSON.stringify(state));
}

/** State -> base64url text for a "#import=" link. */
export function encodeLink(state) {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** base64url text -> parsed (still unvalidated) object. Throws on malformed input. */
export function decodeLink(text) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
