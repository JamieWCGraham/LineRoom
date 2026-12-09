import { describe, expect, it } from "vitest";
import { lyricPhraseDiff } from "@/lib/songs/lyricPhraseDiff";

describe("lyricPhraseDiff", () => {
  it("highlights contiguous rewritten phrases, bridging small function words", () => {
    const { before, after } = lyricPhraseDiff(
      "Over sleepless nights, through the torture of the day",
      "Over sleepless nights, in the empty silent days,",
    );

    const beforeChanged = before
      .filter((s) => s.changed)
      .map((s) => s.text)
      .join("");
    const afterChanged = after
      .filter((s) => s.changed)
      .map((s) => s.text)
      .join("");

    expect(beforeChanged).toMatch(/through the torture of the day/i);
    expect(afterChanged).toMatch(/in the empty silent days/i);

    // Prefer one contiguous changed span over fragmented word marks.
    expect(before.filter((s) => s.changed).length).toBeLessThanOrEqual(2);
    expect(after.filter((s) => s.changed).length).toBeLessThanOrEqual(2);
  });

  it("keeps shared anchors unhighlighted", () => {
    const { before } = lyricPhraseDiff(
      "Over sleepless nights, through the torture of the day",
      "Over sleepless nights, in the empty silent days,",
    );
    const kept = before
      .filter((s) => !s.changed)
      .map((s) => s.text)
      .join("");
    expect(kept.toLowerCase()).toContain("over sleepless nights");
  });

  it("marks the whole line when nothing is shared", () => {
    const { before, after } = lyricPhraseDiff("alpha beta", "gamma delta");
    expect(before.every((s) => s.changed || /^\s+$/.test(s.text))).toBe(true);
    expect(after.every((s) => s.changed || /^\s+$/.test(s.text))).toBe(true);
  });

  it("does not put leading or trailing spaces inside changed highlights", () => {
    const { before, after } = lyricPhraseDiff(
      "Over sleepless nights, through the torture of the day",
      "Over sleepless nights, in the empty silent days,",
    );
    for (const seg of [...before, ...after]) {
      if (!seg.changed) continue;
      expect(seg.text).not.toMatch(/^\s/);
      expect(seg.text).not.toMatch(/\s$/);
    }
  });
});
