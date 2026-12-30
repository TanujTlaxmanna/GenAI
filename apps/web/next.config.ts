import type { NextConfig } from 'next';

const api = new URL(process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4100');
const config: NextConfig = {
  transpilePackages: ['@engineering-platform/design-system', '@engineering-platform/project-schema', '@engineering-platform/api-contracts'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: api.origin + '/api/v1/:path*' }];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' },
    ] }];
  },
};
export default config;
