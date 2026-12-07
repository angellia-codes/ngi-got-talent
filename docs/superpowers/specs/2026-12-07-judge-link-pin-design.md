# Judge link carries the PIN — design

**Date:** 2026-12-07 (night before the show, 8 Dec 2026)
**Status:** Approved

## Goal

Judges reach the scoring screen without typing a PIN, while `/judge` stays closed to anyone who only knows the app URL.

## Why not remove the PIN

The PIN guards both the `/judge` screen and the `judge_submit_scores` RPC. Every performer already has the app URL from registration and `/judge` is guessable. With no guard, anyone could submit scores or lock a judge slot before the real judge. Dropping the RPC check would also mean a migration on tested scoring code the night before the show.

## Behaviour

- Judges open `/judge?pin=XXXX`. The PIN screen never shows; they land on the Judge slot picker.
- Reopening the same link after closing the tab unlocks again.
- Plain `/judge` (no `pin` param) works exactly as today: the PIN screen asks for the PIN.
- If the PIN in the link is wrong, the PIN screen shows with the error "This link's PIN isn't right — check with the organiser." Manual entry still works.
- The `pin` param applies to the judge role only. `/admin?pin=…` is ignored; Admin still types its PIN.

## Implementation

All in `src/components/PinGate.tsx`, plus one pure helper and its test.

1. **Helper** `pinFromSearch(search: string): string | null` in `src/lib/linkPin.ts`. Returns the trimmed `pin` query value, or `null` when it is missing or blank.
2. **PinGate, judge role only, synchronously before the `checking` state initialises.** Do this in a `useState` initialiser, not a `useEffect`, so the existing `storedPin(role) !== ""` check already sees the link PIN:
   - Read `pinFromSearch(window.location.search)`.
   - If a PIN is found, write it to `sessionStorage` under `gt_judge_pin`, overwriting any stored value. Then remove the `pin` param with `history.replaceState`, keeping the path and any other params.
   - Remember that the PIN came from the link (a `fromLink` flag).
3. The existing `checking` flow then verifies the stored PIN with `verify_pin`, unchanged. A correct PIN unlocks with no delay; the `pg_sleep` in `private.check_pin` only runs on failure.
4. If verification fails and `fromLink` is true, show the PIN screen with the link-specific error above. Otherwise keep today's behaviour (a silent fall back to the PIN screen).

## Out of scope

- No database or migration changes. `verify_pin`, `judge_submit_scores` and the submit lock stay as they are.
- No Admin page changes. No "copy judge link" button.
- No persistence beyond `sessionStorage`. The link itself is the way back in.

## Testing

- `src/lib/linkPin.test.ts` (`npm test`): PIN present, param missing, param blank or whitespace, PIN alongside other params.
- `npm run build` and `npm run lint` pass.
- Manual check on the Vercel preview:
  - The correct-PIN link unlocks, and the `pin` param is gone from the address bar.
  - A wrong-PIN link shows the PIN screen with the link error.
  - Plain `/judge` shows the PIN screen.
  - `/admin?pin=<admin PIN>` still asks for the PIN.

## Operational notes

- The organiser builds the link from the current judge PIN and sends it to the 3 judges in private chats only.
- A forwarded link grants scoring access. That is the same risk as sharing the PIN today. Admin can unlock and override scores if needed.
