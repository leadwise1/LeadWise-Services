// Enrollment facts and report projection. Server-only use; no client SDK or provider calls.
import { randomUUID, createHash } from 'node:crypto';
import { COURSES } from '@/lib/course-catalog';

export const incomeBands = ['0-25k', '25-50k', '50-75k', '75k+', 'unknown'] as const;
export const baselineEmployment = ['unemployed', 'part-time', 'full-time', 'student', 'employed', 'self-employed', 'unknown'] as const;
export const outcomeTypes = ['not_assessed', 'still_seeking', 'hired', 'retained', 'promoted', 'self_employed', 'not_seeking', 'unknown'] as const;
export const verificationStates = ['not_assessed', 'self_reported', 'pending_review', 'verified', 'rejected', 'disputed'] as const;
export const statusValues = {
  request: ['requested', 'cancelled', 'unknown'],
  notification: ['not_queued', 'pending', 'sent', 'failed', 'unknown'],
  invitation: ['not_requested', 'pending', 'created', 'sent', 'accepted', 'expired', 'failed', 'revoked', 'unknown'],
  enrollment: ['requested', 'confirmed', 'declined', 'withdrawn', 'unknown'],
  completion: ['not_started', 'in_progress', 'completed', 'withdrawn', 'unknown'],
} as const;
type Income = typeof incomeBands[number];
type Employment = typeof baselineEmployment[number];
type Outcome = typeof outcomeTypes[number];
type Verification = typeof verificationStates[number];
export type Dimension = keyof typeof statusValues;
export type Statuses = { [K in Dimension]: typeof statusValues[K][number] };
export type Baseline = { zipCode: string; incomeBracket: Income; employmentStatus: Employment };
export type Impact = { type: Outcome; verificationStatus: Verification };
export type IntelEnrollment = {
  schemaVersion: 2; enrollmentKey: string; reportingId: string;
  uid: string; programKey: string; attemptSourceKey: string;
  baseline: Baseline; requestedAt: string | null; requestMonth: string | null; createdAt: string;
  statuses: Statuses; statusObservedAt: Partial<Record<Dimension, string>>;
  outcome: Impact; currentOutcomeNoteId: string | null; currentOutcomeOccurredOn: string | null;
  revision: number; legacyStatus: string | null;
};
export type ReportRow = {
  enrollmentId: string; zipCode: string; incomeBracket: Income;
  baselineEmploymentStatus: Employment; program: string; learningStatus: string;
  employmentOutcome: Impact;
};

