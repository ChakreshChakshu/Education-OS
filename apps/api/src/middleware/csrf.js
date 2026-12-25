const crypto = require('node:crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Double-submit cookie CSRF protection (docs/auth_and_authorization.md's
// "Security Configuration Summary"): a cross-site page can make the browser
// send our cookies automatically, but it cannot read them to set a matching
// `x-csrf-token` header — only same-origin JS (via document.cookie) can.
//
// Only applies when the request actually carries one of our auth cookies.
// A Bearer-header client (mobile/API) never has these cookies, so it's exempt —
// which matches the doc's per-platform table (cookies for Web, Bearer for Mobile).
async function verifyCsrf(request, reply) {
  if (SAFE_METHODS.has(request.method)) {
    return;
  }

  const pathname = (request.url || '').split('?')[0];
  if (pathname.endsWith('/auth/login') || pathname.endsWith('/auth/register') || pathname.endsWith('/admin/login')) {
    return;
  }

  const cookies = request.cookies || {};
  const hasAuthCookie = Boolean(cookies.access_token || cookies.refresh_token);
  if (!hasAuthCookie) {
    return;
  }

  const cookieToken = typeof cookies.csrf_token === 'string' ? cookies.csrf_token : '';
  const headerToken = typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : '';
  const cookieBuf = Buffer.from(cookieToken, 'utf8');
  const headerBuf = Buffer.from(headerToken, 'utf8');

  if (
    cookieBuf.length === 0 ||
    cookieBuf.length !== headerBuf.length ||
    !crypto.timingSafeEqual(cookieBuf, headerBuf)
  ) {
    return reply.status(403).send({
      success: false,
      error: 'Forbidden: missing or invalid CSRF token'
    });
  }
}

module.exports = { verifyCsrf };



