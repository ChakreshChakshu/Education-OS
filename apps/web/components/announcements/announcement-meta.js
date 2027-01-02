export const PRIORITY_META = {
  NORMAL: {
    label: "Normal",
    badgeVariant: "secondary",
    accentBar: "bg-primary/40",
    dotClass: "bg-primary",
    pillClass: "border-border bg-muted/60 text-foreground"
  },
  IMPORTANT: {
    label: "Important",
    badgeVariant: "warning",
    accentBar: "bg-warning",
    dotClass: "bg-warning",
    pillClass: "border-warning/40 bg-warning/10 text-foreground"
  },
  URGENT: {
    label: "Urgent",
    badgeVariant: "destructive",
    accentBar: "bg-destructive",
    dotClass: "bg-destructive",
    pillClass: "border-destructive/40 bg-destructive/10 text-destructive"
  }
};

export const SCOPE_META = {
  TENANT: {
    label: "Campus-Wide",
    shortLabel: "Campus"
  },
  COURSE: {
    label: "Course",
    shortLabel: "Course"
  },
  BATCH: {
    label: "Batch Cohort",
    shortLabel: "Batch"
  }
};

export function formatRelativeTime(isoString) {
  if (!isoString) return "Just now";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Recently";

  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return `${diffDay}d ago`;

  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined
  });
}

export function isSafeDashboardHref(href) {
  return typeof href === "string" && href.startsWith("/dashboard");
}
