export function safeAssetUrl(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /[\\\u0000-\u001f\u007f]/.test(trimmed)) return null;

  const assignmentFile = /^\/api\/v1\/internal\/learning\/assignments\/submissions\/[a-f0-9-]{36}\/file$/i;
  if (trimmed.startsWith('/uploads/') || assignmentFile.test(trimmed.split('?')[0])) {
    const base = 'https://assets.invalid';
    const url = new URL(trimmed, base);
    return url.pathname.startsWith('/uploads/') || assignmentFile.test(url.pathname)
      ? url.pathname + url.search + url.hash
      : null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.username || url.password ? null : url.href;
    }
  } catch {
    return null;
  }
  return null;
}
