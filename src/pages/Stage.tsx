import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, stagger, useReducedMotion, type Variants } from "motion/react";
import { Clapperboard, Loader2, Maximize, Sparkles, Volume2, X } from "lucide-react";
import { supabase } from "../lib/supabase.ts";
import { useStageAudio } from "../lib/useStageAudio.ts";
import { actLabel, categoryLabel, type Performance } from "../lib/types.ts";

type OnStage = Performance & { outlet: { name: string } | null };

// The projector screen: whatever Admin has on stage, big enough to read from
// the back of the room. Read-only and public — an on_stage act is already
// readable under the phase-1 RLS policies, same as the judge screen.
export default function Stage() {
  const [act, setAct] = useState<OnStage | null>(null);
  const [loading, setLoading] = useState(true);
  const reduced = useReducedMotion();
  // /stage plays the act music; /stage?sound=0 is a silent copy for previewing
  // on a phone. (Angel, 6 Dec: one link for the LED laptop. Any screen that
  // plays shows on Admin, which warns when two have sound on.)
  const [sound] = useState(() => new URLSearchParams(window.location.search).get("sound") !== "0");
  const { unlocked, unlock } = useStageAudio(sound);
  const fullscreen = useFullscreen();
  const mouseActive = useMouseActive();
  // In full screen the controls would sit on the LED wall, so they only show
  // while the mouse is moving; out of full screen they always show.
  const showControls = !fullscreen || mouseActive;
  const intro = useRef<HTMLVideoElement>(null);
  const [introPlaying, setIntroPlaying] = useState(false);

  function playIntro() {
    const video = intro.current;
    if (!video) return;
    video.currentTime = 0;
    setIntroPlaying(true);
    void video.play().catch(() => setIntroPlaying(false));
  }

  function closeIntro() {
    intro.current?.pause();
    setIntroPlaying(false);
  }

  // The stage crew is told to "click the stage screen once", so any click
  // anywhere counts — not only the corner chip.
  useEffect(() => {
    if (!sound || unlocked) return;
    document.addEventListener("pointerdown", unlock, { once: true });
    return () => document.removeEventListener("pointerdown", unlock);
  }, [sound, unlocked, unlock]);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("performances")
      .select("*, outlet:outlets(name)")
      .eq("status", "on_stage")
      .maybeSingle();
    setAct((data ?? null) as OnStage | null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const channel = supabase
      .channel("stage")
      .on("postgres_changes", { event: "*", schema: "public", table: "performances" }, () => {
        void load();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load]);

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center">
        <Loader2 size={24} strokeWidth={2} className="animate-spin text-gold" aria-label="Loading" />
      </main>
    );
  }

  return (
    <main
      className={
        "flex min-h-dvh flex-col overflow-hidden px-4 py-8 sm:px-12 sm:py-12" +
        (showControls ? "" : " cursor-none")
      }
    >
      <StageLoop live={act !== null} />

      {/* The intro film: always mounted and preloaded so it starts the instant
          the button is pressed, on top of everything, then hands back to the
          stage when it ends. Muted on the silent /stage?sound=0. */}
      <video
        ref={intro}
        src="/stage-intro.mp4"
        preload="auto"
        playsInline
        muted={!sound}
        onEnded={closeIntro}
        aria-hidden={!introPlaying}
        className={
          "fixed inset-0 z-20 size-full bg-black object-contain" + (introPlaying ? "" : " hidden")
        }
      />
      {introPlaying && showControls && (
        <button
          type="button"
          onClick={closeIntro}
          className={CONTROL + " fixed bottom-4 right-4 z-30"}
        >
          <X size={20} strokeWidth={2} className="text-gold" aria-hidden />
          Skip intro
        </button>
      )}

      {showControls && !introPlaying && (
        // Bottom left. Either click also counts as the one click that enables
        // sound. Full screen is gone once the screen is full; Esc brings it back.
        <div className="fixed bottom-4 left-4 z-10 flex gap-2">
          {!fullscreen && (
            <button
              type="button"
              onClick={() => void document.documentElement.requestFullscreen().catch(() => {})}
              className={CONTROL}
            >
              <Maximize size={20} strokeWidth={2} className="text-gold" aria-hidden />
              Full screen
            </button>
          )}
          <button type="button" onClick={playIntro} className={CONTROL}>
            <Clapperboard size={20} strokeWidth={2} className="text-gold" aria-hidden />
            Play intro
          </button>
        </div>
      )}
      {sound && !unlocked && (
        // Browsers block sound until the page is clicked once. Small and in a
        // corner, because it shows on the LED wall until someone clicks it.
        <button type="button" onClick={unlock} className={CONTROL + " fixed bottom-4 right-4 z-10"}>
          <Volume2 size={20} strokeWidth={2} className="text-gold" aria-hidden />
          Click to enable sound
        </button>
      )}
      <header className="flex items-center justify-between gap-4">
        <p className="font-heavy text-[15px] uppercase tracking-[0.2em] text-text-on-glass sm:text-[20px]">
          Nourish GOT <span className="text-gold">Talent</span>
        </p>
        <AnimatePresence>
          {act && (
            <motion.span
              initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.8 }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
              transition={reduced ? { duration: 0.2 } : { type: "spring", stiffness: 400, damping: 22 }}
              className="flex items-center gap-2 rounded-pill bg-gold px-4 py-1.5 font-heavy text-caption uppercase tracking-[0.2em] text-bg-base sm:text-[15px]"
            >
              <span className="size-2 animate-pulse rounded-pill bg-primary" aria-hidden />
              On stage
            </motion.span>
          )}
        </AnimatePresence>
      </header>

      <div className="flex flex-1 items-center justify-center py-8">
        <AnimatePresence mode="wait">
          {act ? <Spotlight key={act.id} act={act} /> : <Intermission key="intermission" />}
        </AnimatePresence>
      </div>
    </main>
  );
}

