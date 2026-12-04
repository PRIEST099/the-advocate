// Answers survive a re-run only when argKey is unchanged.
import type { AnswerPolicy, Argument, ArgumentDraft } from '../types';
import { riskScore } from './risk';

/** The answer policy and proposer of the new review, so carried answers are checked against four-eyes again. */
export interface CarryForwardPolicy {
  policy: AnswerPolicy;
  proposer: string;
}

/**
 * Builds the arguments of a new review from its drafts, numbered 1.. in draft order. A draft whose argKey equals
 * that of a previous argument takes over its status, reason, evidenceRef, actor, answeredAt and prose (the first
 * previous argument with that key wins); every other draft starts OPEN. Draft fields (weight, decisive, citation,
 * template) always come from the new draft. `answerSeq` is not carried: it counts answers in one review.
 * Never mutates its inputs.
 *
 * Four-eyes (DECISIONS.md F-011): with `fourEyes` given and a `fourEyesAboveRisk` in its policy, a carried decisive
 * REBUTTED answer whose actor is the new review's proposer goes back to OPEN when the new review's initial risk
 * (riskScore of every draft weight) is above the threshold, because answerArgument would refuse that rebuttal on this
 * review. The use case always passes it when a policy is in force.
 */
export function carryForward(prev: Argument[], next: ArgumentDraft[], fourEyes?: CarryForwardPolicy): Argument[] {
  const byKey = new Map<string, Argument>();
  for (const p of prev) if (!byKey.has(p.argKey)) byKey.set(p.argKey, p);
  const threshold = fourEyes?.policy.fourEyesAboveRisk;
  const needsSecondPair = threshold !== undefined && riskScore(next.map((d) => d.weight)) > threshold;

  return next.map((draft, i) => {
    const arg: Argument = {
      argKey: draft.argKey,
      type: draft.type,
      decisive: draft.decisive,
      weight: draft.weight,
      citation: { ...draft.citation },
      templateText: draft.templateText,
      n: i + 1,
      status: 'OPEN',
    };
    const old = byKey.get(draft.argKey);
    const lostFourEyes =
      old !== undefined && needsSecondPair && draft.decisive && old.status === 'REBUTTED' && old.actor === fourEyes?.proposer;
    if (old && !lostFourEyes) {
      arg.status = old.status;
      if (old.reason !== undefined) arg.reason = old.reason;
      if (old.evidenceRef !== undefined) arg.evidenceRef = old.evidenceRef;
      if (old.actor !== undefined) arg.actor = old.actor;
      if (old.answeredAt !== undefined) arg.answeredAt = old.answeredAt;
      if (old.prose !== undefined) arg.prose = old.prose;
    }
    return arg;
  });
}
