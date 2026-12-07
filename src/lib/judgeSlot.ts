import type { JudgeSlot } from "./types.ts";

// Per-judge PINs: the PIN decides the slot (judge_my_slot), so there is no
// picker. `slots` holds only active slots, so a slot Admin deactivated reads as
// inactive here rather than as a wrong PIN.
export type SlotView =
  | { kind: "loading" }
  | { kind: "inactive" }
  | { kind: "ready"; slot: JudgeSlot };

export function slotView(slots: JudgeSlot[], mySlotId: string | null): SlotView {
  if (mySlotId === null) return { kind: "loading" };
  const slot = slots.find((s) => s.id === mySlotId);
  return slot ? { kind: "ready", slot } : { kind: "inactive" };
}

/**
 * The slot list after a refetch. A failed fetch keeps what we had: an empty
 * list would read as "your judge number isn't active" and lock a judge out on
 * one bad Wi-Fi moment.
 */
export function slotsAfterFetch(
  prev: JudgeSlot[],
  result: { data: unknown; error: unknown },
): JudgeSlot[] {
  if (result.error || !Array.isArray(result.data)) return prev;
  return result.data as JudgeSlot[];
}
