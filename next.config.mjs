/** @type {import('next').NextConfig} */
const nextConfig = {
  // Bundle the Firebase Auth dependency chain instead of requiring ESM-only jose
  // from an external CommonJS module at serverless runtime.
  transpilePackages: ['firebase-admin', 'jwks-rsa', 'jose'],
  serverExternalPackages: ['@google-cloud/firestore', '@google-cloud/storage'],
};

export default nextConfig;
