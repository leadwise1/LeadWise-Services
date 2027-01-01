import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { admin, adminDb, adminAuth } from '@/lib/firebase-admin';
import { authorizeIntel, intelFlag, intelReleaseFlag, intelProductionFlag, intelProspectiveCutover } from '@/lib/intel/authorization';
import { isEnrollmentKey, isReportingId, programLabel, outcomeTypes, incomeBands, safeProjection, type IntelEnrollment, type ReportRow } from '@/lib/intel/domain';
import { applyAdminAction, IntelConflict } from '@/lib/intel/repository';

import { productionInvitationRoute } from '@/lib/intel/production-invitation-connection';
export const runtime = 'nodejs';
const productionBridgeEnabled=()=>intelProductionFlag('INTEL_PRODUCTION_REPORT_ENABLED')&&productionInvitationRoute(admin.apps.length?admin.app().options.projectId||'':'');
const academyEnabled=()=>intelFlag('INTEL_V2_ACADEMY_ENABLED')||(productionBridgeEnabled()&&intelProductionFlag('INTEL_PRODUCTION_ACADEMY_PROGRESS_ENABLED'));
const invitationEnabled=()=>intelFlag('INTEL_V2_INVITATIONS_ENABLED')||productionBridgeEnabled();
const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control':'private, no-store' } });
const id = z.string().uuid();
const base = z.object({ enrollmentKey: id, clientActionId: id, expectedRevision: z.number().int().nonnegative() });
const evidenceType = z.enum(['learner_statement','employer_confirmation','credential','provider_record','staff_review','other']);
const evidenceRef = z.string().trim().min(1).max(500);
const note = base.extend({ kind: z.literal('note'), occurredOn:z.string().length(10),
  noteText:z.string().trim().min(1).max(4000),
  outcomeType:z.enum(outcomeTypes).optional(), evidenceType:evidenceType.optional(), evidenceRef:evidenceRef.optional() }).strict();
const verify = base.extend({ kind:z.literal('verify'), noteId:id, decision:z.enum(['verified','rejected','disputed']),
  evidenceType, evidenceRef, reason:z.string().trim().min(1).max(1000) }).strict();
const status = base.extend({ kind:z.literal('status'), evidence:z.object({
  dimension:z.enum(['request','invitation','enrollment','completion']), // notification updates only from the outbox, never this endpoint
  value:z.string().max(40), observedAt:z.string().max(40), evidenceRef,
  programScope:z.boolean().optional(), correctionReason:z.string().trim().max(1000).optional(),
}).strict() }).strict();
const actionSchema = z.discriminatedUnion('kind',[note, verify, status]);
const pageSize = 100;
const monthSchema = z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
const filterSchema = z.object({ month: monthSchema.optional(), income: z.enum(incomeBands).optional() }).strict();
type Filters = z.infer<typeof filterSchema>;
const lookupSchema = z.union([
  z.object({kind:z.literal('lookup'),enrollmentKey:id}).strict(),
  z.object({kind:z.literal('lookup'),email:z.string().trim().email().max(254),filters:filterSchema.optional(),cursor:id.optional()}).strict()
]);
function privateRow(doc: FirebaseFirestore.DocumentSnapshot) {
  const data = doc.data() as IntelEnrollment;
  return { enrollmentKey: doc.id, uid: data.uid, programKey: data.programKey, program: programLabel(data.programKey), baseline: data.baseline,
    statuses: data.statuses, outcome: data.outcome, revision: data.revision, requestedAt: data.requestedAt };
}
function filteredQuery(view: 'report'|'private', filters: Filters, uid?: string) {
  const report = view === 'report';
  let query: FirebaseFirestore.Query = adminDb!.collection(report ? 'intel_reporting_v2' : 'intel_enrollments');
  if (filters.month) query = query.where(report ? '_requestMonth' : 'requestMonth','==',filters.month);
  if (filters.income) query = query.where(report ? 'incomeBracket' : 'baseline.incomeBracket','==',filters.income);
  if (uid && !report) query = query.where('uid','==',uid);
  return query.orderBy(admin.firestore.FieldPath.documentId()).limit(pageSize + 1);
}
async function listPrivate(filters: Filters, cursor?: string, uid?: string) {
  let query = filteredQuery('private',filters,uid);
  if (cursor) query = query.startAfter(cursor);
  const snapshot = await query.get();
  const docs = snapshot.docs.slice(0,pageSize);
  return { rows: docs.map(privateRow), nextCursor: snapshot.docs.length > pageSize ? docs.at(-1)?.id ?? null : null };
}
async function resolveIdentity(uid: string) {
  // Resolve only by a canonical account UID or exact verified email. Never by a report ID or demographic match.
  if (!adminAuth || !uid || uid.includes('/')) return null;
  let user;
  try { user = await adminAuth.getUser(uid); } catch (e: any) { if(e.code==='auth/user-not-found') return null; throw e; }
  if (user.disabled || !user.emailVerified || !user.email) return null;
  const email = user.email.trim().toLowerCase();
  const account = await adminDb!.collection('learner_accounts').doc(uid).get();
  if (!account.exists || account.get('uid') !== uid || account.get('email') !== email) return null;
  let displayName = user.displayName || '';
  const legacyId = account.get('legacyParticipantId');
  if (typeof legacyId === 'string' && legacyId === email.replace(/[^a-z0-9]/g,'_')) {
    const intake = await adminDb!.collection('users').doc(legacyId).collection('profile').doc('intake').get();
    const row = intake.data();
    if (row?.consent === true && typeof row.email === 'string' && row.email.trim().toLowerCase() === email)
      displayName = [row.firstName,row.lastName].filter(v=>typeof v==='string').join(' ').trim() || displayName;
  }
  return { displayName: displayName.slice(0,160), email };
}