/* ------------------------------------------------------------------ */

// The LED backdrop: a seamless 20 s spotlight-stage loop, rendered at the LED
// wall's native 1520x640 (public/stage-loop.mp4). Full strength while an act is
// on stage, dimmed between acts. It pauses when the tab is hidden, and under
// prefers-reduced-motion only its still poster frame shows. z-index -1 puts it
// above body::before's gradient and below everything else on the page.
function StageLoop({ live }: { live: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const visible = usePageVisible();
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!reduced && visible) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [reduced, visible]);

  return (
    <motion.video
      ref={ref}
      aria-hidden
      src="/stage-loop.mp4"
      poster="/stage-loop-poster.jpg"
      muted
      loop
      playsInline
      preload="auto"
      initial={{ opacity: 0 }}
      animate={{ opacity: live ? 1 : 0.4 }}
      transition={{ duration: reduced ? 0.2 : 1.2, ease: "easeInOut" }}
      className="pointer-events-none fixed inset-0 size-full object-cover"
      style={{ zIndex: -1 }}
    />
  );
}

// The judge phone's 200ms slide reads as a hard cut from the back of a hall,
// so the projector stages its own reveal: the spotlight blooms, the act number
// tracks in, the name rises out of a blur, then the detail pills land — about
// 1.1s end to end. Exits are short and accelerate away so the next act is not
// kept waiting. Under prefers-reduced-motion every piece is an opacity fade
// and the ambient loops are dropped.
const EASE_REVEAL = [0.05, 0.7, 0.1, 1] as const;
const EASE_EXIT = [0.3, 0, 1, 1] as const;

const fade: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: { duration: 0.3 } },
};

