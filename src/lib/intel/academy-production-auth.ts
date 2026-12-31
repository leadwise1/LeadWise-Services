// Not connected to invitation routes. Invoke only during a separately approved identity probe.
import { federationConfig,runIdentityProbe } from '../../../integrations/leadwise-academy/functions/src/production-identity';
export async function verifyAcademyServiceIdentity(
  project:string,
  getWorkloadToken:()=>Promise<string>,
  transport:typeof fetch=fetch,
  env:NodeJS.ProcessEnv=process.env
){
  const config=federationConfig(project,env);
  // Caller must obtain this from the trusted server-side Vercel OIDC SDK, never a browser.
  return runIdentityProbe(config,await getWorkloadToken(),transport);
}
