# Act music — Admin remote, stage laptop plays

Date: 2026-12-06 · Show: 8 Dec 2026 · Status: approved 2026-12-06 (amended in planning, see below)

## Intent
Each act with a backing track gets Play / Pause / Stop on its Admin card. The
`/stage` laptop (already at the sound desk, cabled to the PA) plays the track.
Admin is a remote and can sit anywhere in the room. Why: no hunting for files
on the night, one operator drives both the stage screen and the music.

## Goals
- One-tap start of the right track for the right act.
- Admin always knows whether the stage laptop is connected and actually playing.
- Survives a stage-laptop refresh or reconnect mid-act.
- Only someone with the Admin PIN can start, pause or stop music.

## Non-goals
- No upload screen; tracks ship with the app.
- No volume control in the app; volume is the mixer's job.
- No music for live singers (I Gede Androzz GT-009, Rafael Agung GT-008).
- No timer or overtime warning anywhere (LED wall or Admin).

## Anti-goals (failure even if it "works")
- Music cuts out by itself mid-act (auto-stop at 5:00, a status change, a refresh).
- Silent failure: Admin shows "playing" while the room hears nothing.

## Tracks (keyed by act code, not file name)
| Code | Act | Length |
|---|---|---|
| GT-005 | Kisyanto | 6:05 (over 5:00) |
| GT-010 | Cas Cis Cus | 3:37 |
| GT-006 | 5G-5 GORGEUS | 4:59 |
| GT-007 | Neng Bohay – Abang Jambret | 5:49 (over 5:00) |
| GT-004 | Back Office Squad | 2:42 |

Files go to `public/audio/<code>.mp3`. Code → file map is a constant in the app.

## Approaches
- **A. Commands through the database (chosen by Angel).** A PIN-checked RPC
  writes the audio state to `event_settings`; `/stage` follows it through the
  existing realtime subscription. Secure and refresh-proof; costs one migration.
- B. Realtime broadcast only. No migration, but anyone holding the public key
  could send Stop, and a refresh loses state. Rejected.
- (Device choice, also Angel's: stage laptop plays, Admin is the remote — not
  the Admin phone, which is not on the PA and can be interrupted by calls.)

## Decided
- Play is separate from "On stage". Order on the night: On stage → Play.
- One track at a time; Play on another act replaces the current one.
- Stop fades out over ~1 s.
- No timer or 4:30 warning on the Admin card (Angel, 6 Dec). Music never
  auto-cuts, matching the rule of a verbal warning only.

## Design
- **Migration:** `event_settings` gains `audio_code` (the act's reference code — `/stage` can't read not-started acts by id under RLS, and a sound check happens before an act is on stage), `audio_state`
  (stopped / playing / paused), `audio_position` (seconds at last change),
  `audio_changed_at`. New RPC `admin_audio(p_pin, p_state, p_code, p_position)`, `require_admin` guard, same pattern as the other admin RPCs.
- **/stage:** preloads all five tracks on open (33 MB, so venue wifi doesn't
  matter mid-act). Plays, pauses or fades out on change. On load while
  `playing`, resumes at `audio_position + (now − audio_changed_at)`.
- **Sound unlock:** browsers block sound until the page is clicked once. `/stage`
  shows a small "Click to enable sound" chip in a corner until clicked; Admin
  shows "Sound blocked on stage laptop" until then.
- **Status back:** `/stage` reports {connected, sound unlocked, state, track,
  position} over Realtime broadcast about once a second (amended: presence allows only 5 calls per 30 s). Read-only, so public is
  fine. Admin's connection status and Play/Pause state come from this report, so
  they show what the laptop is actually doing.

## Left to the builder (my calls, flag if wrong)
- Exact column types and the RPC's validation (e.g. reject Play for an act
  without a track).
- Admin button layout within the existing card and design tokens.
- Clock-skew handling between the stage laptop and the database server.
- A short pre-show checklist in the README: open `/stage`, click once, sound
  check one track from Admin.

## Amendments made while planning
- **Only `/stage?sound=1` plays audio.** `/stage` is public, so an audience
  phone opening it would otherwise play the music too. Plain `/stage` stays
  silent; Admin warns if more than one sound-enabled screen is connected.
- Audio state is keyed by act code (`audio_code`), not performance id — see Design.
- **Stage reports go over Realtime broadcast, not presence** (final review):
  Supabase allows 5 presence calls per client per 30 s and closes the channel
  past that. Admin drops a screen it hasn't heard from in 4 s.
- **Admin's pill trusts the stage's report** (final review): "Playing" only
  when the stage says it is playing; otherwise "Not playing on stage" or
  "Track failed on stage". A click anywhere on the stage screen enables sound.
