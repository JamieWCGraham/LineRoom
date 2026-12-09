"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import posthog from "posthog-js";
import { ImprovementCard } from "@/components/songs/improvement-card";
import {
  findLineImprovements,
  lineChangeDirection,
  type LineImprovement,
} from "@/lib/songs/lineImprovements";
import {
  improvementCardPlainText,
  renderImprovementCardPng,
} from "@/lib/songs/renderImprovementCard";
import type { CritiqueResult, PriorVersionContext } from "@/lib/types";

const KEEP_ITERATING_DELAY_MS = 2000;

export function ShareImprovementsDialog(props: {
  open: boolean;
  onClose: () => void;
  pieceTitle: string;
  activeVersionNumber: number;
  draftText: string;
  critique: CritiqueResult | null;
  priorVersion: PriorVersionContext | null;
  /** Trial /lineroom: include any line change, not only upward moves. */
  requireUpwardMove?: boolean;
  /** Trial /lineroom: return to revise step of the guided tour. */
  onKeepIterating?: () => void;
}) {
  const exportCardRef = useRef<HTMLElement | null>(null);
  const requireUpwardMove = props.requireUpwardMove !== false;
  const trialKeepIterating = Boolean(props.onKeepIterating);
  const improvements = useMemo(() => {
    if (!props.priorVersion) return [] as LineImprovement[];
    const found = findLineImprovements({
      priorDraft: props.priorVersion.draftText,
      priorCritique: props.priorVersion.critique,
      currentDraft: props.draftText,
      currentCritique: props.critique,
      priorVersionNumber: props.priorVersion.versionNumber,
      currentVersionNumber: props.activeVersionNumber,
      requireUpwardMove,
    });
    // Trial: upward moves first so lateral/negative come after the wins.
    if (!trialKeepIterating) return found;
    return [...found].sort((a, b) => {
      const aUp = lineChangeDirection(a) === "up" ? 0 : 1;
      const bUp = lineChangeDirection(b) === "up" ? 0 : 1;
      return aUp - bUp;
    });
  }, [
    props.activeVersionNumber,
    props.critique,
    props.draftText,
    props.priorVersion,
    requireUpwardMove,
    trialKeepIterating,
  ]);

  const [index, setIndex] = useState(0);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [showKeepIterating, setShowKeepIterating] = useState(false);

  useEffect(() => {
    if (props.open) {
      setIndex(0);
      setShareMessage(null);
      setShareBusy(false);
      setShowKeepIterating(false);
    }
  }, [props.open]);

  // Trial: reveal Keep Iterating 2s after final card or first lateral/negative.
  useEffect(() => {
    if (!props.open || !trialKeepIterating || showKeepIterating) return;
    if (improvements.length === 0) {
      const t = window.setTimeout(
        () => setShowKeepIterating(true),
        KEEP_ITERATING_DELAY_MS,
      );
      return () => window.clearTimeout(t);
    }
    const currentItem = improvements[index];
    if (!currentItem) return;
    const isLast = index >= improvements.length - 1;
    const isLateralOrDown = lineChangeDirection(currentItem) !== "up";
    if (!isLast && !isLateralOrDown) return;
    const t = window.setTimeout(
      () => setShowKeepIterating(true),
      KEEP_ITERATING_DELAY_MS,
    );
    return () => window.clearTimeout(t);
  }, [
    improvements,
    index,
    props.open,
    showKeepIterating,
    trialKeepIterating,
  ]);

  const onClose = props.onClose;
  useEffect(() => {
    if (!props.open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowLeft") {
        setIndex((value) => Math.max(0, value - 1));
      }
      if (event.key === "ArrowRight") {
        setIndex((value) =>
          Math.min(Math.max(improvements.length - 1, 0), value + 1),
        );
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [improvements.length, onClose, props.open]);

  const current = improvements[index] ?? null;

  const flash = useCallback((message: string) => {
    setShareMessage(message);
    window.setTimeout(() => setShareMessage(null), 1800);
  }, []);

  const shareMeta = useMemo(
    () => ({ pieceTitle: props.pieceTitle }),
    [props.pieceTitle],
  );

  const exportCardBlob = useCallback(async () => {
    const el = exportCardRef.current;
    if (!el) {
      throw new Error("Card is not ready to export.");
    }
    return renderImprovementCardPng(el);
  }, []);

  const handleCopyText = useCallback(async () => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(
        improvementCardPlainText(current, shareMeta),
      );
      posthog.capture("line_improvement_shared", { share_method: "copy_text" });
      flash("Copied text");
    } catch {
      flash("Copy failed");
    }
  }, [current, flash, shareMeta]);

  const handleDownloadImage = useCallback(async () => {
    if (!current) return;
    setShareBusy(true);
    try {
      const blob = await exportCardBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `lineroom-improvement-v${current.priorVersionNumber}-v${current.currentVersionNumber}.png`;
      a.click();
      URL.revokeObjectURL(url);
      posthog.capture("line_improvement_shared", {
        share_method: "download_image",
      });
    } catch {
      flash("Export failed");
    } finally {
      setShareBusy(false);
    }
  }, [current, exportCardBlob, flash]);

  const handleShareImage = useCallback(async () => {
    if (!current) return;
    setShareBusy(true);
    try {
      const blob = await exportCardBlob();
      const file = new File(
        [blob],
        `lineroom-improvement-v${current.priorVersionNumber}-v${current.currentVersionNumber}.png`,
        { type: "image/png" },
      );

      if (
        typeof navigator.share === "function" &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({
          files: [file],
          title: props.pieceTitle.trim() || "LineRoom improvement",
          text: improvementCardPlainText(current, shareMeta),
        });
        posthog.capture("line_improvement_shared", {
          share_method: "native_share",
        });
        flash("Shared");
        return;
      }

      if (
        typeof navigator.clipboard !== "undefined" &&
        typeof ClipboardItem !== "undefined"
      ) {
        await navigator.clipboard.write([
          new ClipboardItem({ "image/png": blob }),
        ]);
        posthog.capture("line_improvement_shared", {
          share_method: "copy_image",
        });
        flash("Image copied");
        return;
      }

      await handleDownloadImage();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      flash("Share failed");
    } finally {
      setShareBusy(false);
    }
  }, [
    current,
    exportCardBlob,
    flash,
    handleDownloadImage,
    props.pieceTitle,
    shareMeta,
  ]);

  if (!props.open || typeof document === "undefined") return null;

  return createPortal(
    <>
      <button
        type="button"
        className="fixed inset-0 z-[200] cursor-default bg-black/70"
        aria-label="Close lyric evolution"
        onClick={props.onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Share lyric evolution"
        className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[210] mx-auto flex w-[min(100%,26rem)] flex-col overflow-hidden rounded-2xl border border-zinc-700/70 bg-zinc-950 shadow-2xl sm:inset-y-auto sm:top-1/2 sm:h-[min(38rem,calc(100dvh-1.5rem))] sm:-translate-y-1/2"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-3.5 pb-2 pt-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              Share lyric evolution
            </h2>
            <p className="truncate text-[11px] text-zinc-500">
              {props.priorVersion ?
                `${index + 1} of ${Math.max(improvements.length, 1)} · vs v${props.priorVersion.versionNumber}`
              : "Needs a previous version"}
            </p>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            className="rounded-md px-2 py-1 text-xs text-zinc-500 transition hover:text-zinc-200"
          >
            Close
          </button>
        </div>

        {props.onKeepIterating && showKeepIterating ?
          <div className="shrink-0 px-3.5 pb-2">
            <button
              type="button"
              onClick={props.onKeepIterating}
              className="w-full rounded-lg border border-emerald-500/40 bg-emerald-700/90 px-3 py-2.5 text-sm font-semibold text-emerald-50 shadow-[0_0_12px_rgba(16,185,129,0.28),0_0_24px_rgba(16,185,129,0.12)] transition hover:bg-emerald-600/90 hover:shadow-[0_0_16px_rgba(16,185,129,0.38),0_0_32px_rgba(16,185,129,0.16)]"
            >
              Keep Iterating
            </button>
          </div>
        : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2">
          {!props.priorVersion ?
            <EmptyState
              title="No previous version yet"
              body="Create a new version after revising, then open this again to see lines that changed from constructive feedback."
            />
          : improvements.length === 0 ?
            <EmptyState
              title={
                requireUpwardMove ?
                  "No improved lines found"
                : "No changed lines found"
              }
              body={
                requireUpwardMove ?
                  `Only upward moves appear — lines that rose in strength after feedback on v${props.priorVersion.versionNumber}.`
                : `Edit a highlighted line, then regenerate to see a before/after card vs v${props.priorVersion.versionNumber}.`
              }
            />
          : current ?
            <ImprovementCard
              improvement={current}
              pieceTitle={props.pieceTitle}
            />
          : null}
        </div>

        {current ?
          <div
            aria-hidden
            className="pointer-events-none fixed left-[-10000px] top-0 overflow-hidden"
          >
            <ImprovementCard
              ref={exportCardRef}
              variant="instagram"
              improvement={current}
              pieceTitle={props.pieceTitle}
            />
          </div>
        : null}

        {improvements.length > 0 && current ?
          <div className="shrink-0 space-y-2 border-t border-zinc-800/70 px-3 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIndex((value) => Math.max(0, value - 1))}
                disabled={index <= 0}
                aria-label="Previous improvement"
                className="rounded-md border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-35"
              >
                Prev
              </button>
              <button
                type="button"
                onClick={() =>
                  setIndex((value) =>
                    Math.min(improvements.length - 1, value + 1),
                  )
                }
                disabled={index >= improvements.length - 1}
                aria-label="Next improvement"
                className="rounded-md border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-35"
              >
                Next
              </button>
              <button
                type="button"
                onClick={handleShareImage}
                disabled={shareBusy}
                className="ml-auto rounded-lg bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-400 disabled:opacity-50"
              >
                {shareBusy ? "…" : "Share"}
              </button>
              <button
                type="button"
                onClick={handleDownloadImage}
                disabled={shareBusy}
                className="rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-900 disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                onClick={handleCopyText}
                disabled={shareBusy}
                className="rounded-lg border border-zinc-800 px-2.5 py-1.5 text-xs text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
              >
                Copy
              </button>
            </div>
            {shareMessage ?
              <p className="text-center text-[11px] text-emerald-400/90">
                {shareMessage}
              </p>
            : null}
          </div>
        : null}
      </div>
    </>,
    document.body,
  );
}

function EmptyState(props: { title: string; body: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 px-4 text-center">
      <p className="text-sm font-medium text-zinc-200">{props.title}</p>
      <p className="mt-2 max-w-sm text-xs leading-relaxed text-zinc-500">
        {props.body}
      </p>
    </div>
  );
}
