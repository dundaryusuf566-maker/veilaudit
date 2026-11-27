/**
 * Pure word-level legal redline diff engine for VeilAudit.
 * Compares an original risky clause against the proposed counter-clause
 * using Longest Common Subsequence (LCS) to highlight exact deletions and insertions.
 */

export type DiffSegmentType = 'equal' | 'remove' | 'add';

export interface DiffSegment {
  type: DiffSegmentType;
  text: string;
}

export interface DiffStats {
  addedWords: number;
  removedWords: number;
}

const MAX_LCS_TOKENS = 320;

function tokenizeForRedline(text: string): string[] {
  // Split into alternating word/token and whitespace chunks so spacing stays faithful
  return text.match(/\S+|\s+/g) ?? [];
}

function mergeAdjacentSegments(segments: DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = [];
  for (const seg of segments) {
    if (!seg.text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.type === seg.type) {
      prev.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Computes a clean word-level tracked-changes redline diff between two clauses.
 */
export function computeWordRedlineDiff(originalText: string, revisedText: string): DiffSegment[] {
  const left = originalText.trim();
  const right = revisedText.trim();

  if (!left && !right) return [];
  if (left === right) return [{ type: 'equal', text: left }];
  if (!left) return [{ type: 'add', text: right }];
  if (!right) return [{ type: 'remove', text: left }];

  const a = tokenizeForRedline(left);
  const b = tokenizeForRedline(right);

  // Guard against quadratic blowup on abnormally large clauses
  if (a.length > MAX_LCS_TOKENS || b.length > MAX_LCS_TOKENS) {
    return [
      { type: 'remove', text: left },
      { type: 'equal', text: ' ' },
      { type: 'add', text: right },
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const rawSegments: DiffSegment[] = [];
  let i = 0;
  let j = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      rawSegments.push({ type: 'equal', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rawSegments.push({ type: 'remove', text: a[i] });
      i++;
    } else {
      rawSegments.push({ type: 'add', text: b[j] });
      j++;
    }
  }

  while (i < m) {
    rawSegments.push({ type: 'remove', text: a[i] });
    i++;
  }
  while (j < n) {
    rawSegments.push({ type: 'add', text: b[j] });
    j++;
  }

  return mergeAdjacentSegments(rawSegments);
}

/**
 * Counts meaningful non-whitespace word additions and removals in a redline diff.
 */
export function summarizeDiffStats(segments: DiffSegment[]): DiffStats {
  let addedWords = 0;
  let removedWords = 0;
  for (const seg of segments) {
    const words = seg.text.trim().split(/\s+/).filter(Boolean).length;
    if (seg.type === 'add') addedWords += words;
    if (seg.type === 'remove') removedWords += words;
  }
  return { addedWords, removedWords };
}
