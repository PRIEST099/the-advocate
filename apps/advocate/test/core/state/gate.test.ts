import { describe, expect, it } from 'vitest';
import { evaluateGate } from '../../../src/core/state/gate';
import type { ArgStatus, GateCode, GateInput, GateMode, ReviewSnapshot, ReviewStatus } from '../../../src/core/types';

type Arg = ReviewSnapshot['arguments'][number];
const a = (n: number, status: ArgStatus, decisive = false): Arg => ({ n, status, decisive });

const snap = (args: Arg[], status: ReviewStatus = 'OPEN', fingerprint = 'fp'): ReviewSnapshot => ({ status, fingerprint, arguments: args });

const decline = (review: ReviewSnapshot | null, currentFingerprint: string | null = 'fp', mode: GateMode = 'enforce'): GateInput => ({
  target: 'DECLINE',
  review,
  currentFingerprint,
  mode,
});

describe('evaluateGate: DECLINE in enforce mode', () => {
  it('refuses with NO_REVIEW when there is no review, or only one still building', () => {
    expect(evaluateGate(decline(null, null))).toMatchObject({ allow: false, code: 'NO_REVIEW' });
    expect(evaluateGate(decline(snap([], 'BUILDING')))).toMatchObject({ allow: false, code: 'NO_REVIEW' });
  });

  it('refuses with INCOMPLETE_FACTS for an incomplete review', () => {
    expect(evaluateGate(decline(snap([], 'INCOMPLETE')))).toMatchObject({ allow: false, code: 'INCOMPLETE_FACTS' });
  });

  it('refuses with STALE_REVIEW for a superseded review, a changed fingerprint or an unknown one', () => {
    expect(evaluateGate(decline(snap([], 'SUPERSEDED')))).toMatchObject({ allow: false, code: 'STALE_REVIEW' });
    expect(evaluateGate(decline(snap([]), 'other'))).toMatchObject({ allow: false, code: 'STALE_REVIEW' });
    expect(evaluateGate(decline(snap([]), null))).toMatchObject({ allow: false, code: 'STALE_REVIEW' });
  });

  it('names every unanswered argument: "3 arguments unanswered (1, 2, 3)"', () => {
    const r = evaluateGate(decline(snap([a(3, 'OPEN'), a(1, 'OPEN', true), a(2, 'OPEN')])));
    expect(r).toMatchObject({ allow: false, code: 'UNANSWERED' });
    expect(r.message).toContain('3 arguments unanswered (1, 2, 3)');
  });

  it('uses the singular for one unanswered argument', () => {
    const r = evaluateGate(decline(snap([a(1, 'REBUTTED'), a(2, 'OPEN')])));
    expect(r.message).toContain('1 argument unanswered (2)');
  });

  it('refuses a conceded decisive argument even with others open (judge path step 5)', () => {
    const r = evaluateGate(decline(snap([a(1, 'CONCEDED', true), a(2, 'OPEN'), a(3, 'OPEN')])));
    expect(r).toMatchObject({ allow: false, code: 'DECISIVE_CONCEDED' });
    expect(r.message).toContain('decisive argument conceded (1)');
    const two = evaluateGate(decline(snap([a(1, 'CONCEDED', true), a(4, 'CONCEDED', true)])));
    expect(two.message).toContain('2 decisive arguments conceded (1, 4)');
  });

  it('allows a non-decisive concession once everything is answered', () => {
    const r = evaluateGate(decline(snap([a(1, 'REBUTTED', true), a(2, 'CONCEDED'), a(3, 'REBUTTED')], 'ANSWERED')));
    expect(r).toMatchObject({ allow: true, code: 'ALLOW' });
  });

  it('allows a fresh review with no arguments', () => {
    expect(evaluateGate(decline(snap([])))).toMatchObject({ allow: true, code: 'ALLOW' });
  });
});

