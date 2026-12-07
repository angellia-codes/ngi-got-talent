# Judge Link Carries the PIN — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let judges open `/judge?pin=XXXX` and land on the slot picker with no PIN screen. The database PIN check stays in place.

**Architecture:** A pure helper module reads the `pin` query param and rebuilds the query string without it. `PinGate` (judge role only) uses the helper inside a `useState` initialiser: it writes the PIN to `sessionStorage` and strips it from the address bar before the existing `verify_pin` check runs. No database, RPC or Admin changes.

**Tech Stack:** React 19 + Vite + TypeScript, Supabase JS, `node --test` (Node 22 native type stripping), oxlint.

**Spec:** `docs/superpowers/specs/2026-12-07-judge-link-pin-design.md`

## Global Constraints

- The `pin` param is honoured for the `judge` role only. `/admin?pin=…` is ignored.
- Wrong link PIN error copy, verbatim: `This link's PIN isn't right — check with the organiser.`
- Storage key is unchanged: `gt_judge_pin` in `sessionStorage` (via the existing `storedPin` / `clearPin`).
- No migrations, no changes to `verify_pin`, `judge_submit_scores`, `Judge.tsx` or `Admin.tsx`.
- Must ship before the show on 8 Dec 2026. Keep the diff minimal.

## Review Focus

1. **Padded or encoded PIN** (`?pin=%201234%20`): it should unlock. The helper trims, and `check_pin` btrims too. *Test in Task 1.*
2. **Duplicate params** (`?pin=0000&pin=1234`): the first value is used, with no crash. *Test in Task 1.*
3. **Other params or a hash in the link** (`?pin=1234&src=qr#x`): only `pin` is removed; `src` and `#x` survive. *Test in Task 1; Task 2 keeps the hash.*
4. **Stale wrong PIN already in sessionStorage, then the correct link is opened**: the link PIN overwrites it and unlocks. *Manual check in Task 3.*
5. **Reload after the param is stripped**: it stays unlocked from `sessionStorage`, with no PIN screen. *Manual check in Task 3.*

---

### Task 1: `linkPin` helpers

**Files:**
- Create: `src/lib/linkPin.ts`
- Test: `src/lib/linkPin.test.ts`

**Interfaces:**
- Produces:
  - `pinFromSearch(search: string): string | null`. Returns the trimmed first `pin` value, or `null` when the param is missing or blank.
  - `searchWithoutPin(search: string): string`. Returns the query string without any `pin` params, with a leading `?`, or `""` when nothing is left.

- [ ] **Step 1: Write the failing tests** (same style as `src/lib/actMusic.test.ts`)

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { pinFromSearch, searchWithoutPin } from "./linkPin.ts";

test("pinFromSearch reads the pin", () => assert.equal(pinFromSearch("?pin=1234"), "1234"));
test("pinFromSearch is null when missing", () => {
  assert.equal(pinFromSearch(""), null);
  assert.equal(pinFromSearch("?src=qr"), null);
});
test("pinFromSearch is null when blank", () => {
  assert.equal(pinFromSearch("?pin="), null);
  assert.equal(pinFromSearch("?pin=%20%20"), null);
});
test("pinFromSearch trims padding", () => assert.equal(pinFromSearch("?pin=%201234%20"), "1234"));
test("pinFromSearch takes the first of duplicates", () =>
  assert.equal(pinFromSearch("?pin=0000&pin=1234"), "0000"));
test("pinFromSearch ignores other params", () =>
  assert.equal(pinFromSearch("?src=qr&pin=1234"), "1234"));

test("searchWithoutPin drops pin only", () => {
  assert.equal(searchWithoutPin("?pin=1234"), "");
  assert.equal(searchWithoutPin("?pin=1234&src=qr"), "?src=qr");
  assert.equal(searchWithoutPin("?a=1&pin=1&pin=2&b=2"), "?a=1&b=2");
  assert.equal(searchWithoutPin(""), "");
});
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `npm test`
Expected: FAIL, because `./linkPin.ts` cannot be found.

