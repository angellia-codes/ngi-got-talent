// Act music: which acts have a backing track, and where in it the stage
// laptop should be. Pure — no DOM, no Supabase — so it runs under `node --test`.
//
// Tracks are keyed by the act's reference code, not by the file name the act
// sent in. GT-009 sings live and has none.

export type AudioState = "stopped" | "playing" | "paused";

export type Track = { code: string; src: string; duration: number };

// Durations in seconds, from ffprobe on the files in public/audio.
const DURATIONS: Record<string, number> = {
  "GT-004": 161.62, // Back Office Squad
  "GT-005": 364.68, // Kisyanto
  "GT-006": 298.84, // 5G-5 GORGEUS
  "GT-007": 348.89, // Neng Bohay – Abang Jambret
  "GT-008": 280.27, // Rafael Agung
  "GT-010": 216.76, // Cas Cis Cus
};

export const TRACKS: Record<string, Track> = Object.fromEntries(
  Object.entries(DURATIONS).map(([code, duration]) => [
    code,
    { code, src: `/audio/${code}.mp3`, duration },
  ]),
);

export function trackFor(code: string | null): Track | null {
  return (code && TRACKS[code]) || null;
}

export function formatClock(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

// The audio columns of event_settings.
export type AudioSettings = {
  audio_code: string | null;
  audio_state: AudioState;
  // Postgres numeric: PostgREST sends it as a string ("12.5"), Realtime as a
  // number. Always read it through Number().
  audio_position: number | string;
  audio_changed_at: string;
};

// Where the track is now, by the clock. Elapsed time is clamped at zero: a
// stage laptop whose clock runs behind the database would otherwise rewind.
export function livePosition(s: AudioSettings, nowMs: number): number {
  const position = Number(s.audio_position);
  if (s.audio_state !== "playing") return position;
  return position + Math.max(0, nowMs - Date.parse(s.audio_changed_at)) / 1000;
}

export type Playback = { kind: "silent" } | { kind: "play" | "pause"; track: Track; at: number };

// catchUp=false is for a command that has just arrived over Realtime: it plays
// from the commanded position as-is, so clock skew between the laptop and the
// database never enters. catchUp=true (first load, reconnect, sound unlock)
// adds the time elapsed since the command.
export function planPlayback(s: AudioSettings, nowMs: number, catchUp: boolean): Playback {
  const track = trackFor(s.audio_code);
  if (s.audio_state === "stopped" || !track) return { kind: "silent" };
  const at = catchUp ? livePosition(s, nowMs) : Number(s.audio_position);
  if (at >= track.duration) return { kind: "silent" };
  return { kind: s.audio_state === "playing" ? "play" : "pause", track, at };
}

// Strictly newer only. A reconnect's re-read that lands after a fresher
// Realtime command (Stop, say) must not undo it, and a re-read of the same
// command must not re-seek a track that is already playing correctly.
// Compared as instants: PostgREST and Realtime may format the same timestamptz
// differently.
export function isNewerAudio(next: AudioSettings, current: AudioSettings | null): boolean {
  return !current || Date.parse(next.audio_changed_at) > Date.parse(current.audio_changed_at);
}

export const STAGE_AUDIO_CHANNEL = "stage-audio";
export const FADE_MS = 1000;

// What the sound-enabled stage screen reports, about once a second over
// Realtime broadcast: what it is actually doing, as opposed to what
// event_settings asked of it. Broadcast, not presence: presence allows only 5
// track() calls per client per 30 s, and going over closes the channel.
export type StageReport = {
  unlocked: boolean;
  code: string | null;
  state: AudioState | "ended" | "error";
  position: number;
};

export type ElementState = { ended: boolean; paused: boolean; failed: boolean };

// The stage's honest answer for the current track's element (null when there
// is no current track).
export function stageState(
  s: AudioSettings,
  el: ElementState | null,
  nowMs: number,
): StageReport["state"] {
  if (!el) return "stopped";
  if (el.failed) return "error";
  if (el.ended) return "ended";
  if (!el.paused) return "playing";
  const track = trackFor(s.audio_code);
  if (s.audio_state === "playing" && track && livePosition(s, nowMs) >= track.duration) return "ended";
  if (s.audio_state === "paused") return "paused";
  return "stopped";
}

export type MusicPill =
  | "Playing"
  | "Paused"
  | "Finished"
  | "Not playing on stage"
  | "Track failed on stage";

// The pill on an act's music row. "Playing" only when the stage says so —
// never on the database's word alone, which would show Playing to a silent room.
export function musicPill(
  code: string,
  s: AudioSettings | null,
  report: StageReport | null,
): MusicPill | null {
  if (!s || s.audio_code !== code) return null;
  const r = report?.code === code ? report : null;
  if (r?.state === "error") return "Track failed on stage";
  if (s.audio_state === "paused") return "Paused";
  if (r?.state === "playing") return "Playing";
  if (r?.state === "ended") return "Finished";
  return "Not playing on stage";
}

export const STAGE_REPORT_TTL_MS = 4000;

// Admin's list of live stage screens: anything not heard from within the TTL
// is gone (closed, asleep, off the wifi).
export function liveReports(
  seen: Map<string, { report: StageReport; at: number }>,
  nowMs: number,
): StageReport[] {
  return [...seen.values()]
    .filter((entry) => nowMs - entry.at <= STAGE_REPORT_TTL_MS)
    .map((entry) => entry.report);
}

export type StageSoundStatus = "missing" | "duplicate" | "blocked" | "ok";

// Admin's one-line read of the sound-enabled stage screens. Two at once means
// the music plays twice, so that is a problem, not a bonus.
export function stageSoundStatus(reports: StageReport[]): StageSoundStatus {
  if (reports.length === 0) return "missing";
  if (reports.length > 1) return "duplicate";
  return reports[0].unlocked ? "ok" : "blocked";
}
