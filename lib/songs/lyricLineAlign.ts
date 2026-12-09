/**
 * Split a lyric at punctuation / phrase boundaries for editorial wrapping.
 * Keeps the delimiter with the preceding phrase.
 */
export function splitSemanticPhrases(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  const parts: string[] = [];
  let buf = "";
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]!;
    buf += ch;
    const isBreak =
      (ch === "," || ch === ";" || ch === ":" || ch === "…" || ch === "—") &&
      i < trimmed.length - 1;
    const isDashBreak =
      ch === "–" && i < trimmed.length - 1;
    if (isBreak || isDashBreak) {
      const phrase = buf.trim();
      if (phrase) parts.push(phrase);
      buf = "";
      while (i + 1 < trimmed.length && trimmed[i + 1] === " ") i += 1;
    }
  }
  const tail = buf.trim();
  if (tail) parts.push(tail);
  return parts.length > 0 ? parts : [trimmed];
}

function normalizePhrase(p: string): string {
  return p.toLowerCase().replace(/[^\w\s']/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Align before/after phrases so shared anchors share the same line index,
 * and revised phrases sit on corresponding rows.
 */
export function alignSemanticLyricLines(
  beforeLine: string,
  afterLine: string,
): { beforeLines: string[]; afterLines: string[] } {
  const a = splitSemanticPhrases(beforeLine);
  const b = splitSemanticPhrases(afterLine);
  if (a.length === 0 && b.length === 0) {
    return { beforeLines: [], afterLines: [] };
  }
  if (a.length === 0) return { beforeLines: [], afterLines: b };
  if (b.length === 0) return { beforeLines: a, afterLines: [] };

  // Prefer a single break after the shared word-prefix when phrases don't align cleanly.
  if (a.length === 1 && b.length === 1) {
    return alignBySharedWordPrefix(a[0]!, b[0]!);
  }

  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (normalizePhrase(a[i - 1]!) === normalizePhrase(b[j - 1]!)) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      }
    }
  }

  type Op =
    | { type: "equal"; a: string; b: string }
    | { type: "replace"; a: string; b: string }
    | { type: "delete"; a: string }
    | { type: "insert"; b: string };

  const ops: Op[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (
      i > 0 &&
      j > 0 &&
      normalizePhrase(a[i - 1]!) === normalizePhrase(b[j - 1]!)
    ) {
      ops.push({ type: "equal", a: a[i - 1]!, b: b[j - 1]! });
      i -= 1;
      j -= 1;
    } else if (j > 0 && (i === 0 || dp[i]![j - 1]! >= dp[i - 1]![j]!)) {
      ops.push({ type: "insert", b: b[j - 1]! });
      j -= 1;
    } else if (i > 0 && (j === 0 || dp[i - 1]![j]! >= dp[i]![j - 1]!)) {
      // Peek: if both sides have content and norms differ, prefer replace bundling
      if (
        j > 0 &&
        i > 0 &&
        normalizePhrase(a[i - 1]!) !== normalizePhrase(b[j - 1]!) &&
        dp[i]![j - 1]! === dp[i - 1]![j]!
      ) {
        ops.push({ type: "replace", a: a[i - 1]!, b: b[j - 1]! });
        i -= 1;
        j -= 1;
      } else {
        ops.push({ type: "delete", a: a[i - 1]! });
        i -= 1;
      }
    } else {
      break;
    }
  }
  ops.reverse();

  // Merge adjacent delete+insert into replace for cleaner parallel lines.
  const merged: Op[] = [];
  for (let k = 0; k < ops.length; k++) {
    const cur = ops[k]!;
    const next = ops[k + 1];
    if (cur.type === "delete" && next?.type === "insert") {
      merged.push({ type: "replace", a: cur.a, b: next.b });
      k += 1;
    } else if (cur.type === "insert" && next?.type === "delete") {
      merged.push({ type: "replace", a: next.a, b: cur.b });
      k += 1;
    } else {
      merged.push(cur);
    }
  }

  const beforeLines: string[] = [];
  const afterLines: string[] = [];
  for (const op of merged) {
    if (op.type === "equal") {
      beforeLines.push(op.a);
      afterLines.push(op.b);
    } else if (op.type === "replace") {
      beforeLines.push(op.a);
      afterLines.push(op.b);
    } else if (op.type === "delete") {
      beforeLines.push(op.a);
      afterLines.push("");
    } else {
      beforeLines.push("");
      afterLines.push(op.b);
    }
  }

  return { beforeLines, afterLines };
}

/** When there is no comma, break after the longest shared word prefix if useful. */
function alignBySharedWordPrefix(
  before: string,
  after: string,
): { beforeLines: string[]; afterLines: string[] } {
  const bw = before.split(/(\s+)/);
  const aw = after.split(/(\s+)/);
  const bWords = bw.filter((t) => t.trim().length > 0);
  const aWords = aw.filter((t) => t.trim().length > 0);

  let shared = 0;
  while (
    shared < bWords.length &&
    shared < aWords.length &&
    bWords[shared]!.toLowerCase().replace(/[^\w']/g, "") ===
      aWords[shared]!.toLowerCase().replace(/[^\w']/g, "")
  ) {
    shared += 1;
  }

  // Need a meaningful shared anchor and a changed remainder on both sides.
  if (shared < 2 || shared >= bWords.length || shared >= aWords.length) {
    return { beforeLines: [before], afterLines: [after] };
  }

  const beforePrefix = bWords.slice(0, shared).join(" ");
  const beforeRest = bWords.slice(shared).join(" ");
  const afterPrefix = aWords.slice(0, shared).join(" ");
  const afterRest = aWords.slice(shared).join(" ");

  return {
    beforeLines: [beforePrefix, beforeRest].filter(Boolean),
    afterLines: [afterPrefix, afterRest].filter(Boolean),
  };
}
