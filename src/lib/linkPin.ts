// The judge link can carry the Judge PIN (`/judge?pin=XXXX`) so judges skip
// the PIN screen. The database still checks the PIN on every call; this only
// saves typing. See docs/superpowers/specs/2026-12-07-judge-link-pin-design.md.

/** The trimmed first `pin` value, or null when it is missing or blank. */
export function pinFromSearch(search: string): string | null {
  const pin = new URLSearchParams(search).get("pin")?.trim() ?? "";
  return pin === "" ? null : pin;
}

/** The query string with every `pin` param removed: "?a=1" or "". */
export function searchWithoutPin(search: string): string {
  const params = new URLSearchParams(search);
  params.delete("pin");
  const rest = params.toString();
  return rest === "" ? "" : `?${rest}`;
}

export type PinCheckOutcome = { unlock: boolean; clearPin: boolean; message: string | null };

/**
 * What PinGate does with a verify_pin result. A network error is not a wrong
 * PIN: keep the stored PIN so a reload retries, and say what actually failed.
 */
export function pinCheckOutcome(
  result: { data: unknown; error: unknown },
  fromLink: boolean,
): PinCheckOutcome {
  if (result.data === true) return { unlock: true, clearPin: false, message: null };
  if (result.error) {
    return {
      unlock: false,
      clearPin: false,
      message: "Couldn't reach the server — check your connection and reload.",
    };
  }
  return {
    unlock: false,
    clearPin: true,
    message: fromLink ? "This link's PIN isn't right — check with the organiser." : null,
  };
}
