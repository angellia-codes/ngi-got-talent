# Per-judge PINs — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each judge's PIN unlocks only their own judge slot, and the database enforces it.

**Architecture:** A private slot→PIN table plus `private.judge_slot_for_pin` feeds the existing `check_pin` and `judge_submit_scores`. A new `judge_my_slot` RPC tells the judge screen its slot, replacing the slot picker.

**Tech Stack:** Supabase Postgres (migrations applied with the Supabase MCP, project `cijrhzcgooqthoiitita`), React 19 + Vite + TS, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-per-judge-pins-design.md`

## Global Constraints

- PIN values never appear in git. They are inserted by `execute_sql` only.
- Error copy, verbatim:
  - `That judge slot is not yours`
  - `Incorrect PIN`
  - `Your judge number isn't active — ask the admin.`
  - `Enter your judge PIN to continue.`
- Miss delay is `pg_sleep(0.6)`. Admin paths are unchanged.
- Nothing may put an act on stage or write scores to the live database tonight.

## Review Focus

1. **A typed PIN with spaces** unlocks: btrim is applied on the DB side. *Test in Task 1.*
2. **The old shared PIN `1234`** is rejected everywhere. *Test in Task 1.*
3. **A PIN for an inactive slot** gives the inactive message, not "Incorrect PIN". *Test in Task 1 (`judge_my_slot` returns the slot regardless of active); Task 2 renders the message.*
4. **A stale `gt_judge_slot` in sessionStorage** from before the deploy is ignored. *Task 2 removes the key's use.*
5. **Two judges' PINs colliding** is impossible: `unique (pin)`. *Test in Task 1.*

---

### Task 1: Database — slot PINs and ownership check

**Files:**
- Create: `supabase/migrations/20261207000001_judge_slot_pins.sql`
- Create: `supabase/tests/judge_slot_pins_test.sql`
- Modify: `supabase/tests/judging_rules_test.sql` (read slot 1's and slot 3's PINs instead of `judge_pin`)

**Interfaces:**
- Produces:
  - `judge_my_slot(p_pin text) returns uuid` (public RPC);
  - `private.judge_slot_for_pin(p_pin text) returns uuid`;
  - `judge_submit_scores` now raises `That judge slot is not yours`.

- [ ] **Step 1: Write `judge_slot_pins_test.sql`.** It is a `do $$` block in the style of the other self-tests, where silence means pass. It reads the three PINs from `private.judge_slot_pins` and asserts:
  - `private.judge_slot_for_pin(pin_n)` = slot n, for n = 1..3;
  - `private.judge_slot_for_pin('  ' || pin_1 || ' ')` = slot 1;
  - `verify_pin(pin_n, 'judge')` is true;
  - `verify_pin('1234', 'judge')` is false, unless `'1234'` is one of the slot PINs (the generator must avoid this);
  - `judge_my_slot(pin_2)` = slot 2;
  - `judge_my_slot('nope')` raises `Incorrect PIN`;
  - `judge_submit_scores(pin_1, gen_random_uuid(), slot_2, '{}')` raises `That judge slot is not yours`;
  - inserting a duplicate PIN raises `unique_violation`, inside a sub-block that is rolled back by the exception.
- [ ] **Step 2: Run it on the live project and watch it fail.** Expected: error `relation "private.judge_slot_pins" does not exist`.
- [ ] **Step 3: Write the migration** following the spec's Database section. Then apply it with `apply_migration` (name `judge_slot_pins`).
- [ ] **Step 4: Insert the PINs with `execute_sql`.** Generate three distinct random 4-digit PINs in SQL, excluding `1234` and the admin PIN. Insert them for slots 1–3, then delete the `judge_pin` secret. Return the PINs so the organiser gets them. They are not committed.
- [ ] **Step 5: Run the self-test again.** Expected: success, no output.
- [ ] **Step 6: Update `judging_rules_test.sql`.** Make `v_judge_pin` slot 1's PIN, and use slot 3's PIN for the line-92 inactive-slot check. Don't run it.
- [ ] **Step 7: Commit** the migration and both test files.

### Task 2: Judge screen locked to the PIN's slot

**Files:**
- Create: `src/lib/judgeSlot.ts`, `src/lib/judgeSlot.test.ts`
- Modify: `src/pages/Judge.tsx`, `src/components/PinGate.tsx`

**Interfaces:**
- Consumes: `judge_my_slot` from Task 1.
- Produces: `slotView(slots: JudgeSlot[], mySlotId: string | null): { kind: "loading" } | { kind: "inactive" } | { kind: "ready"; slot: JudgeSlot }`.

- [ ] **Step 1: Write the failing tests in `judgeSlot.test.ts`.** `slotView`:
  - returns loading when `mySlotId` is null;
  - returns inactive when the id isn't in `slots`;
  - returns ready with the matching slot otherwise.
- [ ] **Step 2: Run `npm test` and confirm it fails.** Expected: module not found.
- [ ] **Step 3: Implement `slotView`, then run `npm test`.** Expected: all pass.
- [ ] **Step 4: Wire it into `Judge.tsx`.**
  - On mount, call `judge_my_slot` with `storedPin("judge")` and store the result.
  - Replace the `slotId` state, `chooseSlot`, `SLOT_KEY` and `SlotPicker` with `slotView`.
  - For inactive, render the inactive message in the existing glass card style.
  - Make the header `Judge N` a non-button label.
  - If the RPC raises, call `clearPin("judge")` and reload so the PIN screen shows.
- [ ] **Step 5: In `PinGate.tsx`,** use the judge prompt `Enter your judge PIN to continue.` and leave the admin prompt unchanged.
- [ ] **Step 6: Run `npm run build && npm run lint && npm test`.** Expected: build ok, 0 lint errors, all tests pass.
- [ ] **Step 7: Commit.**

### Task 3: Ship and new cards

- [ ] **Step 1: Final whole-branch review,** then push `main` and confirm the Vercel production deploy is Ready.
- [ ] **Step 2: Regenerate the QR cards** with `make_cards.py`, taking per-judge PINs. Change the instruction line to `Scan to open your scoring screen`. Decode-check all three QRs.
- [ ] **Step 3: Phone checks for the organiser.**
  - Each card opens the right `Judge N` with no picker.
  - `/judge?pin=1234` is rejected.
  - Typing Judge 2's PIN on plain `/judge` locks to Judge 2.
