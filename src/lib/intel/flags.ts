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

// Separate, default-off release gates. Demo switches never authorize production.
export type ReleaseFlag='INTEL_PRODUCTION_REPORT_ENABLED'|'INTEL_PRODUCTION_ADMIN_WRITES'|'INTEL_PRODUCTION_SHADOW_WRITES'|'INTEL_PRODUCTION_ACADEMY_PROGRESS_ENABLED';
export function intelProductionMode(flag:ReleaseFlag,project?:string,env:NodeJS.ProcessEnv=process.env){
  const demoFlags=['INTEL_V2_SHADOW_WRITES','INTEL_V2_REPORT_ENABLED','INTEL_V2_ADMIN_WRITES','INTEL_V2_ACADEMY_ENABLED','INTEL_V2_ACADEMY_SYNC_ENABLED','INTEL_V2_INVITATIONS_ENABLED'];
  return project==='leadwise-services-rule'&&env.VERCEL==='1'&&env.VERCEL_ENV==='production'&&
    !env.FIRESTORE_EMULATOR_HOST&&!env.FIREBASE_AUTH_EMULATOR_HOST&&!env.INTEL_V2_EXPECTED_PROJECT_ID&&!env.NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT&&
    !demoFlags.some(f=>env[f]==='true')&&env.INTEL_PRODUCTION_RELEASE_APPROVED==='true'&&env.INTEL_PRODUCTION_RECONCILIATION_APPROVED==='true'&&env[flag]==='true';
}
