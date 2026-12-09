"use client";

import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { LINE_FEEDBACK_MARK_ATTR } from "@/lib/draft/lineFeedbackPointer";
import {
  guestTourCopy,
  GUEST_WORKFLOW_TOUR_TARGETS,
  type GuestWorkflowTourStep,
} from "@/lib/onboarding/guestWorkflowTour";

type Props = {
  open: boolean;
  step: GuestWorkflowTourStep;
  activeReviseLineIdx: number | null;
  reviseIndex: number;
  reviseTotal: number;
  primaryEnabled: boolean;
  activeLineEdited?: boolean;
  isLastReviseLine?: boolean;
  dismissible?: boolean;
  /** Remeasure when mobile/doc panes finish switching (e.g. critique → draft). */
  layoutEpoch: string;
  /** Remeasure revise spotlight when draft text changes. */
  contentEpoch?: string;
  onPrimary: () => void;
  onSkipLine: () => void;
  onNextLine: () => void;
  onBack: () => void;
  onDismiss: () => void;
};

type Rect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

const PADDING = 8;
const CARD_GAP = 12;
const CARD_WIDTH = 320;
const MEASURE_ATTEMPTS = 45;

function targetSelector(
  step: GuestWorkflowTourStep,
  reviseLineIdx: number | null,
): string {
  if (step === "paste") {
    return `[data-tour-target="${GUEST_WORKFLOW_TOUR_TARGETS.draft}"]`;
  }
  if (step === "generate" || step === "regenerate") {
    return `[data-tour-target="${GUEST_WORKFLOW_TOUR_TARGETS.generateCritique}"]`;
  }
  if (step === "read") {
    return `[data-tour-target="${GUEST_WORKFLOW_TOUR_TARGETS.critiquePanel}"]`;
  }
  if (step === "revise" && reviseLineIdx != null) {
    return `[${LINE_FEEDBACK_MARK_ATTR}="${reviseLineIdx}"]`;
  }
  return `[data-tour-target="${GUEST_WORKFLOW_TOUR_TARGETS.draft}"]`;
}

function isUsableRect(r: DOMRectReadOnly): boolean {
  return r.width >= 2 && r.height >= 2 && r.bottom > 0 && r.top < window.innerHeight;
}

let lineMeasureCanvas: HTMLCanvasElement | null = null;

function draftTextarea(): HTMLTextAreaElement | null {
  const draft = document.querySelector(
    `[data-tour-target="${GUEST_WORKFLOW_TOUR_TARGETS.draft}"]`,
  );
  if (!(draft instanceof HTMLElement) || draft.classList.contains("hidden")) {
    return null;
  }
  const ta = draft.querySelector("textarea");
  return ta instanceof HTMLTextAreaElement ? ta : null;
}

function lineMetrics(ta: HTMLTextAreaElement) {
  const style = window.getComputedStyle(ta);
  const fontSize = parseFloat(style.fontSize) || 14;
  const lineHeight =
    style.lineHeight === "normal" ?
      fontSize * 1.625
    : parseFloat(style.lineHeight) || fontSize * 1.625;
  return {
    style,
    fontSize,
    lineHeight,
    paddingTop: parseFloat(style.paddingTop) || 0,
    paddingLeft: parseFloat(style.paddingLeft) || 0,
  };
}

/** Scroll the draft textarea so a feedback line is on-screen, then sync backdrop. */
function revealDraftLine(lineIdx: number) {
  const ta = draftTextarea();
  if (!ta) return;

  const { lineHeight, paddingTop } = lineMetrics(ta);
  const lineTop = paddingTop + lineIdx * lineHeight;
  const margin = Math.min(80, ta.clientHeight * 0.25);
  let nextTop = ta.scrollTop;
  if (lineTop < ta.scrollTop + margin) {
    nextTop = Math.max(0, lineTop - margin);
  } else if (lineTop + lineHeight > ta.scrollTop + ta.clientHeight - margin) {
    nextTop = Math.max(0, lineTop + lineHeight - ta.clientHeight + margin);
  }
  if (Math.abs(nextTop - ta.scrollTop) < 1) return;
  ta.scrollTop = nextTop;
  // Keep highlight backdrop locked to the textarea (avoids ghost lyric fragments).
  const backdrop = ta.parentElement?.querySelector(
    "[aria-hidden] .will-change-transform",
  );
  if (backdrop instanceof HTMLElement) {
    backdrop.style.transform = `translate3d(-${ta.scrollLeft}px,-${ta.scrollTop}px,0)`;
  }
  ta.dispatchEvent(new Event("scroll"));
}

