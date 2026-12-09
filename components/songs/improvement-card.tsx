"use client";

import { forwardRef, useMemo } from "react";
import logoAsset from "@/lib/logos/logo.png";
import type {
  FeedbackStrength,
  LineImprovement,
} from "@/lib/songs/lineImprovements";
import {
  INSTAGRAM_CAROUSEL_HEIGHT,
  INSTAGRAM_CAROUSEL_WIDTH,
} from "@/lib/songs/instagramCarousel";
import { alignSemanticLyricLines } from "@/lib/songs/lyricLineAlign";
import {
  lyricPhraseDiff,
  type LyricDiffSegment,
} from "@/lib/songs/lyricPhraseDiff";

const logoSrc = typeof logoAsset === "string" ? logoAsset : logoAsset.src;

/** Matches DraftEditor / CritiqueDisplayPanel strength colors. */
function strengthTone(strength: FeedbackStrength): {
  rule: string;
  label: string;
  lyric: string;
  /** Phrase highlight wash — same family as feedback label/border. */
  mark: string;
} {
  if (strength === "strong") {
    return {
      rule: "border-green-600/70",
      label: "text-emerald-300",
      lyric: "text-zinc-100",
      mark: "rounded-[3px] bg-emerald-500/10 text-emerald-200",
    };
  }
  if (strength === "promising") {
    return {
      rule: "border-blue-500/75",
      label: "text-sky-300",
      lyric: "text-sky-50",
      mark: "rounded-[3px] bg-sky-500/10 text-sky-200",
    };
  }
  return {
    rule: "border-violet-400/70",
    label: "text-violet-300",
    lyric: "text-zinc-100",
    mark: "rounded-[3px] bg-violet-500/10 text-violet-200",
  };
}

export const ImprovementCard = forwardRef<
  HTMLElement,
  {
    improvement: LineImprovement;
    pieceTitle: string;
    className?: string;
    /** Preview fits content; Instagram is a fixed 1:1 export frame. */
    variant?: "preview" | "instagram";
  }
>(function ImprovementCard(props, ref) {
  const {
    improvement,
    pieceTitle,
    className,
    variant = "preview",
  } = props;
  const beforeTone = strengthTone(improvement.strength);
  const afterTone = strengthTone(improvement.afterStrength ?? "strong");
  const isIg = variant === "instagram";

  const alignedLyrics = useMemo(() => {
    const { beforeLines, afterLines } = alignSemanticLyricLines(
      improvement.beforeLine,
      improvement.afterLine,
    );
    const rowCount = Math.max(beforeLines.length, afterLines.length);
    const beforeRows: LyricDiffSegment[][] = [];
    const afterRows: LyricDiffSegment[][] = [];
    for (let i = 0; i < rowCount; i++) {
      const b = beforeLines[i] ?? "";
      const a = afterLines[i] ?? "";
      if (!b && !a) continue;
      const diff = lyricPhraseDiff(b || " ", a || " ");
      // If one side is empty, treat the other as fully changed.
      beforeRows.push(
        b ?
          diff.before
        : [],
      );
      afterRows.push(
        a ?
          diff.after
        : [],
      );
    }
    // Drop empty sides so we don't render blank lyric rows.
    return {
      beforeRows: beforeRows.filter((row) => row.length > 0),
      afterRows: afterRows.filter((row) => row.length > 0),
    };
  }, [improvement.afterLine, improvement.beforeLine]);

  return (
    <article
      ref={ref}
      className={
        isIg ?
          `relative box-border flex flex-col overflow-hidden border-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(59,130,246,0.10),_transparent_42%),linear-gradient(180deg,#18181b_0%,#09090b_100%)] ${className ?? ""}`
        : `relative flex w-full flex-col overflow-hidden rounded-xl border-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(59,130,246,0.10),_transparent_42%),linear-gradient(180deg,#18181b_0%,#09090b_100%)] px-3.5 py-3 ${className ?? ""}`
      }
      style={
        isIg ?
          {
            width: INSTAGRAM_CAROUSEL_WIDTH,
            height: INSTAGRAM_CAROUSEL_HEIGHT,
            padding: "80px",
            border: "0",
            outline: "none",
            boxShadow: "none",
          }
        : undefined
      }
    >
      <header className="shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div
            className={
              isIg ?
                "flex min-w-0 items-center gap-3"
              : "flex min-w-0 items-center gap-2"
            }
          >
            {/* Plain img so html-to-image can rasterize the mark reliably. */}
            <img
              src={logoSrc}
              alt=""
              width={isIg ? 36 : 18}
              height={isIg ? 36 : 18}
              className={
                isIg ?
                  "h-9 w-9 shrink-0 object-contain"
                : "h-[18px] w-[18px] shrink-0 object-contain"
              }
              draggable={false}
            />
            <p
              className={
                isIg ?
                  "text-[26px] font-bold tracking-tight text-zinc-100"
                : "text-[0.8rem] font-bold tracking-tight text-zinc-100"
              }
            >
              LineRoom
            </p>
          </div>
          <p
            className={
              isIg ?
                "shrink-0 font-mono text-[17px] tabular-nums text-zinc-400"
              : "shrink-0 font-mono text-[0.68rem] tabular-nums text-zinc-400"
            }
          >
            v{improvement.priorVersionNumber}
            <span className={isIg ? "mx-2 text-zinc-600" : "mx-1 text-zinc-600"}>
              →
            </span>
            v{improvement.currentVersionNumber}
          </p>
        </div>
        <p
          className={
            isIg ?
              "mt-7 text-[14px] font-medium uppercase tracking-[0.18em] text-zinc-400"
            : "mt-5 text-[0.58rem] font-medium uppercase tracking-[0.14em] text-zinc-400"
          }
        >
          Lyric evolution
        </p>
        <h3
          className={
            isIg ?
              "mt-1.5 max-w-full truncate text-[15px] font-normal leading-snug tracking-normal text-zinc-400"
            : "mt-0.5 truncate text-[0.7rem] font-normal leading-snug tracking-normal text-zinc-400"
          }
        >
          {pieceTitle.trim() || "Untitled piece"}
        </h3>
      </header>

      <div
        className={
          isIg ?
            // Slightly tighter metadata→before gap; center block; allow scroll if long.
            "mt-2.5 flex min-h-0 flex-1 flex-col justify-center overflow-y-auto"
          : "mt-4 flex flex-col space-y-2"
        }
      >
        <div
          className={
            isIg ?
              // Cohesive before → after block with consistent 28px section gaps.
              "flex flex-col gap-7"
            : "flex flex-col space-y-2"
          }
        >
          <EditorialBeat
            label="Before"
            lyricRows={alignedLyrics.beforeRows}
            note={improvement.feedback}
            noteLabel="Feedback"
            tone={beforeTone}
            variant={variant}
            noteClamp={isIg ? "" : "line-clamp-3"}
          />

          <div
            className={
              isIg ?
                "flex items-center justify-center gap-4"
              : "flex items-center justify-center gap-2.5 py-0.5"
            }
            aria-hidden
          >
            <div
              className={
                isIg ?
                  "h-px w-16 bg-zinc-700/80"
                : "h-px w-8 bg-zinc-700/80"
              }
            />
            <span
              className={
                isIg ?
                  "text-[22px] leading-none text-zinc-500"
                : "text-sm leading-none text-zinc-500"
              }
            >
              ↓
            </span>
            <div
              className={
                isIg ?
                  "h-px w-16 bg-zinc-700/80"
                : "h-px w-8 bg-zinc-700/80"
              }
            />
          </div>

          <EditorialBeat
            label="After"
            lyricRows={alignedLyrics.afterRows}
            note={improvement.afterPraise}
            noteLabel="Why it works"
            tone={afterTone}
            variant={variant}
            noteClamp={isIg ? "" : "line-clamp-2"}
            emphasizeLyric
          />
        </div>
      </div>

      <footer
        className={
          isIg ?
            "mt-9 shrink-0"
          : "mt-9 shrink-0"
        }
      >
        <p
          className={
            isIg ?
              "text-[15px] font-medium tracking-wide text-zinc-300"
            : "text-[0.7rem] font-medium tracking-wide text-zinc-300"
          }
        >
          lineroom.app
        </p>
      </footer>
    </article>
  );
});

