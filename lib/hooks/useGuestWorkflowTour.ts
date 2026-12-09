"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { LyricDocPane, MobilePane } from "@/lib/hooks/useLineRoomLayout";
import type { LineAnnotation } from "@/lib/lineAnnotations";
import {
  type GuestWorkflowTourStep,
  editedLineIndicesFromSnapshots,
  editedLinesHaveFeedback,
  isRevisionStrength,
  pickWorkflowTourStartStep,
  WORKFLOW_TOUR_DISMISS_STORAGE_KEY,
} from "@/lib/onboarding/guestWorkflowTour";
import { findLineImprovements } from "@/lib/songs/lineImprovements";
import type { CritiqueResult, PriorVersionContext } from "@/lib/types";

type Args = {
  enabled: boolean;
  /** When true (e.g. paywall open), hide the tour without dismissing. */
  paused?: boolean;
  /** Persist Skip/X so signed-in newcomers are not re-prompted every visit. */
  persistDismiss?: boolean;
  /** When false (trial /lineroom), Skip/X are hidden and ignored. */
  dismissible?: boolean;
  /**
   * Trial /lineroom only: if regenerate misses feedback on an edited line,
   * run a line-only pass in the background (does not delay the share card).
   */
  fillMissingEditedLineFeedback?: boolean;
  appendMissingLineFeedback?: (
    focusLines: string[],
  ) => Promise<CritiqueResult | null>;
  /** Trial /lineroom: show share cards for any line change + Keep Iterating loop. */
  trialIterateMode?: boolean;
  setMobilePane: (pane: MobilePane) => void;
  setLyricDocPane: (pane: LyricDocPane) => void;
  fullText: string;
  critique: CritiqueResult | null;
  critiqueLoading: boolean;
  lineFeedbackByIndex: Map<number, LineAnnotation[]>;
};

export type GuestShareImprovementsState = {
  open: boolean;
  priorVersion: PriorVersionContext;
  activeVersionNumber: number;
  /** When set, dialog shows Keep Iterating (trial loop back to revise). */
  keepIterating?: boolean;
};

