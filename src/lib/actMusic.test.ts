import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TRACKS,
  formatClock,
  livePosition,
  planPlayback,
  stageSoundStatus,
  trackFor,
  type AudioSettings,
} from "./actMusic.ts";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const s = (o: Partial<AudioSettings>): AudioSettings => ({
  audio_code: "GT-005",
  audio_state: "playing",
  audio_position: 5,
  audio_changed_at: at(10_000),
  ...o,
});

test("track map holds exactly the five recorded acts", () => {
  assert.deepEqual(Object.keys(TRACKS).sort(), ["GT-004", "GT-005", "GT-006", "GT-007", "GT-010"]);
  assert.equal(trackFor("GT-005")?.duration, 364.68);
  assert.equal(trackFor("GT-005")?.src, "/audio/GT-005.mp3");
  assert.equal(trackFor("GT-009"), null);
  assert.equal(trackFor(null), null);
});

test("formatClock floors to whole seconds as m:ss", () => {
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(269.9), "4:29");
  assert.equal(formatClock(364.68), "6:04");
});

test("livePosition advances only while playing and never rewinds", () => {
  assert.equal(livePosition(s({}), NOW), 15);
  assert.equal(livePosition(s({ audio_state: "paused" }), NOW), 5);
  // Stage clock behind the database clock: changed_at reads as the future.
  assert.equal(livePosition(s({ audio_changed_at: at(-3000) }), NOW), 5);
});

test("planPlayback", () => {
  assert.deepEqual(planPlayback(s({ audio_state: "stopped", audio_code: null }), NOW, true), {
    kind: "silent",
  });
  assert.deepEqual(planPlayback(s({}), NOW, false), { kind: "play", track: TRACKS["GT-005"], at: 5 });
  assert.deepEqual(planPlayback(s({}), NOW, true), { kind: "play", track: TRACKS["GT-005"], at: 15 });
  assert.deepEqual(planPlayback(s({ audio_state: "paused" }), NOW, true), {
    kind: "pause",
    track: TRACKS["GT-005"],
    at: 5,
  });
  // Past the end of the track: a refresh after it finished must not restart it.
  assert.deepEqual(planPlayback(s({ audio_changed_at: at(400_000) }), NOW, true), { kind: "silent" });
  assert.deepEqual(planPlayback(s({ audio_code: "GT-009" }), NOW, true), { kind: "silent" });
});

test("stageSoundStatus", () => {
  const r = (unlocked: boolean) => ({ unlocked, code: null, state: "stopped" as const, position: 0 });
  assert.equal(stageSoundStatus([]), "missing");
  assert.equal(stageSoundStatus([r(true), r(true)]), "duplicate");
  assert.equal(stageSoundStatus([r(false)]), "blocked");
  assert.equal(stageSoundStatus([r(true)]), "ok");
});
