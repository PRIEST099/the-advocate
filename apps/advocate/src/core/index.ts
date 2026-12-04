// Public API of the pure core engine.
export * from './types';
export { ENGINE_VERSION } from './version';
export { isISODate, parseISODate, compareISODate, addDays } from './dates';
export { normalizeText, normalizeWords, containsTerm, trimmedLength, wordText, meaningfulLength, relianceWords, FUNCTION_WORDS } from './normalize';
export { sha256Hex, canonicalJson, normHash } from './hash';

export { parseEditionPage, parseEditionPageForIndex } from './terms/parseEditionPage';
export { renderEditionPage, renderEditionSpec } from './terms/renderEditionPage';
export { computeBodyHash, editionVersionFromSpec } from './terms/editionVersion';
export { buildTermsIndex, indexFromPages, findEdition, newestEdition } from './terms/buildTermsIndex';
export { resolveEdition } from './terms/resolveEdition';

export { tokenize } from './diff/tokenize';
export { diffWords, lcsLength, similarity } from './diff/diffWords';
export { diffClause, exceedsTokenCap, MAX_DIFF_TOKENS, RENUMBER_SIMILARITY } from './diff/diffClause';

export {
  ALL_RULES,
  argKey,
  clauseAbsent,
  clauseChanged,
  silentEdit,
  ambiguousTerm,
  precedent,
  vulnerability,
  evidenceGap,
  favourableLater,
  renewalChange,
  exclusionUnproven,
} from './rules/index';

export { riskScore, currentRisk } from './review/risk';
export { fingerprint, indexHash } from './review/fingerprint';
export { carryForward } from './review/carryForward';
export { runReview, relianceTokens, normalizeFacts } from './review/runReview';

export { answerArgument, auditEventId, DEFAULT_ANSWER_POLICY } from './state/argument';
export { nextReviewStatus, isOpenStatus, toSnapshot, isBuildingStale, BUILDING_STALE_MS, statusWhenBuilt, settleReview } from './state/review';
export { evaluateGate } from './state/gate';

export { renderTemplate, templatePlaceholders, escapeXhtml, formatMinor } from './report/templates';
export { backtest, backtestHeadline, packForTerms, precedentsVisibleTo, indexAsOf } from './report/backtest';
export { outcomes, NO_CLAUSE_REF } from './report/outcomes';
export { boardPack, SEEDED_LABELS_NOTE, REAL_LABELS_NOTE } from './report/boardPack';
export { customerParagraph, customerParagraphStorage } from './report/customerParagraph';

export { PACKS, INSURANCE_HOME_PACK, COMPLAINTS_PACK } from './packs/index';
export * as fixtures from './demo/fixtures';
export { TRAP_IDS, TRAPS, loadTrapIndex, runTrap, runTrapSuite } from './demo/traps';
export type { TrapId } from './demo/traps';
export { replayJudgePath } from './demo/judgePath';
export type { JudgePathOptions, JudgePathReport, ArgumentLine } from './demo/judgePath';
