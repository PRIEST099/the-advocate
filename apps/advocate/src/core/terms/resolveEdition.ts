// Which edition was in force when the customer agreed. Reads no timestamps and never eventOn.
import { isISODate } from '../dates';
import type {
  Edition,
  EditionResolution,
  ResolveEditionError,
  ResolveEditionInput,
  Result,
  TermsIndex,
  Warning,
} from '../types';

/** Greatest effectiveFrom <= agreedOn; on a tie, the edition first issued in the later page version. */
function inForceOn(index: TermsIndex, agreedOn: string): Edition | undefined {
  let best: Edition | undefined;
  for (const e of index.editions) {
    if (e.effectiveFrom > agreedOn) continue;
    if (
      !best ||
      e.effectiveFrom > best.effectiveFrom ||
      (e.effectiveFrom === best.effectiveFrom && e.issuedVersion > best.issuedVersion)
    ) {
      best = e;
    }
  }
  return best;
}

/**
 * Schedule ID wins if it exists (warning SCHEDULE_MISMATCH if dates disagree); an unknown schedule ID is UNKNOWN_EDITION.
 * Otherwise the greatest effectiveFrom <= agreedOn; none is NO_EDITION_IN_FORCE.
 * A blank scheduleEditionId counts as absent. Throws RangeError for an invalid agreedOn (callers validate facts first).
 */
export function resolveEdition(
  index: TermsIndex,
  input: ResolveEditionInput,
): Result<EditionResolution, ResolveEditionError> {
  const { agreedOn } = input;
  if (!isISODate(agreedOn)) throw new RangeError(`resolveEdition: agreedOn "${agreedOn}" is not a valid ISO date`);
  const byDate = inForceOn(index, agreedOn);
  const scheduleId = input.scheduleEditionId?.trim();

  if (scheduleId) {
    const scheduled = index.editions.find((e) => e.editionId === scheduleId);
    if (!scheduled) return { ok: false, error: 'UNKNOWN_EDITION' };
    const warnings: Warning[] = [];
    if (!byDate) {
      warnings.push({
        code: 'SCHEDULE_MISMATCH',
        detail: `The schedule names ${scheduled.editionId}, but no edition was in force on ${agreedOn}.`,
      });
    } else if (byDate.editionId !== scheduled.editionId) {
      warnings.push({
        code: 'SCHEDULE_MISMATCH',
        detail: `The schedule names ${scheduled.editionId}, but ${byDate.editionId} was in force on ${agreedOn}.`,
      });
    }
    return { ok: true, value: { edition: scheduled, basis: 'SCHEDULE', warnings } };
  }

  if (!byDate) return { ok: false, error: 'NO_EDITION_IN_FORCE' };
  return { ok: true, value: { edition: byDate, basis: 'AGREED_ON', warnings: [] } };
}
