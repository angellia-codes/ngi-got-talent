# Per-judge PINs — design

**Date:** 2026-12-07 (night before the show)
**Status:** Approved
**Builds on:** `2026-12-07-judge-link-pin-design.md` (the `?pin=` link)

## Goal

Each judge gets their own QR link, and the link ties them to their judge number. Judge 1 cannot score as, or switch to, Judge 2 or 3, and the database enforces this.

## Behaviour

- Judges 1, 2 and 3 each have their own random 4-digit PIN. Their QR opens `/judge?pin=<own PIN>`.
- A valid PIN unlocks the judge screen locked to that PIN's slot. There is no slot picker, and the header shows a fixed `Judge N` label that can't be tapped.
- Typing a PIN by hand on `/judge` still works, and also locks to that PIN's slot.
- The shared judge PIN (the `judge_pin` secret, currently `1234`) is retired and no longer unlocks anything.
- If the PIN's slot is inactive (Admin lowered the judge count), the screen shows `Your judge number isn't active — ask the admin.` and nothing can be scored.
- `judge_submit_scores` with a PIN for slot A and `p_judge_slot_id` = slot B raises `That judge slot is not yours`.
- Admin PIN, admin functions, leaderboard and stage are unchanged.

## Database

- New table `private.judge_slot_pins (judge_slot_id uuid primary key references judge_slots(id) on delete cascade, pin text not null unique)`. It lives in `private`, so the REST API doesn't expose it.
- PIN values are inserted with a direct SQL statement at deploy time and are never committed. The repo is public.
- `private.judge_slot_for_pin(p_pin text) returns uuid`: the slot whose PIN equals `btrim(p_pin)`, active or not. On a miss it runs `pg_sleep(0.6)` (same as `check_pin`) and returns null.
- `private.check_pin(p_pin, 'judge')` returns `private.judge_slot_for_pin(p_pin) is not null`. The admin branch is unchanged. `verify_pin` and `require_judge` pick this up with no changes.
- New public RPC `judge_my_slot(p_pin text) returns uuid`, SECURITY DEFINER. It returns the slot id and raises `Incorrect PIN` on a miss.
- `judge_submit_scores` keeps its signature. Straight after `require_judge` it adds the ownership check above, before the act lookup.
- The `judge_pin` row is deleted from `private.app_secrets`.

## Frontend

- `Judge.tsx`: the slot comes from `judge_my_slot(storedPin("judge"))`. Remove `SlotPicker`, `chooseSlot` and the `gt_judge_slot` sessionStorage key. Show the inactive-slot message when the slot isn't among the active slots.
- `PinGate.tsx`: change the prompt to `Enter your judge PIN to continue.` for the judge role. Admin copy is unchanged.

## Out of scope

- PINs for slots beyond 3. A new slot created by raising the judge count has no PIN until one is inserted by SQL.
- Hiding raw score rows from the public API. The UI never shows another judge's scores.

## Testing

- New `supabase/tests/judge_slot_pins_test.sql`, which doesn't touch the stage. It checks:
  - each slot PIN maps to its own slot;
  - `verify_pin(<slot PIN>, 'judge')` is true and the retired shared PIN is false;
  - `judge_my_slot` returns the right slot and raises on a bad PIN;
  - submitting with slot 1's PIN against slot 2 raises `That judge slot is not yours`.
- `supabase/tests/judging_rules_test.sql` is updated to read slot PINs. It is not run tonight, because it puts an act on stage.
- `npm test`, `npm run build` and `npm run lint` pass.
- Phone checks after the deploy.

## Deliverables

- Three QR cards, each carrying its judge's own PIN.
- The three PINs given to the organiser as a fallback.
