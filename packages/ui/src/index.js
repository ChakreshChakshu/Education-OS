const BRAND_COLORS = Object.freeze({
  primary: '#0f172a',
  secondary: '#64748b',
  accent: '#3b82f6',
  success: '#10b981',
  warning: '#f59e0b',
  destructive: '#ef4444'
});

const STATUS_VARIANTS = Object.freeze({
  ACTIVE: 'default',
  READY: 'default',
  COMPLETED: 'default',
  DISPATCHED: 'default',
  PENDING: 'secondary',
  PENDING_UPLOAD: 'secondary',
  PROCESSING: 'secondary',
  SUSPENDED: 'destructive',
  FAILED: 'destructive',
  DEAD_LETTER: 'destructive'
});

function getStatusBadgeVariant(status) {
  const key = String(status || '').toUpperCase();
  return STATUS_VARIANTS[key] || 'outline';
}

function cn(...inputs) {
  return inputs
    .flat(Infinity)
    .filter((item) => typeof item === 'string' && item.trim().length > 0)
    .join(' ')
    .trim();
}

module.exports = {
  theme: {
    colors: BRAND_COLORS
  },
  BRAND_COLORS,
  STATUS_VARIANTS,
  getStatusBadgeVariant,
  cn
};
