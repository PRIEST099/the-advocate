// cases, reviews, arguments, audit_events and precedents over Forge SQL (ARCHITECTURE.md section 4).
// No transactions: the write order in section 4 makes every interrupted write recoverable (a review is written
// as BUILDING, its arguments in one statement, then flipped to its built status; answers write the audit row
// first, then update the argument guarded by its previous status and answer_seq).
import type { Argument, ArgStatus, AuditEvent, CaseFacts, Citation, Precedent, ReviewState, ReviewStatus } from '../core/types';
import { assertFits, placeholders, toBool, toInt, toNum, toStr, type SqlExecutor } from './sql';

/** A stored review: the core ReviewState plus the columns the panel shows. */
export interface StoredReview extends ReviewState {
  issueId: string;
  seq: number;
  applicableEdition: string | null;
  citedEdition: string | null;
  riskInitial: number;
  createdAt: number;
  closedAt: number | null;
}

export interface StoredCase {
  issueId: string;
  issueKey: string;
  projectId: string;
  facts: CaseFacts;
  updatedAt: number;
  updatedBy: string;
}

export interface NewReview {
  reviewId: string;
  issueId: string;
  seq: number;
  fingerprint: string;
  engineVersion: string;
  proposer: string;
  applicableEdition: string;
  appliedVersion: number;
  citedEdition: string;
  riskInitial: number;
  trigger: 'panel' | 'event' | 'seed';
  createdAt: number;
}

/**
 * An audit row as read back: an answer event, or an app note about the review (kind INDEPENDENCE: the four-eyes
 * independence check, DECISIONS.md M6-3). Notes carry n = 0 and seq = 0 and never change an argument.
 */
export type StoredAuditEvent = Omit<AuditEvent, 'kind'> & { kind: AuditEvent['kind'] | 'INDEPENDENCE' };

/** An app note for the audit trail (n and seq are 0: it is not an answer). */
export interface AuditNote {
  eventId: string;
  reviewId: string;
  kind: 'INDEPENDENCE';
  actor: string;
  at: number;
  payload: unknown;
}

/** What "Replay the demo" removed for one work item. */
export interface ResetCounts {
  reviews: number;
  arguments: number;
  audit: number;
  precedents: number;
}

/** The slice "Replay the demo" needs (DECISIONS.md M6-1). */
export interface CaseResetPort {
  saveCase(c: StoredCase, demo: boolean): Promise<void>;
  /**
   * Deletes the work item's reviews, their arguments and its audit rows, forgets its proposer, and deletes the
   * precedents that settling it created (issue key match, demo = 0). Seeded precedents (demo = 1) are kept.
   */
  resetHistory(issueId: string, issueKey: string): Promise<ResetCounts>;
}

export interface CaseStorePort {
  getCase(issueId: string): Promise<StoredCase | null>;
  /** Every case of a project (facts only), for Fair Outcomes. */
  listCases(projectId: string): Promise<StoredCase[]>;
  saveCase(c: StoredCase, demo: boolean): Promise<void>;
  latestReview(issueId: string): Promise<StoredReview | null>;
  /** Inserts the review as BUILDING; false when (issue_id, seq) already exists (a concurrent duplicate). */
  insertBuilding(r: NewReview): Promise<boolean>;
  insertArguments(reviewId: string, args: Argument[]): Promise<void>;
  /** Guarded status change: only when the row is still `from`. */
  setStatus(reviewId: string, from: ReviewStatus, to: ReviewStatus, closedAt?: number): Promise<boolean>;
  /** Guarded by the argument's previous status and answer_seq; false when another answer got there first. */
  updateArgument(reviewId: string, arg: Argument, prevStatus: ArgStatus, prevSeq: number): Promise<boolean>;
  appendAudit(issueId: string, event: AuditEvent, simulated: boolean): Promise<boolean>;
  listAudit(issueId: string, limit: number): Promise<StoredAuditEvent[]>;
  /** Appends an app note to the audit trail; false when a note with the same id exists (deduplicated). */
  appendNote(issueId: string, note: AuditNote): Promise<boolean>;
  precedents(termsKey: string): Promise<Precedent[]>;
  insertPrecedent(p: Precedent & { precedentId: string }, demo: boolean): Promise<void>;
}

const MAX_TEXT = 4000;

function parseJson<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v as T;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

