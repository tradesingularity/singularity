import type { NextConfig } from 'next';
// isrFlushToDisk: a page of a coin is only kept in memory. On disk, somebody could fill the computer by asking for made-up addresses
// headers: the fonts and pictures hardly ever change, so a browser keeps them for a day
const config: NextConfig = { headers: async () => [{ source: '/:kind(art|fonts)/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] }], reactStrictMode: false, serverExternalPackages: ['@raydium-io/raydium-sdk-v2', '@solana/web3.js', '@solana/spl-token', '@solana/spl-token-metadata'], devIndicators: false, poweredByHeader: false, experimental: { isrFlushToDisk: false } };
export default config;
