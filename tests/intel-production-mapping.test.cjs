const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyExports,candidates}=require('../scripts/intel-verify-coursera-mapping.cjs');
function fixture(){
 const programs=[],contents=[];
 for(const c of candidates){
  programs.push({id:c.programId,name:c.name,contractId:'fixture-contract',programSlug:'fixture-slug'});
  const members=Array.from({length:c.curriculumCount},(_,i)=>({orderId:i+1,contentType:'Course',contentId:c.programId+'-fixture-course-'+i}));
  for(const m of members)contents.push({contentId:m.contentId,contentType:'Course'});
  const record={contentId:c.contentId,contentType:c.contentType,name:c.contentName,languageCode:'en',programs:[{programId:c.programId}],extraMetadata:{definition:c.contentType==='LearningPath'?{orderedMembers:members}:{courseIds:members}}};
  contents.push(record);
  if(c.collectionId)contents.push({...record,name:c.name,contentId:c.collectionId,contentType:'Collection',extraMetadata:{definition:{orderedMembers:members}}});
 }
 // Unapproved programs and unrelated content must not appear in results.
 programs.push({id:'excluded',name:'Advanced Machine Learning on Google Cloud Specialization'});
 contents.push({contentId:'excluded-content',contentType:'LearningPath',name:'Unapproved'});
 return {programs:{elements:programs},contents:{elements:contents}};
}
test('six exact catalog candidates, four original Services cards and two candidate cards, no activation',()=>{
 const f=fixture(),r=verifyExports(f.programs,f.contents);
 assert.equal(r.exactCatalogMatches,6);assert.equal(r.matchedServicesCards,6);assert.equal(r.activationAllowed,false);
 assert.ok(r.programs.every(x=>x.contractCandidate==='fixture-contract'&&x.programSlug==='fixture-slug'));assert.ok(!JSON.stringify(r).includes('excluded'));assert.equal(r.programs.filter(x=>x.servicesCard==='added_in_current_candidate').length,2);
});
test('wrong language, wrong program or duplicate exact record requires review',()=>{
 const f=fixture(),items=f.contents.elements;
 const c=candidates[0],r=items.find(x=>x.contentId===c.contentId);
 r.languageCode='fr';r.programs=[{programId:'unrelated'}];items.push({...r});
 const got=verifyExports(f.programs,f.contents);
 assert.equal(got.exactCatalogMatches,5);assert.equal(got.programs[0].catalogCheck,'review_required');
});
test('project management specialization must match exact ordered collection curriculum',()=>{
 const f=fixture(),p=candidates.at(-1),r=f.contents.elements.find(x=>x.contentId===p.collectionId);
 r.extraMetadata.definition.orderedMembers=[...r.extraMetadata.definition.orderedMembers].reverse().map((x,i)=>({...x,orderId:i+1}));
 assert.ok(verifyExports(f.programs,f.contents).programs.at(-1).issues.includes('project_management_collection_mismatch'));
});
test('missing curriculum course or changed titles cannot silently map',()=>{
 const f=fixture(),c=candidates[1];f.programs.elements.find(x=>x.id===c.programId).name='Changed name';
 f.contents.elements=f.contents.elements.filter(x=>x.contentId!==c.programId+'-fixture-course-2');
 const r=verifyExports(f.programs,f.contents).programs[1];assert.ok(r.issues.includes('program_missing_duplicate_or_name_changed'));assert.ok(r.issues.includes('curriculum_course_missing_or_duplicate'));
});
