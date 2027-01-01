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
// Contract ID comes only from a future, reviewed server-owned allocation.
// No default contract/seat selection; unknown contracts stop the request.
export function approvedBinding(key:unknown,allocations:Readonly<Record<string,string>>):CatalogBinding{
  const p=verifiedProgram(key),contractId=Object.prototype.hasOwnProperty.call(allocations,p.courseKey)?allocations[p.courseKey]:undefined;
  if(typeof contractId!=='string'||!(/^[A-Za-z0-9_-]{1,160}$/).test(contractId))throw new Error('Contract allocation requires review');
  return {courseKey:p.courseKey,organizationId:p.organizationId,programId:p.programId,contentId:p.contentId,contentType:p.contentType,contractId};
}
