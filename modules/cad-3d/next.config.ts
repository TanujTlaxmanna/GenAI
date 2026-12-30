import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@engineering-platform/geometry-engine', '@engineering-platform/physics-engine'],
  webpack(config, { webpack, isServer }) {
    // Emscripten's Node branches are unreachable in a browser worker.
    if (!isServer) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(/^node:module$/, resource => {
        resource.request = 'module';
      }));
      config.resolve.fallback = { ...config.resolve.fallback, fs: false, path: false, module: false, url: false };
    }
    return config;
  },
};

export default config;
