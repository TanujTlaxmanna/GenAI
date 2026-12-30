import type { NextConfig } from 'next';

const api = new URL(process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4100');
const config: NextConfig = {
  transpilePackages: [
    '@engineering-platform/design-system', '@engineering-platform/project-schema', '@engineering-platform/api-contracts',
    '@engineering-platform/cad-3d', '@engineering-platform/geometry-engine', '@engineering-platform/physics-engine',
    '@engineering-platform/electronics',
  ],
  webpack(config, { webpack, isServer }) {
    // The Manifold browser worker never executes the Emscripten Node branch.
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:module$/, (resource: { request: string }) => {
        resource.request = 'module';
      }));
      config.resolve.fallback = { ...config.resolve.fallback, module: false, fs: false, path: false, url: false };
    }
    return config;
  },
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
