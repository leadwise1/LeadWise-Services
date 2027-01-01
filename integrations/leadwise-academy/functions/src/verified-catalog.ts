// Exact organization/credential identifiers from the six-row Dec 27 export
// validation run on Sarah's Mac. They are historical catalog evidence, not an
// activation flag, a verified contract allocation, or proof of provider access.
import type { CatalogBinding } from './coursera-contract';
export const organizationId='PHXqt_bBMgu9thbuJnsLvQ';
export type VerifiedProgram=Readonly<CatalogBinding&{name:string;contentName:string;curriculumCount:number;collectionId?:string;previousServicesCard:boolean}>;
export const verifiedPrograms:readonly VerifiedProgram[]=Object.freeze([
 {courseKey:'google-cybersecurity-cert',name:'Google Cybersecurity Professional Certificate',programId:'x0GyDygkSuaBsg8oJJrmig',contentId:'x0GyDygkSuaBsg8oJJrmig~WgVyh',contentType:'LearningPath',contentName:'Cybersecurity Analyst Professional Certificate Course',curriculumCount:9,previousServicesCard:true},
 {courseKey:'data-analytics',name:'Google Data Analytics Professional Certificate',programId:'j2J67-hRQd6ieu_oUZHetA',contentId:'j2J67-hRQd6ieu_oUZHetA~LPv0p',contentType:'LearningPath',contentName:'Google Data Analytics Professional Certificate',curriculumCount:9,previousServicesCard:true},
 {courseKey:'google-ai-cert',name:'Google AI Professional Certificate',programId:'hP0sRsZ0RSi9LEbGdCUo-w',contentId:'hP0sRsZ0RSi9LEbGdCUo-w~nuWs7',contentType:'LearningPath',contentName:'Google AI Professional Certificate',curriculumCount:8,previousServicesCard:true},
 {courseKey:'google-prompting-essentials',name:'Google Prompting Essentials Specialization',programId:'GU0MYtWnQaaNDGLVpzGm6Q',contentId:'GU0MYtWnQaaNDGLVpzGm6Q~l8D0s',contentType:'LearningPath',contentName:'Google Prompting Essentials Specialization',curriculumCount:4,previousServicesCard:true},
 {courseKey:'google-ai-essentials',name:'Google AI Essentials Specialization',programId:'F-qEuFBMTDOqhLhQTAwzew',contentId:'F-qEuFBMTDOqhLhQTAwzew~moA2g',contentType:'LearningPath',contentName:'Google AI Essentials Specialization Certification',curriculumCount:5,previousServicesCard:false},
 {courseKey:'google-project-management',name:'Google Project Management Professional Certificate',programId:'kzAQ997lTyKwEPfe5e8iLA',contentId:'fq9UWMbTEeqpthJ2RmWGow',contentType:'Specialization',contentName:'Google Project Management',curriculumCount:7,collectionId:'kzAQ997lTyKwEPfe5e8iLA~KPrJZ',previousServicesCard:false}
].map(row=>Object.freeze({...row,organizationId}) as VerifiedProgram));
export function verifiedProgram(key:unknown){
  const match=verifiedPrograms.find(p=>p.courseKey===key);
  if(!match)throw new Error('Program not in reviewed allowlist');
  return match;
}

// A default allocation is explicit, never inferred from a missing contract ID.
// Named contract strings retain compatibility with existing approval digests.
export type Allocation = string | Readonly<{mode:'program-default'}>;
export type Allocations = Readonly<Record<string,Allocation>>;
export type AdditionalMapping = Readonly<Omit<CatalogBinding,'contractId'>>;
// Owner confirmed one shared agreement for the initial six programs. This is
// a review candidate, not a live seat guarantee or an activation switch.
export const initialSingleContractAllocations:Allocations=Object.freeze(Object.fromEntries(
  verifiedPrograms.map(p=>[p.courseKey,Object.freeze({mode:'program-default' as const})])
));
export function configuredPrograms(additional:readonly AdditionalMapping[]=[]):readonly AdditionalMapping[]{
  const keys=new Set(verifiedPrograms.map(p=>p.courseKey));
  const targets=new Set(verifiedPrograms.map(p=>JSON.stringify([p.programId,p.contentType,p.contentId])));
  const segment=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
  if(!Array.isArray(additional))throw new Error('Invalid additional mappings');
  const extra=additional.map(p=>{
    if(!p||Object.keys(p).sort().join(',')!=='contentId,contentType,courseKey,organizationId,programId'||
      p.organizationId!==organizationId||!segment(p.courseKey)||!segment(p.programId)||
      typeof p.contentId!=='string'||!/^[A-Za-z0-9_-]{1,160}(?:~[A-Za-z0-9_-]{1,160})?$/.test(p.contentId)||
      !['Specialization','LearningPath'].includes(p.contentType)||
      (p.contentType==='LearningPath'&&!p.contentId.startsWith(p.programId+'~')))throw new Error('Invalid additional mapping');
    const target=JSON.stringify([p.programId,p.contentType,p.contentId]);
    if(keys.has(p.courseKey)||targets.has(target))throw new Error('Duplicate mapping requires review');
    keys.add(p.courseKey);targets.add(target);
    return Object.freeze({...p});
  });
  return [...verifiedPrograms,...extra];
}
export function approvedBinding(key:unknown,allocations:Allocations,additional:readonly AdditionalMapping[]=[]):CatalogBinding{
  const p=configuredPrograms(additional).find(row=>row.courseKey===key);
  if(!p)throw new Error('Program not in reviewed allowlist');
  const allocation=Object.prototype.hasOwnProperty.call(allocations,p.courseKey)?allocations[p.courseKey]:undefined;
  const target={courseKey:p.courseKey,organizationId:p.organizationId,programId:p.programId,contentId:p.contentId,contentType:p.contentType};
  if(typeof allocation==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(allocation))return {...target,contractId:allocation};
  if(allocation&&typeof allocation==='object'&&Object.keys(allocation).join(',')==='mode'&&allocation.mode==='program-default')return target;
  throw new Error('Contract allocation requires review');
}

// Both services must use the same reviewed server-owned configuration. This
// explicit flag is separate from enabling the bridge or invitation dispatch.
export function reviewedRuntimeMappings(env:NodeJS.ProcessEnv){
  if(env.INTEL_ACADEMY_REVIEWED_SINGLE_CONTRACT!=='true')throw new Error('Allocation review required');
  const additionalMappings:AdditionalMapping[]=env.INTEL_ACADEMY_ADDITIONAL_MAPPINGS_JSON?JSON.parse(env.INTEL_ACADEMY_ADDITIONAL_MAPPINGS_JSON):[];
  const extra:Allocations=env.INTEL_ACADEMY_ADDITIONAL_ALLOCATIONS_JSON?JSON.parse(env.INTEL_ACADEMY_ADDITIONAL_ALLOCATIONS_JSON):{};
  if(!extra||typeof extra!=='object'||Array.isArray(extra))throw new Error('Invalid allocations');
  const configured=configuredPrograms(additionalMappings);
  // Initial six cannot be overridden by additional config.
  if(Object.keys(extra).some(k=>!additionalMappings.some(p=>p.courseKey===k)))throw new Error('Unexpected allocation');
  const allocations={...initialSingleContractAllocations,...extra};
  for(const p of configured)approvedBinding(p.courseKey,allocations,additionalMappings);
  return {allocations,additionalMappings};
}
