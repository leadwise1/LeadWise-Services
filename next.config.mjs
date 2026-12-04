/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [{ source: '/forum.', destination: '/forum', permanent: true }];
  },
  // This keeps your deployment working on Vercel
};

export default nextConfig;
