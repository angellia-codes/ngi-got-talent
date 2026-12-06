import type { ReactNode } from "react";
import { Music, Pause, Play, Square } from "lucide-react";
import {
  formatClock,
  livePosition,
  musicPill,
  trackFor,
  type AudioSettings,
  type AudioState,
  type StageReport,
} from "../lib/actMusic.ts";

// The music row on an Admin act card. Admin is the remote; the stage laptop
// plays. Renders nothing for an act without a track (live singers).
export function ActMusicControls({
  code,
  settings,
  report,
  busy,
  onCommand,
}: {
  code: string;
  settings: AudioSettings | null;
  report: StageReport | null;
  busy: boolean;
  onCommand: (state: AudioState, code: string | null, position: number) => void;
}) {
  const track = trackFor(code);
  if (!track) return null;

  const mine = settings?.audio_code === code;
  const reported = report?.code === code ? report : null;
  const ended = reported?.state === "ended";
  const playing = mine && settings?.audio_state === "playing" && !ended;
  const paused = mine && settings?.audio_state === "paused";

  // Never displayed: only Pause needs it, so a resume starts at the right second.
  // The stage's own report wins over the clock maths when there is one.
  function position(): number {
    if (reported) return reported.position;
    return settings ? livePosition(settings, Date.now()) : 0;
  }

  // The pill trusts the stage's own report; the buttons follow the intent.
  const pill = musicPill(code, settings, report);
  const pillStyle =
    pill === "Playing"
      ? "bg-gold text-bg-base"
      : pill === "Paused" || pill === "Finished"
        ? "border border-gold/60 text-gold-light"
        : "border border-secondary bg-secondary/20 text-text-on-glass";

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-glass-border pt-4">
      <p className="mr-auto flex items-center gap-2 font-sans text-caption text-text-on-glass/70">
        <Music size={16} strokeWidth={2} className="text-gold" aria-hidden />
        Track {formatClock(track.duration)}
        {pill && (
          <span className={"rounded-pill px-3 py-1 font-semibold " + pillStyle}>
            {pill}
          </span>
        )}
      </p>

      {playing ? (
        <MusicButton busy={busy} primary onClick={() => onCommand("paused", code, position())}>
          <Pause size={20} strokeWidth={2} />
          Pause
        </MusicButton>
      ) : (
        <MusicButton
          busy={busy}
          primary
          onClick={() =>
            onCommand("playing", code, paused ? Number(settings?.audio_position ?? 0) : 0)
          }
        >
          <Play size={20} strokeWidth={2} />
          Play
        </MusicButton>
      )}
      {mine && (
        <MusicButton busy={busy} onClick={() => onCommand("stopped", null, 0)}>
          <Square size={20} strokeWidth={2} />
          Stop
        </MusicButton>
      )}
    </div>
  );
}

function MusicButton({
  busy,
  primary = false,
  onClick,
  children,
}: {
  busy: boolean;
  primary?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={
        "flex min-h-11 items-center gap-2 rounded-button px-4 font-sans text-button font-semibold transition-colors disabled:opacity-60 " +
        (primary
          ? "bg-gold text-bg-base hover:bg-gold-light"
          : "border border-glass-border text-text-on-glass hover:border-gold/60")
      }
    >
      {children}
    </button>
  );
}
