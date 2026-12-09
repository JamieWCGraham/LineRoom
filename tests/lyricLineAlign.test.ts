import { describe, expect, it } from "vitest";
import {
  alignSemanticLyricLines,
  splitSemanticPhrases,
} from "@/lib/songs/lyricLineAlign";

describe("splitSemanticPhrases", () => {
  it("breaks at commas and keeps the delimiter", () => {
    expect(
      splitSemanticPhrases(
        "Over sleepless nights, through the torture of the day",
      ),
    ).toEqual([
      "Over sleepless nights,",
      "through the torture of the day",
    ]);
  });
});

describe("alignSemanticLyricLines", () => {
  it("keeps shared phrases on the same line index", () => {
    const { beforeLines, afterLines } = alignSemanticLyricLines(
      "Over sleepless nights, through the torture of the day",
      "Over sleepless nights, in the empty silent days,",
    );
    expect(beforeLines[0]?.toLowerCase()).toContain("over sleepless nights");
    expect(afterLines[0]?.toLowerCase()).toContain("over sleepless nights");
    expect(beforeLines[1]?.toLowerCase()).toContain("torture");
    expect(afterLines[1]?.toLowerCase()).toContain("empty");
  });
});