const STATUSES: readonly ReviewStatus[] = ['BUILDING', 'INCOMPLETE', 'OPEN', 'ANSWERED', 'CLOSED_DECLINED', 'CLOSED_SETTLED', 'SUPERSEDED'];
const ARG_STATUSES: readonly ArgStatus[] = ['OPEN', 'REBUTTED', 'CONCEDED'];

function reviewStatus(v: unknown): ReviewStatus {
  const s = toStr(v) as ReviewStatus;
  return STATUSES.includes(s) ? s : 'BUILDING';
}

/** The precedent ids the seeder uses (fixed, so a re-run never duplicates them); never deleted by a replay. */
export const SEEDED_PRECEDENT_PREFIX = '00000000-0000-4000-8000-';

export class SqlCaseStore implements CaseStorePort, CaseResetPort {
  constructor(private readonly db: SqlExecutor) {}

  async getCase(issueId: string): Promise<StoredCase | null> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT CAST(issue_id AS CHAR) AS issue_id, issue_key, CAST(project_id AS CHAR) AS project_id, facts,
        CAST(updated_at AS CHAR) AS updated_at, updated_by FROM cases WHERE issue_id = ?`,
      [issueId],
    );
    const r = rows[0];
    if (!r) return null;
    const facts = parseJson<CaseFacts | null>(r.facts, null);
    if (!facts) return null;
    return {
      issueId: toStr(r.issue_id) ?? issueId,
      issueKey: toStr(r.issue_key) ?? '',
      projectId: toStr(r.project_id) ?? '',
      facts,
      updatedAt: toInt(r.updated_at),
      updatedBy: toStr(r.updated_by) ?? '',
    };
  }

  async listCases(projectId: string): Promise<StoredCase[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT CAST(issue_id AS CHAR) AS issue_id, issue_key, CAST(project_id AS CHAR) AS project_id, facts,
        CAST(updated_at AS CHAR) AS updated_at, updated_by FROM cases WHERE project_id = ? ORDER BY issue_id`,
      [projectId],
    );
    const out: StoredCase[] = [];
    for (const r of rows) {
      const facts = parseJson<CaseFacts | null>(r.facts, null);
      if (!facts) continue;
      out.push({ issueId: toStr(r.issue_id) ?? '', issueKey: toStr(r.issue_key) ?? '', projectId: toStr(r.project_id) ?? projectId, facts, updatedAt: toInt(r.updated_at), updatedBy: toStr(r.updated_by) ?? '' });
    }
    return out;
  }

  async saveCase(c: StoredCase, demo: boolean): Promise<void> {
    assertFits(c.issueKey, 32, 'cases.issue_key');
    assertFits(c.updatedBy, 128, 'cases.updated_by');
    await this.db.execute(
      `INSERT INTO cases (issue_id, issue_key, project_id, facts, proposer, amount_minor, updated_at, updated_by, demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE issue_key = VALUES(issue_key), project_id = VALUES(project_id), facts = VALUES(facts),
         amount_minor = VALUES(amount_minor), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)`,
      [c.issueId, c.issueKey, c.projectId, JSON.stringify(c.facts), c.updatedBy, c.facts.amountMinor, c.updatedAt, c.updatedBy, demo ? 1 : 0],
    );
  }

  async latestReview(issueId: string): Promise<StoredReview | null> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT review_id, CAST(issue_id AS CHAR) AS issue_id, seq, fingerprint, status, applicable_edition, cited_edition,
        risk_initial, CAST(created_at AS CHAR) AS created_at, CAST(closed_at AS CHAR) AS closed_at
       FROM reviews WHERE issue_id = ? AND status <> 'BUILDING' ORDER BY seq DESC LIMIT 1`,
      [issueId],
    );
    const r = rows[0];
    if (!r) return null;
    const reviewId = toStr(r.review_id) ?? '';
    const argRows = await this.db.query<Record<string, unknown>>(
      `SELECT n, arg_key, type, decisive, weight, citation, template_text, prose, status, reason, evidence_ref, actor,
        CAST(answered_at AS CHAR) AS answered_at, answer_seq FROM arguments WHERE review_id = ? ORDER BY n`,
      [reviewId],
    );
    const proposerRows = await this.db.query<Record<string, unknown>>('SELECT proposer FROM cases WHERE issue_id = ?', [issueId]);
    const args: Argument[] = argRows.map((a) => {
      const status = toStr(a.status) as ArgStatus;
      const arg: Argument = {
        n: toInt(a.n),
        argKey: toStr(a.arg_key) ?? '',
        type: (toStr(a.type) ?? 'CLAUSE_ABSENT') as Argument['type'],
        decisive: toBool(a.decisive),
        weight: toInt(a.weight),
        citation: parseJson<Citation>(a.citation, { termsKey: '', editionId: '', versionNo: 0 }),
        templateText: toStr(a.template_text) ?? '',
        status: ARG_STATUSES.includes(status) ? status : 'OPEN',
      };
      const reason = toStr(a.reason);
      const evidenceRef = toStr(a.evidence_ref);
      const actor = toStr(a.actor);
      const answeredAt = toNum(a.answered_at);
      const prose = toStr(a.prose);
      const answerSeq = toNum(a.answer_seq);
      if (reason) arg.reason = reason;
      if (evidenceRef) arg.evidenceRef = evidenceRef;
      if (actor) arg.actor = actor;
      if (answeredAt !== null) arg.answeredAt = answeredAt;
      if (prose) arg.prose = prose;
      if (answerSeq !== null && answerSeq > 0) arg.answerSeq = answerSeq;
      return arg;
    });
    return {
      reviewId,
      issueId: toStr(r.issue_id) ?? issueId,
      seq: toInt(r.seq),
      status: reviewStatus(r.status),
      fingerprint: toStr(r.fingerprint) ?? '',
      proposer: toStr(proposerRows[0]?.proposer) ?? '',
      applicableEdition: toStr(r.applicable_edition),
      citedEdition: toStr(r.cited_edition),
      riskInitial: toInt(r.risk_initial),
      createdAt: toInt(r.created_at),
      closedAt: toNum(r.closed_at),
      arguments: args,
    };
  }

  async insertBuilding(r: NewReview): Promise<boolean> {
    try {
      await this.db.execute(
        `INSERT INTO reviews (review_id, issue_id, seq, fingerprint, engine_ver, status, applicable_edition, applicable_version,
          cited_edition, risk_initial, trigger_src, created_at, closed_at) VALUES (?, ?, ?, ?, ?, 'BUILDING', ?, ?, ?, ?, ?, ?, NULL)`,
        [r.reviewId, r.issueId, r.seq, r.fingerprint, r.engineVersion, r.applicableEdition, r.appliedVersion, r.citedEdition, r.riskInitial, r.trigger, r.createdAt],
      );
      await this.db.execute('UPDATE cases SET proposer = ? WHERE issue_id = ?', [r.proposer, r.issueId]);
      return true;
    } catch (e) {
      // uq_issue_seq: a concurrent run already wrote this seq.
      if (/duplicate/i.test(e instanceof Error ? e.message : String(e))) return false;
      throw e;
    }
  }

  async insertArguments(reviewId: string, args: Argument[]): Promise<void> {
    if (args.length === 0) return;
    const params: unknown[] = [];
    for (const a of args) {
      assertFits(a.argKey, 128, 'arguments.arg_key');
      params.push(reviewId, a.n, a.argKey, a.type, a.decisive ? 1 : 0, a.weight, JSON.stringify(a.citation), a.templateText,
        a.prose ?? null, a.status, a.reason ?? null, a.evidenceRef ?? null, a.actor ?? null, a.answeredAt ?? null, a.answerSeq ?? 0);
    }
    await this.db.execute(
      `INSERT INTO arguments (review_id, n, arg_key, type, decisive, weight, citation, template_text, prose, status, reason,
        evidence_ref, actor, answered_at, answer_seq) VALUES ${placeholders(args.length, 15)}`,
      params,
    );
  }

  async setStatus(reviewId: string, from: ReviewStatus, to: ReviewStatus, closedAt?: number): Promise<boolean> {
    const res = await this.db.execute(
      'UPDATE reviews SET status = ?, closed_at = COALESCE(?, closed_at) WHERE review_id = ? AND status = ?',
      [to, closedAt ?? null, reviewId, from],
    );
    return res.affectedRows > 0;
  }

  async updateArgument(reviewId: string, arg: Argument, prevStatus: ArgStatus, prevSeq: number): Promise<boolean> {
    if (arg.reason && arg.reason.length > MAX_TEXT) throw new RangeError('arguments.reason is too long');
    const res = await this.db.execute(
      `UPDATE arguments SET status = ?, reason = ?, evidence_ref = ?, actor = ?, answered_at = ?, answer_seq = ?
       WHERE review_id = ? AND n = ? AND status = ? AND COALESCE(answer_seq, 0) = ?`,
      [arg.status, arg.reason ?? null, arg.evidenceRef ?? null, arg.actor ?? null, arg.answeredAt ?? null, arg.answerSeq ?? 0,
        reviewId, arg.n, prevStatus, prevSeq],
    );
    return res.affectedRows > 0;
  }

  async appendAudit(issueId: string, event: AuditEvent, simulated: boolean): Promise<boolean> {
    const existing = await this.db.query<Record<string, unknown>>('SELECT event_id FROM audit_events WHERE event_id = ?', [event.eventId]);
    if (existing.length > 0) return false;
    await this.db.execute(
      `INSERT INTO audit_events (event_id, issue_id, review_id, n, seq, kind, actor, simulated, payload, at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [event.eventId, issueId, event.reviewId, event.n, event.seq, event.kind, event.actor, simulated ? 1 : 0, JSON.stringify(event.payload ?? null), event.at],
    );
    return true;
  }

  async appendNote(issueId: string, note: AuditNote): Promise<boolean> {
    return this.appendAudit(issueId, { ...note, n: 0, seq: 0 } as unknown as AuditEvent, false);
  }

  async resetHistory(issueId: string, issueKey: string): Promise<ResetCounts> {
    const args = await this.db.execute('DELETE FROM arguments WHERE review_id IN (SELECT review_id FROM reviews WHERE issue_id = ?)', [issueId]);
    const reviews = await this.db.execute('DELETE FROM reviews WHERE issue_id = ?', [issueId]);
    const audit = await this.db.execute('DELETE FROM audit_events WHERE issue_id = ?', [issueId]);
    const precedents = await this.db.execute('DELETE FROM precedents WHERE issue_key = ? AND COALESCE(demo, 0) = 0 AND precedent_id NOT LIKE ?', [
      issueKey,
      `${SEEDED_PRECEDENT_PREFIX}%`,
    ]);
    await this.db.execute('UPDATE cases SET proposer = NULL WHERE issue_id = ?', [issueId]);
    return { reviews: reviews.affectedRows, arguments: args.affectedRows, audit: audit.affectedRows, precedents: precedents.affectedRows };
  }

  async listAudit(issueId: string, limit: number): Promise<StoredAuditEvent[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT event_id, review_id, n, seq, kind, actor, payload, CAST(at AS CHAR) AS at FROM audit_events
       WHERE issue_id = ? ORDER BY at DESC LIMIT ${Math.max(1, Math.min(200, Math.trunc(limit)))}`,
      [issueId],
    );
    return rows.map((r) => ({
      eventId: toStr(r.event_id) ?? '',
      reviewId: toStr(r.review_id) ?? '',
      n: toInt(r.n),
      seq: toInt(r.seq),
      kind: (toStr(r.kind) ?? 'REBUT') as StoredAuditEvent['kind'],
      actor: toStr(r.actor) ?? '',
      at: toInt(r.at),
      payload: parseJson<unknown>(r.payload, null),
    }));
  }

  async precedents(termsKey: string): Promise<Precedent[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      'SELECT issue_key, terms_key, clause_ref, category, outcome, decided_on FROM precedents WHERE terms_key = ?',
      [termsKey],
    );
    return rows.map((r) => ({
      issueKey: toStr(r.issue_key) ?? '',
      termsKey: toStr(r.terms_key) ?? termsKey,
      clauseRef: toStr(r.clause_ref) ?? '',
      category: toStr(r.category) ?? '',
      outcome: (toStr(r.outcome) ?? 'UPHELD') as Precedent['outcome'],
      decidedOn: toStr(r.decided_on) ?? '',
    }));
  }

  async insertPrecedent(p: Precedent & { precedentId: string }, demo: boolean): Promise<void> {
    await this.db.execute(
      `INSERT INTO precedents (precedent_id, issue_key, terms_key, clause_ref, category, outcome, decided_on, demo)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.precedentId, p.issueKey, p.termsKey, p.clauseRef, p.category, p.outcome, p.decidedOn, demo ? 1 : 0],
    );
  }
}
