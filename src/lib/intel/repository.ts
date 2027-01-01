import type * as firestore from 'firebase-admin/firestore';
import { createHash } from 'node:crypto';
import { changeStatus, createEnrollment, dateOnly, type IntelEnrollment, type StatusEvidence,
  isEnrollmentKey, isNoteId, newEnrollmentKey, newReportingId, privateSourceKey, projectEnrollment,
  type Baseline, type Impact, type ReportRow, outcomeTypes } from './domain';

type Db = firestore.Firestore;
type Tx = firestore.Transaction;
export type NewAttempt = {
  source: string; uid: string; programKey: string; baseline: Record<string, unknown>; requestedAt: string | null;
  now: string; requestKind: 'new' | 'legacy_claim'; rawLegacyStatus?: unknown;
  notificationEventId?: string;
};

// Separate read/prepare stage: the caller MUST invoke this before any writes in its transaction.
export async function prepareEnrollment(db: Db, tx: Tx, input: NewAttempt) {
  const sourceKey = privateSourceKey(input.source);
  const mapping = db.collection('intel_enrollment_sources').doc(sourceKey);
  const previous = await tx.get(mapping);
  if (previous.exists) {
    const key = previous.get('enrollmentKey');
    if (!isEnrollmentKey(key) || previous.get('source') !== input.source) throw new Error('Invalid existing source mapping');
    const existing = await tx.get(db.collection('intel_enrollments').doc(key));
    const saved = existing.data() as IntelEnrollment | undefined;
    if (!saved || saved.attemptSourceKey !== sourceKey || saved.uid !== input.uid || saved.programKey !== input.programKey)
      throw new Error('Source mapping requires review');
    return { record: saved, write: () => {}, created: false };
  }
  for (let i = 0; i < 8; i++) {
    const enrollmentKey = newEnrollmentKey();
    const reportingId = newReportingId();
    if (reportingId.slice(4) === enrollmentKey) continue;
    const canonical = db.collection('intel_enrollments').doc(enrollmentKey);
    const reservation = db.collection('intel_reporting_ids').doc(reportingId);
    const report = db.collection('intel_reporting_v2').doc(reportingId);
    const [c,r,p] = await Promise.all([tx.get(canonical), tx.get(reservation), tx.get(report)]);
    if (c.exists || r.exists || p.exists) continue;
    const record = createEnrollment({ ...input, enrollmentKey, reportingId, attemptSourceKey: sourceKey });
    return { record, created: true, write: () => {
      tx.create(reservation, { enrollmentKey, createdAt: input.now });
      tx.create(canonical, { ...record, notificationEventId: input.notificationEventId ?? null });
      tx.create(mapping, { source: input.source, enrollmentKey, createdAt: input.now });
      tx.create(report, { ...projectEnrollment(record), _requestMonth: record.requestMonth });
    } };
  }
  throw new Error('Unable to reserve independent enrollment identity');
}

type Role = { uid: string; canVerify: boolean };
type BaseAction = { clientActionId: string; expectedRevision: number; enrollmentKey: string };
export type AdminAction =
  | (BaseAction & { kind: 'note'; occurredOn: string; noteText: string; outcomeType?: typeof outcomeTypes[number]; evidenceRef?: string; evidenceType?: string })
  | (BaseAction & { kind: 'verify'; noteId: string; decision: 'verified' | 'rejected' | 'disputed'; evidenceType: string; evidenceRef: string; reason: string })
  | (BaseAction & { kind: 'status'; evidence: Omit<StatusEvidence, 'evidenceType'> });
type StoredNote = {
  noteId: string; occurredOn: string; recordedAt: string; authorUid: string; noteText: string;
  kind: 'note' | 'verification'; outcomeType: Impact['type'] | null; verificationStatus: Impact['verificationStatus'];
  evidenceType: string | null; evidenceRef: string | null; supersedesNoteId: string | null;
};
export class IntelConflict extends Error {}

