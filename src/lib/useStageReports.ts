import { useEffect, useState } from "react";
import { supabase } from "./supabase.ts";
import { STAGE_AUDIO_CHANNEL, liveReports, type StageReport } from "./actMusic.ts";

// What every sound-enabled stage screen says it is doing, one entry per screen.
// Each screen broadcasts a report about once a second; a screen not heard from
// within STAGE_REPORT_TTL_MS (closed, asleep, off the wifi) drops out. Admin
// only listens.
export function useStageReports(): StageReport[] {
  const [reports, setReports] = useState<StageReport[]>([]);

  useEffect(() => {
    const seen = new Map<string, { report: StageReport; at: number }>();
    const refresh = () => setReports(liveReports(seen, Date.now()));

    const channel = supabase
      .channel(STAGE_AUDIO_CHANNEL)
      .on("broadcast", { event: "report" }, ({ payload }) => {
        const { id, unlocked, code, state, position } = payload as StageReport & { id: string };
        seen.set(id, { report: { unlocked, code, state, position }, at: Date.now() });
        refresh();
      })
      .on("broadcast", { event: "bye" }, ({ payload }) => {
        seen.delete((payload as { id: string }).id);
        refresh();
      })
      .subscribe();

    const ticker = window.setInterval(refresh, 1000);

    return () => {
      window.clearInterval(ticker);
      void supabase.removeChannel(channel);
    };
  }, []);

  return reports;
}