export async function GET(req: NextRequest) {
  if (!intelReleaseFlag('INTEL_V2_REPORT_ENABLED')) return reply({ error:'Intel v2 is disabled.' },404);
  const role = await authorizeIntel(req);
  if (role.status !== 200) return reply({ error:'Authorized administrator required.' },role.status);
  if (!adminDb) return reply({ error:'Report service unavailable.' },503);
  const view = req.nextUrl.searchParams.get('view') || 'report';
  const cursor = req.nextUrl.searchParams.get('cursor');
  try {
    if (view === 'report' || view === 'private') {
      if (cursor && !(view === 'report' ? isReportingId(cursor) : isEnrollmentKey(cursor))) return reply({error:'Invalid cursor.'},400);
      const filters = filterSchema.safeParse({
        ...(req.nextUrl.searchParams.has('month')?{month:req.nextUrl.searchParams.get('month')}:{}),
        ...(req.nextUrl.searchParams.has('income')?{income:req.nextUrl.searchParams.get('income')}:{}),
      });
      if (!filters.success) return reply({error:'Invalid report filters.'},400);
      if(view==='private') return reply({...await listPrivate(filters.data,cursor || undefined),canVerify:role.canVerify,canWrite:intelReleaseFlag('INTEL_V2_ADMIN_WRITES')});
      let query = filteredQuery('report',filters.data);
      if (cursor) query = query.startAfter(cursor);
      const snapshot = await query.get();
      const docs = snapshot.docs.slice(0,pageSize);
      const nextCursor = snapshot.docs.length > pageSize ? docs.at(-1)?.id ?? null : null;
      const rows = docs.map(doc => safeProjection(doc.data() as Partial<ReportRow>,doc.id)).filter(Boolean);
      return reply({ rows, nextCursor, cutoverAt:intelProspectiveCutover('INTEL_PRODUCTION_REPORT_ENABLED') });
    }
    if(view === 'history') {
      const key = req.nextUrl.searchParams.get('enrollmentKey');
      if (!isEnrollmentKey(key) || (cursor && !isEnrollmentKey(cursor))) return reply({error:'Invalid enrollment or cursor.'},400);
      const ref = adminDb.collection('intel_enrollments').doc(key);
      const record = await ref.get();
      if (!record.exists) return reply({error:'Enrollment not found.'},404);
      let query = ref.collection('impact_notes').orderBy(admin.firestore.FieldPath.documentId()).limit(pageSize + 1);
      if (cursor) query = query.startAfter(cursor);
      const snapshot = await query.get();
      const docs = snapshot.docs.slice(0,pageSize);
      const notes = docs.map(doc => doc.data()).sort((a,b) => String(b.occurredOn).localeCompare(String(a.occurredOn)) || String(b.recordedAt).localeCompare(String(a.recordedAt)));
      return reply({notes, record:privateRow(record), nextCursor:snapshot.docs.length > pageSize ? docs.at(-1)?.id ?? null : null, revision:record.get('revision'), canVerify:role.canVerify, canWrite:intelReleaseFlag('INTEL_V2_ADMIN_WRITES'), academyEnabled:academyEnabled(), invitationEnabled:invitationEnabled()});
    }
    return reply({error:'Unknown view.'},400);
  } catch { return reply({error:'Unable to load Intel records.'},503); }
}

export async function POST(req: NextRequest) {
  if (!intelReleaseFlag('INTEL_V2_REPORT_ENABLED')) return reply({error:'Intel writes are disabled.'},404);
  const role = await authorizeIntel(req);
  if (role.status !== 200) return reply({error:'Authorized administrator required.'},role.status);
  if (!adminDb) return reply({error:'Intel service unavailable.'},503);
  try {
    const body = await req.json();
    if (body?.kind === 'lookup') {
      const lookup = lookupSchema.safeParse(body);
      if (!lookup.success) return reply({error:'Invalid identity lookup.'},400);
      if ('enrollmentKey' in lookup.data) {
        const snap = await adminDb.collection('intel_enrollments').doc(lookup.data.enrollmentKey).get();
        if (!snap.exists) return reply({error:'Enrollment not found.'},404);
        return reply({identity: await resolveIdentity(snap.get('uid'))});
      }
      if (!adminAuth) return reply({error:'Identity service unavailable.'},503);
      let user;
      try { user = await adminAuth.getUserByEmail(lookup.data.email.trim().toLowerCase()); }
      catch(e: any){if(e.code==='auth/user-not-found')return reply({identity:null,rows:[],nextCursor:null,canVerify:role.canVerify,canWrite:intelReleaseFlag('INTEL_V2_ADMIN_WRITES')});throw e;}
      const identity = await resolveIdentity(user.uid);
      const results=identity?await listPrivate(lookup.data.filters || {},lookup.data.cursor,user.uid):{rows:[],nextCursor:null};
      return reply({...results,identity,canVerify:role.canVerify,canWrite:intelReleaseFlag('INTEL_V2_ADMIN_WRITES'),academyEnabled:academyEnabled(), invitationEnabled:invitationEnabled()});
    }
    if (!intelReleaseFlag('INTEL_V2_ADMIN_WRITES')) return reply({error:'Intel writes are disabled.'},404);
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) return reply({error:'Invalid action or evidence.'},400);
    if (parsed.data.kind !== 'note' && !role.canVerify) return reply({error:'Verifier access required.'},403);
    return reply(await applyAdminAction(adminDb, role, parsed.data));
  } catch (error) {
    if (error instanceof IntelConflict) return reply({error:'Record changed or action requires review; reload.'},409);
    return reply({error:'Action could not be saved; validate evidence and dates.'},400);
  }
}
