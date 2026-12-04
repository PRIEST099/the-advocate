// LCS word diff over normalised tokens.
import type { DiffToken, WordToken } from '../types';
import { splitWordToken } from './tokenize';

/** One step of a token alignment: a matched pair, or a token only on the applicable (del) or cited (add) side. */
export type AlignOp =
  | { op: 'same'; a: WordToken; b: WordToken }
  | { op: 'del'; a: WordToken }
  | { op: 'add'; b: WordToken };

/** Longest common subsequence alignment of two token lists, compared on `norm`. Dels are preferred before adds. */
export function alignTokens(a: WordToken[], b: WordToken[]): AlignOp[] {
  let pre = 0;
  while (pre < a.length && pre < b.length && (a[pre] as WordToken).norm === (b[pre] as WordToken).norm) pre++;
  let suf = 0;
  while (
    suf < a.length - pre &&
    suf < b.length - pre &&
    (a[a.length - 1 - suf] as WordToken).norm === (b[b.length - 1 - suf] as WordToken).norm
  ) {
    suf++;
  }
  const ops: AlignOp[] = [];
  for (let k = 0; k < pre; k++) ops.push({ op: 'same', a: a[k] as WordToken, b: b[k] as WordToken });

  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  const n = am.length;
  const m = bm.length;
  const w = m + 1;
  // dp[i * w + j] = LCS length of am[i..] and bm[j..].
  const dp = n < 65535 && m < 65535 ? new Uint16Array((n + 1) * w) : new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    const ai = (am[i] as WordToken).norm;
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] =
        ai === (bm[j] as WordToken).norm
          ? (dp[(i + 1) * w + j + 1] as number) + 1
          : Math.max(dp[(i + 1) * w + j] as number, dp[i * w + j + 1] as number);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const x = am[i] as WordToken;
    const y = bm[j] as WordToken;
    if (x.norm === y.norm) {
      ops.push({ op: 'same', a: x, b: y });
      i++;
      j++;
    } else if ((dp[(i + 1) * w + j] as number) >= (dp[i * w + j + 1] as number)) {
      ops.push({ op: 'del', a: x });
      i++;
    } else {
      ops.push({ op: 'add', b: y });
      j++;
    }
  }
  for (; i < n; i++) ops.push({ op: 'del', a: am[i] as WordToken });
  for (; j < m; j++) ops.push({ op: 'add', b: bm[j] as WordToken });

  for (let k = 0; k < suf; k++) {
    ops.push({ op: 'same', a: a[a.length - suf + k] as WordToken, b: b[b.length - suf + k] as WordToken });
  }
  return ops;
}

/**
 * Coalesces raw pieces: adjacent `same` pieces merge, and inside each run of changes all deleted text comes
 * first, then all added text. Empty pieces are dropped. Both sides still rebuild exactly.
 */
function coalesce(pieces: DiffToken[]): DiffToken[] {
  const out: DiffToken[] = [];
  let del = '';
  let add = '';
  const flushChanges = (): void => {
    if (del !== '') out.push({ op: 'del', text: del });
    if (add !== '') out.push({ op: 'add', text: add });
    del = '';
    add = '';
  };
  for (const p of pieces) {
    if (p.text === '') continue;
    if (p.op === 'same') {
      flushChanges();
      const last = out[out.length - 1];
      if (last && last.op === 'same') last.text += p.text;
      else out.push({ op: 'same', text: p.text });
    } else if (p.op === 'del') {
      del += p.text;
    } else {
      add += p.text;
    }
  }
  flushChanges();
  return out;
}

/**
 * a = applicable (agreed) side -> 'del'; b = cited side -> 'add'. Comparison on `norm`; output text is `raw`.
 * A matched pair whose raw text differs (case, punctuation or spacing) is split into word and separator parts so
 * that `same` + `del` texts rebuild a and `same` + `add` texts rebuild b exactly (D-005, property P3).
 */
export function diffWords(a: WordToken[], b: WordToken[]): DiffToken[] {
  return tokensFromAlignment(alignTokens(a, b));
}

/** Diff tokens for an alignment computed by alignTokens (lets callers reuse one alignment). */
export function tokensFromAlignment(ops: AlignOp[]): DiffToken[] {
  const pieces: DiffToken[] = [];
  for (const op of ops) {
    if (op.op === 'del') pieces.push({ op: 'del', text: op.a.raw });
    else if (op.op === 'add') pieces.push({ op: 'add', text: op.b.raw });
    else if (op.a.raw === op.b.raw) pieces.push({ op: 'same', text: op.a.raw });
    else {
      const x = splitWordToken(op.a.raw);
      const y = splitWordToken(op.b.raw);
      if (x.word === y.word) pieces.push({ op: 'same', text: x.word });
      else pieces.push({ op: 'del', text: x.word }, { op: 'add', text: y.word });
      if (x.sep === y.sep) pieces.push({ op: 'same', text: x.sep });
      else pieces.push({ op: 'del', text: x.sep }, { op: 'add', text: y.sep });
    }
  }
  return coalesce(pieces);
}

export function lcsLength(a: string[], b: string[]): number {
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf);
  const bm = b.slice(pre, b.length - suf);
  let prev = new Uint32Array(bm.length + 1);
  let cur = new Uint32Array(bm.length + 1);
  for (let i = 1; i <= am.length; i++) {
    const ai = am[i - 1];
    for (let j = 1; j <= bm.length; j++) {
      cur[j] = ai === bm[j - 1] ? (prev[j - 1] as number) + 1 : Math.max(prev[j] as number, cur[j - 1] as number);
    }
    [prev, cur] = [cur, prev];
  }
  return pre + suf + (prev[bm.length] as number);
}

/** 2 x LCS / (len a + len b) over normalised words; 1 for two empty lists. */
export function similarity(a: string[], b: string[]): number {
  if (a.length + b.length === 0) return 1;
  return (2 * lcsLength(a, b)) / (a.length + b.length);
}
