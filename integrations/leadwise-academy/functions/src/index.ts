import { onRequest } from "firebase-functions/v2/https";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { createHash } from "node:crypto";

initializeApp();

const db = getFirestore();

const clientId = defineSecret("COURSERA_CLIENT_ID");
const clientSecret = defineSecret("COURSERA_CLIENT_SECRET");

const ORG_ID = "PHXqt_bBMgu9thbuJnsLvQ";
const BASE_URL =
  `https://api.coursera.com/ent/api/businesses.v1/${ORG_ID}`;

type Item = {
  id?: string;
  contentId?: string;
  name?: string;
  contentType?: string;
  difficultyLevel?: string;
  languageCode?: string;
  programs?: { programId?: string }[];
  extraMetadata?: {
    definition?: {
      orderedMembers?: unknown;
      courseIds?: unknown;
    };
  };
};


function getCurriculumMembers(item: Item) {
  const definition = item.extraMetadata?.definition;

  const raw = item.contentType === "Collection" || item.contentType === "LearningPath"
    ? definition?.orderedMembers
    : item.contentType === "Specialization"
      ? definition?.courseIds
      : undefined;

  if (!Array.isArray(raw)) return [];

  return raw.map((member, index) => {
    if (
      !member ||
      typeof member.contentId !== "string" ||
      !member.contentId ||
      typeof member.contentType !== "string" ||
      !member.contentType
    ) {
      throw new Error("Invalid curriculum member");
    }

    return {
      contentId: member.contentId,
      contentType: member.contentType,
      orderId: item.contentType === "Specialization"
        ? index + 1
        : Number.isSafeInteger(member.orderId)
          ? member.orderId
          : null,
    };
  });
}

async function getPages(path: string, token: string) {
  const items: Item[] = [];
  const visited = new Set<string>();
  let start = "0";

  for (let page = 0; page < 100; page++) {
    if (visited.has(start)) {
      throw new Error("Repeated pagination cursor");
    }
    visited.add(start);

    const response = await fetch(
      `${BASE_URL}/${path}?start=${encodeURIComponent(start)}&limit=100`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!response.ok) {
      throw new Error(`Catalog HTTP ${response.status}`);
    }

    const data = await response.json();

    if (!Array.isArray(data.elements)) {
      throw new Error("Invalid catalog response");
    }

    items.push(...data.elements);

    const next = data.paging?.next;

    if (next === undefined || next === null || next === "") {
      return items;
    }

    start = String(next);
  }

  throw new Error("Pagination limit exceeded");
}

