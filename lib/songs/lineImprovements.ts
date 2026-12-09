import {
  normalizeLineForMatch,
  resolveLineIndicesForQuote,
} from "@/lib/lineAnnotations";
import type { CritiqueResult, LineFeedbackItem } from "@/lib/types";

export type FeedbackStrength = "strong" | "promising" | "suggestion";

export type LineImprovement = {
  id: string;
  priorVersionNumber: number;
  currentVersionNumber: number;
  beforeLine: string;
  afterLine: string;
  feedback: string;
  category: LineFeedbackItem["category"];
  /** Strength of the prior feedback that prompted the rewrite. */
  strength: FeedbackStrength;
  /** Strength of current critique on the rewritten line, if any. */
  afterStrength: FeedbackStrength | null;
  /** Praise from the current critique on the rewritten line, if any. */
  afterPraise: string | null;
};

const MIN_REWRITE_SIMILARITY = 0.22;
const MAX_REWRITE_SIMILARITY = 0.985;

function isConstructiveItem(item: LineFeedbackItem): boolean {
  if (item.category === "constructive") return true;
  // Blue + purple revision targets from the draft highlights.
  return item.strength === "suggestion" || item.strength === "promising";
}

function itemStrength(item: LineFeedbackItem): FeedbackStrength {
  return (
    item.strength ??
    (item.category === "praise" ? "strong" : "suggestion")
  );
}

/** Rank for picking the strongest current note on a rewritten line. */
export function strengthRank(strength: FeedbackStrength): number {
  if (strength === "strong") return 3;
  if (strength === "promising") return 2;
  return 1;
}

/** How the rewrite moved vs prior strength (null after → lateral). */
export function lineChangeDirection(
  improvement: Pick<LineImprovement, "strength" | "afterStrength">,
): "up" | "lateral" | "down" {
  if (improvement.afterStrength == null) return "lateral";
  const before = strengthRank(improvement.strength);
  const after = strengthRank(improvement.afterStrength);
  if (after > before) return "up";
  if (after < before) return "down";
  return "lateral";
}

function splitLines(draft: string): string[] {
  return draft.replace(/\r\n/g, "\n").split("\n");
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const row = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) row[j] = j;
  for (let i = 1; i < m + 1; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j < n + 1; j++) {
      const tmp = row[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + cost);
      prev = tmp;
    }
  }
  return row[n]!;
}

function similarityRatio(a: string, b: string): number {
  if (a.length === 0 && b.length === 0) return 1;
  const d = levenshteinDistance(a, b);
  return 1 - d / Math.max(a.length, b.length, 1);
}

/**
 * Score how likely `current` is a rewrite of `prior`.
 * Mixes string similarity with relative line-position closeness.
 */
function rewriteScore(
  priorNorm: string,
  currentNorm: string,
  priorRel: number,
  currentRel: number,
): number {
  const sim = similarityRatio(priorNorm, currentNorm);
  const position = 1 - Math.min(1, Math.abs(priorRel - currentRel));
  return sim * 0.82 + position * 0.18;
}

function currentFeedbackForLine(
  currentLines: string[],
  currentCritique: CritiqueResult | null,
  lineIndex: number,
): { afterStrength: FeedbackStrength | null; afterPraise: string | null } {
  if (!currentCritique?.lineFeedback?.length) {
    return { afterStrength: null, afterPraise: null };
  }
  const line = currentLines[lineIndex];
  if (line == null || !line.trim()) {
    return { afterStrength: null, afterPraise: null };
  }

  let afterStrength: FeedbackStrength | null = null;
  let afterPraise: string | null = null;
  let afterNoteRank = -1;

  for (const item of currentCritique.lineFeedback) {
    const indices = resolveLineIndicesForQuote(currentLines, item.quotedLine);
    if (!indices.includes(lineIndex)) continue;
    const strength = itemStrength(item);
    const rank = strengthRank(strength);
    if (
      afterStrength == null ||
      rank > strengthRank(afterStrength)
    ) {
      afterStrength = strength;
    }
    // Prefer the strongest note; on a tie prefer praise. Include promising/blue
    // feedback even when category is still "constructive".
    const note = item.feedback.trim();
    if (!note) continue;
    const noteRank = rank * 2 + (item.category === "praise" ? 1 : 0);
    if (noteRank > afterNoteRank) {
      afterNoteRank = noteRank;
      afterPraise = note;
    }
  }

  return { afterStrength, afterPraise };
}

/**
 * Find lyric lines that changed after constructive feedback on the prior version.
 * Uses the immediate prior draft + critique vs the current draft.
 *
 * `requireUpwardMove` (default true): only include rewrites that rose in strength.
 * Trial /lineroom passes false so every revised line can show a before/after card.
 */
