import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeLink,
  emptyState,
  encodeLink,
  load,
  merge,
  save,
  validate,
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
