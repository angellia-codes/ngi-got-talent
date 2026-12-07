import { test } from "node:test";
import assert from "node:assert/strict";
import { slotView, slotsAfterFetch } from "./judgeSlot.ts";
import type { JudgeSlot } from "./types.ts";

const slots: JudgeSlot[] = [
  { id: "a", slot_number: 1, is_active: true },
  { id: "b", slot_number: 2, is_active: true },
];

test("slotView is loading until the PIN's slot is known", () =>
  assert.deepEqual(slotView(slots, null), { kind: "loading" }));

test("slotView is inactive when the PIN's slot is not an active slot", () =>
  assert.deepEqual(slotView(slots, "c"), { kind: "inactive" }));

test("slotView is ready with the PIN's own slot", () =>
  assert.deepEqual(slotView(slots, "b"), { kind: "ready", slot: slots[1] }));

test("slotsAfterFetch keeps the previous slots when the fetch fails", () =>
  assert.deepEqual(slotsAfterFetch(slots, { data: null, error: { message: "Failed to fetch" } }), slots));

test("slotsAfterFetch takes the fresh slots when the fetch succeeds", () =>
  assert.deepEqual(slotsAfterFetch(slots, { data: [slots[0]], error: null }), [slots[0]]));