export function findLineImprovements(args: {
  priorDraft: string;
  priorCritique: CritiqueResult | null;
  currentDraft: string;
  currentCritique: CritiqueResult | null;
  priorVersionNumber: number;
  currentVersionNumber: number;
  requireUpwardMove?: boolean;
}): LineImprovement[] {
  const {
    priorDraft,
    priorCritique,
    currentDraft,
    currentCritique,
    priorVersionNumber,
    currentVersionNumber,
    requireUpwardMove = true,
  } = args;

  if (!priorCritique?.lineFeedback?.length) return [];

  const priorLines = splitLines(priorDraft);
  const currentLines = splitLines(currentDraft);
  if (priorLines.length === 0 || currentLines.length === 0) return [];

  const currentNormCounts = new Map<string, number>();
  for (const line of currentLines) {
    const n = normalizeLineForMatch(line);
    if (!n) continue;
    currentNormCounts.set(n, (currentNormCounts.get(n) ?? 0) + 1);
  }

  /** Current line indices that already appear as exact matches of prior content. */
  const reservedCurrent = new Set<number>();
  const priorNormCounts = new Map<string, number>();
  for (const line of priorLines) {
    const n = normalizeLineForMatch(line);
    if (!n) continue;
    priorNormCounts.set(n, (priorNormCounts.get(n) ?? 0) + 1);
  }

  for (let i = 0; i < currentLines.length; i++) {
    const n = normalizeLineForMatch(currentLines[i]!);
    if (!n) continue;
    const priorCount = priorNormCounts.get(n) ?? 0;
    if (priorCount > 0) {
      reservedCurrent.add(i);
      priorNormCounts.set(n, priorCount - 1);
    }
  }

  const availableCurrent = currentLines
    .map((line, index) => ({ line, index }))
    .filter(
      ({ line, index }) =>
        Boolean(normalizeLineForMatch(line)) && !reservedCurrent.has(index),
    );

  const usedCurrent = new Set<number>();
  const usedPrior = new Set<number>();
  const out: LineImprovement[] = [];

  const constructive = priorCritique.lineFeedback.filter(isConstructiveItem);

  // Trial: prefer same-index before/after so repeated chorus lines still card.
  if (!requireUpwardMove) {
    for (const item of constructive) {
      const feedback = item.feedback.trim();
      if (!feedback) continue;
      const priorIndices = resolveLineIndicesForQuote(
        priorLines,
        item.quotedLine,
      );
      for (const priorIdx of priorIndices) {
        if (usedPrior.has(priorIdx)) continue;
        if (priorIdx >= currentLines.length) continue;
        const beforeLine = priorLines[priorIdx];
        const afterLine = currentLines[priorIdx];
        if (beforeLine == null || afterLine == null) continue;
        const beforeNorm = normalizeLineForMatch(beforeLine);
        const afterNorm = normalizeLineForMatch(afterLine);
        if (!beforeNorm || beforeNorm === afterNorm) continue;

        const priorStrength = itemStrength(item);
        const afterFeedback = currentFeedbackForLine(
          currentLines,
          currentCritique,
          priorIdx,
        );
        usedPrior.add(priorIdx);
        usedCurrent.add(priorIdx);
        out.push({
          id: `v${priorVersionNumber}-v${currentVersionNumber}-${priorIdx}-${priorIdx}`,
          priorVersionNumber,
          currentVersionNumber,
          beforeLine: beforeLine.trim(),
          afterLine: afterLine.trim(),
          feedback,
          category: item.category,
          strength: priorStrength,
          afterStrength: afterFeedback.afterStrength,
          afterPraise: afterFeedback.afterPraise,
        });
      }
    }
    if (out.length > 0) return out;
  }

  for (const item of constructive) {
    const feedback = item.feedback.trim();
    if (!feedback) continue;

    const priorIndices = resolveLineIndicesForQuote(
      priorLines,
      item.quotedLine,
    );
    if (priorIndices.length === 0) continue;

    for (const priorIdx of priorIndices) {
      if (usedPrior.has(priorIdx)) continue;
      const beforeLine = priorLines[priorIdx];
      if (beforeLine == null) continue;
      const beforeNorm = normalizeLineForMatch(beforeLine);
      if (!beforeNorm) continue;

      // Still present unchanged in the current draft → not an improvement card.
      const stillPresent = (currentNormCounts.get(beforeNorm) ?? 0) > 0;
      if (stillPresent) continue;

      const priorRel =
        priorLines.length <= 1 ? 0 : priorIdx / (priorLines.length - 1);

      let best:
        | { index: number; score: number; line: string }
        | null = null;

      for (const candidate of availableCurrent) {
        if (usedCurrent.has(candidate.index)) continue;
        const afterNorm = normalizeLineForMatch(candidate.line);
        if (!afterNorm) continue;
        const currentRel =
          currentLines.length <= 1 ?
            0
          : candidate.index / (currentLines.length - 1);
        const score = rewriteScore(
          beforeNorm,
          afterNorm,
          priorRel,
          currentRel,
        );
        if (
          score < MIN_REWRITE_SIMILARITY ||
          score > MAX_REWRITE_SIMILARITY
        ) {
          continue;
        }
        if (!best || score > best.score) {
          best = { index: candidate.index, score, line: candidate.line };
        }
      }

      if (!best) continue;

      const priorStrength = itemStrength(item);
      const afterFeedback = currentFeedbackForLine(
        currentLines,
        currentCritique,
        best.index,
      );
      const afterStrength =
        afterFeedback.afterStrength ??
        (afterFeedback.afterPraise ? ("strong" as const) : null);
      // Default: only upward moves (e.g. suggestion → promising/strong).
      // Trial may include any rewrite so guests see the tool’s effect.
      if (requireUpwardMove) {
        if (
          afterStrength == null ||
          strengthRank(afterStrength) <= strengthRank(priorStrength)
        ) {
          continue;
        }
      }

      usedPrior.add(priorIdx);
      usedCurrent.add(best.index);

      out.push({
        id: `v${priorVersionNumber}-v${currentVersionNumber}-${priorIdx}-${best.index}`,
        priorVersionNumber,
        currentVersionNumber,
        beforeLine: beforeLine.trim(),
        afterLine: best.line.trim(),
        feedback,
        category: item.category,
        strength: priorStrength,
        afterStrength,
        afterPraise: afterFeedback.afterPraise,
      });
    }
  }

  return out;
}