export function useGuestWorkflowTour({
  enabled,
  paused = false,
  persistDismiss = false,
  dismissible = true,
  fillMissingEditedLineFeedback = false,
  appendMissingLineFeedback,
  trialIterateMode = false,
  setMobilePane,
  setLyricDocPane,
  fullText,
  critique,
  critiqueLoading,
  lineFeedbackByIndex,
}: Args) {
  const [dismissed, setDismissed] = useState(false);
  const [step, setStep] = useState<GuestWorkflowTourStep>("paste");
  const [reviseCursor, setReviseCursor] = useState(0);
  const [reviseTargets, setReviseTargets] = useState<number[]>([]);
  const [hasRevised, setHasRevised] = useState(false);
  const [pasteReadyDelayed, setPasteReadyDelayed] = useState(false);
  const [shareImprovements, setShareImprovements] =
    useState<GuestShareImprovementsState | null>(null);

  const baselineRef = useRef<{
    draftText: string;
    critique: CritiqueResult;
  } | null>(null);
  const lineSnapshotsRef = useRef<Map<number, string>>(new Map());
  const sawLoadingOnGenerate = useRef(false);
  const sawLoadingOnRegenerate = useRef(false);
  const trialRegenRetryUsedRef = useRef(false);
  const iterateVersionRef = useRef(1);
  const startSnapshotRef = useRef({ fullText, hasCritique: Boolean(critique) });
  startSnapshotRef.current = {
    fullText,
    hasCritique: Boolean(critique),
  };

  const open = enabled && !dismissed && !paused;

  const liveRevisionLineIndices = useMemo(() => {
    const indices: number[] = [];
    for (const [idx, notes] of lineFeedbackByIndex) {
      if (notes.some((n) => isRevisionStrength(n.strength))) {
        indices.push(idx);
      }
    }
    return indices.sort((a, b) => a - b);
  }, [lineFeedbackByIndex]);

  // Freeze targets when revise starts so editing a line does not reshuffle the list.
  const revisionLineIndices =
    step === "revise" && reviseTargets.length > 0 ?
      reviseTargets
    : liveRevisionLineIndices;

  const activeReviseLineIdx =
    step === "revise" && revisionLineIndices.length > 0 ?
      revisionLineIndices[
        Math.min(reviseCursor, revisionLineIndices.length - 1)
      ]!
    : null;

  // Reset tour when it becomes eligible (smart-start from current draft/critique).
  useEffect(() => {
    if (!enabled) return;
    let previouslyDismissed = false;
    if (persistDismiss) {
      try {
        previouslyDismissed =
          localStorage.getItem(WORKFLOW_TOUR_DISMISS_STORAGE_KEY) === "1";
      } catch {
        previouslyDismissed = false;
      }
    }
    setDismissed(previouslyDismissed);
    setStep(pickWorkflowTourStartStep(startSnapshotRef.current));
    setReviseCursor(0);
    setReviseTargets([]);
    setHasRevised(false);
    setPasteReadyDelayed(false);
    setShareImprovements(null);
    baselineRef.current = null;
    lineSnapshotsRef.current = new Map();
    sawLoadingOnGenerate.current = false;
    sawLoadingOnRegenerate.current = false;
    trialRegenRetryUsedRef.current = false;
    iterateVersionRef.current = 1;
  }, [enabled, persistDismiss]);

  // Pane routing for each step (layout phase so the tour can measure targets).
  useLayoutEffect(() => {
    if (!open) return;
    if (step === "paste" || step === "revise") {
      setMobilePane("draft");
      setLyricDocPane("draft");
    } else {
      setMobilePane("critique");
    }
  }, [open, setLyricDocPane, setMobilePane, step]);

  // Snapshot baseline + revision-line texts when critique first lands.
  useEffect(() => {
    if (!critique || critiqueLoading) return;
    if (!baselineRef.current) {
      baselineRef.current = {
        draftText: fullText,
        critique,
      };
    }
    if (lineSnapshotsRef.current.size === 0) {
      const lines = fullText.replace(/\r\n/g, "\n").split("\n");
      const snaps = new Map<number, string>();
      for (const [idx, notes] of lineFeedbackByIndex) {
        if (!notes.some((n) => isRevisionStrength(n.strength))) continue;
        snaps.set(idx, lines[idx] ?? "");
      }
      lineSnapshotsRef.current = snaps;
    }
  }, [critique, critiqueLoading, fullText, lineFeedbackByIndex]);

  // Detect edits to revision-target lines (enables Regenerate next; no auto-advance).
  useEffect(() => {
    if (!open) return;
    if (step !== "revise" && step !== "regenerate") return;
    if (lineSnapshotsRef.current.size === 0) return;
    const lines = fullText.replace(/\r\n/g, "\n").split("\n");
    for (const [idx, original] of lineSnapshotsRef.current) {
      if ((lines[idx] ?? "") !== original) {
        setHasRevised(true);
        return;
      }
    }
  }, [fullText, open, step]);

  // generate → read only after a generate request finishes.
  useEffect(() => {
    if (!open || step !== "generate") return;
    if (critiqueLoading) sawLoadingOnGenerate.current = true;
    if (critique && !critiqueLoading && sawLoadingOnGenerate.current) {
      setStep("read");
      sawLoadingOnGenerate.current = false;
    }
  }, [critique, critiqueLoading, open, step]);

  const endTour = useCallback(() => {
    setDismissed(true);
    if (!persistDismiss) return;
    try {
      localStorage.setItem(WORKFLOW_TOUR_DISMISS_STORAGE_KEY, "1");
    } catch {
      /* ignore */
    }
  }, [persistDismiss]);

  const dismiss = useCallback(() => {
    if (!dismissible) return;
    endTour();
  }, [dismissible, endTour]);

  const finishAfterRegen = useCallback(
    (currentCritique: CritiqueResult) => {
      const baseline = baselineRef.current;
      if (!baseline) {
        endTour();
        return;
      }
      const priorVersionNumber = iterateVersionRef.current;
      const currentVersionNumber = priorVersionNumber + 1;
      const improvements = findLineImprovements({
        priorDraft: baseline.draftText,
        priorCritique: baseline.critique,
        currentDraft: fullText,
        currentCritique,
        priorVersionNumber,
        currentVersionNumber,
        requireUpwardMove: !trialIterateMode,
      });
      const editedIndices = editedLineIndicesFromSnapshots(
        fullText,
        lineSnapshotsRef.current,
      );
      const shouldOpenShare =
        improvements.length > 0 ||
        (trialIterateMode && editedIndices.length > 0);
      if (shouldOpenShare) {
        setShareImprovements({
          open: true,
          priorVersion: {
            versionNumber: priorVersionNumber,
            draftText: baseline.draftText,
            critique: baseline.critique,
          },
          activeVersionNumber: currentVersionNumber,
          keepIterating: trialIterateMode,
        });
      }
      endTour();
    },
    [endTour, fullText, trialIterateMode],
  );

  // regenerate → open share immediately; trial line-focus runs in the background.
  useEffect(() => {
    if (!open || step !== "regenerate") return;
    if (critiqueLoading) {
      sawLoadingOnRegenerate.current = true;
      return;
    }
    if (!sawLoadingOnRegenerate.current || !critique || !baselineRef.current) {
      return;
    }
    sawLoadingOnRegenerate.current = false;

    finishAfterRegen(critique);

    const editedIndices = editedLineIndicesFromSnapshots(
      fullText,
      lineSnapshotsRef.current,
    );
    const shouldFillLines =
      fillMissingEditedLineFeedback &&
      Boolean(appendMissingLineFeedback) &&
      !trialRegenRetryUsedRef.current &&
      editedIndices.length > 0 &&
      !editedLinesHaveFeedback(editedIndices, lineFeedbackByIndex);

    if (!shouldFillLines) return;

    const lines = fullText.replace(/\r\n/g, "\n").split("\n");
    const focusLines = editedIndices
      .map((idx) => lines[idx] ?? "")
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    if (focusLines.length === 0) return;

    trialRegenRetryUsedRef.current = true;
    void appendMissingLineFeedback?.(focusLines);
  }, [
    appendMissingLineFeedback,
    critique,
    critiqueLoading,
    fillMissingEditedLineFeedback,
    finishAfterRegen,
    fullText,
    lineFeedbackByIndex,
    open,
    step,
  ]);

  const goToRevise = useCallback(() => {
    // Batch pane + step so marks are visible in the same commit the tour measures.
    setMobilePane("draft");
    setLyricDocPane("draft");
    setReviseTargets(liveRevisionLineIndices);
    setReviseCursor(0);
    setStep("revise");
  }, [liveRevisionLineIndices, setLyricDocPane, setMobilePane]);

  const primary = useCallback(() => {
    if (step === "paste") {
      if (fullText.trim().length > 0) setStep("generate");
      return;
    }
    if (step === "read") {
      if (liveRevisionLineIndices.length === 0) {
        endTour();
        return;
      }
      goToRevise();
      return;
    }
    if (step === "revise") {
      if (hasRevised) setStep("regenerate");
    }
  }, [
    endTour,
    fullText,
    goToRevise,
    hasRevised,
    liveRevisionLineIndices.length,
    step,
  ]);

  const skipLine = useCallback(() => {
    if (step !== "revise") return;
    if (reviseCursor >= revisionLineIndices.length - 1) {
      if (hasRevised) setStep("regenerate");
      else endTour();
      return;
    }
    setReviseCursor((c) => c + 1);
  }, [
    endTour,
    hasRevised,
    reviseCursor,
    revisionLineIndices.length,
    step,
  ]);

  const back = useCallback(() => {
    if (step === "generate") setStep("paste");
    else if (step === "read") setStep("generate");
    else if (step === "revise") setStep("read");
    else if (step === "regenerate") goToRevise();
  }, [goToRevise, step]);

  const closeShareImprovements = useCallback(() => {
    setShareImprovements((s) => (s ? { ...s, open: false } : null));
  }, []);

  /** Trial loop: close share card and return to Step 4 revise with fresh targets. */
  const keepIterating = useCallback(() => {
    if (!trialIterateMode || !critique) return;
    setShareImprovements(null);
    iterateVersionRef.current += 1;
    baselineRef.current = {
      draftText: fullText,
      critique,
    };
    const lines = fullText.replace(/\r\n/g, "\n").split("\n");
    const snaps = new Map<number, string>();
    const targets: number[] = [];
    for (const [idx, notes] of lineFeedbackByIndex) {
      if (!notes.some((n) => isRevisionStrength(n.strength))) continue;
      snaps.set(idx, lines[idx] ?? "");
      targets.push(idx);
    }
    targets.sort((a, b) => a - b);
    if (targets.length === 0) {
      // Nothing left to revise — leave the tour finished.
      lineSnapshotsRef.current = snaps;
      setDismissed(true);
      return;
    }
    lineSnapshotsRef.current = snaps;
    trialRegenRetryUsedRef.current = false;
    setHasRevised(false);
    setReviseTargets(targets);
    setReviseCursor(0);
    setDismissed(false);
    setMobilePane("draft");
    setLyricDocPane("draft");
    setStep("revise");
  }, [
    critique,
    fullText,
    lineFeedbackByIndex,
    setLyricDocPane,
    setMobilePane,
    trialIterateMode,
  ]);

  // Wait after first draft content before offering continue (centered prompt).
  const hasDraftContent = fullText.trim().length > 0;
  useEffect(() => {
    if (!open || step !== "paste" || !hasDraftContent) {
      setPasteReadyDelayed(false);
      return;
    }
    const t = window.setTimeout(() => setPasteReadyDelayed(true), 500);
    return () => window.clearTimeout(t);
  }, [hasDraftContent, open, step]);

  const activeLineEdited = useMemo(() => {
    if (step !== "revise" || activeReviseLineIdx == null) return false;
    const original = lineSnapshotsRef.current.get(activeReviseLineIdx);
    if (original === undefined) return false;
    const lines = fullText.replace(/\r\n/g, "\n").split("\n");
    return (lines[activeReviseLineIdx] ?? "") !== original;
  }, [activeReviseLineIdx, fullText, step]);

  const isLastReviseLine =
    step === "revise" &&
    revisionLineIndices.length > 0 &&
    reviseCursor >= revisionLineIndices.length - 1;

  const primaryEnabled =
    step === "paste" ? pasteReadyDelayed
    : step === "read" ? true
    : step === "revise" ? hasRevised
    : false;

  return {
    open,
    step,
    activeReviseLineIdx,
    reviseIndex: reviseCursor,
    reviseTotal: revisionLineIndices.length,
    hasRevised,
    activeLineEdited,
    isLastReviseLine,
    primaryEnabled,
    dismissible,
    primary,
    skipLine,
    nextLine: skipLine,
    back,
    dismiss,
    shareImprovements,
    closeShareImprovements,
    keepIterating,
  };
}
