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