export const syncCourseraCatalog = onRequest(
  {
    region: "us-south1",
    invoker: "private",
    secrets: [clientId, clientSecret],
    minInstances: 0,
    maxInstances: 1,
    concurrency: 1,
    timeoutSeconds: 180,
    memory: "256MiB",
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method not allowed");
      return;
    }

    let stage = "authentication";
    try {
      const credentials = Buffer.from(
        `${clientId.value()}:${clientSecret.value()}`
      ).toString("base64");

      const authResponse = await fetch(
        "https://api.coursera.com/oauth2/client_credentials/token",
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${credentials}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: "grant_type=client_credentials",
          signal: AbortSignal.timeout(15000),
        }
      );

      if (!authResponse.ok) {
        throw new Error(`Coursera authentication HTTP ${authResponse.status}`);
      }

      const auth = await authResponse.json();

      if (typeof auth.access_token !== "string") {
        throw new Error("No access token received");
      }

      stage = "retrieving courses";
      const courses = await getPages("contents", auth.access_token);
      stage = "retrieving programs";
      const programs = await getPages("programs", auth.access_token);

      if (!courses.length || !programs.length) {
        throw new Error("Empty catalog");
      }

      stage = "validating metadata";
      const records = courses.map(course => ({
        key: createHash("sha256")
          .update(`${course.contentId || course.id}:${course.contentType}`)
          .digest("hex"),
        contentId: course.contentId || course.id || "",
        name: course.name || "",
        contentType: course.contentType || "",
        difficultyLevel: course.difficultyLevel || "",
        languageCode: course.languageCode || "",
        curriculumMembers: getCurriculumMembers(course),
        programIds: (course.programs || [])
          .map(p => p.programId)
          .filter(Boolean),
      }));

      if (records.some(r => !r.contentId || !r.name)) {
        throw new Error("Invalid course metadata");
      }

      stage = "writing Firestore";
      for (let i = 0; i < records.length; i += 400) {
        const batch = db.batch();

        for (const record of records.slice(i, i + 400)) {
          batch.set(db.collection("courseraCatalog").doc(record.key), {
            ...record,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        await batch.commit();
      }

      const batch = db.batch();

      for (const program of programs) {
        if (!program.id || !program.name) continue;

        batch.set(db.collection("courseraPrograms").doc(program.id), {
          name: program.name,
          programId: program.id,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      await batch.commit();

      res.json({
        success: true,
        courses: records.length,
        programs: programs.length,
      });

    } catch (error) {
      const code = (error as { code?: number })?.code;
      console.error("Sync failed at:", stage);
      console.error("Error code:", typeof code === "number" ? code : "unknown");
      res.status(500).json({
        success: false,
        message: "Catalog synchronization failed",
        stage,
      });
    }
  }
);

// Local invitation preview only. The original catalog synchronization is unchanged.
import { emulatorGate, handleInvitation, syntheticTransport } from './invitation';
export const previewCourseraInvitation = onRequest({invoker:'private'}, async (req,res)=>{
  const project=process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
  if(process.env.FUNCTIONS_EMULATOR!=='true'||!emulatorGate(project)||req.method!=='POST'){res.status(404).end();return;}
  try{
    const result=await handleInvitation(db,project,req.rawBody.toString('utf8'),req.header('x-intel-timestamp')||'',req.header('x-intel-signature')||'',process.env.INTEL_V2_INVITATION_SECRET,syntheticTransport);
    res.set('Cache-Control','private, no-store').status(result.code).json(result.body);
  }catch{res.status(503).json({error:'Review required; do not resend automatically'});}
});

// Separate Academy-owned bridge. This candidate is not callable outside emulators.
import { bridgePreviewEnabled,firestoreBridgeStore,handleBridge,demoBindings,demoCatalog } from './academy-bridge';
export const previewAcademyBridge=onRequest({invoker:'private'},async(req,res)=>{
  const project=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT||'';
  if(process.env.FUNCTIONS_EMULATOR!=='true'||!bridgePreviewEnabled(project)||req.method!=='POST'){res.status(404).end();return;}
  const result=await handleBridge(req.rawBody.toString('utf8'),req.header('x-intel-bridge-signature')||'',{
    projectId:project,enabled:true,key:process.env.INTEL_ACADEMY_BRIDGE_KEY||'',lockKey:process.env.INTEL_ACADEMY_BRIDGE_LOCK_KEY||'',
    bindings:demoBindings,catalog:demoCatalog,programIds:demoBindings.map(b=>b.programId)
  },{store:firestoreBridgeStore(db),transport:async(url,init)=>{
    // No evidence fabricated by the default preview; integration tests inject fixtures.
    if(init.method==='GET'&&url.includes('/enrollmentReports?'))return {status:200,json:async()=>({elements:[],paging:{total:0}})};
    return syntheticTransport(url,init);
  }});
  res.set('Cache-Control','private, no-store');
  if(result.raw&&result.signature)res.set('x-intel-bridge-signature',result.signature).status(result.code).type('application/json').send(result.raw);
  else res.status(result.code).end();
});

// Separate, private keyless identity probe. No Firestore, catalog or Coursera operation.
import { probeConfig,handleIdentityProbe } from './production-identity';
export const academyIdentityProbe=onRequest({region:'us-south1',invoker:'private'},async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(req.method!=='POST'){res.status(405).end();return;}
  try{
    const config=probeConfig(process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT||'');
    const result=await handleIdentityProbe(req.rawBody.toString('utf8'),req.header('Authorization')||'',config,fetch);
    res.status(result.code).json(result.body);
  }catch{res.status(404).end();}
});

// Candidate private HTTP bridge, disabled by default. No public invocation,
// and every provider operation independently verifies Google workload identity.
import {productionBridgeIdentity} from './production-identity';
import {handleProductionBridge} from './production-bridge';
import {reviewedRuntimeMappings} from './verified-catalog';
import {loadProductionCatalog} from './production-catalog';
import {reserveProductionSeat} from './production-seat-budget';
const productionLockKey=defineSecret('INTEL_ACADEMY_PRODUCTION_LOCK_KEY');
export const academyProductionBridge=onRequest({
  region:'us-south1',invoker:'private',secrets:[clientId,clientSecret,productionLockKey],
  minInstances:0,maxInstances:1,concurrency:1,timeoutSeconds:90,memory:'256MiB'
},async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(req.method!=='POST'){res.status(405).end();return;}
  try{
    const projectId=process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT||'';
    productionBridgeIdentity(projectId,'academy');
    const config=reviewedRuntimeMappings(process.env);
    const result=await handleProductionBridge(req.rawBody.toString('utf8'),req.header('Authorization')||'',{
      ...config,projectId,env:process.env,lockKey:productionLockKey.value(),catalog:[],programIds:[]
    },{
      store:firestoreBridgeStore(db),
      reserveSeat:(id,hash)=>reserveProductionSeat(db,id,hash),
      credentials:()=>({clientId:clientId.value(),clientSecret:clientSecret.value()}),
      providerTransport:fetch,identityTransport:fetch,
      loadCatalog:binding=>loadProductionCatalog(db,binding)
    });
    res.status(result.code).json(result.body);
  }catch{res.status(503).json({error:'Bridge disabled or requires review'});}
});
