import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  eslint: {
    // Skip ESLint during `next build` to lower peak memory (Next workers + ESLint OOM on small VPS).
    // Run `npm run lint` in CI, locally, or in a separate job.
    ignoreDuringBuilds: true,
  },
  // typescript: {
  //   // Skip type checking during `next build` to avoid hanging on low-resource servers.
  //   // Run `npx tsc --noEmit` in CI or locally.
  //   ignoreBuildErrors: true,
  // },
  async headers() {
    const association = [
      { key: 'Content-Type', value: 'application/json' },
      { key: 'Cache-Control', value: 'public, max-age=300' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
    ];
    return [
      { source: '/.well-known/assetlinks.json', headers: association },
      { source: '/.well-known/apple-app-site-association', headers: association },
      {
        source: '/verification/:path*',
        headers: [
          { key: 'Content-Disposition', value: 'inline' },
          { key: 'Cache-Control', value: 'public, max-age=86400' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
  experimental: {
    serverActions: {
      // One post can be six 10MB images, or one 50MB video, plus the form fields.
      bodySizeLimit: '70mb',
    },
    // Middleware matches every /api request and otherwise keeps only the first 10MB.
    // A larger video was cut off, and the feed response went out before the upload finished.
    middlewareClientMaxBodySize: '70mb',
  },
};

export default nextConfig;
