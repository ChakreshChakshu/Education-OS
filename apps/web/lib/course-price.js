export function formatCoursePrice(cents) {
  return cents === 0 ? 'Free' : new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD'
  }).format((cents ?? 4900) / 100);
}