describe('evaluateGate: precedence for every pair of conditions', () => {
  // Conditions in precedence order; each builder adds one condition to a review that otherwise allows.
  const ORDER = ['INCOMPLETE_FACTS', 'STALE_REVIEW', 'DECISIVE_CONCEDED', 'UNANSWERED'] as const;
  type Cond = (typeof ORDER)[number] | 'NO_REVIEW';

  function build(conds: Set<Cond>): GateInput {
    if (conds.has('NO_REVIEW')) return decline(null, conds.has('STALE_REVIEW') ? null : 'fp');
    const args: Arg[] = [a(1, 'REBUTTED', true)];
    if (conds.has('DECISIVE_CONCEDED')) args.push(a(2, 'CONCEDED', true));
    if (conds.has('UNANSWERED')) args.push(a(3, 'OPEN'));
    const status: ReviewStatus = conds.has('INCOMPLETE_FACTS') ? 'INCOMPLETE' : 'OPEN';
    return decline(snap(args, status), conds.has('STALE_REVIEW') ? 'changed' : 'fp');
  }

  const ALL: Cond[] = ['NO_REVIEW', ...ORDER];
  const pairs: [Cond, Cond][] = [];
  for (let i = 0; i < ALL.length; i++) for (let j = i + 1; j < ALL.length; j++) pairs.push([ALL[i] as Cond, ALL[j] as Cond]);

  it('has ten pairs', () => {
    expect(pairs).toHaveLength(10);
  });

  it.each(pairs)('%s beats %s', (first, second) => {
    const r = evaluateGate(build(new Set([first, second])));
    expect(r.code).toBe(first);
    expect(r.allow).toBe(false);
  });

  it.each(ALL)('%s alone refuses with its own code', (c) => {
    expect(evaluateGate(build(new Set([c]))).code).toBe(c);
  });

  it('applies the full order when every condition holds', () => {
    const codes: GateCode[] = [];
    const remaining = new Set<Cond>(ALL);
    for (const c of ALL) {
      codes.push(evaluateGate(build(remaining)).code);
      remaining.delete(c);
    }
    expect(codes).toEqual(ALL);
    expect(evaluateGate(build(remaining)).code).toBe('ALLOW');
  });
});

describe('evaluateGate: modes and SETTLE', () => {
  const blocked = snap([a(1, 'CONCEDED', true), a(2, 'OPEN')]);

  it('mode off allows every decline, even with no review', () => {
    expect(evaluateGate(decline(null, null, 'off'))).toMatchObject({ allow: true, code: 'ALLOW' });
    expect(evaluateGate(decline(blocked, 'fp', 'off'))).toMatchObject({ allow: true, code: 'ALLOW' });
  });

  it('mode warn turns each refusal into ALLOW_WARN with the same message', () => {
    for (const g of [decline(null, null), decline(blocked), decline(snap([a(1, 'OPEN')])), decline(snap([]), 'x')]) {
      const enforced = evaluateGate(g);
      const warned = evaluateGate({ ...g, mode: 'warn' });
      expect(enforced.allow).toBe(false);
      expect(warned).toEqual({ allow: true, code: 'ALLOW_WARN', message: enforced.message });
    }
  });

  it('mode warn passes a clean review as ALLOW', () => {
    expect(evaluateGate(decline(snap([a(1, 'REBUTTED')]), 'fp', 'warn'))).toMatchObject({ allow: true, code: 'ALLOW' });
  });

  it('SETTLE is always allowed, in every mode and state', () => {
    const reviews = [null, blocked, snap([], 'INCOMPLETE'), snap([], 'SUPERSEDED'), snap([a(1, 'OPEN')])];
    for (const mode of ['enforce', 'warn', 'off'] as const) {
      for (const review of reviews) {
        for (const currentFingerprint of [null, 'fp', 'other']) {
          expect(evaluateGate({ target: 'SETTLE', review, currentFingerprint, mode })).toMatchObject({ allow: true, code: 'ALLOW' });
        }
      }
    }
  });

  it('never names a person: messages contain no account id', () => {
    for (const g of [decline(null), decline(blocked), decline(snap([a(1, 'OPEN')])), decline(snap([], 'INCOMPLETE'))]) {
      expect(evaluateGate(g).message).not.toMatch(/acc|@|proposer|handler/i);
    }
  });
});
