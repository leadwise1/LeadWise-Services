import { initializeApp, getApps } from "firebase/app";
import { initializeFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getAuth, connectAuthEmulator } from "firebase/auth";

if (!process.env.NEXT_PUBLIC_FIREBASE_API_KEY) {
  console.warn("Firebase Warning: NEXT_PUBLIC_FIREBASE_API_KEY is missing. Features requiring Firebase will not work.");
}

// An explicitly enabled local Intel preview never initializes a production Firebase app.
const localProject = process.env.NEXT_PUBLIC_INTEL_V2_LOCAL_PROJECT;
const localDemo = Boolean(localProject && /^demo-[a-z0-9-]+$/.test(localProject));
if (localProject && !localDemo) throw new Error('Intel preview project must be demo-only.');
const firebaseConfig = localDemo ? {
  apiKey: 'demo-only', authDomain: localProject + '.firebaseapp.com', projectId: localProject,
  appId: 'demo:local:intel',
} : {
  // Use a placeholder if the key is missing to satisfy initializeApp during build time
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSy_BUILD_TIME_PLACEHOLDER",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "leadwise-services-rule.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "leadwise-services-rule",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "leadwise-services-rule.firebasestorage.app",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "172388746691",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:172388746691:web:98e02ee0f8cdc4c390a976",
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || "G-FNP78P4T9L"
};

// Initialize Firebase only if it hasn't been initialized already
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0]; 

// Using initializeFirestore allows for specific settings like long polling
// which helps students on restricted school or corporate networks.
const db = initializeFirestore(app, {
  experimentalForceLongPolling: true,
});

const auth = getAuth(app);
if (localDemo && typeof window !== 'undefined') {
  if (!['localhost','127.0.0.1'].includes(window.location.hostname) || app.options.projectId !== localProject)
    throw new Error('Intel local preview requires loopback and a demo Firebase project.');
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
}

export { db, auth, app };
