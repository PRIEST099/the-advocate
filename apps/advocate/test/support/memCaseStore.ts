// In-memory CaseStorePort with the same guarded-update semantics as SqlCaseStore (shared by the M3/M4 tests).
import type { AuditNote, CaseResetPort, CaseStorePort, NewReview, ResetCounts, StoredAuditEvent, StoredCase, StoredReview } from '../../src/adapters/caseStore';
import type { ArgStatus, Argument, AuditEvent, Precedent, ReviewStatus } from '../../src/core/types';

export class MemCaseStore implements CaseStorePort, CaseResetPort {
  cases = new Map<string, StoredCase>();
  reviews: (Omit<StoredReview, 'arguments' | 'proposer'> & { proposer: string })[] = [];
  args = new Map<string, Argument[]>();
  audit: { issueId: string; event: StoredAuditEvent }[] = [];
  precs: Precedent[] = [];
  /** Precedents inserted with demo = false (by settling), the only ones a replay may delete. */
  readonly settledPrecs = new WeakSet<Precedent>();

  async getCase(issueId: string) {
    return this.cases.get(issueId) ?? null;
  }
  async listCases(projectId: string) {
    return [...this.cases.values()].filter((c) => c.projectId === projectId).map((c) => structuredClone(c));
  }
  async saveCase(c: StoredCase) {
    this.cases.set(c.issueId, structuredClone(c));
  }
  async latestReview(issueId: string): Promise<StoredReview | null> {
    const r = this.reviews.filter((x) => x.issueId === issueId && x.status !== 'BUILDING').sort((a, b) => b.seq - a.seq)[0];
    return r ? { ...structuredClone(r), arguments: structuredClone(this.args.get(r.reviewId) ?? []) } : null;
  }
  async insertBuilding(r: NewReview) {
    if (this.reviews.some((x) => x.issueId === r.issueId && x.seq === r.seq)) return false;
    this.reviews.push({
      reviewId: r.reviewId, issueId: r.issueId, seq: r.seq, status: 'BUILDING', fingerprint: r.fingerprint, proposer: r.proposer,
      applicableEdition: r.applicableEdition, citedEdition: r.citedEdition, riskInitial: r.riskInitial, createdAt: r.createdAt, closedAt: null,
    });
    return true;
  }
  async insertArguments(reviewId: string, a: Argument[]) {
    this.args.set(reviewId, structuredClone(a));
  }
  async setStatus(reviewId: string, from: ReviewStatus, to: ReviewStatus, closedAt?: number) {
    const r = this.reviews.find((x) => x.reviewId === reviewId);
    if (!r || r.status !== from) return false;
    r.status = to;
    if (closedAt !== undefined) r.closedAt = closedAt;
    return true;
  }
  async updateArgument(reviewId: string, arg: Argument, prevStatus: ArgStatus, prevSeq: number) {
    const list = this.args.get(reviewId) ?? [];
    const i = list.findIndex((a) => a.n === arg.n);
    const cur = list[i];
    if (!cur || cur.status !== prevStatus || (cur.answerSeq ?? 0) !== prevSeq) return false;
    list[i] = structuredClone(arg);
    return true;
  }
  async appendAudit(issueId: string, event: AuditEvent | StoredAuditEvent) {
    if (this.audit.some((a) => a.event.eventId === event.eventId)) return false;
    this.audit.push({ issueId, event });
    return true;
  }
  async appendNote(issueId: string, note: AuditNote) {
    return this.appendAudit(issueId, { ...note, n: 0, seq: 0 });
  }
  async resetHistory(issueId: string, issueKey: string): Promise<ResetCounts> {
    const ids = new Set(this.reviews.filter((r) => r.issueId === issueId).map((r) => r.reviewId));
    let args = 0;
    for (const id of ids) {
      args += this.args.get(id)?.length ?? 0;
      this.args.delete(id);
    }
    const reviews = this.reviews.length;
    this.reviews = this.reviews.filter((r) => r.issueId !== issueId);
    const audit = this.audit.length;
    this.audit = this.audit.filter((a) => a.issueId !== issueId);
    const precs = this.precs.length;
    this.precs = this.precs.filter((p) => !(p.issueKey === issueKey && this.settledPrecs.has(p)));
    return { reviews: reviews - this.reviews.length, arguments: args, audit: audit - this.audit.length, precedents: precs - this.precs.length };
  }
  async listAudit(issueId: string, limit: number) {
    return this.audit.filter((a) => a.issueId === issueId).map((a) => a.event).sort((x, y) => y.at - x.at).slice(0, limit);
  }
  async precedents(termsKey: string) {
    return this.precs.filter((p) => p.termsKey === termsKey);
  }
  async insertPrecedent(p: Precedent & { precedentId: string }, demo = false) {
    const row: Precedent = { issueKey: p.issueKey, termsKey: p.termsKey, clauseRef: p.clauseRef, category: p.category, outcome: p.outcome, decidedOn: p.decidedOn };
    this.precs.push(row);
    if (!demo) this.settledPrecs.add(row);
  }
}

