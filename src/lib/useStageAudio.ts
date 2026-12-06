import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase.ts";
import {
  FADE_MS,
  STAGE_AUDIO_CHANNEL,
  TRACKS,
  isNewerAudio,
  planPlayback,
  stageState,
  trackFor,
  type AudioSettings,
  type StageReport,
} from "./actMusic.ts";

const AUDIO_COLUMNS = "audio_code, audio_state, audio_position, audio_changed_at";
const SEEK_TOLERANCE_S = 0.5;
const REPORT_EVERY_MS = 1000;

// The stage laptop's player. Admin writes the audio state to event_settings
// (admin_audio); this follows it and plays the preloaded tracks, then reports
// what it is actually doing over broadcast so Admin never shows "playing" to a
// silent room. Broadcast, not presence: presence allows 5 track() calls per
// client per 30 s and closes the channel past that. Does nothing unless `enabled` — only /stage?sound=1 plays, so an
// audience phone on the public /stage URL stays silent.
export function useStageAudio(enabled: boolean): { unlocked: boolean; unlock: () => void } {
  const [unlocked, setUnlocked] = useState(false);
  const unlockedRef = useRef(false);
  const elements = useRef<Record<string, HTMLAudioElement>>({});
  const fades = useRef(new Map<HTMLAudioElement, number>());
  const settingsRef = useRef<AudioSettings | null>(null);
  const failed = useRef(new Set<string>());
  const reports = useRef<RealtimeChannel | null>(null);
  const reportsReady = useRef(false);
  const tabId = useRef("");

  const markUnlocked = useCallback((value: boolean) => {
    unlockedRef.current = value;
    setUnlocked(value);
  }, []);

  const report = useCallback(() => {
    if (!reports.current || !reportsReady.current) return;
    const s = settingsRef.current;
    const track = s && s.audio_state !== "stopped" ? trackFor(s.audio_code) : null;
    const el = track ? elements.current[track.code] : undefined;
    const payload: StageReport & { id: string } = {
      id: tabId.current,
      unlocked: unlockedRef.current,
      code: track?.code ?? null,
      state:
        s && el && track
          ? stageState(
              s,
              { ended: el.ended, paused: el.paused, failed: failed.current.has(track.code) },
              Date.now(),
            )
          : "stopped",
      position: el?.currentTime ?? 0,
    };
    void reports.current.send({ type: "broadcast", event: "report", payload });
  }, []);

  const cancelFade = useCallback((el: HTMLAudioElement) => {
    const id = fades.current.get(el);
    if (id !== undefined) {
      window.clearInterval(id);
      fades.current.delete(el);
    }
    el.volume = 1;
  }, []);

  const fadeOut = useCallback(
    (el: HTMLAudioElement) => {
      if (el.paused) {
        cancelFade(el);
        el.currentTime = 0;
        return;
      }
      if (fades.current.has(el)) return;
      const start = performance.now();
      const from = el.volume;
      const id = window.setInterval(() => {
        const t = Math.min(1, (performance.now() - start) / FADE_MS);
        el.volume = from * (1 - t);
        if (t >= 1) {
          // Pause while still silent, then restore the volume: the other way
          // round lets a few milliseconds through the PA at full volume.
          el.pause();
          el.currentTime = 0;
          cancelFade(el);
        }
      }, 50);
      fades.current.set(el, id);
    },
    [cancelFade],
  );

  const apply = useCallback(
    (s: AudioSettings, catchUp: boolean) => {
      settingsRef.current = s;
      const plan = planPlayback(s, Date.now(), catchUp);
      const target = plan.kind === "silent" ? null : plan.track.code;

      // One track at a time: everything that is not the target fades out.
      for (const [code, el] of Object.entries(elements.current)) {
        if (code !== target) fadeOut(el);
      }

      if (plan.kind !== "silent") {
        const el = elements.current[plan.track.code];
        cancelFade(el);
        if (Math.abs(el.currentTime - plan.at) > SEEK_TOLERANCE_S) el.currentTime = plan.at;
        if (plan.kind === "play") {
          const code = plan.track.code;
          el.play().then(
            () => {
              failed.current.delete(code);
              if (!unlockedRef.current) markUnlocked(true);
              report();
            },
            (err: unknown) => {
              const name = err instanceof DOMException ? err.name : "";
              // NotAllowedError: nobody has clicked the stage screen yet.
              // AbortError: a newer pause or fade interrupted this play — fine.
              // Anything else (missing or broken file) is a real failure,
              // which clicking the screen would never fix.
              if (name === "NotAllowedError") markUnlocked(false);
              else if (name !== "AbortError") failed.current.add(code);
              report();
            },
          );
        } else {
          el.pause();
        }
      }
      report();
    },
    [cancelFade, fadeOut, markUnlocked, report],
  );

  const unlock = useCallback(() => {
    if (unlockedRef.current) return;
    // Runs inside the click, which is what the browser's autoplay rule wants.
    // Each element is primed muted so the click itself makes no sound.
    markUnlocked(true);
    const primes = Object.values(elements.current).map((el) => {
      if (!el.paused) return Promise.resolve();
      el.muted = true;
      return el
        .play()
        .then(() => el.pause())
        .catch(() => {})
        .finally(() => {
          el.muted = false;
        });
    });
    void Promise.all(primes).then(() => {
      if (settingsRef.current) apply(settingsRef.current, true);
    });
  }, [apply, markUnlocked]);

  useEffect(() => {
    if (!enabled) return;

    // Preload every track up front, so venue wifi cannot drop the music mid-act.
    tabId.current = crypto.randomUUID();
    const failedSet = failed.current;
    const els: Record<string, HTMLAudioElement> = {};
    const onError: Record<string, () => void> = {};
    for (const track of Object.values(TRACKS)) {
      const el = new Audio(track.src);
      el.preload = "auto";
      for (const event of ["play", "pause", "ended"]) el.addEventListener(event, report);
      // A missing or undecodable file: say so, rather than look blocked.
      onError[track.code] = () => {
        failedSet.add(track.code);
        report();
      };
      el.addEventListener("error", onError[track.code]);
      els[track.code] = el;
    }
    elements.current = els;
    const fadeMap = fades.current;

    const load = async () => {
      const { data } = await supabase
        .from("event_settings")
        .select(AUDIO_COLUMNS)
        .eq("id", 1)
        .single();
      // A reconnect's re-read can land after a fresher Realtime command (Stop,
      // say); only something strictly newer is applied.
      if (data && isNewerAudio(data as AudioSettings, settingsRef.current)) {
        apply(data as AudioSettings, true);
      }
    };

    const settings = supabase
      .channel("stage-audio-settings")
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "event_settings" },
        (payload) => {
          const next = payload.new as AudioSettings;
          // Leaderboard and judge-count changes land here too. Re-applying on
          // those would seek the track back to where it was started.
          if (!isNewerAudio(next, settingsRef.current)) return;
          apply(next, false);
        },
      )
      // Fires on the first connect and on every reconnect: catch up on
      // anything missed while the wifi was down.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void load();
      });

    const channel = supabase.channel(STAGE_AUDIO_CHANNEL);
    reports.current = channel;
    channel.subscribe((status) => {
      reportsReady.current = status === "SUBSCRIBED";
      if (reportsReady.current) report();
    });

    // Admin drops a screen it has not heard from in a few seconds anyway;
    // this just makes a closed tab disappear at once.
    const bye = () => {
      if (reportsReady.current) {
        void channel.send({ type: "broadcast", event: "bye", payload: { id: tabId.current } });
      }
    };
    window.addEventListener("pagehide", bye);

    const ticker = window.setInterval(report, REPORT_EVERY_MS);

    return () => {
      bye();
      window.removeEventListener("pagehide", bye);
      window.clearInterval(ticker);
      for (const id of fadeMap.values()) window.clearInterval(id);
      fadeMap.clear();
      for (const [code, el] of Object.entries(els)) {
        for (const event of ["play", "pause", "ended"]) el.removeEventListener(event, report);
        el.removeEventListener("error", onError[code]);
        el.pause();
        el.removeAttribute("src");
      }
      elements.current = {};
      failedSet.clear();
      reports.current = null;
      reportsReady.current = false;
      void supabase.removeChannel(settings);
      void supabase.removeChannel(channel);
    };
  }, [enabled, apply, report]);

  return { unlocked, unlock };
}
