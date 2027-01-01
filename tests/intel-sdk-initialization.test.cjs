'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');

// No production credentials or requests: each case initializes the real SDK in
// a fresh process, tests only local objects, and never calls Firestore/Auth APIs.
function run(extra, assertions){
  const env={PATH:process.env.PATH,HOME:process.env.HOME,...extra};
  const result=spawnSync(process.execPath,['--input-type=module','-e',`
    import assert from 'node:assert/strict';
    import {admin,adminDb,adminAuth} from './src/lib/firebase-admin.ts';
    import {getApps,deleteApp} from 'firebase-admin/app';
    ${assertions}
    await Promise.all(getApps().map(deleteApp));
  `],{env,encoding:'utf8',timeout:15000});
  assert.equal(result.status,0,result.stderr||String(result.error||''));
}
test('modern Admin SDK initializes no default live app with no credentials',()=>{
  run({},'assert.equal(admin.apps.length,0);assert.equal(adminDb,null);assert.equal(adminAuth,null);');
});
test('modern Admin SDK refuses a candidate flag without both demo emulators',()=>{
  run({INTEL_V2_SHADOW_WRITES:'true',INTEL_V2_EXPECTED_PROJECT_ID:'demo-intel',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},'assert.equal(admin.apps.length,0);assert.equal(adminDb,null);assert.equal(adminAuth,null);');
});
test('modern Admin SDK creates only the specified synthetic demo app and preserves route helpers',()=>{
  run({INTEL_V2_EXPECTED_PROJECT_ID:'demo-intel',FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080',FIREBASE_AUTH_EMULATOR_HOST:'127.0.0.1:9099'},`
    assert.equal(admin.apps.length,1);assert.equal(admin.app().options.projectId,'demo-intel');
    assert.ok(adminDb);assert.ok(adminAuth);
    assert.ok(admin.firestore.FieldValue.serverTimestamp());
    assert.ok(admin.firestore.FieldPath.documentId());
  `);
});
