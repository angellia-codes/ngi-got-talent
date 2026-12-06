import { useEffect, useState } from "react";
import { supabase } from "./supabase.ts";
import { STAGE_AUDIO_CHANNEL, type StageReport } from "./actMusic.ts";

// What every sound-enabled stage screen says it is doing, one entry per
// screen. Admin only listens — it never tracks — so it is not counted itself.
export function useStageReports(): StageReport[] {
  const [reports, setReports] = useState<StageReport[]>([]);

  useEffect(() => {
    const channel = supabase.channel(STAGE_AUDIO_CHANNEL);
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState<StageReport>();
        setReports(
          Object.values(state)
            .map((metas) => metas[metas.length - 1])
            .filter(Boolean)
            .map(({ unlocked, code, state: s, position }) => ({
              unlocked,
              code,
              state: s,
              position,
            })),
        );
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  return reports;
}
