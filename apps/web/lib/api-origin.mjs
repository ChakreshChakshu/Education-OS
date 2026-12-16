export function resolveApiOrigin(configuredOrigin, legacyApiUrl) {
  const legacyOrigin = legacyApiUrl?.startsWith('/') ? null : legacyApiUrl;
  const target = new URL(configuredOrigin || legacyOrigin || 'http://localhost:3001');
  if (!['https:', 'http:'].includes(target.protocol) || target.username || target.password) {
    throw new Error('Configure API_ORIGIN as an HTTP(S) origin.');
  }
  return target.origin;
}
