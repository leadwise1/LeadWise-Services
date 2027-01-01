// Candidate implementation intentionally restricted to a demo-project emulator.
export function intelMode(flag: 'INTEL_V2_SHADOW_WRITES' | 'INTEL_V2_REPORT_ENABLED' | 'INTEL_V2_ADMIN_WRITES' | 'INTEL_V2_ACADEMY_ENABLED' | 'INTEL_V2_ACADEMY_SYNC_ENABLED' | 'INTEL_V2_INVITATIONS_ENABLED', appProject?: string, env: NodeJS.ProcessEnv = process.env) {
  const host = env.FIRESTORE_EMULATOR_HOST;
  const project = env.INTEL_V2_EXPECTED_PROJECT_ID;
  return env[flag] === 'true'
    && typeof host === 'string' && /^(?:127\.0\.0\.1|localhost):\d+$/.test(host)
    && /^(?:127\.0\.0\.1|localhost):\d+$/.test(env.FIREBASE_AUTH_EMULATOR_HOST || '')
    && typeof project === 'string' && /^demo-[a-z0-9-]+$/.test(project)
    && appProject === project;
}

// An explicit prospective cutover is distinct from approving a historical migration.
// The boundary is chosen at activation time, never inferred from a calendar year.
export function prospectiveCutover(env:NodeJS.ProcessEnv=process.env,now=Date.now()):string|null {
  if(env.INTEL_PRODUCTION_SCOPE!=='prospective' || env.INTEL_PRODUCTION_PROSPECTIVE_APPROVED!=='true' ||
    env.INTEL_PRODUCTION_RECONCILIATION_APPROVED==='true')return null;
  const at=env.INTEL_PRODUCTION_CUTOVER_AT;
  if(!at || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at))return null;
  const timestamp=Date.parse(at);
  return Number.isFinite(timestamp)&&new Date(timestamp).toISOString()===at&&timestamp<=now?at:null;
}
export function approvedReleaseScope(env:NodeJS.ProcessEnv=process.env,now=Date.now()){
  if(env.INTEL_PRODUCTION_SCOPE==='prospective')return Boolean(prospectiveCutover(env,now));
  return !env.INTEL_PRODUCTION_SCOPE && !env.INTEL_PRODUCTION_PROSPECTIVE_APPROVED &&
    !env.INTEL_PRODUCTION_CUTOVER_AT && env.INTEL_PRODUCTION_RECONCILIATION_APPROVED==='true';
}
export function includeEnrollmentAttempt(cutover:string|null,input:{now:string;historical:boolean;existingEnrollment:boolean;existingOutbox:boolean}){
  if(input.existingEnrollment)return false;
  if(!cutover)return true; // unchanged isolated demo / approved reconciled mode
  return !input.historical&&!input.existingOutbox&&Date.parse(input.now)>=Date.parse(cutover);
}

// Separate, default-off release gates. Demo switches never authorize production.
export type ReleaseFlag='INTEL_PRODUCTION_REPORT_ENABLED'|'INTEL_PRODUCTION_ADMIN_WRITES'|'INTEL_PRODUCTION_SHADOW_WRITES'|'INTEL_PRODUCTION_ACADEMY_PROGRESS_ENABLED';
export function intelProductionMode(flag:ReleaseFlag,project?:string,env:NodeJS.ProcessEnv=process.env){
  const demoFlags=['INTEL_V2_SHADOW_WRITES','INTEL_V2_REPORT_ENABLED','INTEL_V2_ADMIN_WRITES','INTEL_V2_ACADEMY_ENABLED','INTEL_V2_ACADEMY_SYNC_ENABLED','INTEL_V2_INVITATIONS_ENABLED'];
  return project==='leadwise-services-rule'&&env.VERCEL==='1'&&env.VERCEL_ENV==='production'&&
    !env.FIRESTORE_EMULATOR_HOST&&!env.FIREBASE_AUTH_EMULATOR_HOST&&!env.INTEL_V2_EXPECTED_PROJECT_ID&&!env.NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT&&
    !demoFlags.some(f=>env[f]==='true')&&env.INTEL_PRODUCTION_RELEASE_APPROVED==='true'&&approvedReleaseScope(env)&&env[flag]==='true';
}
