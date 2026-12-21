import type { NextConfig } from 'next';
import { securityHeaders } from './src/server/hosting';

const config: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@keo/shared', '@keo/db'],
  // PGlite loads wasm assets at runtime; the Stellar SDK uses Node crypto and large XDR tables.
  // Both stay out of the bundle.
  serverExternalPackages: ['@electric-sql/pglite', '@stellar/stellar-sdk', 'pg'],
  poweredByHeader: false,
  reactStrictMode: true,
  // D58: the same security headers on every route; HSTS only for the hosted https origin.
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders(process.env.KEO_APP_ENV === 'hosted') }];
  },
};

export default config;
