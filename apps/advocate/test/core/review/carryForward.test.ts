import { describe, expect, it } from 'vitest';
import { carryForward } from '../../../src/core/review/carryForward';
import type { Argument, ArgumentDraft } from '../../../src/core/types';

function draft(argKey: string, weight = 10, decisive = false): ArgumentDraft {
  return {
    argKey,
    type: 'AMBIGUOUS_TERM',
    decisive,
    weight,
    citation: { termsKey: 'home-plus', editionId: 'E3', versionNo: 3, clauseRef: '4.7' },
    templateText: `text for ${argKey}`,
  };
}

function answered(d: ArgumentDraft, n: number, extra: Partial<Argument>): Argument {
  return { ...d, n, status: 'OPEN', ...extra };
}

describe('carryForward', () => {
  it('numbers new arguments 1.. in draft order, all OPEN, when there is no previous review', () => {
    const out = carryForward([], [draft('a'), draft('b'), draft('c')]);
    expect(out.map((a) => [a.n, a.argKey, a.status])).toEqual([
      [1, 'a', 'OPEN'],
      [2, 'b', 'OPEN'],
      [3, 'c', 'OPEN'],
    ]);
    expect(out[0]).not.toHaveProperty('reason');
    expect(out[0]).not.toHaveProperty('actor');
  });

  it('keeps status, reason, evidenceRef, actor, answeredAt and prose when argKey is unchanged', () => {
    const prev = [
      answered(draft('a'), 1, {
        status: 'REBUTTED',
        reason: 'Customer was told in writing on renewal.',
        evidenceRef: 'DOC-12',
        actor: 'acc-1',
        answeredAt: 1000,
        prose: 'Phrased argument.',
      }),
    ];
    const [a] = carryForward(prev, [draft('a')]);
    expect(a).toMatchObject({
      status: 'REBUTTED',
      reason: 'Customer was told in writing on renewal.',
      evidenceRef: 'DOC-12',
      actor: 'acc-1',
      answeredAt: 1000,
      prose: 'Phrased argument.',
    });
  });

  it('renumbers carried answers by their new position', () => {
    const prev = [answered(draft('x'), 1, { status: 'CONCEDED', actor: 'acc' }), answered(draft('y'), 2, { status: 'REBUTTED', reason: 'r' })];
    const out = carryForward(prev, [draft('new'), draft('y'), draft('x')]);
    expect(out.map((a) => [a.n, a.argKey, a.status])).toEqual([
      [1, 'new', 'OPEN'],
      [2, 'y', 'REBUTTED'],
      [3, 'x', 'CONCEDED'],
    ]);
  });

  it('drops the answer when the argKey changed (for example a different clause)', () => {
    const prev = [answered(draft('CLAUSE_ABSENT:4.7:E3'), 1, { status: 'CONCEDED', reason: 'agreed', actor: 'acc' })];
    const [a] = carryForward(prev, [draft('CLAUSE_ABSENT:4.8:E3')]);
    expect(a?.status).toBe('OPEN');
    expect(a).not.toHaveProperty('reason');
    expect(a).not.toHaveProperty('actor');
  });

  it('takes weight, decisive, citation and template from the new draft', () => {
    const prev = [answered(draft('a', 10, false), 1, { status: 'REBUTTED', reason: 'r' })];
    const next = { ...draft('a', 45, true), templateText: 'new text' };
    const [a] = carryForward(prev, [next]);
    expect(a).toMatchObject({ weight: 45, decisive: true, templateText: 'new text', status: 'REBUTTED' });
  });

  it('uses the first previous argument when a key repeats in the previous review', () => {
    const prev = [
      answered(draft('a'), 1, { status: 'REBUTTED', reason: 'first' }),
      answered(draft('a'), 2, { status: 'CONCEDED', reason: 'second' }),
    ];
    expect(carryForward(prev, [draft('a')])[0]).toMatchObject({ status: 'REBUTTED', reason: 'first' });
  });

  it('never mutates its inputs and shares no citation object with them', () => {
    const prev = [answered(draft('a'), 5, { status: 'REBUTTED', reason: 'r' })];
    const next = [draft('a')];
    const prevCopy = structuredClone(prev);
    const nextCopy = structuredClone(next);
    const out = carryForward(prev, next);
    expect(prev).toEqual(prevCopy);
    expect(next).toEqual(nextCopy);
    expect(out[0]?.citation).not.toBe(next[0]?.citation);
  });
});

describe('carryForward: four-eyes on a re-run (DECISIONS.md F-011)', () => {
  const answered = (argKey: string, weight: number, actor: string): Argument => ({
    ...draft(argKey, weight, true),
    n: 1,
    status: 'REBUTTED',
    reason: 'The customer was sent the new wording at renewal.',
    evidenceRef: 'DOC-1',
    actor,
    answeredAt: 5,
  });
  const policy = { minReasonChars: 30, fourEyesAboveRisk: 50 };

  it('reopens a carried decisive rebuttal by the proposer when the new initial risk is above the threshold', () => {
    const prev = [answered('SILENT', 40, 'acc-proposer')];
    const next = [draft('SILENT', 40, true), draft('GAP', 25), draft('VULN', 10)];
    const out = carryForward(prev, next, { policy, proposer: 'acc-proposer' });
    expect(out[0]).toMatchObject({ status: 'OPEN', n: 1 });
    expect(out[0]).not.toHaveProperty('reason');
    expect(out[0]).not.toHaveProperty('actor');
  });

  it('keeps the rebuttal when a second person made it, when risk is not above the threshold, or without a policy', () => {
    const next = [draft('SILENT', 40, true), draft('GAP', 25), draft('VULN', 10)];
    expect(carryForward([answered('SILENT', 40, 'acc-second')], next, { policy, proposer: 'acc-proposer' })[0]?.status).toBe('REBUTTED');
    expect(carryForward([answered('SILENT', 40, 'acc-proposer')], [draft('SILENT', 40, true)], { policy, proposer: 'acc-proposer' })[0]?.status).toBe('REBUTTED');
    expect(carryForward([answered('SILENT', 40, 'acc-proposer')], next)[0]?.status).toBe('REBUTTED');
    expect(carryForward([answered('SILENT', 40, 'acc-proposer')], next, { policy: { minReasonChars: 30 }, proposer: 'acc-proposer' })[0]?.status).toBe('REBUTTED');
  });

  it('never carries answerSeq (it counts answers within one review)', () => {
    const prev: Argument[] = [{ ...answered('SILENT', 40, 'a'), answerSeq: 3 }];
    expect(carryForward(prev, [draft('SILENT', 40, true)])[0]).not.toHaveProperty('answerSeq');
  });
});