const SCENE_VARIANTS = {
  full: {
    scene: {
      hidden: {},
      shown: { transition: { delayChildren: stagger(0.12) } },
      exit: { opacity: 0, y: -24, scale: 0.98, transition: { duration: 0.25, ease: EASE_EXIT } },
    },
    glow: {
      hidden: { opacity: 0, scale: 0.5 },
      shown: { opacity: 1, scale: 1, transition: { duration: 1, ease: EASE_REVEAL } },
    },
    eyebrow: {
      hidden: { opacity: 0, y: 16, letterSpacing: "0.6em" },
      shown: {
        opacity: 1,
        y: 0,
        letterSpacing: "0.3em",
        transition: { duration: 0.6, ease: EASE_REVEAL },
      },
    },
    words: {
      hidden: {},
      shown: { transition: { delayChildren: stagger(0.05) } },
    },
    word: {
      hidden: { opacity: 0, y: 48, filter: "blur(12px)" },
      shown: {
        opacity: 1,
        y: 0,
        filter: "blur(0px)",
        transition: { duration: 0.7, ease: EASE_REVEAL },
      },
    },
    hero: {
      hidden: { opacity: 0, y: 48, scale: 0.92, filter: "blur(12px)" },
      shown: {
        opacity: 1,
        y: 0,
        scale: 1,
        filter: "blur(0px)",
        transition: { duration: 0.7, ease: EASE_REVEAL },
      },
    },
    rise: {
      hidden: { opacity: 0, y: 16 },
      shown: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE_REVEAL } },
    },
    pills: {
      hidden: {},
      shown: { transition: { delayChildren: stagger(0.08, { startDelay: 0.15 }) } },
    },
    pill: {
      hidden: { opacity: 0, y: 20, scale: 0.9 },
      shown: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 380, damping: 24 } },
    },
    badge: {
      hidden: { opacity: 0, scale: 0, rotate: -45 },
      shown: {
        opacity: 1,
        scale: 1,
        rotate: 0,
        transition: { type: "spring", stiffness: 260, damping: 16 },
      },
    },
  },
  reduced: {
    scene: { hidden: {}, shown: {}, exit: { opacity: 0, transition: { duration: 0.2 } } },
    glow: fade,
    eyebrow: fade,
    words: { hidden: {}, shown: {} },
    word: fade,
    hero: fade,
    rise: fade,
    pills: { hidden: {}, shown: {} },
    pill: fade,
    badge: fade,
  },
} satisfies Record<string, Record<string, Variants>>;

const CONTROL =
  "glass flex min-h-11 items-center gap-2 rounded-pill px-4 font-sans text-button font-semibold text-text-on-glass transition-colors hover:border-gold/60";

const MOUSE_IDLE_MS = 3000;

// True while the mouse has moved in the last few seconds.
function useMouseActive() {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let timer = 0;
    const onMove = () => {
      setActive(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setActive(false), MOUSE_IDLE_MS);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerdown", onMove);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
    };
  }, []);
  return active;
}

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

function useFullscreen() {
  return useSyncExternalStore(subscribeFullscreen, () => document.fullscreenElement !== null);
}

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

// The ambient loops run indefinitely, so they stop while the projector tab is
// hidden (window minimised, operator switched away) instead of burning GPU.
function usePageVisible() {
  return useSyncExternalStore(subscribeVisibility, () => document.visibilityState === "visible");
}

function useSceneVariants() {
  const reduced = useReducedMotion() ?? false;
  const visible = usePageVisible();
  return {
    ambient: !reduced && visible,
    v: reduced ? SCENE_VARIANTS.reduced : SCENE_VARIANTS.full,
  };
}

