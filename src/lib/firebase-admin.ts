import { getApps, getApp, initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, FieldPath } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

// Preserve the narrow internal interface used by existing routes and test doubles.
const admin = { get apps() { return getApps(); }, app: getApp, firestore: { FieldValue, FieldPath } };

/**
 * Robust Firebase Admin Initialization
 * 
 * CRITICAL: FIREBASE_ADMIN_SDK_CONFIG must be a single-line JSON string 
 * in your .env.local wrapped in single quotes.
 * Ensures only one instance of the app exists even with HMR (Hot Module Replacement)
 */
try {
  if (admin.apps.length === 0) {
    const configString = process.env.FIREBASE_ADMIN_SDK_CONFIG;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY;

    const demoProject = process.env.INTEL_V2_EXPECTED_PROJECT_ID;
    const localEmulator = /^demo-[a-z0-9-]+$/.test(demoProject || '') &&
      /^(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') &&
      /^(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST || '');
    if (localEmulator) {
      initializeApp({ projectId: demoProject });
      getFirestore().settings({ ignoreUndefinedProperties: true });
    } else if (process.env.INTEL_V2_SHADOW_WRITES === 'true' || process.env.INTEL_V2_REPORT_ENABLED === 'true' || process.env.INTEL_V2_ADMIN_WRITES === 'true' || process.env.INTEL_V2_ACADEMY_ENABLED === 'true' || process.env.INTEL_V2_ACADEMY_SYNC_ENABLED === 'true' || process.env.INTEL_V2_INVITATIONS_ENABLED === 'true') {
      // A candidate flag may never initialize a live Admin credential.
      console.warn('Intel v2 requires both local emulators and a demo project.');
    } else if (configString || (clientEmail && privateKey)) {
      // Handle potentially escaped JSON from environment variables
      const serviceAccount = configString 
        ? JSON.parse(configString.trim()) 
        : {
            projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "leadwise-services-rule",
            clientEmail: clientEmail,
            privateKey: privateKey
          };
      
      // Normalize private key newlines (handles both JSON and individual variable formats)
      if (serviceAccount.privateKey) serviceAccount.privateKey = serviceAccount.privateKey.replace(/\\n/g, '\n');
      if (serviceAccount.private_key) serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');

      initializeApp({
        credential: cert(serviceAccount),
        projectId: serviceAccount.project_id || serviceAccount.projectId || "leadwise-services-rule"
      });
      getFirestore().settings({ ignoreUndefinedProperties: true });
      console.log('✅ Firebase Admin initialized successfully');
    } else {
      console.warn("⚠️ Firebase Admin: FIREBASE_ADMIN_SDK_CONFIG is missing from environment.");
    }
  }
} catch (error: any) {
  console.error('❌ Firebase Admin initialization error:', error.message);
}

/**
 * Safely export service instances. 
 * These will be null if the environment variables are missing (e.g. during build).
 */
export const adminDb = admin.apps.length > 0 ? getFirestore() : null;
export const adminAuth = admin.apps.length > 0 ? getAuth() : null;

export { admin };
