const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prospectiveCutover,approvedReleaseScope,intelProductionMode,includeEnrollmentAttempt}=require('../src/lib/intel/flags.ts');
const cutoff='2027-01-01T12:00:00.000Z',now=Date.parse('2027-01-01T12:01:00.000Z');
const base={VERCEL:'1',VERCEL_ENV:'production',INTEL_PRODUCTION_RELEASE_APPROVED:'true',INTEL_PRODUCTION_REPORT_ENABLED:'true',INTEL_PRODUCTION_SCOPE:'prospective',INTEL_PRODUCTION_PROSPECTIVE_APPROVED:'true',INTEL_PRODUCTION_CUTOVER_AT:cutoff};
test('prospective scope must be explicitly approved and cannot imply historical reconciliation',()=>{
 assert.equal(prospectiveCutover(base,now),cutoff);
 assert.equal(approvedReleaseScope(base,now),true);
 for(const extra of [{INTEL_PRODUCTION_PROSPECTIVE_APPROVED:'false'},{INTEL_PRODUCTION_RECONCILIATION_APPROVED:'true'},{INTEL_PRODUCTION_CUTOVER_AT:''},{INTEL_PRODUCTION_CUTOVER_AT:'2027-02-30T00:00:00.000Z'},{INTEL_PRODUCTION_CUTOVER_AT:'2027-01-01'},{INTEL_PRODUCTION_CUTOVER_AT:'2027-01-01T12:02:00.000Z'},{INTEL_PRODUCTION_SCOPE:'other'}]){
   assert.equal(approvedReleaseScope({...base,...extra},now),false);
 }
 assert.equal(approvedReleaseScope({INTEL_PRODUCTION_RECONCILIATION_APPROVED:'true'},now),true);
 assert.equal(approvedReleaseScope({},now),false);
});
test('actual independent production flags and environment gates remain required',()=>{
 const live={...base,INTEL_PRODUCTION_CUTOVER_AT:new Date(Date.now()-1000).toISOString()};
 assert.equal(intelProductionMode('INTEL_PRODUCTION_REPORT_ENABLED','leadwise-services-rule',live),true);
 assert.equal(intelProductionMode('INTEL_PRODUCTION_SHADOW_WRITES','leadwise-services-rule',live),false);
 for(const extra of [{VERCEL_ENV:'preview'},{VERCEL:'0'},{INTEL_PRODUCTION_RELEASE_APPROVED:'false'},{FIRESTORE_EMULATOR_HOST:'localhost:8080'},{INTEL_V2_REPORT_ENABLED:'true'}])
   assert.equal(intelProductionMode('INTEL_PRODUCTION_REPORT_ENABLED','leadwise-services-rule',{...live,...extra}),false);
 assert.equal(intelProductionMode('INTEL_PRODUCTION_REPORT_ENABLED','other',live),false);
});
test('eligible only for new program requests at or after the approved cutover; historical claims, existing enrollment and outbox excluded',()=>{
 const good={now:cutoff,historical:false,existingEnrollment:false,existingOutbox:false};
 assert.equal(includeEnrollmentAttempt(cutoff,good),true);
 for(const extra of [{now:'2027-01-01T11:59:59.999Z'},{historical:true},{existingEnrollment:true},{existingOutbox:true}])
   assert.equal(includeEnrollmentAttempt(cutoff,{...good,...extra}),false);
 assert.equal(includeEnrollmentAttempt(null,{...good,historical:true}),true);
});
