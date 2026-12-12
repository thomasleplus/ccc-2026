import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addAsMaybe,
  decodeLink,
  emptyState,
  encodeLink,
  load,
  loadFriends,
  loadProfile,
  merge,
  newShareId,
  save,
  saveFriends,
  saveProfile,
  shareOf,
  validate,
  validateShare,
} from "../js/store.js";

const memoryStorage = () => {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
  };
};

test("validate keeps only known ids and allowed values", () => {
  const known = new Set(["1", "2", "3"]);
  const state = validate(
    {
      picks: { 1: "must", 2: "bogus", 9: "maybe", "<script>": "must" },
      notes: { 3: "hi", 1: 42, 2: "   " },
      extra: "ignored",
    },
    known,
  );
  assert.deepEqual(state, { picks: { 1: "must" }, notes: { 3: "hi" } });
  assert.deepEqual(validate(null), emptyState());
  assert.deepEqual(validate([1, 2]), emptyState());
  assert.deepEqual(validate({ picks: [] }), emptyState());
});

test("validate caps note length", () => {
  assert.equal(
    validate({ notes: { 1: "x".repeat(10000) } }).notes[1].length,
    4000,
  );
});

test("save and load round-trip, and bad storage falls back to empty", () => {
  const storage = memoryStorage();
  assert.deepEqual(load(storage), emptyState());
  const state = { picks: { 1: "maybe" }, notes: { 1: "café ☕" } };
  save(state, storage);
  assert.deepEqual(load(storage), state);
  storage.setItem("40c3-planner.v1", "{not json");
  assert.deepEqual(load(storage), emptyState());
});

test("transfer links round-trip unicode and are URL-safe", () => {
  const state = {
    picks: { 57164: "must" },
    notes: { 57164: "Ünïcödé ✓ 🎩 a+b/c?" },
  };
  const link = encodeLink(state);
  assert.match(link, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeLink(link), state);
  assert.throws(() => decodeLink("%%%"));
});

test("merge lets incoming entries win", () => {
  const merged = merge(
    { picks: { 1: "must", 2: "skip" }, notes: { 1: "a" } },
    { picks: { 2: "maybe" }, notes: { 3: "c" } },
  );
  assert.deepEqual(merged, {
    picks: { 1: "must", 2: "maybe" },
    notes: { 1: "a", 3: "c" },
  });
});

test("share links carry the name, the share ID and Musts and Maybes only", () => {
  const state = {
    picks: { A1: "must", B2: "maybe", C3: "skip" },
    notes: { A1: "private" },
  };
  const share = shareOf(state, { id: "dev1", name: "Alice" });
  assert.deepEqual(share, {
    name: "Alice",
    from: "dev1",
    must: ["A1"],
    maybe: ["B2"],
  });
  assert.deepEqual(validateShare(decodeLink(encodeLink(share))), {
    from: "dev1",
    name: "Alice",
    picks: { A1: "must", B2: "maybe" },
  });
});

test("validateShare cleans untrusted shares", () => {
  const known = new Set(["A1", "B2"]);
  assert.deepEqual(
    validateShare(
      {
        from: "dev1",
        name: "  Bob\n  the   builder  ",
        must: ["A1", "ZZ", 7, "<x>"],
        maybe: ["A1", "B2"],
        notes: { A1: "ignored" },
      },
      known,
    ),
    {
      from: "dev1",
      name: "Bob the builder",
      picks: { A1: "must", B2: "maybe" },
    },
  );
  assert.equal(validateShare({ name: "No ID", must: ["A1"] }), null);
  assert.equal(validateShare({ from: "<bad>" }), null);
  assert.equal(validateShare(null), null);
  assert.equal(validateShare({ from: "__proto__" }), null);
  assert.equal(validateShare({ from: "constructor" }), null);
  assert.equal(
    validateShare({ from: "dev1", name: "\u202eecilA\u0000 x" }).name,
    "ecilA x",
  );
  assert.equal(validateShare({ from: "dev1", name: "   " }).name, "Friend");
  assert.equal(
    validateShare({ from: "dev1", name: "x".repeat(99) }).name.length,
    40,
  );
});

test("friends and profile round-trip, and bad storage falls back", () => {
  const storage = memoryStorage();
  assert.deepEqual(loadFriends(storage), {});
  const friends = {
    dev1: { name: "Alice", picks: { A1: "must", B2: "maybe" } },
  };
  saveFriends(friends, storage);
  assert.deepEqual(loadFriends(storage), friends);
  storage.setItem(
    "40c3-planner.friends.v1",
    JSON.stringify({
      dev1: { name: "Alice", picks: { A1: "skip", B2: "maybe" } },
      "<bad>": { name: "X", picks: {} },
      dev2: "nope",
    }),
  );
  assert.deepEqual(loadFriends(storage), {
    dev1: { name: "Alice", picks: { B2: "maybe" } },
  });
  storage.setItem("40c3-planner.friends.v1", "{not json");
  assert.deepEqual(loadFriends(storage), {});

  const fresh = loadProfile(storage);
  assert.match(fresh.id, /^[\w-]{12}$/);
  assert.equal(fresh.name, "");
  saveProfile({ ...fresh, name: " Carol " }, storage);
  assert.deepEqual(loadProfile(storage), { id: fresh.id, name: "Carol" });
  assert.notEqual(newShareId(), newShareId());
});

test("adding a friend's picks as Maybe never changes existing picks", () => {
  const state = { picks: { A1: "skip", B2: "must" }, notes: {} };
  const friend = {
    name: "Alice",
    picks: { A1: "must", B2: "maybe", C3: "must", OLD: "maybe" },
  };
  const added = addAsMaybe(state, friend, new Set(["A1", "B2", "C3"]));
  assert.deepEqual(added, ["C3"]);
  assert.deepEqual(state.picks, { A1: "skip", B2: "must", C3: "maybe" });
});
