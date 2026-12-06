import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase.ts";
import {
  FADE_MS,
  STAGE_AUDIO_CHANNEL,
  TRACKS,
  planPlayback,
  trackFor,
  type AudioSettings,
  type StageReport,
} from "./actMusic.ts";

const AUDIO_COLUMNS = "audio_code, audio_state, audio_position, audio_changed_at";
const SEEK_TOLERANCE_S = 0.5;
const REPORT_EVERY_MS = 1000;

// The stage laptop's player. Admin writes the audio state to event_settings
// (admin_audio); this follows it and plays the preloaded tracks, then reports
// what it is actually doing over presence so Admin never shows "playing" to a
// silent room. Does nothing unless `enabled` — only /stage?sound=1 plays, so an
// audience phone on the public /stage URL stays silent.
export function useStageAudio(enabled: boolean): { unlocked: boolean; unlock: () => void } {
  const [unlocked, setUnlocked] = useState(false);
  const unlockedRef = useRef(false);
  const elements = useRef<Record<string, HTMLAudioElement>>({});
  const fades = useRef(new Map<HTMLAudioElement, number>());
  const settingsRef = useRef<AudioSettings | null>(null);
  const presence = useRef<RealtimeChannel | null>(null);
  const presenceReady = useRef(false);

  const markUnlocked = useCallback((value: boolean) => {
    unlockedRef.current = value;
    setUnlocked(value);
  }, []);

  const report = useCallback(() => {
    if (!presence.current || !presenceReady.current) return;
    const s = settingsRef.current;
    const track = s && s.audio_state !== "stopped" ? trackFor(s.audio_code) : null;
    const el = track ? elements.current[track.code] : undefined;
    const state: StageReport["state"] = !el
      ? "stopped"
      : el.ended
        ? "ended"
        : !el.paused
          ? "playing"
          : s?.audio_state === "paused"
            ? "paused"
            : "stopped";
    const payload: StageReport = {
      unlocked: unlockedRef.current,
      code: track?.code ?? null,
      state,
      position: el?.currentTime ?? 0,
    };
    void presence.current.track(payload);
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
          cancelFade(el);
          el.pause();
          el.currentTime = 0;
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
          el.play().then(
            () => {
              if (!unlockedRef.current) markUnlocked(true);
              report();
            },
            () => {
              // NotAllowedError: nobody has clicked the stage screen yet.
              markUnlocked(false);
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
    const els: Record<string, HTMLAudioElement> = {};
    for (const track of Object.values(TRACKS)) {
      const el = new Audio(track.src);
      el.preload = "auto";
      for (const event of ["play", "pause", "ended"]) el.addEventListener(event, report);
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
      if (data) apply(data as AudioSettings, true);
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
          if (next.audio_changed_at === settingsRef.current?.audio_changed_at) return;
          apply(next, false);
        },
      )
      // Fires on the first connect and on every reconnect: catch up on
      // anything missed while the wifi was down.
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void load();
      });

    const channel = supabase.channel(STAGE_AUDIO_CHANNEL, {
      config: { presence: { key: crypto.randomUUID() } },
    });
    presence.current = channel;
    channel.subscribe((status) => {
      presenceReady.current = status === "SUBSCRIBED";
      if (presenceReady.current) report();
    });

    const ticker = window.setInterval(report, REPORT_EVERY_MS);

    return () => {
      window.clearInterval(ticker);
      for (const id of fadeMap.values()) window.clearInterval(id);
      fadeMap.clear();
      for (const el of Object.values(els)) {
        for (const event of ["play", "pause", "ended"]) el.removeEventListener(event, report);
        el.pause();
        el.removeAttribute("src");
      }
      elements.current = {};
      presence.current = null;
      presenceReady.current = false;
      void supabase.removeChannel(settings);
      void supabase.removeChannel(channel);
    };
  }, [enabled, apply, report]);

  return { unlocked, unlock };
}
