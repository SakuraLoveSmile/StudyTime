import type { NextConfig } from 'next';

const config: NextConfig = {
  typescript: { tsconfigPath: 'tsconfig.next.json' },
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['better-sqlite3'],
  turbopack: { root: process.cwd() },
};
export default config;
