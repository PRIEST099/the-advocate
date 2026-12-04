// Adversarial edge probes (M1 review). A failure is a finding.
import { describe, expect, it } from 'vitest';
import { answerArgument } from '../../src/core/state/argument';
import { diffClause } from '../../src/core/diff/diffClause';
import { normHash } from '../../src/core/hash';
import type { Argument, ReviewState } from '../../src/core/types';

const arg = (n: number): Argument => ({ argKey: `K:${n}`, type: 'PRECEDENT', decisive: false, weight: 20, n, status: 'OPEN',
  citation: { termsKey: 'k', editionId: 'E1', versionNo: 1 }, templateText: 't' });

describe('adversarial: edges', () => {
  it('two accepted commands never share an audit eventId (one append-only row per accepted command)', () => {
    let review: ReviewState = { reviewId: 'r', status: 'OPEN', fingerprint: 'f', proposer: 'p', arguments: [arg(1), arg(2)] };
    const ids: string[] = [];
    const cmds = [
      { kind: 'REBUT' as const, n: 1, actor: 'a', at: 5, reason: 'First rebuttal reason long enough to pass.' },
      { kind: 'REOPEN' as const, n: 1, actor: 'a', at: 5, reason: 'Reopened because new evidence has arrived.' },
      { kind: 'REBUT' as const, n: 1, actor: 'a', at: 5, reason: 'Second rebuttal reason, different from the first.' },
    ];
    for (const c of cmds) {
      const r = answerArgument(review, c, { minReasonChars: 30 });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      ids.push(r.value.event.eventId);
      review = r.value.review;
    }
    expect(new Set(ids).size).toBe(3);
  });

  it('a change that only adds a function word shared with the decline reason is not CHANGED_RELIED', () => {
    const cl = (t: string) => ({ ref: '4.7', title: 'T', text: t, normHash: normHash(t), ord: 1 });
    const applicable = { termsKey: 'k', editionId: 'E1', effectiveFrom: '2024-01-01', issuedVersion: 1, latestVersion: 1,
      clauses: [cl('We will not pay for damage caused by frost.')] };
    const d = diffClause(cl('We will not pay for the damage caused by frost.'), applicable, ['the', 'pipe', 'burst']);
    expect(d.kind).not.toBe('CHANGED_RELIED');
  });
});
