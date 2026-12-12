// Picks, notes and friends' shared picks, kept only in this browser's localStorage. Never sent anywhere.

const STORAGE_ITEM = "40c3-planner.v1";
export const PICKS = ["must", "maybe", "skip"];
const MAX_NOTE = 4000;
const ID = /^[\w-]{1,40}$/;
/** A safe object key: "__proto__" or "constructor" would reach Object.prototype. */
const isId = (id) =>
  typeof id === "string" && ID.test(id) && !(id in Object.prototype);

export const emptyState = () => ({ picks: {}, notes: {} });
const isObject = (o) => o && typeof o === "object" && !Array.isArray(o);

/** Returns a clean copy of untrusted state (from storage, a file or a link). */
export function validate(input, knownIds) {
  const state = emptyState();
  const ok = (id) => isId(id) && (!knownIds || knownIds.has(id));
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

/** JSON value -> base64url text for an "#import=" or "#share=" link. */
export function encodeLink(state) {
  return base64url(new TextEncoder().encode(JSON.stringify(state)));
}

function base64url(bytes) {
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

// ---------- Sharing with friends ----------
// A share link carries a name, a random ID that stays the same on the sender's device, and the
// sender's Must and Maybe picks. Received shares are kept apart from the user's own state.

const FRIENDS_ITEM = "40c3-planner.friends.v1";
const PROFILE_ITEM = "40c3-planner.profile.v1";
const MAX_NAME = 40;
/** Trimmed display name, or "" when there is none. Control and text direction characters are removed. */
export const cleanName = (name) =>
  typeof name === "string"
    ? name
        .replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_NAME)
    : "";

/** Random ID for this device's shares, so a new link from the same person replaces the old one. */
export const newShareId = () =>
  base64url(crypto.getRandomValues(new Uint8Array(9)));

/** The payload of a "#share=" link, before encodeLink. */
export function shareOf(state, profile) {
  const ids = (pick) =>
    Object.keys(state.picks).filter((id) => state.picks[id] === pick);
  return {
    name: profile.name,
    from: profile.id,
    must: ids("must"),
    maybe: ids("maybe"),
  };
}

/** Untrusted share payload -> { from, name, picks }, or null when it has no valid sender ID. */
export function validateShare(input, knownIds) {
  if (!isObject(input) || !isId(input.from)) return null;
  const ok = (id) => isId(id) && (!knownIds || knownIds.has(id));
  const picks = {};
  for (const pick of ["maybe", "must"]) {
    if (Array.isArray(input[pick]))
      for (const id of input[pick]) if (ok(id)) picks[id] = pick;
  }
  return { from: input.from, name: cleanName(input.name) || "Friend", picks };
}

/** Friends keyed by share ID: { [from]: { name, picks } }. */
export function loadFriends(storage = globalThis.localStorage) {
  const friends = {};
  try {
    const input = JSON.parse(storage.getItem(FRIENDS_ITEM) ?? "null");
    if (!isObject(input)) return friends;
    for (const [from, friend] of Object.entries(input)) {
      if (!isObject(friend) || !isObject(friend.picks)) continue;
      const ids = (pick) =>
        Object.keys(friend.picks).filter((id) => friend.picks[id] === pick);
      const share = validateShare({
        from,
        name: friend.name,
        must: ids("must"),
        maybe: ids("maybe"),
      });
      if (share) friends[from] = { name: share.name, picks: share.picks };
    }
  } catch {
    // Unreadable friends are dropped, like unreadable picks.
  }
  return friends;
}

export function saveFriends(friends, storage = globalThis.localStorage) {
  storage.setItem(FRIENDS_ITEM, JSON.stringify(friends));
}

/** The user's own share settings: { id, name }, with a new ID on first use. */
export function loadProfile(storage = globalThis.localStorage) {
  let input = null;
  try {
    input = JSON.parse(storage.getItem(PROFILE_ITEM) ?? "null");
  } catch {
    // A new profile is made below.
  }
  const id = isObject(input) && isId(input.id) ? input.id : newShareId();
  return { id, name: isObject(input) ? cleanName(input.name) : "" };
}

export function saveProfile(profile, storage = globalThis.localStorage) {
  storage.setItem(
    PROFILE_ITEM,
    JSON.stringify({ id: profile.id, name: cleanName(profile.name) }),
  );
}

/** Sessions a friend picked that the user has not picked yet: a Skip counts as a pick. */
export const newToMe = (state, friend, knownIds) =>
  Object.keys(friend.picks).filter(
    (id) => !state.picks[id] && (!knownIds || knownIds.has(id)),
  );

/** Picks those sessions as Maybe, and returns their IDs. */
export function addAsMaybe(state, friend, knownIds) {
  const added = newToMe(state, friend, knownIds);
  for (const id of added) state.picks[id] = "maybe";
  return added;
}
