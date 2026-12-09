import { describe, expect, it } from "vitest";
import {
  editedLineIndicesFromSnapshots,
  editedLinesHaveFeedback,
} from "@/lib/onboarding/guestWorkflowTour";

describe("editedLineIndicesFromSnapshots", () => {
  it("returns indices whose text changed", () => {
    const snaps = new Map<number, string>([
      [1, "old line"],
      [3, "unchanged"],
    ]);
    expect(
      editedLineIndicesFromSnapshots("a\nnew line\nb\nunchanged\n", snaps),
    ).toEqual([1]);
  });
});

describe("editedLinesHaveFeedback", () => {
  it("is true when every edited index has notes", () => {
    const map = new Map<number, unknown[]>([
      [1, [{ feedback: "ok" }]],
      [2, [{ feedback: "also" }]],
    ]);
    expect(editedLinesHaveFeedback([1, 2], map)).toBe(true);
  });

  it("is false when an edited index is missing notes", () => {
    const map = new Map<number, unknown[]>([[1, [{ feedback: "ok" }]]]);
    expect(editedLinesHaveFeedback([1, 2], map)).toBe(false);
  });

  it("is true when nothing was edited", () => {
    expect(editedLinesHaveFeedback([], new Map())).toBe(true);
  });
});
