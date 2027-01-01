import type { NextRequest } from 'next/server';
import { admin, adminAuth } from '@/lib/firebase-admin';
import { intelMode, intelProductionMode, prospectiveCutover, type ReleaseFlag } from './flags';

export function intelFlag(flag: Parameters<typeof intelMode>[0]) {
  return admin.apps.length > 0 && intelMode(flag, admin.app().options.projectId);
}

export async function authorizeIntel(req: NextRequest) {
  if (!adminAuth) return { status: 503 } as const;
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return { status: 401 } as const;
  try {
    const user = await adminAuth.verifyIdToken(token, true);
    const email = (process.env.COMMUNITY_ADMIN_EMAIL || '').trim().toLowerCase();
    const owner = Boolean(email && user.email?.toLowerCase() === email);
    const signedIn = user.email_verified === true && user.firebase?.sign_in_provider === 'google.com';
    if (!signedIn || !(owner || user.intelAdmin === true)) return { status: 403 } as const;
    return { status: 200, uid: user.uid, canVerify: owner || user.intelVerifier === true } as const;
  } catch { return { status: 401 } as const; }
}

export function intelProductionFlag(flag:ReleaseFlag) {
  return admin.apps.length>0&&intelProductionMode(flag,admin.app().options.projectId);
}
export function intelReleaseFlag(flag:'INTEL_V2_REPORT_ENABLED'|'INTEL_V2_ADMIN_WRITES'|'INTEL_V2_SHADOW_WRITES'){
  const live={'INTEL_V2_REPORT_ENABLED':'INTEL_PRODUCTION_REPORT_ENABLED','INTEL_V2_ADMIN_WRITES':'INTEL_PRODUCTION_ADMIN_WRITES','INTEL_V2_SHADOW_WRITES':'INTEL_PRODUCTION_SHADOW_WRITES'} as const;
  return intelFlag(flag)||intelProductionFlag(live[flag]);
}

// Return the active server-side cutoff only after the corresponding release gate passes.
export function intelProspectiveCutover(flag:ReleaseFlag){
  return intelProductionFlag(flag)?prospectiveCutover():null;
}
