import type { NextConfig } from 'next';

const config: NextConfig = {
  experimental: { cpus: 2, agentUpgrade: false },
  agentRules: false,
  devIndicators: false,
};

export default config;
