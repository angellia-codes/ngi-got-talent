import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TRACKS,
  formatClock,
  livePosition,
  planPlayback,
  stageSoundStatus,
  trackFor,
  isNewerAudio,
  stageState,
  musicPill,
  liveReports,
  STAGE_REPORT_TTL_MS,
  type AudioSettings,
  type StageReport,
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

test("track map holds exactly the six recorded acts", () => {
  assert.deepEqual(Object.keys(TRACKS).sort(), ["GT-004", "GT-005", "GT-006", "GT-007", "GT-008", "GT-010"]);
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

// ---- final-review fixes ----

test("isNewerAudio only accepts a strictly newer command (review #3)", () => {
  const cur = s({ audio_changed_at: "2026-12-08T12:00:05+00:00" });
  assert.equal(isNewerAudio(s({ audio_changed_at: "2026-12-08T12:00:06+00:00" }), cur), true);
  assert.equal(isNewerAudio(s({ audio_changed_at: "2026-12-08T12:00:04+00:00" }), cur), false);
  // Same instant in another string format is not newer.
  assert.equal(isNewerAudio(s({ audio_changed_at: "2026-12-08T12:00:05.000Z" }), cur), false);
  assert.equal(isNewerAudio(cur, null), true);
});

test("stageState reports what the element is doing (review #2, #4)", () => {
  const el = (o: Partial<{ ended: boolean; paused: boolean; failed: boolean }>) => ({
    ended: false, paused: true, failed: false, ...o,
  });
  assert.equal(stageState(s({}), null, NOW), "stopped");
  assert.equal(stageState(s({}), el({ failed: true }), NOW), "error");
  assert.equal(stageState(s({}), el({ ended: true }), NOW), "ended");
  assert.equal(stageState(s({}), el({ paused: false }), NOW), "playing");
  // Refreshed after the track finished: element never played, but it is over.
  assert.equal(stageState(s({ audio_changed_at: at(400_000) }), el({}), NOW), "ended");
  assert.equal(stageState(s({ audio_state: "paused" }), el({}), NOW), "paused");
  // Intent is playing, element is idle and not past the end: blocked or loading.
  assert.equal(stageState(s({}), el({}), NOW), "stopped");
});

test("musicPill trusts the stage's report, not the database intent (review #2)", () => {
  const r = (state: StageReport["state"], code = "GT-005"): StageReport => ({ unlocked: true, code, state, position: 1 });
  assert.equal(musicPill("GT-005", s({}), r("playing")), "Playing");
  assert.equal(musicPill("GT-005", s({}), r("ended")), "Finished");
  assert.equal(musicPill("GT-005", s({}), r("stopped")), "Not playing on stage");
  assert.equal(musicPill("GT-005", s({}), null), "Not playing on stage");
  assert.equal(musicPill("GT-005", s({}), r("error")), "Track failed on stage");
  assert.equal(musicPill("GT-005", s({ audio_state: "paused" }), r("paused")), "Paused");
  assert.equal(musicPill("GT-004", s({}), r("playing")), null);
});

test("liveReports drops screens not heard from within the TTL (review #1, #5)", () => {
  const rep = { unlocked: true, code: null, state: "stopped" as const, position: 0 };
  const seen = new Map([
    ["a", { report: rep, at: NOW - 1000 }],
    ["b", { report: rep, at: NOW - STAGE_REPORT_TTL_MS - 1 }],
  ]);
  assert.deepEqual(liveReports(seen, NOW), [rep]);
});