export async function applyAdminAction(db: Db, role: Role, action: AdminAction, now = new Date().toISOString()) {
  if (action.kind === 'note' && (!action.noteText?.trim() || action.noteText.length > 4000 ||
      (action.outcomeType && !outcomeTypes.includes(action.outcomeType)) ||
      (action.evidenceRef && action.evidenceRef.length > 500))) throw new Error('Invalid note');
  if (action.kind === 'verify' && (!['verified','rejected','disputed'].includes(action.decision) ||
      !action.evidenceType?.trim() || !action.evidenceRef?.trim() || action.evidenceRef.length > 500 ||
      !action.reason?.trim() || action.reason.length > 1000)) throw new Error('Invalid verification evidence');
  if (!role.uid || !isEnrollmentKey(action.enrollmentKey) || !isNoteId(action.clientActionId)) throw new Error('Invalid action identity');
  // An idempotency token is scoped to the actor + enrollment + action ID; private and never exported.
  const eventKey = privateSourceKey(role.uid + ':' + action.clientActionId);
  const ref = db.collection('intel_enrollments').doc(action.enrollmentKey);
  const event = ref.collection('status_events').doc(eventKey);
  return db.runTransaction(async tx => {
    const [doc, oldEvent] = await Promise.all([tx.get(ref),tx.get(event)]);
    const record = doc.data() as IntelEnrollment | undefined;
    if (!record) throw new IntelConflict('Enrollment not found');
    const fingerprint = createHash('sha256').update(JSON.stringify(action)).digest('hex');
    if (oldEvent.exists) {
      if (oldEvent.get('fingerprint') !== fingerprint) throw new IntelConflict('Action identifier reused');
      return { revision: Number(oldEvent.get('revision')), replayed: true };
    }
    if (record.revision !== action.expectedRevision) throw new IntelConflict('Record changed; refresh before saving');
    const reportRef = db.collection('intel_reporting_v2').doc(record.reportingId);
    const reservedRef = db.collection('intel_reporting_ids').doc(record.reportingId);
    const [report, reserved] = await Promise.all([tx.get(reportRef),tx.get(reservedRef)]);
    if (!report.exists || !reserved.exists || reserved.get('enrollmentKey') !== record.enrollmentKey)
      throw new IntelConflict('Reporting reservation requires review');
    let next: IntelEnrollment = { ...record, revision: record.revision + 1 };
    let note: StoredNote | null = null;
    if (action.kind === 'status') {
      if (!role.canVerify) throw new Error('Verifier access required');
      if (Date.parse(action.evidence.observedAt) > Date.parse(now)) throw new Error('Future evidence date');
      next = changeStatus(record, { ...action.evidence, evidenceType: 'manual_verified' });
    } else if (action.kind === 'note') {
      const date = dateOnly(action.occurredOn);
      if (!date || date > now.slice(0,10)) throw new Error('Invalid impact date');
      note = { noteId: newEnrollmentKey(), kind: 'note', occurredOn: date, recordedAt: now, authorUid: role.uid,
        noteText: action.noteText, outcomeType: action.outcomeType ?? null,
        verificationStatus: action.outcomeType ? 'self_reported' : 'pending_review',
        evidenceType: action.evidenceType ?? null, evidenceRef: action.evidenceRef ?? null, supersedesNoteId: null };
      if (action.outcomeType) {
        // Do not overwrite a verified outcome from an unverified new note. It remains in the private history.
        if (record.outcome.verificationStatus !== 'verified' && (!record.currentOutcomeOccurredOn || date >= record.currentOutcomeOccurredOn)) {
          next = { ...next, outcome: { type: action.outcomeType, verificationStatus: 'self_reported' }, currentOutcomeNoteId: note.noteId, currentOutcomeOccurredOn: date };
        }
      }
    } else {
      if (!role.canVerify || !isNoteId(action.noteId)) throw new Error('Verifier access required');
      const target = await tx.get(ref.collection('impact_notes').doc(action.noteId));
      const original = target.data() as StoredNote | undefined;
      if (!original || original.kind !== 'note' || !original.outcomeType) throw new IntelConflict('Outcome note not found');
      note = { noteId: newEnrollmentKey(), kind: 'verification', occurredOn: original.occurredOn, recordedAt: now, authorUid: role.uid,
        noteText: action.reason, outcomeType: original.outcomeType, verificationStatus: action.decision,
        evidenceType: action.evidenceType, evidenceRef: action.evidenceRef, supersedesNoteId: original.noteId };
      if (record.currentOutcomeNoteId === original.noteId ||
          (action.decision === 'verified' && (!record.currentOutcomeOccurredOn || original.occurredOn > record.currentOutcomeOccurredOn)))
        next = { ...next, outcome: { type: original.outcomeType, verificationStatus: action.decision }, currentOutcomeNoteId: original.noteId, currentOutcomeOccurredOn: original.occurredOn };
    }
    // Only new Intel documents are touched. Canonical identity, baseline and old datasets stay immutable.
    if (note) tx.create(ref.collection('impact_notes').doc(note.noteId), note);
    tx.update(ref, {
      revision: next.revision, statuses: next.statuses, statusObservedAt: next.statusObservedAt,
      outcome: next.outcome, currentOutcomeNoteId: next.currentOutcomeNoteId, currentOutcomeOccurredOn: next.currentOutcomeOccurredOn,
    });
    tx.set(reportRef, { ...projectEnrollment(next), _requestMonth: next.requestMonth ?? next.requestedAt?.slice(0,7) ?? null });
    tx.create(event, { kind: action.kind, fingerprint, actorUid: role.uid, recordedAt: now, revision: next.revision,
      oldStatus: action.kind === 'status' ? record.statuses[action.evidence.dimension] : null,
      evidence: action.kind === 'status' ? action.evidence : null, noteId: note?.noteId ?? null });
    return { revision: next.revision, replayed: false };
  });
}