function measureLineTextWidth(ta: HTMLTextAreaElement, lineText: string) {
  if (!lineMeasureCanvas) lineMeasureCanvas = document.createElement("canvas");
  const ctx = lineMeasureCanvas.getContext("2d");
  if (!ctx) return 8;
  const { style } = lineMetrics(ta);
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return Math.max(ctx.measureText(lineText.length > 0 ? lineText : " ").width, 8);
}

/** Spotlight a draft line; grows with live text even after the mark is replaced. */
function measureReviseLine(lineIdx: number): Rect | null {
  const ta = draftTextarea();
  if (!ta) return null;

  const { lineHeight, paddingTop, paddingLeft } = lineMetrics(ta);
  const lines = ta.value.replace(/\r\n/g, "\n").split("\n");
  const lineText = lines[lineIdx] ?? "";
  const textWidth = measureLineTextWidth(ta, lineText);
  const taRect = ta.getBoundingClientRect();

  const mark = document.querySelector(
    `[${LINE_FEEDBACK_MARK_ATTR}="${lineIdx}"]`,
  );
  if (mark instanceof HTMLElement) {
    const r = mark.getBoundingClientRect();
    if (isUsableRect(r)) {
      const width = Math.max(r.width, textWidth) + PADDING * 2;
      return {
        top: r.top - PADDING,
        left: r.left - PADDING,
        width,
        height: Math.max(r.height, lineHeight) + PADDING * 2,
      };
    }
  }

  const top = taRect.top + paddingTop + lineIdx * lineHeight - ta.scrollTop;
  const left = taRect.left + paddingLeft - ta.scrollLeft;
  const rect = {
    top: top - PADDING,
    left: left - PADDING,
    width: textWidth + PADDING * 2,
    height: lineHeight + PADDING * 2,
  };
  if (!isUsableRect(new DOMRect(rect.left, rect.top, rect.width, rect.height))) {
    return null;
  }
  return rect;
}

