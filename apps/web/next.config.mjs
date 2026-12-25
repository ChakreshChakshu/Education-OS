import { resolveApiOrigin } from './lib/api-origin.mjs';

const apiOrigin = resolveApiOrigin(process.env.API_ORIGIN, process.env.NEXT_PUBLIC_API_URL);
const isProduction = process.env.NODE_ENV === 'production';

function buildCspHeader() {
  const connectSources = ["'self'", 'https:', apiOrigin];
  if (!isProduction) {
    connectSources.push('http://localhost:*', 'http://127.0.0.1:*', 'ws://localhost:*', 'ws://127.0.0.1:*');
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    isProduction
      ? "script-src 'self' 'unsafe-inline'"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data: https:",
    "worker-src 'self' blob:",
    `connect-src ${Array.from(new Set(connectSources.filter(Boolean))).join(' ')}`
  ].join('; ');
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.NEXT_OUTPUT_STANDALONE === '1' ? { output: 'standalone' } : {}),
  experimental: {
    proxyTimeout: 300000,
    proxyClientMaxBodySize: '150mb',
  },
  async headers() {
    const globalSecurityHeaders = [
      { key: 'Content-Security-Policy', value: buildCspHeader() },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
      ...(isProduction
        ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
        : [])
    ];

    return [
      {
        source: '/(.*)',
        headers: globalSecurityHeaders
      },
      {
        source: '/reset-password',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }]
      },
      {
        source: '/google-calendar/callback',
        headers: [
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'Cache-Control', value: 'private, no-store' }
        ]
      }
    ];
  },
  async rewrites() {
    return [
      { source: '/uploads/:path*', destination: `${apiOrigin}/uploads/:path*` },
      { source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '*.r2.cloudflarestorage.com',
      },
    ],
  },
};

export default nextConfig;
