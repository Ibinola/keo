import type { NextConfig } from 'next';

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@keo/shared', '@keo/db'],
  // PGlite loads wasm assets at runtime; the Stellar SDK uses Node crypto and large XDR tables.
  // Both stay out of the bundle.
  serverExternalPackages: ['@electric-sql/pglite', '@stellar/stellar-sdk'],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default config;