function measureTarget(
  step: GuestWorkflowTourStep,
  reviseLineIdx: number | null,
): Rect | null {
  if (step === "revise" && reviseLineIdx != null) {
    return measureReviseLine(reviseLineIdx);
  }
  const el = document.querySelector(targetSelector(step, reviseLineIdx));
  if (!(el instanceof HTMLElement)) return null;
  const r = el.getBoundingClientRect();
  if (!isUsableRect(r)) return null;
  return {
    top: r.top - PADDING,
    left: r.left - PADDING,
    width: r.width + PADDING * 2,
    height: r.height + PADDING * 2,
  };
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function GuestWorkflowTour({
  open,
  step,
  activeReviseLineIdx,
  reviseIndex,
  reviseTotal,
  primaryEnabled,
  activeLineEdited = false,
  isLastReviseLine = false,
  dismissible = true,
  layoutEpoch,
  contentEpoch = "",
  onPrimary,
  onSkipLine,
  onNextLine,
  onBack,
  onDismiss,
}: Props) {
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const [isNarrow, setIsNarrow] = useState(false);

  const copy = guestTourCopy(step, {
    reviseIndex,
    reviseTotal: Math.max(reviseTotal, 1),
    pasteReady: step === "paste" && primaryEnabled,
    activeLineEdited,
    isLastReviseLine,
  });

  const refresh = useCallback(() => {
    setIsNarrow(window.matchMedia("(max-width: 1023px)").matches);
    setRect(measureTarget(step, activeReviseLineIdx));
  }, [activeReviseLineIdx, step]);

  // Scroll once when the active revise line changes (not on every remasure).
  useLayoutEffect(() => {
    if (!open || step !== "revise" || activeReviseLineIdx == null) return;
    revealDraftLine(activeReviseLineIdx);
    const id = requestAnimationFrame(() => refresh());
    return () => cancelAnimationFrame(id);
  }, [activeReviseLineIdx, open, refresh, step]);

  useLayoutEffect(() => {
    if (!open) return;
    let cancelled = false;
    let attempts = 0;
    let raf = 0;
    let timer = 0;

    const tick = () => {
      if (cancelled) return;
      refresh();
      attempts += 1;
      const measured = measureTarget(step, activeReviseLineIdx);
      if (measured || attempts >= MEASURE_ATTEMPTS) return;
      raf = requestAnimationFrame(tick);
    };

    // Clear stale hole from the previous step immediately.
    setRect(null);
    tick();
    // Pane switches can land after the first paint; keep polling briefly.
    // On revise, keep polling so the hole tracks live edits (measure only, no scroll).
    const keepPolling = step === "revise";
    timer = window.setInterval(() => {
      if (cancelled) return;
      refresh();
      if (!keepPolling && measureTarget(step, activeReviseLineIdx)) {
        window.clearInterval(timer);
      }
    }, keepPolling ? 100 : 50);
    const stopTimer =
      keepPolling ? 0 : (
        window.setTimeout(() => window.clearInterval(timer), 1500)
      );

    const onResize = () => refresh();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);

    const ro = new ResizeObserver(() => refresh());
    ro.observe(document.documentElement);
    const draft = document.querySelector(
      `[data-tour-target="${GUEST_WORKFLOW_TOUR_TARGETS.draft}"]`,
    );
    if (draft instanceof HTMLElement) ro.observe(draft);
    const ta = draftTextarea();
    if (ta) {
      ro.observe(ta);
      ta.addEventListener("input", onResize);
    }
    // Avoid mark.scrollIntoView — it desyncs the transparent textarea / backdrop pair.
    const target = document.querySelector(
      targetSelector(step, activeReviseLineIdx),
    );
    if (target instanceof HTMLElement) {
      ro.observe(target);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
      if (stopTimer) window.clearTimeout(stopTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      ta?.removeEventListener("input", onResize);
      ro.disconnect();
    };
  }, [open, step, activeReviseLineIdx, layoutEpoch, refresh]);

  // Keep the revise spotlight sized to the live line as the user types.
  useLayoutEffect(() => {
    if (!open || step !== "revise" || !contentEpoch) return;
    refresh();
    const id = requestAnimationFrame(() => refresh());
    return () => cancelAnimationFrame(id);
  }, [contentEpoch, open, refresh, step, activeReviseLineIdx]);

  useLayoutEffect(() => {
    if (!open || !rect) return;
    const card = cardRef.current;
    const cardH = card?.offsetHeight ?? 160;
    const cardW = Math.min(CARD_WIDTH, window.innerWidth - 24);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tabBarReserve = isNarrow ? 72 : 0;
    const pasteReadyPrompt = step === "paste" && primaryEnabled;

    // After paste: center the "ready to continue?" card so it is unmistakable.
    if (pasteReadyPrompt) {
      setCardPos({
        top: clamp((vh - cardH) / 2, 12, vh - cardH - 12 - tabBarReserve),
        left: (vw - cardW) / 2,
      });
      return;
    }

    if (isNarrow || step === "revise") {
      // Keep the coach card clear of the lit line so the user can click it.
      const gap = step === "revise" ? 20 : CARD_GAP;
      let top = rect.top - cardH - gap;
      if (top < 12) {
        top = clamp(
          rect.top + rect.height + gap,
          12,
          vh - cardH - 12 - tabBarReserve,
        );
      }
      setCardPos({
        top: clamp(top, 12, vh - cardH - 12 - tabBarReserve),
        left: isNarrow ? (vw - cardW) / 2 : clamp(rect.left, 12, vw - cardW - 12),
      });
      return;
    }

    let top = rect.top + rect.height + CARD_GAP;
    let left = clamp(rect.left, 12, vw - cardW - 12);

    if (top + cardH > vh - 12) {
      top = rect.top - cardH - CARD_GAP;
    }
    if (top < 12) {
      top = clamp(rect.top + 12, 12, vh - cardH - 12);
      left = clamp(rect.left + rect.width + CARD_GAP, 12, vw - cardW - 12);
      if (left + cardW > vw - 12) {
        left = clamp(rect.left - cardW - CARD_GAP, 12, vw - cardW - 12);
      }
    }

    setCardPos({ top, left });
  }, [open, rect, isNarrow, step, activeReviseLineIdx, primaryEnabled]);

  if (!open) return null;

  const hole = rect ?? {
    top: Math.max(24, window.innerHeight * 0.2),
    left: Math.max(24, window.innerWidth * 0.1),
    width: Math.min(480, window.innerWidth - 48),
    height: Math.min(280, window.innerHeight * 0.4),
  };
  const waiting = step === "generate" || step === "regenerate";
  const showBack = step !== "paste";

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[190]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        aria-hidden
        className="absolute rounded-xl transition-[top,left,width,height] duration-200 ease-out"
        style={{
          top: hole.top,
          left: hole.left,
          width: hole.width,
          height: hole.height,
          boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.72)",
        }}
      />
      <div
        aria-hidden
        className="absolute rounded-xl ring-2 ring-emerald-500/70"
        style={{
          top: hole.top,
          left: hole.left,
          width: hole.width,
          height: hole.height,
        }}
      />

      <div
        ref={cardRef}
        className="pointer-events-auto absolute z-[2] w-[min(20rem,calc(100vw-1.5rem))] rounded-xl border border-zinc-700 bg-zinc-950 p-4 shadow-xl"
        style={{ top: cardPos.top, left: cardPos.left }}
      >
        <div className="flex items-start justify-between gap-3">
          <p
            id={titleId}
            className="text-xs font-semibold uppercase tracking-wide text-emerald-400"
          >
            {copy.stepLabel}
          </p>
          {dismissible ?
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Close tutorial"
              className=" -mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
            >
              ✕
            </button>
          : null}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-zinc-200">{copy.body}</p>
        <div
          className={`mt-4 flex flex-wrap items-center gap-2 ${step === "revise" || !dismissible ? "justify-end" : ""}`}
        >
          {dismissible && step !== "revise" ?
            <button
              type="button"
              onClick={onDismiss}
              className="mr-auto rounded-lg px-3 py-2 text-sm font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200"
            >
              Skip tour
            </button>
          : null}
          {copy.showSkipLine ?
            <button
              type="button"
              onClick={onSkipLine}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-300 transition hover:bg-zinc-900"
            >
              Skip line
            </button>
          : null}
          {showBack ?
            <button
              type="button"
              onClick={onBack}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm font-medium text-zinc-300 transition hover:bg-zinc-900"
            >
              Back
            </button>
          : null}
          {copy.showNextLine ?
            <button
              type="button"
              onClick={onNextLine}
              className="rounded-lg bg-emerald-700/90 px-3 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-600"
            >
              {copy.nextLineLabel ?? "Next line"}
            </button>
          : null}
          {!waiting && (step !== "revise" || primaryEnabled) ?
            <button
              type="button"
              onClick={onPrimary}
              disabled={!primaryEnabled}
              className={`rounded-lg bg-emerald-700/90 px-3 py-2 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-40 ${
                step === "paste" && primaryEnabled ?
                  "animate-pulse shadow-[0_0_0_1px_rgba(52,211,153,0.55),0_0_18px_rgba(16,185,129,0.45)]"
                : ""
              }`}
            >
              {copy.primaryLabel}
            </button>
          : null}
        </div>
      </div>
    </div>
  );
}
