/** Guided LineRoom workflow tour (trial every visit; signed-in ≤1 song until dismissed). */

export type GuestWorkflowTourStep =
  | "paste"
  | "generate"
  | "read"
  | "revise"
  | "regenerate";

export const GUEST_WORKFLOW_TOUR_TARGETS = {
  draft: "draft",
  generateCritique: "generate-critique",
  critiquePanel: "critique-panel",
} as const;

/** Persists dismiss for signed-in newcomers so X / Skip stays dismissed. */
export const WORKFLOW_TOUR_DISMISS_STORAGE_KEY =
  "lineroom_workflow_tour_dismissed";

export function pickWorkflowTourStartStep(args: {
  fullText: string;
  hasCritique: boolean;
}): GuestWorkflowTourStep {
  if (args.fullText.trim().length < 24) return "paste";
  if (!args.hasCritique) return "generate";
  return "read";
}

export type GuestTourCopy = {
  stepLabel: string;
  body: string;
  primaryLabel: string;
  showSkipLine?: boolean;
  showNextLine?: boolean;
  nextLineLabel?: string;
};

export function guestTourCopy(
  step: GuestWorkflowTourStep,
  opts?: {
    reviseIndex?: number;
    reviseTotal?: number;
    pasteReady?: boolean;
    activeLineEdited?: boolean;
    isLastReviseLine?: boolean;
  },
): GuestTourCopy {
  switch (step) {
    case "paste":
      return opts?.pasteReady ?
          {
            stepLabel: "Step 1 · Draft",
            body: "Nice. Ready to continue to critique?",
            primaryLabel: "Yes, continue",
          }
        : {
            stepLabel: "Step 1 · Draft",
            body: "Paste or write your lyrics in the draft.",
            primaryLabel: "Continue",
          };
    case "generate":
      return {
        stepLabel: "Step 2 · Critique",
        body: "Tap Generate Critique to get overall scores and line-level notes.",
        primaryLabel: "Waiting…",
      };
    case "read":
      return {
        stepLabel: "Step 3 · Read",
        body: "Skim the critique: strengths, weaknesses, and the highlighted lines in your draft.",
        primaryLabel: "Revise lines",
      };
    case "revise": {
      const i = (opts?.reviseIndex ?? 0) + 1;
      const total = opts?.reviseTotal ?? 1;
      const edited = Boolean(opts?.activeLineEdited);
      const last = Boolean(opts?.isLastReviseLine);
      return {
        stepLabel: `Step 4 · Revise (${i}/${total})`,
        body: "Blue and purple highlights are revision suggestions. Click on this line and edit it, or skip to the next one. After you change at least one, continue to regenerate critique.",
        primaryLabel: "Regenerate Critique",
        showSkipLine: !edited,
        showNextLine: edited && !last,
        nextLineLabel: "Next line",
      };
    }
    case "regenerate":
      return {
        stepLabel: "Step 5 · Regenerate",
        body: "You’ve revised at least one line. Regenerate Critique to see what improved.",
        primaryLabel: "Waiting…",
      };
  }
}

export function isRevisionStrength(
  strength: "strong" | "promising" | "suggestion" | undefined,
): boolean {
  return strength === "suggestion" || strength === "promising";
}

/** Line indices the user changed vs the snapshot taken at first critique. */
export function editedLineIndicesFromSnapshots(
  draftText: string,
  snapshots: Map<number, string>,
): number[] {
  const lines = draftText.replace(/\r\n/g, "\n").split("\n");
  const out: number[] = [];
  for (const [idx, original] of snapshots) {
    if ((lines[idx] ?? "") !== original) out.push(idx);
  }
  return out;
}

/**
 * True when every edited line has at least one note in the latest critique map.
 * Used by trial /lineroom to decide on a one-shot regenerate retry.
 */
export function editedLinesHaveFeedback(
  editedIndices: number[],
  lineFeedbackByIndex: Map<number, unknown[]>,
): boolean {
  if (editedIndices.length === 0) return true;
  return editedIndices.every(
    (idx) => (lineFeedbackByIndex.get(idx)?.length ?? 0) > 0,
  );
}
