// Server-side caller; production route and operations are independently gated.
import { productionBridgeFederation } from '../../../integrations/leadwise-academy/functions/src/production-identity';
import { callProductionBridge,type Operation } from '../../../integrations/leadwise-academy/functions/src/production-bridge';
export async function callMappedAcademy(project:string,operation:Operation,payload:unknown,getWorkloadToken:()=>Promise<string>,transport:typeof fetch=fetch,env:NodeJS.ProcessEnv=process.env){
  const config=productionBridgeFederation(project,env);
  if(operation==='dispatch'&&env.INTEL_ACADEMY_LIVE_INVITATIONS_ENABLED!=='true')throw new Error('Invitation dispatch disabled');
  if(operation==='history'&&env.INTEL_ACADEMY_LIVE_HISTORY_ENABLED!=='true')throw new Error('History review disabled');
  if(operation==='progress'&&env.INTEL_ACADEMY_LIVE_PROGRESS_ENABLED!=='true')throw new Error('Learning evidence disabled');
  return callProductionBridge(operation,payload,config,getWorkloadToken,transport);
}
