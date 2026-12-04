import { describe, expect, it } from 'vitest';
import { INSURANCE_HOME_PACK } from '../../../src/core/packs/insuranceHome';
import { toCustomer, customerParagraph, customerParagraphStorage } from '../../../src/core/report/customerParagraph';
import { escapeXhtml } from '../../../src/core/report/templates';
import type { Argument, CaseFacts, CustomerParagraphInput } from '../../../src/core/types';

const FACTS: CaseFacts = {
  issueKey: 'CLM-1',
  termsKey: 'home-plus',
  agreedOn: '2023-09-14',
  citedEditionId: 'E4',
  citedClauseRef: '4.7',
  declineReason: 'Damage caused by gradual leakage over a period of time is excluded under clause 4.7.',
  category: 'escape-of-water',
  assertedFacts: ['leak-gradual'],
  evidenceKinds: ['photo'],
  vulnerable: false,
  amountMinor: 1_284_500,
  currency: 'GBP',
};

function arg(n: number, status: Argument['status'], templateText: string, over: Partial<Argument> = {}): Argument {
  return {
    argKey: `K${n}`,
    type: 'CLAUSE_ABSENT',
    decisive: n === 1,
    weight: 25,
    citation: { termsKey: 'home-plus', editionId: 'E3', versionNo: 3, clauseRef: '4.7' },
    templateText,
    n,
    status,
    ...over,
  };
}

const ABSENT = 'Clause 4.7 was not part of edition E3, the terms in force when the customer agreed. It was first added in E4.';
const PRECEDENT = '3 earlier case(s) on clause 4.7 in this category were overturned or conceded';
const GAP = 'The decision asserts "leak-gradual" but no plumber-report is on file.';

function input(over: Partial<CustomerParagraphInput> = {}): CustomerParagraphInput {
  return {
    outcome: 'SETTLED',
    facts: FACTS,
    applicableEditionId: 'E3',
    arguments: [
      arg(1, 'CONCEDED', ABSENT, { actor: 'Jane Handler', reason: 'Agreed: the clause was added later.', answeredAt: 1 }),
      arg(2, 'OPEN', PRECEDENT),
      arg(3, 'REBUTTED', GAP, {
        actor: '557058:jane-handler',
        reason: 'Plumber confirmed by phone that the leak ran for months; report to follow.',
        evidenceRef: 'call-log-17',
        prose: 'Jane Handler checked this with the plumber.',
      }),
    ],
    pack: INSURANCE_HOME_PACK,
    ...over,
  };
}

describe('customerParagraph: settled', () => {
  it('names the claim, the applicable edition and the settled amount', () => {
    const p = customerParagraph(input());
    expect(p).toContain('your claim CLM-1');
    expect(p).toContain('(edition E3)');
    expect(p).toContain('settle your claim for £12,845.00.');
  });

  it('cites only the conceded arguments, speaking to the customer; open (moot) and rebutted ones are left out', () => {
    const p = customerParagraph(input({ arguments: [...input().arguments].reverse() }));
    expect(p).toContain(`we accepted the following: ${toCustomer(ABSENT)}`);
    expect(p).not.toContain(PRECEDENT);
    expect(p).not.toContain('plumber-report');
    expect(p).not.toMatch(/the customer/i);
  });

  it('toCustomer turns pack wording about the customer into wording to them', () => {
    expect(toCustomer('the terms in force when the customer agreed')).toBe('the terms in force when you agreed');
    expect(toCustomer("The customer's renewal")).toBe('your renewal');
    expect(toCustomer('The customer is recorded as vulnerable.')).toBe('you are recorded as vulnerable.');
  });

  it('omits the list when nothing stands in the customer\'s favour', () => {
    const p = customerParagraph(input({ arguments: [arg(1, 'REBUTTED', GAP, { reason: 'x'.repeat(40), evidenceRef: 'e' })] }));
    expect(p).not.toContain('accepted the following');
    expect(p).toContain('settle your claim');
  });

  it('is one plain-text paragraph', () => {
    const p = customerParagraph(input());
    expect(p).not.toMatch(/[\n<>]/);
  });
});

describe('customerParagraph: declined', () => {
  it('confirms the decline, lists only conceded points, and says how to challenge it', () => {
    const p = customerParagraph(
      input({
        outcome: 'DECLINED',
        arguments: [arg(1, 'REBUTTED', ABSENT, { reason: 'r'.repeat(40), evidenceRef: 'e' }), arg(2, 'CONCEDED', PRECEDENT), arg(3, 'OPEN', GAP)],
      }),
    );
    expect(p).toContain('We have not changed our decision to decline your claim.');
    expect(p).toContain(`We accept the following: ${PRECEDENT}.`);
    expect(p).not.toContain(ABSENT);
    expect(p).not.toContain('plumber-report');
    expect(p).not.toContain('£');
    expect(p).toContain('refer your complaint to the ombudsman');
  });

  it('has no accepted list when nothing was conceded', () => {
    const p = customerParagraph(input({ outcome: 'DECLINED', arguments: [arg(1, 'REBUTTED', ABSENT, { reason: 'r'.repeat(40) })] }));
    expect(p).not.toContain('We accept the following');
  });
});

describe('customerParagraph: privacy and escaping', () => {
  it('names no member of staff and gives no rebuttal reason, evidence ref or prose', () => {
    for (const outcome of ['SETTLED', 'DECLINED'] as const) {
      const p = customerParagraph(input({ outcome }));
      expect(p).not.toContain('Jane');
      expect(p).not.toContain('557058');
      expect(p).not.toContain('Agreed: the clause was added later');
      expect(p).not.toContain('report to follow');
      expect(p).not.toContain('call-log-17');
    }
  });

  it('is plain text, and its storage variant escapes user-supplied values exactly once (DECISIONS.md F-019)', () => {
    const i = input({
      facts: { ...FACTS, issueKey: '<script>alert(1)</script>' },
      applicableEditionId: 'E3"><b>',
      arguments: [arg(1, 'CONCEDED', 'The decision asserts "<img src=x onerror=alert(1)>" & no photo is on file.')],
    });
    const plain = customerParagraph(i);
    // Plain text for UI Kit Text and ADF text nodes: the customer reads the characters, never entities.
    expect(plain).toContain('<script>alert(1)</script>');
    expect(plain).toContain('"<img src=x onerror=alert(1)>" & no photo');
    expect(plain).not.toMatch(/&(quot|amp|lt|gt|#39);/);
    const storage = customerParagraphStorage(i);
    expect(storage).toBe(`<p>${escapeXhtml(plain)}</p>`);
    expect(storage).not.toContain('<script>');
    expect(storage).not.toContain('<img');
    expect(storage).not.toContain('<b>');
    expect(storage).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(storage).toContain('E3&quot;&gt;&lt;b&gt;');
    expect(storage).toContain('&quot;&lt;img src=x onerror=alert(1)&gt;&quot; &amp; no photo');
    expect(storage).not.toContain('&amp;quot;');
  });

  it('does not mutate its input', () => {
    const i = input();
    const copy = structuredClone(i);
    customerParagraph(i);
    expect(i).toEqual(copy);
  });
});
