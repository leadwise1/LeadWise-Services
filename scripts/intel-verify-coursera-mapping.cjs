// Offline catalog validation. No network, auth, student records or Firestore.
// IDs sourced from Sarah's earlier exported-catalog diagnostics, not inferred from titles.
const fs=require('node:fs');
const org='PHXqt_bBMgu9thbuJnsLvQ';
const candidates=[
 {courseKey:'google-cybersecurity-cert',name:'Google Cybersecurity Professional Certificate',programId:'x0GyDygkSuaBsg8oJJrmig',contentId:'x0GyDygkSuaBsg8oJJrmig~WgVyh',contentType:'LearningPath',contentName:'Cybersecurity Analyst Professional Certificate Course',curriculumCount:9},
 {courseKey:'data-analytics',name:'Google Data Analytics Professional Certificate',programId:'j2J67-hRQd6ieu_oUZHetA',contentId:'j2J67-hRQd6ieu_oUZHetA~LPv0p',contentType:'LearningPath',contentName:'Google Data Analytics Professional Certificate',curriculumCount:9},
 {courseKey:'google-ai-cert',name:'Google AI Professional Certificate',programId:'hP0sRsZ0RSi9LEbGdCUo-w',contentId:'hP0sRsZ0RSi9LEbGdCUo-w~nuWs7',contentType:'LearningPath',contentName:'Google AI Professional Certificate',curriculumCount:8},
 {courseKey:'google-prompting-essentials',name:'Google Prompting Essentials Specialization',programId:'GU0MYtWnQaaNDGLVpzGm6Q',contentId:'GU0MYtWnQaaNDGLVpzGm6Q~l8D0s',contentType:'LearningPath',contentName:'Google Prompting Essentials Specialization',curriculumCount:4},
 // The current Services catalog contains no cards for these two Academy programs.
 {courseKey:null,name:'Google AI Essentials Specialization',programId:'F-qEuFBMTDOqhLhQTAwzew',contentId:'F-qEuFBMTDOqhLhQTAwzew~moA2g',contentType:'LearningPath',contentName:'Google AI Essentials Specialization Certification',curriculumCount:5},
 {courseKey:null,name:'Google Project Management Professional Certificate',programId:'kzAQ997lTyKwEPfe5e8iLA',contentId:'fq9UWMbTEeqpthJ2RmWGow',contentType:'Specialization',contentName:'Google Project Management',curriculumCount:7,collectionId:'kzAQ997lTyKwEPfe5e8iLA~KPrJZ'}
];
const norm=s=>typeof s==='string'?s.trim().replace(/\s+/g,' '):'';
function rows(input){
 if(Array.isArray(input)){
  if(input.every(x=>x&&Array.isArray(x.elements)))return input.flatMap(x=>x.elements);
  if(input.every(x=>x&&typeof x==='object'&&!Array.isArray(x)))return input;
 }else if(input&&Array.isArray(input.elements))return input.elements;
 throw new Error('Unrecognized catalog export shape');
}
function curriculum(record,type){
 const def=record?.extraMetadata?.definition;
 const raw=type==='Specialization'?def?.courseIds:def?.orderedMembers;
 if(!Array.isArray(raw))return null;
 const ids=raw.map(x=>({id:x?.contentId,type:x?.contentType,order:x?.orderId}));
 if(ids.some(x=>x.type!=='Course'||typeof x.id!=='string'||!x.id)||new Set(ids.map(x=>x.id)).size!==ids.length)return null;
 if(type!=='Specialization'){
  if(ids.some(x=>!Number.isInteger(x.order)||x.order<1)||new Set(ids.map(x=>x.order)).size!==ids.length)return null;
  ids.sort((a,b)=>a.order-b.order);
  if(ids.some((x,i)=>x.order!==i+1))return null;
 }
 return ids.map(x=>x.id);
}
function verifyExports(programExport,contentExport){
 const programs=rows(programExport),contents=rows(contentExport);
 const results=candidates.map(c=>{
   const issues=[];
   const p=programs.filter(x=>x.id===c.programId),r=contents.filter(x=>x.contentId===c.contentId);
   if(p.length!==1||norm(p[0]?.name)!==c.name)issues.push('program_missing_duplicate_or_name_changed');
   const item=r[0];
   if(r.length!==1||item?.contentType!==c.contentType||item?.languageCode!=='en'||norm(item?.name)!==c.contentName)issues.push('credential_missing_duplicate_or_metadata_changed');
   if(!Array.isArray(item?.programs)||!item.programs.some(x=>x.programId===c.programId))issues.push('credential_program_link_missing');
   const ids=curriculum(item,c.contentType);
   if(!ids||ids.length!==c.curriculumCount)issues.push('curriculum_missing_or_changed');
   else if(ids.some(id=>contents.filter(x=>x.contentId===id&&x.contentType==='Course').length!==1))issues.push('curriculum_course_missing_or_duplicate');
   if(c.collectionId){
    const collections=contents.filter(x=>x.contentId===c.collectionId&&x.contentType==='Collection'&&x.languageCode==='en'&&norm(x.name)===c.name);
    const actual=curriculum(collections[0],'Collection');
    if(collections.length!==1||!collections[0]?.programs?.some(x=>x.programId===c.programId)||!actual||!ids||JSON.stringify(actual)!==JSON.stringify(ids))issues.push('project_management_collection_mismatch');
   }
   return {courseKey:c.courseKey,program:c.name,organizationId:org,programId:c.programId,contentId:c.contentId,contentType:c.contentType,
     curriculumItems:ids?.length??null,catalogCheck:issues.length?'review_required':'exact_match',issues,servicesCard:c.courseKey?'present_in_reviewed_source':'not_present_in_reviewed_source'};
 });
 return {schemaVersion:1,mode:'offline-review-only',activationAllowed:false,programs:results,exactCatalogMatches:results.filter(x=>x.catalogCheck==='exact_match').length,
  matchedServicesCards:results.filter(x=>x.catalogCheck==='exact_match'&&x.courseKey).length};
}
if(require.main===module){
 try{
  if(process.argv.length!==4)throw new Error('Usage: node scripts/intel-verify-coursera-mapping.cjs PROGRAM_EXPORT CONTENT_EXPORT');
  const files=process.argv.slice(2).map(p=>{
    const stats=fs.statSync(p);if(!stats.isFile()||stats.size>50*1024*1024)throw new Error('Export invalid or larger than 50 MiB');
    return JSON.parse(fs.readFileSync(p,'utf8'));
  });
  const result=verifyExports(...files);console.log(JSON.stringify(result,null,2));if(result.exactCatalogMatches!==6)process.exitCode=2;
 }catch{console.error('Offline mapping check stopped. Use the two catalog JSON exports only.');process.exitCode=1;}
}
module.exports={verifyExports,candidates};