function Spotlight({ act }: { act: OnStage }) {
  const { ambient, v } = useSceneVariants();
  const label = actLabel(act);

  const lineup =
    act.performer_type === "group"
      ? `Group of ${act.performer_count}`
      : act.performer_type === "duo"
        ? "Duo"
        : "Solo";

  return (
    <motion.section
      variants={v.scene}
      initial="hidden"
      animate="shown"
      exit="exit"
      className="relative isolate w-full max-w-6xl text-center"
    >
      {/* Gold spotlight behind the act: blooms in, then breathes while they perform. */}
      <motion.div
        variants={v.glow}
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 -z-10 size-[min(110vw,1000px)] -translate-x-1/2 -translate-y-1/2"
      >
        <motion.div
          animate={ambient ? { scale: [1, 1.06, 1], opacity: [1, 0.7, 1] } : { scale: 1, opacity: 1 }}
          transition={ambient ? { duration: 5, ease: "easeInOut", repeat: Infinity } : { duration: 0.3 }}
          className="size-full rounded-pill bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--color-gold)_22%,transparent),transparent)]"
        />
      </motion.div>

      {act.running_order !== null && (
        <motion.p
          variants={v.eyebrow}
          className="font-heavy text-[15px] uppercase tracking-[0.3em] text-gold sm:text-[22px]"
        >
          Act {act.running_order}
        </motion.p>
      )}

      {/* Word by word, so a long act name builds across the screen rather than
          landing as one block. The heading's accessible name stays whole. */}
      <motion.h1
        variants={v.words}
        aria-label={label}
        className="mt-4 font-heavy text-[clamp(44px,9vw,148px)] uppercase leading-[0.95] text-text-on-glass [overflow-wrap:anywhere] [text-shadow:5px_5px_0_var(--color-primary)]"
      >
        {label.split(/\s+/).map((word, i) => (
          <Fragment key={i}>
            {i > 0 && " "}
            <motion.span variants={v.word} aria-hidden className="inline-block">
              {word}
            </motion.span>
          </Fragment>
        ))}
      </motion.h1>

      <motion.ul
        variants={v.pills}
        className="mt-10 flex flex-wrap items-center justify-center gap-3 sm:gap-4"
      >
        {[act.outlet?.name, categoryLabel(act), lineup].filter(Boolean).map((item) => (
          <motion.li
            key={item}
            variants={v.pill}
            className="glass rounded-pill px-5 py-2 font-display text-[20px] uppercase tracking-wide text-text-on-glass sm:px-7 sm:text-[32px]"
          >
            {item}
          </motion.li>
        ))}
      </motion.ul>
    </motion.section>
  );
}

function Intermission() {
  const { ambient, v } = useSceneVariants();

  return (
    <motion.section
      variants={v.scene}
      initial="hidden"
      animate="shown"
      exit="exit"
      className="text-center"
    >
      <motion.div variants={v.badge} className="mx-auto w-fit">
        {/* Idle float plus a halo ring, so the room can tell the screen is live. */}
        <motion.div
          animate={ambient ? { y: [0, -8, 0] } : { y: 0 }}
          transition={ambient ? { duration: 4, ease: "easeInOut", repeat: Infinity } : { duration: 0.3 }}
          className="relative flex size-16 items-center justify-center rounded-pill bg-gold sm:size-20"
        >
          {ambient && (
            <motion.span
              aria-hidden
              animate={{ scale: [1, 1.9], opacity: [0.7, 0] }}
              transition={{ duration: 2.4, ease: "easeOut", repeat: Infinity, repeatDelay: 0.4 }}
              className="absolute inset-0 rounded-pill border-2 border-gold"
            />
          )}
          <Sparkles size={32} strokeWidth={1.5} className="text-bg-base" aria-hidden />
        </motion.div>
      </motion.div>

      <motion.h1
        variants={v.hero}
        className="mt-8 font-heavy text-[clamp(40px,7vw,112px)] uppercase leading-[0.95] text-text-on-glass [text-shadow:5px_5px_0_var(--color-primary)]"
      >
        Up <span className="text-gold">next</span>
      </motion.h1>
      <motion.p
        variants={v.rise}
        className="mt-6 font-display text-[20px] uppercase tracking-[0.2em] text-text-on-glass/70 sm:text-[28px]"
      >
        The next act is getting ready
      </motion.p>
    </motion.section>
  );
}
