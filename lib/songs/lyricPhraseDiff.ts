export type LyricDiffSegment = {
  text: string;
  changed: boolean;
};

/** Small glue words absorbed into contiguous change highlights. */
const BRIDGE_WORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "to",
  "in",
  "on",
  "at",
  "for",
  "by",
  "with",
  "from",
  "as",
  "into",
  "onto",
  "upon",
  "through",
  "over",
  "under",
  "across",
  "between",
  "among",
  "and",
  "or",
  "but",
  "nor",
  "yet",
  "so",
  "if",
  "than",
  "then",
  "that",
  "this",
  "these",
  "those",
  "my",
  "your",
  "his",
  "her",
  "its",
  "our",
  "their",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "am",
]);

function tokenize(line: string): string[] {
  return line.split(/(\s+)/).filter((part) => part.length > 0);
}

function isWhitespace(token: string): boolean {
  return /^\s+$/.test(token);
}

function normalizeWord(token: string): string {
  return token.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/gi, "");
}

function isBridgeWord(token: string): boolean {
  const word = normalizeWord(token);
  return word.length > 0 && BRIDGE_WORDS.has(word);
}

/** Longest common subsequence indices for word tokens (ignores pure whitespace). */
function lcsWordMask(a: string[], b: string[]): {
  keepA: boolean[];
  keepB: boolean[];
} {
  const aWords: number[] = [];
  const bWords: number[] = [];
  for (let i = 0; i < a.length; i++) {
    if (!isWhitespace(a[i]!)) aWords.push(i);
  }
  for (let j = 0; j < b.length; j++) {
    if (!isWhitespace(b[j]!)) bWords.push(j);
  }

  const n = aWords.length;
  const m = bWords.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  );

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (
        normalizeWord(a[aWords[i - 1]!]!) === normalizeWord(b[bWords[j - 1]!]!)
      ) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!);
      }
    }
  }

  const keepA = a.map(() => false);
  const keepB = b.map(() => false);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const ai = aWords[i - 1]!;
    const bj = bWords[j - 1]!;
    if (normalizeWord(a[ai]!) === normalizeWord(b[bj]!)) {
      keepA[ai] = true;
      keepB[bj] = true;
      i -= 1;
      j -= 1;
    } else if (dp[i - 1]![j]! >= dp[i]![j - 1]!) {
      i -= 1;
    } else {
      j -= 1;
    }
  }

  syncWhitespaceKeep(a, keepA);
  syncWhitespaceKeep(b, keepB);

  return { keepA, keepB };
}

function syncWhitespaceKeep(tokens: string[], keep: boolean[]) {
  for (let k = 0; k < tokens.length; k++) {
    if (!isWhitespace(tokens[k]!)) continue;
    const left = k > 0 ? keep[k - 1] : true;
    const right = k + 1 < tokens.length ? keep[k + 1] : true;
    // Whitespace is kept only when both neighbors are kept.
    keep[k] = Boolean(left && right);
  }
}

/**
 * Absorb short function words (and their surrounding spaces) that sit between
 * changed tokens so highlights read as contiguous phrases.
 */
function bridgeContiguousChanges(tokens: string[], keep: boolean[]) {
  const wordIdx: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!isWhitespace(tokens[i]!)) wordIdx.push(i);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (let w = 1; w < wordIdx.length - 1; w++) {
      const prev = wordIdx[w - 1]!;
      const cur = wordIdx[w]!;
      const next = wordIdx[w + 1]!;
      if (keep[cur] && !keep[prev] && !keep[next] && isBridgeWord(tokens[cur]!)) {
        keep[cur] = false;
        changed = true;
      }
    }
  }

  // Also absorb a bridge word that is the only kept word between two changed
  // spans with at most one bridge in the gap (already covered), then refresh spaces.
  syncWhitespaceKeep(tokens, keep);

  // Mark whitespace between two changed words as changed.
  for (let k = 0; k < tokens.length; k++) {
    if (!isWhitespace(tokens[k]!)) continue;
    const leftChanged = k > 0 && keep[k - 1] === false;
    const rightChanged = k + 1 < tokens.length && keep[k + 1] === false;
    if (leftChanged && rightChanged) {
      keep[k] = false;
    }
  }
}

function toSegments(
  tokens: string[],
  keep: boolean[],
): LyricDiffSegment[] {
  const out: LyricDiffSegment[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const text = tokens[i]!;
    const changed = !keep[i];
    const last = out[out.length - 1];
    if (last && last.changed === changed) {
      last.text += text;
    } else {
      out.push({ text, changed });
    }
  }
  return trimChangedEdges(out);
}

/** Keep highlight marks flush to words — edge whitespace stays outside the mark. */
function trimChangedEdges(segments: LyricDiffSegment[]): LyricDiffSegment[] {
  const out: LyricDiffSegment[] = [];
  for (const seg of segments) {
    if (!seg.changed) {
      out.push(seg);
      continue;
    }
    const lead = seg.text.match(/^\s+/)?.[0] ?? "";
    const trail = seg.text.match(/\s+$/)?.[0] ?? "";
    const core = seg.text.slice(lead.length, seg.text.length - trail.length);
    if (lead) out.push({ text: lead, changed: false });
    if (core) out.push({ text: core, changed: true });
    if (trail) out.push({ text: trail, changed: false });
  }
  // Re-merge adjacent unchanged/changed runs after splitting.
  const merged: LyricDiffSegment[] = [];
  for (const seg of out) {
    const last = merged[merged.length - 1];
    if (last && last.changed === seg.changed) {
      last.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Phrase-oriented diff for highlighting rewritten spans in before/after lyrics.
 * Prefer contiguous highlights; bridge articles/prepositions between changes.
 */
export function lyricPhraseDiff(
  beforeLine: string,
  afterLine: string,
): { before: LyricDiffSegment[]; after: LyricDiffSegment[] } {
  const beforeTokens = tokenize(beforeLine);
  const afterTokens = tokenize(afterLine);
  if (beforeTokens.length === 0 && afterTokens.length === 0) {
    return { before: [], after: [] };
  }
  const { keepA, keepB } = lcsWordMask(beforeTokens, afterTokens);
  bridgeContiguousChanges(beforeTokens, keepA);
  bridgeContiguousChanges(afterTokens, keepB);
  return {
    before: toSegments(beforeTokens, keepA),
    after: toSegments(afterTokens, keepB),
  };
}