- [ ] **Step 3: Implement both functions in `src/lib/linkPin.ts`**

Use `new URLSearchParams(search)`: `.get("pin")` then trim for the first function, and `.delete("pin")` then `toString()` for the second. Add the `?` only when the result is non-empty.

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `npm test`
Expected: all tests pass, including the existing `actMusic` tests.

- [ ] **Step 5: Commit**

```bash
git add src/lib/linkPin.ts src/lib/linkPin.test.ts
git commit -m "feat: helpers to read and strip a PIN from the judge link"
```

---

### Task 2: Wire the link PIN into `PinGate`

**Files:**
- Modify: `src/components/PinGate.tsx` (the `PinGate` component body only. `storedPin` and `clearPin` are unchanged.)

**Interfaces:**
- Consumes: `pinFromSearch`, `searchWithoutPin` from `src/lib/linkPin.ts`.
- Produces: no new exports.

- [ ] **Step 1: Add a `fromLink` state, declared before `checking`, using a `useState` initialiser**

The initialiser does nothing unless `role === "judge"` and `pinFromSearch(window.location.search)` returns a PIN. When it does, it writes `sessionStorage.setItem("gt_judge_pin", pin)` and returns `true`. Otherwise it returns `false`.

Because it is declared first, the existing `checking` initialiser (`storedPin(role) !== ""`) already sees the link PIN. The `sessionStorage` write must not move into a `useEffect`.

Keep the initialiser free of URL changes, so StrictMode's double call returns the same result. Strip the URL in a separate `useEffect` keyed on `fromLink`, which runs `history.replaceState(history.state, "", location.pathname + searchWithoutPin(location.search) + location.hash)`.

- [ ] **Step 2: Show the link-specific error on a failed check**

In the existing verify effect's failure branch (`else clearPin(role)`), also run `if (fromLink) setError("This link's PIN isn't right — check with the organiser.")`. Add `fromLink` to the effect's dependency array. The PIN screen's existing `error` rendering shows it. Manual entry is unchanged.

- [ ] **Step 3: Verify the build, lint and tests**

Run: `npm run build && npm run lint && npm test`
Expected: `tsc` and Vite build succeed, oxlint reports 0 errors, and all tests pass.

- [ ] **Step 4: Commit**

```bash
git add src/components/PinGate.tsx
git commit -m "feat: judge link carries the PIN and skips the PIN screen"
```

---

### Task 3: Ship and check the live links

**Files:** none (deploy and verify).

**Interfaces:** consumes Tasks 1–2 on `main`.

- [ ] **Step 1: Push to `main`.** The session needs push access to `angellia-codes/ngi-got-talent` (`add_repo` with `access: "push"`). Vercel deploys `main` automatically.

- [ ] **Step 2: Confirm the deployment is Ready** on Vercel for the pushed commit (Vercel MCP `list_deployments` / `get_deployment`, or the dashboard).

- [ ] **Step 3: Run the manual checks on `https://ngi-got-talent.vercel.app`** in a fresh private window each time:

| Link / action | Expected |
|---|---|
| `/judge?pin=1234` | Slot picker, no PIN screen. Address bar shows `/judge`. |
| Reload that tab | Still the slot picker, no PIN screen (Review Focus 5). |
| Type the wrong PIN on plain `/judge`, then open `/judge?pin=1234` in the same tab | Slot picker (Review Focus 4). |
| `/judge?pin=0000` | PIN screen with `This link's PIN isn't right — check with the organiser.` Typing `1234` unlocks. |
| `/judge` | PIN screen, no error. |
| `/admin?pin=<admin PIN>` | Admin PIN screen. The param is ignored. |
| Scan a printed QR card with a phone | Slot picker. |

- [ ] **Step 4: Don't score anything during the checks.** Tapping a Judge slot is fine; submitting a score is not.
