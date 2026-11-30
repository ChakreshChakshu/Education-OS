export function safeAssetUrl(value, { allowLocalBlob = false } = {}) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || /[\\\u0000-\u001f\u007f]/.test(trimmed)) return null;

  if (trimmed.startsWith('/uploads/')) {
    const base = 'https://assets.invalid';
    const url = new URL(trimmed, base);
    return url.pathname.startsWith('/uploads/') ? url.pathname + url.search + url.hash : null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.username || url.password ? null : url.href;
    }
    if (allowLocalBlob && url.protocol === 'blob:' && typeof window !== 'undefined' &&
        url.origin !== 'null' && url.origin === window.location.origin) return url.href;
  } catch {
    return null;
  }
  return null;
}
