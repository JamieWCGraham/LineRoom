import { describe, expect, it } from "vitest";
import {
  findLineImprovements,
  lineChangeDirection,
} from "@/lib/songs/lineImprovements";
import type { CritiqueResult } from "@/lib/types";

function critiqueWithLines(
  lineFeedback: CritiqueResult["lineFeedback"],
): CritiqueResult {
  return {
    genrePrinciples: "test",
    overallRatingBand: "Promising",
    subscores: {
      emotional_impact: 3,
      imagery_specificity: 3,
      originality_voice: 3,
      prosody_singability: 3,
      structure_cohesion: 3,
      lyrical_economy: 3,
      hook_strength: 3,
    },
    overallStrengths: [],
    overallWeaknesses: [],
    lineFeedback,
  };
}

describe("findLineImprovements", () => {
  it("returns empty when there is no prior critique", () => {
    const result = findLineImprovements({
      priorDraft: "hello world\nsecond line",
      priorCritique: null,
      currentDraft: "hello world\nbetter second line",
      currentCritique: null,
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });
    expect(result).toEqual([]);
  });

  it("finds a rewritten line that had constructive feedback", () => {
    const priorDraft = [
      "[Verse]",
      "I walk the empty street alone",
      "The neon hums a tired tone",
    ].join("\n");
    const currentDraft = [
      "[Verse]",
      "I walk the empty street alone",
      "Neon coughs a tired tone",
    ].join("\n");

    const result = findLineImprovements({
      priorDraft,
      priorCritique: critiqueWithLines([
        {
          quotedLine: "The neon hums a tired tone",
          feedback: "Swap the soft verb for something with more grit.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      currentDraft,
      currentCritique: critiqueWithLines([
        {
          quotedLine: "Neon coughs a tired tone",
          feedback: "Stronger verb — the city feels alive.",
          category: "praise",
          strength: "strong",
        },
      ]),
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      beforeLine: "The neon hums a tired tone",
      afterLine: "Neon coughs a tired tone",
      feedback: "Swap the soft verb for something with more grit.",
      strength: "suggestion",
      afterStrength: "strong",
      afterPraise: "Stronger verb — the city feels alive.",
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });
  });

  it("skips constructive lines that were left unchanged", () => {
    const draft = "Keep this weak line for now\nAnother line";
    const result = findLineImprovements({
      priorDraft: draft,
      priorCritique: critiqueWithLines([
        {
          quotedLine: "Keep this weak line for now",
          feedback: "This still needs work.",
          category: "constructive",
        },
      ]),
      currentDraft: draft,
      currentCritique: null,
      priorVersionNumber: 2,
      currentVersionNumber: 3,
    });
    expect(result).toEqual([]);
  });

  it("ignores praise-only prior feedback", () => {
    const result = findLineImprovements({
      priorDraft: "A lovely opening line",
      priorCritique: critiqueWithLines([
        {
          quotedLine: "A lovely opening line",
          feedback: "Great opener.",
          category: "praise",
          strength: "strong",
        },
      ]),
      currentDraft: "An even lovelier opening line",
      currentCritique: null,
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });
    expect(result).toEqual([]);
  });

  it("skips lateral rewrites that stay at the same strength", () => {
    const result = findLineImprovements({
      priorDraft: "The neon hums a tired tone",
      priorCritique: critiqueWithLines([
        {
          quotedLine: "The neon hums a tired tone",
          feedback: "Needs more grit.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      currentDraft: "Neon still hums a tired tone",
      currentCritique: critiqueWithLines([
        {
          quotedLine: "Neon still hums a tired tone",
          feedback: "Still soft — push the verb harder.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });
    expect(result).toEqual([]);
  });

  it("skips rewrites with no current critique confirmation", () => {
    const result = findLineImprovements({
      priorDraft: "The neon hums a tired tone",
      priorCritique: critiqueWithLines([
        {
          quotedLine: "The neon hums a tired tone",
          feedback: "Needs more grit.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      currentDraft: "Neon coughs a tired tone",
      currentCritique: null,
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });
    expect(result).toEqual([]);
  });

  it("keeps suggestion → promising as an upward move", () => {
    const result = findLineImprovements({
      priorDraft: "The neon hums a tired tone",
      priorCritique: critiqueWithLines([
        {
          quotedLine: "The neon hums a tired tone",
          feedback: "Needs more grit.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      currentDraft: "Neon coughs a tired tone",
      currentCritique: critiqueWithLines([
        {
          quotedLine: "Neon coughs a tired tone",
          feedback: "Better verb — keep sharpening the image.",
          category: "constructive",
          strength: "promising",
        },
      ]),
      priorVersionNumber: 1,
      currentVersionNumber: 2,
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      strength: "suggestion",
      afterStrength: "promising",
      afterPraise: "Better verb — keep sharpening the image.",
    });
  });

  it("includes same-tier rewrites when requireUpwardMove is false", () => {
    const result = findLineImprovements({
      priorDraft: "The neon hums a tired tone",
      priorCritique: critiqueWithLines([
        {
          quotedLine: "The neon hums a tired tone",
          feedback: "Needs more grit.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      currentDraft: "Neon coughs a tired tone",
      currentCritique: critiqueWithLines([
        {
          quotedLine: "Neon coughs a tired tone",
          feedback: "Still soft — try again.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      priorVersionNumber: 1,
      currentVersionNumber: 2,
      requireUpwardMove: false,
    });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      beforeLine: "The neon hums a tired tone",
      afterLine: "Neon coughs a tired tone",
      afterStrength: "suggestion",
      afterPraise: "Still soft — try again.",
    });
  });

  it("cards a same-index edit when the old line still appears elsewhere (trial)", () => {
    const result = findLineImprovements({
      priorDraft: "hello there\nhello there\nother",
      priorCritique: critiqueWithLines([
        {
          quotedLine: "hello there",
          feedback: "Too plain.",
          category: "constructive",
          strength: "suggestion",
        },
      ]),
      currentDraft: "hello world\nhello there\nother",
      currentCritique: null,
      priorVersionNumber: 1,
      currentVersionNumber: 2,
      requireUpwardMove: false,
    });
    expect(result.length).toBeGreaterThanOrEqual(1);
    expect(result[0]).toMatchObject({
      beforeLine: "hello there",
      afterLine: "hello world",
    });
  });
});

describe("lineChangeDirection", () => {
  it("classifies up, lateral, and down moves", () => {
    expect(
      lineChangeDirection({ strength: "suggestion", afterStrength: "promising" }),
    ).toBe("up");
    expect(
      lineChangeDirection({ strength: "suggestion", afterStrength: "suggestion" }),
    ).toBe("lateral");
    expect(
      lineChangeDirection({ strength: "promising", afterStrength: "suggestion" }),
    ).toBe("down");
    expect(
      lineChangeDirection({ strength: "suggestion", afterStrength: null }),
    ).toBe("lateral");
  });
});