function member<T extends string>(choices: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && choices.includes(value as T) ? value as T : fallback;
}
export function normalizeBaseline(raw: Record<string, unknown>): Baseline {
  const zip = typeof raw.zipCode === 'string' ? raw.zipCode.trim() : '';
  const employment = typeof raw.employmentStatus === 'string' ? raw.employmentStatus.trim().toLowerCase().replace(/\s+/g, '-') : '';
  return {
    zipCode: /^\d{5}$/.test(zip) ? zip : 'unknown',
    incomeBracket: member(incomeBands, raw.householdIncome ?? raw.incomeBracket, 'unknown'),
    employmentStatus: member(baselineEmployment, employment, 'unknown'),
  };
}
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
export const isReportingId = (v: unknown): v is string => typeof v === 'string' && new RegExp('^enr_' + uuid + '$').test(v);
export const isEnrollmentKey = (v: unknown): v is string => typeof v === 'string' && new RegExp('^' + uuid + '$').test(v);
export const isNoteId = isEnrollmentKey;
export const newReportingId = () => 'enr_' + randomUUID();
export const newEnrollmentKey = () => randomUUID();
// Used exclusively for private idempotency and source maps. Never put a source key in an LMI row.
export function privateSourceKey(source: string) {
  if (!source || source.length > 1000) throw new Error('Invalid source reference');
  return createHash('sha256').update('intel-v2:' + source).digest('hex');
}
export const programLabel = (key: unknown) => COURSES.find(course => course.id === key)?.title || 'Unknown program';
export function dateOnly(date: unknown): string | null {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(date + 'T00:00:00.000Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === date ? date : null;
}
export function isoTime(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value) || !dateOnly(value.slice(0,10))) return null;
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
export function createEnrollment(input: {
  enrollmentKey: string; reportingId: string; uid: string; programKey: string; attemptSourceKey: string;
  baseline: Record<string, unknown>; requestedAt: string | null; now: string;
  requestKind: 'new' | 'legacy_claim'; rawLegacyStatus?: unknown; notificationEventId?: string;
}): IntelEnrollment {
  if (!isEnrollmentKey(input.enrollmentKey) || !isReportingId(input.reportingId) || input.reportingId.slice(4) === input.enrollmentKey)
    throw new Error('Invalid independent identifiers');
  if (!input.uid || !COURSES.some(c => c.id === input.programKey)) throw new Error('Unknown enrollment identity or program');
  return {
    schemaVersion: 2, enrollmentKey: input.enrollmentKey, reportingId: input.reportingId,
    uid: input.uid, programKey: input.programKey, attemptSourceKey: input.attemptSourceKey,
    baseline: normalizeBaseline(input.baseline), requestedAt: isoTime(input.requestedAt),
    requestMonth: isoTime(input.requestedAt)?.slice(0,7) ?? null, createdAt: input.now,
    statuses: {
      request: input.requestKind === 'new' ? 'requested' : 'unknown',
      notification: typeof input.notificationEventId === 'string' ? 'pending' : 'unknown',
      invitation: input.requestKind === 'new' ? 'not_requested' : 'unknown',
      enrollment: input.requestKind === 'new' ? 'requested' : 'unknown',
      completion: input.requestKind === 'new' ? 'not_started' : 'unknown',
    },
    statusObservedAt: {}, outcome: { type: 'not_assessed', verificationStatus: 'not_assessed' },
    currentOutcomeNoteId: null, currentOutcomeOccurredOn: null, revision: 0,
    legacyStatus: typeof input.rawLegacyStatus === 'string' ? input.rawLegacyStatus.slice(0,80) : null,
  };
}
export function learningStatus(statuses: Statuses): string {
  if (statuses.enrollment === 'withdrawn') return 'withdrawn';
  if (statuses.enrollment !== 'confirmed') return 'not_confirmed';
  return { completed: 'completed', in_progress: 'in_progress', not_started: 'enrolled_not_started', unknown: 'unknown', withdrawn: 'withdrawn' }[statuses.completion] || 'unknown';
}
function safeOutcome(raw: Impact): Impact {
  const type = member(outcomeTypes, raw?.type, 'not_assessed');
  const verificationStatus = member(verificationStates, raw?.verificationStatus, 'not_assessed');
  // Do not present a rejected or disputed claim as an employment achievement.
  if (['rejected','disputed','not_assessed'].includes(verificationStatus)) return { type: 'not_assessed', verificationStatus };
  return { type, verificationStatus };
}
export function projectEnrollment(record: IntelEnrollment): ReportRow {
  if (!isReportingId(record.reportingId)) throw new Error('Invalid reporting identity');
  const base = normalizeBaseline(record.baseline);
  return {
    enrollmentId: record.reportingId, zipCode: base.zipCode, incomeBracket: base.incomeBracket,
    baselineEmploymentStatus: base.employmentStatus, program: programLabel(record.programKey),
    learningStatus: learningStatus(record.statuses), employmentOutcome: safeOutcome(record.outcome),
  };
}
// Re-allowlist and normalize on read, even if an administrator accidentally pollutes a projection.
export function safeProjection(raw: Partial<ReportRow>, key: string): ReportRow | null {
  if (!isReportingId(key) || raw.enrollmentId !== key) return null;
  const base = normalizeBaseline({ zipCode: raw.zipCode, householdIncome: raw.incomeBracket, employmentStatus: raw.baselineEmploymentStatus });
  return {
    enrollmentId: key, zipCode: base.zipCode, incomeBracket: base.incomeBracket,
    baselineEmploymentStatus: base.employmentStatus,
    program: COURSES.some(c => c.title === raw.program) ? raw.program! : 'Unknown program',
    learningStatus: member(['not_confirmed','enrolled_not_started','in_progress','completed','withdrawn','unknown'],raw.learningStatus,'unknown'),
    employmentOutcome: safeOutcome(raw.employmentOutcome ?? { type: 'not_assessed', verificationStatus: 'not_assessed' }),
  };
}
export type StatusEvidence = { dimension: Dimension; value: string; observedAt: string; evidenceType: 'manual_verified' | 'provider_verified' | 'outbox_receipt' | 'request'; evidenceRef: string; programScope?: boolean; correctionReason?: string };
export function changeStatus(record: IntelEnrollment, evidence: StatusEvidence): IntelEnrollment {
  const allowed = statusValues[evidence.dimension];
  if (!allowed || !(allowed as readonly string[]).includes(evidence.value)) throw new Error('Invalid status');
  const observed = isoTime(evidence.observedAt);
  if (!observed || !evidence.evidenceRef.trim() || evidence.evidenceRef.length > 500) throw new Error('Evidence and date required');
  if (record.statusObservedAt[evidence.dimension] && record.statusObservedAt[evidence.dimension]! >= observed) throw new Error('Stale status evidence');
  const authoritative = evidence.evidenceType === 'manual_verified' || evidence.evidenceType === 'provider_verified';
  if (evidence.dimension === 'notification' && evidence.evidenceType !== 'outbox_receipt') throw new Error('Notification requires outbox receipt');
  if (['invitation','enrollment','completion'].includes(evidence.dimension) && !authoritative) throw new Error('Provider or verified staff evidence required');
  if (evidence.dimension === 'request' && !['request','manual_verified'].includes(evidence.evidenceType)) throw new Error('Request evidence required');
  if (evidence.dimension === 'completion' && (record.statuses.enrollment !== 'confirmed' || !evidence.programScope)) throw new Error('Program-level confirmed evidence required');
  if ((evidence.dimension === 'completion' && record.statuses.completion === 'completed' && evidence.value !== 'completed') ||
      (evidence.dimension === 'enrollment' && record.statuses.enrollment === 'confirmed' && !['confirmed','withdrawn'].includes(evidence.value))) {
    if (evidence.evidenceType !== 'manual_verified' || !evidence.correctionReason?.trim()) throw new Error('Explicit verified correction required');
  }
  return { ...record, revision: record.revision + 1, statuses: { ...record.statuses, [evidence.dimension]: evidence.value }, statusObservedAt: { ...record.statusObservedAt, [evidence.dimension]: observed } } as IntelEnrollment;
}
