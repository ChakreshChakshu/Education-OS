import { NextResponse } from 'next/server.js';
import { getTenantSubdomain } from './lib/tenant-hostname.js';

export function proxy(req) {
  const url = req.nextUrl;
  const pathname = url.pathname;

  const host = req.headers.get('host');
  const subdomain = getTenantSubdomain(host);
  if (subdomain && host.toLowerCase() !== url.host.toLowerCase()) {
    return new NextResponse('Invalid request host', { status: 400 });
  }

  if (pathname === '/dashboard' || pathname.startsWith('/dashboard/')) {
    if (!req.cookies.has('access_token') && !req.cookies.has('refresh_token')) {
      const search = new URLSearchParams({ redirect: pathname + url.search });
      return new NextResponse(null, { status: 307, headers: { location: `/login?${search}` } });
    }
  }

  const isStorefrontIndex = pathname === '/' || pathname === '/courses' || pathname === '/courses/';
  const isStorefrontCourse = /^\/courses\/[^/]+\/?$/.test(pathname);

  // Tenant hosts also serve the shared sign-in, account recovery, and dashboard routes.
  if (!subdomain || (!isStorefrontIndex && !isStorefrontCourse)) {
    return NextResponse.next();
  }

  const rewriteUrl = url.clone();
  rewriteUrl.pathname = `/org/${subdomain}${isStorefrontIndex ? '' : pathname}`;

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set('x-tenant-slug', subdomain);

  return NextResponse.rewrite(rewriteUrl, {
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|api/v1(?:/|$)|uploads(?:/|$)).*)',
  ],
};