function EditorialBeat(props: {
  label: string;
  lyricRows: LyricDiffSegment[][];
  note: string | null;
  noteLabel: string;
  tone: ReturnType<typeof strengthTone>;
  variant: "preview" | "instagram";
  noteClamp: string;
  emphasizeLyric?: boolean;
}) {
  const isIg = props.variant === "instagram";
  const changeClass = props.tone.mark;

  const lyricClass =
    isIg ?
      `font-serif text-[42px] leading-[1.35] text-balance ${props.tone.lyric} ${
        props.emphasizeLyric ? "font-medium" : ""
      }`
    : `font-serif text-[0.95rem] leading-snug text-balance ${props.tone.lyric} ${
        props.emphasizeLyric ? "font-medium" : ""
      }`;

  return (
    <section
      className={
        isIg ?
          `min-w-0 border-l-[3px] pl-6 ${props.tone.rule}`
        : `min-w-0 border-l-2 pl-3 ${props.tone.rule}`
      }
    >
      <p
        className={
          isIg ?
            `text-[14px] font-semibold uppercase tracking-[0.2em] ${props.tone.label}`
          : `text-[0.62rem] font-semibold uppercase tracking-[0.16em] ${props.tone.label}`
        }
      >
        {props.label}
      </p>
      <div className={isIg ? "mt-3 space-y-1" : "mt-1.5 space-y-0.5"}>
        {props.lyricRows.map((segments, rowIdx) => (
          <p key={rowIdx} className={lyricClass}>
            {rowIdx === 0 ?
              <span aria-hidden>“</span>
            : null}
            {segments.map((seg, i) =>
              seg.changed ?
                <mark key={i} className={changeClass}>
                  {seg.text}
                </mark>
              : <span key={i}>{seg.text}</span>,
            )}
            {rowIdx === props.lyricRows.length - 1 ?
              <span aria-hidden>”</span>
            : null}
          </p>
        ))}
      </div>
      {props.note ?
        <div className={isIg ? "mt-4" : "mt-3"}>
          <p
            className={
              isIg ?
                `text-[13px] font-semibold uppercase tracking-[0.18em] ${props.tone.label}`
              : `text-[0.58rem] font-semibold uppercase tracking-[0.14em] ${props.tone.label}`
            }
          >
            {props.noteLabel}
          </p>
          <p
            className={
              isIg ?
                `mt-2 text-[24px] leading-relaxed text-zinc-300 ${props.noteClamp}`
              : `mt-1 text-[0.72rem] leading-relaxed text-zinc-300 ${props.noteClamp}`
            }
          >
            {props.note}
          </p>
        </div>
      : null}
    </section>
  );
}
